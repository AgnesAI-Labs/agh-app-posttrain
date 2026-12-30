import { required } from './required.js'
import { hasControl } from './control-characters.js'
export const LOCAL_FILE_MAX_BYTES = 4 * 1024 * 1024

// Check the exact UTF-8 bytes being hashed. Keep only one sample in memory.
export class SampleError extends Error {
  constructor(
    readonly index: number,
    readonly issue: 'json' | 'utf8' | 'shape' | 'case' | 'duplicate' | 'empty' | 'size',
    readonly inArray = false,
  ) {
    super('INVALID_DATA_SAMPLE')
  }
}
export function validCaseFields(caseId: unknown, prompt: unknown, answer: unknown, legacy = false) {
  return (
    typeof caseId === 'string' &&
    !!caseId.trim() &&
    caseId.length <= 160 &&
    !hasControl(caseId) &&
    typeof prompt === 'string' &&
    !!prompt.trim() &&
    (legacy || prompt.length <= 16000) &&
    typeof answer === 'string' &&
    !!answer.trim() &&
    (legacy || answer.length <= 4000)
  )
}
function trainingSample(row: Record<string, unknown>) {
  if (!('messages' in row))
    return (
      typeof row.instruction === 'string' &&
      !!row.instruction.trim() &&
      typeof row.output === 'string' &&
      !!row.output.trim() &&
      (row.input === undefined || typeof row.input === 'string')
    )
  const messages = row.messages
  return (
    Array.isArray(messages) &&
    messages.every(
      (m) =>
        m &&
        typeof m === 'object' &&
        ['system', 'user', 'assistant', 'tool'].includes(m.role) &&
        typeof m.content === 'string' &&
        !!m.content.trim() &&
        (m.reasoning_content === undefined ||
          (m.role === 'assistant' && typeof m.reasoning_content === 'string')),
    ) &&
    messages.some((m) => m.role === 'user') &&
    messages.some((m) => m.role === 'assistant')
  )
}
export function sampleCheck(
  training: boolean,
  onCase?: (item: { caseId: string; prompt: string; answer: string }) => void,
) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let line = 1,
    count = 0,
    chunk = '',
    array = false,
    started = false,
    closed = false,
    quoted = false,
    escaped = false,
    depth = 0
  const ids = new Set<string>()
  function check(value: string) {
    const index = array ? count + 1 : line
    let row: Record<string, unknown>
    try {
      row = JSON.parse(value)
    } catch {
      throw new SampleError(index, 'json', array)
    }
    if (!row || typeof row !== 'object' || Array.isArray(row) || (training && !trainingSample(row)))
      throw new SampleError(index, training ? 'shape' : 'case', array)
    if (!training) {
      if (typeof row.caseId !== 'string' || !validCaseFields(row.caseId, row.prompt, row.answer))
        throw new SampleError(index, 'case', array)
      if (ids.has(row.caseId)) throw new SampleError(index, 'duplicate', array)
      ids.add(row.caseId)
      onCase?.({ caseId: row.caseId, prompt: row.prompt as string, answer: row.answer as string })
    }
    count++
  }
  function feed(bytes?: Uint8Array) {
    let text: string
    try {
      text = decoder.decode(bytes, { stream: !!bytes })
    } catch {
      throw new SampleError(line, 'utf8')
    }
    if (!started) {
      const trimmed = text.trimStart()
      line += text.slice(0, text.length - trimmed.length).split('\n').length - 1
      text = trimmed
      if (!text) return
      started = true
      if (text.startsWith('[')) {
        array = true
        text = text.slice(1)
      }
    }
    if (!array) {
      const parts = (chunk + text).split('\n')
      chunk = required(parts.pop(), 'EMPTY_SEQUENCE')
      for (const part of parts) {
        if (part.trim()) check(part)
        line++
      }
    } else {
      let start = 0
      for (let i = 0; i < text.length; i++) {
        const c = text[i]
        if (closed) {
          if (c.trim()) throw new SampleError(count + 1, 'json', true)
          continue
        }
        if (quoted) {
          if (escaped) escaped = false
          else if (c === '\\') escaped = true
          else if (c === '"') quoted = false
        } else if (c === '"') quoted = true
        else if (c === '{' || c === '[') depth++
        else if (depth === 0 && (c === ',' || c === ']')) {
          const item = chunk + text.slice(start, i)
          if (item.trim() || count || c === ',') check(item)
          chunk = ''
          start = i + 1
          closed = c === ']'
        } else if (c === '}' || c === ']') depth--
      }
      if (!closed) chunk += text.slice(start)
    }
    if (chunk.length > 64 * 1024 * 1024) throw new SampleError(array ? count + 1 : line, 'size', array)
  }
  return {
    feed,
    finish() {
      feed()
      if (array && !closed) throw new SampleError(count + 1, 'json', true)
      if (!array && chunk.trim()) check(chunk)
      if (!count) throw new SampleError(1, 'empty')
      return count
    },
  }
}
export function sampleMessage(
  error: SampleError,
  t?: (source: string, vars?: Record<string, string | number>) => string,
) {
  if (error.issue === 'empty') return '文件没有有效的数据记录。'
  if (error.issue === 'utf8') return '文件编码无效，请另存为 UTF-8。'
  const issue =
    error.issue === 'duplicate'
      ? 'caseId 重复'
      : error.issue === 'case'
        ? '请核对唯一的 caseId 和非空的 prompt、answer 字段'
        : error.issue === 'json'
          ? 'JSON 语法错误'
          : error.issue === 'size'
            ? '单条数据过大，请拆分'
            : '请核对 instruction、output 或多轮 messages。每条消息需有角色和正文，仅 assistant 可带 reasoning_content'
  if (t)
    return t(error.inArray ? '第 {index} 个数组项，{issue}。' : '第 {index} 行，{issue}。', {
      index: error.index,
      issue: t(issue),
    })
  return '第 ' + error.index + ' ' + (error.inArray ? '个数组项' : '行') + '，' + issue + '。'
}
