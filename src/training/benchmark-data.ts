import { validCaseFields } from '../contracts/file-check.js'
import { createHash } from 'node:crypto'
import type { UploadSpec } from './contracts.js'
import { hashSource, type FileSource } from './upload.js'

const limit = 32 * 1024 * 1024
const fail = () => {
  throw new Error('BENCHMARK_CASES_INVALID')
}
/** Deterministic, bounded conversion. Neither source bytes nor answers enter durable records or tool output. */
export async function benchmarkSource(
  source: FileSource,
  inputFormat: 'alpaca-sft-v1' | 'benchmark-cases-v1',
  signal: AbortSignal,
  encoding: 'project-cases-v1' | 'legacy-nested-v1' = 'project-cases-v1',
) {
  const byteLimit = encoding === 'legacy-nested-v1' ? limit : 64 * 1024 * 1024,
    caseLimit = encoding === 'legacy-nested-v1' ? 100000 : 50000
  if (source.size < 1 || source.size > byteLimit)
    throw new Error(
      encoding === 'legacy-nested-v1'
        ? 'BENCHMARK_CONVERSION_LIMIT_32_MIB'
        : 'BENCHMARK_CONVERSION_LIMIT_64_MIB',
    )
  signal.throwIfAborted()
  const bytes = await source.read(0, source.size)
  if (bytes.byteLength !== source.size) throw new Error('UPLOAD_SOURCE_CHANGED')
  let rows: unknown[]
  try {
    const text = new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
      .trim()
    rows = text.startsWith('[')
      ? JSON.parse(text)
      : text
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => JSON.parse(line))
  } catch {
    return fail()
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > caseLimit) return fail()
  const ids = new Set<string>()
  const lines = rows.map((raw, index) => {
    signal.throwIfAborted()
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail()
    const row = raw as Record<string, unknown>
    let item: Record<string, unknown>
    if (inputFormat === 'alpaca-sft-v1') {
      if (
        typeof row.instruction !== 'string' ||
        !row.instruction.trim() ||
        typeof row.output !== 'string' ||
        !row.output.trim() ||
        (row.input !== undefined && typeof row.input !== 'string')
      )
        return fail()
      const prompt = row.instruction + (row.input ? `\n\n${row.input}` : '')
      item = {
        caseId: `case-${index + 1}-${createHash('sha256')
          .update(JSON.stringify([prompt, row.output]))
          .digest('hex')
          .slice(0, 16)}`,
        ...(encoding === 'legacy-nested-v1'
          ? { input: { prompt }, reference: { answer: row.output } }
          : { prompt, answer: row.output }),
      }
    } else {
      const prompt =
        encoding === 'legacy-nested-v1'
          ? (row.input as Record<string, unknown> | undefined)?.prompt
          : row.prompt
      const answer =
        encoding === 'legacy-nested-v1'
          ? (row.reference as Record<string, unknown> | undefined)?.answer
          : row.answer
      if (!validCaseFields(row.caseId, prompt, answer, encoding === 'legacy-nested-v1')) return fail()
      item =
        encoding === 'legacy-nested-v1'
          ? { caseId: row.caseId, input: { prompt }, reference: { answer } }
          : { caseId: row.caseId, prompt, answer }
    }
    if (
      inputFormat === 'alpaca-sft-v1' &&
      encoding === 'project-cases-v1' &&
      (String(item.prompt).length > 16000 || String(item.answer).length > 4000)
    )
      return fail()
    if (ids.has(String(item.caseId))) return fail()
    ids.add(String(item.caseId))
    return JSON.stringify(item)
  })
  const output = Buffer.from(lines.join('\n') + '\n')
  if (output.length > byteLimit)
    throw new Error(
      encoding === 'legacy-nested-v1'
        ? 'BENCHMARK_CONVERSION_LIMIT_32_MIB'
        : 'BENCHMARK_CONVERSION_LIMIT_64_MIB',
    )
  const file: FileSource = {
    name: `${source.name.replace(/\.jsonl?$/i, '').slice(0, 200)}.benchmark.jsonl`,
    size: output.length,
    async read(offset, size) {
      signal.throwIfAborted()
      return output.subarray(offset, offset + size)
    },
  }
  return {
    file,
    conversion: {
      encoding,
      inputFormat,
      sourceSize: source.size,
      sourceSha256: createHash('sha256').update(bytes).digest('hex'),
      samples: rows.length,
    },
  }
}
export async function restoreBenchmarkSource(
  source: FileSource,
  spec: UploadSpec,
  signal: AbortSignal,
): Promise<FileSource> {
  if (!spec.format) return source
  if (
    !spec.conversion ||
    source.size !== spec.conversion.sourceSize ||
    (await hashSource(source, signal)) !== spec.conversion.sourceSha256
  )
    throw new Error('UPLOAD_SOURCE_CHANGED')
  const converted = await benchmarkSource(
    source,
    spec.conversion.inputFormat,
    signal,
    spec.conversion.encoding ?? 'legacy-nested-v1',
  )
  if (converted.conversion.samples !== spec.conversion.samples) throw new Error('UPLOAD_SOURCE_CHANGED')
  return converted.file
}
