import { object } from '../contracts/queries.js'
import { IntegrationError } from '../adapters/public-api.js'

const fields = ['historical','eventId', 'recordedAt', 'code', 'step', 'source', 'traceId', 'requestId', 'httpStatus', 'observedAt',
  'podUid','shardId','exitCode','nextAction','evidenceState','retryAction','retryAfterSeconds','errorNumber', 'causeErrorNumber', 'causeCode', 'workloadId', 'workloadType', 'operationId', 'stage', 'category', 'retryable', 'message']
export const redact = (text: string) => text.replace(/https?:\/\/[^\s"<>]+/gi, '[url redacted]').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
  .replace(/((?:token|api[_-]?key|password|secret|authorization|q-signature)\s*[=:]\s*)[^\s,;]+/gi, '$1[redacted]')
/** Retained evidence only; the platform enforces each event's original read scope. No raw errors or payloads. */
export function failureEvents(value: unknown, projectId: string) {
  const data = object(value)
  if (data.projectId !== projectId || !Array.isArray(data.items) || data.items.length > 200 ||
    data.nextCursor !== null && (!Number.isSafeInteger(data.nextCursor) || Number(data.nextCursor) < 1))
    throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
  return { projectId, items: data.items.map(raw => {
    const event = object(raw)
    if (event.projectId !== undefined && event.projectId !== projectId) throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return Object.fromEntries(fields.filter(key => key in event).map(key => {
      const item = event[key]
      if (typeof item === 'string') return [key, redact(item).slice(0, 2048)]
      if (item === null || typeof item === 'boolean' || typeof item === 'number' && Number.isFinite(item)) return [key, item]
      throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    }))
  }), nextCursor: data.nextCursor }
}
