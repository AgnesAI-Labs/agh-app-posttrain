import type { Row, Area } from './visual-model.js'
export const activeStates = new Set([
  'waiting_resources',
  'pending',
  'checking',
  'checking_data',
  'preparing_model',
  'training',
  'delivering',
  'cancelling',
  'accepted',
  'queued',
  'running',
  'preparing',
  'starting',
  'uploading',
  'downloading',
  'validating',
  'freezing',
  'verifying',
  'submitting',
  'importing',
  'deleting',
  'releasing',
])
// Only live tasks can wait for progress. A completed counter is still useful in history.
export function showProgress(phase: string, terminal: boolean, progress: Row) {
  const measured = Number.isFinite(progress.percent)
  if (['expired', 'stopped', 'released', 'ready', 'deleted'].includes(phase)) return false
  return measured || (!terminal && (activeStates.has(phase) || waiting.has(phase)))
}
const waiting = new Set([
  'pending',
  'accepted',
  'queued',
  'waiting',
  'waiting_resources',
  'waiting_for_resources',
])
export function heartbeatActive(state: string, stage?: string) {
  return activeStates.has(state) && !waiting.has(state) && !waiting.has(stage ?? '')
}
export function recordArea(r: Row): Area {
  if (
    [
      'project-create',
      'member-invite',
      'member-role',
      'member-remove',
      'invitation-answer',
      'token-issue',
      'token-revoke',
      'benchmark-default',
    ].includes(r.operation ?? '')
  )
    return 'management'
  if (['evaluation-scale', 'evaluation-cancel'].includes(r.operation ?? '')) return 'evaluation'
  return r.kind === 'training'
    ? 'training'
    : r.kind === 'upload' ||
        r.kind === 'dataset' ||
        r.kind === 'benchmark' ||
        ['freeze-benchmark', 'benchmark-archive-retry'].includes(r.operation ?? '')
      ? 'data'
      : r.operation === 'evaluation'
        ? 'evaluation'
        : 'models'
}
export function taskRows(state: Row, project: string, area: Area, remote: Row[]) {
  const local = [
    ...(state.refs?.training ?? []),
    ...(state.refs?.cloud ?? []).map((r: Row) => ({ ...r, kind: 'cloud' })),
    ...(state.refs?.benchmarks ?? []).map((r: Row) => ({ ...r, kind: 'benchmark' })),
  ]
    .filter((r) => (!r.projectId || r.projectId === project) && recordArea(r) === area)
    .map((r) => ({
      ...r,
      key: `local:${r.kind}:${r.operation ?? ''}:${r.runId}`,
      local: true,
      id: r.remoteId ?? r.runId,
    }))
  const identity = (r: Row) =>
    `${r.projectId ?? project}:${r.kind === 'upload' ? 'dataset' : (r.operation ?? r.kind)}:${r.kind === 'upload' ? (r.datasetId ?? r.dataset?.id ?? 'upload:' + r.runId) : (r.remoteId ?? r.id)}`
  const remoteById = new Map(remote.map((r) => [identity(r), r]))
  const merged = local.map((r) => {
    const match = r.remoteId || r.datasetId ? remoteById.get(identity(r)) : undefined
    return match
      ? {
          ...match,
          ...r,
          ...(r.kind === 'upload' && match.phase === 'invalid' ? { phase: 'invalid' } : {}),
          samples: match.samples ?? r.samples,
          completedCases: match.completedCases ?? r.completedCases,
          totalCases: match.totalCases ?? r.totalCases,
          format: match.format ?? r.format,
          caseCount: match.caseCount ?? r.caseCount,
          cloudPhase: match.phase,
        }
      : r
  })
  const ids = new Set(local.filter((r) => r.remoteId || r.datasetId).map(identity))
  return [...merged, ...remote.filter((r) => !ids.has(identity(r)))].sort((a, b) =>
    String(b.createdAt ?? b.updatedAt ?? '').localeCompare(String(a.createdAt ?? a.updatedAt ?? '')),
  )
}
export function remoteRows(query: string, value: Row, projectId: string): Row[] {
  return (value.items ?? [])
    .map((r: Row) => {
      const kind =
        query === 'list_training_jobs'
          ? 'training'
          : query === 'list_datasets'
            ? 'dataset'
            : query === 'list_project_models'
              ? 'model'
              : 'cloud'
      const operation =
        query === 'list_deployments'
          ? 'deployment'
          : query === 'list_evaluations'
            ? 'evaluation'
            : query === 'list_model_imports'
              ? 'model-import'
              : query === 'list_project_benchmarks'
                ? 'freeze-benchmark'
                : undefined
      const id = r.id ?? r.deploymentId ?? r.cloudJobId ?? r.importId ?? r.benchmarkVersionId
      return {
        ...r,
        id,
        remoteId: id,
        kind,
        operation,
        projectId,
        key: `remote:${projectId}:${kind}:${operation ?? ''}:${id}`,
        phase:
          r.state ??
          r.status ??
          (operation === 'freeze-benchmark' &&
          r.benchmarkVersionId &&
          r.snapshotDigest &&
          Number(r.caseCount) > 0
            ? 'ready'
            : kind === 'model'
              ? r.ready_at
                ? 'ready'
                : 'preparing'
              : undefined),
        name: r.name ?? r.model_name ?? r.dataset_name,
        datasetName: r.datasetName ?? r.dataset_name,
        createdAt: r.createdAt ?? r.created_at ?? r.ready_at ?? undefined,
        modelVersionId: r.modelVersionId ?? r.model_version_id,
        remote: true,
      }
    })
    .filter((r: Row) => r.id)
}
export function evaluationCounts(o: Row) {
  const a = o.aggregate ?? {},
    detail = o.completedCases ?? o.partialMetrics?.completedCases,
    aggregate = a.progress?.completed
  const valid = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
  const values = [detail, aggregate].filter(valid),
    final = ['completed', 'failed', 'cancelled', 'canceled'].includes(o.state ?? '')
  return {
    completed: final && valid(detail) ? detail : values.length ? Math.max(...values) : undefined,
    total: o.totalCases ?? o.partialMetrics?.totalCases ?? a.progress?.total,
  }
}
export function observedProgress(record: Row) {
  const observation = record.observation ?? {},
    aggregate = observation.aggregate ?? {},
    progress =
      record.kind === 'training'
        ? (observation.progress ?? {})
        : (aggregate.progress ?? record.progress ?? observation.progress ?? {})
  if (record.benchmarkImportId) {
    const p = observation.progress ?? {}
    return {
      completed: p.downloadedBytes,
      total: p.totalBytes,
      percent:
        typeof p.downloadedBytes === 'number' && p.totalBytes !== undefined && p.totalBytes > 0
          ? Math.min(100, (p.downloadedBytes / p.totalBytes) * 100)
          : null,
      unit: 'bytes',
      phase: observation.phase ?? record.phase,
    }
  }
  const completed =
    record.operation === 'evaluation'
      ? evaluationCounts(observation).completed
      : (progress.completed ??
        progress.global_step ??
        aggregate.progress?.completed ??
        record.transferredBytes ??
        observation.trainer_summary?.global_step ??
        observation.completedCases)
  const total =
    record.operation === 'evaluation'
      ? evaluationCounts(observation).total
      : (progress.total ??
        progress.total_steps ??
        aggregate.progress?.total ??
        record.size ??
        observation.totalCases)
  const actual =
    typeof completed === 'number' &&
    typeof total === 'number' &&
    Number.isFinite(completed) &&
    Number.isFinite(total)
      ? total > 0 && completed >= 0 && completed <= total
        ? (completed / total) * 100
        : null
      : (progress.percent ?? null)
  return {
    completed,
    total,
    percent:
      typeof actual === 'number' && Number.isFinite(actual) ? Math.max(0, Math.min(100, actual)) : null,
    unit:
      progress.unit ??
      (record.kind === 'training'
        ? 'steps'
        : record.kind === 'upload'
          ? 'bytes'
          : record.operation === 'evaluation'
            ? 'cases'
            : ''),
    phase: aggregate.phase ?? observation.phase ?? record.phase,
  }
}
export function displayValue(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v)
    ? v !== 0 && Math.abs(v) < 0.0001
      ? v.toExponential(3)
      : new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 }).format(v)
    : typeof v === 'string' && v
      ? v
      : '—'
}

export function deploymentLifetime(observation: Row, now = Date.now()) {
  const queue = observation.queue ?? observation.aggregate?.queue,
    expiresAt = queue?.requestExpiresAt ?? observation.expiresAt ?? observation.aggregate?.expiresAt
  const expires = Date.parse(expiresAt ?? ''),
    remaining = Number.isFinite(expires) ? Math.max(0, Math.ceil((expires - now) / 1000)) : null
  const wait = queue?.estimatedWaitSeconds
  return {
    expiresAt,
    remaining,
    wait,
    atRisk: remaining !== null && typeof wait === 'number' && Number.isFinite(wait) && wait >= remaining,
  }
}

/** Request details follow the record's owning area, including contextual next actions. */
export function requestedRun(state: Row, project: string, runId: string) {
  for (const area of ['training', 'data', 'models', 'evaluation', 'management', 'experiments'] as Area[]) {
    const row = taskRows(state, project, area, []).find((r) => r.runId === runId)
    if (row) return { area, row }
  }
  return undefined
}

/** Presentation pages are slices of loaded records, never claims about the cloud total. */
export function listPage<T>(items: T[], requested: number, size: number) {
  const pages = Math.max(1, Math.ceil(items.length / size)),
    index = Math.max(1, Math.min(requested, pages)),
    offset = (index - 1) * size
  return {
    index,
    pages,
    start: items.length ? offset + 1 : 0,
    end: Math.min(offset + size, items.length),
    items: items.slice(offset, offset + size),
  }
}

export function category(area: Area, r: Row) {
  if (area === 'data') {
    if (['freeze-benchmark', 'benchmark-archive-retry'].includes(r.operation ?? '')) return 'cloud'
    return r.kind === 'benchmark' || r.purpose === 'evaluation' || r.format === 'benchmark-cases-v1'
      ? 'benchmark'
      : 'training'
  }
  if (area === 'models') {
    if (r.kind === 'model') return 'versions'
    if (['deployment', 'stop-deployment', 'chat'].includes(r.operation ?? '')) return 'services'
    if (['artifact-sign', 'artifact-download', 'model-import', 'model-download'].includes(r.operation ?? ''))
      return 'imports'
  }
  return 'all'
}
export function rowSummary(r: Row, t: import('./messages.js').Copy) {
  const bits: string[] = []
  const short = (id: unknown) => String(id).slice(0, 8)
  if (r.kind === 'model') {
    if (r.id) bits.push(t('版本') + ' ' + short(r.id))
    if (r.size != null)
      bits.push(typeof r.size === 'number' ? displayValue(r.size / 1048576) + ' MiB' : String(r.size))
    if (r.sourceJobId) bits.push(t('来源训练') + ' ' + short(r.sourceJobId))
  } else if (r.operation === 'evaluation') {
    if (r.benchmarkName || r.benchmarkVersionId)
      bits.push(r.benchmarkName ?? String(r.benchmarkVersionId).slice(-12))
    if (r.completedCases != null || r.totalCases != null)
      bits.push(displayValue(r.completedCases) + ' / ' + displayValue(r.totalCases) + ' ' + t('题'))
    if (typeof r.score === 'number') bits.push(t('得分') + ' ' + displayValue(r.score))
    if (r.targetId) bits.push(t('目标') + ' ' + short(r.targetId))
  } else if (recordArea(r) === 'data') {
    bits.push(
      t(
        r.kind === 'benchmark'
          ? '本地题集'
          : category('data', r) === 'cloud'
            ? '云端题集'
            : category('data', r) === 'benchmark'
              ? '评测数据'
              : '训练数据',
      ),
    )
    if (r.caseCount != null) bits.push(t('{count} 题', { count: r.caseCount }))
    else if (typeof r.samples === 'number') bits.push(t('{count} 条', { count: r.samples }))
    if (r.can_train === false && category('data', r) === 'training') bits.push(t('不可训练'))
  } else {
    if (r.operation === 'deployment' && !r.modelVersionId && !r.targetId && r.remoteId)
      bits.push(t('服务 ID') + ' ' + short(r.remoteId))
    if (r.modelVersionId) bits.push(t('版本') + ' ' + short(r.modelVersionId))
    if (r.targetId) bits.push(t('目标') + ' ' + short(r.targetId))
    if (r.expiresAt) bits.push(t('到期') + ' ' + new Date(r.expiresAt).toLocaleString())
  }
  return bits.join(' · ') || '—'
}
