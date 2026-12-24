// Input is the reviewed public OpenAPI document converted to JSON, never a live endpoint.
// Only the operations admitted by the plugin and their transitive wire types are emitted.
import { readFileSync, writeFileSync } from 'node:fs'
import { mcpRoutes } from '../src/adapters/mcp-routes.ts'
import { estimateRoute } from '../src/api/estimate-route.ts'
import { tokenRoutes } from '../src/api/token-routes.ts'

const spec = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const used = new Set()
function resolve(s) {
  if (!s.$ref) return s
  if (!s.$ref.startsWith('#/components/')) throw Error('Non-local reference')
  return s.$ref
    .slice(2)
    .split('/')
    .reduce((obj, key) => obj[key], spec)
}
function type(s) {
  if (s.$ref) {
    if (s.$ref.split('/').length > 4) return type(resolve(s))
    const name = s.$ref.split('/').pop()
    if (!spec.components.schemas[name]) throw Error(name)
    used.add(name)
    return name
  }
  const result = shape(s)
  return s.nullable ? '(' + result + ') | null' : result
}
function shape(s) {
  if (s.enum) return s.enum.map((x) => JSON.stringify(x)).join(' | ')
  if (s.properties) {
    return (
      '{' +
      Object.entries(s.properties)
        .map(([key, v]) => JSON.stringify(key) + (s.required?.includes(key) ? '' : '?') + ': ' + type(v))
        .join('; ') +
      '}'
    )
  }
  if (s.allOf) return s.allOf.map((x) => '(' + type(x) + ')').join(' & ')
  if (s.oneOf || s.anyOf) return (s.oneOf ?? s.anyOf).map(type).join(' | ')
  switch (s.type) {
    case 'array':
      return 'Array<' + type(s.items) + '>'
    case 'integer':
    case 'number':
      return 'number'
    case 'boolean':
    case 'string':
      return s.type
    case 'object':
      return (
        'Record<string, ' +
        (typeof s.additionalProperties === 'object' ? type(s.additionalProperties) : 'unknown') +
        '>'
      )
    case undefined:
      return 'unknown'
    default:
      throw Error('Unsupported schema type ' + s.type)
  }
}
const requiredQuery = []
const inputs = [],
  outputs = []
for (const route of [...mcpRoutes, ...tokenRoutes, estimateRoute]) {
  const op = spec.paths[route.path]?.[route.method.toLowerCase()]
  if (op?.operationId !== route.operation) throw Error(route.operation)
  const parameters = [...(spec.paths[route.path].parameters ?? []), ...(op.parameters ?? [])].map(resolve)
  const query = new Map(parameters.filter((p) => p.in === 'query').map((p) => [p.name, p]))
  for (const [name, kind] of Object.entries(route.query)) {
    const parameter = query.get(name)
    if (!parameter || resolve(parameter.schema).type !== kind)
      throw Error(`${route.operation} invalid query parameter ${name}`)
  }
  const required = [...query.values()].filter((p) => p.required)
  if (required.some((p) => !Object.hasOwn(route.query, p.name)))
    throw Error(`${route.operation} missing required query parameter`)
  if (required.length)
    requiredQuery.push(route.operation + ': ' + required.map((p) => JSON.stringify(p.name)).join(' | '))
  const body = op.requestBody?.content?.['application/json']?.schema
  if (body) inputs.push(route.operation + ': ' + type(body))
  const results = new Set()
  for (const [status, response] of Object.entries(op.responses)) {
    if (!status.startsWith('2')) continue
    const schema = resolve(response).content?.['application/json']?.schema
    results.add(schema ? type(schema) : '{acknowledged: true}')
  }
  if (!results.size) throw Error(route.operation)
  outputs.push(route.operation + ': ' + [...results].join(' | '))
}
const types = []
for (const name of used) types.push('type ' + name + ' = ' + type(spec.components.schemas[name]))
const output = [
  '// Generated from public OpenAPI ' +
    spec.info.version +
    ' by scripts/generate-api-types.mjs. Format with Biome.',
  'export type RequiredQuery = {\n' + requiredQuery.join('\n') + '\n}',
  'export type RequestBodies = {\n' + inputs.join('\n') + '\n}',
  'export type Responses = {\n' + outputs.join('\n') + '\n}',
  ...types,
]
writeFileSync(new URL('../src/api/wire.ts', import.meta.url), output.join('\n\n') + '\n')
