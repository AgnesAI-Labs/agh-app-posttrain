import { platformOrigin, type Region } from './region.js'
import { apiClient } from './api/client.js'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import type { SandboxProcess } from '@agnes/extension-api'
import { object } from './contracts/queries.js'
import { writerSource } from './artifact-writer.js'
import type { RequestApi } from './training/http.js'

export interface DownloadFile {
  id: string
  name: string
  sha256: string
}
export interface Download {
  projectId: string
  jobId: string
  directory: string
  files: DownloadFile[]
  saved: number
  bytes: number
  started?: number
  finished?: number
  totalBytes?: number
  currentBytes: number
  error?: string
}
export const writerArgv = () => [process.execPath, '--input-type=module', '-e', writerSource]

// Only the authenticated platform can supply a short-lived URL. Fetch it here,
// never in the model, a shell, or the workspace process.
async function source(
  api: RequestApi,
  job: Download,
  file: DownloadFile,
  signal: AbortSignal,
  region: Region,
) {
  const receipt = object(
    await apiClient(api).artifact(
      { projectId: job.projectId, jobId: job.jobId, artifactId: file.id },
      signal,
    ),
  )
  const href = receipt.download_url ?? receipt.url
  if (
    typeof href !== 'string' ||
    receipt.artifact_id !== file.id ||
    !(Date.parse(String(receipt.expires_at)) > Date.now())
  )
    throw Error()
  const url = new URL(href)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !(url.origin === platformOrigin(region) || url.hostname.endsWith('.myqcloud.com'))
  )
    throw Error()
  return url
}

export async function transfer(
  job: Download,
  writer: SandboxProcess,
  api: RequestApi,
  cancel: AbortSignal,
  fetcher: typeof fetch,
  region: Region = 'cn',
) {
  const disconnected = new AbortController()
  const signal = AbortSignal.any([cancel, disconnected.signal, AbortSignal.timeout(2 * 60 * 60 * 1000)])
  const output = new PassThrough()
  const lines = createInterface({ input: output })[Symbol.asyncIterator]()
  const off = writer.onOutput((chunk) => {
    if (chunk.stream === 'stdout') output.write(chunk.text)
  })
  const ended = writer.exited
    .catch(() => null)
    .then((exit) => {
      output.end()
      disconnected.abort()
      return exit
    })
  let reason = 'WRITER_UNAVAILABLE'
  const expect = async (expected: string) => {
    const { value } = await lines.next()
    if (value === expected) return
    if (
      value &&
      ['EXISTS', 'DISK_FULL', 'UNSAFE_DIRECTORY', 'DIGEST_MISMATCH', 'WRITE_FAILED'].includes(value)
    )
      reason = value
    throw Error()
  }
  const interrupt = () => {
    void writer.signal('SIGTERM').catch(() => {})
  }
  signal.addEventListener('abort', interrupt, { once: true })
  try {
    signal.throwIfAborted()
    await writer.write(JSON.stringify({ directory: job.directory, files: job.files }) + '\n')
    for (const file of job.files) {
      reason = 'WRITE_FAILED'
      await expect('ready')
      signal.throwIfAborted()
      reason = 'SIGNING_FAILED'
      const url = await source(api, job, file, signal, region)
      reason = 'DOWNLOAD_FAILED'
      const response = await fetcher(url, {
        signal,
        redirect: 'error',
        credentials: 'omit',
        headers: { 'accept-encoding': 'identity' },
      })
      if (response.status !== 200 || !response.body || response.redirected) {
        await response.body?.cancel()
        throw Error()
      }
      const size = Number(response.headers.get('content-length') ?? NaN)
      job.totalBytes = Number.isSafeInteger(size) && size >= 0 ? size : undefined
      job.currentBytes = 0
      for await (const chunk of response.body) {
        signal.throwIfAborted()
        reason = 'WRITE_FAILED'
        for (let i = 0; i < chunk.length; i += 192 * 1024)
          await writer.write(Buffer.from(chunk.subarray(i, i + 192 * 1024)).toString('base64') + '\n')
        job.currentBytes += chunk.length
        job.bytes += chunk.length
        reason = 'DOWNLOAD_FAILED'
      }
      if (job.totalBytes !== undefined && job.currentBytes !== job.totalBytes) throw Error()
      signal.throwIfAborted()
      reason = 'WRITE_FAILED'
      await writer.write('.\n')
      await expect('saved')
      job.saved++
      job.currentBytes = 0
      job.totalBytes = undefined
    }
    if ((await ended)?.code !== 0) throw Error()
  } catch {
    job.error = cancel.aborted
      ? 'CANCELLED'
      : signal.aborted && !disconnected.signal.aborted
        ? 'TIMEOUT'
        : reason
  } finally {
    signal.removeEventListener('abort', interrupt)
    off()
    if (!disconnected.signal.aborted) {
      disconnected.abort()
      interrupt()
      await Promise.race([ended, delay(1500, undefined, { ref: false })])
    }
    await writer.close().catch(() => {})
    job.finished = Date.now()
  }
}
