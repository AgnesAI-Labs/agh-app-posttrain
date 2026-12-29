import { required } from '../contracts/required.js'
import type { OperationContext as ToolContext } from '../operations/context.js'
import { createHash, randomUUID } from 'node:crypto'
import { CHECKS, type Plan, type PlanInput } from './contracts.js'
import { trainingRequirementError } from '../contracts/training-requirements.js'

export type StateContext = Pick<ToolContext, 'store' | 'operationScope'> & {
  session?: Pick<NonNullable<ToolContext['session']>, 'key' | 'lane'>
}
export const sessionScope = (key: string, lane: string) =>
  `plan:${createHash('sha256')
    .update(JSON.stringify([key, lane]))
    .digest('hex')}`
export const bindingKey = (key: string, lane = 'main') => `console-binding:${sessionScope(key, lane)}`
export const assistBindingKey = (key: string, lane = 'main') =>
  `assist-conversation:${sessionScope(key, lane)}`
export function keyFor(context: StateContext): string {
  if (context.operationScope) return context.operationScope
  if (!context.session) throw Error('POSTTRAIN_SCOPE_REQUIRED')
  // Legacy association records are retained for history but never redirect ordinary chat operations.
  return sessionScope(context.session.key, context.session.lane)
}
export function read(context: StateContext): Plan | undefined {
  if (!context.store) throw new Error('POSTTRAIN_STORE_UNAVAILABLE')
  return context.store.get(keyFor(context)) as unknown as Plan | undefined
}
export function save(context: ToolContext, plan: Plan) {
  context.signal.throwIfAborted()
  const store = required(context.store, 'STORE_UNAVAILABLE')
  store.transaction(() => {
    const previous = read(context)
    if (previous && previous.operation !== plan.operation) throw new Error('POSTTRAIN_OPERATION_SUPERSEDED')
    plan.updatedAt = new Date().toISOString()
    plan.revision++
    store.set(keyFor(context), JSON.parse(JSON.stringify(plan)))
  })
}
export function begin(context: ToolContext, input: PlanInput): { plan: Plan; existing: boolean } {
  let existing = false
  const store = context.store
  if (!store) throw new Error('POSTTRAIN_STORE_UNAVAILABLE')
  const plan = store.transaction(() => {
    let current = read(context)
    if (input.action === 'start' && current) {
      existing = true
      return current
    }
    if (input.action !== 'start' && (!current || input.expectedRevision !== current.revision))
      throw new Error('POSTTRAIN_REVISION_CONFLICT')
    if (!current)
      current = {
        id: randomUUID(),
        revision: 0,
        operation: '',
        updatedAt: '',
        phase: 'checking',
        request: {
          goal: '',
          successCriteria: '',
          method: '',
          resourcePreference: '',
          budget: '',
          constraints: '',
        },
        projectId: null,
        modelId: null,
        datasetId: null,
        modelPage: 1,
        datasetPage: 1,
        projects: [],
        models: [],
        datasets: [],
        pages: {
          projects: { next: null, truncated: false },
          models: { next: null, truncated: false },
          datasets: { next: null, truncated: false },
        },
        checks: [],
        missing: [],
        blockers: [],
        capacity: null,
        confirmation: null,
        executionAuthorized: false,
        executionReady: false,
        resources: 'not-requested',
        ui: null,
        workbench: 'not-published',
      }
    current.operation = randomUUID()
    if (input.projectId !== undefined && input.projectId?.toLowerCase() !== current.projectId) {
      current.modelId = null
      current.datasetId = null
      current.recipeId = null
      delete current.thinkingPolicy
      delete current.recipeSourceId
      current.trainingOptions = {}
      for (const k of ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels'])
        delete (current as typeof current & Record<string, unknown>)[k]
      current.request.trainingObjective = ''
      current.request.updateMethod = ''
      current.request.method = ''
    }
    if (input.recipeId !== undefined) {
      if (input.recipeSourceId === undefined && input.recipeId !== current.recipeId)
        current.recipeSourceId = input.recipeId
      current.recipeId = input.recipeId
    }
    if (input.thinkingPolicy !== undefined) current.thinkingPolicy = input.thinkingPolicy
    if (input.recipeSourceId !== undefined) current.recipeSourceId = input.recipeSourceId
    for (const field of ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels'] as const)
      if (Object.hasOwn(input, field))
        (current as typeof current & Record<string, unknown>)[String(field)] = input[field]
    if (input.trainingOptions !== undefined) current.trainingOptions = input.trainingOptions
    if (input.action === 'refresh' && current.workbench === 'unavailable') current.ui = null
    for (const field of [
      'goal',
      'successCriteria',
      'method',
      'resourcePreference',
      'budget',
      'constraints',
      'trainingObjective',
      'updateMethod',
    ] as const)
      if (input[field] !== undefined) current.request[field] = input[field].trim()
    if (input.projectId !== undefined && input.projectId !== current.projectId) {
      current.projectId = input.projectId?.toLowerCase() ?? null
      current.datasetId = null
      current.datasetPage = 1
    }
    for (const field of ['modelId', 'datasetId'] as const)
      if (input[field] !== undefined) current[field] = input[field]?.toLowerCase() ?? null
    for (const field of ['modelPage', 'datasetPage'] as const)
      if (input[field] !== undefined) current[field] = input[field]
    current.phase = 'checking'
    current.confirmation = null
    current.blockers = []
    current.missing = []
    current.capacity = null
    current.projects = []
    current.models = []
    current.datasets = []
    current.pages = {
      projects: { next: null, truncated: false },
      models: { next: null, truncated: false },
      datasets: { next: null, truncated: false },
    }
    current.checks = CHECKS.map(([id, label]) => ({ id, label, state: 'pending', description: '尚未检查' }))
    current.updatedAt = new Date().toISOString()
    current.revision++
    store.set(keyFor(context), JSON.parse(JSON.stringify(current)))
    return current
  })
  return { plan, existing }
}
/** Confirm backend-validated intent with the same revision guard as a full check. */
export function confirmValidated(context: ToolContext, previous: Plan, confirmation: string) {
  context.signal.throwIfAborted()
  return required(context.store, 'STORE_UNAVAILABLE').transaction(() => {
    const current = read(context)
    if (!current || current.revision !== previous.revision || current.operation !== previous.operation)
      throw Error('POSTTRAIN_REVISION_CONFLICT')
    current.operation = randomUUID()
    derive(current, confirmation)
    current.updatedAt = new Date().toISOString()
    current.revision++
    required(context.store, 'STORE_UNAVAILABLE').set(keyFor(context), JSON.parse(JSON.stringify(current)))
    return current
  })
}
export function derive(plan: Plan, confirmation?: string) {
  const project = plan.projects.find((item) => item.id === plan.projectId)
  const model = plan.models.find((item) => item.id === plan.modelId)
  const dataset = plan.datasets.find((item) => item.id === plan.datasetId)
  plan.missing = []
  if (!plan.request.goal) plan.missing.push('训练目标')
  if (!plan.request.successCriteria) plan.missing.push('验收条件')
  if (!plan.projectId) plan.missing.push('项目')
  if (!plan.modelId) plan.missing.push('基础模型版本')
  if (!plan.datasetId) plan.missing.push('训练数据集版本')
  if (trainingRequirementError(plan.request, plan.recipeId) === 'TRAINING_RECIPE_REQUIRED')
    plan.missing.push('训练配方')
  if (Object.keys(plan.trainingOptions ?? {}).length && !plan.recipeId) plan.missing.push('训练配方')
  const checked = (id: string) => plan.checks.some((check) => check.id === id && check.state === 'done')
  const unavailable = plan.checks.some(
    (check) => ['identity', 'catalog', 'project'].includes(check.id) && check.state === 'error',
  )
  if (checked('catalog') && plan.projectId && !project) plan.blockers.push('所选项目不在本次可见目录中')
  if (project && !['owner', 'admin', 'editor'].includes(project.role ?? ''))
    plan.blockers.push('项目角色无训练编辑权限或角色未知；以服务端最终授权为准')
  if (checked('catalog') && (!plan.projectId || checked('project')) && plan.modelId && !model?.ready_at)
    plan.blockers.push('基础模型版本未就绪或不在当前查询页；请核对页码')
  if (checked('project') && plan.datasetId && (dataset?.state !== 'ready' || dataset.can_train !== true))
    plan.blockers.push('数据集不属于当前项目/查询页，或尚未获准训练')
  const validation = required(
    plan.checks.find((check) => check.id === 'validate'),
    'MISSING_RECORD',
  )
  validation.state = unavailable
    ? 'pending'
    : plan.blockers.length
      ? 'error'
      : plan.missing.some((field) => ['项目', '基础模型版本', '训练数据集版本'].includes(field))
        ? 'pending'
        : 'done'
  validation.description =
    validation.state === 'done'
      ? '已核对目录中的版本、项目角色与 can_train；不代表质量验收'
      : '需要有效选择；不自动推断权限或质量验收'
  const requirements = required(
    plan.checks.find((check) => check.id === 'requirements'),
    'MISSING_RECORD',
  )
  requirements.state = plan.missing.length ? 'active' : 'done'
  requirements.description = plan.missing.length
    ? `请在对话中补全：${plan.missing.join('、')}`
    : '目标、验收条件和版本已补全；配方参数由平台最终校验'
  plan.phase = plan.blockers.length ? 'blocked' : plan.missing.length ? 'waiting-input' : 'draft-ready'
  const confirm = required(
    plan.checks.find((check) => check.id === 'confirm'),
    'MISSING_RECORD',
  )
  if (confirmation?.trim() && plan.phase === 'draft-ready') {
    plan.confirmation = { text: confirmation.trim(), at: new Date().toISOString() }
    plan.phase = 'confirmed-draft'
    confirm.state = 'done'
  }
  confirm.description = plan.confirmation
    ? '已记录对话中的规划确认；未授权执行、未占卡、未创建训练任务'
    : '等待用户在原生对话中确认规划；确认不会启动训练'
  plan.executionReady =
    plan.phase === 'confirmed-draft' && trainingRequirementError(plan.request, plan.recipeId) === null
}

export function planArgs(plan: Plan) {
  return {
    action: 'update',
    ...plan.request,
    projectId: plan.projectId,
    modelId: plan.modelId,
    datasetId: plan.datasetId,
    ...Object.fromEntries(
      ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels']
        .filter((k) => (plan as typeof plan & Record<string, unknown>)[k] != null)
        .map((k) => [k, (plan as typeof plan & Record<string, unknown>)[k]]),
    ),
    ...(plan.thinkingPolicy ? { thinkingPolicy: plan.thinkingPolicy } : {}),
    ...(plan.recipeId ? { recipeId: plan.recipeId } : {}),
    ...(plan.recipeSourceId !== undefined ? { recipeSourceId: plan.recipeSourceId } : {}),
    trainingOptions: plan.trainingOptions ?? {},
  }
}
