export type OperationArgs = Record<string, unknown> & {
  request?: { operation?: string; path?: string; projectId?: string }
  runId?: string
  specDigest?: string
  query?: string
  args?: Record<string, unknown>
}
import { required } from '../contracts/required.js'
import { createHash, randomUUID } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'
import type { OperationContext } from './context.js'
import { keyFor, read as readPlan, type StateContext } from '../planning/state.js'
export type WorkspaceTask = {
  id: string
  revision: number
  tool: string
  args: OperationArgs
  title: string
  updatedAt: string
  source: 'conversation' | 'visual'
  savedDraft?: boolean
  run?: {
    runId: string
    specDigest: string
    phase: string
    kind?: string
    operation?: string
    platformDefaults?: boolean
  }
  preparedArgsDigest?: string
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
export const hashValue = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
export const taskPrefix = (scope: string) => `ui-task:${hashValue(scope)}:`
const activeKey = (scope: string) => `ui-active:${hashValue(scope)}`
const runKey = (scope: string, runId: string) => `ui-run:${hashValue(scope)}:${runId}`
export const taskTitles: Record<string, string> = {
  posttrain_plan: '训练草案',
  posttrain_training_prepare: '模型训练',
  posttrain_upload_prepare: '上传训练集',
  posttrain_eval_prepare: '导入本地题集',
  deployment: '部署模型',
  evaluation: '模型评测',
  'benchmark-archive-retry': '重试题集归档',
  'freeze-benchmark': '登记云端题集',
  'model-import': '导入模型',
  'model-download': '下载模型',
  'model-release': '退役模型',
  'lease-acquire': '预留评测资源',
  'lease-release': '释放评测资源',
  'stop-deployment': '停止部署',
  chat: '模型试聊',
  'benchmark-default': '评测生成设置',
}
function taskTitle(key: string, args: OperationArgs, fallback: string) {
  return key === 'posttrain_upload_prepare' && args.purpose === 'evaluation'
    ? '上传评测数据'
    : (taskTitles[key] ?? fallback)
}

function readTask(task: WorkspaceTask) {
  // Correct old upload labels on read without revising the stored intent.
  return task.tool === 'posttrain_upload_prepare'
    ? { ...task, title: taskTitle(task.tool, task.args, task.title) }
    : task
}

export function workspaceTasks(context: StateContext) {
  if (!context.store) return []
  const tasks: WorkspaceTask[] = []
  let cursor: string | undefined
  do {
    const page = context.store.scan({
      prefix: taskPrefix(keyFor(context)),
      limit: 128,
      ...(cursor ? { cursor } : {}),
    })
    tasks.push(...page.rows.map((r) => readTask(r.value as unknown as WorkspaceTask)))
    cursor = page.nextCursor
  } while (cursor)
  return tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 64)
}
export function getTask(store: OwnedStore, scope: string, id: string) {
  const task = store.get(taskPrefix(scope) + id) as WorkspaceTask | undefined
  return task && readTask(task)
}
export function workspaceState(context: StateContext) {
  const tasks = workspaceTasks(context),
    activeTaskId = context.store?.get(activeKey(keyFor(context))) ?? null
  const plan = context.store ? readPlan(context) : undefined
  if (!tasks.length && plan)
    tasks.push({
      id: plan.id,
      revision: 0,
      tool: 'posttrain_plan',
      args: {
        action: 'update',
        expectedRevision: plan.revision,
        ...plan.request,
        projectId: plan.projectId,
        modelId: plan.modelId,
        datasetId: plan.datasetId,
        ...Object.fromEntries(
          ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels']
            .filter((k) => (plan as typeof plan & Record<string, unknown>)[k] != null)
            .map((k) => [k, (plan as typeof plan & Record<string, unknown>)[k]]),
        ),
        ...(plan.recipeId ? { recipeId: plan.recipeId } : {}),
        ...(plan.thinkingPolicy ? { thinkingPolicy: plan.thinkingPolicy } : {}),
        ...(plan.recipeSourceId !== undefined ? { recipeSourceId: plan.recipeSourceId } : {}),
        ...(plan.trainingOptions ? { trainingOptions: plan.trainingOptions } : {}),
      },
      title: '训练草案',
      updatedAt: plan.updatedAt,
      source: 'conversation',
    })
  const selected =
    tasks.find((t) => t.id === (context as Pick<OperationContext, 'workbenchTaskId'>).workbenchTaskId) ??
    tasks.find((t) => t.id === activeTaskId) ??
    tasks[0]
  return {
    revision: hashValue([tasks, plan?.revision]),
    activeTaskId,
    tasks: tasks.map(({ args, ...task }) => ({
      ...task,
      operation: args.request?.operation ?? task.run?.operation ?? null,
    })),
    selectedTask: selected
      ? {
          ...selected,
          canExecute: !!selected.run && selected.preparedArgsDigest === hashValue(selected.args),
        }
      : null,
    planRevision: plan?.revision ?? null,
  }
}
export function saveDraft(
  context: OperationContext,
  input: { taskId: string; expectedRevision: number; tool: string; args: OperationArgs },
) {
  const store = required(context.store, 'STORE_UNAVAILABLE'),
    scope = keyFor(context)
  if (Buffer.byteLength(JSON.stringify(input.args)) > 40000) throw Error('UI_DRAFT_TOO_LARGE')
  return store.transaction(() => {
    const previous = getTask(store, scope, input.taskId)
    if ((previous?.revision ?? 0) !== input.expectedRevision) throw Error('UI_REVISION_CONFLICT')
    if (previous && previous.tool !== input.tool) throw Error('UI_TASK_TYPE_CHANGED')
    const row: WorkspaceTask = {
      ...previous,
      id: input.taskId,
      revision: input.expectedRevision + 1,
      tool: input.tool,
      args: clone(input.args),
      title: taskTitle(input.args.request?.operation ?? input.tool, input.args, '操作草稿'),
      updatedAt: new Date().toISOString(),
      source: context.origin ?? 'conversation',
      savedDraft: true,
    }
    // Training fields are the same canonical draft read by conversation tools. Editing revokes confirmation.
    if (input.tool === 'posttrain_plan') {
      const plan = readPlan(context)
      if (plan) {
        // Only the first save of an explicit new UI draft starts a fresh training intent.
        // Keep revisions monotonic and old executions immutable; normal edits/autosaves
        // must retain this intent so native retries keep their original identity.
        if (!previous && input.args.action === 'start') {
          plan.id = randomUUID()
          plan.ui = null
          plan.workbench = 'not-published'
          plan.projects = []
          plan.models = []
          plan.datasets = []
          plan.capacity = null
          plan.pages = {
            projects: { next: null, truncated: false },
            models: { next: null, truncated: false },
            datasets: { next: null, truncated: false },
          }
          plan.missing = []
          plan.executionAuthorized = false
        }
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
          plan.request[field] = String(input.args[field] ?? '')
        for (const field of [
          'projectId',
          'modelId',
          'datasetId',
          'recipeId',
          'recipeSourceId',
          'trainingOptions',
          'modelPage',
          'datasetPage',
        ] as const)
          (plan as typeof plan & Record<string, unknown>)[String(field)] = Object.hasOwn(input.args, field)
            ? clone(input.args[field])
            : field === 'trainingOptions'
              ? {}
              : ['modelPage', 'datasetPage'].includes(field)
                ? 1
                : null
        for (const k of ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels', 'thinkingPolicy']) {
          delete (plan as typeof plan & Record<string, unknown>)[k]
          if (input.args[k] !== undefined)
            (plan as typeof plan & Record<string, unknown>)[k] = clone(input.args[k])
        }
        if (!Object.hasOwn(input.args, 'recipeSourceId')) delete plan.recipeSourceId
        plan.operation = randomUUID()
        plan.revision++
        plan.updatedAt = row.updatedAt
        plan.confirmation = null
        plan.phase = 'draft-ready'
        plan.executionReady = false
        plan.blockers = ['草稿已修改，请刷新校验后重新确认训练规划']
        plan.checks = plan.checks.map((check) => ({ ...check, state: 'pending' as const }))
        store.set(scope, clone(plan) as unknown as Parameters<OwnedStore['set']>[1])
      }
    }
    store.set(taskPrefix(scope) + row.id, clone(row) as Parameters<OwnedStore['set']>[1])
    store.set(activeKey(scope), row.id)
    return row
  })
}
export function observeOperation(
  context: OperationContext,
  tool: string,
  rawInput: unknown,
  rawOutput: unknown,
  startedTask?: Pick<WorkspaceTask, 'id' | 'revision'>,
) {
  const store = required(context.store, 'STORE_UNAVAILABLE')
  const scope = keyFor(context)
  const input = rawInput as OperationArgs,
    output = rawOutput as OperationArgs & {
      digest?: string
      id?: string
      kind?: string
      operation?: string
      phase: string
      spec?: { trainingOptions?: object }
    }
  if (tool === 'posttrain_project_read') {
    const key = `ui-catalog:${hashValue(scope)}:${hashValue([input.query, input.args ?? {}])}`
    const value = {
      query: input.query,
      args: input.args ?? {},
      value: output,
      observedAt: new Date().toISOString(),
    }
    if (Buffer.byteLength(JSON.stringify(value)) <= 60000)
      store.set(key, clone(value) as Parameters<OwnedStore['set']>[1])
    return
  }
  if (
    !output ||
    tool.endsWith('_read') ||
    tool.endsWith('_list') ||
    tool === 'posttrain_eval_status' ||
    (![
      'posttrain_plan',
      'posttrain_upload_prepare',
      'posttrain_eval_prepare',
      'posttrain_training_prepare',
      'posttrain_cloud_prepare',
    ].includes(tool) &&
      !output.runId &&
      !output.digest)
  )
    return
  const specDigest = output.specDigest ?? output.digest
  const runId =
    typeof output.runId === 'string'
      ? output.runId
      : specDigest && typeof output.id === 'string'
        ? output.id
        : undefined
  const previousRun = runId ? store.get(runKey(scope, runId)) : undefined
  const active = store.get(activeKey(scope)),
    activeTask = typeof active === 'string' ? getTask(store, scope, active) : undefined
  const baseTool =
    tool === 'posttrain_plan'
      ? tool
      : tool.startsWith('posttrain_upload_')
        ? 'posttrain_upload_prepare'
        : tool.startsWith('posttrain_training_') || tool === 'posttrain_execution_status'
          ? output.kind === 'upload'
            ? 'posttrain_upload_prepare'
            : 'posttrain_training_prepare'
          : tool.startsWith('posttrain_eval_')
            ? 'posttrain_eval_prepare'
            : 'posttrain_cloud_prepare'
  const compatible =
    activeTask &&
    (!activeTask.run || activeTask.run.phase === 'prepared') &&
    activeTask.tool === baseTool &&
    (baseTool !== 'posttrain_cloud_prepare' ||
      activeTask.args.request?.operation === (input.request?.operation ?? output.operation))
  let id =
    context.workbenchTaskId ??
    (typeof previousRun === 'string'
      ? previousRun
      : compatible
        ? required(activeTask, 'ACTIVETASK_REQUIRED').id
        : (output.id ?? runId ?? randomUUID()))
  store.transaction(() => {
    if (
      tool.endsWith('_prepare') &&
      startedTask &&
      startedTask.id === id &&
      (getTask(store, scope, id)?.revision ?? 0) !== startedTask.revision
    )
      id = randomUUID()
    const previous = getTask(store, scope, id)
    let args = previous?.args ?? input
    if (tool === 'posttrain_plan') {
      const plan = readPlan(context)
      if (plan)
        args = {
          action: 'update',
          expectedRevision: plan.revision,
          ...plan.request,
          projectId: plan.projectId,
          modelId: plan.modelId,
          datasetId: plan.datasetId,
          ...Object.fromEntries(
            ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels']
              .filter((k) => (plan as typeof plan & Record<string, unknown>)[k] != null)
              .map((k) => [k, (plan as typeof plan & Record<string, unknown>)[k]]),
          ),
          ...(plan.recipeId ? { recipeId: plan.recipeId } : {}),
          ...(plan.thinkingPolicy ? { thinkingPolicy: plan.thinkingPolicy } : {}),
          ...(plan.recipeSourceId !== undefined ? { recipeSourceId: plan.recipeSourceId } : {}),
          ...(plan.trainingOptions ? { trainingOptions: plan.trainingOptions } : {}),
        }
    } else if (tool.endsWith('_prepare')) args = input
    const row: WorkspaceTask = {
      ...previous,
      id,
      revision:
        (previous?.revision ?? 0) + (!previous || hashValue(previous.args) !== hashValue(args) ? 1 : 0),
      tool: previous?.tool ?? baseTool,
      args: clone(args),
      title: taskTitle(input.request?.operation ?? output.operation ?? baseTool, args, '后训练操作'),
      updatedAt: new Date().toISOString(),
      source: context.origin ?? 'conversation',
      ...(runId && specDigest
        ? {
            run: {
              runId,
              specDigest,
              phase: output.phase,
              kind: output.kind,
              operation: output.operation,
              platformDefaults: !Object.keys(output.spec?.trainingOptions ?? {}).length,
            },
          }
        : {}),
    }
    if (tool.endsWith('_prepare')) row.preparedArgsDigest = hashValue(row.args)
    if (Buffer.byteLength(JSON.stringify(row)) > 60000) {
      row.args = {
        request: { operation: input.request?.operation, projectId: input.request?.projectId },
        source: '见执行记录',
      }
    }
    if (
      previous &&
      hashValue([previous.args, previous.run, previous.tool, previous.preparedArgsDigest]) ===
        hashValue([row.args, row.run, row.tool, row.preparedArgsDigest])
    )
      return
    store.set(taskPrefix(scope) + id, clone(row) as Parameters<OwnedStore['set']>[1])
    store.set(activeKey(scope), id)
    if (runId) store.set(runKey(scope, runId), id)
  })
}
