import { taskCard, enqueueCard } from '../task-navigation.js'
import { assistLocale, replyLanguage, taskSummary, type AssistLocale } from './locale.js'
import { taskTarget, type TaskMonitor } from './monitor.js'
import { createHash, randomUUID } from 'node:crypto'
import type { BoundWakes, OwnedStore, SessionWakePort } from '@agnes/extension-api'
type Row = Record<string, unknown> & {
  locale?: import('./locale.js').AssistLocale
  startAttempt?: number
  startCommandId?: string | null
  launchCwd?: string
  startWakeId?: string | null
  watchId?: string
  acceptedRemoteId?: string | null
  phase?: string
  error?: string | null
  taskPhase?: string
  state?: string
  launchProtocol?: string
  handoff?: { loginEpoch: string; operationId: string }
}
type Conversation = { session: { key: string; lane: string }; store?: OwnedStore }
export type Assistance = Row & {
  id: string
  owner: string
  scope: string
  workspaceId: string
  taskId: string
  runId: string
  attempt: number
  kind: string
  sessionId: string | null
  state: string
  wakeBinding: string | null
  lastSignature: string | null
  event: Row | null
  unread: boolean
  createdAt: string
  updatedAt: string
}
export type AssistanceReceipt = {
  id: string
  workspaceId: string
  taskId: string
  runId: string
  attempt: number
  kind: string
  sessionId: string | null
  launchPending: boolean
  state: string
  error: string | null
  unread: boolean
  taskPhase: string | null
  notification: string | null
  handoffOnly: true
  launchProtocol: string
  createdAt: string
  updatedAt: string
}
type Acceptance =
  | { state: 'accepted'; assistance: AssistanceReceipt }
  | { state: 'pending' | 'refused' | 'unknown' }
type Request = {
  owner: string
  scope: string
  workspaceId: string
  taskId: string
  runId: string
  kind: string
  handoff?: { loginEpoch: string; operationId: string }
}
type NativeOperation = Pick<Request, 'scope' | 'workspaceId' | 'runId' | 'kind' | 'owner'> & {
  loginEpoch: string
  operationId: string
}
const runKey = (scope: string, runId: string, attempt: number) =>
  'assist-run:' + hash([scope, runId, attempt])
const intentKey = (input: Pick<Request, 'scope' | 'runId'>) =>
  'assist-intent:' + hash([input.scope, input.runId])
type Runtime = {
  training: Pick<import('../training/engine.js').TrainingEngine, 'get' | 'observe'>
  cloud: Pick<import('../cloud/engine.js').CloudEngine, 'get' | 'observe'>
}
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const nativeKey = (
  scope: string,
  owner: string,
  workspaceId: string,
  loginEpoch: string,
  operationId: string,
) => 'assist-native-op:' + hash([scope, owner, workspaceId, loginEpoch, operationId])
const terminal = (r: { phase: string }) =>
  [
    'succeeded',
    'completed',
    'ready',
    'failed',
    'rejected',
    'cancelled',
    'canceled',
    'deleted',
    'expired',
  ].includes(r.phase ?? '')
const errorCode = (error: unknown) => {
  const e = error as { data?: { reason?: unknown; code?: unknown }; code?: unknown; message?: unknown }
  const v = e?.data?.reason ?? e?.data?.code ?? e?.code ?? e?.message
  return typeof v === 'string' && /^[A-Z][A-Z0-9_]{1,95}$/.test(v) ? v : 'ASSIST_UNAVAILABLE'
}
export class AssistCoordinator {
  private stopped = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private cycle: Promise<void> | undefined
  constructor(
    private store: OwnedStore,
    private wakes: BoundWakes,
    private runtime: Runtime,
    private signal: AbortSignal,
    private authenticated: () => boolean,
    private assertCurrent: () => void = () => {},
    private monitor?: TaskMonitor,
  ) {}
  private save(row: Assistance) {
    if (JSON.stringify(this.store.get('assist:' + row.id)) === JSON.stringify(row)) return
    this.assertCurrent()
    this.signal.throwIfAborted()
    row.updatedAt = new Date().toISOString()
    this.store.set('assist:' + row.id, JSON.parse(JSON.stringify(row)))
  }
  private rows() {
    const rows: Assistance[] = []
    let cursor: string | undefined
    do {
      const page = this.store.scan({ prefix: 'assist:', limit: 128, ...(cursor ? { cursor } : {}) })
      for (const r of page.rows) rows.push(r.value as Assistance)
      cursor = page.nextCursor
    } while (cursor)
    return rows
  }
  private own(id: string, owner: string) {
    const row = this.store.get('assist:' + id) as Assistance | undefined
    if (!row || row.owner !== owner) throw Error('ASSIST_ACCESS_DENIED')
    return row
  }
  all(owner: string) {
    return this.rows()
      .filter((r) => r.owner === owner)
      .map((r) => this.view(r))
  }
  private record(row: Assistance) {
    return (row.kind === 'training' ? this.runtime.training : this.runtime.cloud).get(row.scope, row.runId)
  }
  private view(row: Assistance): AssistanceReceipt {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      taskId: row.taskId,
      runId: row.runId,
      attempt: row.attempt,
      kind: row.kind,
      sessionId: row.mode === 'task-chat' && !row.chatCreated ? null : row.sessionId,
      launchPending:
        !row.inputQueued &&
        (!row.sessionId || row.mode === 'task-chat') &&
        !['stopped', 'archived'].includes(row.state),
      state: row.state,
      error: row.error ?? null,
      unread: row.unread,
      taskPhase: row.taskPhase ?? null,
      notification: row.event?.state ?? null,
      handoffOnly: true,
      launchProtocol: row.launchProtocol ?? 'legacy',
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }
  }
  list(scope: string, owner: string) {
    return this.rows()
      .filter((r) => r.scope === scope && r.owner === owner)
      .map((r) => this.view(r))
  }
  prepareRequest(input: Request) {
    if (!input.workspaceId || !['training', 'deployment', 'evaluation'].includes(input.kind))
      throw Error('ASSIST_TASK_UNSUPPORTED')
    const key = intentKey(input),
      prior = this.store.get(key) as Row | undefined
    if (prior && hash(prior) !== hash(input)) throw Error('ASSIST_BINDING_CONFLICT')
    if (!prior) this.store.set(key, JSON.parse(JSON.stringify(input)))
  }
  request(input: Request) {
    const record = (input.kind === 'training' ? this.runtime.training : this.runtime.cloud).get(
      input.scope,
      input.runId,
    )
    if (
      input.kind !== 'training' &&
      !['deployment', 'evaluation'].includes('input' in record ? record.input.operation : '')
    )
      throw Error('ASSIST_TASK_UNSUPPORTED')
    if (!record.remoteId) throw Error('ASSIST_TASK_NOT_SUBMITTED')
    const attempt = Number(('attempt' in record ? record.attempt : undefined) ?? 1),
      index = runKey(input.scope, input.runId, attempt)
    const row = this.store.transaction(() => {
      const saved = this.store.get(index) as string | undefined
      if (saved) {
        const prior = this.own(saved, input.owner)
        if (input.handoff && hash(prior.handoff ?? null) !== hash(input.handoff))
          throw Error('ASSIST_BINDING_CONFLICT')
        return prior
      }
      if (input.handoff && hash(this.store.get(intentKey(input)) ?? null) !== hash(input))
        throw Error('ASSIST_ACCESS_DENIED')
      const id = randomUUID(),
        now = new Date().toISOString(),
        row: Assistance = {
          ...input,
          mode: 'task-chat',
          handoffOnly: true,
          launchProtocol: input.handoff ? 'host-v1' : 'system-v1',
          acceptedRemoteId: record.remoteId,
          id,
          attempt,
          sessionId: null,
          state: 'awaiting-session',
          wakeBinding: null,
          lastSignature: null,
          event: null,
          unread: false,
          createdAt: now,
          updatedAt: now,
        }
      this.save(row)
      this.store.set(index, id)
      if (input.handoff)
        this.store.set(
          nativeKey(
            input.scope,
            input.owner,
            input.workspaceId,
            input.handoff.loginEpoch,
            input.handoff.operationId,
          ),
          id,
        )
      return row
    })
    return this.view(row)
  }
  private nativeOperationRow(input: NativeOperation) {
    const ref = this.store.get(
      nativeKey(input.scope, input.owner, input.workspaceId, input.loginEpoch, input.operationId),
    )
    return typeof ref === 'string' ? this.own(ref, input.owner) : undefined
  }
  private hasNativeIntent(input: NativeOperation) {
    const intent = this.store.get(intentKey(input)) as Request | undefined
    return (
      intent?.owner === input.owner &&
      intent.workspaceId === input.workspaceId &&
      intent.handoff?.loginEpoch === input.loginEpoch &&
      intent.handoff.operationId === input.operationId
    )
  }
  readAccepted(input: NativeOperation): Acceptance {
    const row = this.nativeOperationRow(input)
    if (row) {
      if (['stopped', 'archived'].includes(row.state)) return { state: 'refused' }
      return {
        state: 'accepted',
        assistance: this.view(this.nativeRecord(row.id, input.owner, input.loginEpoch)),
      }
    }
    if (!this.hasNativeIntent(input)) return { state: 'refused' }
    const record = (input.kind === 'training' ? this.runtime.training : this.runtime.cloud).get(
      input.scope,
      input.runId,
    )
    if (record.remoteId || record.phase === 'submitting') return { state: 'pending' }
    return { state: record.phase === 'unknown' ? 'unknown' : 'refused' }
  }
  needsRecovery(input: NativeOperation) {
    const row = this.nativeOperationRow(input)
    return row
      ? row.startWakeState !== 'delivered' && !['stopped', 'archived'].includes(row.state)
      : this.hasNativeIntent(input)
  }
  private nativeRecord(id: string, owner: string, loginEpoch: string) {
    const row = this.own(id, owner)
    if (row.launchProtocol !== 'host-v1' || row.handoff?.loginEpoch !== loginEpoch)
      throw Error('ASSIST_ACCESS_DENIED')
    if (['stopped', 'archived'].includes(row.state)) throw Error('ASSIST_STOPPED')
    const record = this.record(row)
    if (
      !row.acceptedRemoteId ||
      record.remoteId !== row.acceptedRemoteId ||
      Number(('attempt' in record ? record.attempt : undefined) ?? 1) !== row.attempt
    )
      throw Error('ASSIST_TASK_NOT_SUBMITTED')
    return row
  }
  // A refused Host target is final for its taskRef. Only an explicit retry may replace
  // an unstarted reference. Never rotate after startHandoff claimed a session, even on timeout.
  private unstarted(id: string, scope: string, owner: string, workspaceId: string) {
    const row = this.own(id, owner)
    if (
      row.scope !== scope ||
      row.workspaceId !== workspaceId ||
      row.state !== 'awaiting-session' ||
      row.sessionId ||
      row.chatCreated ||
      row.inputQueued ||
      row.startWakeId ||
      row.watchId ||
      !row.handoff ||
      this.store.get(runKey(scope, row.runId, row.attempt)) !== id
    )
      throw Error('ASSIST_ACCESS_DENIED')
    return this.nativeRecord(id, owner, row.handoff.loginEpoch)
  }
  async retry(
    id: string,
    scope: string,
    owner: string,
    workspaceId: string,
    loginEpoch: string,
    signal: AbortSignal,
  ) {
    const prior = this.unstarted(id, scope, owner, workspaceId)
    const target = this.target(prior)
    await this.monitors().verifyAccess(target, signal)
    return this.store.transaction(() => {
      signal.throwIfAborted()
      const row = this.unstarted(id, scope, owner, workspaceId)
      if (hash(this.target(row)) !== hash(target)) throw Error('ASSIST_TASK_NOT_SUBMITTED')
      if (!row.handoff) throw Error('ASSIST_ACCESS_DENIED')
      const next = { ...row, id: randomUUID(), handoff: { ...row.handoff, loginEpoch } }
      row.state = 'archived'
      this.save(row)
      this.save(next)
      this.store.set(runKey(scope, row.runId, row.attempt), next.id)
      this.store.set(nativeKey(scope, owner, workspaceId, loginEpoch, row.handoff.operationId), next.id)
      return { id: next.id, launchProtocol: 'host-v1' }
    })
  }
  prepareHandoff(id: string, owner: string, loginEpoch: string, locale: string) {
    const row = this.nativeRecord(id, owner, loginEpoch)
    return {
      title: taskSummary(row.kind, row.acceptedRemoteId ?? row.runId, assistLocale(locale)),
      input: { assistanceId: id, loginEpoch, locale: assistLocale(locale) },
    }
  }
  async startHandoff(input: {
    id: string
    owner: string
    loginEpoch: string
    sessionId: string
    locale?: string
    wake: SessionWakePort | undefined
    bindWake: SessionWakePort['bind']
    signal: AbortSignal
  }) {
    const { id, owner, loginEpoch, sessionId, locale, wake, bindWake, signal } = input
    this.store.transaction(() => {
      signal.throwIfAborted()
      const row = this.nativeRecord(id, owner, loginEpoch)
      if (row.sessionId && row.sessionId !== sessionId) throw Error('ASSIST_CONVERSATION_CONFLICT')
      row.sessionId = sessionId
      row.chatCreated = true
      row.locale ??= assistLocale(locale)
      if (row.startWakeState === 'refused') {
        row.startAttempt = (row.startAttempt ?? 0) + 1
        row.startWakeState = null
        row.startWakeId = null
      }
      this.save(row)
    })
    return this.kickoff(id, owner, sessionId, wake, signal, { loginEpoch, bindWake })
  }
  /** Creation uses an existing client SDK; only this admitted service allocates a task's stable session identity. */
  launch(
    id: string,
    owner: string,
    stage: 'prepare' | 'created' | 'submitted' | 'failed',
    cwd?: string,
    sessionId?: string,
    locale?: string,
  ) {
    const row = this.own(id, owner)
    if (['stopped', 'archived'].includes(row.state)) throw Error('ASSIST_STOPPED')
    if (row.launchProtocol === 'host-v1') throw Error('ASSIST_ACCESS_DENIED')
    if (row.mode !== 'task-chat' && row.sessionId)
      return {
        sessionId: row.sessionId,
        startCommandId: null,
        cwd: null,
        agent: '@agh/posttrain-plugin#task-assistant',
        title: null,
        alreadyQueued: true,
      }
    if (stage === 'failed') {
      if (!row.inputQueued) {
        if (row.state !== 'completed') row.state = 'connection-failed'
        row.error = 'ASSIST_CHAT_CREATION_FAILED'
        row.unread = true
        this.save(row)
      }
      return {
        sessionId: row.sessionId,
        startCommandId: row.startCommandId ?? null,
        cwd: row.launchCwd ?? null,
        agent: '@agh/posttrain-plugin#task-assistant',
        title: null,
        alreadyQueued: !!row.inputQueued,
      }
    }
    if (stage === 'prepare') {
      row.locale ??= assistLocale(locale)
      if (row.startWakeState === 'refused') {
        row.startAttempt = (row.startAttempt ?? 0) + 1
        row.startWakeState = null
        row.startWakeId = null
        row.startCommandId = null
      }
      row.startCommandId ??= randomUUID()
      if (!row.launchCwd) {
        if (!cwd?.trim()) throw Error('ASSIST_WORKSPACE_UNAVAILABLE')
        row.launchCwd = cwd
      }
      row.mode = 'task-chat'
      row.sessionId ??= randomUUID()
      if (!row.wakeBinding && row.state !== 'completed') row.state = 'connecting'
    } else {
      if (!row.sessionId || sessionId !== row.sessionId || !row.launchCwd)
        throw Error('ASSIST_CONVERSATION_CONFLICT')
      row.chatCreated = true
      if (stage === 'submitted' && !row.inputQueued) throw Error('ASSIST_START_UNCONFIRMED')
      if (!row.wakeBinding && row.state !== 'completed') row.state = 'waiting-agent'
    }
    row.error = null
    if (row.state !== 'completed') row.unread = false
    this.save(row)
    return {
      sessionId: row.sessionId,
      startCommandId: row.startCommandId ?? null,
      cwd: row.launchCwd ?? null,
      agent: '@agh/posttrain-plugin#task-assistant',
      title: taskSummary(row.kind, this.target(row).taskId, assistLocale(row.locale)),
      alreadyQueued: !!row.inputQueued,
    }
  }
  async kickoff(
    id: string,
    owner: string,
    sessionId: string,
    wake: SessionWakePort | undefined,
    signal: AbortSignal,
    handoff?: { loginEpoch: string; bindWake: SessionWakePort['bind'] },
  ) {
    let row = this.own(id, owner)
    const check = () => {
      this.assertCurrent()
      signal.throwIfAborted()
      row = handoff ? this.nativeRecord(id, owner, handoff.loginEpoch) : this.own(id, owner)
      if (['stopped', 'archived'].includes(row.state)) throw Error('ASSIST_STOPPED')
      if (
        (row.launchProtocol === 'host-v1') !== Boolean(handoff) ||
        row.mode !== 'task-chat' ||
        !row.chatCreated ||
        row.sessionId !== sessionId
      )
        throw Error('ASSIST_ACCESS_DENIED')
    }
    check()
    if (row.startWakeState === 'refused') throw Error('ASSIST_START_RETRY_REQUIRED')
    if (row.inputQueued) return { sessionId, queued: true, wakeId: row.startWakeId ?? null }
    if (!wake) throw Error('ASSIST_WAKE_UNAVAILABLE')
    const binding = await (handoff ? handoff.bindWake() : wake.bind())
    check()
    row.wakeBinding = binding.bindingId
    this.save(row)
    const accepted = this.record(row),
      task = this.target(row, accepted),
      conversation = { session: { key: sessionId, lane: 'main' } }
    // The user's admitted opt-in owns this bounded read/subscription. It authorizes no cloud mutation.
    let watched: ReturnType<TaskMonitor['current']> | Awaited<ReturnType<TaskMonitor['watchAccepted']>>
    if (row.watchId) {
      watched = this.monitors().current(conversation, row.watchId)
      check()
      if (watched.state === 'stopped') throw Error('ASSIST_TRACKING_STOPPED')
    } else {
      watched = await this.monitors().watchAccepted(
        conversation,
        wake,
        signal,
        task,
        { phase: accepted.phase, terminal: terminal(accepted) },
        assistLocale(row.locale),
      )
      try {
        check()
      } catch (error) {
        this.monitors().stop(conversation, watched.watchId)
        throw error
      }
      row.watchId = watched.watchId
      this.save(row)
    }
    const locale = watched.locale
    // Use only the local, authorized run snapshot for the receipt. Once polling
    // has started, a retry must prefer the monitor's newer measurements.
    const snapshot =
      watched.observation.source === 'submission-receipt' &&
      ('input' in accepted ? accepted.input.operation : accepted.kind) === task.kind
        ? 'observation' in accepted
          ? accepted.observation
          : undefined
        : undefined
    const card = taskCard(
      task,
      watched.terminal ? 'finished' : 'tracking',
      watched.observation.state,
      locale,
      snapshot ?? watched.observation,
    )
    const receipt = await enqueueCard(this.wakes, card, {
      target: binding,
      idempotencyKey: row.id + ':start:' + String(row.startAttempt ?? 0),
      event: {
        name: 'posttrain.assist.started',
        summary: taskSummary(task.kind, task.taskId, locale),
        data: {
          assistanceId: row.id,
          task,
          watchId: watched.watchId,
          locale,
          instruction:
            replyLanguage(locale) +
            ' Use the posttrain-assist skill. Tracking is already registered by the admitted workbench opt-in. Call posttrain_assist_status directly with this watchId to verify current facts, then acknowledge submission and status. Apply the shared policy and task guidance silently. Omit notification triggers and formatting decisions. If telemetry is temporarily unavailable, the backend submission receipt still proves acceptance; explain the missing observation and leave background tracking active. Do not run code or register another watch for this initial handoff. Queued tasks are accepted tasks; report terminal results honestly. This ordinary chat may freely handle other tasks, using its own drafts. Never link the source workbench scope or resubmit the original task. Future cloud writes still require user intent and native approval.',
        },
      },
    })
    check()
    if (receipt.state === 'refused') {
      row.startWakeState = 'refused'
      row.error = 'ASSIST_WAKE_REFUSED'
      this.save(row)
      throw Error('ASSIST_WAKE_REFUSED')
    }
    row.inputQueued = true
    row.startWakeId = receipt.wakeId
    row.startWakeState = receipt.state
    row.error = null
    row.state = 'handed-off'
    this.save(row)
    return { sessionId, queued: true, wakeId: receipt.wakeId }
  }
  private target(row: Assistance, record = this.record(row)) {
    return taskTarget({
      kind: row.kind,
      projectId: ('spec' in record ? record.spec : record.input)?.projectId,
      taskId: record.remoteId,
    })
  }
  private resolve(c: Conversation, id?: string) {
    if (c.session?.lane !== 'main') throw Error('ASSIST_ACCESS_DENIED')
    const rows = this.rows().filter(
      (r) => r.sessionId === c.session.key && r.chatCreated !== false && (!id || r.id === id),
    )
    if (rows.length !== 1) throw Error(id ? 'ASSIST_ACCESS_DENIED' : 'ASSIST_TASK_REQUIRED')
    return rows[0]
  }
  private monitors() {
    if (!this.monitor) throw Error('ASSIST_MONITOR_UNAVAILABLE')
    return this.monitor
  }
  async watch(
    c: Conversation,
    wake: SessionWakePort | undefined,
    signal: AbortSignal,
    id?: string,
    locale?: AssistLocale,
  ) {
    const row = this.resolve(c, id)
    return this.monitors().watch(c, wake, signal, this.target(row), locale, row.locale)
  }
  async status(c: Conversation, _refresh: boolean, signal: AbortSignal, id?: string, locale?: AssistLocale) {
    const row = this.resolve(c, id)
    return this.monitors().status(c, signal, undefined, this.target(row), locale, row.locale)
  }
  async stopFromSession(c: Conversation, id?: string) {
    const row = this.resolve(c, id)
    return this.monitors().stop(c, undefined, this.target(row))
  }
  stop(id: string, owner: string) {
    const row = this.own(id, owner)
    if (row.inputQueued) throw Error('ASSIST_HANDOFF_COMPLETE')
    row.state = 'stopped'
    row.unread = false
    row.wakeBinding = null
    row.event = null
    this.save(row)
    return this.view(row)
  }
  action(id: string, owner: string, action: 'retry' | 'stop' | 'read') {
    const row = this.own(id, owner)
    if (action === 'stop') return this.stop(id, owner)
    if (action === 'read') {
      row.unread = false
      this.save(row)
      return this.view(row)
    }
    if (['stopped', 'archived'].includes(row.state)) throw Error('ASSIST_STOPPED')
    row.state = row.wakeBinding ? 'tracking' : 'awaiting-session'
    row.error = null
    this.save(row)
    return this.view(row)
  }
  async tick() {
    if (!this.authenticated() || this.stopped || this.signal.aborted) return
    let cursor: string | undefined
    do {
      const page = this.store.scan({ prefix: 'assist-intent:', limit: 128, ...(cursor ? { cursor } : {}) })
      for (const pending of page.rows) {
        const input = pending.value as Request
        try {
          const record = (input.kind === 'training' ? this.runtime.training : this.runtime.cloud).get(
            input.scope,
            input.runId,
          )
          if (record.remoteId) {
            this.request(input)
            this.store.delete(pending.key)
          } else if (terminal(record)) this.store.delete(pending.key)
        } catch {}
      }
      cursor = page.nextCursor
    } while (cursor)
    for (let row of this.rows()) {
      if (this.stopped || this.signal.aborted || !this.authenticated()) return
      if (['stopped', 'archived'].includes(row.state)) continue
      try {
        if (row.startWakeId && row.startWakeState === 'queued') {
          const start = await this.wakes.read(row.startWakeId)
          row = this.own(row.id, row.owner)
          if (['stopped', 'archived'].includes(row.state)) continue
          row.startWakeState = start.state
          if (start.state === 'refused') {
            row.inputQueued = false
            row.state = 'connection-failed'
            row.error = 'ASSIST_WAKE_REFUSED'
            row.unread = true
            row.wakeBinding = null
            this.save(row)
            continue
          }
          this.save(row)
        }
        if (!row.inputQueued && terminal(this.record(row)) && row.state !== 'connection-failed') {
          row.taskPhase = this.record(row).phase
          row.unread = true
          this.save(row)
        }
      } catch (error) {
        const fresh = this.store.get('assist:' + row.id) as Assistance
        if (fresh && !['stopped', 'archived'].includes(fresh.state)) {
          fresh.error = errorCode(error)
          this.save(fresh)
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
    clearTimeout(this.timer)
    await this.cycle
  }
}
