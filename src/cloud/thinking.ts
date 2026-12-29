import type { CloudInput } from './contracts.js'
import { redact } from '../queries/failures.js'

export function deploymentThinking(data: Record<string, unknown>) {
  return Object.fromEntries(
    [
      'thinkingControlSupported',
      'defaultThinkingEnabled',
      'preserveThinkingSupported',
      'defaultPreserveThinking',
    ]
      .filter((key) => typeof data[key] === 'boolean')
      .map((key) => [key, data[key]]),
  )
}

function resolveFlag(flag?: boolean, nested?: boolean) {
  if (flag !== undefined && nested !== undefined && flag !== nested) throw Error('THINKING_CONFLICT')
  return flag ?? nested
}

// Canonicalize before fingerprinting. Only the two top-level flags reach the chat API.
export function normalizeChat(input: Extract<CloudInput, { operation: 'chat' }>) {
  const { chat_template_kwargs: kwargs, ...rest } = input
  const enabled = resolveFlag(input.enableThinking, kwargs?.enable_thinking)
  const preserve = resolveFlag(input.preserveThinking, kwargs?.preserve_thinking)
  if (input.disableThinking && enabled === true) throw Error('THINKING_CONFLICT')
  return {
    ...rest,
    ...(enabled !== undefined && { enableThinking: enabled }),
    ...(preserve !== undefined && { preserveThinking: preserve }),
  }
}

export function checkThinking(input: CloudInput, service: Record<string, unknown>) {
  const enabled = input.disableThinking ? false : input.enableThinking
  if (enabled !== undefined && service.thinkingControlSupported === false) throw Error('THINKING_UNSUPPORTED')
  if (
    input.preserveThinking !== undefined &&
    (service.preserveThinkingSupported !== true || (enabled ?? service.defaultThinkingEnabled) !== true)
  )
    throw Error('PRESERVE_THINKING_UNSUPPORTED')
}

// Extract only a leading template block. Never count the same trace twice or
// consume the answer's display budget with a long inline trace.
export function chatReply(message: Record<string, unknown>, finish: unknown) {
  const content = typeof message.content === 'string' ? message.content : undefined
  const inline = content?.match(/^\s*<think>([\s\S]*?)(?:<\/think>\s*|$)/)
  const reply = inline ? content?.slice(inline[0].length) : content
  const trace = typeof message.reasoning_content === 'string' ? message.reasoning_content : inline?.[1]
  return {
    ...(reply !== undefined && { reply: redact(reply).slice(0, 8192) }),
    replyTruncated: finish === 'length' || (reply?.length ?? 0) > 8192,
    ...(trace && { reasoning_content: redact(trace).slice(0, 32000) }),
    ...(trace && trace.length > 32000 && { reasoningTruncated: true }),
  }
}
