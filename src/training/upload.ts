import { datasetThinking } from '../contracts/thinking-metadata.js'
import { sampleCheck } from '../contracts/file-check.js'
import { createHash } from 'node:crypto'
import { object } from '../contracts/queries.js'
import { now, safeObject, uuid, type UploadRecord } from './contracts.js'
import type { TrainingEngine } from './engine.js'
import { isRequestError, putPart } from './http.js'

export interface FileSource {
  size: number
  name: string
  read(offset: number, limit: number): Promise<Uint8Array>
}
export async function hashSource(source: FileSource, signal: AbortSignal, validateTraining = false) {
  const check = validateTraining ? sampleCheck(true) : undefined
  const hash = createHash('sha256')
  for (let offset = 0; offset < source.size; offset += 1024 * 1024) {
    signal.throwIfAborted()
    const size = Math.min(1024 * 1024, source.size - offset)
    const bytes = await source.read(offset, size)
    if (bytes.byteLength !== size) throw new Error('UPLOAD_SOURCE_CHANGED')
    check?.feed(bytes)
    hash.update(bytes)
  }
  check?.finish()
  return hash.digest('hex')
}
function dataset(value: unknown, spec: UploadRecord['spec']) {
  const data = object(value)
  if (spec.trainingFormat && data.format !== spec.trainingFormat)
    throw Error('TRAINING_DATASET_FORMAT_MISMATCH')
  return {
    ...safeObject(data, ['name', 'state', 'format', 'samples', 'can_train', 'created_at']),
    ...datasetThinking(data),
    id: uuid(data.id),
  }
}
export async function executeUpload(
  engine: TrainingEngine,
  scope: string,
  id: string,
  fingerprint: string,
  source: FileSource,
  signal: AbortSignal,
  strategy: 'multipart' | 'direct' = 'multipart',
  fetcher: typeof fetch = fetch,
  onProgress?: (record: UploadRecord) => Promise<void>,
) {
  return engine.exclusive(id, async () => {
    const record = engine.get(scope, id)
    if (record.kind !== 'upload' || record.digest !== fingerprint) throw new Error('UPLOAD_SPEC_CHANGED')
    if (record.phase === 'ready') return record
    if (record.spec.format && record.spec.purpose !== 'evaluation')
      throw new Error('EVALUATION_UPLOAD_REPREPARE_REQUIRED')
    if (record.strategy && record.strategy !== strategy) throw new Error('UPLOAD_STRATEGY_CHANGED')
    if (record.phase === 'unknown' && record.strategy === 'direct')
      throw new Error('UPLOAD_OUTCOME_REQUIRES_MANUAL_RECONCILIATION')
    if (source.size !== record.spec.size || (await hashSource(source, signal)) !== record.spec.sha256)
      throw new Error('UPLOAD_SOURCE_CHANGED')
    const membership = object(await engine.client.projects.list({}, signal))
    if (
      !Array.isArray(membership.items) ||
      !membership.items
        .map(object)
        .some(
          (item) =>
            item.projectId === record.spec.projectId &&
            ['owner', 'admin', 'editor'].includes(String(item.role)),
        )
    )
      throw new Error('PROJECT_EDIT_PERMISSION_REQUIRED')
    const projectId = record.spec.projectId
    let dispatching = false
    try {
      record.strategy = strategy
      record.phase = 'uploading'
      record.lastError = null
      delete record.lastHttpStatus
      engine.save(record)
      await onProgress?.(record)
      if (strategy === 'direct' && record.spec.format) throw new Error('BENCHMARK_MULTIPART_REQUIRED')
      if (strategy === 'direct' && !record.remoteId) {
        if (source.size > 512 * 1024) throw new Error('DIRECT_UPLOAD_LIMIT_EXCEEDED')
        const bytes = await source.read(0, source.size)
        if (createHash('sha256').update(bytes).digest('hex') !== record.spec.sha256)
          throw new Error('UPLOAD_SOURCE_CHANGED')
        const form = new FormData()
        form.append('file', new Blob([Buffer.from(bytes)]), record.spec.name)
        form.append('format', record.spec.format ?? record.spec.trainingFormat ?? 'alpaca-sft-v1')
        dispatching = true
        record.dataset = dataset(
          await engine.client.publishDataset({ projectId }, { form, signal }),
          record.spec,
        )
        record.transferredBytes = source.size
        record.phase = record.dataset.state === 'ready' ? 'ready' : 'verifying'
        engine.save(record)
        return record
      }
      if (!record.remoteId) {
        record.phase = 'submitting'
        engine.save(record)
        dispatching = true
        const created = object(
          await engine.client.startUpload(
            { projectId },
            {
              key: record.id,
              body: {
                name: record.spec.name,
                size: source.size,
                sha256: record.spec.sha256,
                format: record.spec.format ?? record.spec.trainingFormat ?? 'alpaca-sft-v1',
                ...(record.spec.purpose && !record.spec.requestEncoding
                  ? { purpose: record.spec.purpose }
                  : {}),
              },
              signal,
            },
          ),
        )
        record.remoteId = uuid(created.upload_id)
        record.phase = 'uploading'
        engine.save(record)
      }
      dispatching = false
      const upload = { projectId, uploadId: record.remoteId }
      const status = object(await engine.client.datasets.upload(upload, signal))
      checkSession(record, status)
      if (status.state === 'ready') {
        record.dataset = dataset(status.dataset, record.spec)
        record.phase = 'ready'
        record.transferredBytes = source.size
        if (record.spec.format && record.dataset.format !== record.spec.format)
          throw new Error('BENCHMARK_DATASET_FORMAT_MISMATCH')
        engine.save(record)
        return record
      }
      if (['expired', 'invalid', 'verify_unavailable'].includes(String(status.state)))
        throw new Error('UPLOAD_SESSION_NOT_USABLE')
      if (status.state === 'verifying') {
        record.phase = 'verifying'
        engine.save(record)
        return record
      }
      if (status.state !== 'uploading') throw new Error('UPLOAD_STATE_UNKNOWN')
      const partBytes = Number(status.part_bytes)
      const count = Number(status.part_count)
      if (
        !Number.isSafeInteger(partBytes) ||
        partBytes < 1 ||
        partBytes > 64 * 1024 * 1024 ||
        !Number.isSafeInteger(count) ||
        count !== Math.ceil(source.size / partBytes)
      )
        throw new Error('UPLOAD_LAYOUT_REFUSED')
      const hash = createHash('sha256')
      for (let number = 1; number <= count; number++) {
        signal.throwIfAborted()
        const offset = (number - 1) * partBytes
        const size = Math.min(partBytes, source.size - offset)
        const bytes = await source.read(offset, size)
        if (bytes.length !== size) throw new Error('UPLOAD_SOURCE_CHANGED')
        hash.update(bytes)
        // Short-lived signed URLs stay inside the approved backend invocation, never tool output/store.
        const part = object(await engine.client.signParts(upload, { body: { parts: [number] }, signal }))
        if (
          uuid(part.upload_id) !== record.remoteId ||
          !Array.isArray(part.uploaded_parts) ||
          !Array.isArray(part.links)
        )
          throw new Error('UPLOAD_PART_CONTRACT_MISMATCH')
        const already = part.uploaded_parts.includes(number)
        if (!already) {
          const raw = part.links.map(object).find((link) => link.number === number)
          if (!raw || typeof raw.url !== 'string' || !raw.headers || typeof raw.headers !== 'object')
            throw new Error('UPLOAD_PART_CONTRACT_MISMATCH')
          const headers = object(raw.headers)
          if (Object.values(headers).some((value) => typeof value !== 'string'))
            throw new Error('UPLOAD_PART_CONTRACT_MISMATCH')
          await putPart({ url: raw.url, headers: headers as Record<string, string> }, bytes, signal, fetcher)
        }
        record.transferredBytes = offset + size
        record.phase = 'uploading'
        engine.save(record)
        await onProgress?.(record)
      }
      if (hash.digest('hex') !== record.spec.sha256) throw new Error('UPLOAD_SOURCE_CHANGED')
      dispatching = true
      const finished = object(await engine.client.finishUpload(upload, { signal }))
      checkSession(record, finished)
      if (
        !['ready', 'verifying', 'invalid', 'verify_unavailable', 'expired'].includes(String(finished.state))
      )
        throw new Error('UPLOAD_STATE_UNKNOWN')
      record.phase = String(finished.state)
      record.lastError = uploadValidationError(finished)
      if (finished.dataset) record.dataset = dataset(finished.dataset, record.spec)
      if (record.spec.format && record.dataset && record.dataset.format !== record.spec.format)
        throw new Error('BENCHMARK_DATASET_FORMAT_MISMATCH')
      engine.save(record)
    } catch (error) {
      record.phase =
        dispatching &&
        (!record.remoteId || strategy === 'direct') &&
        (!isRequestError(error) || error.outcome === 'unknown')
          ? 'unknown'
          : 'paused'
      if (isRequestError(error) && error.status !== undefined) record.lastHttpStatus = error.status
      if (!record.remoteId && isRequestError(error) && error.outcome === 'rejected') record.phase = 'rejected'
      record.lastError = signal.aborted
        ? 'UPLOAD_PAUSED'
        : error instanceof Error && /^[A-Z_]{1,80}$/.test(error.message)
          ? error.message
          : 'UPLOAD_PAUSED'
      // Shutdown revokes the store. The durable pre-dispatch record is recovered on startup.
      try {
        engine.save(record)
      } catch {
        /* Do not claim cleanup or success after revocation. */
      }
    }
    return record
  })
}
function checkSession(record: UploadRecord, value: Record<string, unknown>) {
  if (
    uuid(value.upload_id) !== record.remoteId ||
    Number(value.size) !== record.spec.size ||
    value.name !== record.spec.name
  )
    throw new Error('UPLOAD_SESSION_MISMATCH')
}
export async function observeUpload(engine: TrainingEngine, record: UploadRecord, signal: AbortSignal) {
  if (!record.remoteId) return record
  const status = object(
    await engine.client.datasets.upload(
      { projectId: record.spec.projectId, uploadId: record.remoteId },
      signal,
    ),
  )
  checkSession(record, status)
  if (
    !['uploading', 'verifying', 'ready', 'expired', 'verify_unavailable', 'invalid'].includes(
      String(status.state),
    )
  )
    throw new Error('UPLOAD_STATE_UNKNOWN')
  // An open remote session is not evidence of an active local transfer. Also repair
  // older records whose paused error was previously overwritten by this observer.
  const stopped = ['paused', 'unknown'].includes(record.phase) || Boolean(record.lastError)
  record.phase =
    status.state === 'uploading' && stopped
      ? record.phase === 'unknown'
        ? 'unknown'
        : 'paused'
      : String(status.state)
  record.updatedAt = now()
  if (status.dataset) record.dataset = dataset(status.dataset, record.spec)
  if (record.phase === 'ready') record.transferredBytes = record.spec.size
  if (['ready', 'verifying', 'invalid', 'verify_unavailable'].includes(record.phase))
    record.lastError = uploadValidationError(status)
  if (record.spec.format && record.dataset && record.dataset.format !== record.spec.format) {
    record.phase = 'invalid'
    record.lastError = 'BENCHMARK_DATASET_FORMAT_MISMATCH'
  }
  engine.save(record)
  return record
}

function uploadValidationError(status: Record<string, unknown>): string | null {
  if (status.state === 'verify_unavailable') return 'DATASET_VERIFICATION_UNAVAILABLE'
  if (status.state !== 'invalid') return null
  const error = object(status.error)
  return error.code === 'invalid_dataset' &&
    error.message === '\u8bf7\u9009\u62e9\u6709\u6548\u7684\u6570\u636e\u7528\u9014\u3002'
    ? 'DATASET_PURPOSE_INVALID'
    : 'DATASET_VALIDATION_FAILED'
}
