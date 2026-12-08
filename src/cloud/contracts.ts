import { Type, type Static, type TProperties } from '@sinclair/typebox'
import { object } from '../contracts/queries.js'
import { safeObject } from '../training/contracts.js'

export const Id = Type.String({ pattern: '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$' })
const name = Type.String({ minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9_.@/-]+$' })
const operation = <T extends string, P extends TProperties>(value: T, fields: P) =>
  Type.Object({ operation: Type.Literal(value), projectId: Id, ...fields }, { additionalProperties: false })
export const CloudInput = Type.Union([
  operation('inspect-model', { source: Type.Union([
    Type.Object({ type: Type.Literal('artifact'), modelRevisionId: Id }, { additionalProperties: false }),
    Type.Object({ type: Type.Literal('hf'), repoId: Type.String({ pattern: '^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$', maxLength: 256 }), revision: Type.String({ pattern: '^[a-f0-9]{40}$' }) }, { additionalProperties: false }),
  ]), format: Type.Optional(Type.Union([Type.Literal('base'), Type.Literal('merged')])) }),
  operation('upload-raw', { path: Type.String({ minLength: 1, maxLength: 4096 }), format: Type.Union([Type.Literal('csv'), Type.Literal('jsonl')]) }),
  operation('prepare-data', { uploadRunId: Id, inputFormat: Type.Union([Type.Literal('csv'), Type.Literal('jsonl')]),
    fieldMapping: Type.Object({ instruction: Type.String({ minLength: 1, maxLength: 64 }), output: Type.String({ minLength: 1, maxLength: 64 }), input: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })) }, { additionalProperties: false }),
    split: Type.Optional(Type.Union([Type.Literal('train'), Type.Literal('dev'), Type.Literal('test')])) }),
  operation('training-plan', { inspectionRunId: Id, dataRunId: Id, recipeRevision: name, hardwareProfileId: name }),
  operation('planned-training', { planRunId: Id }),
  operation('freeze-benchmark', { localBenchmarkRunId: Type.Optional(Id), cases: Type.Optional(Type.Array(Type.Object({ caseId: Type.String({ minLength: 1, maxLength: 160 }), prompt: Type.String({ minLength: 1, maxLength: 16000 }), answer: Type.String({ minLength: 1, maxLength: 4000 }) }, { additionalProperties: false }), { minItems: 1, maxItems: 1000 })), split: Type.Optional(Type.Union(['validation', 'test', 'selection', 'final'].map(x => Type.Literal(x)))), license: Type.Optional(Type.String({ maxLength: 100 })), maxCompletionTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 8192 })), stopSequences: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 64 }), { maxItems: 4, uniqueItems: true })), name: Type.String({ minLength: 1, maxLength: 128 }), catalogId: Type.Optional(name), datasetRunId: Type.Optional(Id), scorer: Type.Optional(name) }),
  operation('deployment', { trainingRunId: Type.Optional(Id), modelVersionId: Type.Optional(Id), modelPage: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    startupProfile: Type.Optional(name), contextLength: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })), maxCompletionTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 262144 })), site: Type.Optional(name), framework: Type.Optional(Type.Union([Type.Literal('sglang'), Type.Literal('vllm')])),
    resourceProfile: Type.Optional(Type.Union(['auto', 'cpu-small', 'gpu-1x', 'gpu-2x', 'gpu-4x', 'gpu-8x'].map(value => Type.Literal(value)))), ttlSec: Type.Optional(Type.Integer({ minimum: 60, maximum: 86400 })) }),
  operation('evaluation', { deploymentRunId: Id, benchmarkRunId: Id, resourceProfile: Type.Optional(name), caseLimit: Type.Optional(Type.Integer({ minimum: 0 })), leaseRunId: Type.Optional(Id) }),
  operation('model-import', { sourceRef: Type.String({ minLength: 1, maxLength: 100 }) }),
  operation('model-download', { url: Type.String({ minLength: 1, maxLength: 512 }), revision: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })) }),
  operation('model-release', { modelVersionId: Id }),
  operation('lease-acquire', { profile: Type.Union(['cpu-small', 'cpu-standard', 'cpu-large', 'gpu-1x'].map(x => Type.Literal(x))), ttlSec: Type.Optional(Type.Integer({ minimum: 1, maximum: 86400 })) }),
  operation('lease-release', { leaseRunId: Id }),
  operation('benchmark-default', { scorer: Type.Union(['exact-text-v1', 'gsm8k-v1', 'multiple-choice-v1'].map(x => Type.Literal(x))), maxCompletionTokens: Type.Union([Type.Integer({ minimum: 1, maximum: 8192 }), Type.Null()]) }),
  operation('stop-deployment', { deploymentRunId: Id }),
  operation('chat', { deploymentRunId: Id, prompt: Type.String({ minLength: 1, maxLength: 4096 }), maxTokens: Type.Optional(Type.Integer({ minimum: 1, maximum: 512 })) }),
])
export type CloudInput = Static<typeof CloudInput> & Record<string, unknown>
export interface CloudRecord {
  id: string; scope: string; revision: number; digest: string; intentDigest?: string; attempt?: number; input: CloudInput
  phase: string; createdAt: string; updatedAt: string; observedAt: string | null; lastError: string | null
  request: { path: string; method: 'POST' | 'DELETE' | 'PATCH'; body?: Record<string, unknown> }
  remoteId: string | null; observationPath: string | null; observation: Record<string, unknown> | null
  localBenchmarkSnapshotDigest?: string
  modelVersionId?: string; nativeJobId?: string; file?: { path: string; name: string; size: number; sha256: string }
  cancellation?: 'dispatching' | 'requested' | 'unknown' | 'confirmed'
  uploadId?: string; rawArtifactId?: string; objectVersion?: string
  wakeBinding: string | null; notification: 'none' | 'queued' | 'delivered' | 'refused'
}
export const labels: Record<string, string> = {
  'model-import': '导入模型', 'model-download': '下载模型', 'model-release': '退役模型', 'lease-acquire': '预留评测资源', 'lease-release': '释放评测资源', 'benchmark-default': '更新评测默认预算', 'inspect-model': '模型检查', 'upload-raw': '数据原件上传', 'prepare-data': '数据质量检查',
  'training-plan': '训练资源规划', 'planned-training': '模型训练', 'freeze-benchmark': '评测集登记',
  deployment: '模型部署', evaluation: '模型评测', 'stop-deployment': '停止模型服务', chat: '模型试聊',
}
export const states: Record<string, string> = {
  prepared: '等待确认', submitting: '正在提交', accepted: '平台已受理', queued: '排队中',
  running: '运行中', preparing: '准备中', starting: '启动中', ready: '已就绪', succeeded: '已完成', completed: '已完成', active: '已预留', released: '资源已释放', retired: '模型已退役', releasing: '正在释放',
  failed: '执行失败', rejected: '请求被拒绝', unknown: '结果待核对', cancelled: '已取消', canceled: '已取消',
  deleting: '正在停止', deleted: '服务已停止', expired: '已到期', blocked: '等待条件就绪',
}
export const done = (phase: string) => ['succeeded', 'completed', 'ready', 'failed', 'cancelled', 'canceled', 'deleted', 'expired', 'released', 'retired'].includes(phase)
export function cleanError(error: unknown) {
  const value = error as { code?: unknown; message?: unknown }
  const code = typeof value?.code === 'string' ? value.code : typeof value?.message === 'string' ? value.message : ''
  return /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(code) ? code : 'CLOUD_OPERATION_UNAVAILABLE'
}
/** Bound, field-selected facts only; no provider credentials, signed URLs, prompts or raw datasets. */
export function projection(value: unknown): Record<string, unknown> {
  const data = object(value)
  const result: Record<string, unknown> = safeObject(data, ['id', 'job_id', 'job_type', 'state', 'status', 'phase', 'native_job_id', 'readiness',
    'deploymentId', 'targetId', 'model_version_id', 'modelVersionId', 'benchmarkId', 'benchmarkVersionId', 'snapshotDigest',
    'cloudJobId', 'traceId', 'terminal', 'pollAfterSeconds', 'lastSuccessfulObservationAt', 'resourceReleasedAt', 'maxCompletionTokens', 'leaseId', 'releaseRequested', 'importId', 'releasedAt', 'completedCases', 'totalCases', 'granularity', 'observedAt', 'verifiedAt', 'expiresAt', 'as_of', 'status_url'])
  delete result.status_url
  for (const key of ['stageProgress', 'reason', 'generation', 'weightPreparation', 'resourceLease', 'model', 'result', 'progress', 'counts', 'training_compatibility', 'summaryMetrics', 'trainer_summary', 'platform']) {
    if (data[key] && typeof data[key] === 'object' && !Array.isArray(data[key])) {
      const nested = object(data[key])
      result[key] = safeObject(nested, [
      'errorNumber', 'causeErrorNumber', 'code', 'causeCode', 'category', 'observedAt', 'stage', 'message', 'nextAction', 'evidenceState', 'retryable', 'retryAction', 'retryAfterSeconds', 'exitCode', 'unit', 'completed', 'percent', 'maxCompletionTokens', 'temperature', 'bytes', 'totalBytes', 'speedBps', 'leaseId', 'allocatedShards', 'maxShards', 'resourceProfile', 'expiresAt', 'modelVersionId', 'sourceRef', 'name', 'revision', 'manifestSha256', 'manifestVersion', 'requestedRevision', 'resolvedRevision', 'site', 'total_bytes', 'speed_bps', 'model_revision_id', 'dataset_revision_id', 'training_plan_id', 'native_job_id', 'model_version_id', 'dataset_version_id',
      'trained_steps', 'checkpoint', 'status', 'state', 'quality_status', 'accepted', 'rejected', 'total', 'valid',
      'epoch_total', 'epoch', 'epoch_step', 'epoch_steps_total', 'global_step', 'total_steps', 'step_seconds_p50',
      'as_of', 'estimated_finish_at', 'unavailable_reason', 'last_loss', 'log_updated_at', 'accuracy', 'score', 'passed', 'failed', 'caseCount',
      ].filter(field => nested[field] === null || ['string', 'number', 'boolean'].includes(typeof nested[field])))
      if (key === 'result' && nested.checkpoint && typeof nested.checkpoint === 'object')
        (result[key] as Record<string, unknown>).checkpoint = safeObject(nested.checkpoint, ['artifact_ref', 'sha256', 'global_step', 'step', 'format'])
    }
  }
  if (typeof data.quality_status === 'string') result.quality_status = data.quality_status.slice(0, 64)
  if (Array.isArray(data.series)) result.series = data.series.slice(0, 10).map(raw => {
    const row = object(raw)
    return { name: String(row.name ?? '').slice(0, 64), points: Array.isArray(row.points) ? row.points.slice(-500).map(rawPoint => {
      const point = object(rawPoint)
      if (!Number.isSafeInteger(point.step) || !Number.isFinite(point.value)) throw new Error('UPSTREAM_METRICS_INVALID')
      return { step: Number(point.step), value: Number(point.value) }
    }) : [] }
  })
  if (Array.isArray(data.stages)) result.stages = data.stages.slice(0, 32).map(raw => safeObject(raw, ['stage', 'phase', 'state']))
  if (Array.isArray(data.reasonCodes)) result.reasonCodes = data.reasonCodes.filter(value => typeof value === 'string').slice(0, 32).map(value => value.slice(0, 128))
  if (data.gpu && typeof data.gpu === 'object') result.gpu = safeObject(data.gpu, ['state', 'device_count', 'observed_at'])
  if (data.endpoint && typeof data.endpoint === 'object') result.endpoint = safeObject(data.endpoint, ['modelName', 'protocol'])
  if (typeof data.inferenceUrl === 'string') {
    const url = new URL(data.inferenceUrl, 'https://aicloud.agnes-ai.cn')
    if (url.origin === 'https://aicloud.agnes-ai.cn' && !url.username && !url.password && !url.search && !url.hash) result.inferenceUrl = url.href
  }
  return result
}
