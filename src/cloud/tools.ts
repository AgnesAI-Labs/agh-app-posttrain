import { required } from '../contracts/required.js'
import { runCard, toolCard } from '../task-navigation.js'
import type { OperationContext as ToolContext } from '../operations/context.js'
import { readRegisteredBenchmark } from '../benchmarks/library.js'
import type { PresentWorkbench } from '../workbench.js'
import { Type } from '@sinclair/typebox'
import { defineOperation as defineTool } from '../operations/context.js'
import { keyFor } from '../planning/state.js'
import {
  CloudInput,
  cloudReviewInput,
  ConversationCloudInput,
  workbenchOnly,
  Id,
  done,
  isRetiredCloudOperation,
  type CloudRecord,
} from './contracts.js'
import type { CloudEngine } from './engine.js'
import { cloudPreparationFailure } from './errors.js'
import { showCloud } from './workbench.js'

const local = {
  isReadOnly: false,
  isDestructive: false,
  isConcurrencySafe: false,
  isOpenWorld: false,
  replay: 'idempotent' as const,
  requiresApproval: 'never' as const,
}
const effect = {
  ...local,
  isDestructive: true,
  isOpenWorld: true,
  outward: true,
  requiresApproval: 'always' as const,
}
const reference = { runId: Id, specDigest: Type.String({ pattern: '^[a-f0-9]{64}$' }) }
export function cloudResult(record: CloudRecord, workbench?: boolean) {
  const { series, ...facts } = record.observation ?? {}
  const observation = record.observation
    ? {
        ...facts,
        ...(Array.isArray(series)
          ? {
              metricSeries: series.map((raw) => {
                const item = raw as { name: string; points?: { step: number }[] }
                return {
                  name: item.name,
                  samples: item.points?.length ?? 0,
                  lastStep: item.points?.at(-1)?.step ?? null,
                }
              }),
            }
          : {}),
      }
    : null
  const result = {
    runId: record.id,
    specDigest: record.digest,
    operation: record.input.operation,
    phase: record.phase,
    review: cloudReviewInput(record.input),
    ...(!record.request || record.phase !== 'prepared'
      ? {}
      : record.input.operation === 'evaluation'
        ? {
            deploymentId: (record.request.body?.target as { deploymentId?: string })?.deploymentId,
            benchmarkVersionId: record.request.body?.benchmarkVersionId,
            resourceProfile: record.request.body?.resourceProfile,
          }
        : record.input.operation === 'stop-deployment'
          ? {
              deploymentId: record.request.path.split('/').at(-1),
              serviceName: record.serviceName,
            }
          : record.input.operation === 'deployment'
            ? { resourceProfile: record.request.body?.resource_profile, ttlSec: record.request.body?.ttl_sec }
            : {}),
    projectId: record.input.projectId ?? null,
    modelVersionId: record.modelVersionId ?? null,
    remoteId: record.remoteId,
    benchmarkImportId: record.benchmarkImportId ?? null,
    observedAt: record.observedAt,
    lastError: record.lastError,
    observation,
    ...(workbench === undefined ? {} : { workbench }),
    readOnly: isRetiredCloudOperation(record.input.operation),
    instruction: isRetiredCloudOperation(record.input.operation)
      ? '旧能力已停用，仅可查看保存的历史记录。新训练与上传使用当前专用工具。'
      : '本地操作记录仅在当前空间有效。云端受理后可按项目与完整任务 ID 查询。会话简短报告关键进展、结果和阻塞，标清平台任务及模型版本 ID。prepared 不表示已执行；成功删除受理不表示资源已释放。',
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structured: result }
}
export function cloudTools(
  getEngine: () => Promise<CloudEngine>,
  present?: PresentWorkbench,
  customCards = false,
  surface: 'conversation' | 'workbench' = 'workbench',
) {
  const show = async (context: ToolContext, record: CloudRecord) =>
    present ? present(context, { cloud: [record] }) : showCloud(context, record)
  return [
    defineTool({
      name: 'posttrain_cloud_prepare',
      description:
        'Prepare a project operation for separate native approval. For evaluation choose one live deploymentId and frozen benchmarkVersionId, or their owned run references. For deployment check read_serving_profiles. Prices are estimates. Use dedicated tools for uploads and training. Stop at registration unless evaluation was requested.',
      parameters: Type.Object(
        {
          request: surface === 'conversation' ? ConversationCloudInput : CloudInput,
          locale: Type.Optional(
            Type.Union([Type.Literal('en'), Type.Literal('zh-CN')], {
              description:
                'Task card and notification language. Use the known user preference or UI locale. Defaults to English.',
            }),
          ),
          newAttempt: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
      meta: local,
      async execute({ request: input, locale, newAttempt }, context) {
        try {
          const engine = await getEngine()
          const scope = keyFor(context)
          if (workbenchOnly(input.operation) && (surface === 'conversation' || context.session)) {
            throw Error('CONSOLE_RECEIPT_REQUIRED')
          }
          const localSource =
            input.operation === 'freeze-benchmark' && input.localBenchmarkRunId
              ? {
                  scope,
                  runId: input.localBenchmarkRunId,
                  snapshot: readRegisteredBenchmark(
                    required(context.store, 'STORE_UNAVAILABLE'),
                    scope,
                    input.localBenchmarkRunId,
                  ).snapshot,
                }
              : undefined
          const wake = await context.wake?.bind()
          const retirementReview =
            surface === 'workbench' &&
            input.operation === 'model-release' &&
            context.origin === 'visual' &&
            !context.session
          const record = await engine.prepare(
            scope,
            input as CloudInput,
            context.signal,
            wake?.bindingId ?? null,
            newAttempt,
            localSource,
            locale,
            retirementReview,
          )
          // The console hides retirement preparations. Do not rebuild every history card before review.
          if (retirementReview) return cloudResult(record)
          return cloudResult(record, await show(context, record))
        } catch (error) {
          context.signal.throwIfAborted()
          return cloudPreparationFailure(error)
        }
      },
    }),
    defineTool({
      name: 'posttrain_cloud_execute',
      description:
        'Execute the exact frozen cloud request ONLY after native approval. Unknown idempotent submissions reconcile using the SAME record/key/body with reconcile=true. URL imports retain their original key/body and import identity. An unknown archive retry only reads the original import; it never resends the POST. Chat outcomes unknown require provider reconciliation and cannot be blindly retried. No tokens, signed upload URLs or raw dataset bytes are returned.',
      parameters: Type.Object(
        { ...reference, reconcile: Type.Optional(Type.Boolean()) },
        { additionalProperties: false },
      ),
      meta: effect,
      async execute(input, context) {
        if (!context.approval) throw new Error('NATIVE_APPROVAL_REQUIRED')
        const engine = await getEngine()
        const scope = keyFor(context)
        if (
          (surface === 'conversation' || context.session) &&
          workbenchOnly(engine.get(scope, input.runId).input.operation)
        ) {
          return cloudPreparationFailure(Error('CONSOLE_RECEIPT_REQUIRED'))
        }
        const record = await engine.execute(
          scope,
          input.runId,
          input.specDigest,
          context.signal,
          input.reconcile,
          context.beforeCloudDispatch,
        )
        if (record.remoteId && ['deployment', 'evaluation'].includes(record.input.operation))
          context.onAccepted?.()
        return {
          ...cloudResult(record, await show(context, record)),
          ...toolCard(context.origin === 'visual' ? undefined : runCard(record, true), customCards),
        }
      },
    }),
    defineTool({
      name: 'posttrain_cloud_status',
      description:
        'Read and observe only this session/lane’s cloud operation. Refresh real progress and publish it to the conversation progress panel. A 45-second watch is bounded; keep observing while the user requests tracking. Summarize meaningful changes, final results and blockers in chat with exact task/model identities.',
      parameters: Type.Object(
        { runId: Id, watchSeconds: Type.Optional(Type.Integer({ minimum: 0, maximum: 45 })) },
        { additionalProperties: false },
      ),
      meta: { ...local, isPresentational: true },
      async execute(input, context) {
        const engine = await getEngine()
        const scope = keyFor(context)
        context.signal.throwIfAborted()
        let record = engine.get(scope, input.runId)
        if (isRetiredCloudOperation(record.input.operation))
          return cloudResult(record, await show(context, record))
        const deadline =
          Date.now() + Math.min((input.watchSeconds ?? 0) * 1000, Math.max(0, context.timeoutMs - 2000))
        let shown = false
        do {
          context.signal.throwIfAborted()
          record = await engine.observe(scope, record.id, context.signal)
          shown = await show(context, record)
          if (
            Date.now() >= deadline ||
            (record.input.operation === 'lease-acquire' && record.phase === 'active') ||
            done(record.phase) ||
            ['prepared', 'unknown', 'rejected'].includes(record.phase)
          )
            break
          await new Promise<void>((resolve, reject) => {
            const aborted = () => {
              clearTimeout(timer)
              reject(context.signal.reason)
            }
            const timer = setTimeout(
              () => {
                context.signal.removeEventListener('abort', aborted)
                resolve()
              },
              Math.min(2500, Math.max(1, deadline - Date.now())),
            )
            context.signal.addEventListener('abort', aborted, { once: true })
          })
        } while (Date.now() <= deadline)
        return {
          ...cloudResult(record, shown),
          ...toolCard(context.origin === 'visual' ? undefined : runCard(record, false), customCards),
        }
      },
    }),
    defineTool({
      name: 'posttrain_cloud_cancel',
      description:
        'After separate native approval request cancellation of this session’s evaluation. Public training cancellation uses posttrain_training_cancel or training-cancel. Acceptance is not cancelled or resource released; observe until the actual terminal state.',
      parameters: Type.Object(reference, { additionalProperties: false }),
      meta: effect,
      async execute(input, context) {
        if (!context.approval) throw new Error('NATIVE_APPROVAL_REQUIRED')
        const record = await (await getEngine()).cancel(
          keyFor(context),
          input.runId,
          input.specDigest,
          context.signal,
        )
        return cloudResult(record, await show(context, record))
      },
    }),
    defineTool({
      name: 'posttrain_cloud_list',
      description:
        'List this conversation/lane’s cloud operation records only. Does not create work or select another session’s jobs.',
      parameters: Type.Object({}, { additionalProperties: false }),
      meta: { ...local, isReadOnly: true, isConcurrencySafe: true, replay: 'safe' },
      async execute(_input, context) {
        const records = (await getEngine())
          .list(keyFor(context))
          .slice(-100)
          .map((record) => ({
            runId: record.id,
            operation: record.input.operation,
            readOnly: isRetiredCloudOperation(record.input.operation),
            phase: record.phase,
            updatedAt: record.updatedAt,
            specDigest: record.digest,
          }))
        return { content: [{ type: 'text', text: JSON.stringify({ records }) }], structured: { records } }
      },
    }),
  ]
}
