import { RequestError, type RequestApi } from '../training/http.js'
import { apiBase, type Region } from '../region.js'
import { publicEvidence } from '../contracts/evidence.js'
export const tokenRoute = (path: string) =>
  /^\/v1\/projects\/[a-f0-9-]{36}\/tokens(?:\/[a-f0-9-]{36})?$/.test(path)
export async function tokenRest(
  token: string,
  path: string,
  init: Parameters<RequestApi>[1] = {},
  fetcher: typeof fetch = fetch,
  region: Region = 'cn',
) {
  const method = init.method ?? 'GET',
    collection = /\/tokens$/.test(path)
  if (!tokenRoute(path) || method !== (collection ? 'GET' : 'DELETE') || init.form || init.body !== undefined)
    throw new RequestError('TOKEN_ROUTE_REFUSED', 'rejected')
  const endpoint = apiBase(region) + path
  let response: Response
  try {
    response = await fetcher(endpoint, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.key ? { 'Idempotency-Key': init.key } : {}),
      },
      signal: init.signal,
      redirect: 'error',
    })
  } catch {
    throw new RequestError(
      init.method && init.method !== 'GET' ? 'WRITE_OUTCOME_UNKNOWN' : 'REST_READ_UNAVAILABLE',
      init.method && init.method !== 'GET' ? 'unknown' : 'rejected',
    )
  }
  if (response.status === 204)
    return {
      acknowledged: true,
      ...(response.headers.get('x-request-id')
        ? { requestTrace: { requestId: response.headers.get('x-request-id') } }
        : {}),
    }
  if (Number(response.headers.get('content-length') ?? 0) > 1048576)
    throw new RequestError('REST_RESPONSE_TOO_LARGE', 'unknown')
  const text = await response.text()
  if (Buffer.byteLength(text) > 1048576) throw new RequestError('REST_RESPONSE_TOO_LARGE', 'unknown')
  let value: Record<string, unknown>
  try {
    value = JSON.parse(text)
    if (!value || typeof value !== 'object') throw Error('REST_RESULT_INVALID')
  } catch {
    throw new RequestError('REST_RESULT_INVALID', response.ok ? 'unknown' : 'rejected', response.status)
  }
  if (!response.ok)
    throw new RequestError(
      typeof value.code === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(value.code)
        ? value.code
        : 'REST_BUSINESS_ERROR',
      response.status >= 500 ? 'unknown' : 'rejected',
      response.status,
      publicEvidence({ ...value, requestId: response.headers.get('x-request-id') }),
    )
  return value
}
