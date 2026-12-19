import { required } from '../contracts/required.js'
import { hasControl } from '../contracts/control-characters.js'
import { publicEvidence } from '../contracts/evidence.js'
import { CallToolResultSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv'
import { PUBLIC_API, VERSION } from '../providers.js'
import { RequestError, isRequestError, type RequestApi } from '../training/http.js'
import { mcpRoutes } from './mcp-routes.js'

/** Keep the durable REST-shaped request identity; only its transport becomes the equivalent public MCP operation. */
export async function mcpArguments(path: string, init: Parameters<RequestApi>[1] = {}) {
  const [pathname, search = ''] = path.split('?')
  if (path.split('?').length > 2 || path.includes('..') || hasControl(path, false) || /[#\\ ]/.test(path))
    throw new RequestError('INVALID_ROUTE', 'rejected')
  const method = init.method ?? 'GET'
  for (const route of mcpRoutes) {
    if (route.method !== method) continue
    const keys = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1])
    const expression = route.path
      .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
      .replace(/\{\w+\}/g, '([a-zA-Z0-9_.-]+)')
    const match = new RegExp(`^${expression}$`).exec(pathname)
    if (!match) continue
    const args: Record<string, unknown> = {}
    if (keys.length) args.path = Object.fromEntries(keys.map((key, index) => [key, match[index + 1]]))
    const query: Record<string, unknown> = {},
      params = new URLSearchParams(search)
    for (const key of new Set(params.keys())) {
      const type = (route.query as Record<string, string>)[key],
        values = params.getAll(key)
      if (!type || (type !== 'array' && values.length !== 1))
        throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
      if (type === 'integer' && !/^\d+$/.test(values[0]))
        throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
      if (type === 'boolean' && !['true', 'false'].includes(values[0]))
        throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
      query[key] =
        type === 'boolean'
          ? values[0] === 'true'
          : type === 'integer'
            ? Number(values[0])
            : type === 'array'
              ? values
              : values[0]
    }
    if (Object.keys(query).length) args.query = query
    if (route.key) {
      if (!init.key || !/^[a-zA-Z0-9_-]{1,128}$/.test(init.key))
        throw new RequestError('INVALID_IDEMPOTENCY_KEY', 'rejected')
      args.idempotencyKey = init.key
    }
    if (init.form) {
      if (
        route.operation !== 'publishProjectDataset' ||
        init.body !== undefined ||
        [...init.form.keys()].some((key) => !['file', 'format'].includes(key)) ||
        init.form.getAll('file').length !== 1 ||
        init.form.getAll('format').length > 1
      )
        throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
      const file = init.form.get('file')
      if (!file || typeof file === 'string' || file.size > 512 * 1024)
        throw new RequestError('MCP_INLINE_UPLOAD_LIMIT_512_KIB', 'rejected')
      args.body = {
        fileName: file.name,
        fileBase64: Buffer.from(await file.arrayBuffer()).toString('base64'),
        format: init.form.get('format') ?? 'alpaca-sft-v1',
      }
    } else if (init.body !== undefined) args.body = init.body
    return { name: `agh.${route.operation}`, args, write: method !== 'GET' }
  }
  throw new RequestError('PUBLIC_MCP_ROUTE_NOT_SUPPORTED', 'rejected')
}
const problemCode = (data: unknown, fallback: string) => {
  if (!data || typeof data !== 'object') return fallback
  const code = (data as Record<string, unknown>).code
  return typeof code === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(code) ? code : fallback
}
/** Profile-owned lazy client. Tokens and signed links never enter catalog/status/tool output. No local MCP server. */
export function createPublicMcp(
  credential: () => string | undefined,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const lifetime = new AbortController()
  signal = AbortSignal.any([signal, lifetime.signal])
  let client: Client | undefined,
    connecting: Promise<void> | undefined,
    closed = false
  let tools = new Map<string, ReturnType<AjvJsonSchemaValidator['getValidator']>>()
  const validator = new AjvJsonSchemaValidator()
  const endpoint = PUBLIC_API.baseUrl + '/v1/mcp'
  const connect = async () => {
    if (closed || signal.aborted) throw new RequestError('MCP_CONNECTION_CLOSED', 'rejected')
    if (connecting) return connecting
    connecting = (async () => {
      const token = credential()
      if (!token || /[\r\n]/.test(token)) throw new RequestError('CREDENTIAL_REQUIRED', 'rejected')
      const current = new Client({ name: 'agh-posttrain', version: VERSION }, { capabilities: {} })
      client = current
      const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
        fetch: async (url, options = {}) => {
          if (String(url) !== endpoint || closed)
            throw new RequestError('MCP_DESTINATION_REFUSED', 'rejected')
          const value = credential()
          if (!value || /[\r\n]/.test(value)) throw new RequestError('CREDENTIAL_REQUIRED', 'rejected')
          const headers = new Headers(options.headers)
          headers.set('Authorization', `Bearer ${value}`)
          const response = await fetcher(endpoint, {
            ...options,
            headers,
            redirect: 'error',
            signal: AbortSignal.any([
              signal,
              ...(options.signal ? [options.signal] : []),
              AbortSignal.timeout(120_000),
            ]),
          })
          if (response.status === 405 && ['GET', 'DELETE'].includes(options.method ?? 'GET')) return response
          if (!response.ok) {
            await response.body?.cancel()
            throw new RequestError(
              'MCP_HTTP_ERROR',
              response.status >= 500 ? 'unknown' : 'rejected',
              response.status,
            )
          }
          if (!response.body) return response
          let bytes = 0
          return new Response(
            response.body.pipeThrough(
              new TransformStream({
                transform(chunk, controller) {
                  bytes += chunk.byteLength
                  if (bytes > 2 * 1024 * 1024) throw new Error('MCP_RESPONSE_TOO_LARGE')
                  controller.enqueue(chunk)
                },
              }),
            ),
            { status: response.status, statusText: response.statusText, headers: response.headers },
          )
        },
      })
      try {
        await current.connect(transport, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) })
        const discovered = new Map<string, ReturnType<AjvJsonSchemaValidator['getValidator']>>()
        let cursor: string | undefined,
          pages = 0
        const seen = new Set<string>()
        do {
          const page = await current.listTools(cursor ? { cursor } : {}, { signal, timeout: 20_000 })
          for (const tool of page.tools) {
            if (discovered.has(tool.name)) throw new Error('MCP_CATALOG_INVALID')
            discovered.set(tool.name, validator.getValidator(tool.inputSchema))
          }
          cursor = page.nextCursor
          if (cursor && (seen.has(cursor) || ++pages > 16)) throw new Error('MCP_CATALOG_INVALID')
          if (cursor) seen.add(cursor)
        } while (cursor)
        tools = discovered
      } catch (error) {
        await current.close().catch(() => {})
        client = undefined
        tools.clear()
        throw isRequestError(error) ? error : new RequestError('MCP_CONNECTION_UNAVAILABLE', 'rejected')
      }
    })()
    try {
      await connecting
    } catch (error) {
      connecting = undefined
      throw error
    }
  }
  const api: RequestApi = async (path, init = {}) => {
    if (closed) throw new RequestError('MCP_CONNECTION_CLOSED', 'rejected')
    init.signal?.throwIfAborted()
    signal.throwIfAborted()
    const call = await mcpArguments(path, init)
    try {
      await connect()
    } catch (error) {
      throw new RequestError(
        problemCode(error, 'MCP_CONNECTION_UNAVAILABLE'),
        'rejected',
        isRequestError(error) ? error.status : undefined,
      )
    } // A failed handshake did not dispatch the business operation.
    init.signal?.throwIfAborted()
    signal.throwIfAborted()
    const check = tools.get(call.name)
    if (!check) throw new RequestError('MCP_TOOL_NOT_AVAILABLE', 'rejected')
    if (!check(call.args).valid) throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
    let result: CallToolResult
    try {
      result = await required(client, 'CLIENT_REQUIRED').request(
        { method: 'tools/call', params: { name: call.name, arguments: call.args } },
        CallToolResultSchema,
        { signal: AbortSignal.any([signal, ...(init.signal ? [init.signal] : [])]), timeout: 120_000 },
      )
    } catch (error) {
      if (isRequestError(error))
        throw new RequestError(
          error.code,
          call.write && error.outcome === 'unknown' ? 'unknown' : 'rejected',
          error.status,
        )
      const rpcCode = (error as { code?: unknown })?.code
      if ([-32600, -32601, -32602].includes(Number(rpcCode)))
        throw new RequestError('MCP_PROTOCOL_REJECTED', 'rejected')
      throw new RequestError(
        call.write ? 'WRITE_OUTCOME_UNKNOWN' : 'MCP_READ_UNAVAILABLE',
        call.write ? 'unknown' : 'rejected',
      )
    }
    const wire = result as {
      structuredContent?: Record<string, unknown>
      content?: { type: string; text?: string }[]
      isError?: boolean
    }
    let envelope = wire.structuredContent
    if (!envelope) {
      try {
        const text = Array.isArray(wire.content)
          ? wire.content.find((item) => item.type === 'text')
          : undefined
        envelope = text?.text ? JSON.parse(text.text) : undefined
      } catch {}
    }
    if (!envelope || !Number.isInteger(envelope.status))
      throw new RequestError('MCP_RESULT_INVALID', call.write ? 'unknown' : 'rejected')
    const status = Number(envelope.status)
    if (status < 200 || status >= 300 || wire.isError)
      throw new RequestError(
        problemCode(envelope.data, problemCode(envelope, 'MCP_BUSINESS_ERROR')),
        call.write && status >= 500 ? 'unknown' : 'rejected',
        status,
        publicEvidence({
          ...(envelope.data as object),
          requestTrace: { traceId: envelope.traceId, requestId: envelope.requestId },
        }),
      )
    if (status === 204)
      return {
        acknowledged: true,
        ...(envelope.traceId || envelope.requestId
          ? { requestTrace: publicEvidence({ traceId: envelope.traceId, requestId: envelope.requestId }) }
          : {}),
      }
    if (!envelope.data || typeof envelope.data !== 'object')
      throw new RequestError('MCP_RESULT_INVALID', call.write ? 'unknown' : 'rejected', status)
    return {
      ...envelope.data,
      ...(envelope.traceId || envelope.requestId
        ? { requestTrace: publicEvidence({ traceId: envelope.traceId, requestId: envelope.requestId }) }
        : {}),
    }
  }
  return {
    api,
    status: () => ({
      transport: 'streamable-http',
      endpoint,
      connection: closed ? 'closed' : tools.size ? 'connected' : 'not-checked',
      catalogSize: tools.size,
    }),
    async close() {
      closed = true
      lifetime.abort()
      await connecting?.catch(() => {})
      await client?.close().catch(() => {})
      client = undefined
      tools.clear()
    },
  }
}
