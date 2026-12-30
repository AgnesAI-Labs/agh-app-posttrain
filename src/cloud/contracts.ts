import { platformOrigin, type Region } from '../region.js'
import { deploymentThinking } from './thinking.js'
import { thinkingDiagnostics } from '../contracts/diagnostics.js'
import { queueFacts } from '../contracts/queue.js'
import { diagnosticEvidence } from '../queries/failures.js'
import { placementEvidence } from '../contracts/placement-evidence.js'
import { PlacementFields } from '../contracts/placement.js'
import { publicEvidence, metricEvidence } from '../contracts/evidence.js'
import { Type, type Static, type TProperties } from '@sinclair/typebox'
import { object } from '../contracts/queries.js'
import { safeObject } from '../training/contracts.js'

import { Id } from '../contracts/identifier.js'
export { Id }
const benchmarkVersionId = Type.String({ pattern: '^[a-zA-Z0-9_-]{1,128}$' })
const name = Type.String({ minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9_.@/-]+$' })
const operation = <T extends string, P extends TProperties>(value: T, fields: P) =>
  Type.Object({ operation: Type.Literal(value), projectId: Id, ...fields }, { additionalProperties: false })
const Subject = Type.String({ pattern: '^[a-f0-9]{64}$' }),
  Role = Type.Union((['admin', 'editor', 'viewer'] as const).map((v) => Type.Literal(v)))
const Messages = Type.Array(
  Type.Union([
    Type.Object(
      {
        role: Type.Union([Type.Literal('system'), Type.Literal('user')]),
        content: Type.String({ minLength: 1, maxLength: 16000 }),
      },
      { additionalProperties: false },
    ),
    Type.Object(
      {
        role: Type.Literal('assistant'),
        content: Type.String({ maxLength: 16000 }),
        reasoning_content: Type.Optional(Type.String({ maxLength: 32000 })),
      },
      { additionalProperties: false },
    ),
  ]),
  { minItems: 1, maxItems: 32 },
)
export const CloudInput = Type.Union([
  operation('project-create', {
    projectId: Type.Optional(Id),
    name: Type.String({ minLength: 1, maxLength: 80 }),
  }),
  operation('member-invite', { subject: Subject, role: Role }),
  operation('member-role', { subject: Subject, role: Role }),
  operation('member-remove', { subject: Subject }),
  operation('invitation-answer', { accept: Type.Boolean() }),
  operation('token-revoke', { tokenId: Id }),
  operation('artifact-download', { jobId: Id, artifactId: name }),
  operation('artifact-sign', { modelVersionId: Id, artifactId: name }),
  operation('evaluation-scale', { cloudJobId: Id, desiredShards: Type.Integer({ minimum: 1 }) }),
  operation('evaluation-cancel', { cloudJobId: Id }),
  operation('training-cancel', { jobId: Id }),
  operation('benchmark-archive-retry', { importId: Id }),
  operation('freeze-benchmark', {
    sourceUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
    sourceFormat: Type.Optional(
      Type.Union((['benchmark-cases-v1', 'gsm8k-source-v1'] as const).map((v) => Type.Literal(v))),
    ),
    sourceSha256: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$' })),
    localBenchmarkRunId: Type.Optional(Id),
    cases: Type.Optional(
      Type.Array(
        Type.Object(
          {
            caseId: Type.String({ minLength: 1, maxLength: 160 }),
            prompt: Type.String({ minLength: 1, maxLength: 16000 }),
            answer: Type.String({ minLength: 1, maxLength: 4000 }),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 1000 },
      ),
    ),
    split: Type.Optional(
      Type.Union((['validation', 'test', 'selection', 'final'] as const).map((x) => Type.Literal(x))),
    ),
    license: Type.Optional(Type.String({ maxLength: 100 })),
    maxCompletionTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })),
    stopSequences: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 4, uniqueItems: true }),
    ),
    name: Type.String({ minLength: 1, maxLength: 128 }),
    catalogId: Type.Optional(name),
    datasetVersionId: Type.Optional(Id),
    datasetRunId: Type.Optional(Id),
    scorer: Type.Optional(name),
  }),
  operation('deployment', {
    ...PlacementFields,
    gpuCount: Type.Optional(Type.Union(([0, 1, 2, 4, 8] as const).map((v) => Type.Literal(v)))),
    trainingRunId: Type.Optional(Id),
    modelVersionId: Type.Optional(Id),
    modelPage: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    startupProfile: Type.Optional(
      Type.String({ minLength: 1, maxLength: 64, pattern: '^[^\\x00-\\x1f\\x7f]+$' }),
    ),
    contextLength: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })),
    maxCompletionTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })),
    site: Type.Optional(Type.String({ minLength: 1, maxLength: 64, pattern: '^[^\\x00-\\x1f\\x7f]+$' })),
    framework: Type.Optional(Type.Union([Type.Literal('sglang'), Type.Literal('vllm')])),
    resourceProfile: Type.Optional(
      Type.Union(
        (['auto', 'cpu-small', 'gpu-1x', 'gpu-2x', 'gpu-4x', 'gpu-8x'] as const).map((value) =>
          Type.Literal(value),
        ),
      ),
    ),
    ttlSec: Type.Optional(Type.Integer({ minimum: 60, maximum: 86400 })),
  }),
  operation('evaluation', {
    preserveThinking: Type.Optional(Type.Boolean()),
    enableThinking: Type.Optional(Type.Boolean()),
    deploymentRunId: Type.Optional(Id),
    benchmarkRunId: Type.Optional(Id),
    deploymentId: Type.Optional(Id),
    benchmarkVersionId: Type.Optional(benchmarkVersionId),
    resourceProfile: Type.Optional(name),
    caseLimit: Type.Optional(Type.Integer({ minimum: 0 })),
    leaseRunId: Type.Optional(Id),
    leaseId: Type.Optional(Id),
  }),
  operation('model-import', { sourceRef: Type.String({ minLength: 1, maxLength: 100 }) }),
  operation('model-download', {
    url: Type.String({ minLength: 1, maxLength: 512 }),
    revision: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  }),
  operation('model-release', { modelVersionId: Id }),
  operation('lease-acquire', {
    cpu: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    memoryGb: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    gpu: Type.Optional(Type.Integer({ minimum: 0 })),
    profile: Type.Union(
      (['cpu-small', 'cpu-standard', 'cpu-large', 'gpu-1x'] as const).map((x) => Type.Literal(x)),
    ),
    ttlSec: Type.Optional(Type.Integer({ minimum: 1, maximum: 86400 })),
  }),
  operation('lease-release', { leaseRunId: Type.Optional(Id), leaseId: Type.Optional(Id) }),
  operation('benchmark-default', {
    scorer: Type.Union(
      (['exact-text-v1', 'gsm8k-v1', 'multiple-choice-v1'] as const).map((x) => Type.Literal(x)),
    ),
    maxCompletionTokens: Type.Optional(
      Type.Union([Type.Integer({ minimum: 1, maximum: 262144 }), Type.Null()]),
    ),
    stopSequences: Type.Optional(
      Type.Union([
        Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 4, uniqueItems: true }),
        Type.Null(),
      ]),
    ),
  }),
  operation('stop-deployment', { deploymentRunId: Type.Optional(Id), deploymentId: Type.Optional(Id) }),
  operation('chat', {
    preserveThinking: Type.Optional(Type.Boolean()),
    chat_template_kwargs: Type.Optional(
      Type.Object(
        {
          enable_thinking: Type.Optional(Type.Boolean()),
          preserve_thinking: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
    ),
    deploymentRunId: Type.Optional(Id),
    deploymentId: Type.Optional(Id),
    prompt: Type.Optional(Type.String({ minLength: 1, maxLength: 16000 })),
    messages: Type.Optional(Messages),
    temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
    topP: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
    maxTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })),
    disableThinking: Type.Optional(Type.Boolean()),
    enableThinking: Type.Optional(Type.Boolean()),
    stop: Type.Optional(
      Type.Union([
        Type.String({ minLength: 1, maxLength: 64 }),
        Type.Array(Type.String({ minLength: 1, maxLength: 64 }), {
          minItems: 1,
          maxItems: 4,
          uniqueItems: true,
        }),
      ]),
    ),
    seed: Type.Optional(Type.Integer({ minimum: 0, maximum: 2147483647 })),
    presencePenalty: Type.Optional(Type.Number({ minimum: -2, maximum: 2 })),
    frequencyPenalty: Type.Optional(Type.Number({ minimum: -2, maximum: 2 })),
  }),
])
// Only the independent console can redeem a scoped one-time receipt.
export const needsConsoleReceipt = (name: string) =>
  ['project-create', 'artifact-sign', 'artifact-download'].includes(name)
export const workbenchOnly = (name: string) => needsConsoleReceipt(name) || name === 'token-revoke'
export const ConversationCloudInput = Type.Union(
  CloudInput.anyOf.filter((schema) => !workbenchOnly(schema.properties.operation.const)),
)
export type CloudInput = Static<typeof CloudInput> & Record<string, unknown>
/** Persisted legacy records remain readable; these operations cannot create or resume work. */
const retiredOperations = [
  'inspect-model',
  'upload-raw',
  'prepare-data',
  'training-plan',
  'planned-training',
  'token-issue',
] as const
export const isRetiredCloudOperation = (operation: unknown) =>
  retiredOperations.some((value) => value === operation)
type HistoricalCloudInput = { operation: (typeof retiredOperations)[number]; projectId: string } & Record<
  string,
  unknown
>
// Presentation and tool receipts must never copy the raw conversation.
export function cloudReviewInput(input: CloudRecord['input']) {
  return input.operation === 'chat'
    ? Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'prompt' && key !== 'messages'))
    : input
}
export interface CloudRecord {
  id: string
  scope: string
  revision: number
  digest: string
  intentDigest?: string
  attempt?: number
  input: CloudInput | HistoricalCloudInput
  phase: string
  createdAt: string
  updatedAt: string
  observedAt: string | null
  lastError: string | null
  request: { path: string; method: 'GET' | 'POST' | 'DELETE' | 'PATCH'; body?: Record<string, unknown> }
  remoteId: string | null
  observationPath: string | null
  observation: Record<string, unknown> | null
  benchmarkFile?: { path: string; caseCount: number }
  localBenchmarkSnapshotDigest?: string
  benchmarkImportId?: string
  modelVersionId?: string
  serviceName?: string
  nativeJobId?: string
  file?: { path: string; name: string; size: number; sha256: string }
  cancellation?: 'dispatching' | 'requested' | 'unknown' | 'confirmed'
  uploadId?: string
  rawArtifactId?: string
  objectVersion?: string
  locale?: 'en' | 'zh-CN'
  wakeBinding: string | null
  notification: 'none' | 'queued' | 'delivered' | 'refused'
}
export const labels: Record<CloudRecord['input']['operation'], string> = {
  'project-create': '创建项目',
  'member-invite': '邀请成员',
  'member-role': '修改角色',
  'member-remove': '移除成员',
  'invitation-answer': '处理邀请',
  'token-issue': '签发项目凭据',
  'token-revoke': '撤销项目凭据',
  'artifact-download': '下载产物',
  'artifact-sign': '申请产物下载链接',
  'evaluation-scale': '调整评测并发',
  'evaluation-cancel': '取消项目评测',
  'training-cancel': '取消项目训练',
  'benchmark-archive-retry': '重试题集归档',
  'model-import': '导入模型',
  'model-download': '下载模型',
  'model-release': '退役模型',
  'lease-acquire': '预留评测资源',
  'lease-release': '释放评测资源',
  'benchmark-default': '更新评测默认预算',
  'inspect-model': '模型检查',
  'upload-raw': '数据原件上传',
  'prepare-data': '数据质量检查',
  'training-plan': '训练资源规划',
  'planned-training': '模型训练',
  'freeze-benchmark': '评测集登记',
  deployment: '模型部署',
  evaluation: '模型评测',
  'stop-deployment': '停止模型服务',
  chat: '模型试聊',
}
export const states: Record<string, string> = {
  downloading: '下载中',
  validating: '校验中',
  freezing: '冻结题集',
  archiving: '归档中',
  retrying: '归档重试中',
  archived: '已归档',
  prepared: '等待确认',
  submitting: '正在提交',
  accepted: '平台已受理',
  queued: '排队中',
  running: '运行中',
  preparing: '准备中',
  starting: '启动中',
  ready: '已就绪',
  succeeded: '已完成',
  completed: '已完成',
  active: '已预留',
  released: '资源已释放',
  retired: '模型已退役',
  releasing: '正在释放',
  failed: '执行失败',
  rejected: '请求被拒绝',
  unknown: '结果待核对',
  cancelled: '已取消',
  canceled: '已取消',
  deleting: '正在停止',
  stopped: '服务已停止',
  deleted: '服务已停止',
  expired: '已到期',
  blocked: '等待条件就绪',
}
export const done = (phase: string) =>
  [
    'succeeded',
    'completed',
    'ready',
    'failed',
    'cancelled',
    'canceled',
    'deleted',
    'stopped',
    'expired',
    'released',
    'retired',
  ].includes(phase)
export function cleanError(error: unknown) {
  const value = error as { code?: unknown; message?: unknown }
  const code =
    typeof value?.code === 'string' ? value.code : typeof value?.message === 'string' ? value.message : ''
  return /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(code) ? code : 'CLOUD_OPERATION_UNAVAILABLE'
}
function numericMetrics(value: unknown) {
  const metrics = object(value)
  return Object.fromEntries(
    Object.entries(metrics)
      .filter(
        ([key, value]) =>
          /^[a-zA-Z][a-zA-Z0-9_.-]{0,127}$/.test(key) && typeof value === 'number' && Number.isFinite(value),
      )
      .slice(0, 64),
  )
}
/** Bound, field-selected facts only; no provider credentials, signed URLs, prompts or raw datasets. */
export function projection(value: unknown, region: Region = 'cn'): Record<string, unknown> {
  const data = object(value)
  const result: Record<string, unknown> = safeObject(data, [
    'id',
    'job_id',
    'job_type',
    'state',
    'status',
    'phase',
    'native_job_id',
    'readiness',
    'deploymentId',
    'targetId',
    'model_version_id',
    'modelVersionId',
    'benchmarkId',
    'benchmarkVersionId',
    'snapshotDigest',
    'receiptRef',
    'receiptExpiresAt',
    'secretAvailable',
    'projectId',
    'tokenId',
    'name',
    'acknowledged',
    'desiredShards',
    'cloudJobId',
    'requestId',
    'traceId',
    'terminal',
    'pollAfterSeconds',
    'createdAt',
    'finishedAt',
    'benchmarkName',
    'lastSuccessfulObservationAt',
    'resourceReleasedAt',
    'maxCompletionTokens',
    'leaseId',
    'releaseRequested',
    'importId',
    'releasedAt',
    'completedCases',
    'totalCases',
    'granularity',
    'observedAt',
    'verifiedAt',
    'expiresAt',
    'as_of',
    'status_url',
  ])
  delete result.status_url
  for (const key of [
    'stageProgress',
    'reason',
    'generation',
    'weightPreparation',
    'resourceLease',
    'model',
    'result',
    'progress',
    'counts',
    'training_compatibility',
    'summaryMetrics',
    'trainer_summary',
    'platform',
  ]) {
    if (data[key] && typeof data[key] === 'object' && !Array.isArray(data[key])) {
      const nested = object(data[key])
      result[key] = safeObject(
        nested,
        [
          'phase',
          'errorNumber',
          'causeErrorNumber',
          'code',
          'causeCode',
          'category',
          'observedAt',
          'stage',
          'message',
          'nextAction',
          'evidenceState',
          'retryable',
          'retryAction',
          'retryAfterSeconds',
          'failedStage',
          'executorStage',
          'errorType',
          'attempts',
          'exitCode',
          'unit',
          'completed',
          'percent',
          'maxCompletionTokens',
          'temperature',
          'bytes',
          'totalBytes',
          'speedBps',
          'leaseId',
          'allocatedShards',
          'maxShards',
          'resourceProfile',
          'expiresAt',
          'modelVersionId',
          'sourceRef',
          'name',
          'revision',
          'manifestSha256',
          'manifestVersion',
          'requestedRevision',
          'resolvedRevision',
          'site',
          'total_bytes',
          'speed_bps',
          'model_revision_id',
          'dataset_revision_id',
          'training_plan_id',
          'native_job_id',
          'model_version_id',
          'dataset_version_id',
          'trained_steps',
          'checkpoint',
          'status',
          'state',
          'quality_status',
          'accepted',
          'rejected',
          'total',
          'valid',
          'epoch_total',
          'epoch',
          'epoch_step',
          'epoch_steps_total',
          'global_step',
          'total_steps',
          'step_seconds_p50',
          'as_of',
          'estimated_finish_at',
          'unavailable_reason',
          'last_loss',
          'log_updated_at',
          'accuracy',
          'score',
          'passed',
          'failed',
          'caseCount',
        ].filter(
          (field) => nested[field] === null || ['string', 'number', 'boolean'].includes(typeof nested[field]),
        ),
      )
      if (key === 'result' && nested.checkpoint && typeof nested.checkpoint === 'object')
        (result[key] as Record<string, unknown>).checkpoint = safeObject(nested.checkpoint, [
          'artifact_ref',
          'sha256',
          'global_step',
          'step',
          'format',
        ])
    }
  }
  if (Object.hasOwn(data, 'queue')) result.queue = queueFacts(data.queue)
  for (const key of ['lastError', 'modelArchive'])
    if (data[key] && typeof data[key] === 'object')
      result[key] = safeObject(data[key], [
        'position',
        'scope',
        'observedAt',
        'estimatedWaitSeconds',
        'requestExpiresAt',
        'estimateBasis',
        'activeLeaseExpiresAt',
        'code',
        'errorNumber',
        'stage',
        'message',
        'nextAction',
        'evidenceState',
        'causeErrorNumber',
        'failedStage',
        'executorStage',
        'errorType',
        'attempts',
        'exitCode',
        'requestedContextLength',
        'modelContextLimit',
        'state',
        'transferId',
        'attempt',
        'phase',
        'bytes',
        'totalBytes',
        'percent',
        'speedBps',
        'causeCode',
        'causeObservedAt',
      ])
  for (const key of ['reason', 'lastError']) {
    if (result[key]) result[key] = diagnosticEvidence(object(result[key]))
  }
  if (data.schedulingBlocker) result.schedulingBlocker = publicEvidence(data.schedulingBlocker)
  if (data.partialMetrics && typeof data.partialMetrics === 'object') {
    const partial = object(data.partialMetrics)
    result.partialMetrics = {
      ...safeObject(partial, ['completedCases', 'totalCases']),
      summaryMetrics: numericMetrics(partial.summaryMetrics),
    }
  }
  if (data.summaryMetrics) result.summaryMetrics = numericMetrics(data.summaryMetrics)
  if (typeof data.quality_status === 'string') result.quality_status = data.quality_status.slice(0, 64)
  if (Array.isArray(data.series))
    result.series = data.series.slice(0, 10).map((raw) => {
      const row = object(raw)
      return {
        name: String(row.name ?? '').slice(0, 64),
        points: Array.isArray(row.points)
          ? row.points.slice(-500).map((rawPoint) => {
              const point = object(rawPoint)
              if (!Number.isSafeInteger(point.step) || !Number.isFinite(point.value))
                throw new Error('UPSTREAM_METRICS_INVALID')
              return { step: Number(point.step), value: Number(point.value) }
            })
          : [],
      }
    })
  if (Array.isArray(data.stages))
    result.stages = data.stages.slice(0, 32).map((raw) => safeObject(raw, ['stage', 'phase', 'state']))
  if (Array.isArray(data.reasonCodes))
    result.reasonCodes = data.reasonCodes
      .filter((value) => typeof value === 'string')
      .slice(0, 32)
      .map((value) => value.slice(0, 128))
  if (data.gpu && typeof data.gpu === 'object')
    result.gpu = safeObject(data.gpu, ['state', 'device_count', 'observed_at'])
  if (data.endpoint && typeof data.endpoint === 'object')
    result.endpoint = safeObject(data.endpoint, ['modelName', 'protocol'])
  if (typeof data.inferenceUrl === 'string') {
    const url = new URL(data.inferenceUrl, platformOrigin(region))
    if (url.origin === platformOrigin(region) && !url.username && !url.password && !url.search && !url.hash)
      result.inferenceUrl = url.href
  }
  Object.assign(result, deploymentThinking(data))
  for (const key of ['enableThinking', 'preserveThinking'])
    if (typeof data[key] === 'boolean') result[key] = data[key]
  if (data.shardMetrics) result.shardMetrics = metricEvidence(data.shardMetrics)
  for (const key of [
    'modelContextLimit',
    'inferenceReadTimeoutSeconds',
    'resourceProfile',
    'gpuCount',
    'site',
    'servingProfile',
    'framework',
    'startupParameters',
    'modelReleaseId',
    'nativeModelId',
    'nativeInstanceId',
    'accessScope',
    'message',
    'errorMessage',
    'cancellationRequested',
    'lengthLimitedCases',
    'telemetryCoverage',
    'weightPreparation',
  ])
    if (data[key] !== undefined) result[key] = publicEvidence(data[key])
  for (const key of [
    'generation',
    'projectToken',
    'requestTrace',
    'shards',
    'diagnostics',
    'resourceTime',
    'resources',
    'usage',
    'observedModel',
    'blockers',
  ])
    if (data[key] !== undefined) result[key] = publicEvidence(data[key])
  return { ...result, ...thinkingDiagnostics(data.thinkingDiagnostics), ...placementEvidence(data) }
}
