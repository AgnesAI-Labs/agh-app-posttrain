import { incompatiblePolicy } from '../contracts/thinking-policy.js'
import { required } from '../contracts/required.js'
import type { OperationContext as ToolContext } from '../operations/context.js'
import type { ToolResult } from '@agnes/plugin-runtime'
import { defineOperation as defineTool } from '../operations/context.js'
import { hasPlacement, validatePlacement } from '../contracts/placement.js'
import { trainingAxes, recipeMatchesAxes } from '../contracts/training-requirements.js'
import { validateTrainingOptions } from '../contracts/training-options.js'
import { Type } from '@sinclair/typebox'
import { PlanInput, PENDING, type Candidate, type Plan } from './contracts.js'
import { PlanValidation } from './validation.js'
import { coldRecipe, readBatch, readFailure } from '../queries/read-batch.js'
import { begin, confirmValidated, derive, keyFor, read, save } from './state.js'
import type { PresentWorkbench } from '../workbench.js'
import { publish } from './workbench.js'

function payload(result: ToolResult): Record<string, unknown> {
  if (result.isError) throw new Error('MCP_QUERY_FAILED')
  let data = result.structured
  if (data === undefined)
    data = JSON.parse(
      result.content
        .filter((item) => item.type === 'text')
        .map((item) => item.text)
        .join('\n'),
    )
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('MCP_CONTRACT_MISMATCH')
  return data as Record<string, unknown>
}
async function query(context: ToolContext, tool: string, args = {}) {
  context.signal.throwIfAborted()
  // The read-only facade reaches the profile-owned public MCP client through a supported tool boundary.
  return payload(
    await context.tools.invoke('posttrain_project_read', { query: tool, args }, { signal: context.signal }),
  )
}
function catalog(
  value: Record<string, unknown>,
  kind: 'projects' | 'models' | 'datasets',
  selected: string | null,
) {
  if (!Array.isArray(value.items)) throw new Error('MCP_CONTRACT_MISMATCH')
  const items: Candidate[] = value.items.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object') throw new Error('MCP_CONTRACT_MISMATCH')
    const row = raw as Record<string, unknown>
    const id = row[kind === 'projects' ? 'projectId' : 'id']
    if (
      typeof id !== 'string' ||
      !/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(id) ||
      typeof row.name !== 'string'
    )
      throw new Error('MCP_CONTRACT_MISMATCH')
    const result: Candidate = { id: id.toLowerCase(), name: row.name.slice(0, 128) }
    if (kind === 'projects') result.role = typeof row.role === 'string' ? row.role.slice(0, 64) : 'unknown'
    if (kind === 'models')
      result.ready_at =
        typeof row.ready_at === 'string' && Number.isFinite(Date.parse(row.ready_at))
          ? row.ready_at.slice(0, 64)
          : null
    if (kind === 'datasets') {
      result.state = typeof row.state === 'string' ? row.state.slice(0, 64) : 'unknown'
      result.can_train = row.can_train === true
      result.samples = typeof row.samples === 'number' && Number.isFinite(row.samples) ? row.samples : 0
      result.format = typeof row.format === 'string' ? row.format.slice(0, 64) : 'unknown'
    }
    return result
  })
  const rows = items.slice(0, 40)
  const chosen = items.find((item) => item.id === selected)
  if (chosen && !rows.some((item) => item.id === selected)) rows[rows.length - 1] = chosen
  const next = value.next_page
  if (
    next !== undefined &&
    next !== null &&
    (!Number.isInteger(next) || Number(next) < 1 || Number(next) > 100000)
  )
    throw new Error('MCP_CONTRACT_MISMATCH')
  return { rows, next: typeof next === 'number' ? next : null, truncated: items.length > 40 }
}
/** Resolve only the selected version, following server cursors within a bounded read budget. */
async function selectedCatalog(
  context: ToolContext,
  tool: string,
  kind: 'models' | 'datasets',
  args: Record<string, unknown>,
  selected: string | null,
) {
  let page = Number(args.page ?? 1),
    current: ReturnType<typeof catalog> | undefined
  const visited = new Set<number>()
  for (let count = 0; count < 100; count++) {
    if (visited.has(page)) throw Error('MCP_CATALOG_CURSOR_CYCLE')
    visited.add(page)
    current = catalog(await query(context, tool, { ...args, page }), kind, selected)
    if (!selected || current.rows.some((row) => row.id === selected) || current.next === null)
      return { ...current, page, incomplete: false }
    if (visited.has(current.next)) throw Error('MCP_CATALOG_CURSOR_CYCLE')
    if (count === 99) return { ...current, page, incomplete: true }
    page = current.next
  }
  throw Error('MCP_CATALOG_UNAVAILABLE')
}
function output(plan: Plan | undefined) {
  const snapshot = plan ? (({ operation: _operation, ui: _ui, ...rest }) => rest)(plan) : undefined
  const value = snapshot
    ? {
        ...snapshot,
        pending: PENDING,
        conversationGuidance:
          '聊天只用简短自然语言询问缺失需求、说明需用户处理的阻塞或确认草案。右侧仅展示实际发生或正在执行的步骤与结果；按需给出项目、任务和输出版本标识，便于在工作台对应。不要在聊天复述操作日志或进度表，不创建自定义选择卡片。',
        next:
          snapshot.phase === 'waiting-input'
            ? '用 AGH 原生多轮对话补全 missing；调用 update 保存。不要创建选择卡片。'
            : snapshot.phase === 'draft-ready'
              ? '在对话中请用户确认规划；confirm 仅记录意向，不启动训练。'
              : snapshot.phase === 'confirmed-draft'
                ? '用户明确要求开始训练时执行 posttrain_training_prepare，然后单独申请 posttrain_training_submit 原生审批。只确认规划不能自动提交。硬预算与费用结算未接入；结构化选卡来自项目资源目录，配方及参数按已确认草案冻结。'
                : '按实际阻塞原因说明下一步。',
      }
    : {
        state: 'not-started',
        next: '仅当用户要求训练或训练规划时调用 posttrain_plan action=start；其他任务使用 posttrain_task_route 的独立入口。',
      }
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structured: value }
}
export const planReadTool = defineTool({
  name: 'posttrain_plan_read',
  description:
    'Read this conversation/lane’s saved training plan and current revision. No upstream calls or changes.',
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
    return output(read(context))
  },
})
export function createPlanTool(present?: PresentWorkbench, loginEpoch?: () => Promise<string>) {
  const validation = new PlanValidation()
  return defineTool({
    name: 'posttrain_plan',
    description:
      'Only for explicit training or training-planning requests; never a prerequisite for upload, benchmark import, deployment or evaluation. Build/update a persisted training plan from public project MCP read-only queries, and publish planning progress to the panel and associated console task space. Follow posttrain-start/posttrain-plan Skill. Use native Agent conversation to fill missing fields; no custom selection cards. Ask concise questions, confirm intent and report useful outcomes or blockers; include resource identities when needed. start is idempotent; update/refresh/confirm require current expectedRevision from posttrain_plan_read. IDs/pages must come from actual catalogs. Optional thinkingPolicy controls whether training keeps assistant thinking. Omit for base model defaults. CPT supports inherit only. Select recipeId from the current project list_training_recipes items first. Derive its trainingObjective, updateMethod and datasetFormat; validate all supplied axes and overrides against that exact recipe. Custom UI state keeps the base recipeId, not a fabricated custom identifier. Preserve the legacy method field only for old plans. confirm records intent, NEVER authorizes or submits training. Optional placement must match list_training_resources. No resource writes.',
    parameters: PlanInput,
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: true,
      replay: 'idempotent',
      requiresApproval: 'never',
    },
    async execute(input, context) {
      const scope = keyFor(context)
      const epoch = context.origin === 'visual' && loginEpoch ? await loginEpoch() : undefined
      context.signal.throwIfAborted()
      const previous = read(context)
      if (validation.take(scope, previous, input, epoch, context.workbenchTaskId)) {
        const plan = confirmValidated(
          context,
          required(previous, 'PREVIOUS_REQUIRED'),
          required(input.confirmation, 'INPUT_CONFIRMATION_REQUIRED'),
        )
        await publish(context, plan, present)
        return output(plan)
      }
      const { plan, existing } = begin(context, input)
      if (existing) return output(plan)
      await publish(context, plan, present)
      const run = async (id: string, task: () => Promise<void>) => {
        const check = required(
          plan.checks.find((item) => item.id === id),
          'MISSING_RECORD',
        )
        check.state = 'active'
        check.description = '正在调用真实 MCP 接口'
        save(context, plan)
        await publish(context, plan, present)
        try {
          await task()
          context.signal.throwIfAborted()
          check.state = 'done'
          check.description = '真实只读接口查询成功'
          check.checkedAt = new Date().toISOString()
        } catch (error) {
          context.signal.throwIfAborted()
          const failure = readFailure(id, error)
          check.state = 'error'
          check.description = coldRecipe(failure)
            ? '平台暂未返回训练配方，配置已保留。请稍后重试。'
            : '平台查询未完成，尚无法判断训练配置是否有效；请重试或检查权限。'
          check.failure = {
            query: failure.query,
            code: failure.code,
            ...(failure.status ? { status: failure.status } : {}),
          }
          plan.blockers.push(check.description)
        }
        save(context, plan)
        await publish(context, plan, present)
      }
      await run('identity', async () => {
        const [identity] = await readBatch(
          [{ name: 'check_connection', read: () => query(context, 'check_connection') }],
          context.signal,
        )
        if (
          identity.remoteHealth !== 'reachable' ||
          typeof identity.subject !== 'string' ||
          !/^[a-f0-9]{64}$/.test(identity.subject)
        )
          throw new Error('MCP_IDENTITY_INVALID')
      })
      if (!plan.blockers.length)
        await run('catalog', async () => {
          const [projectResult, models] = await readBatch(
            [
              { name: 'list_projects', read: () => query(context, 'list_projects') },
              {
                name: plan.projectId ? 'list_project_models' : 'list_base_models',
                read: () =>
                  selectedCatalog(
                    context,
                    plan.projectId ? 'list_project_models' : 'list_base_models',
                    'models',
                    { ...(plan.projectId ? { projectId: plan.projectId } : {}), page: plan.modelPage },
                    plan.modelId,
                  ),
              },
            ],
            context.signal,
          )
          const projects = catalog(projectResult, 'projects', plan.projectId)
          plan.projects = projects.rows
          plan.pages.projects = { next: null, truncated: projects.truncated }
          plan.modelPage = models.page
          if (models.incomplete) plan.blockers.push('模型目录仍有后续分页，请重新校验以继续查找所选版本')
          plan.models = models.rows
          plan.pages.models = { next: models.next, truncated: models.truncated }
        })
      if (!plan.blockers.length && plan.projectId && plan.projects.some((item) => item.id === plan.projectId))
        await run('project', async () => {
          const [inputs, recipes, datasets, resources] = await readBatch(
            [
              {
                name: 'read_training_inputs',
                read: () =>
                  query(context, 'read_training_inputs', {
                    projectId: plan.projectId,
                    ...(plan.recipeId ? { recipeId: plan.recipeId } : {}),
                  }),
              },
              {
                name: 'list_training_recipes',
                read: () => query(context, 'list_training_recipes', { projectId: plan.projectId }),
              },
              {
                name: 'list_datasets',
                read: () =>
                  selectedCatalog(
                    context,
                    'list_datasets',
                    'datasets',
                    { projectId: plan.projectId, page: plan.datasetPage },
                    plan.datasetId,
                  ),
              },
              {
                name: 'list_training_resources',
                read: () =>
                  hasPlacement(plan)
                    ? query(context, 'list_training_resources', { projectId: plan.projectId })
                    : Promise.resolve(null),
              },
            ],
            context.signal,
            context.recipeProgress,
          )
          if (resources) validatePlacement(plan, resources.items as Record<string, unknown>[])
          if (!Array.isArray(inputs.models) || !Array.isArray(inputs.datasets))
            throw Error('MCP_CONTRACT_MISMATCH')
          plan.models = plan.models.filter((row) => (inputs.models as unknown[]).includes(row.id))
          if (!Array.isArray(recipes.items)) throw Error('MCP_CONTRACT_MISMATCH')
          if (
            plan.recipeId ||
            plan.request.trainingObjective ||
            plan.request.updateMethod ||
            Object.keys(plan.trainingOptions ?? {}).length
          ) {
            const recipe = (recipes.items as Record<string, unknown>[]).find(
              (row) => row.recipeId === plan.recipeId,
            )
            if (!recipe) plan.blockers.push('所选训练配方当前不可用，请重新选择训练配方')
            else if (!recipeMatchesAxes(recipe, trainingAxes(plan.request)))
              plan.blockers.push('训练目标、参数更新方式与配方不匹配，请重新选择')
            else {
              if (typeof recipe.trainingObjective === 'string')
                plan.request.trainingObjective = recipe.trainingObjective
              if (typeof recipe.updateMethod === 'string') plan.request.updateMethod = recipe.updateMethod
              try {
                validateTrainingOptions(plan.trainingOptions ?? {}, recipe.options ?? {})
              } catch {
                plan.blockers.push('自定义训练参数不符合当前项目配方，请重新检查')
              }
            }
          }
          if (incompatiblePolicy(plan.thinkingPolicy, plan.recipeId, plan.request.trainingObjective))
            plan.blockers.push('CPT 配方仅允许继承基座模型的思考策略。')
          plan.datasetPage = datasets.page
          if (datasets.incomplete) plan.blockers.push('数据目录仍有后续分页，请重新校验以继续查找所选版本')
          plan.datasets = datasets.rows.filter((row) => (inputs.datasets as unknown[]).includes(row.id))
          const recipe = (recipes.items as Record<string, unknown>[]).find(
              (row) => row.recipeId === plan.recipeId,
            ),
            chosen = plan.datasets.find((row) => row.id === plan.datasetId)
          if (recipe?.datasetFormat && chosen && chosen.format !== recipe.datasetFormat)
            plan.blockers.push('训练数据格式与配方要求不匹配，请重新选择训练数据')
          plan.pages.datasets = { next: datasets.next, truncated: datasets.truncated }
        })
      derive(plan, input.action === 'confirm' ? input.confirmation : undefined)
      save(context, plan)
      await publish(context, plan, present)
      validation.remember(scope, plan, epoch, context.workbenchTaskId)
      return output(plan)
    },
  })
}
export const planTool = createPlanTool()
