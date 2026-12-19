import { sampleCheck } from '../contracts/file-check.js'
import { required } from '../contracts/required.js'
import { unwrap, type Row } from './view-data.js'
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
  if (!file.size || file.size > 2 * 1024 * 1024) throw Error('请选择不超过 2 MiB 的非空文件。')
  const bytes = new Uint8Array(await file.arrayBuffer()),
    sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join(''),
    fileId = crypto.randomUUID()
  let path: string | undefined

  const samples = sampleCheck(training)
  samples.feed(bytes)
  samples.finish()
  for (let offset = 0; offset < bytes.length; offset += 256 * 1024) {
    if (!isCurrent()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    const part = bytes.subarray(offset, offset + 256 * 1024)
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
    path = result.path
    setNotice('本地文件已接收 {received} / {total} B；尚未上传平台。', {
      received: required(result.received, 'UI_RECEIPT_UNAVAILABLE'),
      total: required(result.total, 'UI_RECEIPT_UNAVAILABLE'),
    })
  }

  if (!path) throw Error('UI_RECEIPT_UNAVAILABLE')
  return { path, fileId }
}
