import { defineOperation as defineTool } from './operations/context.js'
import { Type } from '@sinclair/typebox'
import { capabilityText } from './providers.js'
import { toolsFor } from './queries/project.js'
export function projectReadTool(getRuntime: () => Promise<{ query(provider: 'ops' | 'research', name: string, args: unknown, signal: AbortSignal): Promise<unknown> }>) {
  const names = [...new Set(['ops', 'research'].flatMap(provider => toolsFor(provider as 'ops' | 'research').map(tool => tool.name)))]
  return defineTool({ name: 'posttrain_project_read', description: 'Read the platform public MCP through the plugin-owned authenticated client. No local MCP installation. Query names are closed and read-only; this tool cannot call remote writes. Use check_connection for real identity, capabilities for local status; cloud and training writes require their separate frozen native-approved tools.',
    parameters: Type.Object({ query: Type.Union(names.map(name => Type.Literal(name))), args: Type.Optional(Type.Record(Type.String(), Type.Unknown(), { maxProperties: 12 })) }, { additionalProperties: false }),
    meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: true, replay: 'safe', requiresApproval: 'never' },
    async execute(input, context) {
      context.signal.throwIfAborted()
      const provider = ['read_capacity', 'read_lease'].includes(input.query) ? 'ops' : 'research'
      const value = await (await getRuntime()).query(provider, input.query, input.args ?? {}, context.signal)
      return { structured: value as Record<string, unknown>, content: [{ type: 'text', text: input.query === 'capabilities' ? capabilityText(value as Record<string, unknown>) : JSON.stringify(value) }] }
    } })
}
