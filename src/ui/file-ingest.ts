import { LOCAL_FILE_MAX_BYTES, sampleCheck } from '../contracts/file-check.js'
import { unwrap, type Row } from './view-data.js'

// 48 KiB becomes 64 KiB in Base64, leaving space for metadata in AGH's 128 KiB prepared effect.
const INGEST_CHUNK_BYTES = 48 * 1024

export function fileFailure(error: unknown, stage: 'ingest' | 'prepare') {
  const code = error instanceof Error ? error.message : error
  if (stage === 'ingest' && (code === 'UI_CHUNK_INVALID' || code === 'INVALID_PARAMS'))
    return '本地文件分片被拒绝，请检查插件与 AGH 的版本兼容性。'
  switch (code) {
    case 'UI_FILE_TOO_LARGE':
      return '请选择不超过 4 MiB 的非空文件。'
    case 'CONSOLE_PICK_FILE_REQUIRED':
      return '请先选择本地文件。'
    case 'UI_FILE_READ_FAILED':
      return '无法读取文件，请重新选择。'
    case 'UI_FILE_NAME_INVALID':
      return '文件名无效，请使用不超过 180 个字符的文件名。'
    case 'UI_FILE_CHANGED':
    case 'UI_FILE_NOT_READY':
    case 'UI_FILE_INCOMPLETE':
    case 'UI_FILE_DIGEST_MISMATCH':
    case 'UI_FILE_OFFSET_CONFLICT':
      return '本地文件不完整或已变更，请重新选择文件。'
    case 'UI_LOCAL_STORAGE_FULL':
      return '本地暂存空间已满，请等待临时文件过期后重试。'
    case 'UI_INPUT_INVALID':
      return '请核对文件及必填项后重试。'
    default:
      if (stage === 'ingest') return '本地文件传输中断，尚未上传平台。请重试。'
      return '上传准备未完成，请检查项目和文件设置后重试。'
  }
}

type Ingest = {
  file: File
  workspaceId: string
  training: boolean
  isCurrent: () => boolean
  localEffect: (
    name: string,
    input: Row,
    options: { operationId: string },
    guard: () => boolean,
  ) => Promise<Row>
  setNotice: (source: string, vars: Record<string, string | number>) => void
}
export async function ingestFile({ file, training, workspaceId, isCurrent, localEffect, setNotice }: Ingest) {
  if (!file.size || file.size > LOCAL_FILE_MAX_BYTES) throw Error('请选择不超过 4 MiB 的非空文件。')
  if (!file.name || [...file.name].length > 180) throw Error('UI_FILE_NAME_INVALID')
  const bytes = new Uint8Array(
      await file.arrayBuffer().catch(() => {
        throw Error('UI_FILE_READ_FAILED')
      }),
    ),
    sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join(''),
    fileId = crypto.randomUUID()
  let path: string | undefined

  const samples = sampleCheck(training)
  samples.feed(bytes)
  samples.finish()
  for (let offset = 0; offset < bytes.length; offset += INGEST_CHUNK_BYTES) {
    if (!isCurrent()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    const part = bytes.subarray(offset, offset + INGEST_CHUNK_BYTES)
    let text = ''
    for (let n = 0; n < part.length; n += 8192) text += String.fromCharCode(...part.subarray(n, n + 8192))
    const result = unwrap(
      await localEffect(
        'posttrain.console.ingest',
        { workspaceId, fileId, name: file.name, size: file.size, sha256, offset, data: btoa(text) },
        { operationId: crypto.randomUUID() },
        isCurrent,
      ),
    )
    if (!isCurrent()) return
    if (result.error) throw Error(result.error)
    if (result.received !== offset + part.length || result.total !== bytes.length)
      throw Error('UI_RECEIPT_UNAVAILABLE')
    path = result.path
    setNotice('本地文件已接收 {received} / {total} B；尚未上传平台。', {
      received: result.received,
      total: result.total,
    })
  }

  if (!path) throw Error('UI_RECEIPT_UNAVAILABLE')
  return { path, fileId }
}
