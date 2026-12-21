import { createElement as h, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Area } from './visual-model.js'

// Times are the approved prototype's 560 ms timeline at half speed.
const rate = 0.5
const duration = 560 / rate

type Piece = [start: number, land: number, x: number, y: number, tilt?: number]
const headings = ':is(.pt-task-heading,.xp>.xp-line,.rc-head,.pm-heading)'
const parts: [string, Piece][] = [
  [headings + ' > :first-child', [0, 288, -28, 2]],
  [headings + ' > :last-child', [32, 304, 38, 2]],
  ['.pt-task-subnav:not(:empty),.xp>.xp-tabs,.rc-nav,.pm-tabs', [94, 322, -22, 10]],
  ['.pt-training-picker', [110, 366, -48, 16, -0.45]],
  ['.pt-training-preview', [165, 425, 60, 40, 0.45]],
  ['.pt-task-list>.pt-task-filters,.pt-compute-panel>.rc-bar', [104, 346, -48, 16, -0.45]],
  ['.pt-task-list>:is(.pt-task-table-scroll,.pt-task-empty),.pm-list,.pm-picker', [165, 425, 60, 40, 0.45]],
  ['.pt-task-list>.pt-task-pagination,.pm-shell>details', [250, 500, -86, 73, -0.45]],
  ['.xp>.xp-stack>.xp-card:first-child', [104, 366, -48, 16, -0.45]],
  ['.xp>.xp-stack>.xp-card:nth-child(2)', [190, 500, 60, 40, 0.45]],
  ['.pt-compute-panel>.rc-sub', [120, 340, -22, 10]],
  [':scope>.pt-task-notice', [50, 380, -26, 16, -0.45]],
]

function moveIndicator(root: HTMLElement, from: Area) {
  const nav = root.parentElement?.querySelector('.pt-task-nav')
  const line = nav?.querySelector('.pt-nav-line')
  const old = nav?.querySelector(`[data-area="${from}"]`)
  if (!line || !old) return
  const a = old.getBoundingClientRect(),
    b = line.getBoundingClientRect()
  // On wrapped navigation rows keep the underline under the selected button.
  const start = Math.abs(a.bottom - b.bottom) < 4 ? `translateX(${a.left - b.left}px)` : 'scaleX(.3)'
  return line.animate(
    { transform: [start, 'none'] },
    {
      id: 'pt-underline',
      duration: 255 / rate,
      easing: 'cubic-bezier(.2,.75,.18,1)',
    },
  )
}

const detailCards = '.ptx-summary,.ptx-box,.pt-task-card,.pt-task-metrics,.pt-receipt,.xp-card'

function collectDetail(root: HTMLElement, move: (el: Element, piece: Piece) => void) {
  let index = 0
  for (const el of root.querySelectorAll(detailCards)) {
    // A closed disclosure moves as one piece. Its hidden children must stay still.
    const parent = el.parentElement
    if (parent?.closest(detailCards + ',details:not([open])')) continue
    if (el.matches('.ptx-summary,.pt-task-metrics')) {
      move(el, [0, 322, -32, 12, -0.45])
      continue
    }
    const paired = parent?.matches('.ptx-board,.ptx-pair,.pt-task-detail-grid,.pt-observation-grid')
    const side = (paired ? el === parent?.firstElementChild : index % 2 === 0) ? -1 : 1
    const step = Math.min(index++, 4)
    move(el, [80 + step * 40, 360 + step * 35, side * 54, 20 + step * 9, side * 0.45])
  }
}

function assemble(root: HTMLElement, from?: Area) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (media.matches || typeof root.animate !== 'function') return

  const small = root.clientWidth < 750
  const distance = Math.min(34, root.clientWidth * 0.052)
  const start = performance.now()
  const indicator = from ? moveIndicator(root, from) : undefined
  const played = new WeakSet<Element>()
  const animations: Animation[] = []
  function move(el: Element, [at, land, x, y, angle]: Piece, tile = false) {
    if (played.has(el)) return
    const elapsed = (performance.now() - start) * rate
    // A late response joins the current motion, never starts a second transition.
    if (elapsed >= land) return
    const card = angle !== undefined
    const limit = small ? distance * (tile ? 0.6 : 1) : card && !tile ? 54 : 42
    const dx = Math.sign(x) * Math.min(Math.abs(x) * (small ? 0.5 : 1), limit)
    const dy = small ? y * 0.68 : y
    const scale = card ? (small ? 0.895 : 0.952) : 1
    const origin = `perspective(2400px) translate(${dx}px,${dy}px) rotateX(${card ? 7 : 0}deg) rotateZ(${angle ?? 0}deg) scale(${scale})`
    const rest = 'perspective(2400px) translate(0,0) rotateX(0deg) rotateZ(0deg) scale(1)'
    const frames: PropertyIndexedKeyframes = {
      transform: [origin, rest],
      opacity: [0, 0.96, 1, 1],
      // A transparent control in the start delay must not intercept a click.
      visibility: ['hidden', 'visible', 'visible', 'visible'],
    }
    const animation = el.animate(frames, {
      id: 'pt-assemble',
      delay: (at - elapsed) / rate,
      duration: (land - at) / rate,
      easing: 'cubic-bezier(.32,0,.18,1)',
      fill: 'backwards',
    })
    played.add(el)
    animations.push(animation)
    if (card) {
      const seam = el.animate(
        [
          { boxShadow: '0 8px 18px rgba(21,61,58,.09), inset 0 0 transparent', offset: 0 },
          { boxShadow: '0 2px 6px rgba(21,61,58,.04), inset 0 0 transparent', offset: 0.64 },
          {
            boxShadow: '0 0 transparent, inset 0 1.5px color-mix(in srgb,var(--pt-accent) 42%,transparent)',
            offset: 0.82,
          },
          { boxShadow: '0 0 transparent, inset 0 0 transparent' },
        ],
        { id: 'pt-seam', delay: (at - elapsed) / rate, duration: (land - at + 60) / rate },
      )
      animations.push(seam)
    }
  }

  function collect() {
    if (!from) return collectDetail(root, move)
    for (const [selector, piece] of parts) {
      const el = root.querySelector(selector)
      if (el) move(el, piece)
    }
    const tiles = root.querySelectorAll(
      '.rc-grid>article:nth-child(-n+9),.pt-compute-panel .pt-load-grid>div',
    )
    tiles.forEach((el, i) => {
      const column = i % 3
      const side = tiles.length === 1 ? 0 : tiles.length === 2 ? 2 * i - 1 : column - 1
      move(el, [130 + column * 28, 420 + column * 28, side * 58, side === 0 ? 44 : 21, side * 1.15], true)
    })
  }
  root.classList.add('pt-assembling')
  collect()
  const observer = new MutationObserver(collect)
  // Observe just the async slots. Do not subscribe to unrelated detail updates.
  const slot = from ? root.querySelector('.pt-task-list,.pt-compute-panel') : root
  if (slot)
    observer.observe(slot, { childList: true, subtree: !from || slot.classList.contains('pt-compute-panel') })
  const timer = window.setTimeout(stop, duration)
  function stop() {
    window.clearTimeout(timer)
    observer.disconnect()
    media.removeEventListener('change', stop)
    root.removeEventListener('click', stop, true)
    root.removeEventListener('keydown', stop, true)
    indicator?.cancel()
    for (const animation of animations) animation.cancel()
    root.classList.remove('pt-assembling')
    animations.length = 0
  }
  media.addEventListener('change', stop)
  // Settling on pointerdown moves the button before pointerup and loses the click.
  root.addEventListener('click', stop, true)
  root.addEventListener('keydown', stop, true)
  return stop
}

// Wait for the first usable panel, even on slow connections. Later reads within
// this view (polling, pagination, manual refresh) must never restart assembly.
export function useDetailAssembly<T extends HTMLElement = HTMLElement>(
  view: string,
  ready: boolean,
  entry?: { current: string | null },
) {
  const root = useRef<T>(null)
  const local = useRef<string | null>(null)
  const played = entry ?? local
  useLayoutEffect(() => {
    if (played.current === view) return
    played.current = null
    if (!ready || !root.current) return
    played.current = view
    return assemble(root.current)
  }, [view, ready, played])
  return root
}

// Keep the live list, scroll region and form ownership intact. Never retain a previous
// project's content or animate changes to a filter or a background read.
export function ModuleStage({
  area,
  project,
  detail,
  children,
}: {
  area: Area
  project: string
  detail: boolean
  children?: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef({ area, project })
  useLayoutEffect(() => {
    const { area: from, project: lastProject } = previous.current
    previous.current = { area, project }
    if (from !== area && lastProject === project && !detail && root.current)
      return assemble(root.current, from)
  }, [area, project, detail])
  return h('div', { className: 'pt-module-stage', ref: root }, children)
}
