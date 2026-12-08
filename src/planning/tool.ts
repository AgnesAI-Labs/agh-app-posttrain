import type { OperationContext as ToolContext } from '../operations/context.js'
import type { ToolResult } from '@agnes/plugin-runtime'
import { defineOperation as defineTool } from '../operations/context.js'
import { Type } from '@sinclair/typebox'
import { PlanInput, PENDING, type Candidate, type Plan } from './contracts.js'
import { begin, derive, read, save } from './state.js'
import type { PresentWorkbench } from '../workbench.js'
import { publish } from './workbench.js'

function payload(result: ToolResult): Record<string, unknown> {
  if (result.isError) throw new Error('MCP_QUERY_FAILED')
  let data = result.structured
  if (data === undefined) data = JSON.parse(result.content.filter(item => item.type === 'text').map(item => item.text).join('\n'))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('MCP_CONTRACT_MISMATCH')
  return data as Record<string, unknown>
}
async function query(context: ToolContext, provider: 'ops' | 'research', tool: string, args = {}) {
  context.signal.throwIfAborted()
  // The read-only facade reaches the profile-owned public MCP client through a supported tool boundary.
  return payload(await context.tools.invoke('posttrain_project_read', { query: tool, args }, { signal: context.signal }))
}
function catalog(value: Record<string, unknown>, kind: 'projects' | 'models' | 'datasets', selected: string | null) {
  if (!Array.isArray(value.items)) throw new Error('MCP_CONTRACT_MISMATCH')
  const items: Candidate[] = value.items.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object') throw new Error('MCP_CONTRACT_MISMATCH')
    const row = raw as Record<string, unknown>; const id = row[kind === 'projects' ? 'projectId' : 'id']
    if (typeof id !== 'string' || !/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(id) || typeof row.name !== 'string') throw new Error('MCP_CONTRACT_MISMATCH')
    const result: Candidate = { id: id.toLowerCase(), name: row.name.slice(0, 128) }
    if (kind === 'projects') result.role = typeof row.role === 'string' ? row.role.slice(0, 64) : 'unknown'
    if (kind === 'models') result.ready_at = typeof row.ready_at === 'string' && Number.isFinite(Date.parse(row.ready_at)) ? row.ready_at.slice(0, 64) : null
    if (kind === 'datasets') {
      result.state = typeof row.state === 'string' ? row.state.slice(0, 64) : 'unknown'; result.can_train = row.can_train === true
      result.samples = typeof row.samples === 'number' && Number.isFinite(row.samples) ? row.samples : 0
      result.format = typeof row.format === 'string' ? row.format.slice(0, 64) : 'unknown'
    }
    return result
  })
  const rows = items.slice(0, 40); const chosen = items.find(item => item.id === selected)
  if (chosen && !rows.some(item => item.id === selected)) rows[rows.length - 1] = chosen
  const next = value.next_page
  if (next !== undefined && next !== null && (!Number.isInteger(next) || Number(next) < 1 || Number(next) > 100000)) throw new Error('MCP_CONTRACT_MISMATCH')
  return { rows, next: typeof next === 'number' ? next : null, truncated: items.length > 40 }
}
function output(plan: Plan | undefined) {
  const snapshot = plan ? (({ operation: _operation, ui: _ui, ...rest }) => rest)(plan) : undefined
  const value = snapshot ? { ...snapshot, pending: PENDING,
    conversationGuidance: '聊天只用简短自然语言询问缺失需求、说明需用户处理的阻塞或确认草案。右侧仅展示实际发生或正在执行的步骤与结果；revision、详细 ID 和开发对接说明保留在工具记录中，不向用户展示。不要在聊天复述操作日志或进度表，不创建自定义选择卡片。',
    next: snapshot.phase === 'waiting-input' ? '用 AGH 原生多轮对话补全 missing；调用 update 保存。不要创建选择卡片。' : snapshot.phase === 'draft-ready' ? '在对话中请用户确认规划；confirm 仅记录意向，不启动训练。' : snapshot.phase === 'confirmed-draft' ? '用户明确要求开始训练时执行 posttrain_training_prepare，然后单独申请 posttrain_training_submit 原生审批。只确认规划不能自动提交。预算和自选卡仍待对接；配方及参数按已确认草案冻结。' : '以实际阻塞和待对接表为准。' }
    : { state: 'not-started', next: '仅当用户要求训练或训练规划时调用 posttrain_plan action=start；其他任务使用 posttrain_task_route 的独立入口。' }
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structured: value }
}
export const planReadTool = defineTool({
  name: 'posttrain_plan_read', description: 'Read this conversation/lane’s saved training plan and current revision. No upstream calls or changes.',
  parameters: Type.Object({}, { additionalProperties: false }),
  meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: false, replay: 'safe', requiresApproval: 'never' },
  async execute(_input, context) { context.signal.throwIfAborted(); return output(read(context)) },
})
export function createPlanTool(present?: PresentWorkbench) { return defineTool({
  name: 'posttrain_plan',
  description: 'Only for explicit training or training-planning requests; never a prerequisite for upload, benchmark import, deployment or evaluation. Build/update a persisted training plan from public project MCP read-only queries, and automatically publish planning progress ONLY to the right workbench. Follow posttrain-start/posttrain-plan Skill. Use native Agent conversation to fill missing fields; no custom selection cards. Chat only asks concise questions or confirms intent; do not repeat progress, tool logs or revisions in chat. start is idempotent; update/refresh/confirm require current expectedRevision from posttrain_plan_read. IDs/pages must come from actual catalogs. confirm records intent, NEVER authorizes or submits training. No resource writes.',
  parameters: PlanInput,
  meta: { isReadOnly: false, isDestructive: false, isConcurrencySafe: false, isOpenWorld: true, replay: 'idempotent', requiresApproval: 'never' },
  async execute(input, context) {
    const { plan, existing } = begin(context, input)
    if (existing) return output(plan)
    await publish(context, plan, present)
    const run = async (id: string, task: () => Promise<void>) => {
      const check = plan.checks.find(item => item.id === id)!
      check.state = 'active'; check.description = '正在调用真实 MCP 接口'
      save(context, plan); await publish(context, plan, present)
      try {
        await task(); context.signal.throwIfAborted()
        check.state = 'done'; check.description = '真实只读接口查询成功'; check.checkedAt = new Date().toISOString()
      } catch {
        context.signal.throwIfAborted()
        check.state = 'error'; check.description = '真实 MCP 查询失败或契约不匹配；请检查连接/授权后 refresh'
        plan.blockers.push(`${check.label}失败；未使用历史成功记录代替本次查询`)
      }
      save(context, plan); await publish(context, plan, present)
    }
    await run('identity', async () => {
      for (const provider of ['research'] as const) {
        const identity = await query(context, provider, 'check_connection')
        if (identity.remoteHealth !== 'reachable' || typeof identity.subject !== 'string' || !/^[a-f0-9]{64}$/.test(identity.subject)) throw new Error('MCP_IDENTITY_INVALID')
      }
    })
    if (!plan.blockers.length) await run('catalog', async () => {
      const projects = catalog(await query(context, 'research', 'list_projects'), 'projects', plan.projectId)
      plan.projects = projects.rows; plan.pages.projects = { next: null, truncated: projects.truncated }
      const models = catalog(await query(context, 'research', plan.projectId ? 'list_project_models' : 'list_base_models', { ...(plan.projectId ? { projectId: plan.projectId } : {}), page: plan.modelPage }), 'models', plan.modelId)
      plan.models = models.rows; plan.pages.models = { next: models.next, truncated: models.truncated }
    })
    if (!plan.blockers.length && plan.projectId && plan.projects.some(item => item.id === plan.projectId)) await run('project', async () => {
      const datasets = catalog(await query(context, 'research', 'list_datasets', { projectId: plan.projectId, page: plan.datasetPage }), 'datasets', plan.datasetId)
      plan.datasets = datasets.rows; plan.pages.datasets = { next: datasets.next, truncated: datasets.truncated }
      try {
      const capacity = await query(context, 'ops', 'read_capacity', { projectId: plan.projectId })
      if (capacity.supportedPurpose !== 'eval_run') throw new Error('MCP_CAPACITY_PURPOSE_MISMATCH')
      plan.capacity = { purpose: 'eval_run', cpuTotal: typeof capacity.cpuTotal === 'number' ? capacity.cpuTotal : null,
        gpuTotal: typeof capacity.gpuTotal === 'number' ? capacity.gpuTotal : null,
        gpuAvailability: typeof capacity.gpuAvailability === 'string' ? capacity.gpuAvailability.slice(0, 64) : 'unknown',
        observedAt: typeof capacity.observedAt === 'string' ? capacity.observedAt.slice(0, 64) : new Date().toISOString() }

      } catch { plan.capacity = null }
    })
    derive(plan, input.action === 'confirm' ? input.confirmation : undefined)
    save(context, plan); await publish(context, plan, present)
    return output(plan)
  },
}) }
export const planTool = createPlanTool()
