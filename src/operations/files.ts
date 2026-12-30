import { createHash } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { OwnedStore } from '@agnes/extension-api'
import type { OperationContext } from './context.js'
import { LOCAL_FILE_MAX_BYTES } from '../contracts/file-check.js'
import { hashValue } from './workspace.js'
import { keyFor } from '../planning/state.js'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const key = (scope: string, path: string) => `ui-file:${sha(scope)}:${sha(path)}`
// Each stored Base64 string, including JSON quotes, must fit in a 64 KiB value.
export const FILE_BLOCK_BYTES = 45 * 1024
export function putFile(store: OwnedStore, scope: string, path: string, bytes: Uint8Array, exclusive = true) {
  // Internal benchmark snapshots add per-case fields to the original upload.
  const limit = path.startsWith('posttrain-file://') ? LOCAL_FILE_MAX_BYTES : 2 * LOCAL_FILE_MAX_BYTES
  if (bytes.length > limit) throw Error('UI_FILE_TOO_LARGE')
  const id = key(scope, path)
  store.transaction(() => {
    if (exclusive && store.get(id)) throw Error('UI_FILE_ALREADY_EXISTS')
    let used = 0,
      cursor: string | undefined
    do {
      const page = store.scan({ prefix: 'ui-file:', limit: 128, ...(cursor ? { cursor } : {}) })
      for (const row of page.rows)
        if (row.key !== id && typeof row.value === 'object' && row.value && 'size' in row.value)
          used += Number(row.value.size)
      cursor = page.nextCursor
    } while (cursor)
    if (used + bytes.length > 3 * LOCAL_FILE_MAX_BYTES) throw Error('UI_LOCAL_STORAGE_FULL')
    const count = Math.ceil(bytes.length / FILE_BLOCK_BYTES)
    for (let n = 0; n < count; n++)
      store.set(
        `${id}:${n}`,
        Buffer.from(bytes.subarray(n * FILE_BLOCK_BYTES, (n + 1) * FILE_BLOCK_BYTES)).toString('base64'),
      )
    store.set(id, { size: bytes.length, count, sha256: createHash('sha256').update(bytes).digest('hex') })
  })
}
export function fileBytes(store: OwnedStore, scope: string, path: string) {
  const id = key(scope, path),
    meta = store.get(id) as { size: number; count: number; sha256: string } | undefined
  if (!meta) return undefined
  const bytes = Buffer.concat(
    Array.from({ length: meta.count }, (_, n) => {
      const value = store.get(`${id}:${n}`)
      if (typeof value !== 'string') throw Error('UI_FILE_INCOMPLETE')
      return Buffer.from(value, 'base64')
    }),
  )
  if (bytes.length !== meta.size || createHash('sha256').update(bytes).digest('hex') !== meta.sha256)
    throw Error('UI_FILE_CHANGED')
  return bytes
}
export function benchmarkDirectory(context: Pick<OperationContext, 'session' | 'operationScope'>) {
  return resolve(
    context.session?.workspaceRoot ?? `/posttrain-console/${sha(keyFor(context))}`,
    'tmp/posttrain-eval',
  )
}

export function overlayFiles(
  context: Pick<OperationContext, 'store' | 'session' | 'operationScope' | 'fs' | 'origin' | 'signal'>,
): OperationContext['fs'] {
  const scope = keyFor(context),
    base = context.fs
  const read = (path: string) => (context.store ? fileBytes(context.store, scope, path) : undefined)
  return {
    ...base,
    async stat(path) {
      context.signal.throwIfAborted()
      const bytes = read(path)
      return bytes ? { kind: 'file' as const, size: bytes.length, mtimeMs: 0 } : base.stat(path)
    },
    async read(path, options) {
      context.signal.throwIfAborted()
      const bytes = read(path)
      return bytes
        ? bytes.subarray(options?.offset ?? 0, (options?.offset ?? 0) + (options?.limit ?? bytes.length))
        : base.read(path, options)
    },
    async create(path, bytes) {
      context.signal.throwIfAborted()
      if (context.origin !== 'visual') {
        if (!base.create) throw Error('EXCLUSIVE_FILE_CREATE_REQUIRED')
        return base.create(path, bytes)
      }
      const child = relative(benchmarkDirectory(context), path)
      if (
        !context.store ||
        !isAbsolute(path) ||
        !child ||
        isAbsolute(child) ||
        child === '..' ||
        child.startsWith('..' + sep)
      )
        throw Error('UI_FILE_PATH_REFUSED')
      putFile(context.store, scope, path, bytes)
      return { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    },
  }
}

export const ingestKey = (scope: string, fileId: string) => `ui-ingest:${hashValue(scope)}:${fileId}`
export const fileOwnerKey = (scope: string, path: string) => `ui-file-owner:${hashValue([scope, path])}`

// Release the reservation along with the staged bytes after a definitive outcome.
export function releasePickedFile(store: OwnedStore, scope: string, path: string) {
  const fileId = path.split('/')[2]
  if (!path.startsWith('posttrain-file://') || !fileId) throw Error('UI_FILE_PATH_REFUSED')
  store.transaction(() => {
    deleteFile(store, scope, path)
    store.delete(fileOwnerKey(scope, path))
    store.delete(ingestKey(scope, fileId))
  })
}

export function deleteFile(store: OwnedStore, scope: string, path: string) {
  const id = key(scope, path),
    meta = store.get(id) as { count: number }
  if (!meta) return
  store.transaction(() => {
    for (let n = 0; n < meta.count; n++) store.delete(`${id}:${n}`)
    store.delete(id)
  })
}
