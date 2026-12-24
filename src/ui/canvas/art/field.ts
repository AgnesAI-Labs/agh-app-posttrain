import {
  type Phase,
  type Fiber,
  TAU,
  haze,
  dot,
  cubic,
  path,
  strand,
  clamp,
  ramp,
  rand,
  mix,
} from './brush.js'
import { drawObjective } from './objectives.js'
export { modelArt } from './brush.js'

export type FlowProps = {
  positions: number[][]
  dark: boolean
  running: boolean
  done: boolean
  members?: Phase['members']
  phase: number
  objective: string
  progress: number
  active?: number
  part?: number
}
type Glyph = { x: number; y: number; color: string }
type Cell = Glyph & { d: number; r: number; k: number; j: number; n: number; mask: number }
const night = [
  '#ff76c6',
  '#64e7ff',
  '#8caaff',
  '#48dfff',
  '#ff916d',
  '#bf91ff',
  '#9cafff',
  '#ffcb62',
  '#51f4bd',
  '#d7c5ff',
  '#93f3ff',
  '#b598ff',
  '#60f2ca',
]
const day = [
  '#d43b94',
  '#058292',
  '#4971da',
  '#1187bc',
  '#dd6038',
  '#7a4dcb',
  '#405fcc',
  '#b97311',
  '#037d75',
  '#6433bf',
  '#097abc',
  '#6836be',
  '#097e53',
]
export function createField(ctx: CanvasRenderingContext2D, dark: boolean) {
  const tones = dark
    ? ['#34dfff', '#ff65be', '#ffc65b', '#84aaff', '#b092ff']
    : ['#007ca9', '#be197e', '#b76a00', '#315ac3', '#693cc4']
  let pos: number[][] = [],
    active = -1,
    objective = 'sft'
  let fibers: Fiber[] = [],
    outs: Fiber[] = []
  const grid: Cell[] = []
  let stamp = ''
  const orbitX = 196,
    orbitY = 197
  function generate() {
    fibers = []
    outs = []
    const [cx, cy] = pos[3],
      [ox, oy] = pos[4]
    // Sample equal angles on the same ellipse used by the outer progress ring.
    const rim = (slot: number, side: number) => {
      const angle = ((slot - 30) * 1.29) / 30
      return [cx + side * orbitX * Math.cos(angle), cy + orbitY * Math.sin(angle)]
    }
    for (let i = 0; i < 3; i++) {
      let [x, y] = pos[i]
      x += 169
      for (let j = 0; j < 61; j++) {
        const v = rand(j * 7 + i * 317),
          end = rim(j + (i - 1) * 0.32, -1),
          dx = end[0] - x
        const u = [x + dx * (0.27 + v * 0.19), y + (v - 0.5) * 18]
        const bend = [end[0] - dx * (0.33 + 0.13 * rand(j + i * 77)), end[1] + (end[1] - cy) * 0.12]
        fibers.push(strand([x, y], end, u, bend, tones[i], 0.15 + 0.46 * v, 0.42 + rand(j + i * 96) * 0.68))
      }
    }
    for (let j = 0; j < 61; j++) {
      const [x, y] = rim(j, 1),
        end = ox - 111
      outs.push(
        strand(
          [x, y],
          [end, oy],
          [x + (end - x) * 0.46, y + (y - cy) * 0.12],
          [end - (end - x) * 0.36, oy + (rand(4 * j) - 0.5) * 15],
          j % 3 ? '#8572ff' : '#79bdff',
          0.08 + 0.29 * rand(j - 66),
          0.55 + rand(j + 6) * 0.5,
        ),
      )
    }
  }

  for (let j = 0; j < 61; j++) {
    for (let k = 0; k <= 50; k++) {
      const x = (k - 25) * 6.8,
        y = (j - 30) * 5.7,
        d = Math.hypot(x, y)
      if (d >= 175) continue
      const r = rand(j * 173 + k),
        n = rand(k * 81 - j)
      const color = !dark
        ? r < 0.15
          ? '#7c4cde'
          : r < 0.25
            ? '#c2288b'
            : r < 0.33
              ? '#bc7505'
              : r < 0.62
                ? '#037fa2'
                : '#305bcd'
        : r < 0.13
          ? '#cf97ff'
          : r < 0.25
            ? '#fb8ccf'
            : r < 0.33
              ? '#ffdb96'
              : r < 0.62
                ? '#44ceff'
                : '#448fff'
      grid.push({ x, y, d, r, k, j, color, n, mask: ramp((175 - d) / 22) })
    }
  }
  const glyphs = 'Σαλβθ∇ΔQKVTBAW+·[]0123456789'
  // Use one canvas per palette color to avoid shaping thousands of glyphs on every frame.
  const atlas = new Map<string, HTMLCanvasElement>()
  function print(g: Glyph, ch: string, a: number) {
    let strip = atlas.get(g.color)
    if (!strip) {
      strip = ctx.canvas.ownerDocument.createElement('canvas')
      strip.width = glyphs.length * 32
      strip.height = 32
      const ink = strip.getContext('2d')
      if (!ink) return
      ink.fillStyle = g.color
      ink.font = 'bold 17px monospace'
      ink.textAlign = 'center'
      ink.textBaseline = 'middle'
      for (let i = 0; i < glyphs.length; i++) ink.fillText(glyphs[i], 16 + 32 * i, 16)
      atlas.set(g.color, strip)
    }
    ctx.globalAlpha = clamp(a)
    ctx.drawImage(strip, 32 * glyphs.indexOf(ch), 0, 32, 32, g.x - 8, g.y - 8, 16, 16)
  }
  function wiring(alpha: number) {
    const [x, y] = pos[3],
      [ox, oy] = pos[4]
    const leading = x - 116,
      trailing = x + 116
    function cable(ax: number, ay: number, bx: number, by: number, color: string, focus: boolean) {
      const dx = bx - ax
      for (let j = -3; j <= 3; j++) {
        const shift = j * 6
        const a = dark ? (focus ? 0.78 : 0.48) : focus ? 0.96 : 0.78
        path(
          ctx,
          strand(
            [ax, ay],
            [bx, by],
            [ax + dx * 0.44, ay + shift],
            [bx - dx * 0.44, by + shift],
            color,
            alpha * (j === 0 ? a : a * 0.38),
            (j === 0 ? 1.45 : 0.85) * (dark ? 1 : 1.6),
          ),
        )
      }
    }
    function socket(x: number, y: number, tint: string) {
      dot(ctx, x, y, 6.6, tint, alpha * 0.9)
      dot(ctx, x, y, 5.3, dark ? '#0c172a' : '#fff', alpha)
      dot(ctx, x, y, 3.1, tint, alpha)
    }
    for (let i = 0; i < 3; i++) {
      const [ax, ay] = pos[i],
        by = y + (i - 1) * 63
      cable(ax + 169, ay, leading, by, tones[i], active === i || active === 3)
      socket(leading, by, tones[i])
    }
    cable(trailing, y, ox - 111, oy, tones[4], active === 4 || active === 3)
    socket(trailing, y, tones[4])
  }
  function partial(f: Fiber, t: number, k: number) {
    if (t <= 0) return
    if (!dark) k *= 1.45
    if (t >= 1) {
      path(ctx, { ...f, alpha: clamp(f.alpha * k), width: dark ? f.width : f.width * 1.24 })
      return
    }
    const u = f.a.map((v, i) => mix(v, f.u[i], t))
    const v = u.map((a, i) => mix(a, mix(f.u[i], f.v[i], t), t))
    const b = [cubic(f, t, 0), cubic(f, t, 1)]
    path(ctx, { ...f, u, v, b, alpha: clamp(f.alpha * k), width: dark ? f.width : f.width * 1.24 })
    dot(ctx, b[0], b[1], 1.4, f.col, 0.67 * k)
  }
  function drawField(t: number, phase: Phase) {
    const age = t,
      signal = ramp(age / 0.85),
      back = phase.id === 5,
      save = phase.id === 9 || phase.id === 10
    const inputs = [0, 1, 2].map((i) => ramp((age - i * 0.09) / 0.84))
    const matrix = ramp((age - 0.68) / 0.58),
      outputPower = ramp((age - 1.13) / 0.8)
    const [cx, cy] = pos[3]
    ctx.save()
    ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    haze(ctx, cx - 35, cy, 470, 375, '#154cff', (dark ? 0.18 : 0.065) * signal)
    haze(ctx, cx, cy, 228, 228, '#2773ff', (dark ? 0.24 : 0.1) * matrix)
    for (let i = 0; i < 3; i++) {
      const [x, y] = pos[i]
      haze(ctx, x + 186, y, 133, 72, tones[i], 0.18 * inputs[i])
      haze(ctx, x + 180, y, 66, 16, tones[i], 0.42 * inputs[i])
    }
    for (const [i, f] of fibers.entries()) {
      const emphasized = active >= 0 && active < 3
      const lane = Math.floor(i / 61)
      const gain = !emphasized ? 1 : lane === active ? 1.45 : 0.22
      partial(f, inputs[lane], gain)
      if (inputs[lane] === 1) {
        const pulse = 0.44 + 0.26 * Math.sin(t * 2.4 + i * 0.33)
        dot(ctx, f.b[0], f.b[1], 0.95, f.col, gain * pulse)
        if (i % 4 === 0) haze(ctx, f.b[0], f.b[1], 12, 12, f.col, gain * pulse * 0.38)
      }
    }
    for (const f of outs) partial(f, outputPower, save ? 1.6 : dark ? 0.29 : 0.6)
    const [ox, oy] = pos[4]
    haze(ctx, ox - 130, oy, 198, 83, '#804dff', 0.27 * outputPower)
    haze(ctx, ox - 116, oy, 80, 17, '#927eff', 0.48 * outputPower)
    function sparks(array: Fiber[], seed: number) {
      for (let i = 0; i < array.length; i++) {
        if (active >= 0 && active < 3 && array === fibers && Math.floor(i / 61) !== active) continue
        const f = array[i],
          rev = back && array === fibers
        const pos = (rand(i * 32 + seed) + t * (rev ? 0.67 : save ? 0.75 : 0.21 + rand(i + 238) * 0.22)) % 1
        const u = rev ? 1 - pos : pos,
          col = rev ? (dark ? '#bc8aff' : '#7740c3') : save ? (dark ? '#d5c0ff' : '#5656c6') : f.col
        if (u > (array === outs ? outputPower : inputs[Math.floor(i / 61)])) continue
        const x = cubic(f, u, 0),
          y = cubic(f, u, 1),
          alpha = 0.86 * Math.sin(u * Math.PI) ** 0.6
        ctx.globalAlpha = alpha
        ctx.strokeStyle = col
        ctx.lineWidth = 1.12
        ctx.beginPath()
        ctx.moveTo(x, y)
        for (let j = 1; j < 6; j++) {
          const a = clamp(u + (rev ? 1 : -1) * j * 0.009)
          ctx.lineTo(cubic(f, a, 0), cubic(f, a, 1))
        }
        ctx.stroke()
        dot(ctx, x, y, i % 5 === 0 ? 1.75 : 1.04, dark ? '#ddf6ff' : col, alpha * 1.3)
        if (i % 3 === 0) haze(ctx, x, y, 10, 8, col, alpha * 0.84)
      }
    }
    if (!save) sparks(fibers, 12)
    if (save) sparks(outs, 45)
    engineField(t, phase)

    ctx.restore()
  }
  function engineField(t: number, p: Phase) {
    const [x, y] = pos[3],
      { id, tone } = p
    const f = p.part,
      reverse = id === 5,
      dir = reverse ? -1 : 1
    const out = id === 9 || id === 10,
      converge = id === 4 || id === 6
    const strike = Math.sin(Math.PI * f)
    const wave = (f * 1.48 - 0.74) * 370 * dir
    const pull = id === 10 ? ramp(f / 0.82) : 0
    const glyphPower = 1 - pull * 0.97
    ctx.save()
    ctx.translate(x, y)
    haze(ctx, 0, 0, 254, 220, tone, 0.125 * glyphPower)
    function circuit(rx: number, ry: number, phase: number, amount: number, ink: string, alpha: number) {
      ctx.strokeStyle = ink
      ctx.globalAlpha = 0.21 * alpha
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU)
      ctx.stroke()
      ctx.lineWidth = 1.45
      ctx.globalAlpha = 0.8 * alpha
      ctx.beginPath()
      ctx.ellipse(0, 0, rx, ry, 0, -Math.PI * 0.5, -Math.PI * 0.5 + amount * TAU)
      ctx.stroke()
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i < 18; i++) {
          const u = TAU * (phase + j / 3 - 0.0024 * i),
            px = Math.cos(u) * rx,
            py = Math.sin(u) * ry
          dot(ctx, px, py, i ? 0.95 : 2, i ? ink : '#edfbff', (1 - i / 18) * alpha)
          if (!i) haze(ctx, px, py, 12, 12, ink, 0.8 * alpha)
        }
      }
    }

    circuit(orbitX, orbitY, t * 0.048, p.progress, '#638dff', glyphPower * 0.85)
    circuit(179, 182, t * 0.135 * dir, p.part, tone, glyphPower)
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, 178, 0, TAU)
    ctx.clip()
    if (objective !== 'sft' && !out) {
      targetField(t, p, f)
    } else {
      for (const g of grid) {
        let a = g.x,
          b = g.y
        const { d, mask } = g
        if (mask <= 0.02) continue
        const phase = g.n * TAU
        const packet = id === 7 ? Math.abs(d - f * 210) : Math.abs(a - wave)
        const w = Math.exp((-packet * packet) / (id === 7 ? 740 : 1180))
        if (id === 0) {
          a -= 100 * (1 - f) * g.n
          b *= 0.55 + 0.45 * f
        }
        if (id === 2) {
          a += Math.cos(phase) * 45 * (1 - f)
          b += Math.sin(phase) * 45 * (1 - f)
        }
        if (converge) {
          const k = 1 - 0.45 * strike * g.n
          a *= k
          b *= k
        }
        if (id === 10) {
          a += 175 * pull
          b *= 1 - pull
        }
        const q = (Math.sin(t * 3 + phase + g.k * 0.3) + 1) / 2
        const hot = id === 7 ? g.j % 6 < 2 || g.k % 7 === 0 : id === 8 ? a < wave : w > 0.21
        const strength = mask * glyphPower * (0.2 + 0.42 * q + 0.22 * g.n + 0.7 * w)
        let ch = glyphs[Math.floor(g.r * 124 + t * (0.6 + g.n)) % glyphs.length]
        if (id === 1) ch = a < wave ? String(Math.floor(g.n * 10)) : 'QKVTΣλθ'[g.k % 7]
        if (id === 7 && hot) ch = 'ΔWBAθ'[g.j % 5]
        const ink = hot || (converge && g.r > 0.45) ? tone : g.color
        if (d > 159 && g.r > 0.28) dot(ctx, a, b, 1.45, ink, strength)
        else print({ color: ink, x: a, y: b }, ch, strength)
        if (w > 0.5 && g.r > 0.75) haze(ctx, a, b, 7, 6, tone, w * mask * 0.52)
      }
      if (id === 8 || id === 1) {
        const a = clamp(wave, -148, 148),
          len = Math.sqrt(161 ** 2 - a ** 2)
        haze(ctx, a, 0, 25, len + 16, tone, 0.75 * strike)
        ctx.fillStyle = tone
        ctx.globalAlpha = 0.93 * strike
        ctx.fillRect(a - 1, -len, 2, len * 2)
      }
      if (id === 7) {
        for (let j = 0; j < 3; j++) {
          const u = (f + j / 3) % 1
          ctx.strokeStyle = tone
          ctx.globalAlpha = (1 - u) * 0.74
          ctx.lineWidth = 2.6 - u * 2
          ctx.beginPath()
          ctx.arc(0, 0, 182 * u, 0, TAU)
          ctx.stroke()
        }
      }
      if (converge || id === 2 || id === 0) {
        for (let i = 0; i < 112; i++) {
          const k = (rand(i + 4) + t * 0.66) % 1,
            r = 185 * (1 - k)
          const angle = i * 2.4 + k * (id === 6 ? 2.8 : 0.7)
          const px = Math.cos(angle) * r,
            py = Math.sin(angle) * r
          const tx = id === 0 ? -185 + (px + 185) * k : px
          const a = Math.sin(k * Math.PI)
          dot(ctx, tx, py, 1.1 + rand(i), tone, a)
          if (i % 4 === 0) haze(ctx, tx, py, 10, 10, tone, a * 0.56)
        }
      }
      if (id === 3 || reverse || id === 9) {
        for (let i = 0; i < 85; i++) {
          const z = (rand(i + 14) + t * (0.53 + rand(i) * 0.31)) % 1
          const a = (z - 0.5) * 350 * dir,
            b = (rand(i + 283) - 0.5) * 302
          const v = clamp((180 - Math.hypot(a, b)) / 36)
          ctx.lineWidth = 1.3
          ctx.strokeStyle = tone
          for (let k = 0; k < 6; k++) {
            ctx.globalAlpha = v * (1 - k / 6) * 0.75
            ctx.beginPath()
            ctx.moveTo(a - k * 6 * dir, b)
            ctx.lineTo(a - (k + 1) * 6 * dir, b)
            ctx.stroke()
          }
          dot(ctx, a, b, 1.6, dark ? '#e9fbff' : tone, v)
          haze(ctx, a, b, 12, 6, tone, v * 0.75)
        }
      }
    }
    ctx.restore()
    ctx.restore()
    if (out) {
      const [ox, oy] = pos[4]
      for (let i = 0; i < 102; i++) {
        const k = clamp(f * 1.45 - 0.4 * rand(i)),
          a = 1 - k
        const X = mix(x, ox - 111, k),
          Y = mix(y, oy, ramp(k)) + a * (rand(i + 34) - 0.5) * 291
        const v = Math.sin(Math.PI * k)
        haze(ctx, X, Y, 19, 6, tone, 0.48 * v)
        dot(ctx, X, Y, 1.9, '#fffaff', v)
      }
      haze(ctx, ox - 111, oy, 92, 92, tone, ramp((f - 0.47) / 0.46))
    }
  }
  function targetField(t: number, p: Phase, f: number) {
    ctx.save()
    const key = objective
    for (const g of grid) {
      if (g.mask < 0.04 || g.r < 0.26) continue
      const wave = (p.id === 5 ? -1 : 1) * (f - 0.5) * 380
      const lum = Math.exp(-(((g.x - wave) / 32) ** 2))
      const v = g.mask * (0.045 + 0.13 * g.n + 0.23 * lum)
      if (g.r > 0.8) dot(ctx, g.x, g.y, 0.6 + g.n, g.color, 2 * v)
      else print(g, glyphs[Math.floor(g.r * 294 + t) % glyphs.length], v)
    }

    drawObjective(ctx, key, t, p, f, dark)
    ctx.restore()
  }

  return (props: FlowProps, age: number, reduced: boolean) => {
    const now = props.positions.join('|')
    if (now !== stamp) {
      stamp = now
      pos = props.positions
      generate()
    }
    objective = ['grpo', 'dpo', 'cpt'].includes(props.objective) ? props.objective : 'sft'
    active = props.active ?? -1
    ctx.setTransform(1.5, 0, 0, 1.5, 0, 0)
    ctx.clearRect(0, 0, 1400, 640)
    if (!props.running || props.done) {
      wiring(1)
      return
    }
    const t = reduced ? 3 : age
    if (t < 0.35) wiring(1 - ramp(t / 0.35))
    const id = props.phase
    const palette = dark ? night : day
    drawField(t, {
      members: props.members,
      id,
      tone: palette[id] ?? palette[3],
      progress: clamp(props.progress),
      part: reduced ? 0.55 : clamp(props.part ?? (t / 4) % 1),
      round: Math.floor(props.progress * 100),
    })
  }
}
