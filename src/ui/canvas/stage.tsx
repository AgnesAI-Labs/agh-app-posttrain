import * as React from 'react'
import { Art, Flow } from './art/index.js'
import type { usePipeline } from './pipeline/index.js'

const layout = [
  [210, 140],
  [210, 320],
  [210, 500],
  [790, 320],
  [1250, 320],
]
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
type Camera = { x: number; y: number; zoom: number }
const origin = { x: 0, y: 0, zoom: 1 }
const symbols = {
  pointer: 'M5 3l15 9-7 1-4 7z',
  hand: 'M6 12V6a2 2 0 0 1 4 0V4a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v3a2 2 0 0 1 4 0v5a8 8 0 0 1-14 5l-6-7q-1-3 2-2l2 2M10 6v5m4-5v5m4-2v3',
  undo: 'M9 5 3 11l6 6M3 11h11q7 0 7 8',
  redo: 'm15 5 6 6-6 6m6-6H10q-7 0-7 8',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  layout: 'M3 4h7v5H3zM3 15h7v5H3zM15 9h6v6h-6zM10 6.5h2v11h-2M12 12h3',
  fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  right: 'M9 6l6 6-6 6',
  tasks: 'M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10',
  monitor: 'M2 12h5l3-8 4 16 3-8h5',
  play: 'M6 4l13 8-13 8z',
  box: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  close: 'M5 5l14 14M19 5L5 19',
}
export function Glyph({ name }: { name: keyof typeof symbols }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden="true"
    >
      <path d={symbols[name]} />
    </svg>
  )
}
type Props = Omit<React.ComponentProps<typeof Flow>, 'phase' | 'positions'> & {
  phase: ReturnType<typeof usePipeline>
  english: boolean
  nodes: string[][]
  onOpen: (index: number) => void
  disabled: boolean
}
export function Stage({ nodes, english, phase, onOpen, disabled, ...flow }: Props) {
  const tx = (zh: string, en: string) => (english ? en : zh)
  const stage = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState([1400, 640]),
    [camera, move] = React.useState<Camera>(origin),
    [positions, place] = React.useState(layout),
    [hand, setHand] = React.useState(false),
    [active, setActive] = React.useState(-1)
  const [past, save] = React.useState<number[][][]>([]),
    [future, redo] = React.useState<number[][][]>([])
  const drag = React.useRef<{
    x: number
    y: number
    id: number
    which: number
    start: number[][]
    camera: Camera
    moved: boolean
  }>()
  const suppress = React.useRef(false)
  const [width, height] = size
  const fit = Math.min(width / 1370, height / 578, 1.25)
  const scale = fit * camera.zoom
  const zoomAt = React.useCallback(
    (factor: number, x = 0, y = 0) =>
      move((c) => {
        const zoom = clamp(c.zoom * factor, 0.58, 4)
        return { zoom, x: x - ((x - c.x) * zoom) / c.zoom, y: y - ((y - c.y) * zoom) / c.zoom }
      }),
    [],
  )
  React.useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const resize = () => setSize([el.clientWidth, el.clientHeight])
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    function wheel(e: WheelEvent) {
      if (!el || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(
        Math.exp(-clamp(e.deltaY, -100, 100) * 0.002),
        e.clientX - r.left - r.width / 2,
        e.clientY - r.top - r.height / 2,
      )
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [zoomAt])
  function start(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return
    const node = (e.target as Element).closest<HTMLElement>('[data-vertex]')
    suppress.current = false
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      which: hand || !node ? -1 : Number(node.dataset.vertex),
      start: positions,
      camera,
      moved: false,
    }
  }
  function update(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.x,
      y = e.clientY - d.y
    if (!d.moved && Math.hypot(x, y) < 4) return
    if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId)
    d.moved = true
    if (d.which === -1) move({ ...d.camera, x: d.camera.x + x, y: d.camera.y + y })
    else
      place(
        d.start.map(([a, b], i) =>
          i === d.which
            ? [
                clamp(
                  a + x / scale,
                  i === 4 ? 115 : i === 3 ? 205 : 172,
                  i === 4 ? 1285 : i === 3 ? 1195 : 1228,
                ),
                clamp(b + y / scale, i === 4 ? 132 : i === 3 ? 273 : 70, i === 4 ? 508 : i === 3 ? 436 : 570),
              ]
            : [a, b],
        ),
      )
  }
  function finish(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    suppress.current = d.moved
    if (d.moved && d.which !== -1) {
      save([...past.slice(-29), d.start])
      redo([])
    }
    drag.current = undefined
  }
  function tool(
    icon: keyof typeof symbols,
    title: string,
    action: () => void,
    off = false,
    pressed?: boolean,
  ) {
    return (
      <button
        type="button"
        disabled={off}
        aria-label={title}
        title={title}
        aria-pressed={pressed}
        onClick={action}
      >
        <Glyph name={icon} />
      </button>
    )
  }
  const [cx, cy] = positions[3]
  return (
    <>
      <div
        ref={stage}
        className="vc-stage"
        data-hand={hand}
        onPointerDown={start}
        onPointerMove={update}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      >
        <div
          className="vc-world"
          style={
            {
              '--vc-type': clamp(0.73 / fit, 1, 1.32),
              transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + scale + ')',
            } as React.CSSProperties
          }
        >
          <Flow {...flow} phase={phase.index} members={phase.members} active={active} positions={positions} />
          {nodes.map(([label, value, note], i) => {
            const [x, y] = positions[i]
            return (
              <button
                type="button"
                disabled={disabled}
                key={label}
                data-vertex={i}
                className="vc-node"
                style={{ left: x, top: y - (flow.running && i === 3 ? 237 : 0) }}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(-1)}
                title={[label, value, note].filter(Boolean).join(' · ')}
                onClick={(e) => {
                  if (!e.detail || (!suppress.current && !hand)) onOpen(i)
                }}
              >
                <span className="vc-art">
                  <Art index={i} dark={flow.dark} />
                </span>
                <span className="vc-caption">
                  {label}
                  <Glyph name="right" />
                </span>
                <strong>{value}</strong>
                <small>{note}</small>
                {i !== 3 && <i />}
              </button>
            )
          })}
          {flow.running && (
            <button
              type="button"
              data-vertex={3}
              className="vc-sphere"
              style={{ left: cx, top: cy, color: phase.color }}
              onClick={(e) => {
                if (!e.detail || (!suppress.current && !hand)) onOpen(3)
              }}
            >
              {!english && <small key={phase.englishLabel}>{phase.englishLabel}</small>}
              <strong key={phase.label}>{phase.label}</strong>
              <code>{phase.subtitle}</code>
            </button>
          )}
        </div>
      </div>
      <div className="vc-tools">
        {tool('pointer', tx('选取节点', 'Select nodes'), () => setHand(false), false, !hand)}
        {tool('hand', tx('平移画布', 'Pan canvas'), () => setHand(true), false, hand)}
        <i />
        {tool(
          'undo',
          tx('撤销移动', 'Undo move'),
          () => {
            place(past[past.length - 1])
            save(past.slice(0, -1))
            redo([...future, positions])
          },
          !past.length,
        )}
        {tool(
          'redo',
          tx('重做移动', 'Redo move'),
          () => {
            place(future[future.length - 1])
            redo(future.slice(0, -1))
            save([...past, positions])
          },
          !future.length,
        )}
        {tool('layout', tx('自动布局', 'Auto layout'), () => {
          if (positions !== layout) {
            save([...past, positions])
            redo([])
            place(layout)
          }
          move(origin)
        })}
        <i />
        {tool('minus', tx('缩小', 'Zoom out'), () => zoomAt(0.8), camera.zoom <= 0.58)}
        <span>{Math.round(scale * 100)}%</span>
        {tool('plus', tx('放大', 'Zoom in'), () => zoomAt(1.25), camera.zoom >= 4)}
        {tool('fit', tx('适应画布', 'Fit canvas'), () => move(origin))}
      </div>
      <button
        type="button"
        className="vc-map"
        title={tx('定位画布', 'Center view')}
        aria-label={tx('定位画布', 'Center view')}
        onClick={(e) => {
          if (!e.detail) return move(origin)
          const b = e.currentTarget.getBoundingClientRect()
          move({
            ...camera,
            x: (0.5 - (e.clientX - b.left) / b.width) * 1400 * scale,
            y: (0.5 - (e.clientY - b.top) / b.height) * 640 * scale,
          })
        }}
      >
        <svg viewBox="0 0 1400 640" aria-hidden="true">
          {positions.map(([x, y], i) => (
            <g key={nodes[i][0]}>
              <path
                d={'M' + x + ' ' + y + 'L' + cx + ' ' + cy}
                stroke="currentColor"
                strokeWidth="8"
                opacity=".48"
              />
              <rect
                x={x - 78}
                y={y - (i === 3 ? 132 : 40)}
                width="156"
                height={i === 3 ? 264 : 80}
                rx="14"
                fill={'var(--vc-' + i + ')'}
              />
            </g>
          ))}
          <rect
            x={700 - (camera.x + width / 2) / scale}
            y={320 - (camera.y + height / 2) / scale}
            width={width / scale}
            height={height / scale}
            fill="none"
            stroke="currentColor"
            strokeWidth="14"
          />
        </svg>
      </button>
    </>
  )
}
