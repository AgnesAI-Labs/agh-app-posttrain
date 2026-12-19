import { required } from '../contracts/required.js'
import type { Row } from './visual-model.js'
const stable = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, stable((value as Record<string, unknown>)[key])]),
        )
      : value
/** Page-scoped, read-only pending work. Never caches settled facts or changes effect authorization. */
export function createReadPool(
  source: (name: string, args: Row) => Promise<Row>,
  valid: () => boolean,
  limit = 4,
) {
  const pending = new Map<string, Promise<Row>>(),
    queue: (() => void)[] = []
  let active = 0
  const drain = () => {
    while (active < limit && queue.length) required(queue.shift(), 'EMPTY_SEQUENCE')()
  }
  return (name: string, args: Row = {}): Promise<Row> => {
    if (!valid()) return Promise.reject(Error('READ_SCOPE_CHANGED'))
    const key = JSON.stringify([name, stable(args)]),
      existing = pending.get(key)
    if (existing) return existing
    let resolve!: (value: Row) => void, reject!: (reason: unknown) => void
    const promise = new Promise<Row>((yes, no) => {
      resolve = yes
      reject = no
    })
    pending.set(key, promise)
    const run = () => {
      if (!valid()) {
        pending.delete(key)
        reject(Error('READ_SCOPE_CHANGED'))
        return
      }
      active++
      void (async () => {
        try {
          const value = await source(name, args)
          if (!valid()) throw Error('READ_SCOPE_CHANGED')
          resolve(value)
        } catch (error) {
          reject(error)
        } finally {
          active--
          pending.delete(key)
          drain()
        }
      })()
    }
    queue.push(run)
    drain()
    return promise
  }
}

const recordId = (row: Row) =>
  row.id ??
  row.jobId ??
  row.cloudJobId ??
  row.deploymentId ??
  row.modelVersionId ??
  row.datasetVersionId ??
  row.benchmarkVersionId ??
  row.importId
export function refreshDirectory(previous: Row | undefined, value: Row): Row {
  if (!previous?.expanded) return { ...value, firstPageSize: value.items?.length ?? 0 }
  const first = value.items ?? [],
    ids = new Set(first.map(recordId)),
    tail = (previous.items ?? [])
      .slice(previous.firstPageSize ?? 0)
      .filter((row: Row) => !ids.has(recordId(row)))
  return {
    ...value,
    items: [...first, ...tail],
    firstPageSize: first.length,
    expanded: true,
    next_page: previous.next_page,
    nextOffset: previous.nextOffset,
  }
}

/** Append a read page by authoritative record identity without duplicating overlapping rows. */
export function appendDirectory(previous: Row, value: Row): Row {
  const items = new Map<unknown, Row>()
  for (const row of [...(previous.items ?? []), ...(value.items ?? [])]) items.set(recordId(row) ?? row, row)
  return {
    ...value,
    expanded: true,
    firstPageSize: previous.firstPageSize ?? previous.items?.length ?? 0,
    items: [...items.values()],
  }
}
