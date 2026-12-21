import { Type, type TSchema } from '@sinclair/typebox'
import { defineOperation } from './operations/context.js'
import { capabilityText, type Provider } from './providers.js'
import { toolsFor } from './queries/project.js'

type QuerySpec = {
  provider: Provider
  description: string
  inputSchema: {
    properties: object
    required?: readonly string[]
    oneOf?: readonly { required: string[] }[]
  }
}
function readCatalog(surface: 'conversation' | 'workbench') {
  const catalog = new Map<string, QuerySpec>()
  for (const provider of ['research', 'ops'] as const) {
    for (const { name, description, inputSchema } of toolsFor(provider)) {
      if (surface === 'conversation' && name === 'list_project_tokens') continue
      // Both providers expose connection and capability checks.
      if (!catalog.has(name)) catalog.set(name, { provider, description, inputSchema })
    }
  }

  const modelParameters = Type.Object(
    {
      query: Type.String({ enum: [...catalog.keys()] }),
      args: Type.Optional(Type.Record(Type.String(), Type.Unknown(), { maxProperties: 12 })),
      describe: Type.Optional(
        Type.Boolean({
          description: 'Return just this query’s argument schema without contacting the platform.',
        }),
      ),
    },
    { additionalProperties: false },
  )

  // Validate required and allowed keys at dispatch. The query handlers still enforce
  // value constraints, ownership and response validation. Keep the large union off the wire.
  function queryBranches(name: string, { inputSchema }: QuerySpec) {
    const keys = Object.keys(inputSchema.properties)
    const branches = inputSchema.oneOf ?? [{ required: [] }]
    return branches.map((branch) => {
      const required = new Set([...(inputSchema.required ?? []), ...branch.required])
      const alternatives = new Set(branches.flatMap((item) => item.required))
      const fields: Record<string, TSchema> = {}
      for (const key of keys) {
        if (required.has(key)) fields[key] = Type.Unknown()
        else if (!alternatives.has(key)) fields[key] = Type.Optional(Type.Unknown())
      }
      const args = Type.Object(fields, { additionalProperties: false, maxProperties: 12 })
      return Type.Object(
        {
          query: Type.Literal(name),
          describe: Type.Optional(Type.Literal(false)),
          args: required.size ? args : Type.Optional(args),
        },
        { additionalProperties: false },
      )
    })
  }

  const parameters = Type.Union(
    [
      Type.Object(
        { query: modelParameters.properties.query, describe: Type.Literal(true) },
        { additionalProperties: false },
      ),
      ...Array.from(catalog, ([name, spec]) => queryBranches(name, spec)).flat(),
    ],
    { type: 'object' },
  )

  return { catalog, modelParameters, parameters }
}
const catalogs = { workbench: readCatalog('workbench'), conversation: readCatalog('conversation') }
type Reader = {
  query(provider: Provider, name: string, args: unknown, signal: AbortSignal): Promise<unknown>
}
export function projectReadTool(
  getRuntime: () => Promise<Reader>,
  chartGuide?: string,
  surface: 'conversation' | 'workbench' = 'workbench',
) {
  const { catalog, modelParameters, parameters } = catalogs[surface]
  return defineOperation({
    name: 'posttrain_project_read',
    description:
      'Read one authorized query. Consult posttrain-model for base models (list_base_models needs no project), posttrain-monitor for progress. For a training report use read_training_report with full jobId and either projectName (exact) or projectId. Resolve short IDs uniquely within that project first. For unknown fields pass query and describe=true alone, then call with valid args separately. check_connection verifies identity; capabilities is local.',
    parameters,
    modelParameters,
    meta: {
      deferLoading: false,
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: true,
      replay: 'safe',
      requiresApproval: 'never',
    },
    async execute(input, context) {
      context.signal.throwIfAborted()
      const spec = catalog.get(input.query)
      if (!spec) throw Error('UNKNOWN_TOOL')
      if (input.describe) {
        const structured = { query: input.query, description: spec.description, args: spec.inputSchema }
        return { structured, content: [{ type: 'text', text: JSON.stringify(structured) }] }
      }
      const value = await (await getRuntime()).query(
        spec.provider,
        input.query,
        input.args ?? {},
        context.signal,
      )
      const data = value as Record<string, unknown>
      const hasCharts = (item: unknown) =>
        item &&
        typeof item === 'object' &&
        'replyCharts' in item &&
        Array.isArray(item.replyCharts) &&
        item.replyCharts.length > 0
      const structured =
        chartGuide && [data, data?.observation, data?.trainer, data?.gpu].some(hasCharts)
          ? { ...data, replyGuide: chartGuide }
          : data
      return {
        ...(input.query === 'read_training_report' && structured?.code ? { isError: true } : {}),
        structured,
        content: [
          {
            type: 'text',
            text: input.query === 'capabilities' ? capabilityText(structured) : JSON.stringify(structured),
          },
        ],
      }
    },
  })
}
