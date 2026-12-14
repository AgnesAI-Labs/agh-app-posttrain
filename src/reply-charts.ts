import { createHash } from 'node:crypto'

type Point = { step: number; value: number }
type Series = { name: string; points: readonly Point[] }
export type ReplyChart = { id: string; metric: string; sampleCount: number; firstStep: number; lastStep: number; mermaid: string }

// Keep the raw points and chart precise. Round only the text supplied for display.
function display(value: number) {
  return Math.abs(value) < 0.0001 && value !== 0 ? value.toExponential(3) : String(Number(value.toFixed(4)))
}
function windowStats(points: readonly Point[]) {
  const copy = ({step, value}: Point) => ({step, value})
  const first = copy(points[0]!), latest = copy(points.at(-1)!)
  const min = copy(points.reduce((a, b) => a.value <= b.value ? a : b))
  const max = copy(points.reduce((a, b) => a.value >= b.value ? a : b))
  const delta = latest.value - first.value
  return { first, latest, min, max, range: display(min.value)+'–'+display(max.value),
    ...(Number.isFinite(delta) ? { endpointDelta: delta } : {}) }
}
type MetricSummary = ReturnType<typeof windowStats> & {
  lastFive?: ReturnType<typeof windowStats>
  metric: string; sampleCount: number; firstStep: number; lastStep: number
  latest: Point; min: Point; max: Point; markdownRow: string; chartId?: string
}

// A regular sample grid is necessary for Mermaid's continuous x-axis. For short
// runs require meaningful coverage. Long or open-ended runs can use a local window.
export function enoughCoverage(count: number, span: number, totalSteps: unknown) {
  if (!Number.isSafeInteger(count) || count < 12) return false
  return count >= 24 || (typeof totalSteps === 'number' && Number.isSafeInteger(totalSteps)
    && totalSteps > 0 && span >= totalSteps / 4)
}

export function replyMetrics(series: readonly Series[], scope: string, totalSteps?: unknown) {
  const summaries: MetricSummary[] = []
  const charts: ReplyChart[] = []
  let remaining = 16_000
  for (const row of series.slice(0, 16)) {
    const points = row.points
    if (!points.length || points.length > 500) continue
    if (points.some((p, i) => !Number.isSafeInteger(p.step) || !Number.isFinite(p.value)
      || (i > 0 && p.step <= points[i - 1]!.step))) continue
    // Plain axis labels only. Upstream names cannot become Mermaid directives, nodes or links.
    const metric = row.name.replace(/[^\p{L}\p{N} _./%()-]/gu, '').replace(/%{2,}/g, '%').trim().slice(0, 48) || 'Metric'
    const values = points.map(p => p.value)
    const min = Math.min(...values), max = Math.max(...values)
    const low = Math.min(0, min), high = Math.max(0, max)
    const firstStep = points[0]!.step, lastStep = points.at(-1)!.step
    const stats = windowStats(points)
    const range = points.length > 1 ? ` · ${stats.range} · step ${firstStep}–${lastStep} (n=${points.length})` : ''
    const summary: MetricSummary = {
      metric, sampleCount: points.length, firstStep, lastStep, ...stats,
      ...(points.length >= 5 ? {lastFive: windowStats(points.slice(-5))} : {}),
      markdownRow: `| **${metric}** | **${display(stats.latest.value)}** (step ${lastStep})${range} |`,
    }
    summaries.push(summary)
    if (!enoughCoverage(points.length, lastStep - firstStep + 1, totalSteps)) continue
    const interval = points[1]!.step - firstStep
    if (!Number.isSafeInteger(interval) || points.some((p, i) => i > 0 && p.step - points[i - 1]!.step !== interval)) continue
    const mermaid = ['xychart-beta', `  title "${metric}"`, `  x-axis "step" ${firstStep} --> ${lastStep}`,
      `  y-axis ${low} --> ${high === low ? high + 1 : high}`, `  line ${JSON.stringify(values)}`].join('\n')
    const bytes = Buffer.byteLength(mermaid)
    if (bytes > remaining) continue
    remaining -= bytes
    summary.chartId = 'chart-' + createHash('sha256').update(JSON.stringify([scope, row.name, firstStep, interval, values])).digest('hex').slice(0, 24)
    charts.push({ id: summary.chartId, metric, sampleCount: points.length, firstStep, lastStep, mermaid })
  }
  return { summaries, charts }
}
