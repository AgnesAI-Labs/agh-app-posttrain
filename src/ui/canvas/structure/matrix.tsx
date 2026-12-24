import * as React from 'react'
import type { Tensor, Tiles, Values } from '../../../queries/weights.js'
import { type Context, useInspection, failure } from './inspection.js'
import { Heatmap } from './heatmap.js'
type Props = { ctx: Context; item: Tensor; aid: string; diff: boolean }
function ElementValue({ ctx, item, aid, diff }: Props) {
  const { t } = ctx
  const [attempt, repeat] = React.useState(0)
  const [coord, set] = React.useState<{ row_start: number; col_start: number }>()
  const result = useInspection<Values>(
    ctx,
    'read_weight_values',
    coord
      ? {
          analysis_id: aid,
          tensorId: item.tensor_id,
          ...coord,
          row_end: coord.row_start + 1,
          col_end: coord.col_start + 1,
        }
      : null,
    attempt,
  )
  const v = result.value
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) set(undefined)
      }}
    >
      <summary>{t('按坐标核对原值', 'Inspect a value')}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          repeat((i) => i + 1)
          set({ row_start: Number(data.get('row')), col_start: Number(data.get('col')) })
        }}
      >
        {['row', 'col'].map((k, i) => (
          <label key={k}>
            {i ? t('列', 'Column') : t('行', 'Row')}
            <input
              type="number"
              required
              name={k}
              defaultValue="0"
              min="0"
              max={item.shape[i] - 1}
              step="1"
              onChange={() => set(undefined)}
            />
          </label>
        ))}
        <button className="ms-primary" type="submit" disabled={!!coord && !result.error}>
          {t('读取', 'Read')}
        </button>
      </form>
      {result.error && (
        <p>
          {failure(result.error, t)}{' '}
          <button type="button" onClick={ctx.retry}>
            {t('重新读取分析', 'Reload analysis')}
          </button>
        </p>
      )}
      {coord && !result.error && !v && <p role="status">{t('读取中…', 'Loading…')}</p>}
      {v && (
        <div className="wi-values">
          {diff && v.base_values && (
            <div>
              {t('基础', 'Base')} <b>{v.base_values[0][0]}</b>
            </div>
          )}
          <div>
            {t('训练后', 'Trained')} <b>{v.trained_values[0][0]}</b>
          </div>
          {diff && v.delta_values && (
            <div>
              Δ <b>{v.delta_values[0][0]}</b>
            </div>
          )}
          <small>
            {v.storage_dtype} {v.compute_dtype} {v.dequantized ? t('已反量化', 'Dequantized') : ''}
          </small>
        </div>
      )}
    </details>
  )
}
export function Matrix(props: Props) {
  const { ctx, item, diff, aid } = props
  const { m, t } = ctx
  const [rows, cols] = item.shape
  const views = (item.available_views ?? []).filter(
    (v) => v === 'trained' || (diff && (v === 'base' || v === 'delta')),
  )
  const [chosen, choose] = React.useState('')
  const view = views.includes(chosen) ? chosen : views.includes('delta') ? 'delta' : views[0]
  const [aggregation, aggregate] = React.useState('mean_abs')
  const valid = item.shape.length === 2 && rows > 0 && cols > 0
  const divisor = m.caps?.values ? 1 : 4
  const y = Math.min(32, Math.max(1, Math.floor(rows / divisor)))
  const x = Math.min(64, Math.max(1, Math.floor(cols / Math.ceil(divisor / Math.floor(rows / y)))))
  const show = valid && m.caps?.tiles && view && rows * cols >= divisor
  const tiles = useInspection<Tiles>(
    ctx,
    'read_weight_tiles',
    show
      ? {
          analysis_id: aid,
          tensorId: item.tensor_id,
          view,
          row_start: 0,
          col_start: 0,
          row_end: rows,
          col_end: cols,
          bins_x: x,
          bins_y: y,
          aggregation,
        }
      : null,
  )
  return (
    <section>
      <small>
        {item.role} · {item.dtype}
      </small>
      <h3>{item.module_path ?? item.tensor_id}</h3>
      {show && (
        <>
          <div className="wi-switch">
            {views.map((v) => (
              <button type="button" key={v} aria-pressed={v === view} onClick={() => choose(v)}>
                {v === 'base'
                  ? t('基础权重', 'Base')
                  : v === 'trained'
                    ? t('训练后权重', 'Trained')
                    : t('权重差异', 'Delta')}
              </button>
            ))}
            <select
              value={aggregation}
              aria-label={t('聚合方式', 'Aggregation')}
              onChange={(e) => aggregate(e.target.value)}
            >
              <option value="mean_abs">{t('绝对值均值', 'Mean absolute')}</option>
              <option value="mean">{t('均值', 'Mean')}</option>
              <option value="max_abs">{t('绝对值最大值', 'Max absolute')}</option>
            </select>
          </div>
          {tiles.value ? (
            <Heatmap key={view + aggregation} data={tiles.value} t={t} />
          ) : (
            <p role="status">
              {tiles.error ? (
                <>
                  {failure(tiles.error, t)}{' '}
                  <button type="button" onClick={ctx.retry}>
                    {t('重新读取分析', 'Reload analysis')}
                  </button>
                </>
              ) : (
                t('正在读取区域统计…', 'Loading statistics…')
              )}
            </p>
          )}
        </>
      )}
      {valid && m.caps?.values && <ElementValue {...props} />}
    </section>
  )
}
