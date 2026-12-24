import { redact } from '../queries/failures.js'
/** Shared, browser-safe projection of measured Trainer evidence. Never estimate missing steps. */
type Row = Record<string, unknown> & {
  delivery?: Row
  compute_snapshot?: { global_step?: number | null; total_steps?: number | null }
  phases?: Record<string, Row>
  details?: Record<string, unknown>
  progress?: Row | null
  aggregate?: Row | null
  metrics?: Row[]
  lossSeries?: Row[]
  trainer_summary?: Row | null
  trend?: Row[]
  evaluation?: Row[]
  attempts?: Row[]
  rounds?: Row[]
  observedAt?: string
  phase?: string
  state?: string
  step?: number
  global_step?: number
  loss?: number
  logs?: Row[]
  items?: Row[]
  effective_options?: Row
  telemetry?: Row | null
}
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
/** Keep only numeric Trainer evidence from the observation's optional workflow telemetry. */
export function trainerTelemetry(raw: unknown): Row | null {
  const value = raw as Row
  if (!value || typeof value !== 'object' || !value.phases || typeof value.phases !== 'object') return null
  const strings = (row: Row, keys: string[]) =>
    Object.fromEntries(
      keys
        .filter((k) => typeof row[k] === 'string' || row[k] === null)
        .map((k) => [k, typeof row[k] === 'string' ? redact(row[k]).slice(0, 1024) : null]),
    )
  const phases = Object.fromEntries(
    Object.entries(value.phases)
      .slice(0, 32)
      .filter(([key, event]) => /^[a-zA-Z0-9_.-]{1,128}$/.test(key) && !!event && typeof event === 'object')
      .map(([key, event]) => {
        const e = event as Row,
          d = e.details ?? {},
          details = {
            ...Object.fromEntries(
              [
                'step',
                'global_step',
                'total_steps',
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
              ]
                .filter((k) => number(d[k]) !== undefined)
                .map((k) => [k, d[k]]),
            ),
            ...strings(d, ['method', 'measurement_method', 'source', 'unit']),
            ...Object.fromEntries(
              ['cache_hit', 'reused'].filter((k) => typeof d[k] === 'boolean').map((k) => [k, d[k]]),
            ),
          }
        return [key, { ...strings(e, ['timestamp', 'phase', 'event']), details }]
      }),
  )
  return { ...strings(value, ['status', 'reason', 'source', 'observed_at']), phases }
}
export const trainingStreamKey = (o: Row) =>
  JSON.stringify([o.id ?? o.jobId ?? null, o.round_id ?? null, o.attempt_id ?? null])
export function mergeTrainingObservation(
  previous: Row | null | undefined,
  incoming: Row,
  logs?: Row,
): Record<string, unknown> {
  const restarting = ['pending', 'checking', 'checking_data', 'preparing_model', 'preparing'].includes(
    incoming.phase ?? incoming.state ?? '',
  )
  const reset =
    restarting &&
    count(incoming.progress?.global_step) !== undefined &&
    count(previous?.progress?.global_step) !== undefined &&
    Number(incoming.progress?.global_step) < Number(previous?.progress?.global_step)
  const same = previous && !reset && trainingStreamKey(previous) === trainingStreamKey(incoming)
  const old = same ? previous : undefined,
    candidates: Row[] = []
  const top = incoming.trainer_summary
  if (top) candidates.push(top)
  const aggregate = incoming.aggregate ?? {}
  const metricScope =
    (!aggregate.workloadId || aggregate.workloadId === incoming.id) &&
    (!aggregate.kind || aggregate.kind === 'training') &&
    (incoming.aggregateCurrent === true || (!incoming.round_id && !incoming.attempt_id))
  const lossMetrics: Row[] = metricScope
    ? (aggregate.metrics ?? []).filter(
        (m: Row) => m.name === 'train/loss' && number(m.value) !== undefined && count(m.step) !== undefined,
      )
    : []
  for (const m of lossMetrics)
    candidates.push({
      global_step: m.step,
      last_loss: number(m.value),
      trend: [{ step: m.step, loss: number(m.value) }],
      ...(typeof m.observedAt === 'string' ? { log_updated_at: m.observedAt } : {}),
    })
  const nativeLoss: Row[] = metricScope
    ? (aggregate.lossSeries ?? []).filter(
        (p: Row) =>
          Number.isSafeInteger(p.step) &&
          Number(p.step) > 0 &&
          number(p.value) !== undefined &&
          p.source === 'native_workflow_logs' &&
          Number.isFinite(Date.parse(p.observedAt ?? '')),
      )
    : []
  for (const p of nativeLoss)
    candidates.push({
      global_step: p.step,
      last_loss: number(p.value),
      log_updated_at: p.observedAt,
      trend: [{ step: p.step, loss: number(p.value), observedAt: p.observedAt, source: p.source }],
    })
  const attempt =
    (incoming.attempts ?? []).find((a: Row) => a.attempt_id === incoming.attempt_id) ??
    (!incoming.attempt_id && (incoming.attempts ?? []).length === 1 ? incoming.attempts?.[0] : undefined)
  if (!top && attempt?.trainer_summary) candidates.push(attempt.trainer_summary)
  const logScope =
    logs &&
    ((incoming.attempts ?? []).length <= 1 ||
      (incoming.attempt_id && logs.attemptId === incoming.attempt_id)) &&
    (!logs.jobId || logs.jobId === incoming.id) &&
    (!incoming.round_id || logs.roundId === incoming.round_id) &&
    (!incoming.attempt_id ||
      logs.attemptId === incoming.attempt_id ||
      (!logs.attemptId && (incoming.attempts ?? []).length <= 1))
  const events: Row[] = [
    ...(incoming.attempt_id || (incoming.attempts ?? []).length <= 1
      ? Object.values(incoming.telemetry?.phases ?? {})
      : []),
    ...(logScope ? [...(logs.items ?? []), ...Object.values(logs.telemetry?.phases ?? {})] : []),
  ]
  const points = new Map<number, Row>(),
    evaluations = new Map<number, Row>()
  for (const p of old?.trainer_summary?.evaluation ?? [])
    if (count(p.step) !== undefined && number(p.loss) !== undefined) evaluations.set(Number(p.step), p)
  for (const p of old?.trainer_summary?.trend ?? [])
    if (count(p.step) !== undefined && number(p.loss) !== undefined) points.set(Number(p.step), p)
  let latest: Row | undefined,
    fresh = false,
    plannedTotal: number | undefined
  for (const summary of candidates) {
    for (const p of summary.trend ?? [])
      if (count(p.step) !== undefined && number(p.loss) !== undefined) {
        const prior = points.get(Number(p.step))
        if (
          !prior ||
          prior.loss !== p.loss ||
          (number(p.learning_rate) !== undefined && prior.learning_rate !== p.learning_rate)
        )
          fresh = true
        points.set(Number(p.step), {
          ...(prior ?? {}),
          step: p.step,
          loss: p.loss,
          ...(p.source ? { source: p.source, observedAt: p.observedAt } : {}),
          ...(number(p.learning_rate) !== undefined ? { learning_rate: p.learning_rate } : {}),
        })
      }
    for (const p of summary.evaluation ?? [])
      if (count(p.step) !== undefined && number(p.loss) !== undefined)
        evaluations.set(Number(p.step), { ...(evaluations.get(Number(p.step)) ?? {}), ...p })
    if (count(summary.global_step) !== undefined) {
      if (!latest || Number(summary.global_step) > Number(latest.global_step)) latest = summary
      else if (summary.global_step === latest.global_step) latest = { ...latest, ...summary }
    }
  }
  let delivery = incoming.phase === 'delivering' ? old?.delivery : undefined
  for (const event of events) {
    if (event.roundId && incoming.round_id && event.roundId !== incoming.round_id) continue
    if (event.attemptId && incoming.attempt_id && event.attemptId !== incoming.attempt_id) continue
    const d = event.details ?? {},
      step = count(d.global_step) ?? count(d.step) ?? count(event.global_step) ?? count(event.step),
      loss = number(d.loss) ?? number(event.loss)
    if (
      incoming.phase === 'delivering' &&
      event.event === 'upload_cos' &&
      count(d.bytes) != null &&
      Number(d.total_bytes) > 0 &&
      count(d.total_bytes) &&
      Number(d.bytes) <= Number(d.total_bytes) &&
      (!delivery || Number(d.bytes) >= Number(delivery.bytes))
    )
      delivery = { bytes: d.bytes, total_bytes: d.total_bytes, speed_bps: count(d.speed_bps) }
    if (count(d.total_steps) !== undefined) plannedTotal = count(d.total_steps)
    if (step === undefined) continue
    if (loss !== undefined && points.get(step)?.source !== 'native_workflow_logs') {
      const prior = points.get(step)
      if (
        !prior ||
        prior.loss !== loss ||
        (number(d.learning_rate) !== undefined && prior.learning_rate !== d.learning_rate)
      )
        fresh = true
      points.set(step, {
        ...(prior ?? {}),
        step,
        loss,
        ...(number(d.learning_rate) !== undefined ? { learning_rate: d.learning_rate } : {}),
      })
    }
    if (!latest || step > Number(latest.global_step))
      latest = {
        global_step: step,
        ...(loss !== undefined ? { last_loss: loss } : {}),
        ...(number(d.epoch) !== undefined ? { epoch: d.epoch } : {}),
        ...(loss !== undefined ? { log_updated_at: event.timestamp ?? event.time } : {}),
      }
  }
  const trend = [...points.values()].sort((a, b) => Number(a.step) - Number(b.step)).slice(-500),
    last = trend.at(-1)
  if (
    old?.trainer_summary &&
    count(old.trainer_summary.global_step) !== undefined &&
    (!latest ||
      count(latest.global_step) === undefined ||
      Number(old.trainer_summary.global_step) > Number(latest.global_step))
  )
    latest = old.trainer_summary
  const evaluation = [...evaluations.values()].sort((a, b) => Number(a.step) - Number(b.step)).slice(-500),
    options = Object.assign(
      {},
      old?.trainer_summary?.effective_options,
      ...candidates.map((c) => c.effective_options ?? {}),
    )
  const summary =
    latest || trend.length || evaluation.length
      ? {
          ...(old?.trainer_summary ?? {}),
          ...(latest ?? {}),
          ...(last && number(latest?.last_loss) === undefined ? { last_loss: last.loss } : {}),
          trend,
          evaluation,
          effective_options: options,
        }
      : null
  const detailed = incoming.progress ?? {},
    aggregateProgress = aggregate.progress?.unit === 'bytes' ? {} : (aggregate.progress ?? {})
  const measured = [
    ...(metricScope ? [count(aggregateProgress.completed)] : []),
    count(detailed.global_step),
    count(incoming.compute_snapshot?.global_step),
    detailed.unit === 'bytes' ? undefined : count(detailed.completed),
    count(latest?.global_step),
    ...(fresh && last ? [last.step] : []),
  ].filter((v): v is number => v !== undefined)
  const completed = measured.length
    ? Math.max(
        ...measured,
        ...(old?.progress && count(old.progress.global_step) !== undefined
          ? [Number(old.progress.global_step)]
          : []),
      )
    : ((metricScope ? count(aggregateProgress.completed) : undefined) ?? count(old?.progress?.global_step))
  const total =
    count(detailed.total_steps) ??
    count(incoming.compute_snapshot?.total_steps) ??
    (detailed.unit === 'bytes' ? undefined : count(detailed.total)) ??
    (metricScope ? count(aggregateProgress.total) : undefined) ??
    plannedTotal ??
    count(old?.progress?.total_steps)
  const percent =
    completed !== undefined && total !== undefined && total > 0 && completed <= total
      ? (completed / total) * 100
      : (number(detailed.percent) ?? (metricScope ? number(aggregateProgress.percent) : undefined) ?? null)
  return {
    ...incoming,
    ...(delivery ? { delivery } : {}),
    reported_trainer_source: incoming.reported_trainer_source ?? incoming.trainer_source ?? null,
    ...(logScope && logs.telemetry ? { telemetry: trainerTelemetry(logs.telemetry) } : {}),
    trainer_summary: summary,
    trainer_source: nativeLoss.length
      ? 'native_workflow_logs'
      : top
        ? 'trainer_summary'
        : lossMetrics.length
          ? 'workload_metrics'
          : candidates.length
            ? 'attempt_summary'
            : fresh
              ? 'workflow_telemetry'
              : summary
                ? 'retained'
                : (incoming.trainer_source ?? null),
    samples_retained: trend.length > 0 && !fresh,
    progress: {
      ...detailed,
      ...(completed !== undefined ? { global_step: completed } : {}),
      ...(total !== undefined ? { total_steps: total } : {}),
      percent,
    },
  }
}
