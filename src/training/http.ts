import { hasControl } from '../contracts/control-characters.js'
import { IntegrationError } from '../adapters/public-api.js'

export type RequestApi = (
  path: string,
  init?: {
    method?: 'GET' | 'POST' | 'DELETE' | 'PATCH'
    body?: unknown
    key?: string
    signal?: AbortSignal
    form?: FormData
  },
) => Promise<unknown>
const requestErrorBrand = Symbol.for('@agh/posttrain-plugin/request-error/v1')
export class RequestError extends IntegrationError {
  readonly [requestErrorBrand] = true
  constructor(
    code: string,
    readonly outcome: 'rejected' | 'unknown',
    status?: number,
    readonly evidence?: Record<string, unknown>,
  ) {
    super(code, status)
  }
}
/** Profile runtimes and pinned tools can load separate copies of this class. Only our branded adapter errors certify refusal. */
export function isRequestError(error: unknown): error is RequestError {
  if (!error || typeof error !== 'object') return false
  const value = error as RequestError
  return (
    value[requestErrorBrand] === true &&
    typeof value.code === 'string' &&
    /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(value.code) &&
    (value.outcome === 'rejected' || value.outcome === 'unknown') &&
    (value.status === undefined ||
      (Number.isInteger(value.status) && value.status >= 100 && value.status <= 599))
  )
}
/** COS V5 authorization belongs to a signed part, never to the research API bearer. */
function cosAuthorization(value: string): boolean {
  if (value.length > 8192) return false
  const fields = new URLSearchParams(value)
  const names = [
    'q-sign-algorithm',
    'q-ak',
    'q-sign-time',
    'q-key-time',
    'q-header-list',
    'q-url-param-list',
    'q-signature',
  ]
  return (
    [...fields.keys()].length === names.length &&
    names.every((name) => fields.getAll(name).length === 1) &&
    fields.get('q-sign-algorithm') === 'sha1' &&
    /^[a-zA-Z0-9_-]{1,256}$/.test(fields.get('q-ak') ?? '') &&
    ['q-sign-time', 'q-key-time'].every((name) => /^\d{1,16};\d{1,16}$/.test(fields.get(name) ?? '')) &&
    ['q-header-list', 'q-url-param-list'].every((name) => /^[a-z0-9_.~%;-]*$/.test(fields.get(name) ?? '')) &&
    /^[a-f0-9]{40}$/i.test(fields.get('q-signature') ?? '')
  )
}
/** Signed COS parts never inherit API authorization and never follow redirects. */
export async function putPart(
  link: { url: string; headers: Record<string, string> },
  bytes: Uint8Array,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  let url: URL
  try {
    url = new URL(link.url)
  } catch {
    throw new IntegrationError('UPLOAD_DESTINATION_REFUSED')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== '443') ||
    !/^[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/i.test(url.hostname)
  )
    throw new IntegrationError('UPLOAD_DESTINATION_REFUSED')
  const headers: Record<string, string> = {}
  const seen = new Set<string>()
  for (const [key, value] of Object.entries(link.headers)) {
    const name = key.toLowerCase()
    const allowed =
      /^(content-type|content-md5|x-cos-[a-z0-9-]+)$/.test(name) ||
      (name === 'authorization' && cosAuthorization(value)) ||
      (name === 'content-length' && /^(0|[1-9]\d*)$/.test(value) && Number(value) === bytes.byteLength)
    if (!allowed || seen.has(name) || hasControl(value)) throw new IntegrationError('UPLOAD_HEADERS_REFUSED')
    seen.add(name)
    headers[key] = value
  }
  try {
    const response = await fetcher(url.href, {
      method: 'PUT',
      body: Buffer.from(bytes),
      headers,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error('Part failed')
    return response.headers.get('x-cos-version-id')
  } catch {
    throw new IntegrationError('UPLOAD_PART_UNCONFIRMED')
  }
}
