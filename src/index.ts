import { isAbsolute, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type Context, defineAgnesPlugin, defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import type {} from '@agnes/resource-control-runtime'
import { frameworkStatus } from './providers.js'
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
import { workspaceState,hashValue } from './operations/workspace.js'
export { planTool, planReadTool } from './planning/tool.js'
export { mcpSetupTool } from './mcp-setup.js'
export { mcpDefinitions } from './mcp-definitions.js'
// Build-owned immutable skill text; runtime module locations are not package resource paths.
declare const POSTTRAIN_SKILLS: readonly { name: string; description: string; body: string }[]
const schema = { type: 'object', properties: {}, additionalProperties: false } as const
export const statusTool = defineTool({
  name: 'posttrain_framework_status',
  description: 'Read local post-training framework readiness. Does not prove MCP or upstream availability.',
  parameters: Type.Object({}, { additionalProperties: false }),
  meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: false,
    replay: 'safe', requiresApproval: 'never' },
  async execute(_input, context) {
    context.signal.throwIfAborted()
    const result = frameworkStatus()
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structured: result }
  },
})
export const main = defineAgnesPlugin({
  apply(ctx: Context, config: { credentialDirectory?: string } = {}) {
    if (config.credentialDirectory && !isAbsolute(config.credentialDirectory)) throw new Error('CREDENTIAL_DIRECTORY_MUST_BE_ABSOLUTE')
    // This admin-owned locator contains no token. Never mutate immutable package snapshots.
    const credentialRoot = config.credentialDirectory ? pathToFileURL(resolve(config.credentialDirectory) + '/') : new URL('../', import.meta.url)
    const resource = ctx.profileRuntime.register({
      id: 'posttrainworker', configSchema: schema, defaultConfig: {},
      start: init => startTrainingRuntime(init, credentialRoot),
      async check(runtime) { return { ready: true, knownRecords: runtime.training.list().length + runtime.cloud.list().length } },
    })
    const getRuntime = () => resource.get()
    ctx.tools.register(statusTool)
    ctx.tools.register(taskRouteTool)
    ctx.tools.register(createMcpSetupTool(credentialRoot))

    const present: PresentWorkbench = async (context, facts) => {
      let full = { ...facts, benchmarks: evalRecords(context) }
      try {
        const runtime = await getRuntime(); const scope = keyFor(context)
        full = { ...full,
          executions: [...runtime.training.list(scope), ...(facts.executions ?? [])],
          cloud: [...runtime.cloud.list(scope), ...(facts.cloud ?? [])] }
      } catch { context.signal.throwIfAborted() }
      return publishWorkbench(context, full)
    }

    ctx.tools.register(defineTool({ name: 'posttrain_workbench', description: 'Refresh this conversation/lane’s plugin-owned workbench records and retire known legacy UI surfaces. Never calls ui_render/ui_update, opens no generic card and performs no remote business writes. The native panel reads authoritative snapshots with session-owner authorization.',
      parameters: Type.Object({ reopen: Type.Optional(Type.Boolean()) }, { additionalProperties: false }),
      meta: { isReadOnly: false, isDestructive: false, isConcurrencySafe: false, isOpenWorld: false, isPresentational: true, requiresUser: true, replay: 'idempotent', requiresApproval: 'never' },
      async execute(input, context) {
        const runtime = await getRuntime(); const scope = keyFor(context)
        const ready = await publishWorkbench(context, { executions: runtime.training.list(scope), cloud: runtime.cloud.list(scope), benchmarks: evalRecords(context) }, input.reopen)
        const result = { workbench: ready ? 'ready' : 'unavailable', presentation: 'native-panel', browserAdmission: 'not-checked' }
        return { structured: result, content: [{ type: 'text', text: JSON.stringify(result) }] }
      } }))
    const operationTools = [projectReadTool(getRuntime), createPlanTool(present), planReadTool,
      ...evalBenchmarkTools(present), ...trainingTools(async () => (await getRuntime()).training, present), ...cloudTools(async () => (await getRuntime()).cloud, present)]
    for (const tool of operationTools) ctx.tools.register(tool)
    ctx.tools.register(defineOperation({ name: 'posttrain_workspace_read', description: 'Read this session/lane’s shared visual and conversational drafts, selected task and frozen operation references. Read before continuing work started in the independent console. A session association selects the same domain task space without copying or resubmission. Never executes actions.',
      parameters: Type.Object({}, {additionalProperties:false}), meta: {isReadOnly:true,isDestructive:false,isConcurrencySafe:true,isOpenWorld:false,replay:'safe',requiresApproval:'never'},
      async execute(_input, context) { const value=workspaceState(context); return {structured:value,content:[{type:'text',text:JSON.stringify(value)}]} },
    }))
    for (const service of uiServices(getRuntime, operationTools, (ticket, service) => {
      if (!service.store) throw Error('UI_STORE_REQUIRED')
      const operation: OperationContext = { store: service.store, session: ticket.session, operationScope: ticket.scope, fs: service.fs, signal: service.signal,
        timeoutMs: service.timeoutMs, approval: service.admission?.approval, origin: 'visual', workbenchTaskId: ticket.taskId,
        tools: { async invoke(name, input) {
          if (name !== 'posttrain_project_read') return {isError:true,content:[{type:'text',text:'UI_ACTION_UNAVAILABLE'}]}
          return invokeOperation(operationTools[0]!, input, operation)
        } },
      }
      return operation
    })) ctx.services.register(service)
    for (const skill of POSTTRAIN_SKILLS) ctx.skills.register({
      name: skill.name, description: skill.description,
      body: skill.body +
        '\n\n任务入口：开始或继续会话任务前用 posttrain_workspace_read 核对本会话草稿与固定执行记录。左侧独立工作台不与当前会话自动关联，勿声称会话能直接读取独立工作台的草稿；不要为左侧创建隐藏会话。先区分用途，当前会话提供 posttrain_task_route 时，必要时用它核对前置条件和停止点；旧会话未提供时按独立任务指引执行，不重复调用缺失工具。只有明确训练/规划才走 posttrain_plan；独立上传、题集导入、评测和部署不创建训练草案。用途不明先问用途；只要求登记则登记后停止。现有任务直接查询或恢复，不重新走全流程。\n\n' +
        '\n\n工作台：进度在插件原生“后训练”页签查看，不使用通用“界面”卡片。workbench=ready 仅表示后台投影已保存，不证明浏览器已采用或打开该 UI；看不到时检查应用采用，不宣称界面已打开，不用 ui_render/ui_update 另建卡片。\n\n接入：插件后端直接连接平台公网 MCP。只读查询使用 posttrain_project_read；不再安装两个本地 MCP。平台写操作必须通过本插件冻结请求和原生审批；本地题集由 posttrain_eval_import 经自身原生审批保存到后训练插件内置题库；不依赖 Eval 插件。已有任务读取原记录，不重复规划或提交。\n\n',
    })
    ctx.services.register(workbenchReadService(getRuntime))
    ctx.services.register(workbenchReadService(getRuntime,true))
    for(const service of consoleServices(async(scope,store)=>{
      if(store.get(scope)||store.get(`console-scope-used:${scope}`))return true
      if(store.scan({prefix:`ui-task:${hashValue(scope)}:`,limit:1}).rows.length)return true
      const runtime=await getRuntime()
      return runtime.training.list(scope).length>0||runtime.cloud.list(scope).length>0||evalRecords({store,operationScope:scope}).length>0
    },getRuntime))ctx.services.register(service)
    ctx.services.register({
      name: 'posttrain.framework.status', scope: 'profile', kind: 'query',
      inputSchema: schema, outputSchema: { type: 'object' }, timeoutMs: 1000, maxResultBytes: 16384,
      async handler(_input, context) { context.signal.throwIfAborted(); return frameworkStatus() },
    })
  },
})
