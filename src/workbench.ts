import { required } from './contracts/required.js'
import type { OperationContext as ToolContext } from './operations/context.js'
import type { EvalBenchmarkRecord } from './eval-benchmark.js'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { UiSurface } from '@agnes/protocol'
import { validIntelligentSurface } from '@agnes/protocol'
import type { Plan } from './planning/contracts.js'
import { keyFor, read, type StateContext } from './planning/state.js'
import { surfaceFor } from './planning/workbench.js'
import type { RunRecord } from './training/contracts.js'
import { executionSurface } from './training/workbench.js'
import { isRetiredCloudOperation, labels, type CloudRecord } from './cloud/contracts.js'
import { cloudSurface } from './cloud/workbench.js'

export type WorkbenchFacts = {
  plan?: Plan
  executions?: RunRecord[]
  cloud?: CloudRecord[]
  benchmarks?: EvalBenchmarkRecord[]
}
export type PresentWorkbench = (context: ToolContext, facts: WorkbenchFacts) => Promise<boolean>
type Handle = { native?: true; id: string; revision: number; closed?: { id: string; revision: number }[] }
type Entry = {
  id: string
  group: string
  version: number
  createdAt: string
  updatedAt: string
  phase: string
  operation?: string
  view: UiSurface
}
type Step = {
  id: string
  label: string
  state: string
  status: string
  description?: string
  details?: string
  checkedAt?: string
}
const running = new Set([
  'importing',
  'checking',
  'submitting',
  'accepted',
  'queued',
  'running',
  'uploading',
  'verifying',
  'preparing',
  'starting',
  'deleting',
])
const failed = new Set(['failed', 'rejected', 'invalid', 'expired', 'verify_unavailable', 'blocked'])
const completed = new Set([
  'confirmed-draft',
  'succeeded',
  'completed',
  'ready',
  'deleted',
  'cancelled',
  'canceled',
  'active',
  'released',
  'retired',
])
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24)
const refKey = (context: StateContext) => `workbench:${keyFor(context)}`
const prefix = (context: StateContext) => `workbench-entry:${keyFor(context)}:`
const queues = new Map<string, Promise<unknown>>()
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export const workbenchHandle = (context: StateContext) =>
  context.store?.get(refKey(context)) as unknown as Handle | undefined
function entries(context: StateContext) {
  const result: Entry[] = []
  let cursor: string | undefined
  do {
    const page = required(context.store, 'STORE_UNAVAILABLE').scan({
      prefix: prefix(context),
      limit: 128,
      ...(cursor ? { cursor } : {}),
    })
    result.push(...page.rows.map((row) => row.value as unknown as Entry))
    cursor = page.nextCursor
  } while (cursor)
  return result
}
function stepRows(view: UiSurface): Step[] {
  return view.components
    .filter((component) => component.kind === 'steps')
    .flatMap((component) => {
      const rows = 'dataKey' in component ? view.data[component.dataKey] : undefined
      return Array.isArray(rows) ? (rows as unknown as Step[]) : []
    })
}
function description(entry: Entry) {
  const metrics = entry.view.components
    .flatMap((component) => {
      if (component.kind !== 'detail-card' || !('fields' in component)) return []
      const value = entry.view.data[component.dataKey]
      if (!value || typeof value !== 'object' || Array.isArray(value)) return []
      return component.fields.map((field) => `${field.label ?? field.key}：${String(value[field.key] ?? '')}`)
    })
    .join(' · ')
  const steps = stepRows(entry.view)
    .map(
      (step) =>
        `${step.label}${step.description ? `：${step.description}` : ''}${step.details ? `\n${step.details}` : ''}`,
    )
    .join('\n')
  return [metrics, steps].filter(Boolean).join('\n')
}

// Older saved cloud views have only a title. Never infer retirement for training or plan records.
const historicalTitles = new Set(
  Object.entries(labels)
    .filter(([op]) => isRetiredCloudOperation(op))
    .map(([, title]) => title),
)
function historical(entry: Entry) {
  return (
    entry.id.startsWith('cloud-') &&
    (entry.operation === undefined
      ? historicalTitles.has(entry.view.title)
      : isRetiredCloudOperation(entry.operation))
  )
}

/** Pure presentation. Each actual training is a distinct group; only retries of the same cloud intent share a row. */
export function combinedSurface(all: Entry[], id: string, revision: number): UiSurface {
  const grouped = new Map<string, Entry[]>()
  for (const entry of all.sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  )) {
    const group = grouped.get(entry.group) ?? []
    group.push(entry)
    grouped.set(entry.group, group)
  }
  const groups = [...grouped].map(([key, attempts]) => {
    const ordered = attempts.sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    )
    const selected =
      ordered.filter((entry) => running.has(entry.phase) || entry.phase === 'unknown').at(-1) ??
      ordered.filter((entry) => entry.phase !== 'prepared').at(-1) ??
      required(ordered.at(-1), 'EMPTY_SEQUENCE')
    return { key, attempts: ordered, selected, createdAt: ordered[0].createdAt }
  })
  const current = groups.filter((group) => !historical(group.selected))
  const trainings = current.filter(
    (group) => group.selected.id.startsWith('execution-') && group.selected.view.title === '模型训练',
  )
  const title = (entry: Entry) =>
    trainings.length > 1 && trainings.some((group) => group.selected.id === entry.id)
      ? `模型训练 · 第 ${trainings.findIndex((group) => group.selected.id === entry.id) + 1} 次`
      : entry.view.title
  const active = current.filter(
    (group) => running.has(group.selected.phase) || group.selected.phase === 'unknown',
  )
  const focus = (active.length ? active.slice(-2) : current.slice(-1)).map((group) => group.selected)
  const latest = focus.at(-1)
  const state =
    typeof latest?.view.data.state === 'string'
      ? latest.view.data.state
      : (latest?.view.summary ?? '只读历史')
  const rows: Step[] = groups.map((group) => {
    const entry = group.selected
    if (historical(entry))
      return {
        id: `flow-${hash(group.key)}`,
        label: title(entry),
        state: 'pending',
        status: 'history',
        description: entry.view.summary || entry.phase,
        details: description(entry).slice(0, 1800),
        checkedAt: entry.updatedAt,
      }
    const attempts = group.attempts
    const executed = attempts.filter((item) => item.phase !== 'prepared').length
    const errors = attempts.filter((item) => failed.has(item.phase)).length
    const history =
      attempts.length > 1
        ? attempts
            .slice(-12)
            .map(
              (item, i) =>
                `第 ${Math.max(1, attempts.length - 11) + i} 次 · ${item.createdAt} · ${item.view.summary}\n${description(item)}`,
            )
            .join('\n\n')
        : description(entry)
    return {
      id: `flow-${hash(group.key)}`,
      label: title(entry),
      state: failed.has(entry.phase) ? 'error' : completed.has(entry.phase) ? 'done' : 'active',
      status: ['cancelled', 'canceled'].includes(entry.phase)
        ? 'cancelled'
        : failed.has(entry.phase)
          ? 'failed'
          : completed.has(entry.phase)
            ? 'completed'
            : entry.phase === 'unknown'
              ? 'unknown'
              : entry.phase === 'paused'
                ? 'paused'
                : running.has(entry.phase)
                  ? 'running'
                  : 'queued',
      description:
        `${entry.view.summary ?? ''}${attempts.length > 1 ? ` · ${executed} 次执行，${errors} 次失败，${attempts.length - executed} 次待执行` : ''}`.slice(
          0,
          300,
        ),
      checkedAt: entry.updatedAt,
      details:
        `${attempts.length > 12 ? `最近 12 次记录（共 ${attempts.length} 次）\n` : ''}${history}`.slice(
          0,
          1800,
        ),
    }
  })
  const visible = rows.slice(-31)
  if (rows.length > 31)
    visible.unshift({
      id: 'earlier',
      label: `较早记录 · ${rows.length - 31} 项`,
      state: 'done',
      status: 'completed',
      description: `展开查看其中最近 ${Math.min(20, rows.length - 31)} 项结果`,
      details: rows
        .slice(0, -31)
        .slice(-20)
        .map((row) => `${row.label}：${row.description}`)
        .join('\n')
        .slice(0, 1800),
    })
  const components: UiSurface['components'] = [
    { id: 'state', kind: 'status', dataKey: 'state' },
    { id: 'flow', kind: 'steps', title: '流程记录', dataKey: 'flow' },
  ]
  const data: UiSurface['data'] = { state, flow: clone(visible) }
  // Current task details are already expanded. Stable, per-record namespaces keep parallel metrics apart.
  for (const entry of focus) {
    const namespace = `task-${hash(entry.id)}`
    const heading = `${namespace}-heading`
    data[heading] = title(entry)
    components.push({ id: heading, kind: 'text', title: '当前任务', dataKey: heading })
    for (const original of entry.view.components
      .filter((component) => component.kind !== 'status')
      .slice(0, 12)) {
      if (!('dataKey' in original) || !original.dataKey) continue
      const key = `${namespace}-${original.dataKey}`
      let value = clone(entry.view.data[original.dataKey])
      if (original.kind === 'chart' && Array.isArray(value)) value = value.slice(-64)
      data[key] = value
      components.push({ ...original, id: `${namespace}-${original.id}`, dataKey: key })
    }
  }
  const surface: UiSurface = {
    id,
    revision,
    title: '后训练工作台',
    summary: latest?.view.summary ?? state,
    placement: { inline: false, workbench: true, preferred: 'workbench' },
    actions: [],
    components,
    data,
  }
  // Respect the existing 32 KiB native surface contract; detailed business history stays in its owning records.
  while (Buffer.byteLength(JSON.stringify(surface)) > 30_000) {
    const longest = visible
      .filter((row) => (row.details?.length ?? 0) > 120)
      .sort((a, b) => (b.details?.length ?? 0) - (a.details?.length ?? 0))[0]
    if (!longest?.details) break
    longest.details = longest.details.slice(0, Math.floor(longest.details.length / 2)) + '…'
    data.flow = clone(visible)
  }
  return surface
}

/** Pure read projection. The service and publisher use the same session/lane identity. */
function projectEntries(context: StateContext, input: WorkbenchFacts = {}) {
  const queueKey = keyFor(context),
    facts = { ...input, plan: input.plan ?? read(context) }
  // Older versions persisted form autosaves as workflow entries. Hide them without deleting drafts.
  const visible = (entry: Entry) =>
    entry.phase !== 'draft' &&
    !entry.id.startsWith('draft-') &&
    (!entry.id.startsWith('plan-') || entry.phase === 'confirmed-draft')
  const stored = new Map(
    entries(context)
      .filter(visible)
      .filter((entry) => entry.view?.title)
      .map((entry) => [entry.id, entry]),
  )
  const all = new Map(stored)
  const add = (entry: Entry) => {
    const previous = all.get(entry.id)
    if (previous && previous.version > entry.version) return
    all.set(entry.id, clone({ ...entry, createdAt: previous?.createdAt ?? entry.createdAt }))
  }
  if (facts.plan?.phase === 'confirmed-draft') {
    const plan = facts.plan
    if (read(context)?.operation === plan.operation) {
      add({
        id: `plan-${plan.id}`,
        group: `plan-${plan.id}`,
        version: plan.revision,
        createdAt:
          plan.checks
            .map((check) => check.checkedAt)
            .filter((at): at is string => Boolean(at))
            .sort()[0] ?? plan.updatedAt,
        updatedAt: plan.updatedAt,
        phase: plan.phase,
        view: surfaceFor(plan, 'plan', 1),
      })
    }
  }
  for (const record of facts.executions ?? []) {
    if (record.scope !== queueKey) continue
    add({
      id: `execution-${record.id}`,
      group: `execution-${record.id}`,
      version: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      phase: record.phase,
      view: executionSurface(record, 'execution', 1),
    })
  }
  for (const record of facts.cloud ?? []) {
    // An unknown persisted operation has no display contract. Keep the other tasks visible.
    if (record.scope !== queueKey || !Object.hasOwn(labels, record.input?.operation)) continue
    const group = ['planned-training', 'chat'].includes(record.input.operation)
      ? `cloud-${record.id}`
      : `cloud-${hash(
          record.input.operation === 'freeze-benchmark'
            ? {
                operation: record.input.operation,
                project: record.input.projectId,
                name: record.input.name,
                dataset: record.input.datasetRunId,
                local: record.input.localBenchmarkRunId,
                catalog: record.input.catalogId,
              }
            : record.input,
        )}`
    add({
      id: `cloud-${record.id}`,
      group,
      version: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      phase: record.phase,
      operation: record.input.operation,
      view: cloudSurface(record, 'cloud', 1),
    })
  }
  for (const record of facts.benchmarks ?? []) {
    if (record.scope !== queueKey) continue
    const ready = record.phase === 'ready'
    const state = ready
      ? '题集已登记'
      : record.phase === 'prepared'
        ? '题集已准备'
        : record.phase === 'importing'
          ? '正在登记题集'
          : '登记结果待核对'
    const view: UiSurface = {
      id: 'eval-benchmark',
      revision: 1,
      title: '评测题集',
      summary: `${state} · ${record.name} · ${record.caseCount} 条`,
      actions: [],
      placement: { inline: false, workbench: true, preferred: 'workbench' },
      components: [
        { id: 'state', kind: 'status', dataKey: 'state' },
        { id: 'steps', kind: 'steps', dataKey: 'steps' },
      ],
      data: {
        state,
        steps: [
          {
            id: 'prepare',
            label: '整理评测数据',
            state: 'done',
            status: 'completed',
            description: `${record.name} · ${record.caseCount} 条`,
            checkedAt: record.createdAt,
          },
          ...(record.phase === 'prepared'
            ? []
            : [
                {
                  id: 'import',
                  label: '登记评测题集',
                  state: ready ? 'done' : 'active',
                  status: ready ? 'completed' : record.phase === 'importing' ? 'running' : 'unknown',
                  description: ready ? `${record.caseCount} 条 · ${record.versionId}` : state,
                  checkedAt: record.updatedAt,
                },
              ]),
        ],
      },
    }
    add({
      id: `eval-${record.id}`,
      group: `eval-${record.id}`,
      version: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      phase: record.phase,
      view,
    })
  }
  return { all: [...all.values()], stored }
}

export function readWorkbench(context: StateContext, input: WorkbenchFacts = {}) {
  return workbenchSnapshot(projectEntries(context, input).all)
}

function workbenchSnapshot(all: Entry[]) {
  if (!all.length) return { state: 'empty', revision: 'empty', view: null }
  try {
    const surface = combinedSurface(all, 'posttrain-native', 1)
    if (!validIntelligentSurface(surface)) throw Error('POSTTRAIN_VIEW_INVALID')
    const view = { components: surface.components, data: surface.data }
    return { state: 'ready', revision: hash(view), view }
  } catch {
    return { state: 'unavailable', revision: 'unavailable', view: null }
  }
}

/** Persist display facts, then retire only this lane's known old UI surfaces. Never render/update a generic surface. */
export async function publishWorkbench(
  context: ToolContext,
  input: WorkbenchFacts = {},
  _reopen = false,
): Promise<boolean> {
  if (!context.store) throw Error('POSTTRAIN_STORE_UNAVAILABLE')
  const queueKey = keyFor(context),
    predecessor = queues.get(queueKey) ?? Promise.resolve()
  const work = predecessor
    .catch(() => {})
    .then(async () => {
      context.signal.throwIfAborted()
      const store = required(context.store, 'STORE_UNAVAILABLE'),
        previous = workbenchHandle(context),
        closed = clone(previous?.closed ?? [])
      const { all, stored } = projectEntries(context, input)
      // An intentionally empty activity feed is a successful projection, not a UI failure.
      if (!all.length) return true
      if (workbenchSnapshot(all).state !== 'ready') return false
      // Each Host write checks the whole namespace. Compare the final projection, including
      // metrics that can change without a new record revision.
      const changed = all.filter((entry) => !isDeepStrictEqual(stored.get(entry.id), entry))
      const legacy = new Map<string, Handle & { key?: string }>()
      const remember = (value: unknown, key?: string) => {
        const handle = value as Handle | undefined
        if (
          handle &&
          !handle.native &&
          handle.id &&
          Number.isSafeInteger(handle.revision) &&
          !closed.some((item) => item.id === handle.id && item.revision === handle.revision)
        )
          legacy.set(handle.id, { ...handle, ...(key ? { key } : {}) })
      }
      remember(previous)
      remember(read(context)?.ui)
      for (const record of input.executions ?? [])
        if (record.scope === queueKey) {
          const key = `execution-ui:${record.id}`
          remember(store.get(key), key)
        }
      for (const record of input.cloud ?? [])
        if (record.scope === queueKey) {
          const key = `cloud-ui:${record.id}`
          remember(store.get(key), key)
        }
      if (!changed.length && previous?.native && !legacy.size) return true
      const handle: Handle = {
        native: true,
        id: previous?.id ?? `posttrain-workbench-${randomUUID()}`,
        revision: (previous?.revision ?? 0) + 1,
        closed,
      }
      try {
        store.transaction(() => {
          for (const entry of changed) store.set(prefix(context) + entry.id, clone(entry))
          store.set(refKey(context), clone(handle))
        })
      } catch {
        context.signal.throwIfAborted()
        return false
      }
      let retired = false
      for (const old of legacy.values()) {
        try {
          const result = await context.tools.invoke(
            'ui_close',
            { surfaceId: old.id, expectedRevision: old.revision, reason: '已迁移到插件后训练工作台' },
            { signal: context.signal },
          )
          if (!result.isError) {
            if (old.key) store.delete(old.key)
            retired = true
            closed.push({ id: old.id, revision: old.revision })
            if (closed.length > 64) closed.splice(0, closed.length - 64)
          }
        } catch {
          context.signal.throwIfAborted()
        }
      }
      if (retired) store.set(refKey(context), clone(handle))
      return true
    })
  queues.set(queueKey, work)
  try {
    return await work
  } finally {
    if (queues.get(queueKey) === work) queues.delete(queueKey)
  }
}
