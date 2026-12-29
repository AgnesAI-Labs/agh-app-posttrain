import { runCard, toolCard } from '../task-navigation.js'
import { addTrainerMetrics } from '../metric-replies.js'
import type { OperationContext as ToolContext } from '../operations/context.js'
import { basename } from 'node:path'
import { Type } from '@sinclair/typebox'
import { defineOperation as defineTool } from '../operations/context.js'
import { keyFor, read as readPlan } from '../planning/state.js'
import { coldRecipe, ReadFailure } from '../queries/read-batch.js'
import type { TrainingEngine } from './engine.js'
import { hashSource, executeUpload, observeUpload, type FileSource } from './upload.js'
import type { PresentWorkbench } from '../workbench.js'
import { showExecution } from './workbench.js'
import type { RunRecord } from './contracts.js'
import { benchmarkSource, restoreBenchmarkSource } from './benchmark-data.js'
import { cloudPreparationFailure } from '../cloud/errors.js'
import { trainingRequirementError, trainingAxes } from '../contracts/training-requirements.js'
const preparationReasons = {
  TRAINING_RECIPE_PENDING: '平台暂未返回训练配方，配置已保留。请稍后重试。',
  CONFIRMED_TRAINING_PLAN_REQUIRED: '请先补全并确认训练规划。',
  HARD_BUDGET_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT:
    '当前接口不能保证硬预算，请与用户确认是否移除该约束，或等待平台提供能力。',
  CARD_SELECTION_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT:
    '当前接口不能选择训练卡，请与用户确认改用平台默认资源，或等待平台提供能力。',
  TRAINING_METHOD_NOT_SUPPORTED: '请按项目配方选择训练目标和参数更新方式，不要忽略额外训练约束。',
  TRAINING_OBJECTIVE_NOT_SUPPORTED: '所选训练目标不在当前项目可用配方中。',
  TRAINING_SELECTION_STALE: '所选项目、模型或数据不在规划目录中，请重新查询并确认版本。',
  PROJECT_EDIT_PERMISSION_REQUIRED: '当前账号不再具备所选项目的训练编辑权限。',
  DATASET_NOT_TRAINABLE: '所选训练数据集尚未就绪或不允许训练。',
  MODEL_NOT_READY: '所选基础模型版本未就绪，请刷新目录核对。',
  THINKING_POLICY_UNSUPPORTED_FOR_RECIPE: 'CPT 配方仅允许继承基座模型的思考策略。',
  TRAINING_RECIPE_REQUIRED: '自定义参数需要已登记的训练配方。',
  TRAINING_RECIPE_NOT_AVAILABLE: '所选训练配方当前不可用。',
  TRAINING_RECIPE_AXES_MISMATCH: '训练目标或参数更新方式与当前配方不匹配，请重新选择配方。',
  TRAINING_DATASET_FORMAT_MISMATCH: '训练数据格式与配方要求不匹配。',
  TRAINING_OPTIONS_NOT_ADVERTISED:
    '仅可使用当前项目配方明确允许的学习率、Epoch、每卡批大小、步数和 LoRA Rank。',
  MODEL_NOT_AVAILABLE_IN_PROJECT: '所选模型不在当前项目可用输入中。',
  TRAINING_OPTIONS_INVALID: '训练参数不符合当前接口约束，请核对配方。',
  CREDENTIAL_REQUIRED: '科研 API 凭据不可用，请检查插件执行器的凭据。',
  UPSTREAM_UNREACHABLE: '本次科研只读校验未连通，请稍后核对连接。',
  TRAINING_PREPARATION_UNAVAILABLE: '本次训练准备未完成，请先读取执行记录核对，不要提交训练或重建请求。',
} as const
function preparationFailure(error: unknown) {
  const candidate =
    error instanceof ReadFailure && coldRecipe(error)
      ? 'TRAINING_RECIPE_PENDING'
      : error instanceof Error
        ? error.message
        : ''
  const code = Object.hasOwn(preparationReasons, candidate)
    ? (candidate as keyof typeof preparationReasons)
    : 'TRAINING_PREPARATION_UNAVAILABLE'
  const value = {
    code,
    status: 'blocked',
    trainingSubmitted: false,
    reason: preparationReasons[code],
    instruction:
      '这是受控训练的准备结果。平台公网 MCP 的写入由本插件冻结请求并经原生审批执行；不要把只读查询工具的策略误当成平台没有写能力。',
  }
  // Keep the bounded reason in structured output. Throwing a plain Error across
  // code-mode becomes an opaque bridge error and may create an unknown outcome.
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structured: value,
  }
}
const uuidSchema = Type.String({
  pattern: '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$',
})
const hashSchema = Type.String({ pattern: '^[a-f0-9]{64}$' })
const ref = { runId: uuidSchema, specDigest: hashSchema }
const effectMeta = {
  isReadOnly: false,
  isDestructive: false,
  isConcurrencySafe: false,
  isOpenWorld: true,
  outward: true,
  replay: 'idempotent' as const,
  requiresApproval: 'always' as const,
}
const localMeta = {
  isReadOnly: false,
  isDestructive: false,
  isConcurrencySafe: false,
  isOpenWorld: false,
  replay: 'idempotent' as const,
  requiresApproval: 'never' as const,
}
function result(record: RunRecord, workbench?: boolean) {
  const { scope: _scope, wakeBinding: _wake, ...safe } = record
  if (safe.kind === 'training' && safe.observation) {
    safe.observation = { ...safe.observation }
    addTrainerMetrics(safe.observation, safe.observation, safe.spec.projectId)
  }
  const value = {
    ...safe,
    ...(workbench === undefined ? {} : { workbench }),
    instruction:
      '会话简短报告关键状态、结果和阻塞，标清任务与输出版本 ID；本地记录仅在当前空间有效，云任务按项目和完整任务 ID 查询。训练/上传不会由文本确认自动执行。结果未知时保留原幂等键核对。资源回收未确认，不要声称已还卡。',
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structured: value }
}
function approval(context: ToolContext) {
  if (!context.approval) throw new Error('NATIVE_APPROVAL_REQUIRED')
  context.signal.throwIfAborted()
}
export async function source(
  context: ToolContext,
  path: string,
): Promise<FileSource & { kind: 'workspace' | 'attachment' }> {
  if (context.session?.readAttachment) {
    const attachment = await context.session.readAttachment({ path, maxBytes: 32 * 1024 * 1024 })
    if (attachment && (attachment.bytes.length < 1 || attachment.bytes.length > 32 * 1024 * 1024))
      throw new Error('UPLOAD_SOURCE_REFUSED')
    if (attachment)
      return {
        kind: 'attachment',
        size: attachment.bytes.length,
        name: attachment.name,
        async read(offset, limit) {
          return attachment.bytes.subarray(offset, offset + limit)
        },
      }
  }
  const stat = await context.fs.stat(path)
  if (
    stat.kind !== 'file' ||
    !Number.isSafeInteger(stat.size) ||
    stat.size < 1 ||
    stat.size > 512 * 1024 * 1024
  )
    throw new Error('UPLOAD_SOURCE_REFUSED')
  return {
    kind: 'workspace',
    size: stat.size,
    name: basename(path),
    read: (offset, limit) => context.fs.read(path, { offset, limit }),
  }
}
export function trainingTools(
  getRuntime: () => Promise<TrainingEngine>,
  present?: PresentWorkbench,
  customCards = false,
) {
  const show = async (context: ToolContext, record: RunRecord) =>
    present ? present(context, { executions: [record] }) : showExecution(context, record)
  return [
    defineTool({
      name: 'posttrain_training_prepare',
      description:
        'Freeze a confirmed planning draft into one durable training request. No remote submission. Returns runId/specDigest for separate native approval. Freeze the recipe, thinking policy, training options and optional site/GPU selection from the confirmed plan. Check list_training_resources for eligible combinations and reference prices. Omit placement for platform scheduling. No reservation, hard budget or settlement.',
      parameters: Type.Object(
        {
          locale: Type.Optional(
            Type.Union([Type.Literal('en'), Type.Literal('zh-CN')], {
              description:
                'Task card and notification language. Use the known user preference or UI locale. Defaults to English.',
            }),
          ),
        },
        { additionalProperties: false },
      ),
      meta: { ...localMeta, isOpenWorld: true },
      async execute({ locale }, context) {
        try {
          const plan = readPlan(context)
          if (plan?.phase !== 'confirmed-draft' || !plan.modelId || !plan.datasetId || !plan.projectId)
            throw new Error('CONFIRMED_TRAINING_PLAN_REQUIRED')
          const constraint = trainingRequirementError(plan.request, plan.recipeId)
          if (constraint) throw new Error(constraint)
          const project = plan.projects.find((item) => item.id === plan.projectId)
          const model = plan.models.find((item) => item.id === plan.modelId)
          const data = plan.datasets.find((item) => item.id === plan.datasetId)
          if (!project || !model || !data) throw new Error('TRAINING_SELECTION_STALE')
          const engine = await getRuntime()
          const spec = {
            projectId: plan.projectId,
            modelId: plan.modelId,
            datasetId: plan.datasetId,
            projectName: project.name,
            modelName: model.name,
            datasetName: data.name,
            modelPage: plan.modelPage,
            datasetPage: plan.datasetPage,
            goal: plan.request.goal,
            successCriteria: plan.request.successCriteria,
            planId: plan.id,
            ...Object.fromEntries(
              ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels']
                .filter((k) => (plan as typeof plan & Record<string, unknown>)[k] !== undefined)
                .map((k) => [k, (plan as typeof plan & Record<string, unknown>)[k]]),
            ),
            ...(plan.recipeId ? { recipeId: plan.recipeId, ...trainingAxes(plan.request) } : {}),
            ...(plan.thinkingPolicy ? { thinkingPolicy: plan.thinkingPolicy } : {}),
            ...(plan.trainingOptions ? { trainingOptions: plan.trainingOptions } : {}),
          }
          await engine.validate(spec, context.signal, context.recipeProgress)
          const wake = await context.wake?.bind()
          const record = engine.prepare(keyFor(context), spec, wake?.bindingId ?? null, locale)
          return result(record, await show(context, record))
        } catch (error) {
          context.signal.throwIfAborted()
          return preparationFailure(error)
        }
      },
    }),
    ...(['submit', 'reconcile', 'cancel'] as const).map((action) =>
      defineTool({
        name: `posttrain_training_${action}`,
        description:
          action === 'submit'
            ? 'After native human approval, submit the frozen model/dataset versions with the original stable idempotency key. Placement, recipe and options must match the frozen confirmed request. Set platformDefaults=false when custom options are frozen. An accepted job is not training success. Never call merely because a plan was confirmed.'
            : action === 'reconcile'
              ? 'After native human approval, reconcile an unknown submission by replaying EXACTLY the original key and frozen request. Never create a new key or new run.'
              : 'After native human approval, request cancellation of this owned training job. Continue observing; accepted cancellation is not cancelled/released.',
        parameters: Type.Object(
          { ...ref, platformDefaults: Type.Boolean() },
          { additionalProperties: false },
        ),
        meta: effectMeta,
        async execute(input, context) {
          approval(context)
          const engine = await getRuntime()
          const prepared = engine.get(keyFor(context), input.runId)
          if (prepared.kind !== 'training') throw new Error('TRAINING_STATE_REFUSED')
          if (input.platformDefaults && Object.keys(prepared.spec.trainingOptions ?? {}).length)
            throw new Error('CUSTOM_OPTIONS_ARE_NOT_PLATFORM_DEFAULTS')
          const record =
            action === 'cancel'
              ? await engine.cancel(keyFor(context), input.runId, input.specDigest, context.signal)
              : await engine.submit(
                  keyFor(context),
                  input.runId,
                  input.specDigest,
                  context.signal,
                  action === 'reconcile',
                  context.beforeCloudDispatch,
                  context.recipeProgress,
                )
          if (action !== 'cancel' && record.remoteId) context.onAccepted?.()
          return {
            ...result(record, await show(context, record)),
            ...toolCard(
              context.origin === 'visual' ? undefined : runCard(record, action !== 'cancel'),
              customCards,
            ),
          }
        },
      }),
    ),
    defineTool({
      name: 'posttrain_execution_status',
      description:
        'Read this session/lane’s training or upload record, refresh real platform observations and update the progress panel. No remote writes. watchSeconds is an integer from 0 to 45 inclusive; omit it for a single refresh. A paused upload requires separately approved resume, not more polling. Continue bounded observation while the user wants tracking. Report meaningful progress, results and blockers concisely with exact native job/output identities.',
      parameters: Type.Object(
        { runId: uuidSchema, watchSeconds: Type.Optional(Type.Integer({ minimum: 0, maximum: 45 })) },
        { additionalProperties: false },
      ),
      meta: { ...localMeta, isPresentational: true },
      async execute(input, context) {
        const engine = await getRuntime()
        const scope = keyFor(context)
        const end =
          Date.now() + Math.min((input.watchSeconds ?? 0) * 1000, Math.max(0, context.timeoutMs - 2000))
        let record = engine.get(scope, input.runId)
        let shown = false
        do {
          context.signal.throwIfAborted()
          if (record.kind === 'training') record = await engine.observe(scope, record.id, context.signal)
          else if (record.remoteId && !['ready', 'expired', 'invalid'].includes(record.phase)) {
            try {
              record = await engine.exclusive(record.id, () =>
                observeUpload(engine, record as Extract<RunRecord, { kind: 'upload' }>, context.signal),
              )
            } catch {
              record = engine.get(scope, record.id)
            }
          }
          shown = await show(context, record)
          if (
            Date.now() >= end ||
            [
              'failed',
              'cancelled',
              'canceled',
              'ready',
              'unknown',
              'prepared',
              'paused',
              'expired',
              'invalid',
              'verify_unavailable',
            ].includes(record.phase) ||
            (record.kind === 'training' && record.phase === 'succeeded' && record.artifactsState === 'ready')
          )
            break
          await new Promise<void>((resolve, reject) => {
            const onAbort = () => {
              clearTimeout(timer)
              reject(context.signal.reason)
            }
            const timer = setTimeout(
              () => {
                context.signal.removeEventListener('abort', onAbort)
                resolve()
              },
              Math.min(2500, Math.max(1, end - Date.now())),
            )
            context.signal.addEventListener('abort', onAbort, { once: true })
          })
          record = engine.get(scope, record.id)
        } while (Date.now() <= end)
        return {
          ...result(record, shown),
          ...toolCard(context.origin === 'visual' ? undefined : runCard(record, false), customCards),
        }
      },
    }),
    defineTool({
      name: 'posttrain_execution_list',
      description:
        'List only this session/lane’s accepted upload and training records. Never select another session or make remote changes.',
      parameters: Type.Object({}, { additionalProperties: false }),
      meta: { ...localMeta, isReadOnly: true, isConcurrencySafe: true, replay: 'safe' },
      async execute(_input, context) {
        context.signal.throwIfAborted()
        const value = {
          records: (await getRuntime())
            .list(keyFor(context))
            .slice(-100)
            .map((record) => ({
              runId: record.id,
              kind: record.kind,
              phase: record.phase,
              updatedAt: record.updatedAt,
              specDigest: record.digest,
            })),
        }
        return { content: [{ type: 'text', text: JSON.stringify(value) }], structured: value }
      },
    }),
    defineTool({
      name: 'posttrain_upload_prepare',
      description:
        'Standalone dataset upload: project and file only, no model selection or training plan required. Prepare an exact dataset upload without remote writes. Training accepts Alpaca or multi-turn messages including assistant reasoning_content. Default purpose=training preserves alpaca-sft-v1. Set trainingFormat=alpaca-pairwise-v1 for DPO. Evaluation uploads require purpose=evaluation and standard benchmark-cases-v1 JSON arrays or JSONL with unique caseId, prompt and answer strings (64 MiB, 50000 cases). Report invalid files and the required fields. Multipart upload requires separate native approval. Never use a training upload as a benchmark.',
      parameters: Type.Object(
        {
          projectId: uuidSchema,
          path: Type.String({ minLength: 1, maxLength: 4096 }),
          purpose: Type.Optional(Type.Union([Type.Literal('training'), Type.Literal('evaluation')])),
          inputFormat: Type.Optional(Type.Literal('benchmark-cases-v1')),
          trainingFormat: Type.Optional(Type.Literal('alpaca-pairwise-v1')),
        },
        { additionalProperties: false },
      ),
      meta: localMeta,
      async execute(input, context) {
        try {
          const original = await source(context, input.path)
          if (!/\.jsonl?$/i.test(original.name)) throw new Error('ALPACA_JSON_OR_JSONL_REQUIRED')
          if (
            input.trainingFormat !== undefined &&
            (input.purpose === 'evaluation' || input.trainingFormat !== 'alpaca-pairwise-v1')
          )
            throw Error('INVALID_ARGUMENTS')
          if (input.purpose !== 'evaluation' && input.inputFormat)
            throw new Error('BENCHMARK_PURPOSE_REQUIRED')
          if (input.inputFormat !== undefined && input.inputFormat !== 'benchmark-cases-v1')
            throw new Error('BENCHMARK_CASES_INVALID')
          const converted =
            input.purpose === 'evaluation'
              ? await benchmarkSource(original, 'benchmark-cases-v1', context.signal)
              : undefined
          const file = converted?.file ?? original
          const record = (await getRuntime()).prepareUpload(keyFor(context), {
            projectId: input.projectId.toLowerCase(),
            path: input.path,
            name: file.name.slice(0, 255),
            size: file.size,
            sha256: await hashSource(file, context.signal, !converted),
            source: original.kind,
            ...(input.trainingFormat ? { trainingFormat: input.trainingFormat } : {}),
            ...(converted
              ? {
                  requestEncoding: 'project-v1' as const,
                  purpose: 'evaluation' as const,
                  format: 'benchmark-cases-v1' as const,
                  conversion: converted.conversion,
                }
              : {}),
          })
          return result(record, await show(context, record))
        } catch (error) {
          context.signal.throwIfAborted()
          return cloudPreparationFailure(error)
        }
      },
    }),
    defineTool({
      name: 'posttrain_upload_execute',
      description:
        'After native approval upload the exact prepared file. Multipart is the default and resumes the same session/parts; direct through MCP is limited to 512 KiB and an unknown direct result cannot be retried automatically. Bytes and signed URLs never enter model output. Pausing stops local transfer, not remote deletion.',
      parameters: Type.Object(
        { ...ref, strategy: Type.Optional(Type.Union([Type.Literal('multipart'), Type.Literal('direct')])) },
        { additionalProperties: false },
      ),
      meta: effectMeta,
      async execute(input, context) {
        approval(context)
        const engine = await getRuntime()
        const scope = keyFor(context)
        const prepared = engine.get(scope, input.runId)
        if (prepared.kind !== 'upload' || prepared.digest !== input.specDigest)
          throw new Error('UPLOAD_SPEC_CHANGED')
        if (prepared.spec.format && prepared.spec.purpose !== 'evaluation')
          return cloudPreparationFailure(new Error('EVALUATION_UPLOAD_REPREPARE_REQUIRED'))
        const original = await source(context, prepared.spec.path)
        const file = await restoreBenchmarkSource(original, prepared.spec, context.signal)
        const record = await executeUpload(
          engine,
          scope,
          input.runId,
          input.specDigest,
          file,
          context.signal,
          input.strategy,
          fetch,
          async (progress) => {
            await show(context, progress)
          },
        )
        return result(record, await show(context, record))
      },
    }),
  ]
}
