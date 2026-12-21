import { apiClient } from '../api/client.js'
import { required } from '../contracts/required.js'
import { taskCard, enqueueCard } from '../task-navigation.js'
import { enrichMetrics } from './metric-observation.js'
import { assistLocale, replyLanguage, type AssistLocale } from './locale.js'
import { createHash, randomUUID } from 'node:crypto'
import type { BoundWakes, OwnedStore, SessionWakePort } from '@agnes/extension-api'
import { enoughCoverage, type ReplyChart } from '../reply-charts.js'
import { trainingResult } from '../training/contracts.js'
import { workloadObservation } from '../training/observations.js'
import type { RequestApi } from '../training/http.js'

import { parseTaskTarget, taskUuid as uuid, type TaskTarget } from '../task-target.js'
export type { TaskTarget } from '../task-target.js'
type Conversation = { session: { key: string; lane: string } }
type Observation = Record<string, unknown> & {
  stageProgress?: { stage?: string }
  reason?: { code?: string }
  state?: string
  schedulingBlocker?: { code?: string; historical?: boolean }
  trainer_summary?: { total_steps?: number }
  replyCharts?: ReplyChart[]
}
type Row = {
  retiredAt?: number
  locale?: AssistLocale
  id: string
  sessionId: string
  lane: string
  target: TaskTarget
  generation: number
  bindingId: string
  state: 'tracking' | 'stopped' | 'completed'
  observation: Observation
  signature: string
  metricWindowNotified?: boolean
  registrationReads?: number
  nextAt: number
  event: {
    state: string
    key: string
    firstMetricWindow: boolean
    terminalState?: string
    signature: string
    wakeId?: string
  } | null
  error: string | null
}
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
export function taskTarget(value: unknown): TaskTarget {
  const target = parseTaskTarget(value)
  if (!target) throw Error('ASSIST_TASK_INVALID')
  return target
}
const signature = (v: Observation, error: string | null = null) =>
  hash([
    error,
    v.state,
    v.phase,
    v.terminal,
    v.stageProgress?.stage,
    v.reason?.code === 'metric_samples_stale' ? null : v.reason?.code,
    v.result ?? null,
    v.outputModelVersionId,
    v.outputVerification,
  ])
const hasWindow = (v: Record<string, unknown>) => Array.isArray(v.replyCharts) && v.replyCharts.length > 0
const code = (e: unknown) => {
  const v = (e as { code?: unknown })?.code ?? (e as { message?: unknown })?.message
  return typeof v === 'string' && /^[A-Z][A-Z0-9_]{1,95}$/.test(v) ? v : 'ASSIST_OBSERVATION_UNAVAILABLE'
}
// A completed observation can still have a pending wake or a terminal transition
// waiting behind an earlier event. Both must survive history collection.
function occupiesSlot(row: Row) {
  return (
    row.state === 'tracking' ||
    !!row.event ||
    (row.state === 'completed' && row.signature !== signature(row.observation, row.error))
  )
}
function sameWatch(
  a: Pick<Row, 'id' | 'generation'> | undefined,
  b: Pick<Row, 'id' | 'generation'> | undefined,
) {
  return a?.id === b?.id && a?.generation === b?.generation
}
/** Conversation-owned subscriptions. Targets are explicit remote identities; never an operation-space binding. */
export class TaskMonitor {
  private controller = new AbortController()
  private readonly signal: AbortSignal
  private timer: ReturnType<typeof setTimeout> | undefined
  private cycle: Promise<void> | undefined
  private stopped = false
  // Scoped to this login. A read alone must never acknowledge delivery.
  private readonly reports = new Map<
    string,
    {
      id: string
      generation: number
      signature: string
      turn: number
      expires: number
      completed: boolean
    }
  >()
  constructor(
    private store: OwnedStore,
    private wakes: BoundWakes,
    private api: RequestApi,
    signal: AbortSignal,
    private authenticated: () => boolean,
    private assertCurrent: () => void = () => {},
  ) {
    this.signal = AbortSignal.any([signal, this.controller.signal])
  }
  private prefix(c: Conversation) {
    if (!c.session?.key || !c.session.lane) throw Error('ASSIST_ACCESS_DENIED')
    return 'task-watch:' + hash([c.session.key, c.session.lane]) + ':'
  }
  private key(c: Conversation, target: TaskTarget) {
    return this.prefix(c) + hash(target)
  }
  private rows(prefix = 'task-watch:') {
    const all: { key: string; row: Row }[] = []
    let cursor: string | undefined
    do {
      const p = this.store.scan({ prefix, limit: 128, ...(cursor ? { cursor } : {}) })
      for (const v of p.rows) all.push({ key: v.key, row: v.value as unknown as Row })
      cursor = p.nextCursor
    } while (cursor)
    return all
  }
  private put(key: string, row: Row) {
    this.assertCurrent()
    this.signal.throwIfAborted()
    if (!occupiesSlot(row)) row.retiredAt ??= Date.now()
    this.store.set(key, JSON.parse(JSON.stringify(row)))
  }
  private admit(c: Conversation, key: string, row: Row) {
    const prefix = this.prefix(c),
      history: { key: string; time: number }[] = []
    let session = 0,
      account = 0
    for (const item of this.rows()) {
      if (item.key === key) continue
      if (occupiesSlot(item.row)) {
        account++
        if (item.key.startsWith(prefix)) session++
      } else history.push({ key: item.key, time: item.row.retiredAt ?? item.row.nextAt })
    }
    if (occupiesSlot(row) && (session >= 64 || account >= 512)) throw Error('ASSIST_WATCH_LIMIT')
    // Keep a bounded window for late events. Unknown watch IDs always fail closed.
    const limit = occupiesSlot(row) ? 512 : 511,
      cutoff = Date.now() - 86400000
    history.sort((a, b) => b.time - a.time)
    for (const [index, item] of history.entries()) {
      if (index >= limit || item.time < cutoff) this.store.delete(item.key)
    }
    this.put(key, row)
  }
  private get(key: string) {
    return this.store.get(key) as unknown as Row | undefined
  }
  private choose(c: Conversation, watchId?: string, target?: TaskTarget) {
    if (target) {
      const key = this.key(c, taskTarget(target))
      return { key, row: this.get(key) }
    }
    const rows = this.rows(this.prefix(c)).filter((v) =>
      watchId ? v.row.id === watchId : v.row.state !== 'stopped',
    )
    if (rows.length !== 1) throw Error(watchId ? 'ASSIST_ACCESS_DENIED' : 'ASSIST_TASK_REQUIRED')
    return rows[0]
  }
  private delay(observation: Observation) {
    return Math.min(60, Math.max(5, Number(observation.pollAfterSeconds) || 10)) * 1000
  }
  private async read(target: TaskTarget, signal: AbortSignal, poll?: { key: string; row: Row }) {
    if (!this.authenticated()) throw Error('POSTTRAIN_LOGIN_REQUIRED')
    const combined = AbortSignal.any([this.signal, signal, AbortSignal.timeout(25000)])
    const result = await workloadObservation(this.api, target.projectId, target.kind, target.taskId, combined)
    combined.throwIfAborted()
    this.assertCurrent()
    const prior = poll && this.get(poll.key)
    if (poll && (prior?.state !== 'tracking' || !sameWatch(prior, poll.row))) return result
    // Avoid extra telemetry calls on unchanged polls once the first window is available.
    if (!prior?.metricWindowNotified || signature(result) !== prior.signature) {
      await enrichMetrics(this.api, target, result, combined)
    }
    // A successful training observation may precede registration. Only the
    // selected project's job result can identify the output, never the base model.
    if (
      target.kind === 'training' &&
      result.terminal &&
      ['succeeded', 'completed'].includes(String(result.state))
    ) {
      result.outputVerification = 'unconfirmed'
      try {
        const raw = (await apiClient(this.api).training.results(
          { projectId: target.projectId, jobId: target.taskId },
          AbortSignal.any([combined, AbortSignal.timeout(6000)]),
        )) as Record<string, unknown>
        if (
          (raw.projectId !== undefined && raw.projectId !== target.projectId) ||
          (raw.jobId !== undefined && raw.jobId !== target.taskId)
        )
          throw Error('UPSTREAM_JOB_MISMATCH')
        const receipt = trainingResult(raw)
        const version =
          receipt.kind === 'manifest-receipt' ? receipt.versionId : receipt.platform?.model_version_id
        if (typeof version === 'string' && uuid.test(version)) {
          result.outputModelVersionId = version
          result.outputVerification = 'verified'
        }
      } catch {
        combined.throwIfAborted()
      }
    }
    this.assertCurrent()
    combined.throwIfAborted()
    return result
  }
  private view(row: Row) {
    return {
      locale: assistLocale(row.locale),
      watchId: row.id,
      task: row.target,
      state: row.state,
      observation: row.observation,
      terminal: row.observation.terminal === true,
      error: row.error,
      instruction:
        row.state === 'stopped'
          ? 'Tracking stopped. Ignore late events; this chat can still handle other tasks.'
          : row.observation.terminal
            ? 'Report verified success or failure and suggest next steps. Writes still require user intent and native approval.'
            : 'Background tracking registered. This turn may end; native events will report status changes. This chat can freely handle other tasks.',
    }
  }
  private async register(
    c: Conversation,
    wake: SessionWakePort | undefined,
    signal: AbortSignal,
    target: TaskTarget,
    observation: Observation,
    before: Row | undefined,
    locale?: AssistLocale,
    uiLocale?: AssistLocale,
  ) {
    const key = this.key(c, target)
    if (!this.authenticated()) throw Error('POSTTRAIN_LOGIN_REQUIRED')
    if (!wake) throw Error('ASSIST_WAKE_UNAVAILABLE')
    const binding = await wake.bind()
    signal.throwIfAborted()
    const fresh = this.get(key)
    if (!sameWatch(fresh, before) || (fresh?.state === 'stopped' && before?.state !== 'stopped'))
      throw Error('ASSIST_STATE_CHANGED')
    this.assertCurrent()
    this.signal.throwIfAborted()
    if (fresh?.event) return this.view(fresh)
    const row: Row = {
      locale: assistLocale(locale, fresh?.locale, uiLocale),
      id: fresh && fresh.state !== 'stopped' ? fresh.id : randomUUID(),
      sessionId: c.session.key,
      lane: c.session.lane,
      target,
      generation: (fresh?.generation ?? 0) + 1,
      bindingId: binding.bindingId,
      state:
        observation.terminal &&
        observation.outputVerification !== 'unconfirmed' &&
        !(observation.source === 'submission-receipt' && target.kind === 'training')
          ? 'completed'
          : 'tracking',
      observation,
      registrationReads: observation.outputVerification === 'unconfirmed' ? 1 : 0,
      signature: signature(observation),
      metricWindowNotified: hasWindow(observation),
      nextAt: Date.now() + this.delay(observation),
      event: null,
      error: null,
    }
    this.admit(c, key, row)
    return this.view(row)
  }
  async verifyAccess(target: TaskTarget, signal: AbortSignal) {
    await workloadObservation(
      this.api,
      target.projectId,
      target.kind,
      target.taskId,
      AbortSignal.any([this.signal, signal, AbortSignal.timeout(15000)]),
    )
  }
  async watch(
    c: Conversation,
    wake: SessionWakePort | undefined,
    signal: AbortSignal,
    target: TaskTarget,
    locale?: AssistLocale,
    uiLocale?: AssistLocale,
  ) {
    target = taskTarget(target)
    const before = this.get(this.key(c, target))
    // An arbitrary tool-supplied id grants nothing: the API account must read this exact target first.
    const observation = await this.read(target, signal)
    return this.register(c, wake, signal, target, observation, before, locale, uiLocale)
  }
  /** Backend-only entry for this owner's verified submission receipt, never a tool/service input. */
  async watchAccepted(
    c: Conversation,
    wake: SessionWakePort | undefined,
    signal: AbortSignal,
    target: TaskTarget,
    receipt: { phase: string; terminal: boolean },
    locale: AssistLocale,
  ) {
    target = taskTarget(target)
    const before = this.get(this.key(c, target))
    const phase = /^[a-zA-Z0-9_-]{1,64}$/.test(receipt.phase) ? receipt.phase : 'accepted'
    return this.register(
      c,
      wake,
      signal,
      target,
      { state: phase, phase, terminal: receipt.terminal, source: 'submission-receipt' },
      before,
      undefined,
      locale,
    )
  }
  // Backend handoff retries reuse a subscription without waiting for remote telemetry.
  current(c: Conversation, watchId: string) {
    const { row } = this.choose(c, watchId)
    return this.view(required(row, 'ROW_REQUIRED'))
  }
  async status(
    c: Conversation,
    signal: AbortSignal,
    watchId?: string,
    target?: TaskTarget,
    locale?: AssistLocale,
    uiLocale?: AssistLocale,
  ) {
    const chosen = this.choose(c, watchId, target)
    if (!target && chosen.row?.state === 'stopped') return this.view(chosen.row)
    const locator = target ? taskTarget(target) : required(chosen.row, 'CHOSEN_ROW_REQUIRED').target,
      observation: Observation = await this.read(locator, signal)
    // A status query does not create or retarget a subscription and does not change the current draft.
    return {
      locale: assistLocale(locale, chosen.row?.locale, uiLocale),
      watchId: chosen.row?.id ?? null,
      task: locator,
      state: chosen.row?.state ?? 'not-watching',
      observation,
      terminal: observation.terminal === true,
    }
  }
  reportingCard(
    c: Conversation & { session: { turn?: number } },
    view: Awaited<ReturnType<TaskMonitor['status']>>,
  ) {
    const turn = c.session.turn
    if (turn === undefined || !view.watchId || !view.terminal || view.state !== 'completed') return
    const key = this.key(c, view.task)
    const row = this.get(key)
    const observed = signature(view.observation)
    if (
      !row ||
      row.id !== view.watchId ||
      row.state !== 'completed' ||
      row.error ||
      row.signature === observed ||
      row.event?.signature === observed ||
      signature(row.observation) !== observed
    )
      return
    const previous = this.reports.get(key)
    if (previous && sameWatch(previous, row) && previous.signature === observed) return
    this.reports.set(key, {
      id: row.id,
      generation: row.generation,
      signature: observed,
      turn,
      expires: Date.now() + 60000,
      completed: false,
    })
  }
  turnEnded(c: Conversation, turn: number, reason: string) {
    if (!this.reports.size) return
    const prefix = this.prefix(c)
    for (const [key, report] of this.reports) {
      if (!key.startsWith(prefix) || report.turn !== turn) continue
      if (reason === 'completed' && Date.now() < report.expires) report.completed = true
      else this.reports.delete(key)
    }
  }
  stop(c: Conversation, watchId?: string, target?: TaskTarget) {
    const { key, row } = this.choose(c, watchId, target)
    if (!row) throw Error('ASSIST_WATCH_NOT_FOUND')
    this.reports.delete(key)
    row.state = 'stopped'
    row.generation++
    row.event = null
    this.put(key, row)
    return this.view(row)
  }
  async tick() {
    if (this.stopped || this.signal.aborted || !this.authenticated()) return
    for (const { key, row: original } of this.rows()) {
      if (this.stopped || this.signal.aborted || !this.authenticated()) return
      if (!occupiesSlot(original) || !sameWatch(this.get(key), original)) continue
      try {
        let row = original
        if (row.state === 'tracking' && Date.now() >= row.nextAt) {
          const observation = await this.read(row.target, this.signal, { key, row }),
            fresh = this.get(key)
          if (!fresh || fresh.state === 'stopped' || !sameWatch(fresh, row)) continue
          // Legacy subscriptions may already have had sufficient data at upgrade.
          fresh.metricWindowNotified ??=
            Array.isArray(fresh.observation.replyCharts) &&
            fresh.observation.replyCharts.some((chart: ReplyChart) =>
              enoughCoverage(
                chart.sampleCount,
                chart.lastStep - chart.firstStep + 1,
                fresh.observation.trainer_summary?.total_steps,
              ),
            )
          row = fresh
          row.observation = observation
          row.nextAt = Date.now() + this.delay(observation)
          row.error = null
          if (observation.outputVerification === 'unconfirmed') {
            row.registrationReads = (row.registrationReads ?? 0) + 1
            if (row.registrationReads < 3) {
              row.nextAt = Date.now() + row.registrationReads * 8000
              this.put(key, row)
              if (!row.event) continue
            } else {
              // A watch can begin on this exact terminal observation. The grace
              // period ending is itself a change, even when the version is still absent.
              row.state = 'completed'
              row.signature = ''
            }
          } else if (observation.terminal) row.state = 'completed'
          this.put(key, row)
        }
        if (!row.event && row.state === 'tracking' && row.observation.outputVerification === 'unconfirmed')
          continue
        const nextSignature = signature(row.observation, row.error)
        // Drain any older queued wake first. Never discard a pending retry.
        const report = this.reports.get(key)
        if (report && !row.event) {
          if (sameWatch(row, report) && row.state === 'completed' && report.signature === nextSignature) {
            if (!report.completed && Date.now() < report.expires) continue
            if (report.completed) {
              row.signature = nextSignature
              this.put(key, row)
            }
          }
          this.reports.delete(key)
          if (row.signature === nextSignature) continue
        }
        // Keep sampling out of the status signature. Coalesce readiness with a
        // simultaneous phase change and reuse the persisted event key on retries.
        const firstMetricWindow =
          !row.error && row.metricWindowNotified === false && hasWindow(row.observation)
        if (!row.event && (nextSignature !== row.signature || firstMetricWindow)) {
          row.event = {
            state: 'pending',
            ...(row.state === 'completed' && row.observation.terminal === true && !row.error
              ? { terminalState: row.observation.state }
              : {}),
            signature: nextSignature,
            firstMetricWindow,
            key: hash([row.id, row.generation, nextSignature, firstMetricWindow]),
          }
          this.put(key, row)
        }
        if (!row.event) continue
        const pending = row.event
        const locale = assistLocale(row.locale)
        const firstWindow = pending.firstMetricWindow === true
        const instruction = [
          replyLanguage(locale),
          'Call posttrain_assist_status directly with this watchId to verify current status. Apply the shared policy and task guidance silently.',
          ...(firstWindow
            ? ['Include the first useful chart inline if verified and not already shown.']
            : []),
          'If terminal, report the outcome and verified observation.outputModelVersionId when present. If outputVerification is unconfirmed, distinguish training success from unverified model registration. Report results with concise summary and stage tables. Never suggest looking up a verified version. Otherwise give only the change in 1-2 sentences without repeating prior tables, except for the first meaningful series. Use only precomputed metricSummaries ranges. Omit notification triggers and formatting decisions.',
          'Respect the latest user intent. Do not run code, change the current draft or submit cloud operations automatically.',
        ].join(' ')
        const receipt =
          pending.state === 'pending'
            ? await enqueueCard(
                this.wakes,
                pending.terminalState
                  ? taskCard(row.target, 'finished', pending.terminalState, locale, row.observation)
                  : undefined,
                {
                  target: { bindingId: row.bindingId },
                  idempotencyKey: pending.key,
                  event: {
                    name: 'posttrain.task.changed',
                    summary:
                      locale === 'zh-CN' ? '后训练任务状态已更新' : 'Post-training task status updated',
                    data: {
                      watchId: row.id,
                      ...(firstWindow ? { firstMetricWindow: true } : {}),
                      task: row.target,
                      locale,
                      instruction,
                    },
                  },
                },
              )
            : await this.wakes.read(required(pending.wakeId, 'WAKE_ID_REQUIRED'))
        const fresh = this.get(key)
        if (!fresh || fresh.state === 'stopped' || !sameWatch(fresh, row)) continue
        if (receipt.state === 'delivered') {
          if (pending.firstMetricWindow) fresh.metricWindowNotified = true
          fresh.signature = pending.signature
          fresh.event = null
        } else if (receipt.state === 'refused') {
          this.reports.delete(key)
          fresh.error = 'ASSIST_WAKE_REFUSED'
          fresh.state = 'stopped'
          fresh.event = null
        } else fresh.event = { ...pending, ...receipt }
        this.put(key, fresh)
      } catch (error) {
        if (this.signal.aborted || this.stopped) return
        const fresh = this.get(key)
        if (fresh && fresh.state !== 'stopped' && sameWatch(fresh, original)) {
          fresh.error = code(error)
          fresh.nextAt = Date.now() + 30000
          this.put(key, fresh)
        }
      }
    }
  }
  start() {
    const loop = async () => {
      if (this.stopped || this.signal.aborted) return
      this.cycle = this.tick()
      await this.cycle.catch(() => {})
      if (!this.stopped && !this.signal.aborted) this.timer = setTimeout(() => void loop(), 2000)
    }
    void loop()
  }
  async close() {
    this.stopped = true
    this.reports.clear()
    this.controller.abort()
    clearTimeout(this.timer)
    await this.cycle?.catch(() => {})
  }
}
