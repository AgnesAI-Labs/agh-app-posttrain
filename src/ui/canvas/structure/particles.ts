import type { Tiles } from '../../../queries/weights.js'
import { clamp } from './stack.js'
const TAU = Math.PI * 2
const palette = ['#183873', '#2260c6', '#3589fc', '#42dbf2', '#b7fff9', '#ffffff']
const levels = [0, 0.3, 0.45, 0.59, 0.75, 1]
function color(t: number) {
  let i = 0
  while (i < 4 && t > levels[i + 1]) i++
  const q = (t - levels[i]) / (levels[i + 1] - levels[i])
  return (
    'rgb(' +
    [1, 3, 5]
      .map((k) => {
        const v = (j: number) => parseInt(palette[j].slice(k, k + 2), 16)
        return Math.round(v(i) * (1 - q) + v(i + 1) * q)
      })
      .join() +
    ')'
  )
}

export const particleScale =
  'linear-gradient(90deg,' + palette.map((v, i) => v + ' ' + levels[i] * 100 + '%').join() + ')'
export function statistics({ grid, missing_mask, counts }: Tiles) {
  const cells = grid.map((row, y) => row.map((v, x) => (missing_mask[y][x] || !counts[y][x] ? null : v)))
  const numbers = cells.flat().filter((v): v is number => v !== null)
  const min = Math.min(...numbers),
    max = Math.max(...numbers)
  const fractions = cells.map((row) =>
    row.map((v) => (v === null ? null : max === min ? 0.5 : (v - min) / (max - min))),
  )
  return { cells, fractions, min, max, size: numbers.length }
}
export function paint(
  dots: HTMLCanvasElement,
  fx: HTMLCanvasElement,
  fractions: ReturnType<typeof statistics>['fractions'],
) {
  const base = dots.getContext('2d'),
    overlay = fx.getContext('2d')
  if (!base || !overlay) return
  const c = base,
    f = overlay
  const W = fractions[0].length,
    H = fractions.length
  const data = fractions.flatMap((row, r) =>
    row.flatMap((t, col) => {
      if (t === null) return []
      const i = r * W + col
      return [
        {
          c: col,
          r,
          t,
          x: 0,
          y: 0,
          radius: 0,
          color: color(t),
          p: (i * 2.399963 + i * i * 0.03) % TAU,
        },
      ]
    }),
  )
  let w = 0,
    h = 0,
    unit = 0,
    last = 0,
    request = 0,
    phase = 0
  const media = matchMedia('(prefers-reduced-motion: reduce)')
  function plot() {
    w = dots.clientWidth
    h = dots.clientHeight
    if (!w || !h) {
      cancelAnimationFrame(request)
      return
    }
    const dx = w / W,
      dy = h / H,
      scale = Math.min(2, window.devicePixelRatio || 1)
    unit = Math.min(dx, dy, 18)
    for (const a of [dots, fx]) {
      a.width = Math.round(w * scale)
      a.height = Math.round(h * scale)
    }
    c.scale(scale, scale)
    f.scale(scale, scale)
    c.fillStyle = '#06142e'
    c.fillRect(0, 0, w, h)
    for (const d of data) {
      d.x = dx * (d.c + 0.5)
      d.y = dy * (d.r + 0.5)
      d.radius = unit * (0.066 + 0.268 * d.t ** 1.55)
      const { x, y, t } = d
      c.globalCompositeOperation = 'lighter'
      const aura = c.createRadialGradient(x, y, 0, x, y, unit * (0.8 + 1.05 * t))
      aura.addColorStop(0, d.color)
      aura.addColorStop(0.38, '#0b68cf')
      aura.addColorStop(1, '#00184d00')
      c.globalAlpha = 0.03 + 0.3 * t * t
      c.fillStyle = aura
      c.fillRect(x - 2 * unit, y - 2 * unit, 4 * unit, 4 * unit)
    }

    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    c.lineWidth = 0.7
    c.strokeStyle = '#6ba5db26'
    for (let i = 0; i <= 8; i++) {
      c.beginPath()
      c.moveTo((i * w) / 8, 0)
      c.lineTo((i * w) / 8, h)
      c.moveTo(0, (i * h) / 8)
      c.lineTo(w, (i * h) / 8)
      c.stroke()
    }
    for (const { x, y, t, radius: r, color: ink } of data) {
      const g = c.createRadialGradient(x, y, 0, x, y, r * 3.7)
      g.addColorStop(0, ink)
      g.addColorStop(0.34, ink)
      g.addColorStop(1, ink.slice(0, -1) + ',0)')
      c.fillStyle = g
      c.globalAlpha = 0.1 + 0.43 * t * t
      c.fillRect(x - 4 * r, y - 4 * r, 8 * r, 8 * r)
      c.globalAlpha = 1
      c.beginPath()
      c.arc(x, y, r, 0, TAU)
      c.fillStyle = ink
      c.fill()
      if (t > 0.57) {
        c.fillStyle = '#ecffff'
        c.globalAlpha = Math.min(0.95, (t - 0.57) * 3)
        c.beginPath()
        c.arc(x, y, r * 0.64, 0, TAU)
        c.fill()
        c.globalAlpha = 1
      }
    }
    c.strokeStyle = '#6ba5db4a'
    c.strokeRect(0, 0, w, h)
    schedule()
  }
  const softSprite = (tint: string) => {
    const u = document.createElement('canvas')
    u.width = u.height = 96
    const ctx = u.getContext('2d')
    if (!ctx) return u
    const grad = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
    for (const [r, a] of [
      [0, 1],
      [0.19, 0.78],
      [0.38, 0.36],
      [0.68, 0.08],
      [1, 0],
    ])
      grad.addColorStop(r, 'rgba(' + tint + ',' + a + ')')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 96, 96)
    return u
  }
  const cool = softSprite('35,117,255'),
    ice = softSprite('80,248,255')
  function glow(x: number, y: number, r: number, op: number, img = ice) {
    f.globalAlpha = clamp(op)
    f.drawImage(img, x - r, y - r, 2 * r, 2 * r)
  }
  function fleck(x: number, y: number, r: number, op: number) {
    f.globalAlpha = clamp(op)
    f.fillStyle = '#bdfaff'
    f.beginPath()
    f.arc(x, y, r, 0, TAU)
    f.fill()
  }
  function flare(x: number, y: number, b: number, op: number) {
    f.globalAlpha = op
    f.fillStyle = '#c1faff'
    f.beginPath()
    f.moveTo(x - b, y)
    for (const [a, d] of [
      [0, -1.32],
      [1, 0],
      [0, 1.32],
      [-1, 0],
    ])
      f.quadraticCurveTo(x, y, x + a * b, y + d * b)
    f.fill()
  }
  function draw() {
    f.clearRect(0, 0, w, h)
    f.globalCompositeOperation = 'lighter'
    const sweep = (phase / TAU + 0.34) % 1
    const slope = (0.245 * w) / h,
      head = sweep * w,
      ramp = 0.115 * w
    // A moving envelope on the stationary grid. Its wrap period equals one plot width.
    for (const x of [head - w, head, head + w]) {
      const centre = x + slope * h * 0.5
      const gl = f.createLinearGradient(
        centre,
        0,
        centre - ramp / (1 + slope * slope),
        (-ramp * slope) / (1 + slope * slope),
      )
      for (const [s, v] of [
        [0, '#1a8ec500'],
        [0.18, '#21cde333'],
        [0.31, '#17aaff36'],
        [0.66, '#255fe61b'],
        [1, '#4045ff00'],
      ] as const)
        gl.addColorStop(s, v)
      f.fillStyle = gl
      f.globalAlpha = 0.87
      f.fillRect(0, 0, w, h)
    }
    for (const { x, y, t, p, radius: r, c: col, r: row } of data) {
      const travel = (sweep - (x + slope * (y - h / 2)) / w + 2) % 1
      const wave = Math.exp(-Math.pow((travel - 0.027) / 0.026, 2))
      const after = Math.exp(-Math.pow((travel - 0.065) / 0.055, 2))
      const beat = (0.5 + 0.5 * Math.cos(phase * 2 + row * 0.32 + col * 0.44 + p * 0.5)) ** 2
      const hot = clamp((t - 0.37) / 0.38)
      if (after > 0.01) glow(x, y, unit * (0.68 + 0.67 * t), after * (0.15 + 0.29 * t), cool)
      if (wave > 0.018) {
        glow(x, y, unit * (0.45 + 0.42 * t), wave * (0.34 + 0.53 * t))
        fleck(x, y, r * (1.04 + 0.4 * wave), wave * (0.4 + 0.44 * t))
      }
      if (t < 0.38) continue
      if (beat > 0.08) glow(x, y, unit * (0.55 + 0.77 * beat), hot * 0.54 * beat)
      if (t < 0.545) continue
      const a = phase * (p > 3 ? 3 : -3) + p,
        rad = unit * (0.405 + 0.055 * Math.sin(phase * 2 + p))
      const amp = (0.28 + 0.58 * beat + 0.26 * wave) * hot
      if (t > 0.63) {
        const sign = p > 3 ? 1 : -1
        f.lineWidth = Math.max(0.68, 0.086 * unit)
        f.strokeStyle = '#45dcff'
        f.globalAlpha = clamp(amp * 0.83)
        f.beginPath()
        f.arc(x, y, rad, a - sign * 1.95, a, sign < 0)
        f.stroke()
      }
      fleck(x + Math.cos(a) * rad, y + Math.sin(a) * rad, Math.max(0.6, unit * 0.114), amp + 0.09)
      if (t > 0.738) {
        const u = ((phase * 2) / TAU + p / TAU) % 1
        f.lineWidth = Math.max(0.65, unit * 0.082)
        f.strokeStyle = '#76faff'
        f.globalAlpha = 0.88 * Math.sin(Math.PI * u) * (1 - u)
        f.beginPath()
        f.arc(x, y, unit * (0.34 + 1.06 * u), 0, TAU)
        f.stroke()
        const k = (0.5 + 0.5 * Math.cos(TAU * u - 1)) ** 4
        glow(x, y, unit * (0.96 + k * 0.99), 0.56 * k)
        flare(x, y, unit * (0.28 + 0.66 * k + 0.37 * wave), clamp(0.2 + 0.78 * k + 0.38 * wave))
      }
    }
    f.globalAlpha = 1
  }
  function schedule() {
    cancelAnimationFrame(request)
    last = 0
    if (!w || !h || document.hidden) return
    if (media.matches) {
      f.clearRect(0, 0, w, h)
      return
    }
    draw()
    request = requestAnimationFrame(frame)
  }
  function frame(now: number) {
    if (!last) last = now
    if (now - last >= 32) {
      phase = (phase + (Math.min(65, now - last) * TAU) / 4000) % TAU
      last = now
      draw()
    }
    request = requestAnimationFrame(frame)
  }

  const observer = new ResizeObserver(plot)
  observer.observe(dots)
  media.addEventListener('change', schedule)
  document.addEventListener('visibilitychange', schedule)
  plot()
  return () => {
    media.removeEventListener('change', schedule)
    cancelAnimationFrame(request)
    observer.disconnect()
    document.removeEventListener('visibilitychange', schedule)
  }
}
