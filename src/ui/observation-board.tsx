import { required } from '../contracts/required.js'
import { Loading } from './loading.js'
import * as React from 'react'
import type { Copy } from './messages.js'

import type { Row } from './view-data.js'
type Point = { x: number; y: number }
type Line = { name: string; unit: string; data: Point[]; color: string }
type Cursor = { x?: number; select: (x?: number) => void; axis: number[] }
export const serviceMetrics = [
  'gpu.utilization',
  'gpu.memory.used',
  'gpu.memory.free',
  'gpu.temperature',
  'gpu.power',
]
const specs = [
  ['util_percent', 'GPU 利用率', '%', 'teal'],
  ['fb_used_mib', '已用显存', 'MiB', 'blue'],
  ['fb_free_mib', '可用显存', 'MiB', 'blue'],
  ['temperature_c', 'GPU 温度', '℃', 'amber'],
  ['power_w', 'GPU 功耗', 'W', 'purple'],
  ['fb_total_mib', '总显存', 'MiB', 'blue'],
]
export function metricTitle(name: string, t: Copy) {
  const item = specs[serviceMetrics.indexOf(name)]
  return item ? t(item[1]) : name
}
const number = (n: number, digits = 5) =>
  n !== 0 && Math.abs(n) < 0.001
    ? n.toExponential(3)
    : n.toLocaleString('en-US', { maximumFractionDigits: digits })
const clock = (x: number) => new Date(x).toLocaleTimeString('en-GB', { hour12: false })
const sorted = (rows: { x: unknown; y: unknown }[]) =>
  rows.filter((p): p is Point => Number.isFinite(p.x) && Number.isFinite(p.y)).sort((a, b) => a.x - b.x)
function useCursor(lines: Line[]): Cursor {
  const [x, select] = React.useState<number>()
  const axis = [...new Set(lines.flatMap((l) => l.data.map((p) => p.x)))].sort((a, b) => a - b)
  return { axis, x: x != null && axis.includes(x) ? x : undefined, select }
}
function Plot({
  line,
  cursor,
  mini = false,
  bars = false,
  stepSeconds,
  t,
}: {
  line: Line
  cursor: Cursor
  mini?: boolean
  bars?: boolean
  stepSeconds?: number
  t: Copy
}) {
  const id = React.useId().replace(/:/g, '')
  const { axis, x, select } = cursor
  const { data, name, color, unit } = line
  const width = mini ? 240 : 520,
    height = mini ? 38 : 104
  const lo = Math.min(0, ...data.map((p) => p.y)),
    peak = Math.max(...data.map((p) => p.y))
  const hi = peak === lo ? 1 : peak
  const start = axis[0],
    end = required(axis.at(-1), 'EMPTY_SEQUENCE')
  const px = (v: number) => (start === end ? width / 2 : ((v - start) / (end - start)) * width)
  const py = (v: number) => height - ((v - lo) / (hi - lo)) * height
  const current = x == null ? data.at(-1) : data.find((p) => p.x === x)
  const parts: Point[][] = []
  for (const p of data) {
    const last = parts.at(-1)
    if (
      !last ||
      (mini && stepSeconds && p.x - required(last.at(-1), 'EMPTY_SEQUENCE').x > stepSeconds * 3000)
    )
      parts.push([p])
    else last.push(p)
  }
  function seek(e: React.PointerEvent<HTMLInputElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const target = start + ((end - start) * (e.clientX - box.left)) / box.width
    select(axis.reduce((a, b) => (Math.abs(a - target) <= Math.abs(b - target) ? a : b)))
  }
  const value = current ? number(current.y, mini ? 2 : 5) : '—'
  const legend = (
    <span className="ptx-label">
      <i />
      {name}
      {unit && <small>{unit}</small>}
    </span>
  )
  return (
    <div className={'ptx-plot ptx-' + color + (mini ? ' ptx-mini' : '')}>
      {mini ? (
        legend
      ) : (
        <div className="ptx-caption">
          {legend}
          <b>{value}</b>
        </div>
      )}
      <div className="ptx-canvas">
        {!mini && (
          <div className="ptx-scale">
            <span>{number(hi)}</span>
            <span>{number((hi + lo) / 2)}</span>
            <span>{number(lo)}</span>
          </div>
        )}
        <div className="ptx-scrubber">
          <input
            type="range"
            min={start}
            max={end}
            step="any"
            value={x ?? current?.x ?? end}
            onChange={(e) => {
              const target = e.currentTarget.valueAsNumber
              select(axis.reduce((a, b) => (Math.abs(a - target) <= Math.abs(b - target) ? a : b)))
            }}
            aria-label={name}
            aria-valuemin={start}
            aria-valuemax={end}
            aria-valuenow={x ?? current?.x ?? end}
            aria-valuetext={
              (mini ? clock(x ?? current?.x ?? end) : String(x ?? current?.x ?? end)) +
              ' · ' +
              value +
              ' ' +
              unit
            }
            onPointerMove={seek}
            onPointerDown={seek}
            onPointerLeave={() => select()}
            onBlur={() => select()}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(e.key)) return
              e.preventDefault()
              const index = axis.indexOf(x ?? end) + (e.key === 'ArrowLeft' ? -1 : 1)
              select(
                e.key === 'Escape'
                  ? undefined
                  : e.key === 'Home'
                    ? start
                    : e.key === 'End'
                      ? end
                      : axis[Math.max(0, Math.min(axis.length - 1, index))],
              )
            }}
          />
          <svg aria-hidden="true" viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none">
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".22" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
              </linearGradient>
            </defs>
            {(!mini ? [0, 0.5, 1] : [1]).map((v) => (
              <path
                key={v}
                d={'M0 ' + height * v + 'H' + width}
                stroke="var(--pt-line)"
                strokeDasharray="4 3"
              />
            ))}
            {bars
              ? data.map((p) => (
                  <rect
                    key={p.x}
                    x={px(p.x) - Math.min(3, (width / data.length) * 0.35)}
                    y={py(p.y)}
                    width={Math.min(6, (width / data.length) * 0.7)}
                    height={height - py(p.y)}
                    rx="1"
                    fill="currentColor"
                    opacity=".8"
                  />
                ))
              : parts.map((s) => {
                  const d = s.map((p, j) => (j ? 'L' : 'M') + px(p.x) + ' ' + py(p.y)).join(' ')
                  return (
                    <g key={s[0].x}>
                      <path d={d + ' V' + height + ' H' + px(s[0].x) + ' Z'} fill={'url(#' + id + ')'} />
                      <path
                        d={d}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                      {s.length === 1 && (
                        <path
                          d={'M' + px(s[0].x) + ' ' + py(s[0].y) + 'h0'}
                          vectorEffect="non-scaling-stroke"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeWidth="6"
                        />
                      )}
                    </g>
                  )
                })}
            {x != null && (
              <path d={'M' + px(x) + ' 0V' + height} stroke="currentColor" strokeDasharray="3 2" />
            )}
            {current && (
              <g strokeLinecap="round">
                {[9, 6].map((w) => (
                  <path
                    key={w}
                    d={'M' + px(current.x) + ' ' + py(current.y) + 'h0'}
                    vectorEffect="non-scaling-stroke"
                    stroke={w === 9 ? 'var(--pt-card)' : 'currentColor'}
                    strokeWidth={w}
                  />
                ))}
              </g>
            )}
          </svg>
        </div>
        {!mini && (
          <div className="ptx-axis">
            <span>{start}</span>
            <b>{x == null ? t('训练步数') : t('第 {step} 步', { step: x })}</b>
            {start !== end && <span>{end}</span>}
          </div>
        )}
      </div>
      {mini && (
        <>
          <b title={current ? clock(current.x) : undefined}>{value}</b>
          <span>{number(peak, 2)}</span>
        </>
      )}
    </div>
  )
}
function gpuLines(gpu: Row, t: Copy) {
  const devices = new Map<string, Line[]>()
  function add(device: string, index: number, values: Row[], name?: string, unit?: string) {
    const [_, label, u, color] = specs[index] ?? ['', name ?? '', unit ?? '', 'teal']
    const data = sorted(values.map((p) => ({ x: Date.parse(p.at ?? ''), y: p.value })))
    if (!data.length) return
    const lines = devices.get(device) ?? []
    lines.push({ name: t(label), unit: unit === 'Cel' ? '℃' : unit || u, color, data })
    devices.set(device, lines)
  }
  for (const d of gpu.devices ?? [])
    specs.forEach(([k], i) => {
      add(d.deviceRef ?? '', i, (d.metrics as Record<string, Row[]> | undefined)?.[k] ?? [])
    })
  if (!devices.size)
    for (const s of gpu.series ?? [])
      add(
        s.deviceRef ?? '',
        serviceMetrics.indexOf(s.name ?? ''),
        Array.isArray(s.samples) ? s.samples : [],
        s.name,
        s.unit,
      )
  return devices
}
export function DeviceBoard({ gpu, t }: { gpu: Row; t: Copy }) {
  const devices = React.useMemo(() => gpuLines(gpu, t), [gpu, t])
  const [device, setDevice] = React.useState('')
  const selected = devices.has(device) ? device : [...devices.keys()][0]
  const lines = devices.get(selected) ?? []
  const cursor = useCursor(lines)
  if (!lines.length) return gpu.series ? <p role="status">{t('暂无可用采样；缺测不按零值绘制。')}</p> : null
  const { axis, x } = cursor
  return (
    <section className="ptx-box ptx-dev">
      <div className="ptx-title">
        <h3>{t('GPU 资源监控')}</h3>
        {devices.size > 1 ? (
          <select
            aria-label={t('设备')}
            value={selected}
            onChange={(e) => {
              cursor.select()
              setDevice(e.target.value)
            }}
          >
            {[...devices.keys()].map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        ) : (
          selected && <code>{selected}</code>
        )}
      </div>
      <div className="ptx-mini ptx-head">
        <span>{t('指标')}</span>
        <span>{x == null ? t('采样趋势') : clock(x)}</span>
        <span>{t(x == null ? '末次' : '选中值')}</span>
        <span>{t('峰值')}</span>
      </div>
      {lines.map((line) => (
        <Plot
          key={selected + line.name}
          line={line}
          cursor={cursor}
          mini
          stepSeconds={gpu.stepSeconds}
          t={t}
        />
      ))}
      <div className="ptx-axis">
        <span>{clock(axis[0])}</span>
        <span>{t('共 {count} 个时刻', { count: axis.length })}</span>
        <span>{clock(required(axis.at(-1), 'EMPTY_SEQUENCE'))}</span>
      </div>
    </section>
  )
}
export function TrainerBoard({
  trainer,
  gpu,
  gpuPending,
  t,
  terminal,
}: {
  gpuPending?: boolean
  trainer: Row
  gpu?: Row
  t: Copy
  terminal: boolean
}) {
  const trend: Row[] = trainer.trend ?? []
  const lines = ['loss', 'learning_rate']
    .map((k, i) => ({
      name: i ? t('学习率') : 'Loss',
      unit: '',
      color: i ? 'blue' : 'teal',
      data: sorted(trend.map((p) => ({ x: p.step, y: p[k] }))),
    }))
    .filter((l) => l.data.length)
  const cursor = useCursor(lines)
  return (
    <div className="ptx-board">
      {!!lines.length && (
        <section className="ptx-box ptx-trend">
          <div className="ptx-title">
            <h3>{t('训练趋势')}</h3>
            <span>
              {terminal ? t('历史采样') : t('已采样')} · {cursor.axis.length} {t('步')}
            </span>
          </div>
          {lines.map((l) => (
            <Plot key={l.color} line={l} cursor={cursor} bars={l.color === 'blue'} t={t} />
          ))}
        </section>
      )}
      {gpuPending && !gpu && (
        <section className="ptx-box">
          <div className="ptx-title">
            <h3>{t('GPU 资源监控')}</h3>
          </div>
          <Loading t={t} shape="chart" label={t('正在读取监控采样…')} />
        </section>
      )}
      {gpu && <DeviceBoard gpu={gpu} t={t} />}
    </div>
  )
}
