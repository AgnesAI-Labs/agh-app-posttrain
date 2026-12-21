import { IntegrationError } from '../adapters/public-api.js'
import { isRequestError } from '../training/http.js'

export type RecipeProgress = (waiting: boolean) => void
type Read<T> = { name: string; read(): Promise<T> }
export class ReadFailure extends Error {
  constructor(
    readonly query: string,
    readonly code: string,
    readonly status?: number,
  ) {
    super(code)
  }
}
/** Retain only bounded adapter codes, never raw exception text, provider bodies or credentials. */
export function readFailure(query: string, error: unknown): ReadFailure {
  if (error instanceof ReadFailure) return error
  if (isRequestError(error) || error instanceof IntegrationError) {
    const code = /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(error.code) ? error.code : 'MCP_QUERY_FAILED'
    const status =
      typeof error.status === 'number' &&
      Number.isInteger(error.status) &&
      error.status >= 100 &&
      error.status <= 599
        ? error.status
        : undefined
    return new ReadFailure(query, code, status)
  }
  const code =
    error instanceof Error &&
    [
      'MCP_QUERY_FAILED',
      'MCP_CONTRACT_MISMATCH',
      'MCP_IDENTITY_INVALID',
      'MCP_CATALOG_CURSOR_CYCLE',
      'MCP_CATALOG_UNAVAILABLE',
    ].includes(error.message)
      ? error.message
      : 'MCP_QUERY_FAILED'
  return new ReadFailure(query, code)
}
function transient(error: ReadFailure) {
  return error.status === undefined
    ? ['MCP_READ_UNAVAILABLE', 'REST_READ_UNAVAILABLE', 'UPSTREAM_UNREACHABLE'].includes(error.code)
    : [429, 500, 502, 503, 504].includes(error.status)
}
export function coldRecipe(problem: ReadFailure) {
  return (
    problem.query === 'list_training_recipes' &&
    problem.status === 503 &&
    problem.code === 'recipe_observation_unavailable'
  )
}
function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}
/** Only a rejected recipe GET may enter this loop. Leave time for the 30s service receipt. */
export async function retryRecipe<T>(
  error: unknown,
  read: () => Promise<T>,
  signal: AbortSignal,
  started: number,
  progress?: RecipeProgress,
): Promise<T> {
  let waiting = false
  try {
    for (const fallback of [2, 4, 8]) {
      signal.throwIfAborted()
      if (
        !isRequestError(error) ||
        error.outcome !== 'rejected' ||
        !coldRecipe(readFailure('list_training_recipes', error))
      )
        break
      const evidence = error.evidence
      const reason = evidence?.reason as Record<string, unknown> | undefined
      if (reason?.retryable === false || evidence?.retryable === false) break
      const hint = reason?.retryAfterSeconds ?? evidence?.retryAfterSeconds
      const delay =
        typeof hint === 'number' && Number.isFinite(hint) && hint > 0
          ? Math.ceil(hint * 1000)
          : fallback * 1000
      if (Date.now() + delay > started + 22000) break
      if (!waiting) {
        progress?.(true)
        waiting = true
      }
      await pause(delay, signal)
      signal.throwIfAborted()
      if (Date.now() > started + 22000) break
      try {
        return await read()
      } catch (failure) {
        error = failure
      }
    }
    signal.throwIfAborted()
    throw error
  } finally {
    if (waiting) progress?.(false)
  }
}
/** Drain independent reads before retrying only failed reads. Never replay a batch. */
export async function readBatch<T extends readonly unknown[]>(
  jobs: { [K in keyof T]: Read<T[K]> },
  signal: AbortSignal,
  progress?: RecipeProgress,
): Promise<T> {
  const started = Date.now()
  signal.throwIfAborted()
  const results = await Promise.allSettled(jobs.map((job) => job.read()))
  signal.throwIfAborted()
  for (let index = 0; index < results.length; index++) {
    const result = results[index]
    if (result.status === 'rejected' && transient(readFailure(jobs[index].name, result.reason))) {
      signal.throwIfAborted()
      const job = jobs[index]
      try {
        const value = coldRecipe(readFailure(job.name, result.reason))
          ? await retryRecipe(result.reason, job.read, signal, started, progress)
          : await job.read()
        results[index] = { status: 'fulfilled', value }
      } catch (reason) {
        results[index] = { status: 'rejected', reason }
      }
    }
  }
  signal.throwIfAborted()
  const rejected = results.findIndex((result) => result.status === 'rejected')
  if (rejected >= 0)
    throw readFailure(jobs[rejected].name, (results[rejected] as PromiseRejectedResult).reason)
  return results.map((result) => (result as PromiseFulfilledResult<unknown>).value) as unknown as T
}
