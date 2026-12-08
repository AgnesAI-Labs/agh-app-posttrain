import { readSnapshot, registerSnapshot, validateSnapshot, type Snapshot } from '../benchmarks/library.js'
import { workloadObservation } from '../training/observations.js'
import { randomUUID } from 'node:crypto'
import { BenchmarkDatasetFormatError } from './errors.js'
import { Value } from '@sinclair/typebox/value'
import type { OwnedStore, BoundWakes } from '@agnes/extension-api'
import { object } from '../contracts/queries.js'
import { digest, jobObservation, now, uuid } from '../training/contracts.js'
import type { TrainingEngine } from '../training/engine.js'
import { isRequestError, putPart, type RequestApi } from '../training/http.js'
import { hashSource, type FileSource } from '../training/upload.js'
import { CloudInput, cleanError, done, labels, projection, type CloudRecord } from './contracts.js'

const idValue = (value: unknown) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new Error('UPSTREAM_ID_INVALID')
  return value
}
const valueAt = (value: unknown, key: string) => object(value)[key]
export class CloudEngine {
  private active = new Set<string>()
  private controller = new AbortController()
  private timer: ReturnType<typeof setTimeout> | undefined
  private pending = new Set<Promise<unknown>>()
  private cycle: Promise<void> | undefined
  private stopped = false
  readonly signal: AbortSignal
  readonly api: RequestApi
  constructor(readonly store: OwnedStore, api: RequestApi, readonly training: TrainingEngine, signal: AbortSignal,
    private assertCurrent: () => void = () => {}, private wakes?: BoundWakes, private fetcher: typeof fetch = fetch, private validateRequest?: (path: string, init: CloudRecord['request'] & { key: string }) => Promise<unknown>) {
    this.signal = AbortSignal.any([signal, this.controller.signal])
    this.api = (path, init = {}) => api(path, { ...init, signal: AbortSignal.any([this.signal, ...(init.signal ? [init.signal] : [])]) })
  }
  list(scope?: string) {
    const records: CloudRecord[] = []; let cursor: string | undefined
    do {
      const page = this.store.scan({ prefix: 'cloud:', limit: 128, ...(cursor ? { cursor } : {}) })
      for (const row of page.rows) {
        const record = row.value as unknown as CloudRecord
        if (!scope || record.scope === scope) records.push(this.materialize(record))
      }
      cursor = page.nextCursor
    } while (cursor)
    return records
  }
  get(scope: string, id: string) {
    const row = this.store.get(`cloud:${id}`) as unknown as CloudRecord | undefined
    if (!row || row.scope !== scope) throw new Error('CLOUD_EXECUTION_NOT_FOUND')
    return this.materialize(row)
  }
  private materialize(row: CloudRecord): CloudRecord {
    const record = structuredClone(row)
    if (record.localBenchmarkSnapshotDigest) {
      if (record.input.operation !== 'freeze-benchmark' || !record.input.localBenchmarkRunId || !record.request.body) throw Error('CLOUD_SPEC_CHANGED')
      const snapshot = readSnapshot(this.store, record.scope, record.localBenchmarkSnapshotDigest)
      if (snapshot.snapshotDigest !== record.localBenchmarkSnapshotDigest) throw Error('CLOUD_SPEC_CHANGED')
      record.request.body.cases = snapshot.cases.map(row => ({ caseId: row.caseId, prompt: row.input.prompt, answer: row.reference.expected }))
    }
    return record
  }
  save(record: CloudRecord) {
    this.assertCurrent(); this.signal.throwIfAborted()
    this.store.transaction(() => {
      const prior = this.store.get(`cloud:${record.id}`) as unknown as CloudRecord | undefined
      if (prior && prior.revision !== record.revision) throw new Error('CLOUD_REVISION_CONFLICT')
      record.revision++; record.updatedAt = now()
      const persisted = JSON.parse(JSON.stringify(record)) as CloudRecord
      // The frozen body is reconstructed only from this owned immutable snapshot; digest still covers ALL cases.
      if (record.localBenchmarkSnapshotDigest && persisted.request.body) persisted.request.body.cases = null
      this.store.set(`cloud:${record.id}`, JSON.parse(JSON.stringify(persisted)))
    })
  }
  async exclusive<T>(id: string, task: () => Promise<T>): Promise<T> {
    if (this.active.has(id)) throw new Error('CLOUD_EXECUTION_BUSY')
    this.assertCurrent(); this.signal.throwIfAborted(); this.active.add(id)
    const work = task(); this.pending.add(work)
    try { return await work } finally { this.active.delete(id); this.pending.delete(work) }
  }
  private ref(scope: string, projectId: string, id: unknown, operation: string, phases = ['succeeded', 'ready']) {
    const row = this.get(scope, uuid(id))
    if (row.input.projectId !== projectId || row.input.operation !== operation || !phases.includes(row.phase)) throw new Error('CLOUD_DEPENDENCY_NOT_READY')
    return row
  }
  async membership(projectId: string, signal: AbortSignal) {
    const page = object(await this.api('/v1/projects', { signal }))
    const member = Array.isArray(page.items) ? page.items.map(object).find(row => row.projectId === projectId && ['owner', 'admin', 'editor'].includes(String(row.role))) : undefined
    if (!member) throw new Error('PROJECT_EDIT_PERMISSION_REQUIRED')
    return String(member.role)
  }
  private async modelFromTraining(scope: string, id: unknown, projectId: string, signal: AbortSignal) {
    let nativeId: string
    try {
      const record = this.training.get(scope, uuid(id))
      if (record.kind !== 'training' || record.spec.projectId !== projectId || record.phase !== 'succeeded' || !record.remoteId)
        throw new Error('TRAINED_MODEL_NOT_READY')
      nativeId = record.remoteId
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'EXECUTION_NOT_FOUND') throw error
      const record = this.ref(scope, projectId, id, 'planned-training', ['succeeded'])
      nativeId = uuid(record.nativeJobId)
    }
    const result = object(await this.api(`/v1/projects/${projectId}/training-jobs/${nativeId}/results`, { signal }))
    if (result.jobId && result.jobId !== nativeId) throw new Error('UPSTREAM_JOB_MISMATCH')
    const platform = result.platform ? object(result.platform) : {}
    return uuid(result.version_id ?? platform.model_version_id)
  }
  private async validateGeneration(input: CloudInput, scorer: string, signal: AbortSignal) {
    if (input.maxCompletionTokens === undefined && input.stopSequences === undefined) return
    const policy = object(await this.api(`/v1/projects/${input.projectId}/benchmark/generation-defaults/${scorer}`, { signal }))
    if (input.maxCompletionTokens !== null && input.maxCompletionTokens !== undefined &&
      (typeof policy.maxCompletionTokens !== 'number' || !Number.isFinite(policy.maxCompletionTokens) || policy.maxCompletionTokens < 1 || Number(input.maxCompletionTokens) > policy.maxCompletionTokens)) throw Error('BENCHMARK_GENERATION_BUDGET_NOT_AVAILABLE')
    if (input.stopSequences !== undefined && policy.customStopSequencesSupported !== true) throw Error('BENCHMARK_STOP_SEQUENCES_NOT_SUPPORTED')
  }
  private async validateServing(input: CloudInput, signal: AbortSignal) {
    const profiles = object(await this.api(`/v1/projects/${input.projectId}/serving-profiles`, { signal }))
    if (!Array.isArray(profiles.items) || !profiles.items.length) throw Error('SERVING_PROFILES_UNAVAILABLE')
    const compatible = profiles.items.map(object).find(profile =>
      (!input.site || profile.site === input.site) && (!input.framework || profile.framework === input.framework) &&
      (!input.resourceProfile || input.resourceProfile === 'auto' || profile.resourceProfile === input.resourceProfile) && (!input.startupProfile || profile.startupProfile === input.startupProfile) &&
      (!input.ttlSec || typeof profile.maxTtlSec === 'number' && Number(input.ttlSec) <= profile.maxTtlSec) &&
      (!input.maxCompletionTokens || typeof profile.maxCompletionTokens === 'number' && Number(input.maxCompletionTokens) <= profile.maxCompletionTokens) &&
      (!input.contextLength || profile.startupParameters && typeof profile.startupParameters === 'object' && (() => { const raw = object(profile.startupParameters).context_length; if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false; const limits = object(raw); return Number(input.contextLength) >= Number(limits.minimum) && Number(input.contextLength) <= Number(limits.maximum) })()))
    if (!compatible) throw Error('SERVING_PROFILE_NOT_AVAILABLE')
    if (input.contextLength && input.maxCompletionTokens && Number(input.maxCompletionTokens) > Number(input.contextLength)) throw Error('DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED')
    return compatible
  }
  async prepare(scope: string, input: CloudInput, signal: AbortSignal, wakeBinding: string | null,
    file?: CloudRecord['file'], newAttempt = false, localSource?: { scope: string; runId: string; snapshot: Snapshot }) {
    if (!Value.Check(CloudInput, input)) throw new Error('CLOUD_INPUT_INVALID')
    const projectId = uuid(input.projectId)
    const role = await this.membership(projectId, signal)
    if (['model-release', 'benchmark-default'].includes(input.operation) && !['owner', 'admin'].includes(role)) throw new Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
    const original = { ...input, projectId } as CloudInput
    const fingerprint = digest({ input: original, ...(file ? { file } : {}) })
    const prior = this.list(scope).filter(row => row.intentDigest === fingerprint).sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0)).at(-1)
    if (prior && !newAttempt) return prior
    if (prior && newAttempt && !['failed', 'deleted', 'expired', 'cancelled', 'canceled', 'succeeded', 'completed', 'released', 'retired', 'rejected'].includes(prior.phase)) throw new Error('ORIGINAL_OPERATION_MUST_BE_RESOLVED')
    const id = randomUUID(); const base = `/v1/projects/${projectId}`; const harness = `/projects/${projectId}`
    let localBenchmarkSnapshotDigest: string | undefined
    let request: CloudRecord['request']; let modelVersionId: string | undefined
    switch (input.operation) {
      case 'model-import': case 'model-download': {
        const quota = object(await this.api(`${base}/model-quota`, { signal }))
        if (typeof quota.available !== 'number' || quota.available < 1) throw new Error('MODEL_QUOTA_UNAVAILABLE')
        if (input.operation === 'model-download') {
          const url = new URL(String(input.url))
          if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port ||
            !(url.hostname === 'huggingface.co' && /^\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/.test(url.pathname) || url.hostname === 'modelscope.cn' && /^\/models\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/.test(url.pathname))) throw new Error('MODEL_REPOSITORY_URL_INVALID')
        }
        request = { path: `${base}/${input.operation === 'model-import' ? 'model-imports' : 'model-downloads'}`, method: 'POST', body: input.operation === 'model-import' ? { sourceRef: input.sourceRef } : { url: input.url, ...(input.revision ? { revision: input.revision } : {}) } }; break
      }
      case 'model-release':
        request = { path: `${base}/models/${uuid(input.modelVersionId)}/release`, method: 'POST' }; break
      case 'lease-acquire':
        request = { path: `${base}/benchmark/leases`, method: 'POST', body: { purpose: 'eval_run', profile: input.profile, runId: id, ttlSec: input.ttlSec ?? 3600 } }; break
      case 'lease-release': {
        const lease = this.ref(scope, projectId, input.leaseRunId, 'lease-acquire', ['active'])
        request = { path: `${base}/benchmark/leases/${uuid(lease.remoteId)}`, method: 'DELETE' }; break
      }
      case 'benchmark-default':
        await this.validateGeneration(input, String(input.scorer), signal)
        request = { path: `${base}/benchmark/generation-defaults/${input.scorer}`, method: 'PATCH', body: { maxCompletionTokens: input.maxCompletionTokens } }; break
      case 'inspect-model': {
        const source = object(input.source)
        request = { path: `${harness}/training/v1/model-inspections`, method: 'POST', body: {
          source: source.type === 'artifact' ? { type: 'artifact', artifact_ref: `artifact://models/${uuid(source.modelRevisionId)}` }
            : { type: 'hf', repo_id: source.repoId, revision: source.revision }, format: input.format ?? 'base',
        } }; break
      }
      case 'upload-raw':
        if (!file || !file.size || file.size > 256 * 1024) throw new Error('HARNESS_RAW_UPLOAD_LIMIT_256_KIB')
        request = { path: `${harness}/data/v1/uploads`, method: 'POST', body: { filename: file.name, size_bytes: file.size, sha256: file.sha256, format: input.format } }; break
      case 'prepare-data': {
        const upload = this.ref(scope, projectId, input.uploadRunId, 'upload-raw', ['ready'])
        request = { path: `${harness}/data/v1/dataset-preparations`, method: 'POST', body: {
          raw_artifact_id: uuid(upload.rawArtifactId), purpose: 'sft', input_format: input.inputFormat,
          field_mapping: input.fieldMapping, target_schema: 'rsi.sft.v1', split: input.split ?? 'train',
          quality_profile_revision: 'quality/sft-text@1', render_profile_revision: 'render/harness-sft@1',
        } }; break
      }
      case 'training-plan': {
        const inspection = this.ref(scope, projectId, input.inspectionRunId, 'inspect-model')
        const dataset = this.ref(scope, projectId, input.dataRunId, 'prepare-data')
        const datasetId = uuid(valueAt(dataset.observation?.result, 'dataset_revision_id'))
        const revision = object(await this.api(`${harness}/data/v1/datasets/${datasetId}`, { signal }))
        const compatibility = revision.training_compatibility && typeof revision.training_compatibility === 'object' ? object(revision.training_compatibility) : {}
        if (revision.quality_status !== 'ready' || (compatibility.status ?? compatibility.state) !== 'ready') throw new Error('DATASET_QUALITY_NOT_READY')
        request = { path: `${harness}/training/v1/training-plans`, method: 'POST', body: {
          model_revision_id: uuid(valueAt(inspection.observation?.result, 'model_revision_id')),
          dataset_revision_id: datasetId,
          recipe_revision: input.recipeRevision, hardware_profile_id: input.hardwareProfileId,
        } }; break
      }
      case 'planned-training': {
        const plan = this.ref(scope, projectId, input.planRunId, 'training-plan')
        const planId = uuid(valueAt(plan.observation?.result, 'training_plan_id'))
        const readiness = object(await this.api(`${harness}/training/v1/training-plans/${planId}`, { signal }))
        if (readiness.readiness !== 'ready') throw new Error('TRAINING_PLAN_NOT_READY')
        request = { path: `${harness}/training/v1/training-jobs`, method: 'POST', body: { run_id: id, training_plan_id: planId } }; break
      }
      case 'freeze-benchmark': {
        if ([input.catalogId, input.datasetRunId, input.cases, input.localBenchmarkRunId].filter(Boolean).length !== 1) throw new Error('ONE_BENCHMARK_SOURCE_REQUIRED')
        let source: Record<string, unknown>
        const catalog = object(await this.api(`${base}/benchmark/catalog`, { signal }))
        const scorers = Array.isArray(catalog.scorers) ? catalog.scorers.filter((item): item is string => typeof item === 'string' && /^[a-zA-Z0-9_.@/-]{1,128}$/.test(item)).slice(0, 64) : []
        const selected = Array.isArray(catalog.items) ? catalog.items.map(object).find(row => row.catalogId === input.catalogId) : undefined
        if (input.catalogId) {
          if (input.scorer && selected?.scorer && input.scorer !== selected.scorer) throw new Error('BENCHMARK_CATALOG_SCORER_FIXED')
          if (!selected || selected.state && selected.state !== 'ready') throw new Error('BENCHMARK_CATALOG_NOT_AVAILABLE')
          source = { catalogId: input.catalogId }
        } else if (input.localBenchmarkRunId) {
          if (!localSource || localSource.scope !== scope || localSource.runId !== input.localBenchmarkRunId) throw Error('LOCAL_BENCHMARK_NOT_READY')
          const local = validateSnapshot(localSource.snapshot)
          localBenchmarkSnapshotDigest = local.snapshotDigest
          const cases = local.cases.map(row => ({ caseId: row.caseId, prompt: row.input.prompt, answer: row.reference.expected }))
          if (cases.length > 1000 || Buffer.byteLength(JSON.stringify(cases)) > 2 * 1024 * 1024) throw Error('LOCAL_BENCHMARK_CLOUD_LIMIT_EXCEEDED')
          source = { cases }
        } else if (input.cases) {
          if (Buffer.byteLength(JSON.stringify(input.cases)) > 2 * 1024 * 1024) throw new Error('BENCHMARK_SNAPSHOT_TOO_LARGE')
          source = { cases: input.cases }
        } else {
          const upload = this.training.get(scope, uuid(input.datasetRunId))
          if (upload.kind !== 'upload' || upload.phase !== 'ready' || upload.spec.projectId !== projectId || !upload.dataset) throw new Error('BENCHMARK_DATASET_NOT_READY')
          if (upload.dataset.format !== 'benchmark-cases-v1') throw new BenchmarkDatasetFormatError(upload)
          source = { dataset_version_id: uuid(upload.dataset.id) }
        }
        const scorer = input.scorer ?? (input.catalogId ? selected?.scorer : undefined)
        if (typeof scorer !== 'string' || !scorers.includes(scorer)) throw Object.assign(new Error(scorer ? 'BENCHMARK_SCORER_NOT_AVAILABLE' : 'BENCHMARK_SCORER_REQUIRED'), { allowedScorers: scorers })
        await this.validateGeneration(input, scorer, signal)
        request = { path: `${base}/benchmark/benchmarks`, method: 'POST', body: { name: input.name, ...source, ...(!input.catalogId ? { scorer, ...(input.split ? { split: input.split } : {}), ...(input.license ? { license: input.license } : {}) } : {}), ...(input.maxCompletionTokens ? { maxCompletionTokens: input.maxCompletionTokens } : {}), ...(input.stopSequences !== undefined ? { stopSequences: input.stopSequences } : {}) } }; break
      }
      case 'deployment': {
        if (Boolean(input.trainingRunId) === Boolean(input.modelVersionId)) throw new Error('ONE_MODEL_SOURCE_REQUIRED')
        modelVersionId = input.trainingRunId ? await this.modelFromTraining(scope, input.trainingRunId, projectId, signal) : uuid(input.modelVersionId)
        if (!input.trainingRunId) {
          const page = Number(input.modelPage ?? 1)
          const [projectModels, deployableModels] = await Promise.all([this.api(`${base}/models?page=${page}`, { signal }), this.api(`/v1/base-models?page=${page}&availability=deployable`, { signal })])
          const registered = object(projectModels), deployable = object(deployableModels)
          const projectReady = Array.isArray(registered.items) && registered.items.map(object).some(row => row.id === modelVersionId && row.ready_at)
          const onDemand = Array.isArray(deployable.items) && deployable.items.map(object).some(row => row.id === modelVersionId)
          if (!projectReady && !onDemand) throw new Error('MODEL_NOT_READY')
        }
        const compatible = await this.validateServing(input, signal)
        request = { path: `${base}/deployments`, method: 'POST', body: { model_version_id: modelVersionId,
          resource_profile: input.resourceProfile ?? 'auto', ttl_sec: input.ttlSec ?? Math.min(1800, Number(compatible.maxTtlSec ?? 1800)),
          ...(input.site ? { site: input.site } : {}), ...(input.framework ? { framework: input.framework } : {}), ...(input.startupProfile ? { startup_profile: input.startupProfile } : {}), ...(input.contextLength ? { startup_parameters: { context_length: input.contextLength } } : {}), ...(input.maxCompletionTokens ? { max_completion_tokens: input.maxCompletionTokens } : {}) } }; break
      }
      case 'evaluation': {
        const deployment = this.ref(scope, projectId, input.deploymentRunId, 'deployment', ['ready'])
        const benchmark = this.ref(scope, projectId, input.benchmarkRunId, 'freeze-benchmark')
        const deployed = object(await this.api(`${base}/deployments/${idValue(deployment.remoteId)}`, { signal }))
        if (String(deployed.state ?? deployed.status) !== 'ready' || !deployed.targetId) throw new Error('DEPLOYMENT_NOT_READY')
        if ((deployed.modelVersionId ?? deployed.model_version_id) && (deployed.modelVersionId ?? deployed.model_version_id) !== deployment.modelVersionId) throw new Error('DEPLOYMENT_MODEL_MISMATCH')
        const frozen = object(await this.api(`${base}/benchmark/benchmarks/${idValue(benchmark.remoteId)}`, { signal }))
        if (!frozen.runnerSpec || typeof frozen.runnerSpec !== 'object' || typeof frozen.benchmarkVersionId !== 'string' ||
          typeof frozen.snapshotDigest !== 'string' || !/^(?:sha256:)?[a-f0-9]{64}$/.test(frozen.snapshotDigest)) throw new Error('BENCHMARK_TEMPLATE_NOT_READY')
        if (input.caseLimit && typeof frozen.caseCount === 'number' && input.caseLimit > frozen.caseCount) throw new Error('BENCHMARK_CASE_LIMIT_EXCEEDED')
        const generation = frozen.generation && typeof frozen.generation === 'object' ? object(frozen.generation) : {}
        if (typeof generation.maxCompletionTokens === 'number' && (typeof deployed.maxCompletionTokens !== 'number' || generation.maxCompletionTokens > deployed.maxCompletionTokens)) throw new Error('BENCHMARK_BUDGET_EXCEEDS_TARGET')
        const lease = input.leaseRunId ? this.ref(scope, projectId, input.leaseRunId, 'lease-acquire', ['active']) : undefined
        if (lease && input.resourceProfile && lease.request.body?.profile !== input.resourceProfile) throw new Error('EVALUATION_LEASE_PROFILE_MISMATCH')
        modelVersionId = deployment.modelVersionId
        request = { path: `${base}/benchmark/v1/eval-jobs`, method: 'POST', body: {
          runId: lease?.request.body?.runId ?? id, idempotencyKey: id, benchmarkVersionId: frozen.benchmarkVersionId, snapshotDigest: frozen.snapshotDigest,
          runnerSpec: frozen.runnerSpec, target: { targetId: idValue(deployed.targetId), deploymentId: deployment.remoteId }, resourceProfile: input.resourceProfile ?? lease?.request.body?.profile ?? 'cpu-small', ...(input.caseLimit !== undefined ? { caseLimit: input.caseLimit } : {}), ...(lease ? { leaseId: lease.remoteId } : {}),
        } }; break
      }
      case 'stop-deployment': case 'chat': {
        const deployment = this.ref(scope, projectId, input.deploymentRunId, 'deployment', ['ready', 'queued', 'starting', 'preparing', 'failed'])
        const path = `${base}/deployments/${idValue(deployment.remoteId)}`
        modelVersionId = deployment.modelVersionId
        if (input.operation === 'chat') {
          const current = object(await this.api(path, { signal }))
          if (String(current.state ?? current.status) !== 'ready') throw new Error('DEPLOYMENT_NOT_READY')
          if ((current.modelVersionId ?? current.model_version_id) && (current.modelVersionId ?? current.model_version_id) !== modelVersionId) throw new Error('DEPLOYMENT_MODEL_MISMATCH')
        }
        request = input.operation === 'stop-deployment' ? { path, method: 'DELETE' } : {
          path: `${path}/chat/completions`, method: 'POST', body: { messages: [{ role: 'user', content: input.prompt }], max_tokens: input.maxTokens ?? 128, stream: false },
        }; break
      }
      default: throw new Error('CLOUD_OPERATION_INVALID')
    }
    await this.validateRequest?.(request.path, { ...request, key: id })
    const record: CloudRecord = { id, scope, revision: 0, digest: digest({ input: original, request, modelVersionId, file }), intentDigest: fingerprint, attempt: (prior?.attempt ?? 0) + 1, input: original, request,
      phase: 'prepared', createdAt: now(), updatedAt: now(), observedAt: null, lastError: null,
      remoteId: null, observationPath: input.operation === 'stop-deployment' ? request.path : null, observation: null, wakeBinding, notification: 'none',
      ...(localBenchmarkSnapshotDigest ? { localBenchmarkSnapshotDigest } : {}), ...(modelVersionId ? { modelVersionId } : {}), ...(file ? { file } : {}) }
    return this.store.transaction(() => {
      const latest = this.list(scope).filter(row => row.intentDigest === fingerprint).sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0)).at(-1)
      if (latest && latest.id !== prior?.id) return latest
      if (localBenchmarkSnapshotDigest && localSource) registerSnapshot(this.store, scope, localSource.snapshot)
      this.save(record); return record
    })
  }
  async execute(scope: string, id: string, expectedDigest: string, signal: AbortSignal, source?: FileSource, reconcile = false) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      const wasUnknown = record.phase === 'unknown'
      if (record.digest !== expectedDigest) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.digest !== digest({ input: record.input, request: record.request, modelVersionId: record.modelVersionId, file: record.file })) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.remoteId || done(record.phase)) return record
      if (!['prepared', 'unknown', 'rejected'].includes(record.phase)) throw new Error('CLOUD_STATE_REFUSED')
      if (record.phase === 'unknown' && (!reconcile || ['upload-raw', 'chat'].includes(record.input.operation))) throw new Error('CLOUD_RECONCILIATION_REQUIRED')
      const role = await this.membership(record.input.projectId, signal)
      if (['model-release', 'benchmark-default'].includes(record.input.operation) && !['owner', 'admin'].includes(role)) throw new Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
      // Recheck current policy, but never replace any frozen body or idempotency key.
      if (record.input.operation === 'deployment') await this.validateServing(record.input, signal)
      if (record.input.operation === 'benchmark-default') await this.validateGeneration(record.input, String(record.input.scorer), signal)
      if (record.input.operation === 'freeze-benchmark' && (record.input.maxCompletionTokens !== undefined || record.input.stopSequences !== undefined)) {
        let scorer: unknown = record.input.scorer
        if (record.input.catalogId) {
          const catalog = object(await this.api(`/v1/projects/${record.input.projectId}/benchmark/catalog`, { signal }))
          const selected = Array.isArray(catalog.items) ? catalog.items.map(object).find(row => row.catalogId === record.input.catalogId) : undefined
          if (!selected || scorer && scorer !== selected.scorer) throw Error('BENCHMARK_CATALOG_NOT_AVAILABLE')
          scorer = selected.scorer
        }
        if (typeof scorer !== 'string') throw Error('BENCHMARK_SCORER_REQUIRED')
        await this.validateGeneration(record.input, scorer, signal)
      }
      if (record.input.operation === 'planned-training') {
        const plan = object(await this.api(`/projects/${record.input.projectId}/training/v1/training-plans/${record.request.body!.training_plan_id}`, { signal }))
        if (plan.readiness !== 'ready') throw new Error('TRAINING_PLAN_NOT_READY')
      }
      record.phase = 'submitting'; record.lastError = null; this.save(record)
      let dispatched = false
      try {
        if (record.input.operation === 'upload-raw') {
          if (!source || !record.file || source.size !== record.file.size || await hashSource(source, signal) !== record.file.sha256) throw new Error('UPLOAD_SOURCE_CHANGED')
        }
        this.assertCurrent(); signal.throwIfAborted(); dispatched = true
        const raw = object(await this.api(record.request.path, { ...record.request, key: record.id, signal }))
        if (record.input.operation === 'upload-raw') {
          record.uploadId = uuid(raw.upload_id); this.save(record)
          if (raw.state === 'ready' && raw.raw_artifact_id) record.rawArtifactId = uuid(raw.raw_artifact_id)
          else {
            if (typeof raw.upload_url !== 'string' || raw.method && raw.method !== 'PUT' || !raw.required_headers || typeof raw.required_headers !== 'object') throw new Error('UPLOAD_CONTRACT_INVALID')
            const headers = object(raw.required_headers)
            if (Object.values(headers).some(value => typeof value !== 'string')) throw new Error('UPLOAD_CONTRACT_INVALID')
            const bytes = await source!.read(0, record.file!.size)
            if (bytes.length !== record.file!.size || digestBytes(bytes) !== record.file!.sha256) throw new Error('UPLOAD_SOURCE_CHANGED')
            const version = await putPart({ url: raw.upload_url, headers: headers as Record<string, string> }, bytes,
              AbortSignal.any([signal, this.signal]), this.fetcher)
            if (!version || version.length > 256) throw new Error('COS_OBJECT_VERSION_REQUIRED')
            record.objectVersion = version; this.save(record)
            const complete = object(await this.api(`${record.request.path}/${record.uploadId}/complete`, { method: 'POST', body: { object_version: version, sha256: record.file!.sha256 }, signal }))
            record.rawArtifactId = uuid(complete.raw_artifact_id)
          }
          record.phase = 'ready'; this.save(record); return record
        }
        if (record.input.operation === 'chat') {
          const choices = Array.isArray(raw.choices) ? raw.choices : []
          const message = choices[0] ? object(object(choices[0]).message) : {}
          record.observation = { reply: typeof message.content === 'string' ? message.content.slice(0, 8192) : '', ...projection(raw) }
          record.phase = 'succeeded'; this.save(record); return record
        }
        this.receipt(record, raw); this.save(record)
        try { record.observation = projection(raw) } catch { record.lastError = 'UPSTREAM_PROJECTION_UNAVAILABLE' }
        this.save(record)
      } catch (error) {
        record.phase = record.remoteId ? record.phase : wasUnknown || dispatched && (!(isRequestError(error)) || error.outcome === 'unknown') ? 'unknown' : 'rejected'
        record.lastError = cleanError(error); this.save(record)
      }
      return record
    })
  }
  private receipt(record: CloudRecord, raw: Record<string, unknown>) {
    const base = `/v1/projects/${record.input.projectId}`; const harness = `/projects/${record.input.projectId}`
    switch (record.input.operation) {
      case 'model-import': case 'model-download':
        record.remoteId = uuid(raw.importId); record.observationPath = `${base}/model-imports/${record.remoteId}`; break
      case 'lease-acquire':
        record.remoteId = uuid(raw.leaseId); record.observationPath = `${base}/benchmark/leases/${record.remoteId}`; break
      case 'lease-release':
        record.remoteId = record.request.path.split('/').at(-1)!; record.observationPath = record.request.path; record.phase = 'releasing'; return
      case 'model-release':
        record.remoteId = uuid(raw.modelVersionId); record.phase = 'retired'; return
      case 'benchmark-default':
        record.remoteId = String(record.input.scorer); record.observationPath = record.request.path; record.phase = 'ready'; return
      case 'deployment':
        record.remoteId = idValue(raw.deploymentId ?? raw.id); record.observationPath = `${base}/deployments/${record.remoteId}`; break
      case 'freeze-benchmark':
        record.remoteId = idValue(raw.benchmarkId ?? raw.benchmarkVersionId ?? raw.id); record.observationPath = `${base}/benchmark/benchmarks/${record.remoteId}`; break
      case 'evaluation':
        record.remoteId = idValue(raw.cloudJobId ?? raw.id); record.observationPath = `${base}/benchmark/v1/eval-jobs/${record.remoteId}`; break
      case 'stop-deployment':
        record.remoteId = record.request.path.split('/').at(-1)!; record.observationPath = record.request.path; record.phase = 'deleting'; return
      default:
        record.remoteId = uuid(raw.job_id); record.observationPath = `${harness}/${record.input.operation === 'prepare-data' ? 'data' : 'training'}/v1/jobs/${record.remoteId}`
    }
    record.phase = String(raw.state ?? raw.status ?? (record.input.operation === 'freeze-benchmark' ? 'ready' : 'accepted'))
  }
  async observe(scope: string, id: string, signal: AbortSignal) {
    if (this.active.has(id)) return this.get(scope, id)
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (!record.observationPath || record.phase === 'prepared' || record.input.operation !== 'stop-deployment' && ['unknown', 'rejected'].includes(record.phase)) return record
      try {
        const raw = object(await this.api(record.observationPath, { signal }))
        const returnedId = raw.importId ?? raw.leaseId ?? raw.job_id ?? raw.cloudJobId ?? raw.deploymentId ?? raw.benchmarkId ?? raw.benchmarkVersionId ?? raw.id
        const expectedId = record.input.operation === 'stop-deployment' ? record.request.path.split('/').at(-1) : record.remoteId
        if (returnedId && returnedId !== expectedId) throw new Error('UPSTREAM_JOB_MISMATCH')
        if (record.modelVersionId && (raw.modelVersionId ?? raw.model_version_id) && (raw.modelVersionId ?? raw.model_version_id) !== record.modelVersionId) throw new Error('DEPLOYMENT_MODEL_MISMATCH')
        const previousSeries = record.observation?.series
        record.observation = projection(raw)
        const phase = String(raw.state ?? raw.status ?? record.phase)
        record.phase = record.input.operation === 'stop-deployment' && !['deleted', 'expired'].includes(phase)
          ? record.phase === 'unknown' || record.phase === 'rejected' ? record.phase : 'deleting' : record.input.operation === 'lease-release' && phase !== 'released' ? 'releasing' : phase
        if (['cancelled', 'canceled'].includes(record.phase)) record.cancellation = 'confirmed'
        record.observedAt = now(); record.lastError = null
        if (['deployment', 'stop-deployment', 'evaluation'].includes(record.input.operation) && record.remoteId) {
          try {
            const aggregate = await workloadObservation(this.api, record.input.projectId, record.input.operation === 'evaluation' ? 'evaluation' : 'deployment', record.remoteId, signal)
            record.observation.aggregate = aggregate
            if (record.input.operation !== 'stop-deployment') record.phase = String(aggregate.state)
          } catch { record.observation.aggregateState = 'unavailable' }
        }
        if (record.input.operation === 'planned-training') {
          if (raw.native_job_id) record.nativeJobId = uuid(raw.native_job_id)
          if (record.nativeJobId) {
            try {
              const native = jobObservation(await this.api(`/v1/projects/${record.input.projectId}/training-jobs/${record.nativeJobId}/observations`, { signal }))
              if (native.id !== record.nativeJobId) throw new Error('UPSTREAM_JOB_MISMATCH')
              record.observation.gpu = native.gpu
            } catch { record.observation.gpuObservationState = 'unavailable' }
          }
          try {
            const metrics = projection(await this.api(`${record.observationPath}/metrics?max_points=500`, { signal }))
            const accumulated = new Map<string, Map<number, number>>()
            for (const group of [previousSeries, metrics.series]) if (Array.isArray(group)) for (const rawSeries of group) {
              const series = rawSeries as { name: string; points: { step: number; value: number }[] }
              const points = accumulated.get(series.name) ?? new Map<number, number>()
              for (const point of series.points) points.set(point.step, point.value)
              accumulated.set(series.name, points)
            }
            record.observation.series = [...accumulated].slice(0, 10).map(([name, points]) => ({ name,
              points: [...points].sort(([a], [b]) => a - b).slice(-500).map(([step, value]) => ({ step, value })) }))
          } catch { record.lastError = 'TRAINING_METRICS_UNAVAILABLE'; if (previousSeries) record.observation.series = previousSeries }
        }
        if (record.input.operation === 'training-plan' && done(record.phase)) {
          const planId = valueAt(record.observation.result, 'training_plan_id')
          const plan = projection(await this.api(`/projects/${record.input.projectId}/training/v1/training-plans/${uuid(planId)}`, { signal }))
          record.observation.readiness = plan.readiness
        }
      } catch (error) { record.lastError = cleanError(error) }
      this.save(record)
      if (done(record.phase) && record.wakeBinding && this.wakes && record.notification === 'none') {
        try {
          const receipt = await this.wakes.enqueue({ target: { bindingId: record.wakeBinding }, idempotencyKey: `${record.id}:terminal`,
            event: { name: 'posttrain.cloud.terminal', summary: `${labels[record.input.operation]}状态已更新，请读取本会话记录并刷新右侧工作台。`, data: { runId: record.id } } })
          record.notification = receipt.state; this.save(record)
        } catch { /* Retry the original notification, never the remote operation. */ }
      }
      return record
    })
  }
  async cancel(scope: string, id: string, expectedDigest: string, signal: AbortSignal) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (record.digest !== expectedDigest) throw new Error('CLOUD_SPEC_CHANGED')
      if (!['planned-training', 'evaluation'].includes(record.input.operation) || !record.remoteId) throw new Error('CLOUD_CANCELLATION_NOT_SUPPORTED')
      if (done(record.phase) || record.cancellation === 'requested' || record.cancellation === 'confirmed') return record
      if (record.cancellation === 'unknown') throw new Error('CANCELLATION_RECONCILIATION_REQUIRED')
      await this.membership(record.input.projectId, signal)
      const path = record.input.operation === 'planned-training'
        ? `/v1/projects/${record.input.projectId}/training-jobs/${uuid(record.nativeJobId)}/cancel`
        : `/v1/projects/${record.input.projectId}/benchmark/v1/eval-jobs/${record.remoteId}/cancel`
      record.cancellation = 'dispatching'; this.save(record)
      try {
        await this.api(path, { method: 'POST', signal }); record.cancellation = 'requested'
      } catch (error) { record.cancellation = 'unknown'; record.lastError = cleanError(error) }
      this.save(record); return record
    })
  }
  async recover() {
    for (const record of this.list()) {
      if (record.phase === 'submitting') { record.phase = 'unknown'; record.lastError = 'INTERRUPTED_CLOUD_OPERATION'; this.save(record) }
      if (record.cancellation === 'dispatching') { record.cancellation = 'unknown'; record.lastError = 'CANCELLATION_RECONCILIATION_REQUIRED'; this.save(record) }
    }
  }
  async tick() {
    for (const record of this.list()) {
      if (this.stopped || this.signal.aborted) break
      if (record.observationPath && (!done(record.phase) || record.input.operation === 'deployment' && record.phase === 'ready' ||
        record.notification === 'none' && record.wakeBinding || (record.observation?.aggregate as { reason?: { retryAction?: string } } | undefined)?.reason?.retryAction === 'poll') && record.phase !== 'prepared' &&
        (record.input.operation === 'stop-deployment' || !['unknown', 'rejected'].includes(record.phase)) &&
        (!record.observedAt || Date.now() - Date.parse(record.observedAt) >= 5000))
        await this.observe(record.scope, record.id, this.signal).catch(() => {})
    }
  }
  start() {
    const loop = async () => {
      if (this.stopped || this.signal.aborted) return
      this.cycle = this.tick(); await this.cycle.catch(() => {})
      if (!this.stopped && !this.signal.aborted) this.timer = setTimeout(() => { void loop() }, 2500)
    }
    void loop()
  }
  async stop() {
    this.stopped = true; if (this.timer) clearTimeout(this.timer)
    this.controller.abort(); await this.cycle?.catch(() => {}); await Promise.allSettled([...this.pending])
  }
}
import { createHash } from 'node:crypto'
const digestBytes = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
