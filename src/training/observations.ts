import { apiClient } from '../api/client.js'
import { replyMetrics } from '../reply-charts.js'
import { redact } from '../queries/failures.js'
import { safeObject } from './contracts.js'
import { object } from '../contracts/queries.js'
import { projection } from '../cloud/contracts.js'
import type { RequestApi } from './http.js'
export async function workloadObservation(
  api: RequestApi,
  project: string,
  kind: 'training' | 'deployment' | 'evaluation' | 'dataset-upload' | 'model-import' | 'benchmark-import',
  id: string,
  signal: AbortSignal,
) {
  const raw = object(
    await apiClient(api).monitoring.workload({ projectId: project, kind, workloadId: id }, signal),
  )
  if (
    (raw.projectId !== undefined && raw.projectId !== project) ||
    raw.workloadId !== id ||
    raw.kind !== kind ||
    typeof raw.state !== 'string' ||
    typeof raw.terminal !== 'boolean'
  )
    throw new Error('UPSTREAM_JOB_MISMATCH')
  const value = projection(raw)
  value.workloadId = id
  value.kind = kind
  if (Array.isArray(raw.metrics))
    value.metrics = raw.metrics.slice(0, 32).map((item) => {
      const metric = object(item)
      if (
        typeof metric.name !== 'string' ||
        metric.name.length > 128 ||
        typeof metric.value !== 'number' ||
        !Number.isFinite(metric.value)
      )
        throw new Error('UPSTREAM_METRICS_INVALID')
      return {
        name: metric.name,
        value: metric.value,
        observedAt: typeof metric.observedAt === 'string' ? metric.observedAt.slice(0, 128) : null,
        ...safeObject(metric, ['unit', 'deviceRef', 'gpuId']),
        source: typeof metric.source === 'string' ? metric.source.slice(0, 128) : '',
        ...(typeof metric.step === 'number' ? { step: metric.step } : {}),
      }
    })
  if (Array.isArray(raw.stages))
    value.stages = raw.stages.slice(0, 32).map((item) => {
      const stage = object(item)
      return {
        stage: String(stage.name ?? '').slice(0, 128),
        phase: String(stage.state ?? '').slice(0, 64),
        ...safeObject(stage, ['startedAt', 'finishedAt', 'observedAt', 'count']),
      }
    })
  if (raw.lossSeries !== undefined) {
    if (kind !== 'training' || !Array.isArray(raw.lossSeries) || raw.lossSeries.length > 128)
      throw Error('UPSTREAM_METRICS_INVALID')
    value.lossSeries = raw.lossSeries.map((item) => {
      const point = object(item)
      if (
        !Number.isSafeInteger(point.step) ||
        Number(point.step) < 1 ||
        typeof point.value !== 'number' ||
        !Number.isFinite(point.value) ||
        typeof point.observedAt !== 'string' ||
        !Number.isFinite(Date.parse(point.observedAt)) ||
        point.source !== 'native_workflow_logs'
      )
        throw Error('UPSTREAM_METRICS_INVALID')
      return { step: point.step, value: point.value, observedAt: point.observedAt, source: point.source }
    })
  }
  const series = Array.isArray(value.series)
    ? (value.series as { name: string; points: { step: number; value: number }[] }[])
    : []
  const loss = value.lossSeries as { step: number; value: number }[] | undefined
  const trainer = value.trainer_summary as { total_steps?: unknown } | undefined
  const { summaries, charts } = replyMetrics(
    [...series, ...(loss ? [{ name: 'Loss', points: loss }] : [])],
    `${project}:${kind}:${id}`,
    trainer?.total_steps,
  )
  if (summaries.length) value.metricSummaries = summaries
  if (charts.length) value.replyCharts = charts
  value.gpuAvailabilityReason =
    typeof raw.gpuAvailabilityReason === 'string' ? redact(raw.gpuAvailabilityReason).slice(0, 1024) : null
  return value
}
