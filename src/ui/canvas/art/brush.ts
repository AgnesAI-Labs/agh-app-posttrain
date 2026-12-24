export const TAU = Math.PI * 2,
  rand = (n: number) => {
    const a = Math.sin(78.9 * n + 374) * 43758
    return a - Math.floor(a)
  },
  mix = (a: number, b: number, t: number) => a + (b - a) * t,
  clamp = (t: number, a = 0, b = 1) => Math.min(b, Math.max(a, t))
export function haze(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tone: string,
  k: number,
) {
  c.save()
  c.translate(x, y)
  c.scale(w, h)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, tone)
  g.addColorStop(1, `${tone}00`)
  c.fillStyle = g
  c.globalAlpha = k
  c.fillRect(-1, -1, 2, 2)
  c.restore()
}
export function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, a: number) {
  c.fillStyle = col
  c.globalAlpha = clamp(a)
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.fill()
}

export function strand(
  a: number[],
  b: number[],
  u: number[],
  v: number[],
  col: string,
  alpha: number,
  width: number,
) {
  return { a, b, u, v, col, alpha, width }
}
export function path(c: CanvasRenderingContext2D, f: Fiber) {
  c.beginPath()
  c.moveTo(f.a[0], f.a[1])
  c.bezierCurveTo(f.u[0], f.u[1], f.v[0], f.v[1], f.b[0], f.b[1])
  c.lineWidth = f.width
  c.strokeStyle = f.col
  c.globalAlpha = f.alpha
  c.stroke()
}
export function cubic(f: Fiber, t: number, k: number) {
  const s = 1 - t
  return s * s * s * f.a[k] + 3 * t * s * s * f.u[k] + 3 * t * t * s * f.v[k] + t * t * t * f.b[k]
}
export function ramp(v: number) {
  v = clamp(v)
  return v * v * (3 - 2 * v)
}

export function modelArt(t: number, c: CanvasRenderingContext2D, dark: boolean) {
  c.setTransform(2, 0, 0, 2, 198, 143)
  c.clearRect(-99, -72, 198, 144)
  c.globalCompositeOperation = dark ? 'lighter' : 'source-over'
  haze(c, 0, 0, 95, 73, '#5546fd', 0.32)
  const turn = 0.28 * Math.sin(t * 0.85),
    lift = 0.18 * Math.sin(t * 1.2)
  c.rotate(turn * 0.7)
  const cos = Math.cos(turn),
    sin = Math.sin(turn)
  for (let i = 0; i < 95; i++) {
    const u = (i / 95) * TAU
    c.beginPath()
    for (let j = 0; j <= 165; j++) {
      const v = (j / 165) * TAU,
        a = v * 2,
        r = 36 + 14 * Math.cos(3 * v + u * 0.12) + 9 * Math.sin(u + 3 * v + t * 1.12)
      const x = r * Math.cos(a),
        y = r * Math.sin(a),
        z = 19 * Math.sin(3 * v + u * 0.12) + 11 * Math.cos(u + 3 * v + t * 1.12)
      c.lineTo(
        1.12 * (x * cos + z * sin) - 0.25 * y,
        y * (0.77 + lift * 0.35) + (0.63 - lift) * (z * cos - x * sin) + 0.14 * x,
      )
    }
    c.strokeStyle = dark
      ? i < 33
        ? '#7e59ff'
        : i < 66
          ? '#4aaeff'
          : '#c198ff'
      : i < 33
        ? '#5b28e8'
        : i < 66
          ? '#038ec4'
          : '#ae51ef'
    c.globalAlpha = dark ? 0.32 : 0.15
    c.lineWidth = 0.68
    c.stroke()
  }
}

export type Fiber = ReturnType<typeof strand>
export type Phase = {
  members?: import('../../training-streams.js').Trace['members']
  id: number
  tone: string
  part: number
  progress: number
  round: number
}
