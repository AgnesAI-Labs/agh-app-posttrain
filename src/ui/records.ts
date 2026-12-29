import { UUID } from '../contracts/queries.js'
import type { RunRecord } from '../training/contracts.js'
import { isRetiredCloudOperation, type CloudRecord } from '../cloud/contracts.js'
import type { EvalBenchmarkRecord } from '../eval-benchmark.js'
import { redact } from '../queries/failures.js'

/** Only already-validated domain facts; never source paths, request bytes or signed links. */
function evidence(value: unknown, depth = 0, stringLimit = 2048): unknown {
  if (depth > 8) return null
  if (typeof value === 'string') return redact(value).slice(0, stringLimit)
  if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
    return value
  if (Array.isArray(value)) return value.slice(-128).map((v) => evidence(v, depth + 1))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([k]) =>
            !/^(?:token|secret|password|credential|authorization|api[_-]?key|url|download_url|inferenceUrl|path|directory|cases|prompt|messages)$/i.test(
              k,
            ),
        )
        .slice(0, 64)
        .map(([k, v]) => [
          k,
          evidence(
            v,
            depth + 1,
            depth === 1 && k === 'reply' ? 8192 : depth === 1 && k === 'reasoning_content' ? 32000 : 2048,
          ),
        ]),
    )
  return null
}
export function consoleRecord(record: RunRecord | CloudRecord | EvalBenchmarkRecord) {
  const r = record as Partial<CloudRecord> &
      Partial<EvalBenchmarkRecord> &
      Partial<import('../training/contracts.js').RecordBase> & {
        kind?: string
        spec?: Record<string, unknown>
        artifactsState?: string
        result?: unknown
        resourceClosure?: string
        transferredBytes?: number
        dataset?: unknown
        operation?: string
      },
    kind = r.kind ?? ((r.operation ?? r.input?.operation) ? 'cloud' : 'benchmark')
  const spec: Record<string, unknown> = r.spec ?? r.input ?? {}
  const out: Record<string, unknown> & { configuration: Record<string, unknown> } = {
    runId: r.id,
    kind,
    retired: isRetiredCloudOperation(r.input?.operation),
    operation: r.input?.operation,
    phase: r.phase,
    remoteId: r.remoteId ?? r.versionId ?? null,
    benchmarkImportId: r.benchmarkImportId,
    projectId: spec.projectId ?? null,
    name:
      kind === 'training'
        ? spec.modelName
        : kind === 'upload'
          ? spec.name
          : (r.name ?? spec.name ?? r.input?.operation),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    observedAt: r.observedAt ?? null,
    lastError: r.lastError,
    errorEvidence: r.errorEvidence,
    specDigest: r.digest,
    configuration: Object.fromEntries(
      [
        'gpuModel',
        'gpuCount',
        'preferredGpuModels',
        'projectId',
        'projectName',
        'modelId',
        'modelName',
        'datasetId',
        'datasetName',
        'goal',
        'successCriteria',
        'recipeId',
        'trainingObjective',
        'updateMethod',
        'trainingOptions',
        'modelVersionId',
        'startupProfile',
        'framework',
        'site',
        'resourceProfile',
        'contextLength',
        'ttlSec',
        'cpu',
        'memoryGb',
        'gpu',
        'profile',
        'subject',
        'role',
        'tokenId',
        'artifactId',
        'jobId',
        'cloudJobId',
        'deploymentId',
        'deploymentRunId',
        'benchmarkRunId',
        'benchmarkVersionId',
        'leaseId',
        'datasetVersionId',
        'catalogId',
        'desiredShards',
        'accept',
        'maxCompletionTokens',
        'maxTokens',
        'disableThinking',
        'enableThinking',
        'preserveThinking',
        'stop',
        'seed',
        'presencePenalty',
        'frequencyPenalty',
        'temperature',
        'topP',
        'caseLimit',
        'scorer',
        'split',
        'format',
        'trainingFormat',
        'size',
      ]
        .filter((k) => spec[k] !== undefined)
        .map((k) => [k, spec[k]]),
    ),
  }
  if (r.kind === 'training')
    Object.assign(out, {
      observation: r.observation,
      artifactsState: r.artifactsState,
      result: r.result,
      resourceClosure: r.resourceClosure,
    })
  else if (r.kind === 'upload')
    Object.assign(out, {
      transferredBytes: r.transferredBytes,
      size: spec.size,
      dataset: r.dataset,
      progress: Number(spec.size)
        ? {
            completed: r.transferredBytes,
            total: Number(spec.size),
            percent: Math.min(100, (Number(r.transferredBytes) / Number(spec.size)) * 100),
            unit: 'bytes',
          }
        : null,
    })
  else if (r.input) {
    out.observation =
      r.input.operation === 'chat' && r.observation?.finish_reason === 'length'
        ? { ...r.observation, replyTruncated: true }
        : r.observation
    // Include resolved platform identities when the form used a local run reference.
    const body = r.request?.body as Record<string, unknown> & {
      target?: { deploymentId?: string }
      runnerSpec?: { scorer?: string }
    }
    if (r.input.operation === 'deployment' && body) {
      out.configuration.modelVersionId ??= body.model_version_id
      out.configuration.ttlSec ??= body.ttl_sec
      out.configuration.resourceProfile ??= body.resource_profile
    }
    if (r.input.operation === 'evaluation' && body) {
      out.configuration.deploymentId ??= body.target?.deploymentId
      out.configuration.benchmarkVersionId ??= body.benchmarkVersionId
      if (typeof body.runnerSpec?.scorer === 'string') out.configuration.scorer ??= body.runnerSpec.scorer
    }
  } else
    Object.assign(out, {
      configuration: { name: r.name, caseCount: r.caseCount },
      caseCount: r.caseCount,
      versionId: r.versionId,
      snapshotDigest: r.snapshotDigest,
      benchmarkId: r.benchmarkId,
    })
  const safe = evidence(out) as Record<string, unknown> & {
    observation?: {
      reasoning_content?: string
      reasoningTruncated?: boolean
      aggregate?: unknown
      progress?: unknown
      trainer_summary?: { global_step?: unknown; last_loss?: unknown } | null
    }
  }
  if (r.input?.operation === 'chat' && safe.observation?.reasoning_content) {
    while (safe.observation.reasoning_content && Buffer.byteLength(JSON.stringify(safe)) > 60000) {
      safe.observation.reasoning_content = safe.observation.reasoning_content.slice(
        0,
        Math.floor(safe.observation.reasoning_content.length / 2),
      )
      safe.observation.reasoningTruncated = true
    }
  }
  if (Buffer.byteLength(JSON.stringify(safe)) > 60000) {
    safe.observation = {
      aggregate: safe.observation?.aggregate,
      progress: safe.observation?.progress,
      trainer_summary: safe.observation?.trainer_summary
        ? {
            global_step: safe.observation.trainer_summary.global_step,
            last_loss: safe.observation.trainer_summary.last_loss,
          }
        : null,
    }
    safe.observationTruncated = true
  }
  return safe
}

/** Optional, additive read projection. Only a successful, validated output proves provenance. */
export function trainingOutputReference(r: RunRecord) {
  if (r.kind !== 'training' || r.phase !== 'succeeded') return {}
  const id =
    r.result?.versionId ?? (r.result?.platform as Record<string, unknown> | undefined)?.model_version_id
  return typeof id === 'string' && UUID.test(id) ? { outputModelId: id, datasetId: r.spec.datasetId } : {}
}
