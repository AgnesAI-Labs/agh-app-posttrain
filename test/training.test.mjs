import { readWorkbench } from '../src/workbench.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { TrainingEngine } from '../src/training/engine.ts'
import { RequestError, putPart } from '../src/training/http.ts'
import { executeUpload, hashSource, observeUpload } from '../src/training/upload.ts'
import { trainingTools } from '../src/training/tools.ts'
import { artifactPage, jobObservation, trainingResult } from '../src/training/contracts.ts'
import { executionSurface } from '../src/training/workbench.ts'
import { validIntelligentSurface } from '@agnes/protocol/intelligent-ui'
import { keyFor } from '../src/planning/state.ts'

const project = '11111111-1111-4111-8111-111111111111'
const model = '22222222-2222-4222-8222-222222222222'
const data = '33333333-3333-4333-8333-333333333333'
const job = '44444444-4444-4444-8444-444444444444'
const upload = '55555555-5555-4555-8555-555555555555'
const cosAuthorization = `q-sign-algorithm=sha1&q-ak=SYNTHETIC&q-sign-time=1;2&q-key-time=1;2&q-header-list=content-length;host&q-url-param-list=&q-signature=${'a'.repeat(40)}`
const signal = () => new AbortController().signal
const spec = {
  projectId: project,
  modelId: model,
  datasetId: data,
  modelPage: 1,
  datasetPage: 1,
  projectName: 'Synthetic project',
  modelName: 'Synthetic model',
  datasetName: 'Synthetic data',
  goal: 'SFT',
  successCriteria: 'Review',
  planId: 'synthetic',
}
function store() {
  let rows = new Map()
  return {
    get: (key) => structuredClone(rows.get(key)),
    set: (key, value) => rows.set(key, structuredClone(value)),
    delete: (key) => rows.delete(key),
    scan({ prefix, limit, cursor }) {
      const all = [...rows]
        .filter(([key]) => key.startsWith(prefix) && (!cursor || key > cursor))
        .sort(([a], [b]) => a.localeCompare(b))
      return {
        rows: all.slice(0, limit).map(([key, value]) => ({ key, value: structuredClone(value) })),
        ...(all.length > limit ? { nextCursor: all[limit - 1][0] } : {}),
      }
    },
    transaction(work) {
      const before = structuredClone(rows)
      try {
        return work()
      } catch (error) {
        rows = before
        throw error
      }
    },
  }
}
const observation = (state = 'running') => ({
  id: job,
  state,
  phase: state,
  stages: [{ stage: 'training', phase: state }],
  observed_at: '2026-12-04T00:00:00Z',
  poll_after_seconds: 2,
  trainer_state: 'available',
  trainer_summary: { global_step: 10, last_loss: 0.5, trend: [{ step: 10, loss: 0.5 }] },
})
function fixture(extra = {}) {
  const calls = []
  const owned = extra.store ?? store()
  const api = async (path, init = {}) => {
    calls.push({ path, ...init })
    init.signal?.throwIfAborted()
    if (extra.route) {
      const response = await extra.route(path, init)
      if (response !== undefined) return response
    }
    if (path === '/v1/projects') return { items: [{ projectId: project, role: extra.role ?? 'editor' }] }
    if (path.includes('/datasets?'))
      return { items: [{ id: data, state: 'ready', can_train: extra.canTrain ?? true }] }
    if (path.split('?')[0].endsWith('/inputs')) return { models: [model], datasets: [data] }
    if (path.includes('/models?')) return { items: [{ id: model, ready_at: '2026-12-01T00:00:00Z' }] }
    if (path.startsWith('/v1/base-models?'))
      return { items: [{ id: model, ready_at: '2026-12-01T00:00:00Z' }] }
    if (path.endsWith('/training-jobs') || path.endsWith('/observations') || path.endsWith('/cancel'))
      return observation(extra.state ?? 'running')
    if (path.endsWith('/artifacts?page=1'))
      return {
        items: [
          {
            artifact_id: 'adapter',
            name: 'adapter.safetensors',
            type: 'lora_adapter',
            digest: { algorithm: 'sha256', value: 'a'.repeat(64) },
            download_url: 'DO_NOT_EXPOSE',
            backend_ref: 'DO_NOT_EXPOSE',
          },
        ],
        next_page: null,
      }
    if (path.endsWith('/results'))
      return {
        schema: 'agh-eval.training-result/v1',
        jobId: job,
        status: 'succeeded',
        method: 'lora_sft',
        finishedAt: '2026-12-04T00:00:00Z',
        platform: { model_version_id: model, dataset_version_id: data },
        secret: 'DO_NOT_EXPOSE',
      }
    throw new Error('UNEXPECTED_ROUTE')
  }
  const engine = new TrainingEngine(owned, api, signal(), undefined, extra.wakes)
  return { engine, calls, store: owned }
}
test('frozen default training submits one durable job with the original key; cancellation and resource closure remain distinct', async () => {
  const f = fixture()
  const record = f.engine.prepare('A', spec, null)
  assert.equal(f.engine.prepare('A', spec, null).id, record.id)
  const accepted = await f.engine.submit('A', record.id, record.digest, signal())
  assert.equal(accepted.remoteId, job)
  assert.equal(accepted.phase, 'running')
  const posted = f.calls.find((call) => call.method === 'POST')
  assert.equal(posted.key, record.id)
  assert.deepEqual(posted.body, { model_version_id: model, dataset_version_id: data })
  assert.equal((await f.engine.submit('A', record.id, record.digest, signal())).remoteId, job)
  assert.equal(f.calls.filter((call) => call.method === 'POST').length, 1)
  assert.throws(() => f.engine.get('B', record.id), /EXECUTION_NOT_FOUND/)
  await assert.rejects(f.engine.submit('A', record.id, 'bad', signal()), /TRAINING_SPEC_CHANGED/)
  const cancelled = await f.engine.cancel('A', record.id, record.digest, signal())
  assert.equal(cancelled.cancellation, 'requested')
  assert.equal(cancelled.phase, 'running')
  assert.equal(cancelled.resourceClosure, 'platform-managed-unconfirmed')
  assert.equal(validIntelligentSurface(executionSurface(cancelled, 'synthetic', 1)), true)
  const view = executionSurface(cancelled, 'synthetic', 1)
  assert.ok(!view.components.some((component) => component.kind === 'tabs'))
  const trace = view.components.find((component) => component.id === 'stages')
  assert.equal(trace.kind, 'steps')
  assert.equal(view.data.stages.find((step) => step.id === 'cancel').description, '取消请求已受理')
  assert.doesNotMatch(JSON.stringify(view), /能力边界|待对接|资源收尾|请求摘要|SHA-256/)
  const preparedView = executionSurface(record, 'prepared', 1)
  assert.deepEqual(
    preparedView.data.stages.map((step) => step.id),
    ['prepared'],
  )
  assert.equal(
    preparedView.components.some((component) => component.id === 'metrics'),
    false,
  )
  assert.equal(
    executionSurface(record, 'prepared', 1).components.some((component) => component.kind === 'chart'),
    false,
    'No placeholder Loss chart before observations',
  )
})
test('unknown submission survives restart without a write and reconciles with exactly the same key', async () => {
  let fail = true
  const f = fixture({
    route: async (path, init) => {
      if (path.endsWith('/training-jobs') && init.method === 'POST' && fail)
        throw new RequestError('internal_error', 'unknown', 500, {
          code: 'internal_error',
          causeCode: '5537',
          traceId: 'synthetic-trace',
          requestTrace: { requestId: 'synthetic-request' },
          token: 'PRIVATE',
          message: 'Bearer PRIVATE https://private.invalid',
        })
    },
  })
  const record = f.engine.prepare('A', spec, null)
  const unknown = await f.engine.submit('A', record.id, record.digest, signal())
  assert.equal(unknown.phase, 'unknown')
  assert.equal(unknown.lastError, 'internal_error')
  assert.equal(unknown.errorEvidence.upstreamHttpStatus, 500)
  assert.equal(unknown.errorEvidence.traceId, 'synthetic-trace')
  assert.equal(unknown.errorEvidence.requestTrace.requestId, 'synthetic-request')
  assert.doesNotMatch(JSON.stringify(unknown.errorEvidence), /PRIVATE|private.invalid/)
  assert.equal(f.engine.get('A', record.id).errorEvidence.traceId, 'synthetic-trace')
  const unknownView = executionSurface(unknown, 'unknown', 1)
  assert.deepEqual(
    unknownView.data.stages.map((step) => step.id),
    ['prepared', 'submit'],
  )
  assert.equal(unknownView.data.stages[1].status, 'unknown')
  assert.equal(unknownView.data.stages[1].state, 'active')
  assert.equal(validIntelligentSurface(unknownView), true)
  assert.equal(f.engine.get('A', record.id).resourceClosure, 'platform-managed-unconfirmed')
  await assert.rejects(f.engine.submit('A', record.id, record.digest, signal()), /RECONCILE_SAME/)
  await f.engine.recover()
  await f.engine.tick()
  assert.equal(f.calls.filter((call) => call.method === 'POST').length, 1)
  fail = false
  assert.equal((await f.engine.submit('A', record.id, record.digest, signal(), true)).remoteId, job)
  assert.deepEqual(
    f.calls.filter((call) => call.method === 'POST').map((call) => call.key),
    [record.id, record.id],
  )
  const crash = f.engine.prepare('A', { ...spec, goal: 'Other' }, null)
  crash.phase = 'submitting'
  f.engine.save(crash)
  const next = fixture({ store: f.store })
  await next.engine.recover()
  await next.engine.tick()
  assert.equal(next.engine.get('A', crash.id).phase, 'unknown')
  assert.equal(next.calls.filter((call) => call.method === 'POST').length, 0)
})
test('permission and data readiness changes refuse before submission; approval cannot be supplied as a tool argument', async () => {
  for (const options of [{ role: 'viewer' }, { role: 'unknown' }, { canTrain: false }]) {
    const f = fixture(options)
    const record = f.engine.prepare('A', spec, null)
    await assert.rejects(f.engine.submit('A', record.id, record.digest, signal()), /PERMISSION|TRAINABLE/)
    assert.equal(
      f.calls.some((call) => call.method === 'POST'),
      false,
    )
  }
  const tool = trainingTools(async () => assert.fail('Unapproved runtime access')).find(
    (t) => t.name === 'posttrain_training_submit',
  )
  assert.equal(tool.meta.requiresApproval, 'always')
  await assert.rejects(
    tool.execute({ runId: job, specDigest: 'a'.repeat(64), platformDefaults: true }, { signal: signal() }),
    /NATIVE_APPROVAL_REQUIRED/,
  )
})
test('confirmed recipe and all advertised training options freeze exactly, revalidate and recover with the same key', async () => {
  const dynamic = fixture({
    route: (path) =>
      path.endsWith('/training-recipes')
        ? {
            items: [
              {
                recipeId: 'team/dpo-full-v3',
                trainingObjective: 'dpo',
                updateMethod: 'full',
                datasetFormat: 'alpaca-pairwise-v1',
                options: { learning_rate: { type: 'number', minimum: 0.00001, maximum: 0.001 } },
              },
            ],
          }
        : path.includes('/datasets?')
          ? { items: [{ id: data, state: 'ready', can_train: true, format: 'alpaca-pairwise-v1' }] }
          : undefined,
  })
  const dynamicSpec = {
    ...spec,
    recipeId: 'team/dpo-full-v3',
    trainingObjective: 'dpo',
    updateMethod: 'full',
    trainingOptions: { learning_rate: 0.0002 },
  }
  const revoked = fixture({
    route: (path) =>
      path.endsWith('/training-recipes')
        ? {
            items: [
              {
                recipeId: dynamicSpec.recipeId,
                trainingObjective: 'dpo',
                updateMethod: 'full',
                options: { learning_rate: { type: 'number', minimum: 0.00001, maximum: 0.001 } },
              },
            ],
            recipes: [{ recipeId: dynamicSpec.recipeId, available: false }],
          }
        : undefined,
  })
  await assert.rejects(revoked.engine.validate(dynamicSpec, signal()), /TRAINING_RECIPE_NOT_AVAILABLE/)
  await dynamic.engine.validate(dynamicSpec, signal())
  assert.ok(dynamic.calls.some(({ path }) => path.endsWith('/inputs?recipe_id=team%2Fdpo-full-v3')))
  await assert.rejects(
    dynamic.engine.validate({ ...dynamicSpec, updateMethod: 'lora' }, signal()),
    /AXES_MISMATCH/,
  )
  await assert.rejects(
    dynamic.engine.validate({ ...dynamicSpec, trainingOptions: { learning_rate: 1 } }, signal()),
    /TRAINING_OPTIONS_INVALID/,
  )
  const badFormat = fixture({
    route: (path) =>
      path.endsWith('/training-recipes')
        ? {
            items: [
              {
                recipeId: 'team/dpo-full-v3',
                trainingObjective: 'dpo',
                updateMethod: 'full',
                datasetFormat: 'alpaca-pairwise-v1',
                options: {},
              },
            ],
          }
        : undefined,
  })
  await assert.rejects(
    badFormat.engine.validate({ ...dynamicSpec, trainingOptions: {} }, signal()),
    /DATASET_FORMAT_MISMATCH/,
  )
  assert.equal(
    [...dynamic.calls, ...badFormat.calls].some((c) => c.method === 'POST'),
    false,
  )

  const options = {
    learning_rate: { type: 'number', minimum: 0.000001, maximum: 0.001 },
    num_train_epochs: { type: 'number', exclusiveMinimum: 0, maximum: 5 },
    per_device_train_batch_size: { type: 'integer', minimum: 1, maximum: 8 },
    max_steps: { type: 'integer', minimum: 1, maximum: 100 },
    lora_rank: { type: 'integer', minimum: 1, maximum: 32 },
  }
  let advertised = options,
    offline = true
  const f = fixture({
    route: (path, init) =>
      path.endsWith('/training-recipes')
        ? { items: [{ recipeId: 'sft-lora-v1', options: advertised }] }
        : init.method === 'POST' && offline
          ? Promise.reject(new RequestError('WRITE_UNKNOWN', 'unknown'))
          : undefined,
  })
  const trainingOptions = {
    learning_rate: 0.0002,
    num_train_epochs: 1.5,
    per_device_train_batch_size: 2,
    max_steps: 50,
    lora_rank: 16,
  }
  const configuration = {
    ...spec,
    recipeId: 'sft-lora-v1',
    thinkingPolicy: 'preserve_all_turns',
    trainingOptions,
  }
  const cold = fixture({
    route: (path) =>
      path.endsWith('/training-recipes')
        ? Promise.reject(
            new RequestError('recipe_observation_unavailable', 'rejected', 503, { retryable: false }),
          )
        : undefined,
  })
  const pending = cold.engine.prepare('A', configuration, null)
  await assert.rejects(cold.engine.submit('A', pending.id, pending.digest, signal()), {
    code: 'recipe_observation_unavailable',
  })
  assert.equal(cold.engine.get('A', pending.id).phase, 'prepared')
  assert.equal(
    cold.calls.some((c) => c.method === 'POST'),
    false,
  )
  const record = f.engine.prepare('A', configuration, null)
  assert.equal((await f.engine.submit('A', record.id, record.digest, signal())).phase, 'unknown')
  const restored = fixture({
    store: f.store,
    route: (path) =>
      path.endsWith('/training-recipes')
        ? { items: [{ recipeId: 'sft-lora-v1', options: advertised }] }
        : undefined,
  })
  const accepted = await restored.engine.submit('A', record.id, record.digest, signal(), true)
  assert.equal(accepted.remoteId, job)
  const writes = [...f.calls, ...restored.calls].filter((c) => c.method === 'POST')
  assert.deepEqual(
    writes.map((c) => c.key),
    [record.id, record.id],
  )
  assert.deepEqual(writes[0].body, writes[1].body)
  assert.deepEqual(writes[0].body.training_options, trainingOptions)
  assert.equal(writes[0].body.thinkingPolicy, 'preserve_all_turns')
  assert.equal(
    accepted.observation.thinkingPolicy,
    undefined,
    'Never infer a server policy from submitted options',
  )
  assert.equal(
    jobObservation({ ...observation(), thinkingPolicy: 'last_turn_only' }).thinkingPolicy,
    'last_turn_only',
  )
  assert.equal(jobObservation({ ...observation(), thinkingPolicy: 'unknown' }).thinkingPolicy, undefined)
  for (const recipeId of ['cpt-lora-v1', 'cpt-freeze-v1'])
    await assert.rejects(
      f.engine.validate({ ...configuration, recipeId }, signal()),
      /THINKING_POLICY_UNSUPPORTED_FOR_RECIPE/,
    )
  await assert.rejects(
    f.engine.validate({ ...configuration, thinkingPolicy: 'unsafe' }, signal()),
    /THINKING_POLICY/,
  )
  const inherited = restored.engine.prepare('A', { ...configuration, thinkingPolicy: 'inherit' }, null)
  await restored.engine.submit('A', inherited.id, inherited.digest, signal())
  assert.equal(
    Object.hasOwn(restored.calls.filter((c) => c.method === 'POST').at(-1).body, 'thinkingPolicy'),
    false,
  )
  for (const change of [
    { learning_rate: 0.005 },
    { num_train_epochs: 0 },
    { num_train_epochs: 6 },
    { per_device_train_batch_size: 1.5 },
    { max_steps: -1 },
    { max_steps: 101 },
    { lora_rank: 64 },
    { max_steps: 2147483648 },
    { api_key: 'PRIVATE' },
  ]) {
    const bad = f.engine.prepare(
      'A',
      { ...configuration, trainingOptions: { ...trainingOptions, ...change } },
      null,
    )
    const before = f.calls.filter((c) => c.method === 'POST').length
    await assert.rejects(f.engine.submit('A', bad.id, bad.digest, signal()), /OPTIONS/)
    assert.equal(f.calls.filter((c) => c.method === 'POST').length, before)
  }
  const unadvertised = f.engine.prepare('A', { ...configuration, goal: 'Policy changed' }, null)
  advertised = { learning_rate: options.learning_rate }
  await assert.rejects(f.engine.submit('A', unadvertised.id, unadvertised.digest, signal()), /NOT_ADVERTISED/)
  const noRecipe = f.engine.prepare('A', { ...spec, trainingOptions: { num_train_epochs: 2 } }, null)
  await assert.rejects(f.engine.validate(noRecipe.spec, signal()), /RECIPE/)
})
test('preparation validates the backend credential path and versions without writing remotely, refusing unsupported constraints', async () => {
  let release
  const ready = new Promise((resolve) => {
    release = resolve
  })
  const parallel = fixture({
    route: async (path, init) => {
      if (path.includes('/datasets?')) {
        let abort
        try {
          await Promise.race([
            ready,
            new Promise((_, reject) => {
              abort = () => reject(init.signal.reason)
              init.signal.addEventListener('abort', abort, { once: true })
            }),
          ])
        } finally {
          init.signal.removeEventListener('abort', abort)
        }
      }
      if (path.endsWith('/inputs')) release()
    },
  })
  try {
    await parallel.engine.validate(spec, AbortSignal.timeout(3000))
    assert.equal(
      parallel.calls.some((call) => call.method === 'POST'),
      false,
    )
  } finally {
    release()
  }
  const f = fixture()
  const context = {
    signal: signal(),
    session: { key: 'synthetic', lane: 'main' },
    store: f.store,
    tools: {
      async invoke() {
        assert.fail('Native publication must not render a generic UI')
      },
    },
  }
  const plan = {
    id: 'synthetic',
    revision: 1,
    operation: 'synthetic',
    checks: [],
    updatedAt: '2026-12-04T00:00:00Z',
    phase: 'confirmed-draft',
    projectId: project,
    modelId: model,
    datasetId: data,
    modelPage: 1,
    datasetPage: 1,
    projects: [{ id: project, name: 'P' }],
    models: [{ id: model, name: 'M' }],
    datasets: [{ id: data, name: 'D' }],
    request: { goal: 'SFT', successCriteria: 'Review', budget: '', resourcePreference: '', method: '' },
  }
  const tool = trainingTools(async () => f.engine).find((t) => t.name === 'posttrain_training_prepare')
  for (const [field, value, error] of [
    ['budget', '100', 'HARD_BUDGET_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT'],
    ['resourcePreference', 'A100', 'CARD_SELECTION_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT'],
    [
      'resourcePreference',
      '平台默认训练卡，但必须 A100',
      'CARD_SELECTION_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT',
    ],
    ['method', 'DPO', 'TRAINING_METHOD_NOT_SUPPORTED'],
    ['method', 'SFT 指令微调（配方由平台决定，epochs=3）', 'TRAINING_METHOD_NOT_SUPPORTED'],
  ]) {
    f.store.set(keyFor(context), { ...plan, request: { ...plan.request, [field]: value } })
    const rejected = await tool.execute({}, context)
    assert.equal(rejected.isError, true)
    assert.equal(rejected.structured.code, error)
    assert.equal(rejected.structured.trainingSubmitted, false)
    assert.equal(rejected.details, undefined)
  }
  assert.equal(f.calls.length, 0)
  const natural = {
    ...plan,
    request: {
      ...plan.request,
      resourcePreference: '平台默认训练卡',
      method: 'SFT 指令微调（配方由平台决定）',
    },
  }
  f.store.set(keyFor(context), natural)
  const prepared = (await tool.execute({ locale: 'zh-CN' }, context)).structured
  assert.equal(f.engine.get(keyFor(context), prepared.id).locale, 'zh-CN')
  assert.equal(prepared.phase, 'prepared')
  assert.equal(prepared.workbench, true)
  assert.deepEqual(
    f.store.get(keyFor(context)).request,
    natural.request,
    'Retain the confirmed intent instead of rewriting it during preparation',
  )
  assert.equal(
    (await tool.execute({}, context)).structured.id,
    prepared.id,
    'Same confirmed plan freezes the same request',
  )
  assert.equal(
    f.calls.some((call) => call.path.includes('/datasets?')),
    true,
  )
  assert.equal(
    f.calls.some((call) => call.method === 'POST'),
    false,
  )
  const unavailable = trainingTools(async () => {
    throw Error('PRIVATE_RUNTIME_DETAIL')
  }).find((t) => t.name === 'posttrain_training_prepare')
  const failed = await unavailable.execute({}, context)
  assert.equal(failed.isError, true)
  assert.equal(failed.structured.code, 'TRAINING_PREPARATION_UNAVAILABLE')
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE_RUNTIME_DETAIL/)
})
test('real observations, artifact validation and durable terminal notification do not infer returned resources', async () => {
  let state = 'running',
    broken = false,
    wakeFails = true
  const wakes = []
  const f = fixture({
    route: async (path) => {
      if (path.endsWith('/observations')) {
        if (broken) throw new Error('PRIVATE_DETAILS')
        return { ...observation(state), gpu: { state: state === 'succeeded' ? 'released' : 'allocated' } }
      }
    },
    wakes: {
      supportsNavigationCard: true,
      async enqueue(input) {
        wakes.push(input)
        if (wakeFails) throw new Error('temporary')
        return { wakeId: 'synthetic', state: 'queued' }
      },
    },
  })
  const r = f.engine.prepare('A', spec, 'binding', 'zh-CN')
  await f.engine.submit('A', r.id, r.digest, signal())
  broken = true
  let observed = await f.engine.observe('A', r.id, signal())
  assert.equal(observed.phase, 'running')
  assert.equal(observed.observer, 'paused')
  broken = false
  state = 'succeeded'
  observed = await f.engine.observe('A', r.id, signal())
  assert.equal(observed.phase, 'succeeded')
  assert.equal(observed.artifactsState, 'ready')
  assert.equal(observed.notification, 'pending')
  assert.doesNotMatch(JSON.stringify(observed), /DO_NOT_EXPOSE/)
  wakeFails = false
  await f.engine.tick()
  observed = f.engine.get('A', r.id)
  assert.equal(observed.notification, 'queued')
  assert.equal(observed.resourceClosure, 'release-observed')
  assert.equal(
    executionSurface(observed, 'synthetic', 3).data.stages.find((step) => step.id === 'resources').status,
    'completed',
  )
  assert.equal(new Set(wakes.map((w) => w.idempotencyKey)).size, 1)
  assert.deepEqual(wakes[0].navigationCard.navigation.selection, {
    kind: 'training',
    projectId: project,
    taskId: job,
  })
  assert.equal(wakes[0].event.data.locale, 'zh-CN')
  assert.equal(wakes[0].navigationCard.navigation.label, '查看任务详情')
  assert.deepEqual(wakes.at(-1).navigationCard, wakes[0].navigationCard)
  assert.equal(validIntelligentSurface(executionSurface(observed, 'synthetic', 3)), true)
  assert.equal(
    executionSurface(observed, 'synthetic', 3).components.find((c) => c.id === 'loss').kind,
    'chart',
  )
  assert.equal(
    trainingResult({
      version_id: model,
      manifest_sha256: 'f'.repeat(64),
      manifest_version: 'v1',
      artifact_id: 'manifest.json',
    }).kind,
    'manifest-receipt',
  )
  assert.throws(() => trainingResult({ model: 'guess' }), /CONTRACT_UNCONFIRMED/)
  assert.throws(
    () => artifactPage({ items: [{ artifact_id: 'x', digest: { value: 'bad' } }] }),
    /CONTRACT_MISMATCH/,
  )
})
test('shutdown aborts outstanding reads and prevents late state writes', async () => {
  let entered
  const started = new Promise((resolve) => {
    entered = resolve
  })
  const f = fixture({
    route: (path, init) =>
      path.endsWith('/observations')
        ? new Promise((_resolve, reject) => {
            entered()
            init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
          })
        : undefined,
  })
  const r = f.engine.prepare('A', spec, null)
  await f.engine.submit('A', r.id, r.digest, signal())
  const pending = f.engine.observe('A', r.id, signal())
  const rejected = assert.rejects(pending, /TRAINWORKER_STOPPED/)
  await started
  assert.equal((await f.engine.stop()).state, 'settled')
  await rejected
  assert.equal(f.engine.get('A', r.id).observer, 'active')
  await assert.rejects(f.engine.observe('A', r.id, signal()), /TRAINWORKER_STOPPED/)
})
function file(bytes = Buffer.from('[{"instruction":"Hello","output":"World"}]')) {
  return {
    size: bytes.length,
    name: 'synthetic.json',
    async read(offset, size) {
      return bytes.subarray(offset, offset + size)
    },
  }
}
test('multipart resumes confirmed parts, sends bytes only to COS and publishes a ready dataset without training', async () => {
  const source = file()
  const sha256 = await hashSource(source, signal())
  let partFailure = true,
    puts = 0
  const uploaded = new Set()
  const session = {
    upload_id: upload,
    name: source.name,
    size: source.size,
    state: 'uploading',
    part_bytes: 20,
    part_count: Math.ceil(source.size / 20),
  }
  const f = fixture({
    route: async (path, init) => {
      if (path.endsWith('/dataset-uploads') || path.endsWith(upload)) return session
      if (path.endsWith('/parts'))
        return {
          upload_id: upload,
          uploaded_parts: [...uploaded],
          links: [
            {
              number: init.body.parts[0],
              url: `https://synthetic-123.cos.ap-beijing.myqcloud.com/${init.body.parts[0]}?private-signature`,
              headers: {
                'Content-Length': String(Math.min(20, source.size - (init.body.parts[0] - 1) * 20)),
                Authorization: cosAuthorization,
              },
            },
          ],
        }
      if (path.endsWith('/finish'))
        return {
          ...session,
          state: 'ready',
          dataset: { id: data, name: 'Synthetic', state: 'ready', can_train: true },
        }
    },
  })
  const record = f.engine.prepareUpload('A', {
    projectId: project,
    path: '/synthetic.json',
    name: source.name,
    size: source.size,
    sha256,
    source: 'workspace',
  })
  const fetcher = async (url, init) => {
    puts++
    assert.equal(init.headers.Authorization, cosAuthorization)
    assert.equal(Number(init.headers['Content-Length']), init.body.length)
    assert.equal(init.redirect, 'error')
    const number = Number(new URL(url).pathname.slice(1))
    if (number === 2 && partFailure) throw new Error('private url')
    uploaded.add(number)
    return new Response('', { status: 200 })
  }
  let result = await executeUpload(
    f.engine,
    'A',
    record.id,
    record.digest,
    source,
    signal(),
    'multipart',
    fetcher,
  )
  assert.equal(result.phase, 'paused')
  assert.equal(result.transferredBytes, 20)
  result = await observeUpload(f.engine, result, signal())
  assert.equal(result.phase, 'paused', 'Remote open upload does not mean local transfer is running')
  assert.equal(result.lastError, 'UPLOAD_PART_UNCONFIRMED')
  const legacy = { ...result, phase: 'uploading' }
  f.engine.save(legacy)
  result = await observeUpload(f.engine, legacy, signal())
  assert.equal(result.phase, 'paused', 'Correct old snapshots with a transfer error and uploading phase')
  const pausedView = executionSurface(result, 'paused-upload', 1)
  assert.equal(validIntelligentSurface(pausedView), true)
  assert.deepEqual(
    pausedView.data.stages.map((step) => step.id),
    ['prepared', 'upload'],
  )
  assert.equal(pausedView.data.bytes.value, 20)
  assert.equal(pausedView.data.stages.find((step) => step.id === 'upload').status, 'paused')
  const context = {
    signal: signal(),
    timeoutMs: 1000,
    session: { key: 'synthetic-upload', lane: 'main' },
    store: f.store,
    tools: {
      async invoke() {
        assert.fail('Native publication must not render a generic UI')
      },
    },
  }
  result.scope = keyFor(context)
  f.engine.save(result)
  const statusTool = trainingTools(async () => f.engine).find(
    (tool) => tool.name === 'posttrain_execution_status',
  )
  const snapshot = (await statusTool.execute({ runId: result.id, watchSeconds: 45 }, context)).structured
  assert.equal(readWorkbench(context).view.data.state, '已暂停')
  assert.equal(snapshot.phase, 'paused')
  assert.equal(snapshot.workbench, true)
  assert.equal(snapshot.lastError, 'UPLOAD_PART_UNCONFIRMED')
  result = f.engine.get(keyFor(context), result.id)
  result.scope = 'A'
  f.engine.save(result)
  partFailure = false
  result = await executeUpload(
    f.engine,
    'A',
    record.id,
    record.digest,
    source,
    signal(),
    'multipart',
    fetcher,
  )
  assert.equal(result.phase, 'ready')
  assert.equal(result.dataset.id, data)
  assert.equal(result.transferredBytes, source.size)
  assert.equal(puts, session.part_count + 1)
  assert.equal(f.calls.filter((c) => c.path.endsWith('/dataset-uploads') && c.method === 'POST').length, 1)
  assert.equal(
    f.calls.some((c) => c.path.includes('training-jobs')),
    false,
  )
  assert.doesNotMatch(JSON.stringify(f.store.scan({ prefix: '', limit: 100 })), /private-signature|myqcloud/)
  const readyView = executionSurface(result, 'synthetic-upload', 1)
  assert.equal(validIntelligentSurface(readyView), true)
  assert.equal(readyView.data.stages.find((step) => step.id === 'verify').status, 'completed')
  assert.doesNotMatch(JSON.stringify(readyView), /待对接|未返回|SHA-256|校验完成后/)
})
test('unknown direct upload is not retried or changed to multipart; changed file refuses before writes', async () => {
  const source = file()
  const sha256 = await hashSource(source, signal())
  const f = fixture({
    route: async (path, init) => {
      if (path.endsWith('/datasets') && init.method === 'POST') {
        assert.equal(init.key, undefined)
        throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
      }
    },
  })
  const r = f.engine.prepareUpload('A', {
    projectId: project,
    path: '/synthetic.json',
    name: source.name,
    size: source.size,
    sha256,
    source: 'workspace',
  })
  await assert.rejects(
    executeUpload(f.engine, 'A', r.id, r.digest, file(Buffer.from('CHANGED')), signal()),
    /SOURCE_CHANGED/,
  )
  assert.equal(
    (await executeUpload(f.engine, 'A', r.id, r.digest, source, signal(), 'direct')).phase,
    'unknown',
  )
  await assert.rejects(
    executeUpload(f.engine, 'A', r.id, r.digest, source, signal(), 'direct'),
    /MANUAL_RECONCILIATION/,
  )
  await assert.rejects(
    executeUpload(f.engine, 'A', r.id, r.digest, source, signal(), 'multipart'),
    /STRATEGY_CHANGED/,
  )
  const interrupted = f.engine.get('A', r.id)
  interrupted.phase = 'uploading'
  f.engine.save(interrupted)
  await f.engine.recover()
  assert.equal(f.engine.get('A', r.id).phase, 'unknown')
  await assert.rejects(
    executeUpload(f.engine, 'A', r.id, r.digest, source, signal(), 'direct'),
    /MANUAL_RECONCILIATION/,
  )
  const other = await import(
    new URL('../src/training/http.ts?separate-profile-runtime', import.meta.url).href
  )
  assert.notEqual(other.RequestError, RequestError)
  for (const status of [400, 503]) {
    const remoteApi = async (_path, init = {}) => {
      if ((init.method ?? 'GET') === 'GET') return { items: [{ projectId: project, role: 'owner' }] }
      throw new other.RequestError(
        'UNEXPECTED_REQUEST_FIELD',
        status === 400 ? 'rejected' : 'unknown',
        status,
      )
    }
    const cross = new TrainingEngine(store(), remoteApi, signal())
    const pending = cross.prepareUpload('A', {
      ...r.spec,
      purpose: 'evaluation',
      format: 'benchmark-cases-v1',
    })
    const refused = await executeUpload(cross, 'A', pending.id, pending.digest, source, signal())
    assert.equal(refused.phase, status === 400 ? 'rejected' : 'unknown')
    assert.equal(refused.lastHttpStatus, status)
    assert.equal(refused.lastError, 'UNEXPECTED_REQUEST_FIELD')
    assert.equal(refused.remoteId, null)
  }
})
test('signed transfer isolates credentials, destinations and request headers', async () => {
  for (const url of [
    'http://127.0.0.1',
    'https://aicloud.agnes-ai.cn',
    'https://x.cos.ap-beijing.myqcloud.com.evil.test',
    'https://user@x.cos.ap-beijing.myqcloud.com',
  ])
    await assert.rejects(
      putPart({ url, headers: {} }, Buffer.from('x'), signal(), () => assert.fail('refused destination')),
      /DESTINATION_REFUSED/,
    )
  const destination = 'https://x.cos.ap-beijing.myqcloud.com/part'
  for (const headers of [
    { Authorization: 'secret' },
    { Authorization: 'Bearer synthetic-token' },
    { Authorization: cosAuthorization + '&other=secret' },
    { 'Content-Length': '2' },
    { 'Content-Length': '-1' },
    { 'Content-Length': '1', 'content-length': '1' },
    { Host: 'evil.test' },
    { 'Content-Type': 'text/plain\r\nX-Injected: yes' },
    { 'x-cos-security-token': 'bad\u0000value' },
  ])
    await assert.rejects(
      putPart({ url: destination, headers }, Buffer.from('x'), signal(), () =>
        assert.fail('Unsafe headers must never be dispatched'),
      ),
      /HEADERS_REFUSED/,
    )
  await putPart(
    { url: destination, headers: { 'content-length': '1', authorization: cosAuthorization } },
    Buffer.from('x'),
    signal(),
    async (_url, init) => {
      assert.equal(init.headers.authorization, cosAuthorization)
      assert.equal(init.headers['content-length'], '1')
      return new Response(null, { status: 200 })
    },
  )
})

test('evaluation uploads require standard cases and retain legacy conversion for existing records', async () => {
  const { benchmarkSource, restoreBenchmarkSource } = await import('../src/training/benchmark-data.ts')
  const bytes = Buffer.from(
    JSON.stringify([
      { instruction: '问候', input: '小明', output: '你好，小明' },
      { instruction: 'Second', output: 'Answer' },
    ]),
  )
  const file = {
    name: 'heldout.json',
    size: bytes.length,
    async read(offset, size) {
      return bytes.subarray(offset, offset + size)
    },
  }
  const converted = await benchmarkSource(file, 'alpaca-sft-v1', signal())
  const actual = Buffer.from(await converted.file.read(0, converted.file.size))
  const rows = actual
    .toString()
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(rows.length, 2)
  assert.equal(rows[0].prompt, '问候\n\n小明')
  assert.equal(rows[0].answer, '你好，小明')
  assert.equal(new Set(rows.map((row) => row.caseId)).size, 2)
  assert.equal(bytes[0], 91)
  assert.deepEqual(
    Buffer.from(await (await benchmarkSource(file, 'alpaca-sft-v1', signal())).file.read(0, actual.length)),
    actual,
  )
  let remoteState = 'ready',
    remoteFormat = 'benchmark-cases-v1'
  const f = fixture({
    route: (path, init) => {
      if (path.endsWith('/dataset-uploads') && init.method === 'POST') {
        assert.deepEqual(Object.keys(init.body).sort(), ['format', 'name', 'sha256', 'size'])
        assert.equal(init.body.format, 'benchmark-cases-v1')
        assert.equal(Object.hasOwn(init.body, 'purpose'), false)
        assert.equal(init.body.size, actual.length)
        assert.equal(init.body.sha256, createHash('sha256').update(actual).digest('hex'))
        return { upload_id: upload }
      }
      if (path.endsWith(`/dataset-uploads/${upload}`))
        return {
          upload_id: upload,
          name: converted.file.name,
          size: actual.length,
          state: remoteState,
          ...(remoteState === 'invalid'
            ? {
                error: {
                  code: 'invalid_dataset',
                  message: '\u8bf7\u9009\u62e9\u6709\u6548\u7684\u6570\u636e\u7528\u9014\u3002',
                  secret: 'PRIVATE',
                },
              }
            : {
                dataset: {
                  id: data,
                  name: converted.file.name,
                  format: remoteFormat,
                  state: 'ready',
                  samples: 2,
                  can_train: false,
                },
              }),
        }
    },
  })
  const context = {
    signal: signal(),
    session: { key: 'synthetic-evaluation', lane: 'main' },
    store: f.store,
    fs: {
      async stat() {
        return { kind: 'file', size: bytes.length }
      },
      async read(_path, { offset, limit }) {
        return bytes.subarray(offset, offset + limit)
      },
    },
    tools: {
      async invoke() {
        assert.fail('Native publication must not render a generic UI')
      },
    },
  }
  const prepare = trainingTools(async () => f.engine).find((tool) => tool.name === 'posttrain_upload_prepare')
  const { sampleCheck } = await import('../src/contracts/file-check.ts')
  const validator = sampleCheck(true)
  for (const byte of bytes) validator.feed(Uint8Array.of(byte))
  assert.equal(validator.finish(), 2)
  for (const text of [
    '[]',
    '[{},]',
    '[{"instruction":"Q","output":"A"},]',
    '{"instruction":"Q"}',
    '[{"instruction":"Q","output":"A"}]oops',
  ]) {
    const invalid = sampleCheck(true)
    assert.throws(() => {
      invalid.feed(Buffer.from(text))
      invalid.finish()
    }, /INVALID_DATA_SAMPLE/)
  }
  const bad = Buffer.from('\n{"instruction": }')
  const blocked = await prepare.execute(
    { projectId: project, path: 'bad.jsonl' },
    {
      ...context,
      fs: {
        async stat() {
          return { kind: 'file', size: bad.length }
        },
        async read() {
          return bad
        },
      },
    },
  )
  assert.equal(blocked.structured.code, 'INVALID_DATA_SAMPLE')
  assert.match(blocked.structured.reason, /第 2 .*JSON/)
  assert.equal(blocked.structured.remoteWriteDispatched, false)
  const request = { projectId: project, path: 'heldout.json', purpose: 'evaluation' }
  for (const inputFormat of ['alpaca-sft-v1', 'benchmark-cases-v1', undefined]) {
    const invalid = await prepare.execute({ ...request, inputFormat }, context)
    assert.equal(invalid.structured.code, 'BENCHMARK_CASES_INVALID')
    assert.match(invalid.structured.reason, /caseId.*prompt.*answer/)
    assert.doesNotMatch(invalid.structured.reason, /Alpaca|转换/)
  }
  const result = await prepare.execute(request, {
    ...context,
    fs: {
      async stat() {
        return { kind: 'file', size: actual.length }
      },
      async read(_path, { offset, limit }) {
        return actual.subarray(offset, offset + limit)
      },
    },
  })
  assert.equal(result.isError, undefined)
  assert.equal(result.structured.spec.format, 'benchmark-cases-v1')
  assert.equal(result.structured.spec.purpose, 'evaluation')
  assert.equal(result.structured.spec.requestEncoding, 'project-v1')
  const record = f.engine.get(keyFor(context), result.structured.id)
  const legacySpec = { ...record.spec }
  delete legacySpec.purpose
  const legacy = f.engine.prepareUpload(keyFor(context), legacySpec)
  assert.notEqual(record.id, legacy.id)
  assert.notEqual(record.digest, legacy.digest)
  const callCount = f.calls.length
  await assert.rejects(
    executeUpload(f.engine, keyFor(context), legacy.id, legacy.digest, converted.file, signal()),
    /REPREPARE_REQUIRED/,
  )
  assert.equal(f.calls.length, callCount)
  assert.doesNotMatch(JSON.stringify(record), /你好|问候|Answer/)
  const restored = await restoreBenchmarkSource({ ...converted.file, name: file.name }, record.spec, signal())
  const ready = await executeUpload(
    f.engine,
    keyFor(context),
    record.id,
    record.digest,
    restored,
    signal(),
    'multipart',
    () => assert.fail('unexpected PUT'),
  )
  assert.equal(ready.phase, 'ready')
  assert.equal(ready.dataset.format, 'benchmark-cases-v1')
  const view = executionSurface(ready, 'synthetic-eval-upload', 1)
  assert.equal(view.title, '评测数据上传')
  assert.equal(validIntelligentSurface(view), true)
  assert.deepEqual(
    view.data.stages.map((row) => row.id),
    ['prepared', 'conversion', 'upload', 'verify'],
  )
  remoteState = 'invalid'
  const invalid = await observeUpload(f.engine, ready, signal())
  assert.equal(invalid.phase, 'invalid')
  assert.equal(invalid.lastError, 'DATASET_PURPOSE_INVALID')
  assert.doesNotMatch(JSON.stringify(invalid), /PRIVATE/)
  remoteState = 'ready'
  remoteFormat = 'alpaca-sft-v1'
  const mismatch = await observeUpload(f.engine, invalid, signal())
  assert.equal(mismatch.phase, 'invalid')
  assert.equal(mismatch.lastError, 'BENCHMARK_DATASET_FORMAT_MISMATCH')
  const changed = Buffer.from(actual)
  changed[10] ^= 1
  await assert.rejects(
    restoreBenchmarkSource(
      {
        ...converted.file,
        async read(offset, size) {
          return changed.subarray(offset, offset + size)
        },
      },
      record.spec,
      signal(),
    ),
    /SOURCE_CHANGED/,
  )
  for (const input of [
    '{"instruction":"x","output":""}',
    '{"instruction":"x"}',
    '{invalid',
    '[null]',
    '[]',
  ]) {
    const raw = Buffer.from(input)
    await assert.rejects(
      benchmarkSource(
        {
          name: 'invalid.jsonl',
          size: raw.length,
          async read() {
            return raw
          },
        },
        'alpaca-sft-v1',
        signal(),
      ),
      /CASES_INVALID/,
    )
  }
  await assert.rejects(
    benchmarkSource(
      { ...file, size: 64 * 1024 * 1024 + 1, read: () => assert.fail('Read beyond limit') },
      'alpaca-sft-v1',
      signal(),
    ),
    /LIMIT_64_MIB/,
  )
  await assert.rejects(
    benchmarkSource(
      { ...file, size: 32 * 1024 * 1024 + 1, read: () => assert.fail('Read beyond legacy limit') },
      'alpaca-sft-v1',
      signal(),
      'legacy-nested-v1',
    ),
    /LIMIT_32_MIB/,
  )
  const archivedEncodingSource = await benchmarkSource(file, 'alpaca-sft-v1', signal(), 'legacy-nested-v1')
  const { encoding: _legacyVersion, ...historical } = archivedEncodingSource.conversion
  const restoredLegacy = await restoreBenchmarkSource(
    file,
    { format: 'benchmark-cases-v1', conversion: historical },
    signal(),
  )
  assert.deepEqual(
    Buffer.from(await restoredLegacy.read(0, restoredLegacy.size)),
    Buffer.from(await archivedEncodingSource.file.read(0, archivedEncodingSource.file.size)),
    'Old frozen conversion bytes remain unchanged',
  )
  const standard = sampleCheck(false)
  standard.feed(Buffer.from(JSON.stringify(rows)))
  assert.equal(standard.finish(), 2)
  for (const row of [
    { caseId: ' ' },
    { answer: 4 },
    { prompt: '' },
    { prompt: 'x'.repeat(16001) },
    { answer: 'x'.repeat(4001) },
  ]) {
    const raw = Buffer.from(JSON.stringify([rows[0], { ...rows[1], ...row }]))
    const check = sampleCheck(false)
    assert.throws(() => {
      check.feed(raw)
      check.finish()
    }, /INVALID_DATA_SAMPLE/)
    await assert.rejects(
      benchmarkSource(
        {
          name: 'bad.json',
          size: raw.length,
          async read() {
            return raw
          },
        },
        'benchmark-cases-v1',
        signal(),
      ),
      /CASES_INVALID/,
    )
  }
  const validated = await benchmarkSource(converted.file, 'benchmark-cases-v1', signal())
  assert.deepEqual(Buffer.from(await validated.file.read(0, validated.file.size)), actual)
  const duplicate = Buffer.from([rows[0], rows[0]].map((row) => JSON.stringify(row)).join('\n'))
  await assert.rejects(
    benchmarkSource(
      {
        name: 'duplicate.jsonl',
        size: duplicate.length,
        async read() {
          return duplicate
        },
      },
      'benchmark-cases-v1',
      signal(),
    ),
    /CASES_INVALID/,
  )
  const controller = new AbortController()
  controller.abort(Error('STOP_CONVERSION'))
  await assert.rejects(benchmarkSource(file, 'alpaca-sft-v1', controller.signal), /STOP_CONVERSION/)
})

test('aggregate observation keeps trainer completion distinct from delivery and falls back safely when details lag', async () => {
  const { workloadObservation } = await import('../src/training/observations.ts')
  const points = Array.from({ length: 128 }, (_, i) => ({
    step: i + 23,
    value: i === 77 ? 0 : ((i * 73) % 223) / 100,
    observedAt: '2026-12-14T02:00:00Z',
    source: 'native_workflow_logs',
  }))
  const raw = {
    workloadId: job,
    kind: 'training',
    state: 'succeeded',
    terminal: true,
    lossSeries: points,
    series: [{ name: 'unfamiliar_measure', points: points.map(({ step, value }) => ({ step, value })) }],
    replyCharts: [{ mermaid: 'UNTRUSTED' }],
  }
  const read = async (data) => workloadObservation(async () => data, project, 'training', job, signal())
  const charted = await read(raw)
  const tail = [0.83503347, 1.27353501, 1.17741358, 2.18295169, 0.91295987]
  const check = await read({
    ...raw,
    series: [],
    lossSeries: tail.map((value, i) => ({ ...points[i], step: 46 + i, value })),
  })
  const metric = check.metricSummaries[0]
  assert.equal(metric.lastFive.max.step, 49)
  assert.equal(metric.lastFive.min.step, 46)
  assert.equal(metric.lastFive.range, '0.835–2.183')
  assert.match(metric.markdownRow, /0\.913\*\*/)
  assert.equal(check.replyCharts, undefined)
  assert.equal(
    charted.replyCharts.length,
    2,
    'Named series and native Loss use the same data-shaped projection',
  )
  for (const summary of charted.metricSummaries) {
    assert.equal(summary.sampleCount, 128)
    assert.deepEqual(summary.latest, { step: 150, value: points.at(-1).value })
    assert.equal(summary.min.value, 0)
    assert.ok(
      summary.markdownRow.startsWith(
        '| **' + summary.metric + '** | **' + points.at(-1).value + '** (step 150)',
      ),
    )
    assert.ok(summary.markdownRow.includes('0–' + summary.max.value + ' · step 23–150 (n=128)'))
    assert.equal(summary.max.value, Math.max(...points.map((p) => p.value)))
    assert.ok(charted.replyCharts.some((c) => c.id === summary.chartId))
  }
  for (const chart of charted.replyCharts) {
    assert.deepEqual(
      JSON.parse(chart.mermaid.match(/line (\[[^\n]+\])/)[1]),
      points.map((p) => p.value),
      'Every original point, including zero, is preserved in order',
    )
    assert.equal(chart.sampleCount, 128)
    assert.equal(chart.firstStep, 23)
    assert.equal(chart.lastStep, 150)
    assert.match(chart.mermaid, /x-axis "step" 23 --> 150/)
  }
  assert.deepEqual(
    (await read(raw)).replyCharts,
    charted.replyCharts,
    'The same task/window yields stable candidates',
  )
  assert.notEqual(
    (await read({ ...raw, lossSeries: points.map((p, i) => (i === 1 ? { ...p, value: p.value + 1 } : p)) }))
      .replyCharts[1].id,
    charted.replyCharts[1].id,
  )
  for (const lossSeries of [
    [],
    points.slice(0, 1),
    points.slice(0, 4),
    points.filter((_, i) => i !== 50),
    [points[1], points[0]],
  ]) {
    const observed = await read({ ...raw, series: [], lossSeries })
    assert.equal(
      observed.replyCharts,
      undefined,
      'No fabricated history, duplicate-step trend or line across missing samples',
    )
    if (lossSeries.length === 4)
      assert.deepEqual(observed.metricSummaries[0].latest, { step: 26, value: points[3].value })
    if (lossSeries.length === 0) assert.equal(observed.metricSummaries, undefined)
    assert.deepEqual(observed.lossSeries, lossSeries, 'Unavailable chart does not discard the source facts')
  }
  const shortRun = { ...raw, series: [], lossSeries: points.slice(0, 12) }
  assert.equal((await read({ ...shortRun, trainer_summary: { total_steps: 150 } })).replyCharts, undefined)
  assert.equal((await read({ ...shortRun, trainer_summary: { total_steps: 40 } })).replyCharts.length, 1)
  const untrusted = await read({
    ...raw,
    lossSeries: [],
    series: [{ name: 'bad"\n%%{init: [click](https://example.test)}', points: points.slice(0, 32) }],
  })
  assert.doesNotMatch(
    untrusted.replyCharts[0].mermaid,
    /%%|https:|init:|click\]|UNTRUSTED/,
    'No upstream chart source or executable syntax is adopted',
  )
  await assert.rejects(
    read({ ...raw, lossSeries: [{ ...points[0], value: NaN }] }),
    /UPSTREAM_METRICS_INVALID/,
  )

  const { jobObservation } = await import('../src/training/contracts.ts')
  const { mergeTrainingObservation } = await import('../src/training/live-observation.ts')
  const attempt = jobObservation({
    id: job,
    state: 'running',
    phase: 'training',
    attempt_id: model,
    trainer_summary: null,
    attempts: [
      {
        attempt_id: model,
        state: 'running',
        trainer_summary: { global_step: 2, last_loss: 0.4, trend: [{ step: 2, loss: 0.4 }] },
      },
    ],
  })
  assert.equal(
    mergeTrainingObservation(undefined, attempt).trainer_summary.last_loss,
    0.4,
    'Advertised attempt summaries remain usable before top-level delivery',
  )

  const complete = jobObservation({
    id: job,
    state: 'running',
    phase: 'training',
    trainer_summary: {
      global_step: 2,
      last_loss: 0,
      epoch: 0.5,
      trend: [{ step: 2, loss: 0, learning_rate: 0 }],
      evaluation: [{ step: 2, loss: 0.3, learning_rate: 0.00001 }],
      effective_options: {
        learning_rate: 0.001,
        num_train_epochs: 3,
        per_device_train_batch_size: 4,
        max_steps: 50,
        lora_rank: 8,
        token: 'PRIVATE',
      },
    },
    telemetry: {
      status: 'available',
      source: 'native_workflow_logs',
      reason: null,
      observed_at: '2026-12-08T08:00:00Z',
      phases: {
        upload_cos: {
          timestamp: '2026-12-08T08:00:00Z',
          phase: 'cpu_publish_register',
          details: {
            bytes: 0,
            total_bytes: 4096,
            speed_bps: 128,
            elapsed_seconds: 1.2,
            cache_hit: false,
            secret: 'PRIVATE',
          },
        },
      },
    },
  })
  assert.equal(complete.trainer_summary.evaluation[0].learning_rate, 0.00001)
  assert.equal(complete.trainer_summary.effective_options.lora_rank, 8)
  assert.equal(complete.telemetry.phases.upload_cos.details.bytes, 0)
  assert.equal(complete.telemetry.phases.upload_cos.details.cache_hit, false)
  assert.doesNotMatch(JSON.stringify(complete), /PRIVATE|token|secret/)
  const retainedComplete = mergeTrainingObservation(complete, {
    ...complete,
    trainer_summary: {
      global_step: 3,
      last_loss: 0.2,
      trend: [{ step: 3, loss: 0.2 }],
      evaluation: [{ step: 3, loss: 0.25 }],
    },
  })
  assert.equal(retainedComplete.trainer_summary.evaluation.length, 2)
  assert.equal(retainedComplete.trainer_summary.effective_options.lora_rank, 8)
  assert.equal(retainedComplete.trainer_summary.trend[0].learning_rate, 0)
  const measured = jobObservation({
    id: job,
    state: 'running',
    phase: 'training',
    progress: { global_step: null, total_steps: 50 },
    telemetry: {
      phases: {
        trainer_step_observed: {
          timestamp: '2026-12-08T08:00:00Z',
          details: { global_step: 3, loss: 0.6, token: 'PRIVATE' },
          secret: 'PRIVATE',
        },
      },
    },
  })
  assert.equal(
    mergeTrainingObservation(undefined, measured).progress.percent,
    6,
    'Optional observation telemetry supplies measured progress without waiting for logs or terminal summary',
  )
  assert.doesNotMatch(JSON.stringify(measured), /PRIVATE|token|secret/)
  let step = 2,
    state = 'running',
    wrong = false
  const f = fixture({
    route: async (path) => {
      if (path.includes('/workload-observations/'))
        return {
          workloadId: wrong ? model : job,
          kind: 'training',
          state,
          phase: 'model_delivery',
          terminal: state === 'succeeded',
          pollAfterSeconds: 8,
          observedAt: '2026-12-07T00:00:00Z',
          progress: {
            unit: 'steps',
            completed: step,
            total: 6,
            percent: (step / 6) * 100,
            observedAt: '2026-12-07T00:00:00Z',
          },
          stageProgress: {
            unit: 'bytes',
            completed: 10,
            total: 100,
            percent: 10,
            observedAt: '2026-12-07T00:00:00Z',
          },
          stages: [{ name: 'archive', state: 'running' }],
          metrics: [],
          reason: null,
        }
      if (path.endsWith('/observations')) throw new Error('DETAILS_LAGGING')
    },
  })
  const p = f.engine.prepare('A', spec, null)
  p.remoteId = job
  p.phase = 'running'
  f.engine.save(p)
  let current = await f.engine.observe('A', p.id, signal())
  assert.equal(current.observation.progress.global_step, 2)
  assert.equal(current.observation.aggregate.stageProgress.percent, 10)
  step = 6
  current = await f.engine.observe('A', p.id, signal())
  assert.equal(current.phase, 'running')
  assert.equal(executionSurface(current, 'synthetic', 1).data.progress.value, 6)
  wrong = true
  current = await f.engine.observe('A', p.id, signal())
  assert.equal(current.lastError, 'UPSTREAM_JOB_MISMATCH')
  assert.equal(current.observation.progress.global_step, 6)
})

test('built-in benchmark import preserves all 950 cases, is atomic/durable and never invokes Eval', async () => {
  const { evalBenchmarkTools, evalRecords } = await import('../src/eval-benchmark.ts')
  const { readRegisteredBenchmark } = await import('../src/benchmarks/library.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const { mkdtemp, mkdir, readFile, writeFile, stat, open, rm } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { realpath } = await import('node:fs/promises')
  const root = await mkdtemp(join(await realpath(tmpdir()), 'posttrain-builtin-unit-'))
  let storage = new Map(),
    failWrite = false
  const owned = {
    get: (k) => structuredClone(storage.get(k)),
    set: (k, v) => {
      if (failWrite && k.startsWith('benchmark-library:') && k.endsWith(':1'))
        throw Error('synthetic disk full')
      storage.set(k, structuredClone(v))
    },
    scan: ({ prefix }) => ({
      rows: [...storage]
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, value]) => ({ key, value: structuredClone(value) })),
    }),
    transaction: (work) => {
      const backup = structuredClone(storage)
      try {
        return work()
      } catch (e) {
        storage = backup
        throw e
      }
    },
  }
  const body =
    Array.from({ length: 950 }, (_, i) =>
      JSON.stringify({ caseId: String(i), prompt: `Synthetic question ${i}`, answer: `Expected ${i}` }),
    ).join('\n') + '\n'
  const original = join(root, 'heldout.jsonl')
  await writeFile(original, body)
  const shown = []
  let tools = evalBenchmarkTools(async (_ctx, facts) => {
    shown.push(facts)
    return true
  })
  const context = {
    session: { key: 'session-one', lane: 'main', workspaceRoot: root },
    signal: new AbortController().signal,
    store: owned,
    fs: {
      stat: async (p) => ({ kind: 'file', size: (await stat(p)).size }),
      read: async (p, o = {}) =>
        (await readFile(p)).subarray(o.offset ?? 0, (o.offset ?? 0) + (o.limit ?? Infinity)),
      create: async (p, b) => {
        await mkdir(join(p, '..'), { recursive: true })
        const f = await open(p, 'wx')
        try {
          await f.writeFile(b)
        } finally {
          await f.close()
        }
      },
    },
    tools: {
      list: () => [],
      invoke: async () => assert.fail('No external Eval, network or evaluation call is allowed'),
    },
  }
  const approved = { ...context, approval: { requestId: 'synthetic-native', subjectRevision: 'synthetic' } }
  const run = (name, args, ctx = context) => tools.find((t) => t.name === name).execute(args, ctx)
  try {
    const args = {
      path: original,
      inputFormat: 'benchmark-cases-v1',
      benchmarkId: 'synthetic-heldout',
      name: 'Synthetic heldout',
      expectedCases: 950,
    }
    await writeFile(original, JSON.stringify({ instruction: 'Q', output: 'A' }))
    const invalid = await run('posttrain_eval_prepare', args)
    assert.equal(invalid.structured.code, 'BENCHMARK_CASES_INVALID')
    assert.equal(evalRecords(context).length, 0)
    await writeFile(original, body)
    await assert.rejects(run('posttrain_eval_prepare', { ...args, expectedCases: 949 }), /CASE_COUNT/)
    assert.equal(evalRecords(context).length, 0)
    assert.equal(
      [...storage.keys()].some((k) => k.startsWith('benchmark-library:')),
      false,
    )
    const prepared = (await run('posttrain_eval_prepare', args)).structured
    assert.equal(prepared.caseCount, 950)
    const { cloudReviewFields } = await import('../src/ui/approval-fields.ts')
    const { consoleRecord } = await import('../src/ui/records.ts')
    const { configuration } = consoleRecord(evalRecords(context)[0])
    assert.deepEqual(configuration, { name: args.name, caseCount: 950 })
    const review = cloudReviewFields('posttrain_eval_import', {
      ...configuration,
      cases: [body],
      path: original,
    })
    assert.deepEqual(
      review.reviewFields.map((f) => [f.label.en, f.value]),
      [
        ['Benchmark name', args.name],
        ['Cases', '950'],
        ['Scope', { 'zh-CN': '仅保存到本地题库', en: 'Save only to local library' }],
      ],
    )
    assert.equal(JSON.stringify(review).includes(original), false)
    assert.equal(prepared.registry, 'posttrain-local')
    const record = evalRecords(context)[0],
      ref = { runId: prepared.runId, specDigest: prepared.specDigest }
    await assert.rejects(run('posttrain_eval_import', ref), /NATIVE_APPROVAL/)
    await assert.rejects(
      run('posttrain_eval_import', ref, { ...approved, session: { ...context.session, key: 'other' } }),
      /NOT_FOUND/,
    )
    const manifest = join(record.directory, 'benchmark.json'),
      saved = await readFile(manifest)
    await writeFile(manifest, '{}')
    await assert.rejects(run('posttrain_eval_import', ref, approved), /FILES_CHANGED/)
    await writeFile(manifest, saved)
    failWrite = true
    const failed = (await run('posttrain_eval_import', ref, approved)).structured
    assert.equal(failed.phase, 'blocked')
    assert.equal(
      [...storage.keys()].some((k) => k.startsWith('benchmark-library:')),
      false,
      'failed transaction leaves no partial snapshot',
    )
    failWrite = false
    const done = (await run('posttrain_eval_import', ref, approved)).structured
    assert.equal(done.phase, 'ready')
    assert.equal(done.independentReady, true)
    assert.equal(done.evaluationSubmitted, false)
    const frozen = readRegisteredBenchmark(owned, keyFor(context), done.runId)
    assert.equal(frozen.cases.length, 950)
    assert.deepEqual(frozen.cases[949].reference, { expected: 'Expected 949' })
    assert.equal(frozen.cases[949].input.prompt, 'Synthetic question 949')
    assert.equal(await readFile(original, 'utf8'), body)
    const values = structuredClone(storage)
    tools = evalBenchmarkTools(async () => true)
    await rm(record.directory, { recursive: true })
    const ready = (await run('posttrain_eval_status', { runId: ref.runId })).structured
    assert.equal(ready.versionId, done.versionId, 'restart and deleted source do not lose imported snapshot')
    assert.equal((await run('posttrain_eval_import', ref, approved)).structured.versionId, done.versionId)
    assert.deepEqual(storage, values, 'idempotent import does not rewrite immutable bytes')
    const chunkKey = [...storage.keys()].find((k) => k.startsWith('benchmark-library:') && k.endsWith(':0'))
    const chunk = storage.get(chunkKey)
    storage.set(chunkKey, 'broken')
    await assert.rejects(run('posttrain_eval_status', { runId: ref.runId }), /SNAPSHOT_CORRUPT/)
    storage.set(chunkKey, chunk)
    const legacy = {
      ...record,
      id: '55555555-5555-4555-8555-555555555555',
      phase: 'ready',
      versionId: done.versionId,
    }
    delete legacy.registry
    owned.set(`eval-benchmark:${record.scope}:${legacy.id}`, legacy)
    await assert.rejects(
      run('posttrain_eval_import', { runId: legacy.id, specDigest: legacy.digest }, approved),
      /LEGACY_EVAL_RECORD_REPREPARE_REQUIRED/,
    )
    assert.equal(
      (await run('posttrain_eval_status', { runId: legacy.id })).structured.independentReady,
      false,
    )
    assert.ok(shown.every((f) => f.benchmarks.length === 1))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('accepted scheduling task announces handoff before a delayed presentation finishes', async () => {
  const f = fixture({ state: 'pending' })
  const record = f.engine.prepare('A', spec, null),
    events = []
  let release
  const rendering = new Promise((resolve) => {
    release = resolve
  })
  const tool = trainingTools(
    async () => f.engine,
    async () => {
      events.push('presentation')
      await rendering
      return true
    },
  ).find((t) => t.name === 'posttrain_training_submit')
  const pending = tool.execute(
    { runId: record.id, specDigest: record.digest, platformDefaults: true },
    { operationScope: 'A', signal: signal(), approval: {}, onAccepted: () => events.push('accepted') },
  )
  for (let n = 0; n < 30 && !events.includes('presentation'); n++)
    await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, ['accepted', 'presentation'])
  assert.equal(f.engine.get('A', record.id).phase, 'pending')
  release()
  const reply = await pending
  const card = reply.details.navigationCard
  assert.deepEqual(card.navigation.selection, { kind: 'training', projectId: project, taskId: job })
  assert.ok(validIntelligentSurface(card.surface))
  assert.equal(card.surface.data.summary.status, 'Accepted')
  assert.equal(card.navigation.label, 'View task details')
  assert.doesNotMatch(JSON.stringify(reply.structured), /navigationCard/)
})

test('1.4.50 selected cards freeze, revalidate and recover with the original key', async () => {
  let count = 2,
    unknown = true
  const f = fixture({
    route: (path, init) => {
      if (path.endsWith('/training-resources'))
        return { items: [{ site: 'synthetic', gpuModel: 'NVIDIA A100', gpuCount: count }] }
      if (path.endsWith('/training-jobs') && init.method === 'POST') {
        if (unknown) throw new RequestError('LOST', 'unknown')
        return observation()
      }
    },
  })
  const input = { ...spec, site: 'synthetic', gpuModel: 'A100', gpuCount: 2 }
  await f.engine.validate(input, signal())
  const r = f.engine.prepare('A', input, null)
  count = 1
  await assert.rejects(f.engine.submit('A', r.id, r.digest, signal()), /COMPUTE_SELECTION_UNAVAILABLE/)
  assert.equal(
    f.calls.some((c) => c.method === 'POST'),
    false,
  )
  count = 2
  assert.equal((await f.engine.submit('A', r.id, r.digest, signal())).phase, 'unknown')
  unknown = false
  assert.equal((await f.engine.submit('A', r.id, r.digest, signal(), true)).remoteId, job)
  const writes = f.calls.filter((c) => c.method === 'POST')
  assert.deepEqual(writes[0].body, {
    site: 'synthetic',
    gpu_model: 'A100',
    gpu_count: 2,
    dataset_version_id: data,
    model_version_id: model,
  })
  assert.deepEqual(writes[0].body, writes[1].body)
  assert.equal(writes[0].key, writes[1].key)
  await assert.rejects(
    f.engine.validate({ ...input, preferredGpuModels: ['A100'] }, signal()),
    /GPU_MODEL_SELECTORS_CONFLICT/,
  )
  await assert.rejects(
    f.engine.validate({ ...input, gpuModel: undefined, preferredGpuModels: ['H100'] }, signal()),
    /GPU_MODEL_PREFERENCE_UNAVAILABLE/,
  )
})
