import { layerNo as numLayer, type Profile } from './profile.js'
type Point = [number, number]
type Camera = ReturnType<typeof camera>
export function camera() {
  return {
    yaw: -0.62,
    tilt: 0.31,
    zoom: 1,
    start: 0,
    mix: 0,
    hover: 0,
    raised: [] as number[],
    hitEdges: [] as [number, number, number, number, number][],
  }
}
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const TAU = Math.PI * 2
function rand(n: number) {
  const f = Math.sin(n * 78.9 + 374) * 43758
  return f - Math.floor(f)
}
function mix(a: number, b: number, t: number) {
  return a + (b - a) * t
}
function ramp(t: number) {
  const u = clamp(t)
  return u * u * (3 - 2 * u)
}
function haze(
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
function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, a: number) {
  c.fillStyle = col
  c.globalAlpha = clamp(a)
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.fill()
}
// Orthographic projection. Layer faces and hit edges share the same camera.
export function drawStack(
  c: CanvasRenderingContext2D,
  cam: Camera,
  profile: Profile | undefined,
  layer: number,
  dark: boolean,
  english: boolean,
  reduced: boolean,
  now: number,
  dt: number,
  modules: readonly string[] = [],
) {
  const stack = c.canvas,
    v = cam,
    w = stack.clientWidth,
    h = stack.clientHeight
  if (!w || !h) return
  const ratio = Math.min(2, devicePixelRatio || 1)
  if (stack.width !== Math.round(w * ratio) || stack.height !== Math.round(h * ratio)) {
    stack.width = Math.round(w * ratio)
    stack.height = Math.round(h * ratio)
  }
  c.setTransform(ratio, 0, 0, ratio, 0, 0)
  c.clearRect(0, 0, w, h)
  const mobile = w < 610,
    time = reduced ? 0 : now / 1000,
    age = profile ? Math.max(0, (now - v.start) / 1000 - 0.32) : 0
  const level = ramp((age - 0.58) / 2.1),
    fade = ramp((age - 0.65) / 0.82),
    ad = v.mix * ramp((age - 2.3) / 1.1)
  const z = Math.max(0.15, Math.min((h - (mobile ? 120 : 90)) / 590, w / (mobile ? 575 : 915))) * v.zoom
  const ox = w / 2 - (mobile ? 0 : 17 * z * ramp(age / 1.32))
  const oy = h / 2
  const yaw = v.yaw + 0.5 * (level - 1),
    sn = Math.sin(yaw),
    cs = Math.cos(yaw),
    s = Math.sin(v.tilt),
    co = Math.cos(v.tilt)
  const P = (x: number, y: number, d: number): Point => [x * cs - d * sn, (x * sn + d * cs) * s - y * co]
  const poly = (
    pts: Point[],
    fill: string | CanvasGradient | null,
    stroke: string,
    alpha = 1,
    width = 1,
    close = true,
  ) => {
    c.globalAlpha = clamp(alpha * fade)
    c.beginPath()
    c.moveTo(...pts[0])
    for (let i = 1; i < pts.length; i++) c.lineTo(...pts[i])
    if (close) c.closePath()
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke()
    }
  }
  const line = (pts: Point[], color: string, a = 1, l = 1) => poly(pts, null, color, a, l, false)
  const glow = (x: number, y: number, r: number, color: string, a: number) => {
    haze(c, x, y, 7 * r, 7 * r, color, 0.47 * a)
    dot(c, x, y, r, color, a)
    dot(c, x, y, r * 0.54, '#ffffff', a)
  }
  c.save()
  c.translate(ox, oy)
  c.scale(z, z)
  const cyan = dark ? '#5ceaff' : '#06789d',
    purple = dark ? '#bb86ff' : '#8041cd',
    blue = dark ? '#6ca8ff' : '#3f7fc2'
  const sphere = (destination?: (j: number) => Point) => {
    const k = ramp((age - 0.35) / 2.32),
      strength = 1 - ramp((age - 1.82) / 1.55)
    for (let j = 0; j < 1610; j++) {
      const m = rand(j + 10) * 2 - 1,
        r = 165 * Math.sqrt(1 - m * m),
        theta = j * 2.39996 + time * 0.52
      const target = destination?.(j)
      const u = ramp((k - rand(j) * 0.24) / 0.76)
      const x = target ? mix(r * Math.cos(theta), target[0], u) : r * Math.cos(theta),
        y = target ? mix(165 * m, target[1], u) : 165 * m
      const color = [cyan, blue, purple, '#c7eaff'][j % 4]
      dot(c, x, y, 1 + rand(j + 1) * 0.83, color, strength * (0.65 + 0.33 * Math.sin(theta)))
      if (j % 47 === 0) glow(x, y, 2.4, color, strength)
    }
  }
  haze(c, 0, 15, 380, 318, '#295aff', 0.19)
  haze(c, 140, 6, 185, 232, '#8635ff', 0.19 * ad)
  if (age < 1) haze(c, 0, 0, 195, 155, cyan, 0.23 * (1 - ramp(age)))
  if (!profile) {
    sphere()
    c.restore()
    return
  }
  const n = profile.layers,
    unit = 306 / Math.max(1, n - 1),
    focus = v.hover || layer
  const height = (i: number) =>
    (i === 0 ? -230 : i === n + 1 ? 230 : (i - (n + 1) / 2) * unit + Math.sign(i - layer) * 15) *
    (0.18 + 0.82 * level)
  const anchors: Record<number, { left: Point; right: Point }> = {}
  let adapterPoint: Point | undefined
  v.hitEdges.length = 0
  for (let j = 0; j < 4; j++) {
    const r = 215 + j * 17
    c.globalAlpha = (0.25 - j * 0.044) * fade
    c.strokeStyle = '#4a93ed'
    c.lineWidth = 0.9
    c.setLineDash(j === 2 ? [2, 6] : [])
    c.beginPath()
    c.ellipse(0, 213, r, r * 0.24, 0, 0, TAU)
    c.stroke()
  }
  c.setLineDash([])
  const embedding = modules.includes('embed_tokens'),
    head = modules.includes('lm_head')
  const inputColor = dark ? '#6de9ff' : '#007b9a',
    outputColor = dark ? '#58f2c3' : '#08795e'
  for (let i = embedding ? 0 : 1; i <= n + Number(head); i++) {
    const end = i === 0 || i === n + 1
    const lit = i === focus
    const hot = reduced ? Number(lit) : mix(v.raised[i] || 0, Number(lit), clamp(dt * 9))
    v.raised[i] = hot
    const y = height(i),
      a = (end ? 119 : 141 + hot * 23) * (0.54 + 0.46 * level),
      b = end ? 73 : 86 + hot * 10
    const frozen = profile.frozenLayers.has(i),
      trained = profile.trainableLayers.has(i)
    const color = trained
      ? outputColor
      : frozen
        ? dark
          ? '#8196af'
          : '#758aa2'
        : end
          ? i === 0
            ? inputColor
            : outputColor
          : lit
            ? dark
              ? '#87ffff'
              : '#006ca4'
            : blue
    const plate = (x: number, d: number, dy = 0) => P(x * a, y + dy, d * b)
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]
    const points = corners.map(([x, d]) => plate(x, d))
    const thick = Math.min(5, unit * 0.43) + hot * 1.6
    const front = points.map((p, j) => ({ p, j })).sort((a, b) => b.p[1] - a.p[1])[0].j
    const left = points.reduce((a, b) => (b[0] < a[0] ? b : a)),
      right = points.reduce((a, b) => (b[0] > a[0] ? b : a))
    anchors[i] = { left, right }
    if (lit) haze(c, 0, -y * co, 210, 68, color, (lit ? 0.29 : 0.21) * fade)
    const g = c.createLinearGradient(left[0], 0, right[0], 0)
    if (end) {
      const edge = i === 0 ? (dark ? '#136383' : '#95ddf5') : dark ? '#156453' : '#90e1ca'
      g.addColorStop(0, edge)
      g.addColorStop(0.48, dark ? '#1a384f' : '#f6ffff')
      g.addColorStop(1, edge)
    } else if (trained || frozen) {
      g.addColorStop(0, color)
      g.addColorStop(0.48, trained ? (dark ? '#126c67' : '#b7fff4') : dark ? '#192a40' : '#eff4fa')
      g.addColorStop(1, color)
    } else if (!dark) {
      g.addColorStop(0, lit ? '#46cadd' : '#9fcfff')
      g.addColorStop(0.48, lit ? '#7ee6ef' : '#f5fbff')
      g.addColorStop(1, lit ? '#49c6d6' : '#8ab6ed')
    } else {
      g.addColorStop(0, lit ? '#2e8fad' : '#124679')
      g.addColorStop(0.47, lit ? '#17577d' : '#0f2555')
      g.addColorStop(1, lit ? '#2b809f' : '#233f75')
    }
    poly(points, g, color, lit ? 0.94 : 0.73, lit ? 2 : 1)
    const surface = end || lit || i === n
    if (surface) {
      for (let j = -9; j <= 9; j++) {
        if (end) for (let k = -9; k <= 9; k += 2) dot(c, ...plate(j / 10, k / 10), 1.35, color, 0.72 * fade)
        line([plate(j / 10, -1), plate(j / 10, 1)], color, 0.21, 0.85)
        line([plate(-1, j / 10), plate(1, j / 10)], color, 0.19, 0.85)
      }
    }
    for (const step of [-1, 1]) {
      const j = (front + step + 4) % 4,
        A = points[front],
        B = points[j]
      const down = (p: Point): Point => [p[0], p[1] + thick]
      poly(
        [A, B, down(B), down(A)],
        end || frozen || trained ? color : lit ? '#34cfee' : !dark ? '#5d93ce' : '#153368',
        color,
        lit ? 0.98 : 0.68,
        lit ? 1.6 : 0.82,
      )
      if (!end && Math.abs(A[0] - B[0]) > 2)
        v.hitEdges.push([ox + A[0] * z, oy + A[1] * z, ox + B[0] * z, oy + B[1] * z, i])
    }
    if (ad > 0 && profile.byLayer.has(i)) {
      const power = ad * ramp((age - 2.22 - (i / n) * 0.55) * 1.9)
      const [x, Y] = right,
        dx = 59 * power
      line(
        [
          [x, Y],
          [x + dx + 24, Y - 8],
        ],
        purple,
        power * 0.68,
        1.1,
      )
      for (let k = 0; k < 2; k++) {
        const X = x + dx * 0.55 + k * 22,
          U = Y - 2 - k * 3
        const q: Point[] = [
          [X - 9, U],
          [X + 5, U - 4],
          [X + 11, U - 1],
          [X - 3, U + 3],
        ]
        poly(q, lit ? '#ebccff' : '#8840d8', lit ? '#fff3ff' : '#c097ff', power, 1.2)
        if (!k) glow(X, U, lit ? 3 : 1.55, purple, power)
        if (lit) haze(c, X, U, 30, 19, purple, 0.37 * power)
      }
      if (lit) adapterPoint = [x + dx + 17, Y - 8]
    }
  }
  if (age < 3.6) sphere((j) => P((rand(j + 55) - 0.5) * 274, height((j % n) + 1), (rand(77 - j) - 0.5) * 166))
  c.restore()
  if (fade < 0.2) return
  // Leaders are in screen coordinates so labels stay legible at any zoom.
  const show = (where: Point, side: number, title: string, sub: string, col: string, alpha = 1) => {
    if (!where) return
    const x = ox + where[0] * z,
      y = oy + where[1] * z
    const limit = Math.min(w / 2 - 14, Math.max(258 * z, w * 0.28))
    const X = ox + side * limit,
      Y = y + side * 15,
      align = side === 1 ? 'left' : 'right'
    if (Y < 64 || Y > h - 65 || X < 108 || X > w - 119 || Math.abs(X - x) < 18 || mobile) return
    c.save()
    c.globalAlpha = fade * alpha
    line(
      [
        [x, y],
        [x + side * 15, Y],
        [X - side * 10, Y],
      ],
      col,
      0.63 * alpha,
    )
    glow(x, y, 2.8, col, fade * alpha)
    c.textAlign = align
    c.font = '600 14px system-ui'
    c.fillStyle = col
    c.globalAlpha = alpha * fade
    c.fillText(title, X, Y - 2)
    c.font = '12px ui-monospace,monospace'
    c.fillStyle = dark ? '#9cb4d6' : '#445e86'
    c.fillText(sub, X, Y + 17)
    c.restore()
  }
  if (head) show(anchors[n + 1].left, -1, english ? 'Output' : '输出层', 'LM Head', outputColor)
  if (embedding) show(anchors[0].left, -1, english ? 'Token embedding' : '词嵌入层', 'Embedding', inputColor)
  const anchor = anchors[focus].left
  show(
    anchor,
    -1,
    english ? `Layer ${numLayer(focus)}` : `第 ${numLayer(focus)} 层`,
    profile.type ?? '',
    dark ? '#cbfaff' : '#135583',
  )
  if (adapterPoint)
    show(
      adapterPoint,
      1,
      english ? 'LoRA' : 'LoRA 适配器',
      `${profile.byLayer.get(focus)?.size} ${english ? 'modules' : '个模块'}${profile.rank ? ' / r = ' + profile.rank : ''}`,
      dark ? '#dbc2ff' : '#7537b6',
      ad,
    )
  if (mobile) {
    c.textAlign = 'left'
    c.font = '600 11px system-ui'
    c.globalAlpha = fade
    if (head) {
      c.fillStyle = outputColor
      c.fillText(english ? 'LM Head' : '输出层', 8, clamp(oy + anchors[n + 1].left[1] * z - 12, 16, h - 72))
    }
    if (embedding) {
      c.fillStyle = inputColor
      c.fillText(english ? 'Embedding' : '词嵌入层', 8, clamp(oy + anchors[0].left[1] * z - 12, 16, h - 72))
    }
    c.globalAlpha = 0.93
    c.fillStyle = dark ? '#adcaef' : '#445e86'
    c.font = '12px system-ui'
    c.textAlign = 'center'
    c.fillText(
      english
        ? `Layer ${numLayer(focus)} · Drag to rotate, tap to select`
        : `第 ${numLayer(focus)} 层   ·   拖动旋转，点按选择`,
      w / 2,
      h - 54,
    )
  } else if (w > 900) {
    c.globalAlpha = 0.94
    c.fillStyle = dark ? '#88a5cc' : '#445e86'
    c.font = '12px system-ui'
    c.textAlign = 'left'
    c.fillText(english ? 'Drag · Scroll · Select layer' : '拖动旋转  ·  滚轮缩放  ·  点击选层', 18, h - 17)
  }
}
