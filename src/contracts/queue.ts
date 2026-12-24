// Queue observations are optional. A bad estimate must not invalidate the parent job.
function counts(source: Record<string, unknown>, keys: string[], range?: string) {
  const result: Record<string, unknown> = {}
  const valid = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
  for (const k of keys) if (valid(source[k])) result[k] = source[k]
  if (!range) return result
  const pair = source[range]
  if (Array.isArray(pair) && pair.length === 2 && pair.every(valid) && pair[0] <= pair[1])
    result[range] = pair
  return result
}
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
export function queueFacts(v: unknown) {
  if (!record(v)) return null
  const result = counts(
    v,
    [
      'position',
      'queuePosition',
      'jobsAhead',
      'queuedCount',
      'queueDepth',
      'maxQueueDepth',
      'projectQueuedCount',
      'projectRunningCount',
      'waitSeconds',
      'estimatedWaitSeconds',
      'maxQueueWaitSeconds',
    ],
    'estimateRangeSeconds',
  )
  if (v.position === null) result.position = null
  for (const key of [
    'state',
    'scope',
    'reason',
    'estimateBasis',
    'observedAt',
    'requestExpiresAt',
    'activeLeaseExpiresAt',
  ]) {
    const x = v[key]
    if (typeof x === 'string' && /^[\w.:+\-]{1,128}$/.test(x)) result[key] = x
  }
  return result
}
export function queueForecast(v: unknown) {
  if (!record(v)) return
  const result = counts(
    v,
    ['queue_depth', 'max_queue_depth', 'jobs_ahead', 'estimated_wait_seconds'],
    'estimate_range_seconds',
  )
  if (v.estimate_basis === 'live_slot_simulation' || v.estimate_basis === 'default_baseline')
    result.estimate_basis = v.estimate_basis
  return result
}
export function queueRejection(v: unknown) {
  if (!record(v)) return {}
  const result = counts(v, ['queueDepth', 'maxQueueDepth', 'retryAfterSeconds'])
  if (typeof v.domain === 'string' && ['training', 'evaluation', 'deployment'].includes(v.domain))
    result.domain = v.domain
  return result
}
