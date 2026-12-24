import { type Phase, type Fiber, TAU, haze, dot, cubic, path, strand, clamp, ramp, rand } from './brush.js'
const targetColors = ['#46e8ee', '#879fff', '#f486d7', '#ffd070']
export function drawObjective(
  c: CanvasRenderingContext2D,
  key: string,
  t: number,
  p: Phase,
  f: number,
  dark: boolean,
) {
  const { id, tone } = p
  const arc = (x: number, y: number, r: number, a: number, b: number, col: string, alpha: number, w = 1) => {
    c.beginPath()
    c.arc(x, y, r, a, b)
    c.strokeStyle = col
    c.lineWidth = w
    c.globalAlpha = clamp(alpha)
    c.stroke()
  }
  const text = (x: number, y: number, s: string, size: number, col: string, v: number) => {
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = col
    c.globalAlpha = clamp(v)
    c.font = `bold ${size}px ui-monospace,monospace`
    c.fillText(s, x, y)
  }
  const pulse = (x: number, y: number, col: string, v: number, r = 1.6) => {
    haze(c, x, y, r * 7, r * 7, col, v * 0.74)
    dot(c, x, y, r, '#ecffff', v)
  }
  const drift = (i: number, s: number) => (rand(i + 4) + t * s) % 1
  const comet = (line: Fiber, u: number, col: string, v: number) => {
    for (let j = 0; j < 7; j++) {
      const k = clamp(u - j * 0.009 * (id === 5 ? -1 : 1))
      const x = cubic(line, k, 0),
        y = cubic(line, k, 1)
      if (j === 0) pulse(x, y, col, v)
      else dot(c, x, y, 1.1, col, v * (1 - j / 7))
    }
  }
  const teal = dark ? '#4bf5d6' : '#008882',
    gold = dark ? '#ffc866' : '#bc6b03',
    rose = dark ? '#ff76bd' : '#c02986'
  const reverse = id === 5
  if (key === 'cpt') {
    // Sliding context windows with a fan of attention weights to the next token.
    const cells = '语言模型通过学习上下文预测下一个词元并生成连续的文本序列'
    for (let j = 0; j < 6; j++) {
      const side = j < 3 ? -1 : 1,
        rank = j % 3,
        y = side * (76 + rank * 32)
      const pitch = 28,
        span = Math.sqrt(171 ** 2 - y * y)
      const scroll = t * (reverse ? -0.82 : 0.64) * (1 + rank * 0.27) + j * 3.3
      const cursor = Math.round((span / pitch) * 0.46) + Math.floor(scroll)
      for (let i = Math.floor(scroll) - 7; i <= Math.ceil(scroll) + 7; i++) {
        const x = (i - scroll) * pitch + (id === 11 ? (i % 3) * 15 * (1 - f) : 0)
        const alpha = clamp((span - Math.abs(x)) / 22)
        if (!alpha) continue
        const pred = i === cursor,
          hot = id === 4 ? i <= cursor && rand(i + j) > 0.5 : pred
        const col = id === 0 ? '#66baff' : hot ? gold : i > cursor ? '#738dff' : rank === 1 ? '#63caff' : teal
        const yy = y - side * 9 * (x / span) ** 2,
          sz = pitch - 5
        const val =
          alpha *
          (i > cursor ? 0.37 : 1) *
          (id === 0 ? clamp(1.45 * f + 0.45 - x / 200 - j * 0.09, 0.12, 1) : 1)
        c.beginPath()
        c.roundRect(x - sz / 2, yy - sz / 2, sz, sz, 5)
        c.fillStyle = col
        c.globalAlpha = val * (hot ? 0.36 : 0.115)
        c.fill()
        c.lineWidth = hot ? 1.8 : 1
        c.strokeStyle = col
        c.globalAlpha = val * (hot ? 0.99 : 0.58)
        c.stroke()
        const ch = cells[(((i + 7 * j) % cells.length) + cells.length) % cells.length]
        text(
          x,
          yy + 1,
          pred && id === 3 && scroll % 1 < 0.34 ? '?' : id === 1 ? String(Math.floor(rand(i + j) * 99)) : ch,
          14,
          dark ? (hot ? '#fff0b4' : '#baffff') : hot ? '#884209' : '#0b456f',
          val,
        )
        if (hot) haze(c, x, yy, pitch, pitch, col, 0.54 * val)
        if (rank === 0 && i < cursor && ![0, 1, 11].includes(id)) {
          const dx = (cursor - scroll) * pitch,
            dy = y - side * 9 * (dx / span) ** 2
          for (let n = 0; n < 3; n++) {
            const height = side * ((dx - x) * 0.31 + n * 6 + 6)
            const ray = strand(
              [x, yy + side * 11],
              [dx, dy + side * 11],
              [x, yy + height],
              [dx, dy + height],
              n ? teal : gold,
              0.38 * alpha,
              1,
            )
            path(c, ray)
            if (!n) {
              const u = drift(i + j, 0.58)
              comet(ray, reverse ? 1 - u : u, gold, alpha)
            }
          }
        }
      }
    }
  } else if (key === 'dpo') {
    // Paired trajectories share a prompt and a comparison point.
    for (const sign of [-1, 1]) {
      const col = sign < 0 ? teal : rose,
        ref = sign > 0 && (id === 11 || id === 4 || id === 3)
      const gap = id === 4 ? 24 * Math.sin(Math.PI * f) : 0
      const y = sign * (108 - gap) * (id === 0 ? 0.68 + 0.32 * ramp(f) : 1)
      haze(c, 0, y, 125, 55, col, 0.25)
      for (let j = 0; j < 28; j++) {
        const a = rand(j + 42) * TAU + t * 0.8
        const h = y * 1.28 + sign * (j - 13.5) * 3.45
        const tilt = 45 * Math.cos(a)
        const ray = strand(
          [-157, 0],
          [157, 0],
          [-117 + tilt, h + 32 * Math.sin(a)],
          [117 + tilt, h - 32 * Math.sin(a)],
          col,
          0.24 + rand(j) * 0.26,
          0.85,
        )
        path(c, ray)
        const u = drift(j + sign * 74, 0.19 + rand(j) * 0.18)
        comet(ray, reverse ? 1 - u : u, col, 0.52 + 0.46 * Math.sin(Math.PI * u))
      }
      if (ref) {
        c.setLineDash([4, 5])
        c.lineDashOffset = -t * 14
        path(c, strand([-157, 0], [157, 0], [-107, 1.95 * y], [107, 1.95 * y], '#d3b5ff', 0.95, 2))
        c.setLineDash([])
      }
      c.save()
      c.globalCompositeOperation = 'source-over'
      dot(c, 0, y, 29, dark ? '#071b32' : '#ffffff', 0.95)
      c.restore()
      for (let k = 0; k < 3; k++) {
        const a = t * sign * (0.8 + k * 0.3) + k * 2
        arc(0, y, 30 + k * 4, a, a + Math.PI * (k ? 0.74 : 2), col, k ? 0.72 : 1, k ? 1 : 2)
      }
      text(0, y + 1, id < 3 ? (sign < 0 ? 'y⁺' : 'y⁻') : sign < 0 ? 'πθ' : 'πref', 20, col, 1)
    }
    for (const x of [-157, 157]) pulse(x, 0, '#aadaff', 1, 4)
  } else {
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1,
        sy = i < 2 ? -1 : 1
      const col = dark ? targetColors[i] : ['#078086', '#3249bf', '#bc3182', '#bf6907'][i],
        x = sx * 76,
        y = sy * 94,
        r = 37
      const scoring = id === 11,
        advantage = id === 12 || id === 4 || reverse || id === 7
      const member = p.members?.find((m) => m.index === i),
        score = member?.reward,
        adv = member?.advantage
      const amount =
        id < 3
          ? 0.08 + 0.06 * Math.sin(t * 2 + i)
          : advantage
            ? clamp(Math.abs(adv ?? 0) / 2)
            : scoring
              ? clamp(score ?? 0) * ramp(f * 3)
              : 0.6 + 0.22 * Math.sin(t * 2 + i)
      for (let j = 0; j < 12; j++) {
        const z = j - 6 + Math.sin(t + i + j * 0.4) * 1.8
        const ray = strand(
          [sx * 159, 0],
          [x, y],
          [sx * (158 + z * 4), sy * 69],
          [sx * (108 + z * 4), sy * (100 + z * 6)],
          col,
          0.47,
          1,
        )
        path(c, ray)
        const u = drift(i * 60 + j, id < 3 ? 0.18 : 0.37 + rand(j) * 0.36)
        comet(ray, reverse ? 1 - u : u, col, id < 3 ? 0.27 : 0.92)
      }
      haze(c, x, y, 75, 73, col, 0.26)
      c.save()
      c.globalCompositeOperation = 'source-over'
      dot(c, x, y, r, dark ? '#071629' : '#ffffff', 0.96)
      c.restore()
      for (let j = 0; j < 32; j++) {
        const a = (j / 32 - 0.25) * TAU
        arc(x, y, r, a, a + 0.14, col, j / 32 < amount ? 0.94 : 0.21, 3)
      }
      const theta = t * (0.91 + i * 0.15) + i * 1.5
      arc(x, y, r + 6, theta - 2, theta, col, 0.61, 1.2)
      pulse(x + (r + 6) * Math.cos(theta), y + (r + 6) * Math.sin(theta), col, 0.98, 2)
      const value =
        id < 3
          ? '···'
          : advantage
            ? adv == null
              ? '—'
              : (adv > 0 ? '+' : '') + adv.toFixed(2)
            : scoring
              ? (score?.toFixed(2) ?? '—')
              : `G${i + 1}`
      text(x, y - 11, advantage ? `A${i + 1}` : scoring ? `R${i + 1}` : 'G', 12, col, 1)
      text(x, y + 8, value, 17, dark ? '#eefaff' : '#1c3067', 1)
    }
  }
  if (id === 1 || id === 8) {
    const x = (f - 0.5) * 340
    haze(c, x, 0, 22, 180, tone, 0.63)
    c.globalAlpha = 0.9
    c.fillStyle = tone
    c.fillRect(x - 1, -175, 2, 350)
  }
  if (id === 7)
    for (let j = 0; j < 3; j++) {
      const u = (f * 2 + j / 3) % 1
      arc(0, 0, 178 * u, 0, TAU, tone, 1 - u, 2)
    }
}
