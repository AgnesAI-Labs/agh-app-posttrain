import { required } from './contracts/required.js'
import { createHash } from 'node:crypto'

export const chartByteBudget = 16_000
type Point = { step: number; value: number }
type Series = { name: string; points: readonly Point[]; shortWindow?: boolean; summaryOnly?: boolean }
export type ReplyChart = {
  id: string
  metric: string
  sampleCount: number
  firstStep: number
  lastStep: number
  mermaid: string
}

// Keep the raw points and chart precise. Round only the text supplied for display.
export function display(value: number) {
  return Math.abs(value) < 0.0001 && value !== 0 ? value.toExponential(3) : String(Number(value.toFixed(4)))
}
export function windowStats(points: readonly Point[]) {
  const copy = ({ step, value }: Point) => ({ step, value })
  const first = copy(points[0]),
    latest = copy(required(points.at(-1), 'EMPTY_SEQUENCE'))
  const min = copy(points.reduce((a, b) => (a.value <= b.value ? a : b)))
  const max = copy(points.reduce((a, b) => (a.value >= b.value ? a : b)))
  const delta = latest.value - first.value
  return {
    first,
    latest,
    min,
    max,
    range: display(min.value) + '–' + display(max.value),
    ...(Number.isFinite(delta) ? { endpointDelta: delta } : {}),
  }
}
export type MetricSummary = ReturnType<typeof windowStats> & {
  lastFive?: ReturnType<typeof windowStats>
  metric: string
  sampleCount: number
  firstStep: number
  lastStep: number
  latest: Point
  min: Point
  max: Point
  markdownRow: string
  chartId?: string
  comparisonChartId?: string
}

// A regular sample grid is necessary for Mermaid's continuous x-axis. For short
// runs require meaningful coverage. Long or open-ended runs can use a local window.
export function enoughCoverage(count: number, span: number, totalSteps: unknown) {
  if (!Number.isSafeInteger(count) || count < 12) return false
  return (
    count >= 24 ||
    (typeof totalSteps === 'number' &&
      Number.isSafeInteger(totalSteps) &&
      totalSteps > 0 &&
      span >= totalSteps / 4)
  )
}

// Mermaid's XY parser expects decimal literals, including for tiny learning rates.
function decimal(n: number) {
  const [mantissa, exponent] = String(Math.abs(n)).split('e')
  if (!exponent) return String(n)
  const digits = mantissa.replace('.', '')
  const at = 1 + Number(exponent)
  return (
    (n < 0 ? '-' : '') +
    (at <= 0
      ? '0.' + '0'.repeat(-at) + digits
      : at >= digits.length
        ? digits.padEnd(at, '0')
        : digits.slice(0, at) + '.' + digits.slice(at))
  )
}

export function lineChart(
  title: string,
  axis: string,
  start: number,
  end: number,
  lines: { label?: string; values: number[] }[],
  unit = '',
) {
  const all = lines.flatMap((line) => line.values)
  const low = Math.min(0, ...all),
    high = Math.max(0, ...all)
  return [
    'xychart-beta',
    `  title "${title}"`,
    `  x-axis "${axis}" ${start} --> ${end}`,
    `  y-axis ${unit ? '"' + unit + '" ' : ''}${decimal(low)} --> ${decimal(high === low ? high + 1 : high)}`,
    ...lines.map(
      (line) => `  line ${line.label ? '"' + line.label + '" ' : ''}[${line.values.map(decimal).join(',')}]`,
    ),
  ].join('\n')
}

export function chartId(scope: string, ...parts: unknown[]) {
  return (
    'chart-' +
    createHash('sha256')
      .update(JSON.stringify([scope, ...parts]))
      .digest('hex')
      .slice(0, 24)
  )
}

export function replyMetrics(series: readonly Series[], scope: string, totalSteps?: unknown) {
  const summaries: MetricSummary[] = []
  const charts: ReplyChart[] = []
  let remaining = chartByteBudget
  for (const row of series.slice(0, 16)) {
    const points = row.points
    if (!points.length || points.length > 500) continue
    if (
      points.some(
        (p, i) =>
          !Number.isSafeInteger(p.step) ||
          !Number.isFinite(p.value) ||
          (i > 0 && p.step <= points[i - 1].step),
      )
    )
      continue
    // Plain axis labels only. Upstream names cannot become Mermaid directives, nodes or links.
    const metric =
      row.name
        .replace(/[^\p{L}\p{N} _./%()-]/gu, '')
        .replace(/%{2,}/g, '%')
        .trim()
        .slice(0, 48) || 'Metric'
    const values = points.map((p) => p.value)
    const firstStep = points[0].step,
      lastStep = required(points.at(-1), 'EMPTY_SEQUENCE').step
    const stats = windowStats(points)
    const range =
      points.length > 1 ? ` · ${stats.range} · step ${firstStep}–${lastStep} (n=${points.length})` : ''
    const summary: MetricSummary = {
      metric,
      sampleCount: points.length,
      firstStep,
      lastStep,
      ...stats,
      ...(points.length >= 5 ? { lastFive: windowStats(points.slice(-5)) } : {}),
      markdownRow: `| **${metric}** | **${display(stats.latest.value)}** (step ${lastStep})${range} |`,
    }
    summaries.push(summary)
    if (
      row.summaryOnly ||
      (row.shortWindow
        ? points.length < 8
        : !enoughCoverage(points.length, lastStep - firstStep + 1, totalSteps))
    )
      continue
    const interval = points[1].step - firstStep
    if (
      !Number.isSafeInteger(interval) ||
      points.some((p, i) => i > 0 && p.step - points[i - 1].step !== interval)
    )
      continue
    const mermaid = lineChart(metric, 'step', firstStep, lastStep, [{ values }])
    const bytes = Buffer.byteLength(mermaid)
    if (bytes > remaining) continue
    remaining -= bytes
    summary.chartId = chartId(scope, row.name, firstStep, interval, values)
    charts.push({ id: summary.chartId, metric, sampleCount: points.length, firstStep, lastStep, mermaid })
  }
  return { summaries, charts }
}
