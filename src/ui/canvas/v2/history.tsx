import * as React from 'react'
import type { Summaries, Checkpoints, Upload } from '../../../queries/visual-training.js'
import type { Props } from './data.js'
import { useResult } from './read.js'
const size = (v: number) => v.toLocaleString('en-US') + ' B'
const date = (s?: string | null) =>
  s && Number.isFinite(Date.parse(s))
    ? new Date(s).toISOString().slice(0, 23).replace('T', ' ') + ' UTC'
    : '—'
type Point = Upload['points'][number]
function Fact({ label, value }: { label: string; value?: string | number | null }) {
  return value != null ? (
    <div className="v2-row">
      <small>{label}</small>
      <b>{value}</b>
    </div>
  ) : null
}
export function History({ job, t }: Props) {
  const [revision, refresh] = React.useState(0)
  const [speed, setSpeed] = React.useState(false)
  const [selection, pick] = React.useState('')
  const poll = !job.terminal && !job.stale
  const checks = useResult<Checkpoints>(job, 'read_training_checkpoints', job.scope, revision, poll)
  const curve = useResult<Upload>(job, 'read_training_upload_progress', job.scope, revision, poll)
  const observation = job.observation
  const summary: Summaries =
    observation.id === job.scope.jobId &&
    (!job.scope.attempt_id || job.scope.attempt_id === observation.attempt_id) &&
    (!job.scope.round_id || job.scope.round_id === observation.round_id)
      ? (observation as Summaries)
      : {}
  const up = curve.value ?? summary.upload_summary
  const valid = up && up.status !== 'unavailable'
  const items = checks.value?.items ?? summary.checkpoints_summary ?? []
  const active = selection || (!valid && items.length ? items.at(-1)?.checkpoint_id : '')
  const cp = items.find((c) => c.checkpoint_id === active)
  const detail = checks.value?.items.find((c) => c.checkpoint_id === active)
  const pts = valid
    ? (curve.value?.points ?? [])
        .filter((p) => Number.isFinite(Date.parse(p.at)))
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    : []
  const get = (p: Point) => (speed ? p.speed_mbps : p.progress_pct)
  const shown = pts.filter((p) => get(p) != null)
  const point = shown.find((p) => '@' + p.at === selection) ?? shown.at(-1)
  const max = speed ? Math.max(0, ...shown.map((p) => get(p) ?? 0)) : 100
  const first = Date.parse(shown[0]?.at),
    last = Date.parse(shown.at(-1)?.at ?? '')
  const x = (p: Point) => (last === first ? 440 : 88 + (720 * (Date.parse(p.at) - first)) / (last - first))
  const y = (p: Point) => 310 - (max ? (250 * (get(p) ?? 0)) / max : 0)
  const units = speed ? ' MiB/s' : '%'
  const total = checks.value?.total_count ?? summary.checkpoint_count
  const label = (s: string) =>
    s === 'completed'
      ? t('已完成', 'Completed')
      : s === 'pending'
        ? t('待上传', 'Pending')
        : s === 'uploading'
          ? t('上传中', 'Uploading')
          : s === 'failed'
            ? t('失败', 'Failed')
            : s
  return (
    <div className="v2-grid">
      <div className="v2-stage">
        <div className="v2-row">
          <h3>
            {t('权重上传', 'Weight upload')}
            {valid ? ' · ' + label(up.status) : ''}
          </h3>
          <button type="button" onClick={() => refresh((v) => v + 1)}>
            {t('刷新', 'Refresh')}
          </button>
        </div>
        <div className="v2-row">
          <small>{valid ? size(up.uploaded_bytes) + ' / ' + size(up.total_bytes) : ''}</small>
          <div className="v2-toggle">
            {[false, true].map((s) => (
              <button
                type="button"
                key={String(s)}
                aria-pressed={s === speed}
                onClick={() => {
                  setSpeed(s)
                  pick('')
                }}
              >
                {s ? t('传输速度', 'Speed') : t('上传进度', 'Progress')}
              </button>
            ))}
          </div>
        </div>
        {curve.error && <small role="status">{t('上传详情读取失败', 'Upload details unavailable')}</small>}
        {shown.length ? (
          <div className="v2-svg">
            <svg viewBox="0 0 880 380" aria-label={t('上传采样', 'Upload samples')}>
              {(max ? [0, 1, 2, 3, 4] : [0]).map((i) => (
                <g key={i}>
                  <path
                    d={'M88 ' + (310 - i * 62.5) + 'H808'}
                    stroke="var(--vc-stroke)"
                    strokeDasharray="5 5"
                  />
                  <text x="76" y={315 - i * 62.5} fill="var(--vc-mute)" textAnchor="end" fontSize="14">
                    {Number(((max * i) / 4).toFixed(2))}
                  </text>
                </g>
              ))}
              <text x="32" y="28" fill="var(--vc-mute)">
                {units}
              </text>
              {pts.map((p, i) =>
                i && get(p) != null && get(pts[i - 1]) != null ? (
                  <line
                    key={p.at}
                    x1={x(pts[i - 1])}
                    y1={y(pts[i - 1])}
                    x2={x(p)}
                    y2={y(p)}
                    stroke="var(--vc-0)"
                    strokeWidth="2"
                    strokeDasharray="6 5"
                  />
                ) : null,
              )}
              {shown.map((p) => (
                // biome-ignore lint/a11y/useSemanticElements: SVG groups cannot contain HTML buttons. Keyboard access mirrors the controls below.
                <g
                  key={p.at}
                  className="v2-node"
                  role="button"
                  tabIndex={0}
                  aria-label={date(p.at) + ' ' + get(p) + units}
                  onClick={() => pick('@' + p.at)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') pick('@' + p.at)
                  }}
                >
                  <title>{date(p.at) + ' · ' + get(p) + units}</title>
                  <circle cx={x(p)} cy={y(p)} r={p === point ? 16 : 7} fill="var(--vc-0)" opacity=".15" />
                  <circle cx={x(p)} cy={y(p)} r={p === point ? 6 : 3.5} fill="var(--vc-0)" />
                </g>
              ))}
              {point && (
                <text x={x(point)} y={y(point) - 21} textAnchor="middle" fill="var(--vc-0)" fontSize="18">
                  {get(point)}
                  {units}
                </text>
              )}
              {[...new Set([first, last])].map((v) => (
                <text
                  key={v}
                  x={first === last ? 440 : v === first ? 88 : 808}
                  y="350"
                  textAnchor="middle"
                  fill="var(--vc-mute)"
                  fontSize="15"
                >
                  {new Date(v).toISOString().slice(11, 23)}
                </text>
              ))}
            </svg>
          </div>
        ) : (
          <div className="v2-empty">
            {curve.loading ? t('读取中…', 'Loading…') : t('暂无上传采样', 'No upload samples')}
          </div>
        )}
        <small>
          {shown.length > 0 && t('UTC · 虚线仅连接采样点', 'UTC · dashed lines connect samples')}{' '}
          {total != null && ' · ' + t('检查点', 'Checkpoints') + ' ' + total}
        </small>
      </div>
      <aside className="v2-inspector">
        {cp ? (
          <>
            <h3>
              {t('检查点', 'Checkpoint')} · {cp.checkpoint_id}
            </h3>
            <small>{date(cp.created_at)}</small>
            <div className="v2-value">
              Step {cp.step}
              <strong>
                {detail?.metrics.train_loss != null
                  ? 'Loss ' + detail.metrics.train_loss
                  : detail?.metrics.loss != null
                    ? 'Loss ' + detail.metrics.loss
                    : ''}
              </strong>
            </div>
            <Fact label="Epoch" value={cp.epoch} />
            <Fact label="Eval loss" value={detail?.metrics.eval_loss} />
            <Fact label={t('文件大小', 'Size')} value={detail && size(detail.size_bytes)} />
            <Fact label={t('存储状态', 'Storage')} value={cp.storage_status} />
            <Fact label={t('可恢复', 'Resumable')} value={cp.resumable ? t('是', 'Yes') : t('否', 'No')} />
          </>
        ) : valid ? (
          <>
            <h3>{point ? t('上传采样', 'Upload sample') : t('上传汇总', 'Upload summary')}</h3>
            {point && <small>{date(point.at)}</small>}
            <div className="v2-value">
              {t('已上传', 'Uploaded')}
              <strong>{point?.progress_pct ?? up.progress_pct}%</strong>
              {size(point?.uploaded_bytes ?? up.uploaded_bytes)}
            </div>
            <Fact
              label={t('采样速度', 'Sample speed')}
              value={point?.speed_mbps != null ? point.speed_mbps + ' MiB/s' : null}
            />
            <Fact
              label={t('平均速度', 'Average speed')}
              value={up.avg_speed_mbps != null ? up.avg_speed_mbps + ' MiB/s' : null}
            />
            <Fact
              label={t('上传耗时', 'Duration')}
              value={up.duration_seconds != null ? up.duration_seconds + ' s' : null}
            />
            {up.started_at && <Fact label={t('开始', 'Start')} value={date(up.started_at)} />}
            {up.completed_at && <Fact label={t('完成', 'End')} value={date(up.completed_at)} />}
          </>
        ) : (
          <small>{t('暂无上传摘要', 'No upload summary')}</small>
        )}
        {checks.error && (
          <small role="status">{t('检查点详情读取失败', 'Checkpoint details unavailable')}</small>
        )}
        {!items.length && !checks.loading && <small>{t('暂无检查点记录', 'No checkpoint records')}</small>}
      </aside>
      <div className="v2-strip">
        {items.map((c) => (
          <button
            type="button"
            key={c.checkpoint_id}
            onClick={() => pick(c.checkpoint_id)}
            aria-pressed={cp === c}
          >
            <b>
              {t('检查点', 'Checkpoint')} · Step {c.step}
            </b>
            {date(c.created_at)}
          </button>
        ))}
        {valid && (
          <button type="button" onClick={() => pick('')} aria-pressed={!selection}>
            <b>{t('权重上传', 'Upload')}</b>
            {up.progress_pct}%
          </button>
        )}
        {shown.map((p) => (
          <button key={p.at} type="button" onClick={() => pick('@' + p.at)} aria-pressed={!cp && p === point}>
            <b>
              {get(p)}
              {units}
            </b>
            {date(p.at).slice(11)}
          </button>
        ))}
      </div>
    </div>
  )
}
