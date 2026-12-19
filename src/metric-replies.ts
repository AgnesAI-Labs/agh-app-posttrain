import { required } from './contracts/required.js'
import {
  chartByteBudget,
  chartId,
  display,
  lineChart,
  replyMetrics,
  windowStats,
  type MetricSummary,
  type ReplyChart,
} from './reply-charts.js'

type Row = Record<string, unknown> & {
  replyCharts?: (ReplyChart | TimeChart)[]
  metricSummaries?: (MetricSummary | TimeSummary)[]
  attempts?: Row[]
  trainer_summary?: Row | null
  progress?: Row | null
  trend?: TrainerPoint[]
  evaluation?: TrainerPoint[]
  total_steps?: number
  reasonCodes?: string[]
  devices?: {
    deviceRef?: string
    metrics: Record<string, Sample[]>
    sampleCountByMetric?: Record<string, unknown>
  }[]
  series?: {
    name?: string
    unit?: string
    deviceRef?: string
    source?: string
    availability?: string
    samples: Sample[]
    sampleCount?: number
  }[]
  stepSeconds?: number
}
type TrainerPoint = { step: number; loss: number; learning_rate?: number }
type Sample = { at: string; value: number }
type TimeChart = {
  id: string
  metric: string
  deviceRef: string
  unit: string
  sampleCount: number
  firstAt: string
  lastAt: string
  mermaid: string
}
type TimeSummary = Omit<TimeChart, 'id' | 'mermaid'> & {
  source: string
  quality: string
  latest: Sample
  min: Sample
  max: Sample
  range: string
  markdownRow: string
  chartId?: string
}

// Keep evidence and its references together even when adding to an existing Loss report.
export function appendMetrics(
  target: Row,
  summaries: (MetricSummary | TimeSummary)[],
  charts: (ReplyChart | TimeChart)[],
) {
  const output: (ReplyChart | TimeChart)[] = target.replyCharts ?? []
  let remaining = chartByteBudget - output.reduce((n, c) => n + Buffer.byteLength(c.mermaid), 0)
  const ids = new Set(output.map((c) => c.id))
  for (const chart of charts) {
    const bytes = Buffer.byteLength(chart.mermaid)
    if (ids.has(chart.id) || bytes > remaining) continue
    output.push(chart)
    ids.add(chart.id)
    remaining -= bytes
  }
  if (output.length) target.replyCharts = output
  for (const summary of summaries) {
    if (summary.chartId && !ids.has(summary.chartId)) delete summary.chartId
    if ('comparisonChartId' in summary && summary.comparisonChartId && !ids.has(summary.comparisonChartId))
      delete summary.comparisonChartId
    target.metricSummaries ??= []
    target.metricSummaries.push(summary)
  }
}

// Only pair samples from a single verified Trainer summary. Never splice in
// another attempt or align the two curves by array index.
export function addTrainerMetrics(target: Row, job: Row, project: string) {
  const attempt = job.attempt_id
    ? job.attempts?.find((a: Row) => a.attempt_id === job.attempt_id)
    : job.attempts?.length === 1
      ? job.attempts[0]
      : undefined
  const trainer =
    job.trainer_state === 'unavailable'
      ? attempt?.trainer_summary
      : (job.trainer_summary ?? attempt?.trainer_summary)
  if (!trainer || (!job.attempt_id && (job.attempts?.length ?? 0) > 1)) return
  const scope = JSON.stringify([project, job.id, job.round_id, job.attempt_id ?? attempt?.attempt_id])
  const trend: TrainerPoint[] = trainer.trend ?? []
  const evaluation: TrainerPoint[] = trainer.evaluation ?? []
  const loss = (p: TrainerPoint) => ({ step: p.step, value: p.loss })
  const rates = trend.filter(
    (p): p is TrainerPoint & { learning_rate: number } =>
      typeof p.learning_rate === 'number' && Number.isFinite(p.learning_rate) && p.learning_rate >= 0,
  )
  const completeRates = rates.length === trend.length
  const { summaries, charts } = replyMetrics(
    [
      ...(target.metricSummaries?.some((m: MetricSummary | TimeSummary) => m.metric === 'Loss')
        ? []
        : [{ name: 'Loss', points: trend.map(loss) }]),
      {
        name: 'Learning Rate',
        points: rates.map((p) => ({ step: p.step, value: p.learning_rate })),
        shortWindow: true,
        summaryOnly: !completeRates,
      },
      { name: 'Eval Loss', points: evaluation.map(loss), shortWindow: true },
    ],
    scope,
    job.progress?.total_steps,
  )
  const evalSummary = summaries.find((s) => s.metric === 'Eval Loss')
  if (
    evalSummary?.chartId &&
    trend.every(
      (p, i) => Number.isSafeInteger(p.step) && Number.isFinite(p.loss) && (!i || p.step > trend[i - 1].step),
    )
  ) {
    const train = new Map(trend.map((p) => [p.step, p.loss]))
    if (evaluation.every((p) => train.has(p.step))) {
      const { firstStep, lastStep, sampleCount } = evalSummary
      const metric = 'Train vs Eval Loss'
      const mermaid = lineChart(metric, 'step', firstStep, lastStep, [
        { label: 'Train', values: evaluation.map((p) => required(train.get(p.step), 'MISSING_RECORD')) },
        { label: 'Eval', values: evaluation.map((p) => p.loss) },
      ])
      const id = chartId(scope, mermaid)
      evalSummary.comparisonChartId = id
      charts.unshift({ id, metric, sampleCount, firstStep, lastStep, mermaid })
    }
  }
  appendMetrics(target, summaries, charts)
}

type GPUStream = {
  deviceRef: string
  metric: string
  unit: string
  samples: Sample[]
  source: string
  quality: string
  count?: number
}
function gpuMetrics(target: Row, scope: string, streams: GPUStream[], stepSeconds?: number) {
  const summaries: TimeSummary[] = [],
    charts: TimeChart[] = []
  for (const stream of streams) {
    const { deviceRef, metric, unit, samples, source, quality, count } = stream
    if (summaries.length >= 16) break
    if (
      typeof deviceRef !== 'string' ||
      typeof unit !== 'string' ||
      !samples.length ||
      count === 0 ||
      !/^[a-zA-Z%]{1,12}$/.test(unit)
    )
      continue
    const times = samples.map((p) => Date.parse(p.at))
    if (
      samples.some(
        (p, i) =>
          !Number.isFinite(times[i]) ||
          (i > 0 && times[i] <= times[i - 1]) ||
          !Number.isFinite(p.value) ||
          p.value < 0 ||
          (unit === '%' && p.value > 100),
      )
    )
      continue
    const label = deviceRef.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64)
    if (!label) continue
    const firstAt = samples[0].at,
      latest = required(samples.at(-1), 'EMPTY_SEQUENCE'),
      lastAt = latest.at
    const stats = windowStats(samples.map((p, step) => ({ step, value: p.value })))
    const base = { metric, deviceRef, unit, sampleCount: samples.length, firstAt, lastAt }
    const summary: TimeSummary = {
      ...base,
      source,
      quality,
      latest,
      min: samples[stats.min.step],
      max: samples[stats.max.step],
      range: stats.range,
      markdownRow: `| **${metric}** · ${label} | **${display(latest.value)} ${unit}** · ${stats.range} ${unit} · ${firstAt} – ${lastAt} (n=${samples.length}) |`,
    }
    summaries.push(summary)
    // A missing interval cannot be represented on a continuous Mermaid axis.
    const span = required(times.at(-1), 'EMPTY_SEQUENCE') - times[0]
    const interval = stepSeconds == null ? times[1] - times[0] : stepSeconds * 1000
    if (
      samples.length < 8 ||
      span < 60_000 ||
      span % 1000 !== 0 ||
      interval <= 0 ||
      times.some((t, i) => t !== times[0] + i * interval)
    )
      continue
    const title = metric + ' - ' + label + (quality === 'historical' ? ' (historical)' : '')
    const mermaid = lineChart(
      title,
      'Elapsed seconds',
      0,
      span / 1000,
      [{ values: samples.map((p) => p.value) }],
      unit,
    )
    const id = chartId(scope, deviceRef, source, firstAt, lastAt, mermaid)
    summary.chartId = id
    charts.push({ ...base, id, mermaid })
  }
  appendMetrics(target, summaries, charts)
}

export function addTrainingGpu(target: Row, gpu: Row, project: string) {
  if (
    !['ok', 'partial'].includes(String(gpu.status)) ||
    !['fresh', 'historical'].includes(String(gpu.quality)) ||
    gpu.reasonCodes?.includes('gpu_identity_unconfirmed')
  )
    return
  const streams: GPUStream[] = []
  for (const d of gpu.devices ?? []) {
    for (const [key, metric, unit] of [
      ['util_percent', 'GPU Utilization', '%'],
      ['fb_used_mib', 'GPU Memory Used', 'MiB'],
    ]) {
      if (d.deviceRef && d.metrics[key])
        streams.push({
          metric,
          unit,
          deviceRef: d.deviceRef,
          source: String(gpu.source),
          quality: String(gpu.quality),
          samples: d.metrics[key],
          count: typeof d.sampleCountByMetric?.[key] === 'number' ? d.sampleCountByMetric[key] : undefined,
        })
    }
  }
  gpuMetrics(
    target,
    JSON.stringify([project, gpu.jobId, gpu.roundId, gpu.attemptId]),
    streams,
    gpu.stepSeconds,
  )
}

export function addDeploymentGpu(target: Row, data: Row, project: string) {
  const streams: GPUStream[] = []
  for (const row of data.series ?? []) {
    const metric =
      row.name === 'gpu.utilization'
        ? 'GPU Utilization'
        : row.name === 'gpu.memory.used'
          ? 'GPU Memory Used'
          : null
    if (
      !metric ||
      !row.unit ||
      !row.deviceRef ||
      !row.source ||
      !row.availability ||
      !['available', 'partial'].includes(row.availability)
    )
      continue
    streams.push({
      metric,
      unit: row.unit,
      deviceRef: row.deviceRef,
      source: row.source,
      quality: row.availability,
      samples: row.samples,
      count: row.sampleCount,
    })
  }
  gpuMetrics(target, JSON.stringify([project, data.deploymentId]), streams, data.stepSeconds)
}
