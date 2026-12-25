import { redact } from '../queries/failures.js'

export function platformWarnings(value: unknown) {
  if (!Array.isArray(value)) return undefined
  return value.slice(0, 16).flatMap((w) => {
    if (
      !w ||
      typeof w.code !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(w.code) ||
      typeof w.message !== 'string'
    )
      return []
    const metrics = Object.fromEntries(
      ['steps', 'finalLoss'].filter((k) => Number.isFinite(w.metrics?.[k])).map((k) => [k, w.metrics[k]]),
    )
    return [
      {
        code: w.code,
        message: redact(w.message).slice(0, 1024),
        ...(['info', 'warning', 'error'].includes(w.severity) ? { severity: w.severity } : {}),
        ...(Object.keys(metrics).length ? { metrics } : {}),
      },
    ]
  })
}

export function thinkingDiagnostics(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const d = value as Record<string, unknown>
  const counts = Object.fromEntries(
    ['thinkingStrippedCases', 'incompleteThinkingCases', 'stopTruncatedThinkingCases', 'lengthLimitedCases']
      .filter((k) => Number.isSafeInteger(d[k]) && Number(d[k]) >= 0)
      .map((k) => [k, d[k]]),
  )
  const warnings = platformWarnings(d.warnings)
  return { thinkingDiagnostics: { ...counts, ...(warnings ? { warnings } : {}) } }
}
