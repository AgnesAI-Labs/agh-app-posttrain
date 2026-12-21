import { AsyncLocalStorage } from 'node:async_hooks'

// Measure transport round trips, including response decoding, without recording request data.
export const readTiming = new AsyncLocalStorage<{ mcpMs: number; restMs?: number; calls: number }>()
export async function timedCall<T>(request: () => Promise<T>, field: 'mcpMs' | 'restMs' = 'mcpMs') {
  const timing = readTiming.getStore()
  if (!timing) return request()
  const start = performance.now()
  try {
    return await request()
  } finally {
    timing.calls++
    timing[field] = (timing[field] ?? 0) + Math.round(performance.now() - start)
  }
}
