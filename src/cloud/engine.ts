import { assistLocale, type AssistLocale } from '../assist/locale.js'
import { runCard, enqueueCard } from '../task-navigation.js'
import {validRepository} from '../contracts/model-url.js'
import {validatePlacement,placementBody} from '../contracts/placement.js'
import {validateBenchmarkSource} from './benchmark-source.js'
import {benchmarkImport,archivePending} from '../contracts/benchmark-import.js'
import {managementRequest,administration,immediate} from './management.js'
import {publicEvidence} from '../contracts/evidence.js'
import {pollDelay,pendingEvidence,releaseConfirmed} from '../contracts/evidence.js'
import { readSnapshot, registerSnapshot, validateSnapshot, type Snapshot } from '../benchmarks/library.js'
import { workloadObservation } from '../training/observations.js'
import { randomUUID } from 'node:crypto'
import { Value } from '@sinclair/typebox/value'
import type { OwnedStore, BoundWakes } from '@agnes/extension-api'
import { object } from '../contracts/queries.js'
import { digest, now, uuid } from '../training/contracts.js'
import type { TrainingEngine } from '../training/engine.js'
import { isRequestError, type RequestApi } from '../training/http.js'
import { CloudInput, cleanError, done, labels, projection, isRetiredCloudOperation, type CloudRecord } from './contracts.js'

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
    private assertCurrent: () => void = () => {}, private wakes?: BoundWakes, private validateRequest?: (path: string, init: CloudRecord['request'] & { key: string }) => Promise<unknown>, private canObserve: () => boolean = () => true, private captureReceipt:(scope:string,operation:string,raw:Record<string,any>)=>Record<string,any> = (_scope,_operation,raw)=>publicEvidence(raw)) {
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
  async membership(projectId: string, signal: AbortSignal,readOnly=false) {
    const page = object(await this.api('/v1/projects', { signal }))
    const member = Array.isArray(page.items) ? page.items.map(object).find(row => row.projectId === projectId && ['owner', 'admin', 'editor',...(readOnly?['viewer']:[])].includes(String(row.role))) : undefined
    if (!member) throw new Error('PROJECT_EDIT_PERMISSION_REQUIRED')
    return String(member.role)
  }
  private async modelFromTraining(scope: string, id: unknown, projectId: string, signal: AbortSignal) {
    const record = this.training.get(scope, uuid(id))
    if (record.kind !== 'training' || record.spec.projectId !== projectId || record.phase !== 'succeeded' || !record.remoteId)
      throw new Error('TRAINED_MODEL_NOT_READY')
    const nativeId = record.remoteId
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
    if (input.stopSequences !== undefined && input.stopSequences !== null && policy.customStopSequencesSupported !== true) throw Error('BENCHMARK_STOP_SEQUENCES_NOT_SUPPORTED')
  }
  private async validateEvaluationSelection(input:CloudInput,signal:AbortSignal){
    if(input.leaseRunId&&input.leaseId)throw Error('ONE_LEASE_SOURCE_REQUIRED')
    if(input.resourceProfile){const d=object(await this.api(`/v1/projects/${input.projectId}/benchmark/resource-profiles`,{signal}));const r=Array.isArray(d.items)?d.items.map(object).find(r=>r.resourceProfile===input.resourceProfile):undefined;if(!r||r.supported!==true||r.available!==true)throw Error('EVALUATION_RESOURCE_UNAVAILABLE')}
    if(input.leaseId){
      let offset=0;const seen=new Set<number>()
      for(let n=0;n<100;n++){
        if(seen.has(offset))throw Error('UPSTREAM_PAGE_INVALID');seen.add(offset)
        const d=object(await this.api(`/v1/projects/${input.projectId}/benchmark/leases?unboundOnly=true&offset=${offset}&limit=200`,{signal}))
        if(!Array.isArray(d.items))throw Error('UPSTREAM_CONTRACT_MISMATCH')
        const r=d.items.map(object).find(r=>r.leaseId===input.leaseId)
        if(r){if(r.selectable!==true||r.expired===true||r.bound===true||r.releaseRequested===true||!r.expiresAt||Date.parse(String(r.expiresAt))<=Date.now()||!Number.isFinite(Date.parse(String(r.expiresAt))))throw Error('EVALUATION_LEASE_UNAVAILABLE');if(input.resourceProfile&&r.profile!==input.resourceProfile)throw Error('EVALUATION_LEASE_PROFILE_MISMATCH');return r}
        if(d.nextOffset===null)break
        if(!Number.isSafeInteger(d.nextOffset)||Number(d.nextOffset)<=offset)throw Error('UPSTREAM_PAGE_INVALID');offset=Number(d.nextOffset)
      }
      throw Error('EVALUATION_LEASE_UNAVAILABLE')
    }
  }
  private async validateServing(input: CloudInput, signal: AbortSignal) {
    const profiles = object(await this.api(`/v1/projects/${input.projectId}/serving-profiles`, { signal }))
    if (!Array.isArray(profiles.items) || !profiles.items.length) throw Error('SERVING_PROFILES_UNAVAILABLE')
    if(input.gpuModel&&input.preferredGpuModels)throw Error('GPU_MODEL_SELECTORS_CONFLICT')
    const countProfile:Record<string,string>={'0':'cpu-small','1':'gpu-1x','2':'gpu-2x','4':'gpu-4x','8':'gpu-8x'}
    if(input.gpuCount!==undefined&&input.resourceProfile&&input.resourceProfile!=='auto'&&countProfile[String(input.gpuCount)]!==input.resourceProfile)throw Error('GPU_COUNT_PROFILE_CONFLICT')
    if((input.resourceProfile==='cpu-small'||input.gpuCount===0)&&(input.gpuModel||input.preferredGpuModels))throw Error('invalid_gpu_model')
    const candidates = profiles.items.map(object).filter(profile =>
      (!input.site || profile.site === input.site) && (!input.framework || profile.framework === input.framework) &&
      (!input.resourceProfile || input.resourceProfile === 'auto' || profile.resourceProfile === input.resourceProfile) && (!input.startupProfile || profile.startupProfile === input.startupProfile) &&
      (!input.ttlSec || typeof profile.maxTtlSec === 'number' && Number(input.ttlSec) <= profile.maxTtlSec) &&
      (!input.maxCompletionTokens || typeof profile.maxCompletionTokens === 'number' && Number(input.maxCompletionTokens) <= profile.maxCompletionTokens) &&
      (!input.contextLength || profile.startupParameters && typeof profile.startupParameters === 'object' && (() => { const raw = object(profile.startupParameters).context_length; if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false; const limits = object(raw); return Number(input.contextLength) >= Number(limits.minimum) && Number(input.contextLength) <= Number(limits.maximum) })()))
    if(input.gpuCount!==undefined||input.gpuModel||input.preferredGpuModels)validatePlacement(input as any,candidates,true)
    const compatible=candidates.find(profile=>(input.gpuCount===undefined||profile.gpuCount===input.gpuCount)&&(!input.gpuModel||String(profile.gpuModel??'').toLowerCase().replace(/^nvidia\s+/,'')===String(input.gpuModel).toLowerCase().replace(/^nvidia\s+/,''))&&(!input.preferredGpuModels||(input.preferredGpuModels as string[]).some(v=>String(profile.gpuModel??'').toLowerCase().replace(/^nvidia\s+/,'')===v.toLowerCase().replace(/^nvidia\s+/,''))))
    if (!compatible) throw Error('SERVING_PROFILE_NOT_AVAILABLE')
    if (input.contextLength && input.maxCompletionTokens && Number(input.maxCompletionTokens) > Number(input.contextLength)) throw Error('DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED')
    return compatible
  }
  /** Resolve project-owned resources on the backend; UI directory membership is never authorization. */
  private async evaluationResources(scope: string, input: CloudInput, signal: AbortSignal) {
    if ([input.deploymentRunId, input.deploymentId].filter(Boolean).length !== 1) throw Error('ONE_DEPLOYMENT_SOURCE_REQUIRED')
    if ([input.benchmarkRunId, input.benchmarkVersionId].filter(Boolean).length !== 1) throw Error('ONE_EVALUATION_BENCHMARK_SOURCE_REQUIRED')
    const projectId = uuid(input.projectId), base = `/v1/projects/${projectId}`
    const deployment = input.deploymentRunId ? this.ref(scope, projectId!, input.deploymentRunId, 'deployment', ['ready']) : undefined
    const benchmark = input.benchmarkRunId ? this.ref(scope, projectId!, input.benchmarkRunId, 'freeze-benchmark') : undefined
    const deploymentId = uuid(deployment ? deployment.remoteId : input.deploymentId)
    const versionId = idValue(benchmark ? benchmark.remoteId : input.benchmarkVersionId)
    const deployed = object(await this.api(`${base}/deployments/${deploymentId}`, { signal }))
    if (deployed.deploymentId !== deploymentId || deployed.projectId && deployed.projectId !== projectId) throw Error('DEPLOYMENT_IDENTITY_MISMATCH')
    if (String(deployed.state ?? deployed.status) !== 'ready' || !deployed.targetId || deployed.expiresAt != null && !(Date.parse(String(deployed.expiresAt)) > Date.now())) throw Error('DEPLOYMENT_NOT_READY')
    const targetId = idValue(deployed.targetId)
    const version = deployed.modelVersionId ?? deployed.model_version_id
    let modelVersionId = version == null ? undefined : uuid(version)
    if (deployment && modelVersionId && modelVersionId !== deployment.modelVersionId) throw Error('DEPLOYMENT_MODEL_MISMATCH')
    const frozen = object(await this.api(`${base}/benchmark/benchmarks/${versionId}`, { signal }))
    if (frozen.projectId && frozen.projectId !== projectId || input.benchmarkVersionId && frozen.benchmarkVersionId !== input.benchmarkVersionId) throw Error('BENCHMARK_IDENTITY_MISMATCH')
    if (!frozen.runnerSpec || typeof frozen.runnerSpec !== 'object' || Array.isArray(frozen.runnerSpec) || typeof frozen.benchmarkVersionId !== 'string' ||
      typeof frozen.snapshotDigest !== 'string' || !/^(?:sha256:)?[a-f0-9]{64}$/.test(frozen.snapshotDigest) || frozen.state && !['ready', 'succeeded'].includes(String(frozen.state))) throw Error('BENCHMARK_TEMPLATE_NOT_READY')
    if (input.caseLimit && typeof frozen.caseCount === 'number' && Number(input.caseLimit) > frozen.caseCount) throw Error('BENCHMARK_CASE_LIMIT_EXCEEDED')
    const generation = frozen.generation && typeof frozen.generation === 'object' ? object(frozen.generation) : {}
    let budget = deployed.maxCompletionTokens
    // A ready service can omit its model version. Only use an authoritative
    // context check tied to this target AND frozen snapshot. Never infer from names.
    if (!modelVersionId || (typeof generation.maxCompletionTokens === 'number' && budget == null)) {
      const params = new URLSearchParams({targetId, offset:'0', limit:'1'})
      if (input.caseLimit) params.set('caseLimit', String(input.caseLimit))
      const check = object(await this.api(base + '/benchmark/benchmarks/' + idValue(frozen.benchmarkVersionId) + '/context-check?' + params, {signal}))
      if (check.targetId !== targetId || check.benchmarkVersionId !== frozen.benchmarkVersionId ||
          check.snapshotDigest !== frozen.snapshotDigest || (check.projectId != null && check.projectId !== projectId))
        throw Error('EVALUATION_CONTEXT_MISMATCH')
      if (!check.modelVersionId) throw Error('EVALUATION_MODEL_UNCONFIRMED')
      const verified = uuid(check.modelVersionId)
      if (modelVersionId && verified !== modelVersionId) throw Error('DEPLOYMENT_MODEL_MISMATCH')
      modelVersionId = verified
      budget ??= check.deploymentMaxCompletionTokens
      if (Array.isArray(check.budgetConflicts) && check.budgetConflicts.length) throw Error('BENCHMARK_BUDGET_EXCEEDS_TARGET')
    }
    if (deployment && modelVersionId !== deployment.modelVersionId) throw Error('DEPLOYMENT_MODEL_MISMATCH')
    if (typeof generation.maxCompletionTokens === 'number' && (typeof budget !== 'number' || generation.maxCompletionTokens > budget)) throw Error('BENCHMARK_BUDGET_EXCEEDS_TARGET')
    return { deployed, frozen, deploymentId, modelVersionId }
  }
  async prepare(scope: string, input: CloudInput, signal: AbortSignal, wakeBinding: string | null,
    newAttempt = false, localSource?: { scope: string; runId: string; snapshot: Snapshot }, locale?: AssistLocale) {
    if (isRetiredCloudOperation(input?.operation)) throw new Error('CLOUD_OPERATION_RETIRED')
    if (!Value.Check(CloudInput, input)) throw new Error('CLOUD_INPUT_INVALID')
    const projectId = input.operation==='project-create'?undefined:uuid(input.projectId)
    const role = ['project-create','invitation-answer'].includes(input.operation)?'personal':await this.membership(projectId!, signal,['artifact-download','artifact-sign'].includes(input.operation))
    if(administration.has(input.operation)&&!['owner','admin'].includes(role))throw Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
    if(input.operation==='invitation-answer'){const pending=object(await this.api('/v1/project-invitations',{signal}));if(!Array.isArray(pending.items)||!pending.items.some((r:any)=>r.projectId===projectId))throw Error('PROJECT_INVITATION_NOT_FOUND')}
    if (['model-release', 'benchmark-default'].includes(input.operation) && !['owner', 'admin'].includes(role)) throw new Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
    const original = { ...input, ...(projectId?{projectId}:{}) } as CloudInput
    const fingerprint = digest({ input: original })
    const prior = this.list(scope).filter(row => row.intentDigest === fingerprint).sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0)).at(-1)
    // A dismissed download approval leaves an unexecuted request. Reuse only
    // that exact frozen request. Execution still needs a fresh native decision.
    if (prior?.phase === 'prepared' && ['artifact-sign','artifact-download'].includes(input.operation)) return prior
    if (prior && !newAttempt) return prior
    if (prior && newAttempt && (!prior.remoteId||['unknown','prepared','submitting'].includes(prior.phase)) && !['failed', 'deleted', 'expired', 'cancelled', 'canceled', 'succeeded', 'completed', 'released', 'retired', 'rejected'].includes(prior.phase)) throw new Error('ORIGINAL_OPERATION_MUST_BE_RESOLVED')
    const id = randomUUID(); const base = `/v1/projects/${projectId}`
    let localBenchmarkSnapshotDigest: string | undefined
    let request: CloudRecord['request']; let modelVersionId: string | undefined
    const managed=managementRequest(input)
    if(managed)request=managed
    else switch (input.operation) {
      case 'model-import': case 'model-download': {
        if (input.operation === 'model-download' && !validRepository(String(input.url))) throw Error('MODEL_REPOSITORY_URL_INVALID')
        const quota = object(await this.api(`${base}/model-quota`, { signal }))
        if (typeof quota.available !== 'number' || quota.available < 1) throw new Error('MODEL_QUOTA_UNAVAILABLE')
        request = { path: `${base}/${input.operation === 'model-import' ? 'model-imports' : 'model-downloads'}`, method: 'POST', body: input.operation === 'model-import' ? { sourceRef: input.sourceRef } : { url: input.url, ...(input.revision ? { revision: input.revision } : {}) } }; break
      }
      case 'model-release':
        request = { path: `${base}/models/${uuid(input.modelVersionId)}/release`, method: 'POST' }; break
      case 'lease-acquire':
        request = { path: `${base}/benchmark/leases`, method: 'POST', body: { purpose: 'eval_run', profile: input.profile, runId: id, ttlSec: input.ttlSec ?? 3600,...Object.fromEntries(['cpu','memoryGb','gpu'].filter(k=>input[k]!==undefined).map(k=>[k,input[k]])) } }; break
      case 'lease-release': {
        if([input.leaseRunId,input.leaseId].filter(Boolean).length!==1)throw Error('ONE_LEASE_SOURCE_REQUIRED')
        const lease = input.leaseRunId?this.ref(scope, projectId!, input.leaseRunId, 'lease-acquire', ['active']):undefined
        const leaseId=uuid(lease?.remoteId??input.leaseId),current=object(await this.api(`${base}/benchmark/leases/${leaseId}`,{signal}));if(current.leaseId!==leaseId)throw Error('UPSTREAM_JOB_MISMATCH')
        request = { path: `${base}/benchmark/leases/${leaseId}`, method: 'DELETE' }; break
      }
      case 'benchmark-default':
        if(input.maxCompletionTokens===undefined&&input.stopSequences===undefined)throw Error('BENCHMARK_GENERATION_SETTING_REQUIRED')
        await this.validateGeneration(input, String(input.scorer), signal)
        request = { path: `${base}/benchmark/generation-defaults/${input.scorer}`, method: 'PATCH', body: { ...(input.maxCompletionTokens!==undefined?{maxCompletionTokens:input.maxCompletionTokens}:{}),...(input.stopSequences!==undefined?{stopSequences:input.stopSequences}:{}) } }; break
      case 'benchmark-archive-retry': {
        const current=benchmarkImport(object(await this.api(`${base}/benchmark/imports/${input.importId}`,{signal})),String(input.importId),projectId)
        if(current.archive.state!=='failed')throw Error('BENCHMARK_ARCHIVE_RETRY_NOT_AVAILABLE')
        request={path:`${base}/benchmark/imports/${input.importId}/retry-archive`,method:'POST'};break
      }
      case 'freeze-benchmark': {
        if ([input.catalogId, input.datasetVersionId, input.datasetRunId, input.cases, input.localBenchmarkRunId, input.sourceUrl].filter(Boolean).length !== 1) throw new Error('ONE_BENCHMARK_SOURCE_REQUIRED')
        if(!input.sourceUrl&&(input.sourceFormat!==undefined||input.sourceSha256!==undefined))throw Error('BENCHMARK_SOURCE_URL_REQUIRED')
        if(input.sourceUrl)validateBenchmarkSource(input.sourceUrl)
        let source: Record<string, unknown>
        const catalog = object(await this.api(`${base}/benchmark/catalog`, { signal }))
        const scorers = Array.isArray(catalog.scorers) ? catalog.scorers.filter((item): item is string => typeof item === 'string' && /^[a-zA-Z0-9_.@/-]{1,128}$/.test(item)).slice(0, 64) : []
        const selected = Array.isArray(catalog.items) ? catalog.items.map(object).find(row => row.catalogId === input.catalogId) : undefined
        if (input.catalogId) {
          if (input.scorer && selected?.scorer && input.scorer !== selected.scorer) throw new Error('BENCHMARK_CATALOG_SCORER_FIXED')
          if (!selected || selected.state && selected.state !== 'ready') throw new Error('BENCHMARK_CATALOG_NOT_AVAILABLE')
          source = { catalogId: input.catalogId }
        } else if (input.sourceUrl) {
          source={sourceUrl:input.sourceUrl,...(input.sourceFormat?{sourceFormat:input.sourceFormat}:{}),...(input.sourceSha256?{sourceSha256:input.sourceSha256}:{})}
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
        } else if(input.datasetVersionId){
          let page=1,selected:any;const visited=new Set<number>();for(let n=0;n<100;n++){if(visited.has(page))throw Error('PAGINATION_INVALID');visited.add(page);const catalog=object(await this.api(`${base}/datasets?page=${page}`,{signal}));selected=(catalog.items as any[])?.find(r=>r.id===input.datasetVersionId);if(selected||!catalog.next_page)break;page=Number(catalog.next_page)}
          if(!selected||selected.state!=='ready'||selected.format!=='benchmark-cases-v1')throw Error('EVALUATION_DATASET_NOT_READY');source={dataset_version_id:uuid(input.datasetVersionId)}
        } else {
          const upload = this.training.get(scope, uuid(input.datasetRunId))
          if (upload.kind !== 'upload' || upload.phase !== 'ready' || upload.spec.projectId !== projectId || !upload.dataset) throw new Error('BENCHMARK_DATASET_NOT_READY')
          if (upload.dataset.format !== 'benchmark-cases-v1') throw Error('BENCHMARK_DATASET_FORMAT_REQUIRED')
          source = { dataset_version_id: uuid(upload.dataset.id) }
        }
        const scorer = input.scorer ?? (input.catalogId ? selected?.scorer : undefined)
        if (typeof scorer !== 'string' || !scorers.includes(scorer)) throw Object.assign(new Error(scorer ? 'BENCHMARK_SCORER_NOT_AVAILABLE' : 'BENCHMARK_SCORER_REQUIRED'), { allowedScorers: scorers })
        await this.validateGeneration(input, scorer, signal)
        request = { path: `${base}/benchmark/benchmarks`, method: 'POST', body: { name: input.name, ...source, ...(!input.catalogId ? { scorer, ...(input.split ? { split: input.split } : {}), ...(input.license ? { license: input.license } : {}) } : {}), ...(input.maxCompletionTokens ? { maxCompletionTokens: input.maxCompletionTokens } : {}), ...(input.stopSequences !== undefined ? { stopSequences: input.stopSequences } : {}) } }; break
      }
      case 'deployment': {
        if (Boolean(input.trainingRunId) === Boolean(input.modelVersionId)) throw new Error('ONE_MODEL_SOURCE_REQUIRED')
        modelVersionId = input.trainingRunId ? await this.modelFromTraining(scope, input.trainingRunId, projectId!, signal) : uuid(input.modelVersionId)
        if (!input.trainingRunId) {
          const find=async(prefix:string,ready:boolean)=>{let page=Number(input.modelPage??1);const seen=new Set<number>();for(let n=0;n<100;n++){if(seen.has(page))throw Error('PAGINATION_INVALID');seen.add(page);const rows=object(await this.api(prefix.replace('{page}',String(page)),{signal}));if(Array.isArray(rows.items)&&rows.items.some((r:any)=>r.id===modelVersionId&&(!ready||r.ready_at)))return true;if(rows.next_page===null||rows.next_page===undefined)return false;page=Number(rows.next_page)}throw Error('CATALOG_READ_BUDGET_EXCEEDED')}
          if(!await find(`${base}/models?page={page}`,true)&&!await find('/v1/base-models?page={page}&availability=deployable',false))throw Error('MODEL_NOT_READY')
        }
        const compatible = await this.validateServing(input, signal)
        request = { path: `${base}/deployments`, method: 'POST', body: { ...placementBody(input as any), model_version_id: modelVersionId,
          resource_profile: input.resourceProfile ?? 'auto', ttl_sec: input.ttlSec ?? Math.min(1800, Number(compatible.maxTtlSec ?? 1800)),
          ...(input.site ? { site: input.site } : {}), ...(input.framework ? { framework: input.framework } : {}), ...(input.startupProfile ? { startup_profile: input.startupProfile } : {}), ...(input.contextLength ? { startup_parameters: { context_length: input.contextLength } } : {}), ...(input.maxCompletionTokens ? { max_completion_tokens: input.maxCompletionTokens } : {}) } }; break
      }
      case 'evaluation': {
        const nativeLease=input.leaseId||input.resourceProfile?await this.validateEvaluationSelection(input,signal):undefined
        const { deployed, frozen, deploymentId, modelVersionId: evaluatedModel } = await this.evaluationResources(scope, input, signal)
        const lease = input.leaseRunId ? this.ref(scope, projectId!, input.leaseRunId, 'lease-acquire', ['active']) : undefined
        if (lease && input.resourceProfile && lease.request.body?.profile !== input.resourceProfile) throw new Error('EVALUATION_LEASE_PROFILE_MISMATCH')
        modelVersionId = evaluatedModel
        request = { path: `${base}/benchmark/v1/eval-jobs`, method: 'POST', body: {
          runId: lease?.request.body?.runId ?? nativeLease?.runId ?? id, idempotencyKey: id, benchmarkVersionId: frozen.benchmarkVersionId, snapshotDigest: frozen.snapshotDigest,
          runnerSpec: frozen.runnerSpec, target: { targetId: idValue(deployed.targetId), deploymentId }, ...((input.resourceProfile ?? lease?.request.body?.profile) ? { resourceProfile: input.resourceProfile ?? lease?.request.body?.profile } : {}), ...(Number(input.caseLimit) > 0 ? { caseLimit: input.caseLimit } : {}), ...(lease ? { leaseId: lease.remoteId } : input.leaseId?{leaseId:input.leaseId}:{}),
        } }; break
      }
      case 'stop-deployment': case 'chat': {
        if([input.deploymentRunId,input.deploymentId].filter(Boolean).length!==1)throw Error('ONE_DEPLOYMENT_SOURCE_REQUIRED')
        const deployment=input.deploymentRunId?this.ref(scope,projectId!,input.deploymentRunId,'deployment',input.operation==='chat'?['ready']:['pending','accepted','queued','allocating','running','ready','starting','preparing','failed']):undefined
        const remote=uuid(deployment?.remoteId??input.deploymentId),path=`${base}/deployments/${remote}`
        const live=object(await this.api(path,{signal}));if(live.deploymentId!==remote||live.projectId&&live.projectId!==projectId)throw Error('DEPLOYMENT_IDENTITY_MISMATCH')
        const liveVersion=live.modelVersionId??live.model_version_id
        if(!deployment?.modelVersionId&&!liveVersion)throw Error('DEPLOYMENT_MODEL_UNCONFIRMED')
        modelVersionId=deployment?.modelVersionId??uuid(liveVersion)
        if (input.operation === 'chat') {
          const current = object(await this.api(path, { signal }))
          if(current.expiresAt!=null&&!(Date.parse(String(current.expiresAt))>Date.now()))throw Error('DEPLOYMENT_NOT_READY')
          if(Number(input.maxTokens??128)>Number(current.maxCompletionTokens??512))throw Error('DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED')
          if(Boolean(input.prompt)===Boolean(input.messages))throw Error('ONE_CHAT_SOURCE_REQUIRED')
          if (String(current.state ?? current.status) !== 'ready') throw new Error('DEPLOYMENT_NOT_READY')
          if ((current.modelVersionId ?? current.model_version_id) && (current.modelVersionId ?? current.model_version_id) !== modelVersionId) throw new Error('DEPLOYMENT_MODEL_MISMATCH')
        }
        request = input.operation === 'stop-deployment' ? { path, method: 'DELETE' } : {
          path: `${path}/chat/completions`, method: 'POST', body: { messages: input.messages??[{ role: 'user', content: input.prompt }], max_tokens: input.maxTokens ?? 128, stream: false,...(input.temperature!==undefined?{temperature:input.temperature}:{}),...(input.topP!==undefined?{top_p:input.topP}:{}) },
        }; break
      }
      default: throw new Error('CLOUD_OPERATION_INVALID')
    }
    if(input.operation!=='token-revoke')await this.validateRequest?.(request.path, { ...request, key: id })
    const record: CloudRecord = { id, scope, revision: 0, digest: digest({ input: original, request, modelVersionId }), intentDigest: fingerprint, attempt: (prior?.attempt ?? 0) + 1, input: original, request,
      phase: 'prepared', createdAt: now(), updatedAt: now(), observedAt: null, lastError: null,
      remoteId: null, observationPath: input.operation === 'stop-deployment' ? request.path : null, observation: null, ...(locale ? {locale} : {}), wakeBinding, notification: 'none',
      ...(localBenchmarkSnapshotDigest ? { localBenchmarkSnapshotDigest } : {}), ...(modelVersionId ? { modelVersionId } : {}) }
    return this.store.transaction(() => {
      const latest = this.list(scope).filter(row => row.intentDigest === fingerprint).sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0)).at(-1)
      if (latest && latest.id !== prior?.id) return latest
      if (localBenchmarkSnapshotDigest && localSource) registerSnapshot(this.store, scope, localSource.snapshot)
      this.save(record); return record
    })
  }
  async execute(scope: string, id: string, expectedDigest: string, signal: AbortSignal, reconcile = false, beforeCloudDispatch?: () => void) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (isRetiredCloudOperation(record.input.operation)) throw new Error('CLOUD_OPERATION_RETIRED')
      const wasUnknown = record.phase === 'unknown'
      if (record.digest !== expectedDigest) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.digest !== digest({ input: record.input, request: record.request, modelVersionId: record.modelVersionId, file: record.file })) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.remoteId || done(record.phase)) return record
      if (!['prepared', 'unknown', 'rejected'].includes(record.phase)) throw new Error('CLOUD_STATE_REFUSED')
      if (record.phase === 'unknown' && (!reconcile || ['chat','artifact-download','artifact-sign','member-invite','member-role','member-remove','invitation-answer','evaluation-scale','evaluation-cancel','training-cancel','token-revoke'].includes(record.input.operation))) throw new Error('CLOUD_RECONCILIATION_REQUIRED')
      const role = ['project-create','invitation-answer'].includes(record.input.operation)?'personal':await this.membership(uuid(record.input.projectId), signal,['artifact-download','artifact-sign'].includes(record.input.operation))
      if(administration.has(record.input.operation)&&!['owner','admin'].includes(role))throw Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
      if (['model-release', 'benchmark-default'].includes(record.input.operation) && !['owner', 'admin'].includes(role)) throw new Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
      // Recheck current policy, but never replace any frozen body or idempotency key.
      if (record.input.operation === 'evaluation' && !wasUnknown) {
        const current = await this.evaluationResources(scope, record.input, signal), body = record.request.body!
        if (current.modelVersionId !== record.modelVersionId || current.deploymentId !== object(body.target).deploymentId || current.deployed.targetId !== object(body.target).targetId ||
          current.frozen.benchmarkVersionId !== body.benchmarkVersionId || current.frozen.snapshotDigest !== body.snapshotDigest || digest(current.frozen.runnerSpec) !== digest(body.runnerSpec)) throw Error('EVALUATION_RESOURCES_CHANGED')
      }
      if(record.input.operation==='evaluation'&&!wasUnknown&&(record.input.leaseId||record.input.resourceProfile))await this.validateEvaluationSelection(record.input,signal)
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
      if(wasUnknown&&record.input.operation==='benchmark-archive-retry'){
        const raw=object(await this.api(record.request.path.replace(/\/retry-archive$/,''),{signal}));this.receipt(record,raw);record.observation=benchmarkImport(raw,String(record.input.importId),record.input.projectId);record.observedAt=now();record.lastError=null;this.save(record);return record
      }
      record.phase = 'submitting'; record.lastError = null; this.save(record)
      let dispatched = false
      try {
        this.assertCurrent(); signal.throwIfAborted()
        beforeCloudDispatch?.()
        dispatched = true
        const raw = object(await this.api(record.request.path, { ...record.request, key: record.id, signal }))
        if(['evaluation-cancel','training-cancel'].includes(record.input.operation)){record.remoteId=uuid(record.input.operation==='evaluation-cancel'?record.input.cloudJobId:record.input.jobId);record.observationPath=record.request.path.replace(/\/cancel$/,'');record.observation={acknowledged:true,cancellation:'requested'};record.cancellation='requested';record.phase='cancelling';record.observedAt=now();this.save(record);return record}
        if(immediate.has(record.input.operation)){record.observation=this.captureReceipt(scope,record.input.operation,raw);record.phase='succeeded';record.observedAt=now();this.save(record);return record}
        if (record.input.operation === 'chat') {
          const choices = Array.isArray(raw.choices) ? raw.choices : []
          const message = choices[0] ? object(object(choices[0]).message) : {}
          record.observation = { replyTruncated:typeof message.content==='string'&&message.content.length>8192,reply: typeof message.content === 'string' ? message.content.slice(0, 8192) : '', ...projection(raw),usage:publicEvidence(raw.usage),responseId:raw.id??null,model:raw.model??null,finish_reason:choices[0]?object(choices[0]).finish_reason??null:null,requestTrace:publicEvidence(raw.requestTrace) }
          record.phase = 'succeeded'; this.save(record); return record
        }
        this.receipt(record, raw); this.save(record)
        try { record.observation = record.benchmarkImportId?benchmarkImport(raw,record.benchmarkImportId,record.input.projectId):projection(raw) } catch { record.lastError = 'UPSTREAM_PROJECTION_UNAVAILABLE' }
        this.save(record)
      } catch (error) {
        record.phase = record.remoteId ? record.phase : wasUnknown || dispatched && (!(isRequestError(error)) || error.outcome === 'unknown') ? 'unknown' : 'rejected'
        record.lastError = cleanError(error); if(isRequestError(error)&&error.evidence)record.observation={...(record.observation??{}),reason:error.evidence}; this.save(record)
      }
      return record
    })
  }
  private receipt(record: CloudRecord, raw: Record<string, unknown>) {
    const base = `/v1/projects/${record.input.projectId}`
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
      case 'benchmark-archive-retry': {
        const value=benchmarkImport(raw,String(record.input.importId),record.input.projectId)
        record.benchmarkImportId=value.importId;record.remoteId=value.importId;record.observationPath=`${base}/benchmark/imports/${value.importId}`;record.phase=['archived','failed'].includes(value.archive.state)?value.archive.state==='archived'?'succeeded':'failed':'running';return
      }
      case 'freeze-benchmark':
        if(record.input.sourceUrl&&(raw.importId||record.benchmarkImportId)){const value=benchmarkImport(raw,record.benchmarkImportId,record.input.projectId);const prior=record.observation?.benchmark as Record<string,unknown>|undefined;if(prior&&(value.state!=='ready'||prior.benchmarkVersionId!==value.benchmark?.benchmarkVersionId||prior.snapshotDigest!==value.benchmark?.snapshotDigest))throw Error('BENCHMARK_IMPORT_VERSION_CHANGED');record.benchmarkImportId=value.importId;record.remoteId=value.state==='ready'?value.benchmark.benchmarkVersionId:value.importId;record.observationPath=`${base}/benchmark/imports/${value.importId}`;record.phase=value.state;return}
        record.remoteId = idValue(raw.benchmarkId ?? raw.benchmarkVersionId ?? raw.id); record.observationPath = `${base}/benchmark/benchmarks/${record.remoteId}`; break
      case 'evaluation':
        record.remoteId = idValue(raw.cloudJobId ?? raw.id); record.observationPath = `${base}/benchmark/v1/eval-jobs/${record.remoteId}`; break
      case 'stop-deployment':
        record.remoteId = record.request.path.split('/').at(-1)!; record.observationPath = record.request.path; record.phase = 'deleting'; return
      default:
        throw new Error('CLOUD_OPERATION_INVALID')
    }
    record.phase = String(raw.state ?? raw.status ?? (record.input.operation === 'freeze-benchmark' ? 'ready' : 'accepted'))
  }
  async observe(scope: string, id: string, signal: AbortSignal) {
    if (this.active.has(id)) return this.get(scope, id)
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (isRetiredCloudOperation(record.input.operation)) return record
      if (!record.observationPath || record.phase === 'prepared' || record.input.operation !== 'stop-deployment' && ['unknown', 'rejected'].includes(record.phase)) return record
      try {
        const raw = object(await this.api(record.observationPath, { signal }))
        if(record.benchmarkImportId){
          const value=benchmarkImport(raw,record.benchmarkImportId,record.input.projectId)
          this.receipt(record,raw);record.observation=value;record.observedAt=now();record.lastError=null
        }else{
        const returnedId = raw.importId ?? raw.leaseId ?? raw.job_id ?? raw.cloudJobId ?? raw.deploymentId ?? raw.benchmarkId ?? raw.benchmarkVersionId ?? raw.id
        const expectedId = record.input.operation === 'stop-deployment' ? record.request.path.split('/').at(-1) : record.remoteId
        if (returnedId && returnedId !== expectedId) throw new Error('UPSTREAM_JOB_MISMATCH')
        if (record.modelVersionId && (raw.modelVersionId ?? raw.model_version_id) && (raw.modelVersionId ?? raw.model_version_id) !== record.modelVersionId) throw new Error('DEPLOYMENT_MODEL_MISMATCH')
        record.observation = projection(raw)
        const phase = String(raw.state ?? raw.status ?? record.phase)
        record.phase = record.input.operation === 'stop-deployment' && !['deleted', 'expired'].includes(phase)
          ? record.phase === 'unknown' || record.phase === 'rejected' ? record.phase : 'deleting' : record.input.operation === 'lease-release' && phase !== 'released' ? 'releasing' : phase
        if (['cancelled', 'canceled'].includes(record.phase)) record.cancellation = 'confirmed'
        record.observedAt = now(); record.lastError = null
        if (['deployment', 'stop-deployment', 'evaluation'].includes(record.input.operation) && record.remoteId) {
          try {
            const aggregate = await workloadObservation(this.api, uuid(record.input.projectId), record.input.operation === 'evaluation' ? 'evaluation' : 'deployment', record.remoteId, signal)
            record.observation.aggregate = aggregate
            if (record.input.operation !== 'stop-deployment') record.phase = String(aggregate.state)
          } catch { record.observation.aggregateState = 'unavailable' }
        }
        }
      } catch (error) { record.lastError = cleanError(error) }
      this.save(record)
      if (done(record.phase) && record.wakeBinding && this.wakes && record.notification === 'none') {
        try {
          const locale = assistLocale(record.locale)
          const receipt = await enqueueCard(this.wakes, runCard(record, false), { target: { bindingId: record.wakeBinding }, idempotencyKey: `${record.id}:terminal`,
            event: { name: 'posttrain.cloud.terminal', summary: locale === 'zh-CN' ? `${labels[record.input.operation]}状态已更新，请读取本会话记录并刷新右侧工作台。`
              : `Status updated for ${record.input.operation}. Check this conversation’s record and refresh the workbench.`, data: { locale, runId: record.id } } })
          record.notification = receipt.state; this.save(record)
        } catch { /* Retry the original notification, never the remote operation. */ }
      }
      return record
    })
  }
  async cancel(scope: string, id: string, expectedDigest: string, signal: AbortSignal) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (isRetiredCloudOperation(record.input.operation)) throw new Error('CLOUD_OPERATION_RETIRED')
      if (record.digest !== expectedDigest) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.input.operation !== 'evaluation' || !record.remoteId) throw new Error('CLOUD_CANCELLATION_NOT_SUPPORTED')
      if (done(record.phase) || record.cancellation === 'requested' || record.cancellation === 'confirmed') return record
      if (record.cancellation === 'unknown') throw new Error('CANCELLATION_RECONCILIATION_REQUIRED')
      await this.membership(uuid(record.input.projectId), signal,['artifact-download','artifact-sign'].includes(record.input.operation))
      const path = `/v1/projects/${record.input.projectId}/benchmark/v1/eval-jobs/${record.remoteId}/cancel`
      record.cancellation = 'dispatching'; this.save(record)
      try {
        await this.api(path, { method: 'POST', signal }); record.cancellation = 'requested'
      } catch (error) { record.cancellation = 'unknown'; record.lastError = cleanError(error) }
      this.save(record); return record
    })
  }
  async recover() {
    for (const record of this.list()) {
      if (isRetiredCloudOperation(record.input.operation)) continue
      if (record.phase === 'submitting') { record.phase = 'unknown'; record.lastError = 'INTERRUPTED_CLOUD_OPERATION'; this.save(record) }
      if (record.cancellation === 'dispatching') { record.cancellation = 'unknown'; record.lastError = 'CANCELLATION_RECONCILIATION_REQUIRED'; this.save(record) }
    }
  }
  async tick() {
    if (!this.canObserve()) return
    for (const record of this.list()) {
      if (isRetiredCloudOperation(record.input.operation)) continue
      if (this.stopped || this.signal.aborted || !this.canObserve()) break
      if (record.observationPath && (!done(record.phase) || archivePending(record.observation) || record.input.operation === 'deployment' && record.phase === 'ready' || ['stop-deployment','lease-release'].includes(record.input.operation)&&!releaseConfirmed(record.observation) ||
        record.notification === 'none' && record.wakeBinding || (record.observation?.aggregate as { reason?: { retryAction?: string } } | undefined)?.reason?.retryAction === 'poll') && record.phase !== 'prepared' &&
        (record.input.operation === 'stop-deployment' || !['unknown', 'rejected'].includes(record.phase)) &&
        (!record.observedAt || Date.now() - Date.parse(record.observedAt) >= pollDelay(record.observation,5)))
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
