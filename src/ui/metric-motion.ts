import { useEffect, useRef, useState } from 'react'
/** Decorative motion only while a live metric is visible and the user permits animation. */
export function useMetricMotion(active: boolean) {
  const ref = useRef<HTMLElement>(null),
    [moving, setMoving] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    let visible = true
    const sync = () => setMoving(active && visible && !document.hidden && !media.matches)
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            visible = entries[0]?.isIntersecting ?? true
            sync()
          })
        : null
    observer?.observe(el)
    media.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => {
      observer?.disconnect()
      media.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [active])
  return { ref, moving }
}
