import { createElement as h, useEffect, useRef, useState } from 'react'

/** Decorative heartbeat and particles follow an activity state; motion never advances the authoritative progress. */
export function PhaseStream({
  active,
  percent,
  label,
  caption,
  tone = 'normal',
  theme,
  qualifier,
}: {
  active: boolean
  percent: number | null
  label: string
  caption: string
  tone?: string
  theme: string
  qualifier?: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    value = useRef(percent)
  value.current = percent
  const [moving, setMoving] = useState(false)
  useEffect(() => {
    value.current = percent
    const el = canvas.current
    if (!el) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    let visible = true,
      frame = 0,
      last = 0,
      disposed = false,
      ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = el.getContext('2d')
    } catch {}
    const running = () => active && !media.matches && !document.hidden && visible && !disposed && !!ctx
    const paint = (time: number) => {
      const c = ctx
      if (!c || disposed) return
      const box = el.getBoundingClientRect(),
        dpr = Math.min(2, window.devicePixelRatio || 1),
        width = Math.max(1, box.width),
        height = 132
      if (el.width !== Math.round(width * dpr) || el.height !== height * dpr) {
        el.width = Math.round(width * dpr)
        el.height = height * dpr
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      c.clearRect(0, 0, width, height)
      const color =
          getComputedStyle(el).getPropertyValue('--pt-accent').trim() ||
          (theme === 'dark' ? '#5ccbbd' : '#167b70'),
        extent = value.current === null ? width : (width * Math.max(0, Math.min(100, value.current))) / 100
      // The pulse overlays the measured rail; its moving scan position is decorative, never progress.
      const baseline = 66,
        rail = 66,
        cycle = Math.max(150, width / 3)
      c.strokeStyle = color
      c.lineWidth = 0.5
      c.globalAlpha = 0.08
      c.beginPath()
      for (let x = 0; x < width; x += 24) {
        c.moveTo(x, 14)
        c.lineTo(x, 118)
      }
      for (const y of [18, 42, 66, 90, 114]) {
        c.moveTo(0, y)
        c.lineTo(width, y)
      }
      c.stroke()
      c.strokeStyle = color
      c.globalAlpha = 0.28
      c.lineWidth = 3
      c.lineCap = 'butt'
      c.beginPath()
      c.moveTo(0, rail)
      c.lineTo(width, rail)
      c.stroke()
      c.globalAlpha = 0.8
      c.shadowColor = color
      c.shadowBlur = 4
      c.lineWidth = 4
      c.beginPath()
      if (value.current !== null) {
        c.moveTo(0, rail)
        c.lineTo(extent, rail)
        c.stroke()
      } else if (running()) {
        const head = (time * 0.07) % (width * 1.2)
        c.moveTo(Math.max(0, head - width * 0.2), rail)
        c.lineTo(Math.min(width, head), rail)
        c.stroke()
      }
      c.shadowBlur = 0
      if (running())
        for (let i = 0; i < 16; i++) {
          const x = (time * 0.025 + i * 47) % Math.max(1, extent),
            y = rail + Math.sin(time * 0.0009 + i * 1.7) * ((i % 3) + 2)
          c.globalAlpha = 0.2 + (i % 4) * 0.13
          c.fillStyle = color
          c.beginPath()
          c.arc(x, y, i % 3 === 0 ? 1.6 : 1, 0, Math.PI * 2)
          c.fill()
        }
      if (value.current !== null) {
        c.globalAlpha = 0.9
        c.fillStyle = color
        c.beginPath()
        c.arc(extent, rail, 3, 0, Math.PI * 2)
        c.fill()
      }
      const trace = new Path2D()
      trace.moveTo(-cycle, baseline)
      const beat = [
        [0, 0],
        [0.12, 0],
        [0.17, -7],
        [0.22, 0],
        [0.32, 0],
        [0.36, 10],
        [0.4, -43],
        [0.435, 27],
        [0.48, 0],
        [0.57, 0],
        [0.63, -15],
        [0.69, -12],
        [0.76, 0],
        [0.86, 0],
        [0.9, -4],
        [0.94, 0],
        [1, 0],
      ]
      for (let base = -cycle; base < width; base += cycle)
        for (const [x, y] of beat) trace.lineTo(base + x * cycle, baseline + y)
      if (active) {
        c.lineCap = 'round'
        c.lineJoin = 'round'
        c.lineWidth = 2
        c.strokeStyle = color
        if (running()) {
          const head = ((time * cycle) / 1100) % width,
            trail = Math.min(width * 0.55, cycle * 0.8)
          const sweep = (from: number, to: number, shift = 0) => {
            const gradient = c.createLinearGradient(head - trail + shift, 0, head + shift, 0)
            gradient.addColorStop(0, 'transparent')
            gradient.addColorStop(1, color)
            c.save()
            c.beginPath()
            c.rect(from, 0, to - from, height)
            c.clip()
            c.globalAlpha = 1
            c.strokeStyle = gradient
            c.shadowColor = color
            c.shadowBlur = 9
            c.lineWidth = 2.7
            c.stroke(trace)
            c.restore()
          }
          sweep(Math.max(0, head - trail), head)
          if (head < trail) sweep(width + head - trail, width, width)
          const phase = (head % cycle) / cycle,
            index = beat.findIndex(([x]) => x >= phase),
            right = beat[Math.max(1, index)],
            left = beat[Math.max(0, index - 1)],
            y = baseline + left[1] + ((right[1] - left[1]) * (phase - left[0])) / (right[0] - left[0] || 1)
          c.globalAlpha = 1
          c.fillStyle = color
          c.shadowColor = color
          c.shadowBlur = 9
          c.beginPath()
          c.arc(head, y, 3, 0, Math.PI * 2)
          c.fill()
          c.shadowBlur = 0
        }
      } else {
        c.globalAlpha = 0.18
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(0, baseline)
        c.lineTo(width, baseline)
        c.stroke()
      }
      c.globalAlpha = 1
    }
    const tick = (time: number) => {
      if (!running()) {
        frame = 0
        setMoving(false)
        paint(time)
        return
      }
      if (time - last >= 40) {
        paint(time)
        last = time
      }
      frame = requestAnimationFrame(tick)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = 0
      const go = running()
      setMoving(go)
      paint(performance.now())
      if (go) frame = requestAnimationFrame(tick)
    }
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            visible = entries[0]?.isIntersecting ?? true
            sync()
          })
        : null
    observer?.observe(el)
    document.addEventListener('visibilitychange', sync)
    media.addEventListener('change', sync)
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => paint(last)) : null
    resize?.observe(el)
    sync()
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      resize?.disconnect()
      document.removeEventListener('visibilitychange', sync)
      media.removeEventListener('change', sync)
    }
  }, [active, theme, percent])
  const known = percent !== null && Number.isFinite(percent)
  return h(
    'section',
    { className: `pt-energy is-${tone}`, 'data-motion': moving ? 'active' : 'static', 'aria-label': label },
    h(
      'div',
      { className: 'pt-energy-copy' },
      h(
        'div',
        null,
        h('span', { className: 'pt-energy-mark', 'aria-hidden': true }),
        h('strong', null, label),
      ),
      h(
        'span',
        null,
        known
          ? `${Math.max(0, Math.min(100, percent)).toFixed(1)}%${qualifier ? ' · ' + qualifier : ''}`
          : qualifier
            ? '—% · ' + qualifier
            : '—%',
      ),
    ),
    h('canvas', { ref: canvas, 'aria-hidden': true }),
    h('p', null, caption),
    known
      ? h('div', {
          role: 'progressbar',
          'aria-label': label,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': Math.max(0, Math.min(100, percent)),
          className: 'pt-sr-only',
        })
      : null,
  )
}
