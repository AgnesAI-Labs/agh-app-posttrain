// The login backdrop is decorative. Keep its paint loop independent of React renders.
export function createLoginTide(canvas: HTMLCanvasElement) {
  if (typeof ResizeObserver === 'undefined' || typeof window.matchMedia !== 'function') return
  const context = canvas.getContext('2d')
  if (!context) return
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let width = 0
  let height = 0
  let paused = true
  let frame = 0
  let elapsed = 0
  let previous = 0

  const tick = (now: number) => {
    if (now - previous >= 44) {
      elapsed += now - previous
      previous = now
      drawTide(context, width, height, elapsed * 0.00022)
    }
    frame = requestAnimationFrame(tick)
  }

  const sync = () => {
    cancelAnimationFrame(frame)
    if (paused || !width || !height) return
    drawTide(context, width, height, elapsed * 0.00022)
    if (!motion.matches) {
      previous = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  const resize = () => {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const scale = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    context.setTransform(scale, 0, 0, scale, 0, 0)
    sync()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  motion.addEventListener('change', sync)
  return {
    setPaused(value: boolean) {
      if (value === paused) return
      paused = value
      sync()
    },
    dispose() {
      paused = true
      observer.disconnect()
      motion.removeEventListener('change', sync)
      cancelAnimationFrame(frame)
    },
  }
}

export function drawTide(ctx: CanvasRenderingContext2D, width: number, height: number, t: number) {
  ctx.clearRect(0, 0, width, height)
  const colors = ctx.createLinearGradient(0, 0, width * 0.76, 0)
  colors.addColorStop(0, '#54ddcb00')
  colors.addColorStop(0.18, '#41cabc24')
  colors.addColorStop(0.27, '#27baba38')
  colors.addColorStop(0.39, '#1cbbb2ad')
  colors.addColorStop(0.48, '#4c94ebda')
  colors.addColorStop(0.59, '#9371eaaa')
  colors.addColorStop(0.96, '#6c7ae517')
  ctx.strokeStyle = colors
  ctx.fillStyle = colors

  // Normalized coordinates keep the crest between the headline and the form.
  const swell = Math.sin(t * 0.7) * 0.52
  const ripple = Math.sin(t * 0.65) * 0.6
  const spread = Math.sin(t * 0.4) * 0.5
  const twist = Math.sin(t) * 1.4
  const y = (x: number, row: number) =>
    height *
    (0.445 +
      0.15 * Math.sin((x - 0.18) * 10 + swell) +
      0.066 * Math.sin(x * 17 + ripple) +
      (row - 0.5) * (0.33 + 0.22 * Math.sin((x - 0.44) * 15 + 2.7 + spread)) +
      0.075 * Math.sin(row * 5 + x * 18 + twist))

  for (let i = 0; i <= 56; i++) {
    const row = i / 56
    ctx.lineWidth = i % 9 === 0 ? 1 : 0.68
    ctx.globalAlpha = 0.32 + 0.41 * Math.sin(row * Math.PI) ** 2
    ctx.beginPath()
    for (let j = 0; j <= 220; j++) {
      const x = j / 220
      ctx.lineTo(x * width, y(x, row))
    }
    ctx.stroke()
    if (i % 3 !== 0) continue
    ctx.globalAlpha = 0.86
    ctx.beginPath()
    for (let j = 0; j < 172; j++) {
      const x = (j + ((t * 0.77) % 1)) / 172
      const top = y(x, row)
      const radius = 0.9 + 0.42 * Math.sin(x * 23 + row * 3)
      ctx.moveTo(width * x + radius, top)
      ctx.arc(width * x, top, radius, 0, Math.PI * 2)
    }
    ctx.fill()
  }
}
