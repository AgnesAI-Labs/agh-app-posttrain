import { formLookups } from './lookup.js'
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
type OptionScope = { loginEpoch?: string | null; workspaceId: string; projectId: string; generation: number }

// One form directory per login and project. Never persist these results, use them
// as authorization, or return a cached value to explicit refreshes or live lists.
export function createOptionCache(now = () => performance.now()) {
  let owner = ''
  const entries = new Map<string, { value?: Row; until: number }>()
  function clear() {
    entries.clear()
    owner = ''
  }
  function read(
    scope: OptionScope,
    name: string,
    args: Row,
    source: () => Promise<Row>,
    force: boolean | 'background' = false,
  ): Row | Promise<Row> {
    const { loginEpoch, workspaceId, projectId, generation } = scope
    if (args.projectId !== undefined && args.projectId !== projectId)
      return Promise.reject(Error('READ_SCOPE_CHANGED'))
    const key = JSON.stringify([loginEpoch, workspaceId, projectId, generation])
    if (owner !== key) {
      clear()
      owner = key
    }
    const fetchPage = async () => {
      const value = await source()
      if (name === 'read_model_quota' && value.projectId !== projectId) throw Error('READ_SCOPE_CHANGED')
      if (
        value.next_page != null &&
        (!Number.isSafeInteger(value.next_page) ||
          value.next_page <= (typeof args.page === 'number' ? args.page : 1))
      )
        throw Error('PAGINATION_INVALID')
      return value
    }
    if (!loginEpoch || !workspaceId || !projectId || (args.page ?? 1) !== 1) return fetchPage()
    const id = JSON.stringify([name, stable(args)])
    const previous = entries.get(id)
    if (!force && previous?.value && previous.until > now()) return previous.value
    // A list refresh may overlap a quick reopen. Never extend the original expiry
    // or keep an old directory across a manual refresh, failure or scope change.
    const entry =
      force === 'background' && previous && previous.until > now()
        ? { ...previous }
        : { until: 0, value: undefined as Row | undefined }
    entries.set(id, entry)
    return fetchPage().then(
      (value) => {
        // A newer refresh, invalidation or identity change detaches this entry.
        if (entries.get(id) === entry) {
          entry.value = value
          entry.until =
            now() +
            (['list_deployments', 'list_benchmark_leases', 'read_capacity', 'read_training_inputs'].includes(
              name,
            )
              ? 15000
              : 30000)
        }
        return value
      },
      (error) => {
        if (entries.get(id) === entry) entries.delete(id)
        throw error
      },
    )
  }
  return { read, clear }
}

// One loader per drawer opening. Only cache misses reach it, synchronously
// during this turn. Pagination and explicit refreshes use the usual lookup.
export function formReader(
  flow: string,
  projectId: string,
  read: (name: string, args: Row, fetch?: () => Promise<Row>) => Promise<Row>,
) {
  const form = formLookups[flow]
  if (!form) return read
  const sources: string[] = []
  let batch: Promise<Row> | undefined
  return async (name: string, args: Row): Promise<Row> => {
    if (!form.sources.includes(name)) return read(name, args)
    // A list may already be fetching the same project models or services.
    return read(name, args, async () => {
      sources.push(name)
      batch ??= Promise.resolve().then(() => read(form.query, { projectId, sources }))
      const result = await batch
      const part = result[name] as { value?: Row; code?: string } | undefined
      if (!part?.value) throw Error(part?.code ?? 'QUERY_UNAVAILABLE')
      return part.value
    })
  }
}

/** Only identical, in-flight reads in this view share work. Distinct reads start immediately. */
export function shareReads<T = Row>(source: (name: string, args: Row) => Promise<T>, valid: () => boolean) {
  const pending = new Map<string, Promise<T>>()
  return (name: string, args: Row = {}, fetch?: () => Promise<T>): Promise<T> => {
    if (!valid()) return Promise.reject(Error('READ_SCOPE_CHANGED'))
    const key = JSON.stringify([name, stable(args)])
    const existing = pending.get(key)
    if (existing) return existing
    const load = async () => {
      try {
        const value = await (fetch ? fetch() : source(name, args))
        if (!valid()) throw Error('READ_SCOPE_CHANGED')
        return value
      } catch (error) {
        if (!valid()) throw Error('READ_SCOPE_CHANGED')
        throw error
      }
    }
    const result = load().finally(() => pending.delete(key))
    pending.set(key, result)
    return result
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
