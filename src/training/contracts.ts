import { isThinkingPolicy, type ThinkingPolicy } from '../contracts/thinking-policy.js'
import { historySummary } from '../queries/visual-training.js'
import { platformWarnings } from '../contracts/diagnostics.js'
import { queueFacts } from '../contracts/queue.js'
import { computeSnapshot } from '../queries/visual-training.js'
import { placementEvidence } from '../contracts/placement-evidence.js'
import type { Placement } from '../contracts/placement.js'
import { publicEvidence } from '../contracts/evidence.js'
import { trainerTelemetry } from './live-observation.js'
import { createHash } from 'node:crypto'
import { UUID, object } from '../contracts/queries.js'

export const trainingTerminal: ReadonlySet<string> = new Set(['succeeded', 'failed', 'cancelled', 'canceled'])

export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('UPSTREAM_CONTRACT_MISMATCH')
  return value.toLowerCase()
}
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const now = () => new Date().toISOString()
export interface TrainingSpec extends Placement {
  projectId: string
  modelId: string
  datasetId: string
  modelPage: number
  datasetPage: number
  projectName: string
  modelName: string
  datasetName: string
  goal: string
  successCriteria: string
  planId: string
  recipeId?: string
  thinkingPolicy?: ThinkingPolicy
  trainingObjective?: string
  updateMethod?: string
  trainingOptions?: Record<string, string | number | boolean>
}
export interface UploadSpec {
  projectId: string
  path: string
  name: string
  size: number
  sha256: string
  source: 'workspace' | 'attachment'
  requestEncoding?: 'project-v1'
  purpose?: 'evaluation'
  format?: 'benchmark-cases-v1'
  trainingFormat?: 'alpaca-pairwise-v1'
  conversion?: {
    encoding?: 'project-cases-v1' | 'legacy-nested-v1'
    inputFormat: 'alpaca-sft-v1' | 'benchmark-cases-v1'
    sourceSize: number
    sourceSha256: string
    samples: number
  }
}
export interface RecordBase {
  id: string
  scope: string
  revision: number
  digest: string
  createdAt: string
  updatedAt: string
  phase: string
  lastError: string | null
  errorEvidence?: Record<string, unknown> | null
  locale?: 'en' | 'zh-CN'
  wakeBinding: string | null
  notification: 'none' | 'pending' | 'queued' | 'delivered' | 'refused'
}
export interface TrainingRecord extends RecordBase {
  kind: 'training'
  spec: TrainingSpec
  remoteId: string | null
  remoteState: string | null
  observedAt: string | null
  observation: Record<string, unknown> | null
  artifacts: Record<string, unknown>[]
  artifactsState: 'pending' | 'ready' | 'unavailable'
  result: Record<string, unknown> | null
  cancellation: 'none' | 'dispatching' | 'requested' | 'unknown' | 'confirmed'
  resourceClosure: 'not-requested' | 'platform-managed-unconfirmed' | 'release-observed'
  observer: 'active' | 'paused'
}
export interface UploadRecord extends RecordBase {
  kind: 'upload'
  spec: UploadSpec
  remoteId: string | null
  transferredBytes: number
  lastHttpStatus?: number
  dataset: Record<string, unknown> | null
  strategy: 'multipart' | 'direct' | null
}
export type RunRecord = TrainingRecord | UploadRecord
export function safeObject(value: unknown, keys: string[]) {
  const row = object(value)
  return Object.fromEntries(
    keys
      .filter((key) => key in row)
      .map((key) => {
        const value = row[key]
        if (
          !(
            value === null ||
            typeof value === 'boolean' ||
            (typeof value === 'string' && value.length <= 2048) ||
            (typeof value === 'number' && Number.isFinite(value))
          )
        )
          throw new Error('UPSTREAM_CONTRACT_MISMATCH')
        return [key, value]
      }),
  )
}
export function jobObservation(value: unknown) {
  const data = object(value)
  const id = uuid(data.id)
  if (
    typeof data.state !== 'string' ||
    data.state.length > 64 ||
    typeof data.phase !== 'string' ||
    data.phase.length > 128
  )
    throw new Error('UPSTREAM_CONTRACT_MISMATCH')
  const stages = Array.isArray(data.stages)
    ? data.stages.slice(0, 32).map((item) => {
        const s = object(item)
        return { stage: String(s.stage ?? '').slice(0, 128), phase: String(s.phase ?? '').slice(0, 64) }
      })
    : []
  const summary = (value: unknown): Record<string, unknown> | null => {
    let trainer: Record<string, unknown> | null = null
    if (value && typeof value === 'object') {
      const t = object(value)
      const samples = (value: unknown) =>
        Array.isArray(value)
          ? value.slice(-500).map((item) => {
              const point = object(item)
              if (
                typeof point.step !== 'number' ||
                !Number.isFinite(point.step) ||
                point.step < 0 ||
                typeof point.loss !== 'number' ||
                !Number.isFinite(point.loss)
              )
                throw new Error('UPSTREAM_CONTRACT_MISMATCH')
              return {
                step: point.step,
                loss: point.loss,
                ...(typeof point.learning_rate === 'number' && Number.isFinite(point.learning_rate)
                  ? { learning_rate: point.learning_rate }
                  : {}),
              }
            })
          : []
      const options = t.effective_options
        ? safeObject(t.effective_options, [
            'learning_rate',
            'num_train_epochs',
            'per_device_train_batch_size',
            'max_steps',
            'lora_rank',
          ])
        : {}
      if (Object.values(options).some((v) => typeof v !== 'number' || !Number.isFinite(v)))
        throw new Error('UPSTREAM_CONTRACT_MISMATCH')
      trainer = {
        ...safeObject(t, ['global_step', 'epoch', 'last_loss', 'log_updated_at']),
        ...(Array.isArray(t.trend) ? { trend: samples(t.trend) } : {}),
        evaluation: samples(t.evaluation),
        effective_options: options,
      }
    }
    return trainer
  }
  const trainer = summary(data.trainer_summary)
  const snapshot = computeSnapshot(data.compute_snapshot)
  const checkpoint =
    data.latest_checkpoint && typeof data.latest_checkpoint === 'object'
      ? object(data.latest_checkpoint)
      : undefined
  const output = data.output && typeof data.output === 'object' ? object(data.output) : undefined
  const version = output?.model_version_id
  const config =
    data.reproducible_config && typeof data.reproducible_config === 'object'
      ? object(data.reproducible_config)
      : undefined
  const rawOptions = config?.effective_options
  const effective =
    rawOptions && typeof rawOptions === 'object'
      ? Object.fromEntries(
          Object.entries(rawOptions).filter(
            ([k, v]) =>
              [
                'learning_rate',
                'max_steps',
                'num_train_epochs',
                'lora_rank',
                'per_device_train_batch_size',
                'gradient_accumulation_steps',
              ].includes(k) &&
              typeof v === 'number' &&
              Number.isFinite(v),
          ),
        )
      : undefined
  const objective = data.training_objective ?? config?.training_objective
  const method = data.update_method ?? config?.update_method
  return {
    ...(Object.hasOwn(data, 'queue') ? { queue: queueFacts(data.queue) } : {}),
    ...historySummary(data),
    ...(isThinkingPolicy(data.thinkingPolicy) ? { thinkingPolicy: data.thinkingPolicy } : {}),
    ...(snapshot ? { compute_snapshot: snapshot } : {}),
    ...(typeof version === 'string' && UUID.test(version) && data.state === 'succeeded'
      ? { outputModelId: version }
      : {}),
    ...(checkpoint && Number.isSafeInteger(checkpoint.step) ? { checkpointStep: checkpoint.step } : {}),
    ...(typeof objective === 'string' && ['sft', 'cpt', 'dpo', 'grpo'].includes(objective)
      ? { trainingObjective: objective }
      : {}),
    ...(typeof method === 'string' && ['lora', 'qlora', 'full', 'freeze'].includes(method)
      ? { updateMethod: method }
      : {}),
    ...(effective ? { observedOptions: effective } : {}),
    ...(config ? safeObject(config, ['model_version_id', 'dataset_version_id', 'recipe_id']) : {}),
    ...placementEvidence(data),
    round_id: typeof data.round_id === 'string' ? uuid(data.round_id) : null,
    attempt_id: typeof data.attempt_id === 'string' ? uuid(data.attempt_id) : null,
    id,
    rounds: Array.isArray(data.rounds)
      ? data.rounds.slice(-64).map((raw) => {
          const row = object(raw)
          return { round_id: uuid(row.round_id), ...safeObject(row, ['ordinal', 'state']) }
        })
      : [],
    attempts: Array.isArray(data.attempts)
      ? data.attempts.slice(-64).map((raw) => {
          const row = object(raw)
          return {
            attempt_id: uuid(row.attempt_id),
            ...safeObject(row, ['state']),
            trainer_summary: summary(row.trainer_summary),
          }
        })
      : [],
    ...safeObject(data, [
      'name',
      'model_name',
      'dataset_name',
      'model_version_id',
      'dataset_version_id',
      'recipe_id',
      'created_at',
      'updated_at',
    ]),
    state: data.state,
    phase: data.phase,
    stages,
    observed_at: typeof data.observed_at === 'string' ? data.observed_at.slice(0, 128) : null,
    poll_after_seconds: Number.isFinite(data.poll_after_seconds)
      ? Math.max(2, Math.min(60, Number(data.poll_after_seconds)))
      : 5,
    ...safeObject(data, ['trainer_source', 'availabilityReason']),
    telemetry: trainerTelemetry(data.telemetry),
    trainer_state: data.trainer_state === 'available' ? 'available' : 'unavailable',
    trainer_summary: trainer,
    gpu:
      data.gpu && typeof data.gpu === 'object'
        ? safeObject(data.gpu, ['state', 'device_count', 'observed_at'])
        : null,
    progress:
      data.progress && typeof data.progress === 'object'
        ? safeObject(data.progress, [
            'percent',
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
          ])
        : null,
    harness_job_id: typeof data.harness_job_id === 'string' ? uuid(data.harness_job_id) : null,
  }
}
export function artifactPage(value: unknown) {
  const data = object(value)
  if (!Array.isArray(data.items) || data.items.length > 500) throw new Error('UPSTREAM_CONTRACT_MISMATCH')
  return {
    items: data.items.map((item) => {
      const a = object(item)
      const d = object(a.digest)
      if (
        typeof a.artifact_id !== 'string' ||
        a.artifact_id.length > 256 ||
        d.algorithm !== 'sha256' ||
        typeof d.value !== 'string' ||
        !/^[a-f0-9]{64}$/.test(d.value)
      )
        throw new Error('UPSTREAM_CONTRACT_MISMATCH')
      return {
        artifact_id: a.artifact_id,
        name: String(a.name ?? '').slice(0, 256),
        type: String(a.type ?? '').slice(0, 64),
        digest: { algorithm: 'sha256', value: d.value },
      }
    }),
    next_page:
      Number.isSafeInteger(data.next_page) && Number(data.next_page) > 0 ? Number(data.next_page) : null,
    truncated: false,
  }
}
/** Manifest receipts and exported training results are distinct public responses. */
export function trainingResult(value: unknown) {
  const data = object(value)
  const warnings = platformWarnings(data.qualityWarnings)
  const quality: { qualityWarnings?: typeof warnings } = warnings ? { qualityWarnings: warnings } : {}
  if (
    typeof data.version_id === 'string' &&
    typeof data.manifest_sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(data.manifest_sha256)
  )
    return {
      kind: 'manifest-receipt' as const,
      ...quality,
      versionId: uuid(data.version_id),
      manifestSha256: data.manifest_sha256,
      manifestVersion: String(data.manifest_version ?? '').slice(0, 128),
      artifactId: String(data.artifact_id ?? '').slice(0, 256),
    }
  if (data.schema === 'agh-eval.training-result/v1' && data.status === 'succeeded') {
    const platform = data.platform && typeof data.platform === 'object' ? object(data.platform) : {}
    return {
      kind: 'training-result' as const,
      ...quality,
      schema: data.schema,
      jobId: uuid(data.jobId),
      method: String(data.method ?? '').slice(0, 128),
      finishedAt: String(data.finishedAt ?? '').slice(0, 128),
      baseModel: publicEvidence(data.baseModel),
      dataset: publicEvidence(data.dataset),
      metrics:
        data.metrics && typeof data.metrics === 'object'
          ? Object.fromEntries(
              Object.entries(data.metrics).filter(
                ([k, v]) =>
                  /^[a-zA-Z][a-zA-Z0-9_.-]{0,127}$/.test(k) && typeof v === 'number' && Number.isFinite(v),
              ),
            )
          : {},
      artifact: publicEvidence(data.artifact),
      serving: publicEvidence(data.serving),
      platform: safeObject(platform, ['model_version_id', 'dataset_version_id']),
    }
  }
  throw new Error('TRAINING_RESULT_CONTRACT_UNCONFIRMED')
}
