import * as React from 'react'
import { Stats, duration } from './insights.js'
import { Loading } from './loading.js'
import type { Copy } from './messages.js'
import { SampleChart } from './sample-chart.js'
import { displayValue, observedProgress } from './task-center-model.js'
import { useTaskObservation } from './use-task-observation.js'
import { statusLabel, type Row } from './visual-model.js'

type PreviewProps = Pick<
  Parameters<typeof useTaskObservation>[0],
  'ctx' | 'workspaceId' | 'generation' | 'readQuery'
> & {
  t: Copy
  recordName(row: Row): string
  openDetail(row: Row): void
}

function lossSamples(trainer: Row) {
  return (trainer.trend ?? [])
    .flatMap(({ step, loss }) =>
      typeof step === 'number' && Number.isFinite(step) && typeof loss === 'number' && Number.isFinite(loss)
        ? [{ x: step, y: loss }]
        : [],
    )
    .sort((a, b) => a.x - b.x)
}

function lastLoss(trainer: Row, points: ReturnType<typeof lossSamples>) {
  const loss = trainer.last_loss
  return typeof loss === 'number' && Number.isFinite(loss) ? loss : points.at(-1)?.y
}

// The directory can omit all telemetry. Never fan out observation reads for table rows.
function tableSummary(row: Row) {
  const observation = row.observation ?? row
  const { percent } = observedProgress({ ...row, observation })
  const trainer = observation.trainer_summary ?? {}
  const points = lossSamples(trainer)
  return { percent, loss: lastLoss(trainer, points), points }
}

export function hasTrainingMetrics(row: Row) {
  const { percent, loss } = tableSummary(row)
  return percent != null || loss != null
}

export function TrainingTableMetrics({ row }: { row: Row }) {
  const { percent, loss, points } = tableSummary(row)
  const samples = points.slice(-48)
  const first = samples.at(0),
    last = samples.at(-1)
  const values = samples.map((p) => p.y)
  const low = Math.min(...values),
    high = Math.max(...values)
  return (
    <>
      <td>
        {percent == null ? (
          '—'
        ) : (
          <div className="pt-snapshot">
            <span className="pt-progress-track">
              <span style={{ width: percent + '%' }} />
            </span>
            {displayValue(percent)}%
          </div>
        )}
      </td>
      <td>
        <div className="pt-snapshot">
          {first && last && last.x > first.x && (
            <svg viewBox="0 0 80 26" aria-hidden="true" width="80" height="26">
              <polyline
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.6"
                points={samples
                  .map((p) =>
                    [
                      1 + (78 * (p.x - first.x)) / (last.x - first.x),
                      high === low ? 13 : 23 - (20 * (p.y - low)) / (high - low),
                    ].join(','),
                  )
                  .join(' ')}
              />
            </svg>
          )}
          {loss == null ? '—' : displayValue(loss)}
        </div>
      </td>
    </>
  )
}

function TrainingPreview({
  row,
  ctx,
  workspaceId,
  readQuery,
  generation,
  t,
  recordName,
  openDetail,
}: PreviewProps & { row: Row }) {
  const {
    phase,
    pendingDetail,
    stale,
    failed,
    trainer,
    progress,
    terminal,
    aggregate,
    observation,
    lastAt,
    trainerSamples,
  } = useTaskObservation({
    row,
    ctx,
    workspaceId,
    readQuery,
    generation,
    tab: 'preview',
    offset: 0,
    round: '',
    attempt: '',
    reload: 0,
    windowMinutes: 60,
    stepSeconds: 60,
    metricFilter: '',
  })
  const points = React.useMemo(() => lossSamples(trainer), [trainer])
  const loss = lastLoss(trainer, points)
  const start = Date.parse(aggregate.createdAt ?? observation.createdAt ?? row.createdAt ?? '')
  const end = Date.parse(
    aggregate.finishedAt ??
      observation.finishedAt ??
      row.finishedAt ??
      (!terminal ? lastAt : undefined) ??
      '',
  )
  const steps = progress.completed ?? trainer.global_step ?? points.at(-1)?.x
  const unavailable = failed || trainerSamples === '读取失败'
  return (
    <section className="pt-training-preview" aria-label={t('实时监控')}>
      <header>
        <div>
          <h3>{recordName(row)}</h3>
          <small>{row.modelName ?? row.model_name ?? row.datasetName}</small>
        </div>
        <span className={'pt-task-status is-' + phase}>{t(statusLabel(phase))}</span>
      </header>
      {unavailable || stale ? (
        <p className="pt-task-notice" role="status">
          {t(unavailable ? '读取失败' : '监控数据可能已过期，请刷新数据。')}
        </p>
      ) : null}
      {!row.remoteId ? (
        <p>{t('任务提交到平台后可查看监控。')}</p>
      ) : pendingDetail && !failed ? (
        <Loading t={t} label={t('正在读取任务详情…')} />
      ) : (
        <>
          <Stats
            t={t}
            items={[
              ['训练进度', progress.percent == null ? '—' : displayValue(progress.percent) + '%'],
              [
                '训练步数',
                steps == null ? '—' : progress.total == null ? steps : steps + ' / ' + progress.total,
              ],
              ['训练损失', loss == null ? '—' : displayValue(loss)],
              ['任务耗时', end >= start ? duration(Math.floor((end - start) / 1000), t) : '—'],
            ]}
          />
          <SampleChart
            t={t}
            variant="area"
            title={t('训练损失 · 按步数')}
            points={points}
            live={!terminal && !stale && !unavailable}
            complete={terminal}
            emptyCopy={unavailable ? undefined : t('等待平台上报新的训练步数和 Loss 采样。')}
          />
        </>
      )}
      <footer>
        <button type="button" className="pt-task-btn is-primary" onClick={() => openDetail(row)}>
          {t('查看详情')}
        </button>
      </footer>
    </section>
  )
}

export function TrainingSplit({
  rows,
  previewKey,
  select,
  ...props
}: PreviewProps & {
  rows: Row[]
  previewKey?: string
  select(key?: string): void
}) {
  const current = rows.find((row) => row.key === previewKey) ?? rows[0]
  if (!current) return null
  return (
    <div className="pt-training-split">
      <fieldset className="pt-training-picker" aria-label={props.t('训练任务')}>
        {rows.map((row) => (
          <button type="button" key={row.key} aria-pressed={current === row} onClick={() => select(row.key)}>
            <span>
              <strong>{props.recordName(row)}</strong>
              <small>
                {[
                  row.modelName ?? row.model_name ?? row.datasetName,
                  String(row.remoteId ?? row.id ?? '').slice(0, 8),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            <span className={'pt-task-status is-' + row.phase}>
              {props.t(statusLabel(row.phase ?? 'unknown'))}
            </span>
          </button>
        ))}
      </fieldset>
      <TrainingPreview
        {...props}
        key={JSON.stringify([current.projectId, current.key, current.runId, current.remoteId])}
        row={current}
      />
    </div>
  )
}
