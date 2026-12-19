import type { Row } from './view-data.js'
export type GpuBudget = { reads: number; deadline?: number }
export type GpuSnapshot = { value?: Row; loading: boolean; retrying: boolean; exhausted: boolean }
type Clock = {
  now(): number
  visible(): boolean
  later(fn: () => void, ms: number): ReturnType<typeof setTimeout>
  cancel(handle: ReturnType<typeof setTimeout>): void
}
const clock: Clock = {
  now: Date.now,
  visible: () => !document.hidden,
  later: (fn, ms) => setTimeout(fn, ms),
  cancel: (handle) => clearTimeout(handle),
}
export const gpuHasSamples = (v?: Row) =>
  !!v?.devices?.some((d: Row) => Object.values(d.metrics ?? {}).some((p) => Array.isArray(p) && p.length))
const needsRetry = (v?: Row) =>
  !gpuHasSamples(v) ||
  v?.unavailable ||
  v?.status === 'partial' ||
  v?.quality === 'missing' ||
  v?.quality === 'stale'
/** Read-only, serial sampling. A terminal task gets at most 20 reads over five minutes. */
export function monitorTrainingGpu({
  request,
  publish,
  terminal,
  budget,
  initial,
  clock: c = clock,
}: {
  request(): Promise<Row>
  publish(s: GpuSnapshot): void
  terminal: boolean
  budget: GpuBudget
  initial?: Row
  clock?: Clock
}) {
  let live = true,
    timer: ReturnType<typeof setTimeout> | undefined,
    value = initial
  if (terminal) budget.deadline ??= c.now() + 300000
  const exhausted = () => terminal && (budget.reads >= 20 || c.now() >= (budget.deadline ?? Infinity))
  const later = (ms: number) => {
    timer = c.later(() => void load(), ms)
  }
  const load = async () => {
    if (!live) return
    if (exhausted()) {
      publish({ value, loading: false, retrying: false, exhausted: needsRetry(value) })
      return
    }
    if (!c.visible()) {
      later(2000)
      return
    }
    if (terminal) budget.reads++
    publish({ value, loading: true, retrying: terminal, exhausted: false })
    try {
      const next = await request()
      if (!live) return
      // A temporary empty window must not erase measured historical samples.
      value =
        value && gpuHasSamples(value) && !gpuHasSamples(next)
          ? {
              ...value,
              ...next,
              devices: value.devices,
              source: value.source,
              latestSampleAt: value.latestSampleAt,
              quality: 'historical',
              retained: true,
            }
          : next
    } catch {
      if (!live) return
      value = { ...value, unavailable: true }
    }
    if (!live) return
    const retry = terminal && needsRetry(value),
      end = retry && exhausted()
    publish({ value, loading: false, retrying: retry && !end, exhausted: end })
    if (!terminal || (retry && !end)) later(terminal ? 15000 : 5000)
  }
  void load()
  return () => {
    live = false
    if (timer !== undefined) c.cancel(timer)
  }
}
