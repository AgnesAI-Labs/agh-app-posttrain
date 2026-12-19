import { object } from '../contracts/queries.js'
import { safeObject } from '../training/contracts.js'
import { redact } from './failures.js'

const metrics = ['util_percent', 'fb_used_mib', 'fb_free_mib', 'fb_total_mib', 'temperature_c', 'power_w']
const detailKeys = [
  'total_steps',
  'total',
  'completed',
  'step',
  'global_step',
  'loss',
  'learning_rate',
  'grad_norm',
  'epoch',
  'bytes',
  'total_bytes',
  'bytes_downloaded',
  'bytes_uploaded',
  'speed_bps',
  'duration_seconds',
  'elapsed_seconds',
  'duration',
  'seconds',
  'sample_count',
  'cache_hit',
  'reused',
  'method',
  'measurement_method',
  'source',
  'unit',
]
const scalars = (value: unknown, keys: string[]) =>
  Object.fromEntries(
    Object.entries(safeObject(value, keys)).map(([key, value]) => [
      key,
      typeof value === 'string' ? redact(value) : value,
    ]),
  )
function identity(data: Record<string, unknown>, args: Record<string, unknown>) {
  for (const [field, expected] of [
    ['jobId', args.jobId],
    ['roundId', args.round_id],
    ['attemptId', args.attempt_id],
  ])
    if (
      expected &&
      data[String(field)] &&
      String(data[String(field)]).toLowerCase() !== String(expected).toLowerCase()
    )
      throw Error('UPSTREAM_JOB_MISMATCH')
  return scalars(data, ['jobId', 'roundId', 'attemptId', 'traceId', 'source', 'availabilityReason'])
}
export function trainingLogs(data: Record<string, unknown>, args: Record<string, unknown>) {
  const source = data.items ?? data.lines ?? data.entries ?? data.logs
  if (typeof source === 'string') return { ...identity(data, args), logs: redact(source).slice(-16384) }
  if (!Array.isArray(source)) throw Error('TRAINING_LOG_CONTRACT_UNCONFIRMED')
  const result: Record<string, unknown> = {
    ...identity(data, args),
    items: source.slice(-100).map((raw) => {
      if (typeof raw === 'string') return { text: redact(raw).slice(0, 2048) }
      const row = object(raw),
        event: Record<string, unknown> = scalars(row, [
          'step',
          'global_step',
          'roundId',
          'attemptId',
          'time',
          'timestamp',
          'stage',
          'phase',
          'event',
          'level',
          'message',
          'text',
          'traceId',
          'code',
        ])
      if (row.details && typeof row.details === 'object') event.details = scalars(row.details, detailKeys)
      return event
    }),
  }
  if (data.telemetry && typeof data.telemetry === 'object') {
    const telemetry = object(data.telemetry)
    result.telemetry = {
      ...scalars(telemetry, ['status', 'reason', 'source', 'observed_at']),
      phases: Object.fromEntries(
        Object.entries(object(telemetry.phases ?? {}))
          .slice(0, 32)
          .filter(([key]) => /^[a-zA-Z0-9_.-]{1,128}$/.test(key))
          .map(([key, raw]) => {
            const row = object(raw)
            return [
              key,
              {
                ...scalars(row, ['timestamp', 'phase', 'event']),
                details: scalars(row.details ?? {}, detailKeys),
              },
            ]
          }),
      ),
    }
  }
  return result
}
export function trainingGpu(data: Record<string, unknown>, args: Record<string, unknown>) {
  if (!Array.isArray(data.devices) || data.devices.length > 128) throw Error('UPSTREAM_METRICS_INVALID')
  return {
    ...identity(data, args),
    ...scalars(data, ['status', 'quality', 'latestSampleAt', 'stepSeconds']),
    ...(data.stage && typeof data.stage === 'object'
      ? { stage: scalars(data.stage, ['state', 'phase', 'stage', 'startedAt', 'finishedAt']) }
      : {}),
    reasonCodes: Array.isArray(data.reasonCodes)
      ? data.reasonCodes
          .filter((value): value is string => typeof value === 'string')
          .slice(0, 32)
          .map((value) => redact(value).slice(0, 128))
      : [],
    devices: data.devices.map((raw) => {
      const row = object(raw),
        series = object(row.metrics),
        counts = object(row.sampleCountByMetric ?? {})
      return {
        ...scalars(row, ['deviceRef']),
        metrics: Object.fromEntries(
          metrics
            .filter((key) => key in series)
            .map((key) => {
              if (!Array.isArray(series[key])) throw Error('UPSTREAM_METRICS_INVALID')
              return [
                key,
                series[key].slice(-500).map((raw) => {
                  const point = object(raw)
                  if (
                    typeof point.at !== 'string' ||
                    !Number.isFinite(Date.parse(point.at)) ||
                    typeof point.value !== 'number' ||
                    !Number.isFinite(point.value)
                  )
                    throw Error('UPSTREAM_METRICS_INVALID')
                  return { at: point.at, value: point.value }
                }),
              ]
            }),
        ),
        sampleCountByMetric: scalars(counts, metrics),
      }
    }),
  }
}
