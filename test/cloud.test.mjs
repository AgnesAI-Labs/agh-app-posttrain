import { readWorkbench } from '../src/workbench.ts'
const workbenchProjection = surface => surface.data.workbench ?? surface
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CloudEngine } from '../src/cloud/engine.ts'
import { cloudPreparationFailure } from '../src/cloud/errors.ts'
import { cloudTools } from '../src/cloud/tools.ts'
import { cloudSurface } from '../src/cloud/workbench.ts'
import { projection } from '../src/cloud/contracts.ts'
import { TrainingEngine } from '../src/training/engine.ts'
import { RequestError } from '../src/training/http.ts'
import { invoke } from '../src/queries/project.ts'
import { validIntelligentSurface } from '@agnes/protocol/intelligent-ui'

const project = '11111111-1111-4111-8111-111111111111'
const model = '22222222-2222-4222-8222-222222222222'
const dataset = '33333333-3333-4333-8333-333333333333'
const job = '44444444-4444-4444-8444-444444444444'
const deployment = '55555555-5555-4555-8555-555555555555'
const revision = '66666666-6666-4666-8666-666666666666'
const signal = () => new AbortController().signal
function store() {
  let rows = new Map()
  return { get: key => structuredClone(rows.get(key)), set: (key, value) => rows.set(key, structuredClone(value)), delete: key => rows.delete(key),
    scan({ prefix, limit, cursor }) { const all = [...rows].filter(([key]) => key.startsWith(prefix) && (!cursor || key > cursor)).sort(([a], [b]) => a.localeCompare(b))
      return { rows: all.slice(0, limit).map(([key, value]) => ({ key, value: structuredClone(value) })), ...(all.length > limit ? { nextCursor: all[limit - 1][0] } : {}) } },
    transaction(work) { const original = structuredClone(rows); try { return work() } catch (error) { rows = original; throw error } } }
}
function fixture(route = () => undefined, owned = store()) {
  const calls = []
  const api = async (path, init = {}) => {
    calls.push({ path, ...init }); init.signal?.throwIfAborted()
    const value = await route(path, init)
    if (value !== undefined) return value
    if (path === '/v1/projects') return { items: [{ projectId: project, role: 'editor' }] }
    if (path.includes('/base-models?') || path.includes('/models?')) return { items: [{ id: model, ready_at: '2026-12-04T00:00:00Z' }] }
    if (path.endsWith('/serving-profiles')) return { items: [{ site: 'synthetic', framework: 'vllm', resourceProfile: 'gpu-1x' }] }
    throw new Error('UNEXPECTED_ROUTE')
  }
  const training = new TrainingEngine(owned, api, signal())
  return { engine: new CloudEngine(owned, api, training, signal()), training, store: owned, calls }
}
const deployInput = { operation: 'deployment', projectId: project, modelVersionId: model, site: 'synthetic', framework: 'vllm', resourceProfile: 'gpu-1x' }

test('prepared deployment is durable, idempotent and isolated; rejection and unknown outcomes never create another request', async () => {
  let unavailable = true, refused = false
  const f = fixture((path, init) => {
    if (path.endsWith('/deployments') && init.method === 'POST') {
      if (refused) throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
      if (unavailable) throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
      return { deploymentId: deployment, state: 'queued', secret: 'PRIVATE' }
    }
  })
  const prepared = await f.engine.prepare('A', deployInput, signal(), null)
  assert.equal(f.calls.some(call => call.method === 'POST'), false)
  assert.equal((await f.engine.prepare('A', deployInput, signal(), null)).id, prepared.id)
  assert.throws(() => f.engine.get('B', prepared.id), /NOT_FOUND/)
  assert.equal(f.engine.list('B').length, 0)
  await assert.rejects(f.engine.execute('B', prepared.id, prepared.digest, signal()), /NOT_FOUND/)
  await assert.rejects(f.engine.execute('A', prepared.id, 'b'.repeat(64), signal()), /SPEC_CHANGED/)
  assert.equal((await f.engine.execute('A', prepared.id, prepared.digest, signal())).phase, 'unknown')
  await assert.rejects(f.engine.execute('A', prepared.id, prepared.digest, signal()), /RECONCILIATION/)
  const afterRestart = fixture((path, init) => path.endsWith('/deployments') && init.method === 'POST' ? { deploymentId: deployment, state: 'queued' } : undefined, f.store)
  await afterRestart.engine.recover(); await afterRestart.engine.tick()
  assert.equal(afterRestart.calls.some(call => call.method === 'POST'), false)
  refused = true
  assert.equal((await f.engine.execute('A', prepared.id, prepared.digest, signal(), undefined, true)).phase, 'unknown', 'A later local refusal cannot resolve a prior ambiguous dispatch')
  refused = false; unavailable = false
  const accepted = await f.engine.execute('A', prepared.id, prepared.digest, signal(), undefined, true)
  assert.equal(accepted.remoteId, deployment)
  assert.ok(f.calls.filter(call => call.method === 'POST').every(call => call.key === prepared.id))
  assert.equal(validIntelligentSurface(cloudSurface(accepted, 'synthetic', 1)), true)
  assert.doesNotMatch(JSON.stringify(accepted.observation), /PRIVATE/)
})

test('all cloud effects require injected native approval; empty serving profiles and changed permissions fail closed', async () => {
  const tools = cloudTools(async () => assert.fail('Unapproved runtime access'))
  for (const name of ['posttrain_cloud_execute', 'posttrain_cloud_cancel']) {
    const tool = tools.find(tool => tool.name === name)
    assert.equal(tool.meta.requiresApproval, 'always')
    await assert.rejects(tool.execute({ runId: job, specDigest: 'a'.repeat(64) }, { signal: signal() }), /NATIVE_APPROVAL/)
  }
  for (const route of [path => path.endsWith('/serving-profiles') ? { items: [] } : undefined,
    path => path === '/v1/projects' ? { items: [{ projectId: project, role: 'viewer' }] } : undefined]) {
    const f = fixture(route)
    await assert.rejects(f.engine.prepare('A', deployInput, signal(), null), /PROFILES_UNAVAILABLE|PERMISSION/)
    assert.equal(f.calls.some(call => call.method === 'POST'), false)
  }
})

test('exact trained model is resolved from owned successful job and cannot be replaced by the base model', async () => {
  const f = fixture(path => path.endsWith('/results') ? { version_id: revision, jobId: job } : undefined)
  const native = f.training.prepare('A', { projectId: project, modelId: model, datasetId: dataset }, null)
  native.phase = 'succeeded'; native.remoteId = job; f.training.save(native)
  const { modelVersionId: _removed, ...input } = deployInput
  const prepared = await f.engine.prepare('A', { ...input, trainingRunId: native.id }, signal(), null)
  assert.equal(prepared.modelVersionId, revision)
  assert.equal(prepared.request.body.model_version_id, revision)
  await assert.rejects(f.engine.prepare('B', { ...input, trainingRunId: native.id }, signal(), null), /NOT_FOUND/)
})

test('concurrent preparation creates a single scoped intent and cancellation stays requested until observed', async () => {
  const f = fixture((path, init) => {
    if (path.endsWith('/cancel') && init.method === 'POST') return { accepted: true }
    if (path.endsWith(`/eval-jobs/${job}`)) return { cloudJobId: job, state: 'cancelled' }
  })
  const records = await Promise.all([f.engine.prepare('A', deployInput, signal(), null), f.engine.prepare('A', deployInput, signal(), null)])
  assert.equal(records[0].id, records[1].id)
  await assert.rejects(f.engine.prepare('A', deployInput, signal(), null, undefined, true), /MUST_BE_RESOLVED/)
  const expired = f.engine.get('A', records[0].id); expired.phase = 'expired'; f.engine.save(expired)
  const retry = await f.engine.prepare('A', deployInput, signal(), null, undefined, true)
  assert.notEqual(retry.id, expired.id)
  assert.equal((await f.engine.prepare('A', deployInput, signal(), null)).id, retry.id)
  const record = { ...records[0], id: job, revision: 0, input: { operation: 'evaluation', projectId: project }, phase: 'running', remoteId: job,
    observationPath: `/v1/projects/${project}/benchmark/v1/eval-jobs/${job}` }
  f.engine.save(record)
  const cancelled = await f.engine.cancel('A', record.id, record.digest, signal())
  assert.equal(cancelled.cancellation, 'requested'); assert.equal(cancelled.phase, 'running')
  assert.equal((await f.engine.observe('A', job, signal())).cancellation, 'confirmed')
})

test('raw upload captures COS version without persisting signed URL or bytes; unknown PUT is never blindly retried', async () => {
  const bytes = Buffer.from('{"instruction":"x","output":"y"}\n')
  const { createHash } = await import('node:crypto')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const file = { name: 'synthetic.jsonl', size: bytes.length, read: async (offset, limit) => bytes.subarray(offset, offset + limit) }
  const metadata = { path: '/synthetic.jsonl', name: file.name, size: file.size, sha256 }
  for (const fail of [false, true]) {
    const f = fixture((path, init) => {
      if (path.endsWith('/data/v1/uploads') && init.method === 'POST') return { upload_id: job, upload_url: 'https://synthetic.cos.ap-beijing.myqcloud.com/object?private_signature=PRIVATE', required_headers: { 'content-type': 'application/octet-stream' } }
      if (path.endsWith('/complete')) { assert.deepEqual(init.body, { object_version: 'synthetic-version', sha256 }); return { raw_artifact_id: dataset } }
    })
    const engine = new CloudEngine(f.store, f.engine.api, f.training, signal(), undefined, undefined, async (_url, init) => {
      assert.equal(init.headers.Authorization, undefined); assert.deepEqual(init.body, bytes)
      if (fail) throw new Error('PRIVATE')
      return new Response('', { headers: { 'x-cos-version-id': 'synthetic-version' } })
    })
    const record = await engine.prepare('A', { operation: 'upload-raw', projectId: project, path: metadata.path, format: 'jsonl' }, signal(), null, metadata)
    const uploaded = await engine.execute('A', record.id, record.digest, signal(), file)
    assert.equal(uploaded.phase, fail ? 'unknown' : 'ready')
    assert.doesNotMatch(JSON.stringify(f.store.scan({ prefix: 'cloud:', limit: 100 })), /PRIVATE|private_signature|instruction/)
    if (fail) await assert.rejects(engine.execute('A', record.id, record.digest, signal(), file, true), /RECONCILIATION/)
    else assert.equal(uploaded.rawArtifactId, dataset)
  }
})

test('model inspection, data quality and training plan preserve revision bindings and refuse awaiting-probe submission', async () => {
  let readiness = 'awaiting_probe'
  const f = fixture((path, init) => {
    if (path.endsWith('/model-inspections') && init.method === 'POST') return { job_id: job, state: 'queued' }
    if (path.endsWith(`/training/v1/jobs/${job}`)) return { job_id: job, state: 'succeeded', result: { model_revision_id: model } }
    if (path.endsWith(`/data/v1/datasets/${dataset}`)) return { quality_status: 'ready', training_compatibility: { status: 'ready' } }
    if (path.endsWith('/training-plans') && init.method === 'POST') return { job_id: revision, state: 'queued' }
    if (path.endsWith(`/training/v1/jobs/${revision}`)) return { job_id: revision, state: 'succeeded', result: { training_plan_id: deployment } }
    if (path.endsWith(`/training-plans/${deployment}`)) return { readiness }
  })
  const inspection = await f.engine.prepare('A', { operation: 'inspect-model', projectId: project, source: { type: 'hf', repoId: 'synthetic/model', revision: 'a'.repeat(40) } }, signal(), null)
  await f.engine.execute('A', inspection.id, inspection.digest, signal()); await f.engine.observe('A', inspection.id, signal())
  const dataRecord = { ...f.engine.get('A', inspection.id), id: dataset, revision: 0, input: { operation: 'prepare-data', projectId: project }, observation: { result: { dataset_revision_id: dataset } } }
  f.engine.save(dataRecord)
  const plan = await f.engine.prepare('A', { operation: 'training-plan', projectId: project, inspectionRunId: inspection.id, dataRunId: dataRecord.id, recipeRevision: 'synthetic@1', hardwareProfileId: 'synthetic-gpu' }, signal(), null)
  assert.deepEqual(plan.request.body, { model_revision_id: model, dataset_revision_id: dataset, recipe_revision: 'synthetic@1', hardware_profile_id: 'synthetic-gpu' })
  await f.engine.execute('A', plan.id, plan.digest, signal()); await f.engine.observe('A', plan.id, signal())
  await assert.rejects(f.engine.prepare('A', { operation: 'planned-training', projectId: project, planRunId: plan.id }, signal(), null), /PLAN_NOT_READY/)
  readiness = 'ready'
  const prepared = await f.engine.prepare('A', { operation: 'planned-training', projectId: project, planRunId: plan.id }, signal(), null)
  assert.equal(prepared.request.body.training_plan_id, deployment)
  assert.equal(prepared.request.body.run_id, prepared.id)
})

test('real optimizer progress renders incrementally; absent totals never invent percentages, and job mismatch retains last facts', async () => {
  let wrongId = false, step = 2
  const f = fixture((path, init) => {
    if (path.endsWith('/training-jobs') && init.method === 'POST') return { job_id: job, state: 'running' }
    if (path.includes('/metrics?')) return { series: [{ name: 'train/loss', points: [{ step: 1, value: 2.4 }, { step, value: 1.8 }] }] }
    if (path.endsWith(`/jobs/${job}`)) return { job_id: wrongId ? model : job, state: 'running', native_job_id: revision, progress: { global_step: step, total_steps: 10, epoch: 1, as_of: '2026-12-04T00:00:00Z' } }
  })
  const record = { id: job, scope: 'A', revision: 0, digest: 'a'.repeat(64), input: { operation: 'planned-training', projectId: project }, request: { path: `/projects/${project}/training/v1/training-jobs`, method: 'POST' },
    phase: 'running', createdAt: '2026-12-04T00:00:00Z', updatedAt: '', observedAt: null, lastError: null, remoteId: job,
    observationPath: `/projects/${project}/training/v1/jobs/${job}`, observation: null, wakeBinding: null, notification: 'none' }
  f.engine.save(record)
  let current = await f.engine.observe('A', job, signal())
  let surface = cloudSurface(current, 'synthetic', 1)
  assert.equal(surface.data.progress.value, 2)
  assert.equal(surface.data.progress.total, 10)
  assert.equal(surface.components.some(item => item.kind === 'chart'), true)
  assert.equal(validIntelligentSurface(surface), true)
  step = 3; current = await f.engine.observe('A', job, signal()); assert.equal(current.observation.progress.global_step, 3)
  assert.deepEqual(current.observation.series[0].points.map(point => point.step), [1, 2, 3], 'Observed metric windows accumulate without losing prior steps')
  wrongId = true; current = await f.engine.observe('A', job, signal())
  assert.equal(current.lastError, 'UPSTREAM_JOB_MISMATCH'); assert.equal(current.observation.progress.global_step, 3)
  delete current.observation.progress.total_steps
  surface = cloudSurface(current, 'synthetic', 3)
  assert.equal(surface.components.some(item => item.kind === 'progress'), false)
})

test('evaluation freezes backend template and exact deployed model; stop acknowledgement is not resource release', async () => {
  let deleted = false, failDelete = true, wrongModel = false
  const f = fixture((path, init) => {
    if (path.endsWith(`/deployments/${deployment}`)) {
      if (init.method === 'DELETE') {
        if (failDelete) throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
        return { acknowledged: true }
      }
      return { deploymentId: deployment, state: deleted ? 'deleted' : 'ready', targetId: 'synthetic-target', modelVersionId: wrongModel ? revision : model }
    }
    if (path.endsWith('/benchmark/benchmarks/synthetic-benchmark')) return { benchmarkId: 'synthetic-benchmark', benchmarkVersionId: 'bmv_synthetic', snapshotDigest: `sha256:${'a'.repeat(64)}`, runnerSpec: { id: 'synthetic-runner', revision: 'fixed' } }
  })
  const base = await f.engine.prepare('A', deployInput, signal(), null)
  base.phase = 'ready'; base.remoteId = deployment; f.engine.save(base)
  const benchmark = { ...base, id: dataset, revision: 0, input: { operation: 'freeze-benchmark', projectId: project }, remoteId: 'synthetic-benchmark' }
  f.engine.save(benchmark)
  wrongModel = true
  await assert.rejects(f.engine.prepare('A', { operation: 'evaluation', projectId: project, deploymentRunId: base.id, benchmarkRunId: dataset, resourceProfile: 'cpu-small' }, signal(), null), /MODEL_MISMATCH/)
  wrongModel = false
  const evaluation = await f.engine.prepare('A', { operation: 'evaluation', projectId: project, deploymentRunId: base.id, benchmarkRunId: dataset, resourceProfile: 'cpu-small' }, signal(), null)
  assert.equal(evaluation.request.body.target.deploymentId, deployment)
  assert.equal(evaluation.request.body.benchmarkVersionId, 'bmv_synthetic')
  assert.equal(evaluation.request.body.snapshotDigest, `sha256:${'a'.repeat(64)}`)
  assert.equal(evaluation.modelVersionId, model)
  assert.equal(f.training.list('A').length, 0, 'Evaluation of an existing model requires no training or upload run')
  assert.equal(f.store.scan({prefix:'plan:',limit:100}).rows.length, 0, 'Evaluation must not create a training draft')
  assert.ok(f.calls.every(call => !call.method || call.method === 'GET'), 'Preparing standalone evaluation performs no writes')
  const records = f.engine.list('A')
  assert.deepEqual(new Set(records.map(row => row.input.operation)), new Set(['deployment', 'freeze-benchmark', 'evaluation']))
  await assert.rejects(f.engine.prepare('B', { operation: 'evaluation', projectId: project, deploymentRunId: base.id, benchmarkRunId: dataset, resourceProfile: 'cpu-small' }, signal(), null), /NOT_FOUND/)
  const stop = await f.engine.prepare('A', { operation: 'stop-deployment', projectId: project, deploymentRunId: base.id }, signal(), null)
  assert.equal((await f.engine.execute('A', stop.id, stop.digest, signal())).phase, 'unknown')
  assert.equal((await f.engine.observe('A', stop.id, signal())).phase, 'unknown', 'A ready service does not resolve an unknown delete as successful')
  failDelete = false
  const accepted = await f.engine.execute('A', stop.id, stop.digest, signal(), undefined, true)
  assert.equal(accepted.phase, 'deleting')
  assert.equal((await f.engine.observe('A', stop.id, signal())).phase, 'deleting', 'A still-ready service has not stopped')
  deleted = true
  assert.equal((await f.engine.observe('A', stop.id, signal())).phase, 'deleted')
})

test('new MCP queries remain read-only and strip signed URLs, credentials and sensitive log fragments', async () => {
  const recipes = await invoke('research', 'list_training_recipes', { projectId: project }, async () => ({ items: [{ recipeId: 'sft-lora-v1', options: { lr: 0.001, api_key: 'PRIVATE' }, signed_url: 'PRIVATE' }] }))
  assert.deepEqual(recipes.items[0].options, { lr: 0.001 })
  const logs = await invoke('research', 'read_training_logs', { projectId: project, jobId: job }, async () => ({ lines: ['Bearer PRIVATE token=PRIVATE', 'step=2 loss=0.5'] }))
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE/)
  assert.match(JSON.stringify(logs), /loss=0.5/)
  const native=await invoke('research','read_training_logs',{projectId:project,jobId:job,round_id:revision},async path=>{
    assert.ok(path.endsWith('/logs?round_id='+revision))
    return {jobId:job,roundId:revision,traceId:'a'.repeat(32),items:[{timestamp:'2026-12-07T00:00:00Z',event:'train_step',phase:'training',details:{loss:0,step:3,token:'PRIVATE'}}],telemetry:{status:'available',observed_at:'2026-12-07T00:00:00Z',phases:{train_step:{timestamp:'2026-12-07T00:00:00Z',event:'train_step',details:{bytes:0,token:'PRIVATE'}}}}}
  })
  assert.equal(native.items[0].details.loss,0);assert.equal(native.roundId,revision);assert.doesNotMatch(JSON.stringify(native),/PRIVATE/)
  const gpu=await invoke('research','read_training_gpu_metrics',{projectId:project,jobId:job,round_id:revision,attempt_id:dataset},async path=>{
    assert.ok(path.endsWith('/metrics?round_id='+revision+'&attempt_id='+dataset))
    return {jobId:job,roundId:revision,attemptId:dataset,source:'dcgm_prometheus',status:'partial',quality:'historical',reasonCodes:['stale'],devices:[{deviceRef:'gpu-1',metrics:{util_percent:[{at:'2026-12-07T00:00:00Z',value:0}]},sampleCountByMetric:{util_percent:1}}]}
  })
  assert.equal(gpu.devices[0].metrics.util_percent[0].value,0);assert.equal(gpu.quality,'historical');assert.equal(gpu.roundId,revision)
  await assert.rejects(invoke('research','read_training_gpu_metrics',{projectId:project,jobId:job},async()=>({jobId:model,devices:[]})),/JOB_MISMATCH/)

  const raw = projection({ state: 'ready', token: 'PRIVATE', source: 'PRIVATE', inferenceUrl: 'https://synthetic.test/model?token=PRIVATE', progress: { global_step: 2, token: 'PRIVATE' } })
  assert.doesNotMatch(JSON.stringify(raw), /PRIVATE|inferenceUrl/)
  await assert.rejects(invoke('research', 'read_model_import', { projectId: project, importId: '../x' }, () => assert.fail('network called')), /INVALID_ARGUMENTS/)
})

test('benchmark registration validates uploaded evaluation format and live scorer catalog before any write', async () => {
  const f = fixture((path, init) => {
    if (path.endsWith('/benchmark/catalog')) return { items: [{ catalogId: 'synthetic-catalog', scorer: 'exact-text-v1' }], scorers: ['exact-text-v1'] }
    if (path.endsWith('/benchmark/benchmarks') && init.method === 'POST') return { benchmarkVersionId: 'bmv_synthetic', snapshotDigest: `sha256:${'b'.repeat(64)}`, runnerSpec: { adapter: 'synthetic' } }
    if (path.endsWith('/benchmark/benchmarks/bmv_synthetic')) return { benchmarkVersionId: 'bmv_synthetic', snapshotDigest: `sha256:${'b'.repeat(64)}`, runnerSpec: { adapter: 'synthetic' } }
  })
  const upload = f.training.prepareUpload('A', { projectId: project, path: 'synthetic.jsonl', name: 'synthetic.jsonl', size: 10, sha256: 'a'.repeat(64), source: 'workspace' })
  upload.phase = 'ready'; upload.dataset = { id: dataset, format: 'alpaca-sft-v1' }; f.training.save(upload)
  const input = { operation: 'freeze-benchmark', projectId: project, datasetRunId: upload.id, name: 'Synthetic', scorer: 'exact-text-v1' }
  const original = structuredClone(f.training.get('A', upload.id))
  await assert.rejects(f.engine.prepare('A', input, signal(), null), error => {
    const blocked = cloudPreparationFailure(error).structured
    assert.equal(blocked.code, 'BENCHMARK_DATASET_FORMAT_REQUIRED')
    assert.equal(blocked.remoteWriteDispatched, false)
    assert.deepEqual(blocked.recovery.arguments, { path: 'synthetic.jsonl', inputFormat: 'alpaca-sft-v1', benchmarkId: `heldout-${upload.id.slice(0, 8)}`, name: 'synthetic.jsonl' })
    assert.equal(blocked.recovery.tool, 'posttrain_eval_prepare')
    assert.equal(blocked.recovery.sourceRunId, upload.id)
    return true
  })
  assert.deepEqual(f.training.get('A', upload.id), original)
  assert.equal(f.engine.list('A').length, 0)
  const untrusted = cloudPreparationFailure(Object.assign(Error('BENCHMARK_DATASET_FORMAT_REQUIRED'), { recovery: { arguments: { path: 'PRIVATE' } } }))
  assert.equal(untrusted.structured.recovery, undefined)
  assert.doesNotMatch(JSON.stringify(untrusted), /PRIVATE/)
  await assert.rejects(f.engine.prepare('B', input, signal(), null), error => {
    assert.equal(cloudPreparationFailure(error).structured.recovery, undefined)
    return true
  })
  upload.dataset.format = 'benchmark-cases-v1'; f.training.save(upload)
  for (const scorer of ['exact', 'exact_match', 'llm_judge', undefined]) {
    await assert.rejects(f.engine.prepare('A', { ...input, scorer }, signal(), null), error => {
      assert.match(error.message, /SCORER_(REQUIRED|NOT_AVAILABLE)/); assert.deepEqual(error.allowedScorers, ['exact-text-v1']); return true
    })
  }
  await assert.rejects(f.engine.prepare('B', input, signal(), null), /EXECUTION_NOT_FOUND/)
  assert.equal(f.calls.some(call => call.method === 'POST'), false)
  const prepared = await f.engine.prepare('A', input, signal(), null)
  assert.deepEqual(prepared.request.body, { name: 'Synthetic', dataset_version_id: dataset, scorer: 'exact-text-v1' })
  await assert.rejects(f.engine.prepare('A', input, signal(), null, undefined, true), /ORIGINAL_OPERATION/)
  const rejected = { ...prepared, phase: 'rejected' }; f.engine.save(rejected)
  const next = await f.engine.prepare('A', input, signal(), null, undefined, true)
  assert.notEqual(next.id, prepared.id)
  const ready = await f.engine.execute('A', next.id, next.digest, signal())
  assert.equal(ready.remoteId, 'bmv_synthetic'); assert.equal(ready.phase, 'ready')
  assert.equal((await f.engine.observe('A', ready.id, signal())).lastError, null)
  const catalog = await f.engine.prepare('A', { operation: 'freeze-benchmark', projectId: project, catalogId: 'synthetic-catalog', name: 'Catalog' }, signal(), null)
  assert.equal(catalog.request.body.scorer, undefined, 'Catalog source keeps its registered scorer without an override')
  const query = await invoke('research', 'list_benchmark_catalog', { projectId: project }, async () => ({ items: [], scorers: ['exact-text-v1', 'Bearer PRIVATE'], token: 'PRIVATE' }))
  assert.deepEqual(query.scorers, ['exact-text-v1']); assert.doesNotMatch(JSON.stringify(query), /PRIVATE/)
})

test('cloud preparation returns bounded blockers for invalid references and unresolved attempts without remote writes', async () => {
  const tool = cloudTools(async () => ({ async prepare() { throw Object.assign(new Error('BENCHMARK_SCORER_NOT_AVAILABLE'), { allowedScorers: ['exact-text-v1'], token: 'PRIVATE' }) } })).find(tool => tool.name === 'posttrain_cloud_prepare')
  const context = { signal: signal(), session: { key: 'synthetic', lane: 'main' }, wake: { async bind() { return { bindingId: 'synthetic' } } } }
  const blocked = await tool.execute({ request: { operation: 'freeze-benchmark', projectId: project, name: 'Synthetic', catalogId: 'synthetic' } }, context)
  assert.equal(blocked.isError, true); assert.equal(blocked.structured.code, 'BENCHMARK_SCORER_NOT_AVAILABLE')
  assert.equal(blocked.structured.remoteWriteDispatched, false); assert.deepEqual(blocked.structured.allowedScorers, ['exact-text-v1'])
  assert.doesNotMatch(JSON.stringify(blocked), /PRIVATE/)
})

test('one session workbench consolidates legacy views and retries, serializes updates and keeps other tasks and sessions isolated', async () => {
  const { publishWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { executionSurface } = await import('../src/training/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const owned = store(), open = new Map(), calls = []
  const context = { signal: signal(), session: { key: 'unified-A', lane: 'main' }, store: owned,
    tools: { async invoke(name, input) {
      calls.push({ name, input })
      if (name === 'ui_close') { const old = open.get(input.surfaceId); if (old) { assert.equal(old.revision, input.expectedRevision); open.delete(input.surfaceId) }; return { content: [] } }
      assert.fail('Native workbench must never call ui_render/ui_update')
    } } }
  const scope = keyFor(context), f = fixture()
  const run = f.training.prepare(scope, { projectId: project, modelId: model, datasetId: dataset, modelName: 'Synthetic model', datasetName: 'Synthetic data', goal: 'SFT', planId: 'synthetic' }, null)
  run.phase = 'succeeded'; f.training.save(run)
  const upload = f.training.prepareUpload(scope, { projectId: project, path: 'synthetic.json', name: 'Synthetic data', size: 10, sha256: 'a'.repeat(64), source: 'workspace' })
  upload.phase = 'ready'; f.training.save(upload)
  const cloud = Array.from({ length: 9 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, scope, revision: 1,
    createdAt: `2026-12-05T00:00:0${index}Z`, updatedAt: `2026-12-05T00:00:0${index}Z`, phase: index < 3 ? 'rejected' : 'prepared',
    input: { operation: 'freeze-benchmark', projectId: project, datasetRunId: upload.id, name: 'Synthetic', scorer: `scorer-${index}` },
    digest: 'a'.repeat(64), remoteId: null, observation: null, observedAt: null, lastError: null }))
  for (const entry of [run, upload]) { const id = `legacy-${entry.id}`; open.set(id, executionSurface(entry, id, 1)); owned.set(`execution-ui:${entry.id}`, { id, revision: 1 }) }
  for (const entry of cloud) { const id = `legacy-${entry.id}`; open.set(id, cloudSurface(entry, id, 1)); owned.set(`cloud-ui:${entry.id}`, { id, revision: 1 }) }
  open.set('unrelated-view', { revision: 1, title: 'Other plugin' })
  const facts = { executions: [run, upload], cloud }, before = JSON.stringify(facts)
  assert.equal(await publishWorkbench(context, facts), true)
  const handle = workbenchHandle(context), surface = readWorkbench(context).view
  assert.equal(open.size, 1); assert.equal(open.has('unrelated-view'), true)
  assert.equal(workbenchProjection(surface).data.flow.length, 3)
  const retry = workbenchProjection(surface).data.flow.find(step => step.label === '评测集登记')
  assert.equal(retry.status, 'failed'); assert.match(retry.description, /3 次执行，3 次失败，6 次待执行/)
  assert.match(retry.details, /第 1 次/); assert.match(retry.details, /第 9 次/)
  assert.equal(JSON.stringify(facts), before, 'Combining and closing projections never mutates business facts')
  const newer = { ...run, phase: 'running', revision: run.revision + 1, observation: { trainer_summary: { global_step: 3, last_loss: 0.7, trend: [{ step: 3, loss: 0.7 }] } } }
  await Promise.all([publishWorkbench(context, { executions: [newer] }), publishWorkbench(context, { cloud })])
  assert.equal(workbenchHandle(context).id, handle.id); assert.equal(open.size, 1)
  assert.ok(Object.values(readWorkbench(context).view.data).some(value => value?.step === 3 && value?.loss === 0.7))
  await publishWorkbench(context, { executions: [run] })
  assert.ok(Object.values(readWorkbench(context).view.data).some(value => value?.step === 3), 'A late old result cannot replace newer metrics')
  const reloaded = { ...context, session: { ...context.session } }
  await publishWorkbench(reloaded)
  assert.equal(workbenchHandle(reloaded).id, handle.id)
  const other = { ...context, session: { key: 'unified-B', lane: 'main' } }
  await publishWorkbench(other, facts)
  assert.equal(workbenchHandle(other), undefined)
  const lane = { ...context, session: { ...context.session, lane: 'other' } }
  await publishWorkbench(lane, facts)
  assert.equal(workbenchHandle(lane), undefined)
  assert.ok(calls.every(call => call.name === 'ui_close'), 'Native publication only retires known legacy surfaces')
  assert.equal(f.calls.some(call => call.method === 'POST'), false)
})

test('parallel training metrics remain separate and long history stays inside the native surface budget', async () => {
  const { publishWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const owned = store(); let last
  const context = { signal: signal(), session: { key: 'parallel', lane: 'main' }, store: owned,
    tools: { async invoke() { assert.fail('Native publication has no generic surface') } } }
  const f = fixture(), scope = keyFor(context)
  const base = f.training.prepare(scope, { projectId: project, modelId: model, datasetId: dataset, modelName: 'Model A', datasetName: 'Data A', goal: 'first' }, null)
  const other = f.training.prepare(scope, { ...base.spec, modelName: 'Model B', goal: 'second' }, null)
  for (const [record, loss] of [[base, 0.1], [other, 0.9]]) { record.phase = 'running'; record.observation = { trainer_summary: { global_step: 5, last_loss: loss, trend: [{ step: 5, loss }] } }; f.training.save(record) }
  await publishWorkbench(context, { executions: [base, other] })
  last = { ...readWorkbench(context).view, id: workbenchHandle(context).id, revision: 1, title: '后训练工作台', placement: { inline: false, workbench: true, preferred: 'workbench' }, actions: [] }
  assert.equal(new Set(workbenchProjection(last).data.flow.map(step => step.label)).size, 2)
  assert.deepEqual(Object.values(workbenchProjection(last).data).filter(value => value && typeof value === 'object' && !Array.isArray(value) && 'loss' in value).map(value => value.loss).sort(), [0.1, 0.9])
  const history = Array.from({ length: 150 }, (_, i) => ({ ...base, id: `old-${i}`, revision: 1, phase: 'succeeded', createdAt: `2025-${String(i).padStart(8, '0')}`, updatedAt: '2025-01-01T00:00:00Z' }))
  await publishWorkbench(context, { executions: history })
  last = { ...readWorkbench(context).view, id: workbenchHandle(context).id, revision: 1, title: '后训练工作台', placement: { inline: false, workbench: true, preferred: 'workbench' }, actions: [] }
  assert.ok(Buffer.byteLength(JSON.stringify(last)) <= 32768); assert.equal(validIntelligentSurface(last), true)
  assert.equal(workbenchProjection(last).data.flow.length, 32); assert.match(workbenchProjection(last).data.flow[0].label, /较早记录/)
  assert.equal(last.id, workbenchHandle(context).id)
})

test('native projection failure preserves business records; retry and reopen keep one panel identity', async () => {
  const { publishWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const owned = store(), broken = { ...owned, set() { throw Error('SYNTHETIC_STORE_FAILURE') } }
  const context = { signal: signal(), session: { key: 'publication-failure', lane: 'main' }, store: broken,
    tools: { async invoke() { assert.fail('No generic render/update is allowed') } } }
  const f = fixture(), run = f.training.prepare(keyFor(context), { projectId: project, modelId: model, datasetId: dataset, modelName: 'Synthetic', datasetName: 'Data', goal: 'SFT' }, null)
  const original = JSON.stringify(run)
  assert.equal(await publishWorkbench(context, { executions: [run] }), false)
  assert.equal(workbenchHandle(context), undefined)
  context.store = owned
  assert.equal(await publishWorkbench(context, { executions: [run] }), true)
  const handle = workbenchHandle(context)
  assert.equal(handle.native, true)
  assert.equal(await publishWorkbench(context, { executions: [run] }, true), true)
  assert.equal(workbenchHandle(context).id, handle.id)
  assert.equal(JSON.stringify(run), original)
  const oversized = { ...context, store: store() }
  const long = { ...run, spec: { ...run.spec, goal: 'x'.repeat(40000) } }
  assert.equal(await publishWorkbench(oversized, { executions: [long] }), false)
  assert.equal(workbenchHandle(oversized), undefined)
})

test('public model download/import checks quota and source and preserves registered identity and unknown requests', async () => {
  let available=1,fail=false
  const f=fixture((path,init)=>{
    if(path.endsWith('/model-quota'))return{available}
    if(path.endsWith('/model-downloads')||path.endsWith('/model-imports')){if(fail)throw new RequestError('WRITE_OUTCOME_UNKNOWN','unknown');return{importId:job,state:'queued'}}
    if(path.endsWith('/model-imports/'+job))return{importId:job,state:'completed',model:{modelVersionId:model,manifestSha256:'a'.repeat(64),manifestVersion:'fixed',resolvedRevision:'b'.repeat(40)}}
  })
  for(const url of ['https://other.invalid/model','https://huggingface.co/a/b/blob/main/file','https://user:password@huggingface.co/a/b','https://modelscope.cn/models/a/b?token=x'])await assert.rejects(f.engine.prepare('A',{operation:'model-download',projectId:project,url},signal(),null),/URL_INVALID/)
  available=0;await assert.rejects(f.engine.prepare('A',{operation:'model-import',projectId:project,sourceRef:'fixed'},signal(),null),/QUOTA/);available=1
  const p=await f.engine.prepare('A',{operation:'model-download',projectId:project,url:'https://huggingface.co/synthetic/model',revision:'b'.repeat(40)},signal(),null)
  fail=true;assert.equal((await f.engine.execute('A',p.id,p.digest,signal())).phase,'unknown');await assert.rejects(f.engine.execute('A',p.id,p.digest,signal()),/RECONCILIATION/)
  fail=false;assert.equal((await f.engine.execute('A',p.id,p.digest,signal(),undefined,true)).remoteId,job)
  const done=await f.engine.observe('A',p.id,signal());assert.equal(done.phase,'completed');assert.equal(done.observation.model.modelVersionId,model)
  assert.deepEqual(f.calls.filter(x=>x.method==='POST').map(x=>x.key),[p.id,p.id]);assert.throws(()=>f.engine.get('B',p.id),/NOT_FOUND/)
})
test('public deployment validates startup/context/output/TTL, and leases stay eval-only until released',async()=>{
  let released=false
  const f=fixture((path,init)=>{
    if(path.endsWith('/serving-profiles'))return{items:[{site:'synthetic',framework:'vllm',resourceProfile:'gpu-1x',startupProfile:'fixed',maxTtlSec:900,maxCompletionTokens:512,startupParameters:{context_length:{minimum:256,maximum:2048}}}]}
    if(path.endsWith('/benchmark/leases')&&init.method==='POST')return{leaseId:job,status:'active'}
    if(path.endsWith('/benchmark/leases/'+job)){if(init.method==='DELETE')return{acknowledged:true};return{leaseId:job,status:released?'released':'active',releaseRequested:true}}
  })
  await assert.rejects(f.engine.prepare('A',{operation:'model-release',projectId:project,modelVersionId:model},signal(),null),/ADMIN_PERMISSION/)
  const input={...deployInput,startupProfile:'fixed',contextLength:1024,maxCompletionTokens:256}
  for(const change of [{contextLength:4096},{maxCompletionTokens:1024},{ttlSec:1800},{startupProfile:'missing'}])await assert.rejects(f.engine.prepare('A',{...input,...change},signal(),null),/PROFILE_NOT_AVAILABLE/)
  const p=await f.engine.prepare('A',input,signal(),null);assert.equal(p.request.body.ttl_sec,900);assert.deepEqual(p.request.body.startup_parameters,{context_length:1024});assert.equal(p.request.body.max_completion_tokens,256)
  const lease=await f.engine.prepare('A',{operation:'lease-acquire',projectId:project,profile:'cpu-small',ttlSec:120},signal(),null)
  assert.equal(lease.request.body.purpose,'eval_run');assert.equal(lease.request.body.runId,lease.id)
  await f.engine.execute('A',lease.id,lease.digest,signal());const release=await f.engine.prepare('A',{operation:'lease-release',projectId:project,leaseRunId:lease.id},signal(),null)
  assert.equal((await f.engine.execute('A',release.id,release.digest,signal())).phase,'releasing');assert.equal((await f.engine.observe('A',release.id,signal())).phase,'releasing')
  released=true;assert.equal((await f.engine.observe('A',release.id,signal())).phase,'released')
  const {done}=await import('../src/cloud/contracts.ts');assert.equal(done('completed'),true);assert.equal(cloudSurface({...p,phase:'completed'},'synthetic-completed',1).data.steps[1].status,'completed')
})

test('own local benchmark freezes through public MCP without Eval, uses every case and checks session scope', async()=>{
  const { registerSnapshot } = await import('../src/benchmarks/library.ts')
  const owned=store(),manifest={schemaVersion:'1.0',benchmarkId:'synthetic-local',name:'Synthetic',evalMode:'api_single_turn',defaultGrader:{type:'exact_match',caseSensitive:true,normalizeWhitespace:true},casesFile:'cases.jsonl'}
  const casesText=Array.from({length:950},(_,i)=>JSON.stringify({caseId:`c${i}`,input:{prompt:`Question ${i}`},reference:{expected:`Expected ${i}`}})).join('\n')+'\n'
  const saved=registerSnapshot(owned,'A',{manifest,casesText}),localId='99999999-9999-4999-8999-999999999999'
  owned.set(`eval-benchmark:A:${localId}`,{scope:'A',registry:'posttrain-local',phase:'ready',snapshotDigest:saved.snapshotDigest,versionId:saved.versionId,caseCount:950})
  const managed=store(),sent=[]
  const f=fixture((path,init)=>{
    if(path.endsWith('/benchmark/catalog'))return{scorers:['exact-text-v1'],items:[]}
    if(path.endsWith('/benchmark/benchmarks')&&init.method==='POST'){
      sent.push({key:init.key,body:structuredClone(init.body)})
      if(sent.length===1)throw new RequestError('WRITE_OUTCOME_UNKNOWN','unknown')
      return{benchmarkVersionId:revision,snapshotDigest:saved.snapshotDigest,runnerSpec:{adapter:'synthetic'},state:'ready'}
    }
    return undefined
  },managed)
  const input={operation:'freeze-benchmark',projectId:project,name:'Synthetic local freeze',localBenchmarkRunId:localId,scorer:'exact-text-v1'}
  const localSource={scope:'A',runId:localId,snapshot:saved.snapshot}
  const prepared=await f.engine.prepare('A',input,signal(),null,undefined,false,localSource)
  assert.equal(prepared.request.body.cases.length,950);assert.deepEqual(prepared.request.body.cases.at(-1),{caseId:'c949',prompt:'Question 949',answer:'Expected 949'});assert.ok(f.calls.every(c=>(c.method??'GET')==='GET'))
  const persisted=managed.get(`cloud:${prepared.id}`)
  assert.equal(owned.get(`cloud:${prepared.id}`),undefined,'tool and managed namespaces remain separate')
  assert.ok(Buffer.byteLength(JSON.stringify(persisted))<65536)
  assert.equal(persisted.request.body.cases,null)
  const restored=new CloudEngine(managed,async()=>assert.fail('No network when restoring'),f.training,signal()).get('A',prepared.id)
  assert.equal(restored.request.body.cases.length,950);assert.equal(restored.digest,prepared.digest)
  assert.deepEqual(restored.request,prepared.request)
  assert.equal((await f.engine.execute('A',prepared.id,prepared.digest,signal())).phase,'unknown')
  await f.engine.execute('A',prepared.id,prepared.digest,signal(),undefined,true)
  assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);assert.equal(sent[0].body.cases.length,950)
  await assert.rejects(f.engine.prepare('B',input,signal(),null,undefined,false,localSource),/LOCAL_BENCHMARK_NOT_READY/)
  await assert.rejects(f.engine.prepare('A',{...input,catalogId:'other'},signal(),null),/ONE_BENCHMARK_SOURCE_REQUIRED/)
})

test('new generation budgets and stops are policy-checked, frozen exactly and preserved through unknown recovery',async()=>{
 let supported=true,budget=8192,offline=true
 const route=(path,init)=>{
  if(path.endsWith('/benchmark/catalog'))return{items:[{catalogId:'synthetic-catalog',scorer:'exact-text-v1',state:'ready',generationPolicy:{maxCompletionTokens:budget,customStopSequencesSupported:supported}}],scorers:['exact-text-v1']}
  if(path.includes('/benchmark/generation-defaults/')){if(init.method==='PATCH')return{acknowledged:true};return{scorer:'exact-text-v1',maxCompletionTokens:budget,customStopSequencesSupported:supported,defaultStopSequences:['END']}}
  if(path.endsWith('/benchmark/benchmarks')&&init.method==='POST'){if(offline)throw new RequestError('WRITE_UNKNOWN','unknown');return{benchmarkId:'bmv_new',state:'ready'}}
 }
 const f=fixture(route)
 const base={operation:'freeze-benchmark',projectId:project,name:'Generation settings',catalogId:'synthetic-catalog',maxCompletionTokens:8192,stopSequences:[]}
 const prepared=await f.engine.prepare('A',base,signal(),null)
 assert.equal(f.calls.some(c=>c.method==='POST'),false)
 assert.deepEqual(prepared.request.body,{name:base.name,catalogId:base.catalogId,maxCompletionTokens:8192,stopSequences:[]})
 for(const stops of [['END','END'],[''],['x'.repeat(65)],['1','2','3','4','5']])await assert.rejects(f.engine.prepare('A',{...base,stopSequences:stops},signal(),null),/CLOUD_INPUT_INVALID/)
 await assert.rejects(f.engine.prepare('A',{...base,maxCompletionTokens:8193},signal(),null),/CLOUD_INPUT_INVALID/)
 supported=false
 await assert.rejects(f.engine.prepare('A',{...base,name:'Unsupported'},signal(),null),/STOP_SEQUENCES/)
 await assert.rejects(f.engine.execute('A',prepared.id,prepared.digest,signal()),/STOP_SEQUENCES/)
 assert.equal(f.calls.some(c=>c.method==='POST'),false)
 supported=true;budget=1024
 await assert.rejects(f.engine.execute('A',prepared.id,prepared.digest,signal()),/BUDGET_NOT_AVAILABLE/)
 budget=8192
 assert.equal((await f.engine.execute('A',prepared.id,prepared.digest,signal())).phase,'unknown')
 offline=false
 const recovered=fixture(route,f.store)
 assert.equal((await recovered.engine.execute('A',prepared.id,prepared.digest,signal(),undefined,true)).phase,'ready')
 const writes=[...f.calls,...recovered.calls].filter(c=>c.method==='POST')
 assert.deepEqual(writes.map(c=>c.key),[prepared.id,prepared.id]);assert.deepEqual(writes[0].body,writes[1].body)
 const withStop=await f.engine.prepare('A',{...base,name:'Explicit stop',stopSequences:['END']},signal(),null)
 assert.deepEqual(withStop.request.body.stopSequences,['END']);assert.notEqual(withStop.digest,prepared.digest)
 const inherited=await f.engine.prepare('A',{operation:'freeze-benchmark',projectId:project,name:'Inherited',catalogId:'synthetic-catalog'},signal(),null)
 assert.equal(Object.hasOwn(inherited.request.body,'stopSequences'),false)
 await assert.rejects(f.engine.prepare('A',{operation:'benchmark-default',projectId:project,scorer:'exact-text-v1',maxCompletionTokens:8192},signal(),null),/ADMIN_PERMISSION/)
 const admin=fixture((path,init)=>path==='/v1/projects'?{items:[{projectId:project,role:'owner'}]}:route(path,init))
 const configured=await admin.engine.prepare('A',{operation:'benchmark-default',projectId:project,scorer:'exact-text-v1',maxCompletionTokens:8192},signal(),null)
 assert.deepEqual(configured.request.body,{maxCompletionTokens:8192})
 const reset=await admin.engine.prepare('A',{operation:'benchmark-default',projectId:project,scorer:'exact-text-v1',maxCompletionTokens:null},signal(),null)
 assert.deepEqual(reset.request.body,{maxCompletionTokens:null});assert.equal(admin.calls.some(c=>c.method==='PATCH'),false)
 const read=await invoke('research','read_benchmark_generation_default',{projectId:project,scorer:'exact-text-v1'},async path=>{assert.ok(path.endsWith('/exact-text-v1'));return{maxCompletionTokens:8192,customStopSequencesSupported:true,defaultStopSequences:['END'],token:'PRIVATE'}})
 assert.equal(read.maxCompletionTokens,8192);assert.deepEqual(read.defaultStopSequences,['END']);assert.doesNotMatch(JSON.stringify(read),/PRIVATE/)
 const catalog=await invoke('research','list_benchmark_catalog',{projectId:project},async()=>route('/benchmark/catalog',{}))
 assert.equal(catalog.items[0].generationPolicy.customStopSequencesSupported,true)
})

test('multi-GPU and on-demand inference use project-advertised profiles, retain frozen resources and never imply training readiness',async()=>{
 let resource='gpu-2x',available=true
 const f=fixture((path,init)=>{
  if(path.includes('/models?'))return{items:[]}
  if(path.includes('/base-models?')){assert.match(path,/availability=deployable/);return{items:[{id:model,ready_at:null,trainable:false,archive_state:'registered'}]}}
  if(path.endsWith('/serving-profiles'))return{items:available?[{site:'synthetic',framework:'vllm',resourceProfile:resource,startupProfile:'multi',gpuCount:Number(resource[4]),maxTtlSec:900,maxCompletionTokens:8192}]:[]}
  if(path.endsWith('/deployments')&&init.method==='POST')return{deploymentId:deployment,state:'queued'}
 })
 for(const profile of ['gpu-2x','gpu-4x','gpu-8x']){
  resource=profile
  const prepared=await f.engine.prepare('A',{...deployInput,resourceProfile:profile,startupProfile:'multi',ttlSec:900,maxCompletionTokens:4096},signal(),null)
  assert.equal(prepared.request.body.resource_profile,profile);assert.equal(prepared.modelVersionId,model)
  available=false
  await assert.rejects(f.engine.execute('A',prepared.id,prepared.digest,signal()),/SERVING_PROFILES_UNAVAILABLE/)
  assert.equal(f.calls.filter(c=>c.method==='POST').length,0)
  available=true
 }
 resource='gpu-2x'
 const frozen=f.engine.list('A').find(r=>r.input.resourceProfile==='gpu-2x')
 await f.engine.execute('A',frozen.id,frozen.digest,signal())
 assert.equal(f.calls.find(c=>c.method==='POST').body.resource_profile,'gpu-2x')
 await assert.rejects(f.engine.prepare('A',{...deployInput,resourceProfile:'gpu-8x'},signal(),null),/SERVING_PROFILE_NOT_AVAILABLE/)
 await assert.rejects(f.engine.prepare('A',{...deployInput,resourceProfile:'gpu-16x'},signal(),null),/CLOUD_INPUT_INVALID/)
 const result=await invoke('research','read_serving_profiles',{projectId:project},async()=>({items:[{site:'synthetic',resourceProfile:'gpu-2x',gpuCount:2,maxCompletionTokens:8192,startupParameters:{context_length:{minimum:256,maximum:4096}},token:'PRIVATE'}]}))
 assert.equal(result.items[0].gpuCount,2);assert.equal(result.items[0].maxCompletionTokens,8192);assert.equal(result.items[0].startupParameters.context_length.maximum,4096)
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
})
