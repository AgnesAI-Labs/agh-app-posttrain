import { object } from '../contracts/queries.js'
import { IntegrationError } from '../adapters/public-api.js'

// Preserve platform evidence. A decoded cause never changes the allowed retry action.
const errorMeanings = new Map<number, string>([
  [4409, 'invalid_gpu_count'],
  [4410, 'invalid_gpu_model'],
  [4411, 'training_site_unavailable'],
  [4412, 'gpu_count_unavailable'],
  [4413, 'gpu_model_mismatch'],
  [5607, 'gpu_model_unavailable'],
  [5522, 'deployment_expired'],
])
export function diagnosticEvidence(fields: Record<string, unknown>) {
  const meaning = (n: unknown) => (typeof n === 'number' ? errorMeanings.get(n) : undefined)
  const errorMeaning = meaning(fields.errorNumber)
  const causeMeaning = meaning(fields.causeErrorNumber)
  return { ...fields, ...(errorMeaning && { errorMeaning }), ...(causeMeaning && { causeMeaning }) }
}

const fields = [
  'historical',
  'eventId',
  'recordedAt',
  'code',
  'step',
  'source',
  'traceId',
  'requestId',
  'httpStatus',
  'observedAt',
  'podUid',
  'shardId',
  'failedStage',
  'executorStage',
  'errorType',
  'attempts',
  'exitCode',
  'nextAction',
  'evidenceState',
  'retryAction',
  'retryAfterSeconds',
  'errorNumber',
  'causeErrorNumber',
  'causeCode',
  'workloadId',
  'workloadType',
  'operationId',
  'stage',
  'category',
  'retryable',
  'message',
]
export const redact = (text: string) =>
  text
    .replace(/https?:\/\/[^\s"<>]+/gi, '[url redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(
      /((?:token|api[_-]?key|password|secret|authorization|q-signature)\s*[=:]\s*)[^\s,;]+/gi,
      '$1[redacted]',
    )
/** Retained evidence only; the platform enforces each event's original read scope. No raw errors or payloads. */
export function failureEvents(value: unknown, projectId: string) {
  const data = object(value)
  if (
    data.projectId !== projectId ||
    !Array.isArray(data.items) ||
    data.items.length > 200 ||
    (data.nextCursor !== null && (!Number.isSafeInteger(data.nextCursor) || Number(data.nextCursor) < 1))
  )
    throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
  return {
    projectId,
    items: data.items.map((raw) => {
      const event = object(raw)
      if (event.projectId !== undefined && event.projectId !== projectId)
        throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
      return diagnosticEvidence(
        Object.fromEntries(
          fields
            .filter((key) => key in event)
            .map((key) => {
              const item = event[key]
              if (typeof item === 'string') return [key, redact(item).slice(0, 2048)]
              if (
                item === null ||
                typeof item === 'boolean' ||
                (typeof item === 'number' && Number.isFinite(item))
              )
                return [key, item]
              throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
            }),
        ),
      )
    }),
    nextCursor: data.nextCursor,
  }
}
