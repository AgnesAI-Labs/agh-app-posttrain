import { weightRoutes } from '../api/weight-routes.js'
import { hasControl } from '../contracts/control-characters.js'
import { RequestError, type RequestApi } from '../training/http.js'
import { estimateRoute } from '../api/estimate-route.js'
import { mcpRoutes } from './mcp-routes.js'

/** One fixed operation, argument and idempotency contract for REST and MCP. */
export function publicRoute(path: string, init: Parameters<RequestApi>[1] = {}, rest = false) {
  const [pathname, search = ''] = path.split('?')
  if (
    path.split('?').length > 2 ||
    path.includes('..') ||
    pathname.split('/').includes('.') ||
    hasControl(path, false) ||
    /[#\\ ]/.test(path)
  )
    throw new RequestError('INVALID_ROUTE', 'rejected')
  const method = init.method ?? 'GET'
  for (const route of rest ? [...mcpRoutes, estimateRoute, ...weightRoutes] : mcpRoutes) {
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
      if (!Object.hasOwn(route.query, key) || !type || (type !== 'array' && values.length !== 1))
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
    if (method === 'GET' && (init.form || init.body !== undefined))
      throw new RequestError('INVALID_ROUTE', 'rejected')
    return { route, args }
  }
  throw new RequestError('PUBLIC_MCP_ROUTE_NOT_SUPPORTED', 'rejected')
}
