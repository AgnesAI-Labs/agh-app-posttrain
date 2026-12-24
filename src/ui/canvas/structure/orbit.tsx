import type { Analysis } from '../../../queries/weights.js'
import * as React from 'react'
import { camera, clamp, drawStack } from './stack.js'
import type { Profile } from './profile.js'
type Pointer = { x: number; y: number }
function distance(pointers: Map<number, Pointer>) {
  const [a, b] = Array.from(pointers.values())
  return Math.hypot(a.x - b.x, a.y - b.y) || 1
}
const paths = {
  play: 'M3 4v6h6M3.5 10A9 9 0 1 1 5 18M10 9l5 3-5 3z',
  spin: 'M3 11c0-4 18-4 18 1s-17 6-18 1M6 7l-3 4 5 1M11 4v2m0 12v2',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  home: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
}
export function LoadingOrbit({ dark }: { dark: boolean }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  React.useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const cam = camera()
    let frame = 0,
      last = -Infinity
    const draw = (now: number) => {
      if (now - last >= 31) {
        drawStack(ctx, cam, undefined, 0, dark, false, media.matches, now, 0)
        last = now
      }
      if (!media.matches) frame = requestAnimationFrame(draw)
    }
    const refresh = () => {
      cancelAnimationFrame(frame)
      last = -Infinity
      draw(performance.now())
    }
    const observer = new ResizeObserver(refresh)
    observer.observe(ctx.canvas)
    media.addEventListener('change', refresh)
    refresh()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      media.removeEventListener('change', refresh)
    }
  }, [dark])
  return <canvas ref={canvas} />
}
interface OrbitProps {
  model: Profile
  modules: Analysis['other_modules']
  dark: boolean
  english: boolean
  layer: number
  trained: boolean
  drill: (n: number) => void
  hover: React.MutableRefObject<number>
  step: (n: number) => void
  animate: boolean
}
export function Orbit({
  model,
  modules,
  dark,
  english: en,
  layer,
  trained,
  drill,
  hover,
  step,
  animate,
}: OrbitProps) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [cam] = React.useState(camera)
  const [zoom, setZoom] = React.useState(1),
    [spin, setSpin] = React.useState(false)
  const [pointers] = React.useState(() => new Map<number, Pointer>())
  const click = React.useRef({ x: 0, y: 0, layer: 0, moved: false })
  const zoomBy = React.useCallback((factor: number) => setZoom((z) => clamp(z * factor, 0.66, 2.25)), [])
  const reset = () => {
    cam.yaw = -0.62
    cam.tilt = 0.31
    setSpin(false)
    setZoom(1)
  }
  React.useEffect(() => {
    const stack = canvas.current
    if (!stack) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomBy(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0018))
    }
    stack.addEventListener('wheel', wheel, { passive: false })
    return () => stack.removeEventListener('wheel', wheel)
  }, [zoomBy])
  React.useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!cam.start) cam.start = performance.now() - (animate ? 0 : 5000)
    let last = 0,
      frame = 0
    let staticView = ''
    const loop = (now: number) => {
      if (!last || now - last > 31) {
        const dt = Math.min(0.08, (now - (last || now)) / 1000)
        if (spin) cam.yaw += dt * 0.28
        cam.zoom = zoom
        cam.hover = hover.current
        if (media.matches) {
          cam.start = now - 5000
          cam.mix = Number(trained)
        } else cam.mix += clamp(Number(trained) - cam.mix, -dt * 2.7, dt * 2.7)
        // User interaction and resize still update a motion-reduced scene.
        const current =
          media.matches && !spin
            ? [
                cam.yaw,
                cam.tilt,
                cam.hover,
                ctx.canvas.clientWidth,
                ctx.canvas.clientHeight,
                devicePixelRatio,
              ].join('/')
            : ''
        if (!current || current !== staticView)
          drawStack(ctx, cam, model, layer, dark, en, media.matches, now, dt, modules)
        staticView = current
        last = now
      }
      frame = requestAnimationFrame(loop)
    }
    loop(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [cam, model, modules, layer, trained, dark, en, hover, spin, zoom, animate])
  function hit(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - rect.left,
      y = e.clientY - rect.top
    let best = 17,
      n = 0
    for (const [a, b, c, d, i] of cam.hitEdges) {
      if (x < Math.min(a, c) - 4 || x > Math.max(a, c) + 4) continue
      const delta = Math.abs(y - b - ((d - b) * (x - a)) / (c - a || 1))
      if (delta < best) {
        best = delta
        n = i
      }
    }
    return n
  }
  const tool = (key: keyof typeof paths, title: string, action: () => void) => (
    <button
      type="button"
      aria-label={title}
      title={title}
      onClick={action}
      aria-pressed={key === 'spin' ? spin : undefined}
      className={`ms-${key}`}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.75"
        fill="none"
      >
        <path d={paths[key]} />
      </svg>
    </button>
  )
  return (
    <>
      <canvas
        ref={canvas}
        aria-label={[
          modules?.includes('lm_head') && (en ? 'LM Head' : '输出层 LM Head'),
          modules?.includes('embed_tokens') && (en ? 'Embedding' : '词嵌入层 Embedding'),
          en
            ? 'Model layers. Drag to rotate, use arrows to select and Enter to open.'
            : '模型层级，拖动旋转，滚轮缩放，方向键选择层，回车展开',
        ]
          .filter(Boolean)
          .join(' · ')}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') drill(layer)
          else if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            step(['ArrowUp', 'ArrowRight'].includes(e.key) ? 1 : -1)
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
          setSpin(false)
          click.current = { x: e.clientX, y: e.clientY, layer: hit(e), moved: pointers.size > 1 }
        }}
        onPointerMove={(e) => {
          const point = pointers.get(e.pointerId),
            el = e.currentTarget
          if (!point) {
            hover.current = hit(e)
            el.style.cursor = hover.current ? 'pointer' : 'grab'
            return
          }
          const dx = e.clientX - point.x,
            dy = e.clientY - point.y,
            old = pointers.size > 1 ? distance(pointers) : 0
          point.x = e.clientX
          point.y = e.clientY
          if (old) {
            zoomBy(distance(pointers) / old)
            return
          }
          if (Math.hypot(point.x - click.current.x, point.y - click.current.y) > 4) click.current.moved = true
          if (click.current.moved) {
            el.style.cursor = 'grabbing'
            hover.current = 0
            cam.yaw += dx * 0.009
            cam.tilt = clamp(cam.tilt + dy * 0.004, 0.08, 0.79)
          }
        }}
        onPointerLeave={() => {
          hover.current = 0
        }}
        onPointerUp={(e) => {
          if (pointers.delete(e.pointerId) && !pointers.size && !click.current.moved && click.current.layer)
            drill(click.current.layer)
        }}
        onPointerCancel={(e) => pointers.delete(e.pointerId)}
      />
      <div className="ms-tools">
        {tool('play', en ? 'Replay formation' : '重播成型动画', () => {
          reset()
          cam.start = performance.now()
          cam.mix = 0
        })}
        {tool('spin', en ? 'Auto rotate' : '自动旋转', () => setSpin((s) => !s))}
        {tool('minus', en ? 'Zoom out' : '缩小模型', () => zoomBy(0.87))}
        <button type="button" onClick={reset} title={en ? 'Reset view' : '重置视角'}>
          {Math.round(zoom * 100)}%
        </button>
        {tool('plus', en ? 'Zoom in' : '放大模型', () => zoomBy(1.15))}
        {tool('home', en ? 'Reset view' : '重置视角', reset)}
      </div>
    </>
  )
}
