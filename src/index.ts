import { customCardsSupported } from './task-navigation.js'
import { artifactTools } from './artifact-tools.js'
import { replyContext } from './reply-context.js'
import { assistanceServices, assistanceTools } from './assist/entry.js'
import { experimentServices, experimentTools } from './experiments.js'
import { loginServices } from './auth/services.js'
import { loginTool, loginService } from './auth/gate.js'
import { type ToolDef, type Context, defineAgnesPlugin, defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import type {} from '@agnes/resource-control-runtime'
import { capabilityText, frameworkStatus } from './providers.js'
import { taskRouteTool } from './workflow.js'
import { createMcpSetupTool } from './mcp-setup.js'
import { projectReadTool } from './project-tools.js'
import { createPlanTool, planReadTool } from './planning/tool.js'
import { startTrainingRuntime } from './training/runtime.js'
import { trainingTools } from './training/tools.js'
import { publishWorkbench, type PresentWorkbench } from './workbench.js'
import { keyFor } from './planning/state.js'
import { evalBenchmarkTools, evalRecords } from './eval-benchmark.js'
import { cloudTools } from './cloud/tools.js'
import { workbenchReadService } from './ui/read.js'
import { uiServices } from './ui/actions.js'
import { invokeOperation, defineOperation, type OperationContext } from './operations/context.js'
import { consoleServices } from './operations/console.js'
import { workspaceState } from './operations/workspace.js'
export { planTool, planReadTool } from './planning/tool.js'
export { mcpSetupTool } from './mcp-setup.js'
export { mcpDefinitions } from './mcp-definitions.js'
// Build-owned immutable skill text; runtime module locations are not package resource paths.
declare const POSTTRAIN_WATCH_GUIDES: Readonly<Record<string, string>>
declare const POSTTRAIN_SKILLS: readonly { name: string; description: string; body: string }[]
const schema = { type: 'object', properties: {}, additionalProperties: false } as const
export const statusTool = defineTool({
  name: 'posttrain_framework_status',
  description:
    'Read the current profile’s workbench login (login.authenticated and login.epoch). Remote availability is separate. Missing tools and connection errors do not imply logout.',
  parameters: Type.Object({}, { additionalProperties: false }),
  meta: {
    isReadOnly: true,
    isDestructive: false,
    isConcurrencySafe: true,
    isOpenWorld: false,
    replay: 'safe',
    requiresApproval: 'never',
  },
  async execute(_input, context) {
    context.signal.throwIfAborted()
    const result = frameworkStatus()
    return { content: [{ type: 'text', text: capabilityText(result) }], structured: result }
  },
})
export const cardUi = { inject: [], apply() {} }

export const main = defineAgnesPlugin({
  apply(ctx: Context) {
    const customCards = customCardsSupported(ctx.self?.info?.apiVersion)
    ctx.hooks.register('context', replyContext)
    const resource = ctx.profileRuntime.register({
      id: 'posttrainworker',
      configSchema: schema,
      defaultConfig: {},
      start: (init) => startTrainingRuntime(init),
      async check(runtime) {
        return {
          ready: true,
          knownRecords: runtime.auth.status().authenticated
            ? runtime.training.list().length + runtime.cloud.list().length
            : 0,
        }
      },
    })
    const getRuntime = () => resource.get()
    ctx.hooks.register('turn_end', async ({ turn, reason }, c) => {
      if (c.replayed || c.signal.aborted) return
      const runtime = await getRuntime()
      if (!c.signal.aborted && runtime.auth.status().authenticated) runtime.monitor.turnEnded(c, turn, reason)
    })
    // Discovery changes the model request only. Keep the complete registered catalog,
    // classifiers, approval metadata and the UI operation definitions intact.
    const initial = new Set([
      'posttrain_framework_status',
      'posttrain_project_read',
      'posttrain_task_route',
      'posttrain_assist_watch',
      'posttrain_assist_status',
      'posttrain_assist_stop',
    ])
    const register = (tool: ToolDef) => {
      const meta = initial.has(tool.name)
        ? tool.meta
        : { ...tool.meta, deferLoading: true, discoveryGroup: 'posttrain' }
      ctx.tools.register({ ...tool, meta })
    }
    register(
      defineTool({
        ...statusTool,
        async execute(input, context) {
          const result = await statusTool.execute(input, context)
          const value = {
            ...(result.structured as Record<string, unknown>),
            login: (await getRuntime()).auth.status(),
          }
          return { structured: value, content: [{ type: 'text', text: capabilityText(value) }] }
        },
      }),
    )
    register(loginTool(taskRouteTool, getRuntime))
    register(createMcpSetupTool(async () => (await getRuntime()).auth.status().region))
    for (const tool of artifactTools(getRuntime)) register(loginTool(tool, getRuntime))
    for (const service of assistanceServices(getRuntime))
      ctx.services.register(service.kind === 'query' ? service : loginService(service, getRuntime))
    for (const tool of assistanceTools(getRuntime, POSTTRAIN_WATCH_GUIDES, customCards))
      register(loginTool(tool, getRuntime))
    for (const service of loginServices(getRuntime)) ctx.services.register(service)
    for (const service of experimentServices(getRuntime))
      ctx.services.register(loginService(service, getRuntime))

    const present: PresentWorkbench = async (context, facts) => {
      let full = { ...facts, benchmarks: evalRecords(context) }
      try {
        const runtime = await getRuntime()
        const scope = keyFor(context)
        full = {
          ...full,
          executions: [...runtime.training.list(scope), ...(facts.executions ?? [])],
          cloud: [...runtime.cloud.list(scope), ...(facts.cloud ?? [])],
        }
      } catch {
        context.signal.throwIfAborted()
      }
      return publishWorkbench(context, full)
    }

    register(
      loginTool(
        defineTool({
          name: 'posttrain_workbench',
          description:
            'Refresh this conversation/lane’s plugin-owned workbench records and retire known legacy UI surfaces. Never calls ui_render/ui_update, opens no generic card and performs no remote business writes. The native panel reads authoritative snapshots with session-owner authorization.',
          parameters: Type.Object({ reopen: Type.Optional(Type.Boolean()) }, { additionalProperties: false }),
          meta: {
            isReadOnly: false,
            isDestructive: false,
            isConcurrencySafe: false,
            isOpenWorld: false,
            isPresentational: true,
            requiresUser: true,
            replay: 'idempotent',
            requiresApproval: 'never',
          },
          async execute(input, context) {
            const runtime = await getRuntime()
            const scope = keyFor(context)
            const ready = await publishWorkbench(
              context,
              {
                executions: runtime.training.list(scope),
                cloud: runtime.cloud.list(scope),
                benchmarks: evalRecords(context),
              },
              input.reopen,
            )
            const result = {
              workbench: ready ? 'ready' : 'unavailable',
              presentation: 'native-panel',
              browserAdmission: 'not-checked',
            }
            return { structured: result, content: [{ type: 'text', text: JSON.stringify(result) }] }
          },
        }),
        getRuntime,
      ),
    )
    const projectRead = projectReadTool(getRuntime, POSTTRAIN_WATCH_GUIDES.charts, 'workbench')
    const cloud = () => getRuntime().then((runtime) => runtime.cloud)
    const commonOperations = [
      createPlanTool(present, async () => (await getRuntime()).auth.require().epoch),
      planReadTool,
      ...experimentTools(getRuntime),
      ...evalBenchmarkTools(present),
      ...trainingTools(async () => (await getRuntime()).training, present, customCards),
    ]
    const operationTools = [
      projectRead,
      ...commonOperations,
      ...cloudTools(cloud, present, customCards, 'workbench'),
    ]
    for (const tool of [
      projectReadTool(getRuntime, POSTTRAIN_WATCH_GUIDES.charts, 'conversation'),
      ...commonOperations,
      ...cloudTools(cloud, present, customCards, 'conversation'),
    ])
      register(loginTool(tool, getRuntime))
    register(
      loginTool(
        defineOperation({
          name: 'posttrain_workspace_read',
          description:
            'Read this session/lane’s shared visual and conversational drafts, selected task and frozen operation references. The independent workbench has its own drafts. Query the authorized project directory for existing cloud tasks; do not associate or redirect the conversation to a workbench scope. Never executes actions.',
          parameters: Type.Object({}, { additionalProperties: false }),
          meta: {
            isReadOnly: true,
            isDestructive: false,
            isConcurrencySafe: true,
            isOpenWorld: false,
            replay: 'safe',
            requiresApproval: 'never',
          },
          async execute(_input, context) {
            const value = {
              ...workspaceState(context),
              console: {
                entry: 'posttrain-workbench',
                independent: true,
                instruction:
                  'The independent workbench does not share conversation drafts. Query the authorized project directory to see cloud tasks from either entry point.',
              },
            }
            return { structured: value, content: [{ type: 'text', text: JSON.stringify(value) }] }
          },
        }),
        getRuntime,
      ),
    )
    for (const service of uiServices(getRuntime, operationTools, (ticket, service) => {
      if (!service.store) throw Error('UI_STORE_REQUIRED')
      const operation: OperationContext = {
        store: service.store,
        session: ticket.session,
        operationScope: ticket.scope,
        fs: service.fs,
        signal: service.signal,
        timeoutMs: service.timeoutMs,
        approval: service.admission?.approval,
        origin: 'visual',
        workbenchTaskId: ticket.taskId,
        tools: {
          async invoke(name, input) {
            if (name !== 'posttrain_project_read')
              return { isError: true, content: [{ type: 'text', text: 'UI_ACTION_UNAVAILABLE' }] }
            return invokeOperation(projectRead, input, operation)
          },
        },
      }
      return operation
    }))
      ctx.services.register(loginService(service, getRuntime))
    for (const skill of POSTTRAIN_SKILLS)
      ctx.skills.register({
        name: skill.name,
        description: skill.description,
        body: skill.body,
      })
    ctx.services.register(loginService(workbenchReadService(getRuntime), getRuntime))
    ctx.services.register(loginService(workbenchReadService(getRuntime, true), getRuntime))
    for (const service of consoleServices()) ctx.services.register(loginService(service, getRuntime))
    ctx.services.register({
      name: 'posttrain.framework.status',
      scope: 'profile',
      kind: 'query',
      inputSchema: schema,
      outputSchema: { type: 'object' },
      timeoutMs: 1000,
      maxResultBytes: 16384,
      async handler(_input, context) {
        context.signal.throwIfAborted()
        return frameworkStatus()
      },
    })
  },
})
