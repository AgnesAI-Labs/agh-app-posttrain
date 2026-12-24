import { publicEvidence } from '../contracts/evidence.js'
import { PUBLIC_API } from '../providers.js'
import { RequestError, isRequestError, type RequestApi } from '../training/http.js'
import { publicRoute } from './public-route.js'
import { timedCall } from './read-timing.js'

// The same profile-owned, fixed origin as the public MCP client. No URL or headers from the UI.
export function workbenchRest(token: string, fetcher: typeof fetch = fetch): RequestApi {
  return async (path, init = {}) => {
    const { route } = publicRoute(path, init, true)
    const write = route.method !== 'GET' && route.operation !== 'estimateTrainingSteps'
    if (
      init.form &&
      (route.operation !== 'publishProjectDataset' ||
        init.body !== undefined ||
        [...init.form.keys()].some((k) => k !== 'file' && k !== 'format') ||
        init.form.getAll('file').length !== 1 ||
        typeof init.form.get('file') === 'string' ||
        init.form.getAll('format').length > 1)
    )
      throw new RequestError('INVALID_FORM', 'rejected')
    const headers = new Headers({ Authorization: 'Bearer ' + token, Accept: 'application/json' })
    if (route.key && init.key) headers.set('Idempotency-Key', init.key)
    if (init.body !== undefined) headers.set('Content-Type', 'application/json')
    const body = init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body))
    const signal = AbortSignal.any([AbortSignal.timeout(120000), ...(init.signal ? [init.signal] : [])])
    signal.throwIfAborted()
    return timedCall(async () => {
      let status: number | undefined
      try {
        const response = await fetcher(PUBLIC_API.baseUrl + path, {
          method: route.method,
          headers,
          body,
          signal,
          redirect: 'error',
        })
        status = response.status
        const traceId = response.headers.get('x-trace-id')
        const requestId = response.headers.get('x-request-id')
        const requestTrace = publicEvidence({
          ...(traceId ? { traceId } : {}),
          ...(requestId ? { requestId } : {}),
        })
        if (status === 204) return { acknowledged: true, requestTrace }
        const outcome = write && (response.ok || status >= 500) ? 'unknown' : 'rejected'
        const invalid = () => new RequestError('REST_RESULT_INVALID', outcome, status)
        const reader = response.body?.getReader()
        if (!reader) throw invalid()
        const chunks: Uint8Array[] = []
        let size = 0
        for (;;) {
          const part = await reader.read()
          if (part.done) break
          size += part.value.length
          if (size > 8 * 1024 * 1024) {
            await reader.cancel()
            throw new RequestError('REST_RESPONSE_TOO_LARGE', outcome, status)
          }
          chunks.push(part.value)
        }
        let value: Record<string, unknown>
        try {
          value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          throw invalid()
        }
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
        if (!response.ok) {
          const code =
            typeof value.code === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(value.code)
              ? value.code
              : 'REST_BUSINESS_ERROR'
          throw new RequestError(code, outcome, status, publicEvidence({ ...value, requestTrace }))
        }
        return Object.keys(requestTrace).length && !Object.hasOwn(value, 'requestTrace')
          ? { ...value, requestTrace }
          : value
      } catch (error) {
        if (isRequestError(error)) throw error
        throw new RequestError(
          write ? 'REST_WRITE_OUTCOME_UNKNOWN' : 'REST_READ_UNAVAILABLE',
          write ? 'unknown' : 'rejected',
          status,
        )
      }
    }, 'restMs')
  }
}
