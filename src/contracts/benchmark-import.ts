import { publicEvidence } from './evidence.js'
type Row = Record<string, unknown>
const states = new Set(['queued', 'downloading', 'ready', 'failed']),
  phases = new Set(['queued', 'downloading', 'validating', 'freezing', 'ready', 'failed'])
const uuid = /^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/
const fields = (r: Row, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => r[k] !== undefined).map((k) => [k, publicEvidence(r[k])]))
/** Never follow statusUrl or expose source paths, response payloads or signed archive links. */
export function benchmarkImport(input: Row, expected?: string, projectId?: string) {
  const raw = input as Row & {
    importId: string
    state: string
    phase: string
    progress?: Record<string, number>
    archive?: Row & { state?: string; error?: Row }
    benchmark?: Row
    error?: Row
  }
  if (
    !raw ||
    !uuid.test(raw.importId) ||
    (expected && raw.importId !== expected) ||
    (raw.projectId && projectId && raw.projectId !== projectId) ||
    !states.has(raw.state) ||
    !phases.has(raw.phase)
  )
    throw Error('UPSTREAM_IMPORT_MISMATCH')
  const p = raw.progress ?? {},
    archive = raw.archive ?? {}
  for (const key of ['downloadedBytes', 'totalBytes'])
    if (p[key] != null && (!Number.isSafeInteger(p[key]) || p[key] < 0))
      throw Error('UPSTREAM_METRICS_INVALID')
  if (
    !['waiting_for_snapshot', 'queued', 'archiving', 'retrying', 'archived', 'failed'].includes(
      archive.state ?? '',
    )
  )
    throw Error('UPSTREAM_IMPORT_MISMATCH')
  let benchmark: (Row & { benchmarkVersionId: string; snapshotDigest: string }) | undefined
  if (raw.benchmark) {
    const b = raw.benchmark
    if (
      (b.projectId && projectId && b.projectId !== projectId) ||
      typeof b.benchmarkVersionId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(b.benchmarkVersionId) ||
      typeof b.snapshotDigest !== 'string' ||
      !/^(sha256:)?[a-f0-9]{64}$/.test(b.snapshotDigest)
    )
      throw Error('UPSTREAM_IMPORT_MISMATCH')
    benchmark = {
      ...fields(b, [
        'benchmarkVersionId',
        'benchmarkId',
        'snapshotDigest',
        'name',
        'caseCount',
        'state',
        'scorer',
        'generation',
      ]),
      benchmarkVersionId: b.benchmarkVersionId,
      snapshotDigest: b.snapshotDigest,
    }
  }
  if (raw.state === 'ready' && !benchmark) throw Error('BENCHMARK_TEMPLATE_NOT_READY')
  return {
    ...fields(raw, [
      'importId',
      'state',
      'phase',
      'sourceHost',
      'sourceFormat',
      'createdAt',
      'updatedAt',
      'traceId',
      'requestTrace',
    ]),
    importId: raw.importId,
    state: raw.state,
    phase: raw.phase,
    progress: fields(p, ['phase', 'downloadedBytes', 'totalBytes', 'observedAt']),
    archive: {
      ...fields(archive, ['state', 'observedAt', 'versionId', 'sha256', 'size']),
      state: archive.state,
      ...(archive.error
        ? {
            error: fields(archive.error, ['code', 'message', 'errorNumber', 'causeErrorNumber', 'retryable']),
          }
        : {}),
    },
    ...(benchmark ? { benchmark } : {}),
    ...(raw.error
      ? { error: fields(raw.error, ['code', 'message', 'errorNumber', 'causeErrorNumber', 'retryable']) }
      : {}),
  }
}
export function archivePending(raw: unknown) {
  const value = raw as { state?: string; archive?: { state: string } }
  return (
    value?.state === 'ready' &&
    ['waiting_for_snapshot', 'queued', 'archiving', 'retrying'].includes(value?.archive?.state ?? '')
  )
}
