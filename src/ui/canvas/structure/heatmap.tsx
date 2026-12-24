import * as React from 'react'
import type { Tiles } from '../../../queries/weights.js'
import type { Text } from './inspection.js'
import { fmt } from './profile.js'
import { paint, particleScale, statistics } from './particles.js'
import { clamp } from './stack.js'

function ticks(edges: number[]) {
  const bins = edges.length - 1,
    n = Math.min(4, bins)
  return Array.from({ length: n + 1 }, (_, i) => {
    const k = Math.round((i * bins) / n)
    return (
      <span key={k} style={{ '--at': (k / bins) * 100 + '%' } as React.CSSProperties}>
        {edges[k] - Number(k === bins)}
      </span>
    )
  })
}

export function Heatmap({ data, t }: { data: Tiles; t: Text }) {
  const { row_edges: rows, col_edges: cols, counts } = data
  const { cells, fractions, min, max, size } = React.useMemo(() => statistics(data), [data])
  const w = cols.length - 1,
    h = rows.length - 1
  const base = React.useRef<HTMLCanvasElement>(null),
    fx = React.useRef<HTMLCanvasElement>(null)
  const [point, set] = React.useState<number>()
  const [locked, lock] = React.useState(false)
  React.useLayoutEffect(() => {
    if (base.current && fx.current) return paint(base.current, fx.current, fractions)
  }, [fractions])
  if (!size) return <p>{t('此区域无有效数据。', 'No samples in this region.')}</p>
  if (min === max && size === w * h)
    return (
      <p className="wi-uniform">
        {t('区域统计 · 各分区聚合值均为 ', 'All cells have the same aggregate · ')}
        <b>{fmt(min)}</b>
      </p>
    )
  const x = (point ?? 0) % w,
    y = Math.floor((point ?? 0) / w)
  const fraction = fractions[y][x]
  const pick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return (
      clamp(Math.floor(((e.clientY - rect.top) * h) / rect.height), 0, h - 1) * w +
      clamp(Math.floor(((e.clientX - rect.left) * w) / rect.width), 0, w - 1)
    )
  }
  const reset = () => {
    lock(false)
    set(undefined)
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && locked) {
      reset()
      e.stopPropagation()
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      set(point ?? 0)
      lock(!locked)
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      set(
        clamp(y + Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'), 0, h - 1) * w +
          clamp(x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'), 0, w - 1),
      )
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const hint = locked
    ? t('已锁定 · 再次点击或按 Esc 解锁', 'Pinned · Click again or press Esc to release')
    : t('悬停查看 · 点击锁定 · 方向键移动', 'Hover to inspect · Click to pin · Arrow keys to move')
  return (
    <div className="wi-plot">
      <div className="wi-field">
        <div aria-hidden="true" className="wi-y">
          {ticks(rows)}
        </div>
        <div aria-hidden="true" className="wi-x">
          {ticks(cols)}
        </div>
        <div className="wi-map">
          <canvas
            ref={base}
            tabIndex={0}
            aria-label={t('权重区域统计', 'Aggregated weights') + ' · ' + hint}
            onPointerMove={(e) => {
              if (!locked && e.pointerType !== 'touch') set(pick(e))
            }}
            onPointerLeave={() => {
              if (!locked) set(undefined)
            }}
            onClick={(e) => {
              const i = pick(e)
              set(i)
              lock(!(locked && point === i))
            }}
            onKeyDown={key}
          />
          <canvas ref={fx} className="wi-fx" />
          {point !== undefined && (
            <i
              className="wi-cross"
              style={{ left: ((x + 0.5) / w) * 100 + '%', top: ((y + 0.5) / h) * 100 + '%' }}
            />
          )}
        </div>
      </div>
      {min !== max && (
        <div className="ms-row">
          <b>{fmt(min)}</b>
          <i className="wi-scale" style={{ background: particleScale }}>
            {point !== undefined && fraction !== null && <i style={{ left: fraction * 100 + '%' }} />}
          </i>
          <b>{fmt(max)}</b>
        </div>
      )}
      <div className="wi-readout" aria-live="polite">
        {point !== undefined ? (
          <>
            {t('行 ', 'Rows ')}
            {rows[y]}–{rows[y + 1] - 1}
            {t(' · 列 ', ' · Columns ')}
            {cols[x]}–{cols[x + 1] - 1} ·{' '}
            <b>{fraction === null ? t('无数据', 'No data') : fmt(cells[y][x])}</b> · n = {counts[y][x]}
            {locked ? ' · ' + hint : ''}
          </>
        ) : (
          hint
        )}
      </div>
    </div>
  )
}
