import { hasControl } from '../contracts/control-characters.js'
import { createHash } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'

export const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
export const canonical = (value: unknown): string =>
  value && typeof value === 'object'
    ? Array.isArray(value)
      ? `[${value.map(canonical).join(',')}]`
      : `{${Object.entries(value)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
          .join(',')}}`
    : JSON.stringify(value)
export type BenchmarkCase = { caseId: string; input: { prompt: string }; reference: { expected: string } }
export type BenchmarkManifest = {
  schemaVersion: '1.0'
  benchmarkId: string
  name: string
  evalMode: 'api_single_turn'
  defaultGrader: { type: 'exact_match'; caseSensitive: boolean; normalizeWhitespace: boolean }
  casesFile: 'cases.jsonl'
}
export type Snapshot = { manifest: BenchmarkManifest; casesText: string }
type Descriptor = {
  schema: 1
  snapshotDigest: string
  versionId: string
  caseCount: number
  payloadSha256: string
  bytes: number
  chunks: number
}
// OwnedStore caps each value at 64 KiB and the owner namespace at 16 MiB.
const maxBytes = 8 * 1024 * 1024
const chunkBytes = 24 * 1024
const corrupt = (): never => {
  throw Error('BENCHMARK_SNAPSHOT_CORRUPT')
}
const baseKey = (scope: string, digest: string) => {
  if (typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(digest)) return corrupt()
  return `benchmark-library:${sha(scope)}:${digest.slice(7)}`
}
function plain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
/** Strict data-only import: no runner commands, remote URLs or executable manifest extensions. */
export function validateSnapshot(value: unknown): {
  snapshot: Snapshot
  cases: BenchmarkCase[]
  versionId: string
  snapshotDigest: string
} {
  if (
    !plain(value) ||
    Object.keys(value).some((key) => !['manifest', 'casesText'].includes(key)) ||
    !plain(value.manifest) ||
    typeof value.casesText !== 'string'
  )
    return corrupt()
  const m = value.manifest
  if (
    m.schemaVersion !== '1.0' ||
    typeof m.benchmarkId !== 'string' ||
    !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(m.benchmarkId) ||
    typeof m.name !== 'string' ||
    !m.name.trim() ||
    m.name.length > 128 ||
    m.evalMode !== 'api_single_turn' ||
    m.casesFile !== 'cases.jsonl' ||
    !plain(m.defaultGrader) ||
    m.defaultGrader.type !== 'exact_match' ||
    typeof m.defaultGrader.caseSensitive !== 'boolean' ||
    typeof m.defaultGrader.normalizeWhitespace !== 'boolean' ||
    Object.keys(m).some(
      (key) =>
        !['schemaVersion', 'benchmarkId', 'name', 'evalMode', 'defaultGrader', 'casesFile'].includes(key),
    ) ||
    Object.keys(m.defaultGrader).some(
      (key) => !['type', 'caseSensitive', 'normalizeWhitespace'].includes(key),
    )
  )
    return corrupt()
  if (Buffer.byteLength(JSON.stringify(value)) > maxBytes) throw Error('BENCHMARK_SNAPSHOT_TOO_LARGE')
  const text = value.casesText
  if (Buffer.byteLength(text) > 32 * 1024 * 1024 || !text.endsWith('\n') || text.includes('\r'))
    return corrupt()
  const lines = text.slice(0, -1).split('\n')
  if (!lines.length || lines.length > 100000 || lines.some((line) => !line)) return corrupt()
  const seen = new Set<string>()
  const cases: BenchmarkCase[] = lines.map((line) => {
    let c: unknown
    try {
      c = JSON.parse(line)
    } catch {
      return corrupt()
    }
    if (
      !plain(c) ||
      typeof c.caseId !== 'string' ||
      !c.caseId.trim() ||
      c.caseId.length > 160 ||
      hasControl(c.caseId) ||
      seen.has(c.caseId) ||
      !plain(c.input) ||
      typeof c.input.prompt !== 'string' ||
      !c.input.prompt.trim() ||
      c.input.prompt.length > 16000 ||
      !plain(c.reference) ||
      typeof c.reference.expected !== 'string' ||
      !c.reference.expected.trim() ||
      c.reference.expected.length > 4000 ||
      Object.keys(c).some((key) => !['caseId', 'input', 'reference'].includes(key)) ||
      Object.keys(c.input).some((key) => key !== 'prompt') ||
      Object.keys(c.reference).some((key) => key !== 'expected')
    )
      return corrupt()
    seen.add(c.caseId)
    return c as unknown as BenchmarkCase
  })
  const hex = sha(`${canonical(m)}\n---\n${text}\n---\n`)
  return {
    snapshot: value as unknown as Snapshot,
    cases,
    versionId: `bmv_${hex.slice(0, 16)}`,
    snapshotDigest: `sha256:${hex}`,
  }
}
export function readSnapshot(store: OwnedStore, scope: string, digest: string) {
  const key = baseKey(scope, digest)
  return store.transaction(() => {
    const d = store.get(key) as unknown as Descriptor | undefined
    if (
      d?.schema !== 1 ||
      d.snapshotDigest !== digest ||
      !Number.isSafeInteger(d.bytes) ||
      d.bytes < 1 ||
      d.bytes > maxBytes ||
      d.chunks !== Math.ceil(d.bytes / chunkBytes)
    )
      return corrupt()
    const bytes: Buffer[] = []
    for (let i = 0; i < d.chunks; i++) {
      const chunk = store.get(`${key}:${i}`)
      if (
        typeof chunk !== 'string' ||
        !/^[a-zA-Z0-9+/]+={0,2}$/.test(chunk) ||
        chunk.length > (chunkBytes / 3) * 4
      )
        return corrupt()
      const decoded = Buffer.from(chunk, 'base64')
      if (
        decoded.length !== Math.min(chunkBytes, d.bytes - i * chunkBytes) ||
        decoded.toString('base64') !== chunk
      )
        return corrupt()
      bytes.push(decoded)
    }
    const payload = Buffer.concat(bytes)
    if (payload.length !== d.bytes || sha(payload) !== d.payloadSha256) return corrupt()
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))
    } catch {
      return corrupt()
    }
    const value = validateSnapshot(parsed)
    if (
      value.snapshotDigest !== digest ||
      value.versionId !== d.versionId ||
      value.cases.length !== d.caseCount
    )
      return corrupt()
    return value
  })
}
/** Immutable content and the descriptor commit together. A repeated import validates, never overwrites. */
export function registerSnapshot(store: OwnedStore, scope: string, snapshot: Snapshot) {
  const value = validateSnapshot(snapshot)
  const payload = Buffer.from(JSON.stringify(snapshot))
  if (payload.length > maxBytes) throw Error('BENCHMARK_SNAPSHOT_TOO_LARGE')
  const key = baseKey(scope, value.snapshotDigest)
  return store.transaction(() => {
    if (store.get(key) !== undefined) return readSnapshot(store, scope, value.snapshotDigest)
    let chunks = 0
    for (let at = 0; at < payload.length; at += chunkBytes)
      store.set(`${key}:${chunks++}`, payload.subarray(at, at + chunkBytes).toString('base64'))
    const descriptor: Descriptor = {
      schema: 1,
      snapshotDigest: value.snapshotDigest,
      versionId: value.versionId,
      caseCount: value.cases.length,
      payloadSha256: sha(payload),
      bytes: payload.length,
      chunks,
    }
    store.set(key, descriptor)
    return value
  })
}
/** Local records and snapshots must belong to the SAME caller-derived session/lane. */
export function readRegisteredBenchmark(store: OwnedStore, scope: string, runId: string) {
  const record = store.get(`eval-benchmark:${scope}:${runId}`) as unknown as
    | {
        scope?: string
        registry?: string
        phase?: string
        snapshotDigest?: string
        versionId?: string
        caseCount?: number
      }
    | undefined
  if (
    !record ||
    record.scope !== scope ||
    record.registry !== 'posttrain-local' ||
    record.phase !== 'ready' ||
    !record.snapshotDigest
  )
    throw Error('LOCAL_BENCHMARK_NOT_READY')
  const snapshot = readSnapshot(store, scope, record.snapshotDigest)
  if (snapshot.versionId !== record.versionId || snapshot.cases.length !== record.caseCount) return corrupt()
  return snapshot
}
