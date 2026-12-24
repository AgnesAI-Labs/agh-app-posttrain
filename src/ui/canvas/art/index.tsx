import * as React from 'react'
import { createField, type FlowProps, modelArt } from './field.js'
import { Illustration } from './illustration.js'
export { default as artCss } from './animation.css'

// Repaint static frames when data changes, without keeping an idle animation loop.
function usePainter<T>(
  props: T,
  draw: (c: CanvasRenderingContext2D, dark: boolean) => (state: T, age: number, reduced: boolean) => void,
  dark: boolean,
  animate: boolean,
) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const current = React.useRef(props)
  const refresh = React.useRef<() => void>(() => {})
  React.useLayoutEffect(() => {
    current.current = props
    refresh.current()
  }, [props])
  React.useLayoutEffect(() => {
    const node = canvas.current
    const ctx = node?.getContext('2d')
    if (!ctx || !node) return
    const paint = draw(ctx, dark)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let visible = true,
      age = 0,
      last = 0,
      frame = 0
    function loop(now: number) {
      if (!visible) return
      const moving = animate && !reduced.matches
      if (moving) frame = requestAnimationFrame(loop)
      if (last && now - last < 32) return
      if (last) age += Math.min(100, now - last) / 1000
      last = now
      paint(current.current, age, reduced.matches)
    }
    function redraw() {
      cancelAnimationFrame(frame)
      last = 0
      loop(performance.now())
    }
    refresh.current = () => {
      if (!animate || reduced.matches) redraw()
    }
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting === visible) continue
              visible = entry.isIntersecting
              redraw()
            }
          })
        : null
    observer?.observe(node)
    reduced.addEventListener('change', redraw)
    redraw()
    return () => {
      refresh.current = () => {}
      cancelAnimationFrame(frame)
      reduced.removeEventListener('change', redraw)
      observer?.disconnect()
    }
  }, [dark, animate, draw])
  return canvas
}

export function Flow(props: FlowProps) {
  const ref = usePainter(props, createField, props.dark, props.running && !props.done)
  return (
    <canvas
      ref={ref}
      width="2100"
      height="960"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  )
}

function output(ctx: CanvasRenderingContext2D, dark: boolean) {
  return (_props: boolean, t: number) => modelArt(t, ctx, dark)
}

function Product({ dark }: { dark: boolean }) {
  const ref = usePainter(dark, output, dark, true)
  return (
    <canvas
      ref={ref}
      width="396"
      height="286"
      style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none' }}
    />
  )
}

export function Art({ index, dark }: { index: number; dark: boolean }) {
  return index === 4 ? <Product dark={dark} /> : <Illustration index={index} dark={dark} />
}
