import { mcpArguments } from '../src/adapters/public-mcp.ts'
import { consoleRecord } from '../src/ui/records.ts'
import { trainingResult } from '../src/training/contracts.ts'
import { readWorkbench } from '../src/workbench.ts'
const workbenchProjection = (surface) => surface.data.workbench ?? surface
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CloudEngine } from '../src/cloud/engine.ts'
import { cloudPreparationFailure } from '../src/cloud/errors.ts'
import { cloudReviewFields } from '../src/ui/approval-fields.ts'
import { cloudResult, cloudTools } from '../src/cloud/tools.ts'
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
      const original = structuredClone(rows)
      try {
        return work()
      } catch (error) {
        rows = original
        throw error
      }
    },
  }
}
function fixture(route = () => undefined, owned = store(), wakes) {
  const calls = []
  const api = async (path, init = {}) => {
    calls.push({ path, ...init })
    init.signal?.throwIfAborted()
    const value = await route(path, init)
    if (value !== undefined) return value
    if (path === '/v1/projects') return { items: [{ projectId: project, role: 'editor' }] }
    if (path.includes('/base-models?') || path.includes('/models?'))
      return { items: [{ id: model, ready_at: '2026-12-04T00:00:00Z' }] }
    if (path.endsWith('/benchmark/resource-profiles'))
      return { items: [{ resourceProfile: 'cpu-small', supported: true, available: true }] }
    if (path.endsWith('/serving-profiles'))
      return { items: [{ site: 'synthetic', framework: 'vllm', resourceProfile: 'gpu-1x' }] }
    throw new Error('UNEXPECTED_ROUTE')
  }
  const training = new TrainingEngine(owned, api, signal())
  return {
    engine: new CloudEngine(owned, api, training, signal(), undefined, wakes),
    training,
    store: owned,
    calls,
  }
}
test('trial chat respects deployment defaults, explicit limits and upstream or local truncation', async () => {
  const target = { operation: 'chat', projectId: project, deploymentId: deployment }
  const messages = [{ role: 'user', content: 'Hello' }]
  let thinkingControlSupported, preserveThinkingSupported, defaultThinkingEnabled, reasoning
  let maxCompletionTokens = 256
  let answer = 'ok'
  let finish = 'length'
  const f = fixture((path) => {
    if (path.endsWith('/deployments/' + deployment))
      return {
        deploymentId: deployment,
        modelVersionId: model,
        state: 'ready',
        maxCompletionTokens,
        thinkingControlSupported,
        preserveThinkingSupported,
        defaultThinkingEnabled,
      }
    if (path.endsWith('/chat/completions'))
      return {
        id: 'response',
        choices: [{ message: { content: answer, reasoning_content: reasoning }, finish_reason: finish }],
      }
  })
  const prepare = (args) => f.engine.prepare('chat', { ...target, ...args }, signal(), null)
  const run = async (args, expected) => {
    const draft = await prepare(args)
    const result = await f.engine.execute('chat', draft.id, draft.digest, signal())
    assert.equal(result.phase, 'succeeded')
    assert.deepEqual(f.calls.at(-1).body, { messages, stream: false, ...expected })
    return consoleRecord(result).observation
  }
  const short = await run({ prompt: 'Hello' }, {})
  const options = { stop: ['\n', 'END'], seed: 0, presencePenalty: -2, frequencyPenalty: 0 }
  await run(
    { messages, enableThinking: true, ...options },
    { enable_thinking: true, stop: options.stop, seed: 0, presence_penalty: -2, frequency_penalty: 0 },
  )
  await run({ messages, enableThinking: false, stop: 'END' }, { enable_thinking: false, stop: 'END' })
  for (const invalid of [
    { stop: [] },
    { stop: ['x', 'x'] },
    { stop: 'a'.repeat(65) },
    { seed: 2147483648 },
    { presencePenalty: -3 },
    { frequencyPenalty: 2.1 },
    { enableThinking: true, disableThinking: true },
  ])
    await assert.rejects(prepare({ messages, ...invalid }))
  assert.equal(short.finish_reason, 'length')
  assert.equal(short.replyTruncated, true)
  await assert.rejects(prepare({ messages, maxTokens: 257 }), /DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED/)
  finish = 'stop'
  answer = '字'.repeat(3000) + 'Bearer PRIVATE 结尾'
  maxCompletionTokens = undefined
  const normal = await run(
    { messages, disableThinking: true, maxTokens: 2048, temperature: 0, topP: 1 },
    { enable_thinking: false, max_tokens: 2048, temperature: 0, top_p: 1 },
  )
  assert.equal(normal.replyTruncated, false)
  assert.equal(normal.reply, '字'.repeat(3000) + 'Bearer [redacted] 结尾')
  answer = 'a'.repeat(8193)
  const clipped = await run({ messages, disableThinking: false }, {})
  assert.equal(clipped.replyTruncated, true)
  assert.equal(clipped.reply.length, 8192)
  await assert.rejects(prepare({ messages, preserveThinking: true }), /PRESERVE_THINKING_UNSUPPORTED/)
  thinkingControlSupported = true
  preserveThinkingSupported = true
  defaultThinkingEnabled = true
  const history = [...messages, { role: 'assistant', content: '', reasoning_content: 'earlier' }, ...messages]
  answer = '<think>long</think>\n\nactual'
  reasoning = 'long'
  const result = await run(
    { messages: history, preserveThinking: false, chat_template_kwargs: { enable_thinking: true } },
    { messages: history, preserve_thinking: false, enable_thinking: true },
  )
  assert.equal(result.reply, 'actual')
  assert.equal(result.reasoning_content, 'long')
  const prepared = await prepare({ messages: history, enableThinking: true, preserveThinking: false })
  const approved = cloudReviewFields('posttrain_cloud_execute', prepared.input, prepared.request.body)
  assert.equal(approved.reviewFields.find((field) => field.label['zh-CN'] === '保留历史思考').value.en, 'Off')
  assert.doesNotMatch(JSON.stringify([approved, cloudResult(prepared).structured.review]), /earlier|Hello/)
  assert.doesNotMatch(JSON.stringify(consoleRecord(prepared).configuration), /earlier|Hello/)
  reasoning = '字'.repeat(10000)
  answer = '<think>' + reasoning + '</think>answer'
  const lengthy = await run({ messages, preserveThinking: true }, { preserve_thinking: true })
  assert.equal(lengthy.reply, 'answer')
  assert.equal(lengthy.reasoning_content, reasoning)
  assert.equal(lengthy.replyTruncated, false)
  reasoning = undefined
  answer = '<think>inline</think>answer'
  const inline = await run(
    { messages, seed: 42, chat_template_kwargs: { preserve_thinking: true } },
    { preserve_thinking: true, seed: 42 },
  )
  assert.equal(inline.reply, 'answer')
  assert.equal(inline.reasoning_content, 'inline')
  for (const invalid of [
    { messages: [{ role: 'user', content: 'X', reasoning_content: 'bad' }] },
    { messages: [{ role: 'system', content: 'X', reasoning_content: 'bad' }] },
    { messages: [{ role: 'assistant', content: 'X', reasoning_content: 'x'.repeat(32001) }] },
    { chat_template_kwargs: { add_generation_prompt: true } },
    { chat_template_kwargs: { enable_thinking: 'yes' } },
    { enableThinking: true, chat_template_kwargs: { enable_thinking: false } },
    { preserveThinking: false, chat_template_kwargs: { preserve_thinking: true } },
    { preserveThinking: true, enableThinking: false },
  ])
    await assert.rejects(prepare({ messages, ...invalid }))
  defaultThinkingEnabled = false
  await assert.rejects(
    prepare({ messages, seed: 4, preserveThinking: true }),
    /PRESERVE_THINKING_UNSUPPORTED/,
  )
  thinkingControlSupported = false
  await assert.rejects(prepare({ messages, enableThinking: false }), /THINKING_UNSUPPORTED/)
  await run({ messages }, {})
})
test('model retirement rechecks the admin and accepts only the approved version receipt', async () => {
  let role = 'admin',
    response
  const request = { operation: 'model-release', projectId: project, modelVersionId: model }
  const f = fixture((path, init) => {
    if (path === '/v1/projects') return { items: [{ projectId: project, role }] }
    assert.equal(path, '/v1/projects/' + project + '/models/' + model + '/release')
    assert.equal(init.method, 'POST')
    return response
  })
  for (const [index, value] of [
    { modelVersionId: revision, state: 'retired' },
    { modelVersionId: model, state: 'pending' },
    { modelVersionId: model, state: 'retired' },
  ].entries()) {
    const scope = 'release-' + index
    const prepared = await f.engine.prepare(scope, request, signal(), null)
    const reopened = await f.engine.prepare(scope, request, signal(), null, true)
    assert.equal(reopened.id, prepared.id)
    const execute = () => f.engine.execute(scope, reopened.id, reopened.digest, signal())
    role = 'editor'
    await assert.rejects(execute(), /ADMIN_PERMISSION/)
    role = 'admin'
    response = value
    const result = await execute()
    assert.equal(result.phase, index === 2 ? 'retired' : 'unknown')
    if (index === 2) {
      assert.equal(result.remoteId, model)
      assert.equal((await execute()).phase, 'retired')
    }
  }
  assert.equal(f.calls.filter((c) => c.method === 'POST').length, 3)
})
test('retirement binds the selected version directly and rechecks access after native approval', async () => {
  const { consoleServices } = await import('../src/operations/console.ts')
  const { uiServices } = await import('../src/ui/actions.ts')
  let role = 'owner'
  const f = fixture((path) =>
    path === '/v1/projects'
      ? { items: [{ projectId: project, role }] }
      : { modelVersionId: model, state: 'retired' },
  )
  const base = {
    store: f.store,
    signal: signal(),
    actor: { id: 'console-user', org: 'local', role: 'user', deptPath: [], attrs: {} },
    source: 'client-web',
    admission: { operationId: crypto.randomUUID() },
  }
  const { workspace } = await consoleServices()
    .find((s) => s.name === 'posttrain.console.open')
    .handler({}, base)
  const epoch = crypto.randomUUID()
  const runtime = { uiStore: store(), cloud: f.engine, auth: { require: () => ({ epoch }) } }
  const { projectReadTool } = await import('../src/project-tools.ts')
  const reader = projectReadTool(async () => ({ query: () => ({ items: [{ projectId: project, role }] }) }))
  const services = uiServices(
    async () => runtime,
    [
      reader,
      ...cloudTools(
        async () => f.engine,
        async () => true,
      ),
    ],
    (ticket, c) => ({
      store: c.store,
      operationScope: ticket.scope,
      signal: c.signal,
      approval: c.admission.approval,
      origin: 'visual',
      workbenchTaskId: ticket.taskId,
    }),
  )
  const service = (name) => services.find((s) => s.name === name)
  const taskId = crypto.randomUUID()
  const request = { operation: 'model-release', projectId: project, modelVersionId: model }
  const bindInput = {
    workspaceId: workspace.id,
    operationId: crypto.randomUUID(),
    taskId,
    expectedRevision: 0,
    tool: 'posttrain_cloud_prepare',
    args: { request, newAttempt: true },
    action: 'invoke',
    prepareRetirement: true,
  }
  const bind = service('posttrain.console.bind')
  const directory = await service('posttrain.console.lookup').handler(
    { workspaceId: workspace.id, loginEpoch: epoch, query: 'list_projects', args: {} },
    base,
  )
  assert.equal(directory.result.structured.items[0].role, 'owner')
  assert.equal(
    (await bind.handler({ ...bindInput, tool: 'posttrain_cloud_execute' }, base)).error,
    'UI_INPUT_INVALID',
  )
  const bound = await bind.handler(bindInput, base)
  assert.equal(f.calls.length, 0, 'no extra platform reads or writes before approval with a fresh directory')
  assert.equal(bound.operationId, bindInput.operationId)
  assert.deepEqual(bound.review, request)
  assert.ok(bound.preparedRevision > 0)
  assert.equal((await bind.handler(bindInput, base)).error, 'UI_REVISION_CONFLICT')
  assert.equal(bound.service, 'posttrain.ui.execute')
  const effect = service(bound.service),
    input = { ticketId: bound.ticketId }
  const prepared = await effect.prepare(input, base)
  assert.deepEqual(
    prepared.presentation.reviewFields
      .filter((field) => typeof field.value === 'string')
      .map((field) => field.value),
    [project, model],
  )
  assert.ok(prepared.presentation.reviewFields.some((field) => field.value?.['zh-CN']?.includes('退役后')))
  await assert.rejects(effect.handler(input, base), /NATIVE_APPROVAL/)
  assert.equal(
    f.calls.some((c) => c.method === 'POST'),
    false,
  )
  role = 'editor'
  await assert.rejects(
    effect.handler(input, {
      ...base,
      admission: { prepared, approval: {}, operationId: bound.operationId },
    }),
    /PROJECT_ADMIN_PERMISSION_REQUIRED/,
  )
  assert.equal(
    f.calls.some((c) => c.method === 'POST'),
    false,
  )
  const blocked = await bind.handler(
    { ...bindInput, taskId: crypto.randomUUID(), operationId: crypto.randomUUID() },
    base,
  )
  assert.equal(blocked.result.structured.code, 'PROJECT_ADMIN_PERMISSION_REQUIRED')
  assert.equal(blocked.result.structured.operation, 'model-release')
  assert.equal(blocked.ticketId, undefined)
  role = 'owner'
  const next = await bind.handler(
    { ...bindInput, taskId: crypto.randomUUID(), operationId: crypto.randomUUID() },
    base,
  )
  const nextInput = { ticketId: next.ticketId }
  const result = await effect.handler(nextInput, {
    ...base,
    admission: {
      prepared: await effect.prepare(nextInput, base),
      approval: {},
      operationId: next.operationId,
    },
  })
  assert.equal(result.result.structured.phase, 'retired')
  assert.equal(result.result.structured.remoteId, model)
})
const deployInput = {
  operation: 'deployment',
  projectId: project,
  modelVersionId: model,
  site: 'synthetic',
  framework: 'vllm',
  resourceProfile: 'gpu-1x',
}

test('prepared deployment is durable, idempotent and isolated; rejection and unknown outcomes never create another request', async () => {
  let unavailable = true,
    refused = false
  const f = fixture((path, init) => {
    if (path.endsWith('/deployments') && init.method === 'POST') {
      if (refused) throw new RequestError('MCP_ARGUMENTS_INVALID', 'rejected')
      if (unavailable) throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
      return { deploymentId: deployment, state: 'queued', secret: 'PRIVATE' }
    }
  })
  const prepare = cloudTools(
    async () => f.engine,
    async () => true,
  ).find((t) => t.name === 'posttrain_cloud_prepare')
  await prepare.execute({ request: deployInput, locale: 'zh-CN' }, { operationScope: 'A', signal: signal() })
  const prepared = await f.engine.prepare('A', deployInput, signal(), null)
  assert.equal(prepared.locale, 'zh-CN')
  assert.equal(
    f.calls.some((call) => call.method === 'POST'),
    false,
  )
  assert.equal((await f.engine.prepare('A', deployInput, signal(), null)).id, prepared.id)
  assert.throws(() => f.engine.get('B', prepared.id), /NOT_FOUND/)
  assert.equal(f.engine.list('B').length, 0)
  await assert.rejects(f.engine.execute('B', prepared.id, prepared.digest, signal()), /NOT_FOUND/)
  await assert.rejects(f.engine.execute('A', prepared.id, 'b'.repeat(64), signal()), /SPEC_CHANGED/)
  const execute = cloudTools(
    async () => f.engine,
    async () => true,
  ).find((t) => t.name === 'posttrain_cloud_execute')
  const submit = (reconcile) =>
    execute.execute(
      { runId: prepared.id, specDigest: prepared.digest, reconcile },
      { operationScope: 'A', approval: {}, signal: signal() },
    )
  const unknown = await submit(false)
  assert.equal(unknown.structured.phase, 'unknown')
  assert.equal(unknown.details, undefined)
  await assert.rejects(f.engine.execute('A', prepared.id, prepared.digest, signal()), /RECONCILIATION/)
  const afterRestart = fixture(
    (path, init) =>
      path.endsWith('/deployments') && init.method === 'POST'
        ? { deploymentId: deployment, state: 'queued' }
        : undefined,
    f.store,
  )
  await afterRestart.engine.recover()
  await afterRestart.engine.tick()
  assert.equal(
    afterRestart.calls.some((call) => call.method === 'POST'),
    false,
  )
  refused = true
  assert.equal(
    (await f.engine.execute('A', prepared.id, prepared.digest, signal(), true)).phase,
    'unknown',
    'A later local refusal cannot resolve a prior ambiguous dispatch',
  )
  refused = false
  unavailable = false
  const reply = await submit(true)
  assert.equal(reply.details.navigationCard.navigation.label, '查看任务详情')
  assert.deepEqual(reply.details.navigationCard.navigation.selection, {
    kind: 'deployment',
    projectId: project,
    taskId: deployment,
  })
  assert.doesNotMatch(JSON.stringify(reply.details), /PRIVATE/)
  const accepted = f.engine.get('A', prepared.id)
  assert.equal(accepted.remoteId, deployment)
  assert.ok(f.calls.filter((call) => call.method === 'POST').every((call) => call.key === prepared.id))
  assert.equal(validIntelligentSurface(cloudSurface(accepted, 'synthetic', 1)), true)
  assert.doesNotMatch(JSON.stringify(accepted.observation), /PRIVATE/)
})

test('all cloud effects require injected native approval; empty serving profiles and changed permissions fail closed', async () => {
  const tools = cloudTools(async () => assert.fail('Unapproved runtime access'))
  for (const name of ['posttrain_cloud_execute', 'posttrain_cloud_cancel']) {
    const tool = tools.find((tool) => tool.name === name)
    assert.equal(tool.meta.requiresApproval, 'always')
    await assert.rejects(
      tool.execute({ runId: job, specDigest: 'a'.repeat(64) }, { signal: signal() }),
      /NATIVE_APPROVAL/,
    )
  }
  for (const route of [
    (path) => (path.endsWith('/serving-profiles') ? { items: [] } : undefined),
    (path) => (path === '/v1/projects' ? { items: [{ projectId: project, role: 'viewer' }] } : undefined),
  ]) {
    const f = fixture(route)
    await assert.rejects(
      f.engine.prepare('A', deployInput, signal(), null),
      /PROFILES_UNAVAILABLE|PERMISSION/,
    )
    assert.equal(
      f.calls.some((call) => call.method === 'POST'),
      false,
    )
  }
})

test('exact trained model is resolved from owned successful job and cannot be replaced by the base model', async () => {
  const f = fixture((path) => (path.endsWith('/results') ? { version_id: revision, jobId: job } : undefined))
  const native = f.training.prepare('A', { projectId: project, modelId: model, datasetId: dataset }, null)
  native.phase = 'succeeded'
  native.remoteId = job
  f.training.save(native)
  const { modelVersionId: _removed, ...input } = deployInput
  const prepared = await f.engine.prepare('A', { ...input, trainingRunId: native.id }, signal(), null)
  assert.equal(prepared.modelVersionId, revision)
  assert.equal(prepared.request.body.model_version_id, revision)
  await assert.rejects(
    f.engine.prepare('B', { ...input, trainingRunId: native.id }, signal(), null),
    /NOT_FOUND/,
  )
})

test('concurrent preparation creates a single scoped intent and cancellation stays requested until observed', async () => {
  const wakes = []
  let observedJob = dataset
  const f = fixture(
    (path, init) => {
      if (path.endsWith('/cancel') && init.method === 'POST') return { accepted: true }
      if (path.endsWith(`/eval-jobs/${job}`))
        return {
          cloudJobId: observedJob,
          leaseId: observedJob === job ? dataset : job,
          deploymentId: deployment,
          state: 'cancelled',
        }
    },
    store(),
    {
      supportsNavigationCard: true,
      async enqueue(input) {
        wakes.push(input)
        return { state: 'queued' }
      },
    },
  )
  const records = await Promise.all([
    f.engine.prepare('A', deployInput, signal(), null),
    f.engine.prepare('A', deployInput, signal(), null),
  ])
  assert.equal(records[0].id, records[1].id)
  await assert.rejects(f.engine.prepare('A', deployInput, signal(), null, true), /MUST_BE_RESOLVED/)
  const expired = f.engine.get('A', records[0].id)
  expired.phase = 'expired'
  f.engine.save(expired)
  const retry = await f.engine.prepare('A', deployInput, signal(), null, true)
  assert.notEqual(retry.id, expired.id)
  assert.equal((await f.engine.prepare('A', deployInput, signal(), null)).id, retry.id)
  const record = {
    ...records[0],
    id: job,
    revision: 0,
    input: { operation: 'evaluation', projectId: project },
    phase: 'running',
    remoteId: job,
    wakeBinding: 'ordinary',
    observationPath: `/v1/projects/${project}/benchmark/v1/eval-jobs/${job}`,
  }
  f.engine.save(record)
  const cancelled = await f.engine.cancel('A', record.id, record.digest, signal())
  assert.equal(cancelled.cancellation, 'requested')
  assert.equal(cancelled.phase, 'running')
  assert.equal(wakes.length, 0)
  assert.equal((await f.engine.observe('A', job, signal())).lastError, 'UPSTREAM_JOB_MISMATCH')
  observedJob = job
  const verified = await f.engine.observe('A', job, signal())
  assert.equal(verified.lastError, null)
  assert.equal(verified.cancellation, 'confirmed')
  assert.equal(wakes[0].event.data.locale, 'en')
  assert.equal(wakes[0].navigationCard.navigation.label, 'View task details')
  assert.deepEqual(wakes[0].navigationCard.navigation.selection, {
    kind: 'evaluation',
    projectId: project,
    taskId: job,
  })
})

test('retired operations disappear from tool input and remain readable without network, replay or background polling', async () => {
  const { Value } = await import('@sinclair/typebox/value')
  const { CloudInput } = await import('../src/cloud/contracts.ts')
  const retired = [
    'inspect-model',
    'upload-raw',
    'prepare-data',
    'training-plan',
    'planned-training',
    'token-issue',
  ]
  const f = fixture(() => assert.fail('Retired operations cannot access platform APIs'))
  const tool = cloudTools(async () => f.engine).find((t) => t.name === 'posttrain_cloud_prepare')
  for (const [index, operation] of retired.entries()) {
    const input = { operation, projectId: project }
    assert.equal(Value.Check(CloudInput, input), false)
    assert.equal(
      tool.parameters.properties.request.anyOf.some((s) => s.properties.operation.const === operation),
      false,
    )
    await assert.rejects(f.engine.prepare('A', input, signal(), null), /CLOUD_OPERATION_RETIRED/)
    const id = '77777777-7777-4777-8777-' + String(index).padStart(12, '0')
    const record = {
      id,
      scope: 'A',
      revision: 0,
      digest: 'a'.repeat(64),
      input,
      request: { path: `/projects/${project}/legacy`, method: 'POST' },
      phase: 'running',
      createdAt: '2026-12-04T00:00:00Z',
      updatedAt: '',
      observedAt: null,
      lastError: null,
      remoteId: job,
      observationPath: `/projects/${project}/legacy/${job}`,
      observation: { state: 'running', progress: { global_step: 2 } },
      wakeBinding: null,
      notification: 'none',
    }
    f.engine.save(record)
    const before = f.engine.get('A', id)
    assert.deepEqual(await f.engine.observe('A', id, signal()), before)
    assert.equal(consoleRecord(before).retired, true)
    const panel = readWorkbench({ operationScope: 'A', store: f.store }, { cloud: [before] })
    assert.equal(panel.state, 'ready', operation)
    assert.equal(panel.view.data.flow[0].status, 'history', operation)
    await assert.rejects(f.engine.execute('A', id, before.digest, signal(), true), /CLOUD_OPERATION_RETIRED/)
    await assert.rejects(f.engine.cancel('A', id, before.digest, signal()), /CLOUD_OPERATION_RETIRED/)
    for (const phase of ['running', 'prepared', 'submitting', 'unknown']) {
      const history = { ...f.engine.get('A', id), phase, cancellation: 'dispatching' }
      f.engine.save(history)
      const saved = f.engine.get('A', id)
      await f.engine.recover()
      await f.engine.tick()
      assert.deepEqual(
        f.engine.get('A', id),
        saved,
        'Retired recovery cannot rewrite or resume any saved phase',
      )
    }
    await assert.rejects(f.engine.observe('B', id, signal()), /NOT_FOUND/)
  }
  assert.equal(f.calls.length, 0, 'Retired operations never reach a public or private platform route')
})

test('retired records are read-only history alongside live tasks, including old token issuance', () => {
  const context = { operationScope: 'A', store: store() }
  const snapshot = (id, operation, phase) => ({
    id,
    scope: 'A',
    revision: 1,
    digest: 'a'.repeat(64),
    phase,
    input: { operation, projectId: project },
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  })
  const live = snapshot(job, 'deployment', 'running')
  const archived = snapshot(model, 'planned-training', 'running')
  const token = snapshot(dataset, 'token-issue', 'succeeded')
  const read = (...cloud) => readWorkbench(context, { cloud })
  assert.equal(read(live, token).state, 'ready')
  const view = read(live, archived, token).view
  assert.deepEqual(
    view.data.flow.filter((s) => s.state === 'active').map((s) => s.label),
    ['模型部署'],
  )
  assert.equal(view.data.flow.filter((s) => s.status === 'history').length, 2)
  assert.deepEqual(
    view.components.filter((c) => c.title === '当前任务').map((c) => view.data[c.dataKey]),
    ['模型部署'],
  )
  assert.equal(
    read(archived).view.components.some((c) => c.title === '当前任务'),
    false,
  )
  assert.equal(archived.phase, 'running')

  // Older persisted views had no operation and could share their title with current training runs.
  const saved = {
    version: 1,
    createdAt: archived.createdAt,
    updatedAt: archived.updatedAt,
    phase: archived.phase,
    view: cloudSurface(archived, 'cloud', 1),
  }
  for (const kind of ['cloud', 'execution']) {
    const id = `${kind}-${archived.id}`
    context.store.set(`workbench-entry:A:${id}`, { ...saved, id, group: id })
  }
  const restored = read(live).view.data.flow
  assert.deepEqual(
    restored
      .filter((s) => s.label === '模型训练')
      .map((s) => s.status)
      .sort(),
    ['history', 'running'],
  )
  assert.equal(read(live, snapshot(dataset, 'unrecognized-operation', 'running')).state, 'ready')
})

test('retired cloud tools return the saved phase without waiting for a live update', async () => {
  const f = fixture(() => assert.fail('No network for historical tasks'))
  const tools = cloudTools(
    async () => f.engine,
    async () => true,
    false,
    'conversation',
  )
  const context = { operationScope: 'A', origin: 'visual', signal: AbortSignal.timeout(500), timeoutMs: 6000 }
  const record = {
    id: job,
    scope: 'A',
    revision: 1,
    digest: 'a'.repeat(64),
    phase: 'running',
    input: { operation: 'planned-training', projectId: project },
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }
  f.engine.save(record)
  const before = f.engine.get('A', job)
  const status = await tools
    .find((t) => t.name === 'posttrain_cloud_status')
    .execute({ runId: job, watchSeconds: 3 }, context)
  assert.equal(status.structured.readOnly, true)
  assert.equal(status.structured.phase, 'running')
  const list = await tools.find((t) => t.name === 'posttrain_cloud_list').execute({}, context)
  assert.equal(list.structured.records[0].readOnly, true)
  assert.equal(list.structured.records[0].phase, 'running')
  assert.deepEqual(f.engine.get('A', job), before)
  assert.equal(f.calls.length, 0)
})

test('evaluation freezes backend template and exact deployed model; stop acknowledgement is not resource release', async () => {
  let stops
  let previewBudget = 128,
    requestedLimit = null,
    missingModel = false,
    contextMismatch = false,
    deleted = false,
    failDelete = true,
    wrongModel = false,
    wrongIdentity = false,
    wrongProject = false,
    changedTemplate = false,
    expired = false,
    wrongBenchmark = false,
    invalidTemplate = false,
    leaseSelectable = true
  const f = fixture((path, init) => {
    if (path.includes('/bmv_synthetic/context-check?')) {
      assert.equal(new URL(path, 'https://example.test').searchParams.get('targetId'), 'synthetic-target')
      requestedLimit = new URL(path, 'https://example.test').searchParams.get('caseLimit')
      return {
        deploymentMaxCompletionTokens: previewBudget,
        budgetConflicts: [],
        targetId: 'synthetic-target',
        benchmarkVersionId: 'bmv_synthetic',
        snapshotDigest: 'sha256:' + (contextMismatch ? 'b' : 'a').repeat(64),
        modelVersionId: model,
      }
    }
    if (path.includes('/benchmark/leases?'))
      return {
        items: [
          {
            leaseId: revision,
            runId: job,
            profile: 'cpu-small',
            selectable: leaseSelectable,
            expiresAt: '2999-01-01T00:00:00Z',
          },
        ],
        nextOffset: null,
      }
    if (path.endsWith(`/deployments/${deployment}`)) {
      if (init.method === 'DELETE') {
        if (failDelete) throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
        return { acknowledged: true }
      }
      return {
        deploymentId: wrongIdentity ? revision : deployment,
        thinkingControlSupported: true,
        preserveThinkingSupported: true,
        defaultThinkingEnabled: false,
        ...(wrongProject ? { projectId: revision } : {}),
        ...(expired ? { expiresAt: '2000-01-01T00:00:00Z' } : {}),
        state: deleted ? 'deleted' : 'ready',
        targetId: 'synthetic-target',
        modelVersionId: missingModel ? null : wrongModel ? revision : model,
      }
    }
    if (
      path.endsWith('/benchmark/benchmarks/synthetic-benchmark') ||
      path.endsWith('/benchmark/benchmarks/bmv_synthetic')
    )
      return {
        benchmarkId: 'synthetic-benchmark',
        generation: stops ? { stopSequences: stops } : missingModel ? { maxCompletionTokens: 128 } : {},
        benchmarkVersionId: wrongBenchmark ? 'bmv_other' : 'bmv_synthetic',
        snapshotDigest: `sha256:${'a'.repeat(64)}`,
        runnerSpec: invalidTemplate
          ? []
          : { id: 'synthetic-runner', revision: changedTemplate ? 'changed' : 'fixed' },
      }
  })
  const base = await f.engine.prepare('A', deployInput, signal(), null)
  base.phase = 'ready'
  base.observationPath = '/v1/projects/' + project + '/deployments/' + deployment
  base.remoteId = deployment
  f.engine.save(base)
  const benchmark = {
    ...base,
    id: dataset,
    revision: 0,
    input: { operation: 'freeze-benchmark', projectId: project },
    remoteId: 'synthetic-benchmark',
  }
  f.engine.save(benchmark)
  wrongModel = true
  await assert.rejects(
    f.engine.prepare(
      'A',
      {
        operation: 'evaluation',
        projectId: project,
        deploymentRunId: base.id,
        benchmarkRunId: dataset,
        resourceProfile: 'cpu-small',
      },
      signal(),
      null,
    ),
    /MODEL_MISMATCH/,
  )
  wrongModel = false
  stops = ['\n']
  const selection = {
    operation: 'evaluation',
    projectId: project,
    deploymentRunId: base.id,
    benchmarkRunId: dataset,
  }
  await assert.rejects(
    f.engine.prepare('A', { ...selection, enableThinking: true }, signal(), null),
    /thinking_stop_sequence_conflict/,
  )
  const disabled = await f.engine.prepare('A', { ...selection, enableThinking: false }, signal(), null)
  assert.equal(disabled.request.body.enableThinking, false)
  stops = []
  const enabled = await f.engine.prepare('A', { ...selection, enableThinking: true }, signal(), null)
  assert.equal(enabled.request.body.enableThinking, true)
  assert.ok(!('preserveThinking' in enabled.request.body))
  await assert.rejects(
    f.engine.prepare('A', { ...selection, preserveThinking: true }, signal(), null),
    /PRESERVE_THINKING_UNSUPPORTED/,
  )
  for (const preserveThinking of [true, false]) {
    const draft = await f.engine.prepare(
      'A',
      { ...selection, enableThinking: true, preserveThinking },
      signal(),
      null,
    )
    assert.equal(draft.request.body.preserveThinking, preserveThinking)
    assert.equal(consoleRecord(draft).configuration.preserveThinking, preserveThinking)
    const approved = cloudReviewFields('posttrain_cloud_execute', draft.input, draft.request.body)
    assert.equal(
      approved.reviewFields.find((field) => field.label['zh-CN'] === '保留历史思考').value.en,
      preserveThinking ? 'On' : 'Off',
    )
  }
  stops = ['\n']
  await assert.rejects(
    f.engine.execute('A', enabled.id, enabled.digest, signal()),
    /thinking_stop_sequence_conflict/,
  )
  const { operationMessage } = await import('../src/ui/operation-feedback.ts')
  const conflict = 'thinking_stop_sequence_conflict'
  assert.match(
    operationMessage('posttrain_cloud_execute', {
      structured: { phase: 'rejected', lastError: conflict },
      isError: true,
    }),
    /关闭深度思考.*重新冻结/,
  )
  assert.match(
    cloudPreparationFailure(new RequestError(conflict, 'rejected', 409)).structured.reason,
    /关闭深度思考.*409/,
  )
  stops = undefined
  const evaluation = await f.engine.prepare(
    'A',
    {
      operation: 'evaluation',
      projectId: project,
      deploymentRunId: base.id,
      benchmarkRunId: dataset,
      resourceProfile: 'cpu-small',
    },
    signal(),
    null,
  )
  assert.ok(!('enableThinking' in evaluation.request.body))
  assert.equal(evaluation.request.body.target.deploymentId, deployment)
  assert.equal(evaluation.request.body.benchmarkVersionId, 'bmv_synthetic')
  assert.equal(evaluation.request.body.snapshotDigest, `sha256:${'a'.repeat(64)}`)
  assert.equal(evaluation.modelVersionId, model)
  assert.equal(
    evaluation.request.body.resourceProfile,
    'cpu-small',
    'Explicit evaluation profile is frozen unchanged',
  )
  assert.equal(
    f.training.list('A').length,
    0,
    'Evaluation of an existing model requires no training or upload run',
  )
  assert.equal(
    f.store.scan({ prefix: 'plan:', limit: 100 }).rows.length,
    0,
    'Evaluation must not create a training draft',
  )
  assert.ok(
    f.calls.every((call) => !call.method || call.method === 'GET'),
    'Preparing standalone evaluation performs no writes',
  )
  const records = f.engine.list('A')
  assert.deepEqual(
    new Set(records.map((row) => row.input.operation)),
    new Set(['deployment', 'freeze-benchmark', 'evaluation']),
  )
  await assert.rejects(
    f.engine.prepare(
      'B',
      {
        operation: 'evaluation',
        projectId: project,
        deploymentRunId: base.id,
        benchmarkRunId: dataset,
        resourceProfile: 'cpu-small',
      },
      signal(),
      null,
    ),
    /NOT_FOUND/,
  )
  const directInput = {
    operation: 'evaluation',
    projectId: project,
    deploymentId: deployment,
    benchmarkVersionId: 'bmv_synthetic',
    caseLimit: 0,
  }
  for (const [input, code] of [
    [{ ...directInput, deploymentId: undefined }, /CLOUD_INPUT_INVALID|ONE_DEPLOYMENT/],
    [{ ...directInput, deploymentRunId: base.id }, /ONE_DEPLOYMENT/],
    [{ ...directInput, benchmarkVersionId: undefined }, /CLOUD_INPUT_INVALID|ONE_EVALUATION_BENCHMARK/],
    [{ ...directInput, benchmarkRunId: dataset }, /ONE_EVALUATION_BENCHMARK/],
  ])
    await assert.rejects(f.engine.prepare('B', input, signal(), null), code)
  wrongIdentity = true
  await assert.rejects(f.engine.prepare('B', directInput, signal(), null), /IDENTITY_MISMATCH/)
  wrongIdentity = false
  wrongProject = true
  await assert.rejects(f.engine.prepare('B', directInput, signal(), null), /IDENTITY_MISMATCH/)
  wrongProject = false
  expired = true
  await assert.rejects(f.engine.prepare('B', directInput, signal(), null), /DEPLOYMENT_NOT_READY/)
  expired = false
  wrongBenchmark = true
  await assert.rejects(f.engine.prepare('B', directInput, signal(), null), /BENCHMARK_IDENTITY_MISMATCH/)
  wrongBenchmark = false
  invalidTemplate = true
  await assert.rejects(f.engine.prepare('B', directInput, signal(), null), /BENCHMARK_TEMPLATE_NOT_READY/)
  invalidTemplate = false
  await assert.rejects(
    f.engine.prepare('B', { ...directInput, projectId: revision }, signal(), null),
    /PROJECT_EDIT_PERMISSION_REQUIRED/,
  )
  missingModel = true
  contextMismatch = true
  await assert.rejects(f.engine.prepare('C', directInput, signal(), null), /CONTEXT_MISMATCH/)
  contextMismatch = false
  const checked = await f.engine.prepare('C', directInput, signal(), null)
  assert.equal(checked.modelVersionId, model)
  assert.equal(requestedLimit, null)
  const sample = await f.engine.prepare('C', { ...directInput, caseLimit: 10 }, signal(), null)
  assert.equal(requestedLimit, '10')
  assert.equal(sample.request.body.caseLimit, 10)
  previewBudget = 64
  await assert.rejects(
    f.engine.execute('C', sample.id, sample.digest, signal()),
    /BENCHMARK_BUDGET_EXCEEDS_TARGET/,
  )
  previewBudget = 128
  contextMismatch = true
  await assert.rejects(f.engine.execute('C', checked.id, checked.digest, signal()), /CONTEXT_MISMATCH/)
  contextMismatch = false
  missingModel = false
  const direct = await f.engine.prepare('B', directInput, signal(), null)
  assert.equal(direct.phase, 'prepared')
  assert.equal(direct.request.body.target.deploymentId, deployment)
  assert.equal(direct.request.body.benchmarkVersionId, 'bmv_synthetic')
  assert.deepEqual(direct.request.body.runnerSpec, { id: 'synthetic-runner', revision: 'fixed' })
  assert.equal(
    Object.hasOwn(direct.request.body, 'resourceProfile'),
    false,
    'Omitted evaluation profile stays omitted; lease enums do not supply a default',
  )
  const withLease = await f.engine.prepare('A', { ...directInput, leaseId: revision }, signal(), null)
  assert.equal(withLease.request.body.leaseId, revision)
  assert.equal(withLease.request.body.runId, job)
  leaseSelectable = false
  await assert.rejects(
    f.engine.execute('A', withLease.id, withLease.digest, signal()),
    /EVALUATION_LEASE_UNAVAILABLE/,
  )
  leaseSelectable = true

  assert.deepEqual(
    f.engine.list('B').map((r) => r.input.operation),
    ['evaluation'],
    'Project resources need no manufactured local deployment or freeze records',
  )
  assert.ok(
    f.calls.every((call) => !call.method || call.method === 'GET'),
    'Preparing project evaluation performs no platform writes',
  )
  deleted = true
  await assert.rejects(f.engine.execute('B', direct.id, direct.digest, signal()), /DEPLOYMENT_NOT_READY/)
  deleted = false
  changedTemplate = true
  await assert.rejects(
    f.engine.execute('B', direct.id, direct.digest, signal()),
    /EVALUATION_RESOURCES_CHANGED/,
  )
  changedTemplate = false
  assert.equal(f.engine.get('B', direct.id).phase, 'prepared')
  assert.deepEqual(f.engine.get('B', direct.id).request.body.runnerSpec, {
    id: 'synthetic-runner',
    revision: 'fixed',
  })
  assert.ok(
    f.calls.every((call) => !call.method || call.method === 'GET'),
    'Changed resources must be refused before a write',
  )
  for (const phase of ['accepted', 'queued', 'starting', 'running']) {
    const current = f.engine.get('A', base.id)
    current.id = crypto.randomUUID()
    current.revision = 0
    current.phase = phase
    f.engine.save(current)
    const preparedStop = await f.engine.prepare(
      'A',
      { operation: 'stop-deployment', projectId: project, deploymentRunId: current.id },
      signal(),
      null,
    )
    assert.equal(preparedStop.request.path.endsWith('/' + deployment), true)
  }
  const stop = await f.engine.prepare(
    'A',
    { operation: 'stop-deployment', projectId: project, deploymentRunId: base.id },
    signal(),
    null,
  )
  assert.equal((await f.engine.execute('A', stop.id, stop.digest, signal())).phase, 'unknown')
  assert.equal(
    (await f.engine.observe('A', stop.id, signal())).phase,
    'unknown',
    'A ready service does not resolve an unknown delete as successful',
  )
  assert.ok(f.engine.get('A', stop.id).observedAt, 'An ambiguous stop still checks the original deployment')
  failDelete = false
  const accepted = await f.engine.execute('A', stop.id, stop.digest, signal(), true)
  assert.equal(accepted.phase, 'deleting')
  const approval = cloudReviewFields('posttrain_cloud_execute', { ...stop.input, deploymentId: deployment })
  assert.equal(approval.title.en, 'Stop model service')
  assert.ok(approval.reviewFields.some((field) => field.value === deployment))
  assert.equal(f.engine.get('A', base.id).phase, 'deleting')
  assert.equal((await f.engine.observe('A', base.id, signal())).phase, 'deleting')
  assert.equal(
    (await f.engine.observe('A', stop.id, signal())).phase,
    'deleting',
    'A still-ready service has not stopped',
  )
  deleted = true
  assert.equal((await f.engine.observe('A', stop.id, signal())).phase, 'deleted')
  assert.equal(f.engine.get('A', base.id).phase, 'deleted')
  deleted = false
  assert.equal((await f.engine.observe('A', base.id, signal())).phase, 'deleted')
})

test('new MCP queries remain read-only and strip signed URLs, credentials and sensitive log fragments', async () => {
  let sourcesPath
  await invoke(
    'research',
    'list_model_import_sources',
    { projectId: project },
    async (path) => {
      sourcesPath = path
      await mcpArguments(path)
      return { items: [] }
    },
    signal(),
  )
  assert.equal(sourcesPath, `/v1/projects/${project}/model-import-sources`)
  const counters = consoleRecord({
    id: job,
    input: { operation: 'evaluation', projectId: project },
    observation: {
      completedCases: 3,
      totalCases: 5,
      generation: { maxCompletionTokens: 2048, temperature: 0 },
      token: 'PRIVATE',
    },
  })
  assert.equal(counters.observation.completedCases, 3)
  assert.equal(counters.observation.totalCases, 5)
  assert.equal(counters.observation.generation.maxCompletionTokens, 2048)
  assert.ok(!JSON.stringify(counters).includes('PRIVATE'))
  const evalLogs = await invoke(
    'research',
    'read_evaluation_logs',
    { projectId: project, cloudJobId: job },
    async () => ({
      cloudJobId: job,
      nextOffset: null,
      items: [
        {
          event: 'failed',
          podUid: 'synthetic-pod',
          diagnostic: { exitCode: 1, causeCode: 'runner_exit_nonzero', evidenceState: 'verified' },
        },
      ],
    }),
    signal(),
  )
  assert.equal(evalLogs.items[0].podUid, 'synthetic-pod')
  assert.equal(evalLogs.items[0].diagnostic.exitCode, 1)
  const observations = await invoke(
    'research',
    'read_evaluation_observations',
    { projectId: project, cloudJobId: job },
    async () => ({
      cloudJobId: job,
      shards: [{ shardId: revision, podUid: 'synthetic-pod', startedAt: '2026-12-01T00:00:00Z' }],
    }),
    signal(),
  )
  assert.equal(observations.shards[0].podUid, 'synthetic-pod')
  assert.equal(trainingResult({ version_id: model, manifest_sha256: 'a'.repeat(64) }).versionId, model)
  const warning = {
    code: 'likely_underfit',
    severity: 'warning',
    message: 'Too few steps',
    metrics: { steps: 10, finalLoss: 13.69 },
  }
  assert.deepEqual(
    trainingResult({
      schema: 'agh-eval.training-result/v1',
      status: 'succeeded',
      jobId: job,
      qualityWarnings: [{ ...warning, token: 'PRIVATE' }],
    }).qualityWarnings,
    [warning],
  )
  const diagnostics = {
    thinkingStrippedCases: 1,
    incompleteThinkingCases: 0,
    stopTruncatedThinkingCases: 0,
    lengthLimitedCases: 0,
    warnings: [{ code: 'thinking_stripped_for_scoring', severity: 'info', message: 'Stripped' }],
  }
  const sample = {
    caseId: 'case1',
    thinkingStripped: true,
    thinkingChars: 12,
    scoredResponseText: '',
    responseText: '<think>...',
    thinkingIncomplete: true,
    thinkingTruncatedByStop: true,
  }
  const fullEval = await invoke(
    'research',
    'read_evaluation',
    { projectId: project, cloudJobId: job },
    async () => ({
      cloudJobId: job,
      thinkingDiagnostics: diagnostics,
      preserveThinking: false,
      caseResults: [{ ...sample, token: 'PRIVATE' }],
      lengthLimitedCases: 0,
      cancellationRequested: false,
      telemetryCoverage: { sampleCount: 5, finish_reason: 5, usage: 0 },
      shardMetrics: { worker_0: { latencyMs: 0, count: 5, token: 'PRIVATE' } },
      generation: { maxCompletionTokens: 128, temperature: 0, stopSequences: ['END'] },
    }),
    signal(),
  )
  assert.deepEqual(fullEval.thinkingDiagnostics, diagnostics)
  assert.equal(fullEval.preserveThinking, false)
  assert.deepEqual(fullEval.caseResults, [sample])
  const page = await invoke(
    'research',
    'read_evaluation_cases',
    { projectId: project, cloudJobId: job, offset: 0, limit: 20 },
    async () => ({
      cloudJobId: job,
      items: [{ ...sample, responseText: 'Bearer PRIVATE', prompt: 'PRIVATE' }],
      nextOffset: null,
    }),
    signal(),
  )
  assert.deepEqual(page.items, [{ ...sample, responseText: 'Bearer [redacted]' }])
  assert.equal(fullEval.lengthLimitedCases, 0)
  assert.equal(fullEval.telemetryCoverage.usage, 0)
  assert.equal(fullEval.shardMetrics.worker_0.latencyMs, 0)
  assert.deepEqual(fullEval.generation.stopSequences, ['END'])
  assert.ok(!JSON.stringify(fullEval).includes('PRIVATE'))
  const fullServing = await invoke(
    'research',
    'read_deployment',
    { projectId: project, deploymentId: deployment },
    async () => ({
      deploymentId: deployment,
      modelContextLimit: 8192,
      thinkingControlSupported: true,
      defaultThinkingEnabled: false,
      preserveThinkingSupported: true,
      defaultPreserveThinking: false,
      inferenceReadTimeoutSeconds: 165,
      startupParameters: { context_length: 4096 },
      weightPreparation: {
        state: 'ready',
        bytes: 10,
        totalBytes: 10,
        percent: 100,
        weightNetworkBytes: 0,
        siteTransferBytes: 10,
        hubDownloads: 1,
      },
    }),
    signal(),
  )
  assert.equal(fullServing.weightPreparation.weightNetworkBytes, 0)
  assert.equal(fullServing.startupParameters.context_length, 4096)
  assert.equal(fullServing.thinkingControlSupported, true)
  assert.equal(fullServing.defaultThinkingEnabled, false)
  assert.equal(fullServing.preserveThinkingSupported, true)
  assert.equal(fullServing.defaultPreserveThinking, false)
  assert.ok(!('preserveThinkingSupported' in projection({ preserveThinkingSupported: 'false' })))
  assert.equal(fullServing.inferenceReadTimeoutSeconds, 165)

  const recipes = await invoke('research', 'list_training_recipes', { projectId: project }, async () => ({
    items: [{ recipeId: 'sft-lora-v1', options: { lr: 0.001, api_key: 'PRIVATE' }, signed_url: 'PRIVATE' }],
  }))
  assert.deepEqual(recipes.items[0].options, { lr: 0.001 })
  const logs = await invoke(
    'research',
    'read_training_logs',
    { projectId: project, jobId: job },
    async () => ({ lines: ['Bearer PRIVATE token=PRIVATE', 'step=2 loss=0.5'] }),
  )
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE/)
  assert.match(JSON.stringify(logs), /loss=0.5/)
  const native = await invoke(
    'research',
    'read_training_logs',
    { projectId: project, jobId: job, round_id: revision },
    async (path) => {
      assert.ok(path.endsWith('/logs?round_id=' + revision))
      return {
        jobId: job,
        roundId: revision,
        traceId: 'a'.repeat(32),
        items: [
          {
            timestamp: '2026-12-07T00:00:00Z',
            event: 'train_step',
            phase: 'training',
            step: 3,
            global_step: 3,
            attemptId: dataset,
            details: { loss: 0, step: 3, token: 'PRIVATE' },
          },
        ],
        telemetry: {
          status: 'available',
          observed_at: '2026-12-07T00:00:00Z',
          phases: {
            train_step: {
              timestamp: '2026-12-07T00:00:00Z',
              event: 'train_step',
              details: { bytes: 0, token: 'PRIVATE' },
            },
          },
        },
      }
    },
  )
  assert.equal(native.items[0].step, 3)
  assert.equal(native.items[0].global_step, 3)
  assert.equal(native.items[0].attemptId, dataset)
  assert.equal(native.items[0].details.loss, 0)
  assert.equal(native.roundId, revision)
  assert.doesNotMatch(JSON.stringify(native), /PRIVATE/)
  const gpu = await invoke(
    'research',
    'read_training_gpu_metrics',
    { projectId: project, jobId: job, round_id: revision, attempt_id: dataset },
    async (path) => {
      assert.ok(path.endsWith('/metrics?round_id=' + revision + '&attempt_id=' + dataset))
      return {
        jobId: job,
        roundId: revision,
        attemptId: dataset,
        source: 'dcgm_prometheus',
        status: 'partial',
        quality: 'historical',
        reasonCodes: ['stale'],
        devices: [
          {
            deviceRef: 'gpu-1',
            metrics: { util_percent: [{ at: '2026-12-07T00:00:00Z', value: 0 }] },
            sampleCountByMetric: { util_percent: 1 },
          },
        ],
      }
    },
  )
  assert.equal(gpu.devices[0].metrics.util_percent[0].value, 0)
  assert.equal(gpu.quality, 'historical')
  assert.equal(gpu.roundId, revision)
  await assert.rejects(
    invoke('research', 'read_training_gpu_metrics', { projectId: project, jobId: job }, async () => ({
      jobId: model,
      devices: [],
    })),
    /JOB_MISMATCH/,
  )

  const raw = projection({
    finishedAt: '2026-01-01T10:00:00Z',
    state: 'ready',
    token: 'PRIVATE',
    source: 'PRIVATE',
    inferenceUrl: 'https://synthetic.test/model?token=PRIVATE',
    progress: { global_step: 2, token: 'PRIVATE' },
  })
  assert.equal(raw.finishedAt, '2026-01-01T10:00:00Z')
  assert.doesNotMatch(JSON.stringify(raw), /PRIVATE|inferenceUrl/)
  await assert.rejects(
    invoke('research', 'read_model_import', { projectId: project, importId: '../x' }, () =>
      assert.fail('network called'),
    ),
    /INVALID_ARGUMENTS/,
  )
})

test('one console approval creates a benchmark from a picked file without a dataset or failed assets', async () => {
  const { uiServices } = await import('../src/ui/actions.ts')
  const { consoleActor } = await import('../src/operations/console.ts')
  const { createHash } = await import('node:crypto')
  const { fileBytes } = await import('../src/operations/files.ts')
  let reject = false
  const f = fixture((path, init) => {
    if (path.endsWith('/benchmark/catalog')) return { items: [], scorers: ['exact-text-v1'] }
    if (path.endsWith('/benchmark/benchmarks') && init.method === 'POST') {
      if (reject) throw new RequestError('invalid_cases', 'rejected', 400)
      return { benchmarkVersionId: 'bmv_ok', snapshotDigest: 'a'.repeat(64) }
    }
  })
  const c = {
    actor: { id: 'tester', org: 'test', role: 'user' },
    source: 'client-web',
    signal: signal(),
    store: store(),
    admission: {},
  }
  const workspaceId = crypto.randomUUID()
  c.store.set('console-space:' + workspaceId, { id: workspaceId, scope: 'A', owner: consoleActor(c) })
  const services = uiServices(
    async () => ({ uiStore: f.store, cloud: f.engine, auth: { require: () => ({ epoch: 'now' }) } }),
    cloudTools(
      async () => f.engine,
      async () => true,
    ),
    (t, ctx) => ({
      signal: ctx.signal,
      operationScope: t.scope,
      store: c.store,
      approval: ctx.admission?.approval,
      workbenchTaskId: t.taskId,
      origin: 'visual',
    }),
  )
  const service = (name) => services.find((s) => s.name === 'posttrain.' + name)
  const cases = Array.from({ length: 1001 }, (_, i) => ({
    caseId: String(i),
    prompt: 'private question',
    answer: 'private answer',
  }))
  const bytes = Buffer.from(JSON.stringify(cases))
  for (const outcome of ['blocked', 'ready', 'rejected']) {
    reject = outcome === 'rejected'
    const { path } = await service('console.ingest').handler(
      {
        workspaceId,
        fileId: crypto.randomUUID(),
        name: 'cases.json',
        size: bytes.length,
        offset: 0,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        data: bytes.toString('base64'),
      },
      c,
    )
    const operationId = crypto.randomUUID()
    const request = {
      operation: 'freeze-benchmark',
      name: 'demo',
      projectId: project,
      scorer: 'exact-text-v1',
    }
    const input = {
      workspaceId,
      operationId,
      taskId: crypto.randomUUID(),
      expectedRevision: 0,
      action: 'invoke',
      tool: 'posttrain_cloud_prepare',
      args: { request, path },
      prepareBenchmark: true,
    }
    assert.deepEqual(
      await service('console.bind').handler(
        { ...input, args: { path, request: { ...request, datasetVersionId: dataset } } },
        c,
      ),
      { error: 'UI_INPUT_INVALID' },
    )
    if (outcome === 'blocked') request.scorer = 'gsm8k-v1'
    const bound = await service('console.bind').handler(input, c)
    assert.equal(f.engine.list('A').length, reject ? 1 : 0)
    if (outcome === 'blocked') {
      assert.equal(bound.result.structured.remoteWriteDispatched, false)
      assert.equal(fileBytes(f.store, 'A', path), undefined)
      continue
    }
    assert.equal(bound.service, 'posttrain.ui.execute')
    const execute = service('ui.execute'),
      ref = { ticketId: bound.ticketId }
    const prepared = await execute.prepare(ref, c)
    assert.match(JSON.stringify(prepared.presentation.reviewFields), /exact-text-v1/)
    assert.doesNotMatch(JSON.stringify(prepared), /private question|private answer/)
    const writes = () => f.calls.filter((r) => r.method === 'POST')
    await assert.rejects(execute.handler(ref, c), /APPROVAL/)
    assert.equal(writes().length, reject ? 1 : 0)
    const approved = { ...c, admission: { approval: {}, prepared, operationId } }
    const output = await execute.handler(ref, approved)
    assert.equal(output.result.structured.phase, outcome)
    await assert.rejects(execute.handler(ref, approved), /UI_REVISION_CONFLICT/)
    assert.equal(fileBytes(f.store, 'A', path), undefined)
    for (const prefix of ['ui-ingest:', 'ui-file-owner:', 'ui-benchmark:'])
      assert.equal(f.store.scan({ prefix, limit: 10 }).rows.length, 0, prefix)
    assert.equal(writes().length, reject ? 2 : 1)
    assert.deepEqual(writes().at(-1).body.cases, cases)
    assert.equal(writes().at(-1).body.scorer, request.scorer)
    assert.equal(writes().at(-1).body.dataset_version_id, undefined)
    assert.equal(f.training.list('A').length, 0)
    assert.doesNotMatch(JSON.stringify(f.engine.list('A')), /private question|private answer/)
    assert.equal(f.engine.list('A').length, 1)
  }
})

test('benchmark registration validates uploaded evaluation format and live scorer catalog before any write', async () => {
  const f = fixture((path, init) => {
    if (path.endsWith('/benchmark/catalog'))
      return {
        items: [{ catalogId: 'synthetic-catalog', scorer: 'exact-text-v1' }],
        scorers: ['exact-text-v1'],
      }
    if (path.endsWith('/benchmark/benchmarks') && init.method === 'POST')
      return {
        benchmarkVersionId: 'bmv_synthetic',
        snapshotDigest: `sha256:${'b'.repeat(64)}`,
        runnerSpec: { adapter: 'synthetic' },
      }
    if (path.endsWith('/benchmark/benchmarks/bmv_synthetic'))
      return {
        benchmarkVersionId: 'bmv_synthetic',
        snapshotDigest: `sha256:${'b'.repeat(64)}`,
        runnerSpec: { adapter: 'synthetic' },
      }
  })
  const upload = f.training.prepareUpload('A', {
    projectId: project,
    path: 'synthetic.jsonl',
    name: 'synthetic.jsonl',
    size: 10,
    sha256: 'a'.repeat(64),
    source: 'workspace',
  })
  upload.phase = 'ready'
  upload.dataset = { id: dataset, format: 'alpaca-sft-v1' }
  f.training.save(upload)
  const input = {
    operation: 'freeze-benchmark',
    projectId: project,
    datasetRunId: upload.id,
    name: 'Synthetic',
    scorer: 'exact-text-v1',
  }
  const original = structuredClone(f.training.get('A', upload.id))
  await assert.rejects(f.engine.prepare('A', input, signal(), null), (error) => {
    const blocked = cloudPreparationFailure(error).structured
    assert.equal(blocked.code, 'BENCHMARK_DATASET_FORMAT_REQUIRED')
    assert.equal(blocked.remoteWriteDispatched, false)
    assert.equal(blocked.recovery, undefined)
    assert.match(blocked.reason, /caseId.*prompt.*answer/)
    assert.doesNotMatch(blocked.reason, /转换|Alpaca/)
    return true
  })
  assert.deepEqual(f.training.get('A', upload.id), original)
  assert.equal(f.engine.list('A').length, 0)
  const untrusted = cloudPreparationFailure(
    Object.assign(Error('BENCHMARK_DATASET_FORMAT_REQUIRED'), {
      recovery: { arguments: { path: 'PRIVATE' } },
    }),
  )
  assert.equal(untrusted.structured.recovery, undefined)
  assert.doesNotMatch(JSON.stringify(untrusted), /PRIVATE/)
  await assert.rejects(f.engine.prepare('B', input, signal(), null), (error) => {
    assert.equal(cloudPreparationFailure(error).structured.recovery, undefined)
    return true
  })
  upload.dataset.format = 'benchmark-cases-v1'
  f.training.save(upload)
  for (const scorer of ['exact', 'exact_match', 'llm_judge', undefined]) {
    await assert.rejects(f.engine.prepare('A', { ...input, scorer }, signal(), null), (error) => {
      assert.match(error.message, /SCORER_(REQUIRED|NOT_AVAILABLE)/)
      assert.deepEqual(error.allowedScorers, ['exact-text-v1'])
      return true
    })
  }
  await assert.rejects(f.engine.prepare('B', input, signal(), null), /EXECUTION_NOT_FOUND/)
  assert.equal(
    f.calls.some((call) => call.method === 'POST'),
    false,
  )
  const prepared = await f.engine.prepare('A', input, signal(), null)
  assert.deepEqual(prepared.request.body, {
    name: 'Synthetic',
    dataset_version_id: dataset,
    scorer: 'exact-text-v1',
  })
  await assert.rejects(f.engine.prepare('A', input, signal(), null, true), /ORIGINAL_OPERATION/)
  const rejected = { ...prepared, phase: 'rejected' }
  f.engine.save(rejected)
  const next = await f.engine.prepare('A', input, signal(), null, true)
  assert.notEqual(next.id, prepared.id)
  const ready = await f.engine.execute('A', next.id, next.digest, signal())
  assert.equal(ready.remoteId, 'bmv_synthetic')
  assert.equal(ready.phase, 'ready')
  assert.equal((await f.engine.observe('A', ready.id, signal())).lastError, null)
  const catalog = await f.engine.prepare(
    'A',
    { operation: 'freeze-benchmark', projectId: project, catalogId: 'synthetic-catalog', name: 'Catalog' },
    signal(),
    null,
  )
  assert.equal(
    catalog.request.body.scorer,
    undefined,
    'Catalog source keeps its registered scorer without an override',
  )
  const query = await invoke('research', 'list_benchmark_catalog', { projectId: project }, async () => ({
    items: [],
    scorers: ['exact-text-v1', 'Bearer PRIVATE'],
    token: 'PRIVATE',
  }))
  assert.deepEqual(query.scorers, ['exact-text-v1'])
  assert.doesNotMatch(JSON.stringify(query), /PRIVATE/)
})

test('cloud preparation returns bounded blockers for invalid references and unresolved attempts without remote writes', async () => {
  const tool = cloudTools(async () => ({
    async prepare() {
      throw Object.assign(new Error('BENCHMARK_SCORER_NOT_AVAILABLE'), {
        allowedScorers: ['exact-text-v1'],
        token: 'PRIVATE',
      })
    },
  })).find((tool) => tool.name === 'posttrain_cloud_prepare')
  const context = {
    signal: signal(),
    session: { key: 'synthetic', lane: 'main' },
    wake: {
      async bind() {
        return { bindingId: 'synthetic' }
      },
    },
  }
  const blocked = await tool.execute(
    {
      request: {
        operation: 'freeze-benchmark',
        projectId: project,
        name: 'Synthetic',
        catalogId: 'synthetic',
      },
    },
    context,
  )
  assert.equal(blocked.isError, true)
  assert.equal(blocked.structured.code, 'BENCHMARK_SCORER_NOT_AVAILABLE')
  assert.equal(blocked.structured.remoteWriteDispatched, false)
  assert.deepEqual(blocked.structured.allowedScorers, ['exact-text-v1'])
  assert.doesNotMatch(JSON.stringify(blocked), /PRIVATE/)
  const { cloudPreparationFailure } = await import('../src/cloud/errors.ts')
  for (const [status, copy] of [
    [403, /权限/],
    [503, /稍后重试/],
  ]) {
    const result = cloudPreparationFailure({ code: 'UPSTREAM_HTTP_ERROR', status, message: 'PRIVATE' })
    assert.equal(result.structured.httpStatus, status)
    assert.match(result.structured.reason, copy)
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/)
  }
})

test('one session workbench consolidates legacy views and retries, serializes updates and keeps other tasks and sessions isolated', async () => {
  const { publishWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { executionSurface } = await import('../src/training/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const owned = store(),
    open = new Map(),
    calls = []
  const context = {
    signal: signal(),
    session: { key: 'unified-A', lane: 'main' },
    store: owned,
    tools: {
      async invoke(name, input) {
        calls.push({ name, input })
        if (name === 'ui_close') {
          const old = open.get(input.surfaceId)
          if (old) {
            assert.equal(old.revision, input.expectedRevision)
            open.delete(input.surfaceId)
          }
          return { content: [] }
        }
        assert.fail('Native workbench must never call ui_render/ui_update')
      },
    },
  }
  const scope = keyFor(context),
    f = fixture()
  const run = f.training.prepare(
    scope,
    {
      projectId: project,
      modelId: model,
      datasetId: dataset,
      modelName: 'Synthetic model',
      datasetName: 'Synthetic data',
      goal: 'SFT',
      planId: 'synthetic',
    },
    null,
  )
  run.phase = 'succeeded'
  f.training.save(run)
  const upload = f.training.prepareUpload(scope, {
    projectId: project,
    path: 'synthetic.json',
    name: 'Synthetic data',
    size: 10,
    sha256: 'a'.repeat(64),
    source: 'workspace',
  })
  upload.phase = 'ready'
  f.training.save(upload)
  const cloud = Array.from({ length: 9 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    scope,
    revision: 1,
    createdAt: `2026-12-05T00:00:0${index}Z`,
    updatedAt: `2026-12-05T00:00:0${index}Z`,
    phase: index < 3 ? 'rejected' : 'prepared',
    input: {
      operation: 'freeze-benchmark',
      projectId: project,
      datasetRunId: upload.id,
      name: 'Synthetic',
      scorer: `scorer-${index}`,
    },
    digest: 'a'.repeat(64),
    remoteId: null,
    observation: null,
    observedAt: null,
    lastError: null,
  }))
  for (const entry of [run, upload]) {
    const id = `legacy-${entry.id}`
    open.set(id, executionSurface(entry, id, 1))
    owned.set(`execution-ui:${entry.id}`, { id, revision: 1 })
  }
  for (const entry of cloud) {
    const id = `legacy-${entry.id}`
    open.set(id, cloudSurface(entry, id, 1))
    owned.set(`cloud-ui:${entry.id}`, { id, revision: 1 })
  }
  open.set('unrelated-view', { revision: 1, title: 'Other plugin' })
  const facts = { executions: [run, upload], cloud },
    before = JSON.stringify(facts)
  assert.equal(await publishWorkbench(context, facts), true)
  const handle = workbenchHandle(context),
    surface = readWorkbench(context).view
  assert.equal(open.size, 1)
  assert.equal(open.has('unrelated-view'), true)
  assert.equal(workbenchProjection(surface).data.flow.length, 3)
  const retry = workbenchProjection(surface).data.flow.find((step) => step.label === '评测集登记')
  assert.equal(retry.status, 'failed')
  assert.match(retry.description, /3 次执行，3 次失败，6 次待执行/)
  assert.match(retry.details, /第 1 次/)
  assert.match(retry.details, /第 9 次/)
  assert.equal(
    JSON.stringify(facts),
    before,
    'Combining and closing projections never mutates business facts',
  )
  const newer = {
    ...run,
    phase: 'running',
    revision: run.revision + 1,
    observation: { trainer_summary: { global_step: 3, last_loss: 0.7, trend: [{ step: 3, loss: 0.7 }] } },
  }
  await Promise.all([
    publishWorkbench(context, { executions: [newer] }),
    publishWorkbench(context, { cloud }),
  ])
  assert.equal(workbenchHandle(context).id, handle.id)
  assert.equal(open.size, 1)
  assert.ok(
    Object.values(readWorkbench(context).view.data).some((value) => value?.step === 3 && value?.loss === 0.7),
  )
  await publishWorkbench(context, { executions: [run] })
  assert.ok(
    Object.values(readWorkbench(context).view.data).some((value) => value?.step === 3),
    'A late old result cannot replace newer metrics',
  )
  const reloaded = { ...context, session: { ...context.session } }
  await publishWorkbench(reloaded)
  assert.equal(workbenchHandle(reloaded).id, handle.id)
  const other = { ...context, session: { key: 'unified-B', lane: 'main' } }
  await publishWorkbench(other, facts)
  assert.equal(workbenchHandle(other), undefined)
  const lane = { ...context, session: { ...context.session, lane: 'other' } }
  await publishWorkbench(lane, facts)
  assert.equal(workbenchHandle(lane), undefined)
  assert.ok(
    calls.every((call) => call.name === 'ui_close'),
    'Native publication only retires known legacy surfaces',
  )
  assert.equal(
    f.calls.some((call) => call.method === 'POST'),
    false,
  )
})

test('parallel training metrics remain separate and long history stays inside the native surface budget', async () => {
  const { publishWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const owned = store()
  let last
  const context = {
    signal: signal(),
    session: { key: 'parallel', lane: 'main' },
    store: owned,
    tools: {
      async invoke() {
        assert.fail('Native publication has no generic surface')
      },
    },
  }
  const f = fixture(),
    scope = keyFor(context)
  const base = f.training.prepare(
    scope,
    {
      projectId: project,
      modelId: model,
      datasetId: dataset,
      modelName: 'Model A',
      datasetName: 'Data A',
      goal: 'first',
    },
    null,
  )
  const other = f.training.prepare(scope, { ...base.spec, modelName: 'Model B', goal: 'second' }, null)
  for (const [record, loss] of [
    [base, 0.1],
    [other, 0.9],
  ]) {
    record.phase = 'running'
    record.observation = { trainer_summary: { global_step: 5, last_loss: loss, trend: [{ step: 5, loss }] } }
    f.training.save(record)
  }
  await publishWorkbench(context, { executions: [base, other] })
  last = {
    ...readWorkbench(context).view,
    id: workbenchHandle(context).id,
    revision: 1,
    title: '后训练工作台',
    placement: { inline: false, workbench: true, preferred: 'workbench' },
    actions: [],
  }
  assert.equal(new Set(workbenchProjection(last).data.flow.map((step) => step.label)).size, 2)
  assert.deepEqual(
    Object.values(workbenchProjection(last).data)
      .filter((value) => value && typeof value === 'object' && !Array.isArray(value) && 'loss' in value)
      .map((value) => value.loss)
      .sort(),
    [0.1, 0.9],
  )
  const history = Array.from({ length: 150 }, (_, i) => ({
    ...base,
    id: `old-${i}`,
    revision: 1,
    phase: 'succeeded',
    createdAt: `2025-${String(i).padStart(8, '0')}`,
    updatedAt: '2025-01-01T00:00:00Z',
  }))
  await publishWorkbench(context, { executions: history })
  // A draft refresh must stay read-only for existing history, even across scan pages.
  const written = []
  context.store = {
    ...owned,
    set(key, value) {
      if (key.startsWith('workbench-entry:')) written.push(value.id)
      owned.set(key, value)
    },
  }
  assert.equal(await publishWorkbench(context, { plan: { phase: 'checking' }, executions: [base] }), true)
  assert.equal(written.length, 0, 'Unchanged history must not consume the store write budget')
  const updated = {
    ...base,
    observation: { trainer_summary: { global_step: 6, last_loss: 0.05 } },
  }
  assert.equal(await publishWorkbench(context, { executions: [updated, other] }), true)
  assert.deepEqual(written, [`execution-${base.id}`])
  assert.ok(Object.values(readWorkbench(context).view.data).some((value) => value?.loss === 0.05))
  last = {
    ...readWorkbench(context).view,
    id: workbenchHandle(context).id,
    revision: 1,
    title: '后训练工作台',
    placement: { inline: false, workbench: true, preferred: 'workbench' },
    actions: [],
  }
  assert.ok(Buffer.byteLength(JSON.stringify(last)) <= 32768)
  assert.equal(validIntelligentSurface(last), true)
  assert.equal(workbenchProjection(last).data.flow.length, 32)
  assert.match(workbenchProjection(last).data.flow[0].label, /较早记录/)
  assert.equal(last.id, workbenchHandle(context).id)
})

test('native projection failure preserves business records; retry and reopen keep one panel identity', async () => {
  const { publishWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const owned = store(),
    broken = {
      ...owned,
      set() {
        throw Error('SYNTHETIC_STORE_FAILURE')
      },
    }
  const context = {
    signal: signal(),
    session: { key: 'publication-failure', lane: 'main' },
    store: broken,
    tools: {
      async invoke() {
        assert.fail('No generic render/update is allowed')
      },
    },
  }
  const f = fixture(),
    run = f.training.prepare(
      keyFor(context),
      {
        projectId: project,
        modelId: model,
        datasetId: dataset,
        modelName: 'Synthetic',
        datasetName: 'Data',
        goal: 'SFT',
      },
      null,
    )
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
  let available = 1,
    fail = false
  const f = fixture((path) => {
    if (path.endsWith('/model-quota')) return { available }
    if (path.endsWith('/model-downloads') || path.endsWith('/model-imports')) {
      if (fail) throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
      return { importId: job, state: 'queued' }
    }
    if (path.endsWith('/model-imports/' + job))
      return {
        importId: job,
        state: 'completed',
        model: {
          modelVersionId: model,
          manifestSha256: 'a'.repeat(64),
          manifestVersion: 'fixed',
          resolvedRevision: 'b'.repeat(40),
        },
      }
  })
  for (const url of [
    'https://other.invalid/model',
    'https://huggingface.co/a/b/blob/main/file',
    'https://user:password@huggingface.co/a/b',
    'https://modelscope.cn/models/a/b?token=x',
  ])
    await assert.rejects(
      f.engine.prepare('A', { operation: 'model-download', projectId: project, url }, signal(), null),
      /URL_INVALID/,
    )
  available = 0
  await assert.rejects(
    f.engine.prepare(
      'A',
      { operation: 'model-import', projectId: project, sourceRef: 'fixed' },
      signal(),
      null,
    ),
    /QUOTA/,
  )
  available = 1
  const p = await f.engine.prepare(
    'A',
    {
      operation: 'model-download',
      projectId: project,
      url: 'https://huggingface.co/synthetic/model',
      revision: 'b'.repeat(40),
    },
    signal(),
    null,
  )
  fail = true
  assert.equal((await f.engine.execute('A', p.id, p.digest, signal())).phase, 'unknown')
  await assert.rejects(f.engine.execute('A', p.id, p.digest, signal()), /RECONCILIATION/)
  fail = false
  assert.equal((await f.engine.execute('A', p.id, p.digest, signal(), true)).remoteId, job)
  const done = await f.engine.observe('A', p.id, signal())
  assert.equal(done.phase, 'completed')
  assert.equal(done.observation.model.modelVersionId, model)
  assert.deepEqual(
    f.calls.filter((x) => x.method === 'POST').map((x) => x.key),
    [p.id, p.id],
  )
  assert.throws(() => f.engine.get('B', p.id), /NOT_FOUND/)
})
test('public deployment validates startup/context/output/TTL, and leases stay eval-only until released', async () => {
  let released = false
  const f = fixture((path, init) => {
    if (path.endsWith('/serving-profiles'))
      return {
        items: [
          {
            site: 'synthetic',
            framework: 'vllm',
            resourceProfile: 'gpu-1x',
            startupProfile: 'fixed',
            maxTtlSec: 900,
            maxCompletionTokens: 512,
            startupParameters: { context_length: { minimum: 256, maximum: 2048 } },
          },
        ],
      }
    if (path.endsWith('/benchmark/leases') && init.method === 'POST')
      return { leaseId: job, status: 'active' }
    if (path.endsWith('/benchmark/leases/' + job)) {
      if (init.method === 'DELETE') return { acknowledged: true }
      return { leaseId: job, status: released ? 'released' : 'active', releaseRequested: true }
    }
  })
  await assert.rejects(
    f.engine.prepare(
      'A',
      { operation: 'model-release', projectId: project, modelVersionId: model },
      signal(),
      null,
    ),
    /ADMIN_PERMISSION/,
  )
  const input = { ...deployInput, startupProfile: 'fixed', contextLength: 1024, maxCompletionTokens: 256 }
  for (const change of [
    { contextLength: 4096 },
    { maxCompletionTokens: 1024 },
    { ttlSec: 1800 },
    { startupProfile: 'missing' },
  ])
    await assert.rejects(
      f.engine.prepare('A', { ...input, ...change }, signal(), null),
      /PROFILE_NOT_AVAILABLE/,
    )
  const p = await f.engine.prepare('A', input, signal(), null)
  assert.equal(p.request.body.ttl_sec, 900)
  assert.deepEqual(p.request.body.startup_parameters, { context_length: 1024 })
  assert.equal(p.request.body.max_completion_tokens, 256)
  const lease = await f.engine.prepare(
    'A',
    { operation: 'lease-acquire', projectId: project, profile: 'cpu-small', ttlSec: 120 },
    signal(),
    null,
  )
  assert.equal(lease.request.body.purpose, 'eval_run')
  assert.equal(lease.request.body.runId, lease.id)
  await f.engine.execute('A', lease.id, lease.digest, signal())
  const release = await f.engine.prepare(
    'A',
    { operation: 'lease-release', projectId: project, leaseRunId: lease.id },
    signal(),
    null,
  )
  assert.equal((await f.engine.execute('A', release.id, release.digest, signal())).phase, 'releasing')
  assert.equal((await f.engine.observe('A', release.id, signal())).phase, 'releasing')
  released = true
  assert.equal((await f.engine.observe('A', release.id, signal())).phase, 'released')
  const { done } = await import('../src/cloud/contracts.ts')
  assert.equal(done('completed'), true)
  assert.equal(
    cloudSurface({ ...p, phase: 'completed' }, 'synthetic-completed', 1).data.steps[1].status,
    'completed',
  )
  const pair = fixture((path, init) =>
    path.endsWith('/benchmark/leases') && init.method === 'POST'
      ? { leaseId: revision, status: 'active' }
      : undefined,
  )
  const firstLease = await pair.engine.prepare(
    'pair',
    { operation: 'lease-acquire', projectId: project, profile: 'cpu-small' },
    signal(),
    null,
  )
  await pair.engine.execute('pair', firstLease.id, firstLease.digest, signal())
  const secondLease = await pair.engine.prepare(
    'pair',
    { operation: 'lease-acquire', projectId: project, profile: 'cpu-small' },
    signal(),
    null,
    true,
  )
  assert.notEqual(
    secondLease.id,
    firstLease.id,
    'A/B can explicitly prepare another lease while the first known lease is active',
  )
  assert.equal(secondLease.phase, 'prepared')
  assert.equal(
    pair.calls.filter((c) => c.method === 'POST').length,
    1,
    'A second lease still needs its own native execution',
  )
})

test('own local benchmark freezes through public MCP without Eval, uses every case and checks session scope', async () => {
  const { registerSnapshot } = await import('../src/benchmarks/library.ts')
  const owned = store(),
    manifest = {
      schemaVersion: '1.0',
      benchmarkId: 'synthetic-local',
      name: 'Synthetic',
      evalMode: 'api_single_turn',
      defaultGrader: { type: 'exact_match', caseSensitive: true, normalizeWhitespace: true },
      casesFile: 'cases.jsonl',
    }
  const casesText =
    Array.from({ length: 950 }, (_, i) =>
      JSON.stringify({
        caseId: `c${i}`,
        input: { prompt: `Question ${i}` },
        reference: { expected: `Expected ${i}` },
      }),
    ).join('\n') + '\n'
  const saved = registerSnapshot(owned, 'A', { manifest, casesText }),
    localId = '99999999-9999-4999-8999-999999999999'
  owned.set(`eval-benchmark:A:${localId}`, {
    scope: 'A',
    registry: 'posttrain-local',
    phase: 'ready',
    snapshotDigest: saved.snapshotDigest,
    versionId: saved.versionId,
    caseCount: 950,
  })
  const managed = store(),
    sent = []
  const f = fixture((path, init) => {
    if (path.endsWith('/benchmark/catalog')) return { scorers: ['exact-text-v1'], items: [] }
    if (path.endsWith('/benchmark/benchmarks') && init.method === 'POST') {
      sent.push({ key: init.key, body: structuredClone(init.body) })
      if (sent.length === 1) throw new RequestError('WRITE_OUTCOME_UNKNOWN', 'unknown')
      return {
        benchmarkVersionId: revision,
        snapshotDigest: saved.snapshotDigest,
        runnerSpec: { adapter: 'synthetic' },
        state: 'ready',
      }
    }
    return undefined
  }, managed)
  const input = {
    operation: 'freeze-benchmark',
    projectId: project,
    name: 'Synthetic local freeze',
    localBenchmarkRunId: localId,
    scorer: 'exact-text-v1',
  }
  const localSource = { scope: 'A', runId: localId, snapshot: saved.snapshot }
  const prepared = await f.engine.prepare('A', input, signal(), null, false, localSource)
  assert.equal(prepared.request.body.cases.length, 950)
  assert.deepEqual(prepared.request.body.cases.at(-1), {
    caseId: 'c949',
    prompt: 'Question 949',
    answer: 'Expected 949',
  })
  assert.ok(f.calls.every((c) => (c.method ?? 'GET') === 'GET'))
  const persisted = managed.get(`cloud:${prepared.id}`)
  assert.equal(owned.get(`cloud:${prepared.id}`), undefined, 'tool and managed namespaces remain separate')
  assert.ok(Buffer.byteLength(JSON.stringify(persisted)) < 65536)
  assert.equal(persisted.request.body.cases, null)
  const restored = new CloudEngine(
    managed,
    async () => assert.fail('No network when restoring'),
    f.training,
    signal(),
  ).get('A', prepared.id)
  assert.equal(restored.request.body.cases.length, 950)
  assert.equal(restored.digest, prepared.digest)
  assert.deepEqual(restored.request, prepared.request)
  assert.equal((await f.engine.execute('A', prepared.id, prepared.digest, signal())).phase, 'unknown')
  await f.engine.execute('A', prepared.id, prepared.digest, signal(), true)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], sent[1])
  assert.equal(sent[0].body.cases.length, 950)
  const damaged = new CloudEngine(
    {
      ...managed,
      get: (key) => (key.endsWith(':0') ? undefined : managed.get(key)),
    },
    async () => assert.fail('A corrupt request must not reach the platform'),
    f.training,
    signal(),
  )
  await damaged.recover()
  await damaged.tick()
  assert.equal(damaged.list('A').find((r) => r.id === prepared.id).phase, 'ready')
  assert.throws(() => damaged.get('A', prepared.id), /SNAPSHOT_CORRUPT/)
  await assert.rejects(
    f.engine.prepare('B', input, signal(), null, false, localSource),
    /LOCAL_BENCHMARK_NOT_READY/,
  )
  await assert.rejects(
    f.engine.prepare('A', { ...input, catalogId: 'other' }, signal(), null),
    /ONE_BENCHMARK_SOURCE_REQUIRED/,
  )
})

test('new generation budgets and stops are policy-checked, frozen exactly and preserved through unknown recovery', async () => {
  let supported = true,
    budget = 8192,
    offline = true
  const route = (path, init) => {
    if (path.endsWith('/benchmark/catalog'))
      return {
        items: [
          {
            catalogId: 'synthetic-catalog',
            scorer: 'exact-text-v1',
            state: 'ready',
            generationPolicy: { maxCompletionTokens: budget, customStopSequencesSupported: supported },
          },
        ],
        scorers: ['exact-text-v1'],
      }
    if (path.includes('/benchmark/generation-defaults/')) {
      if (init.method === 'PATCH') return { acknowledged: true }
      return {
        scorer: 'exact-text-v1',
        maxCompletionTokens: budget,
        customStopSequencesSupported: supported,
        defaultStopSequences: ['END'],
      }
    }
    if (path.endsWith('/benchmark/benchmarks') && init.method === 'POST') {
      if (offline) throw new RequestError('WRITE_UNKNOWN', 'unknown')
      return { benchmarkId: 'bmv_new', state: 'ready' }
    }
  }
  const f = fixture(route)
  const base = {
    operation: 'freeze-benchmark',
    projectId: project,
    name: 'Generation settings',
    catalogId: 'synthetic-catalog',
    maxCompletionTokens: 8192,
    stopSequences: [],
  }
  const prepared = await f.engine.prepare('A', base, signal(), null)
  assert.equal(
    f.calls.some((c) => c.method === 'POST'),
    false,
  )
  assert.deepEqual(prepared.request.body, {
    name: base.name,
    catalogId: base.catalogId,
    maxCompletionTokens: 8192,
    stopSequences: [],
  })
  for (const stops of [['END', 'END'], [''], ['x'.repeat(65)], ['1', '2', '3', '4', '5']])
    await assert.rejects(
      f.engine.prepare('A', { ...base, stopSequences: stops }, signal(), null),
      /CLOUD_INPUT_INVALID/,
    )
  await assert.rejects(
    f.engine.prepare('A', { ...base, maxCompletionTokens: 262145 }, signal(), null),
    /CLOUD_INPUT_INVALID/,
  )
  supported = false
  await assert.rejects(
    f.engine.prepare('A', { ...base, name: 'Unsupported' }, signal(), null),
    /STOP_SEQUENCES/,
  )
  await assert.rejects(f.engine.execute('A', prepared.id, prepared.digest, signal()), /STOP_SEQUENCES/)
  assert.equal(
    f.calls.some((c) => c.method === 'POST'),
    false,
  )
  supported = true
  budget = 1024
  await assert.rejects(f.engine.execute('A', prepared.id, prepared.digest, signal()), /BUDGET_NOT_AVAILABLE/)
  budget = 8192
  assert.equal((await f.engine.execute('A', prepared.id, prepared.digest, signal())).phase, 'unknown')
  offline = false
  const recovered = fixture(route, f.store)
  assert.equal(
    (await recovered.engine.execute('A', prepared.id, prepared.digest, signal(), true)).phase,
    'ready',
  )
  const writes = [...f.calls, ...recovered.calls].filter((c) => c.method === 'POST')
  assert.deepEqual(
    writes.map((c) => c.key),
    [prepared.id, prepared.id],
  )
  assert.deepEqual(writes[0].body, writes[1].body)
  const withStop = await f.engine.prepare(
    'A',
    { ...base, name: 'Explicit stop', stopSequences: ['END'] },
    signal(),
    null,
  )
  assert.deepEqual(withStop.request.body.stopSequences, ['END'])
  assert.notEqual(withStop.digest, prepared.digest)
  const inherited = await f.engine.prepare(
    'A',
    { operation: 'freeze-benchmark', projectId: project, name: 'Inherited', catalogId: 'synthetic-catalog' },
    signal(),
    null,
  )
  assert.equal(Object.hasOwn(inherited.request.body, 'stopSequences'), false)
  await assert.rejects(
    f.engine.prepare(
      'A',
      {
        operation: 'benchmark-default',
        projectId: project,
        scorer: 'exact-text-v1',
        maxCompletionTokens: 8192,
      },
      signal(),
      null,
    ),
    /ADMIN_PERMISSION/,
  )
  const admin = fixture((path, init) =>
    path === '/v1/projects' ? { items: [{ projectId: project, role: 'owner' }] } : route(path, init),
  )
  const configured = await admin.engine.prepare(
    'A',
    {
      operation: 'benchmark-default',
      projectId: project,
      scorer: 'exact-text-v1',
      maxCompletionTokens: 8192,
    },
    signal(),
    null,
  )
  assert.deepEqual(configured.request.body, { maxCompletionTokens: 8192 })
  const reset = await admin.engine.prepare(
    'A',
    {
      operation: 'benchmark-default',
      projectId: project,
      scorer: 'exact-text-v1',
      maxCompletionTokens: null,
    },
    signal(),
    null,
  )
  assert.deepEqual(reset.request.body, { maxCompletionTokens: null })
  assert.equal(
    admin.calls.some((c) => c.method === 'PATCH'),
    false,
  )
  const read = await invoke(
    'research',
    'read_benchmark_generation_default',
    { projectId: project, scorer: 'exact-text-v1' },
    async (path) => {
      assert.ok(path.endsWith('/exact-text-v1'))
      return {
        maxCompletionTokens: 8192,
        customStopSequencesSupported: true,
        defaultStopSequences: ['END'],
        token: 'PRIVATE',
      }
    },
  )
  assert.equal(read.maxCompletionTokens, 8192)
  assert.deepEqual(read.defaultStopSequences, ['END'])
  assert.doesNotMatch(JSON.stringify(read), /PRIVATE/)
  const catalog = await invoke('research', 'list_benchmark_catalog', { projectId: project }, async () =>
    route('/benchmark/catalog', {}),
  )
  assert.equal(catalog.items[0].generationPolicy.customStopSequencesSupported, true)
})

test('multi-GPU and on-demand inference use project-advertised profiles, retain frozen resources and never imply training readiness', async () => {
  let resource = 'gpu-2x',
    available = true
  const f = fixture((path, init) => {
    if (path.includes('/models?')) return { items: [] }
    if (path.includes('/base-models?')) {
      assert.match(path, /availability=deployable/)
      return { items: [{ id: model, ready_at: null, trainable: false, archive_state: 'registered' }] }
    }
    if (path.endsWith('/serving-profiles'))
      return {
        items: available
          ? [
              {
                site: 'synthetic',
                framework: 'vllm',
                resourceProfile: resource,
                startupProfile: 'multi',
                gpuCount: Number(resource[4]),
                maxTtlSec: 900,
                maxCompletionTokens: 8192,
              },
            ]
          : [],
      }
    if (path.endsWith('/deployments') && init.method === 'POST')
      return { deploymentId: deployment, state: 'queued' }
  })
  for (const profile of ['gpu-2x', 'gpu-4x', 'gpu-8x']) {
    resource = profile
    const prepared = await f.engine.prepare(
      'A',
      {
        ...deployInput,
        resourceProfile: profile,
        startupProfile: 'multi',
        ttlSec: 900,
        maxCompletionTokens: 4096,
      },
      signal(),
      null,
    )
    assert.equal(prepared.request.body.resource_profile, profile)
    assert.equal(prepared.modelVersionId, model)
    available = false
    await assert.rejects(
      f.engine.execute('A', prepared.id, prepared.digest, signal()),
      /SERVING_PROFILES_UNAVAILABLE/,
    )
    assert.equal(f.calls.filter((c) => c.method === 'POST').length, 0)
    available = true
  }
  resource = 'gpu-2x'
  const frozen = f.engine.list('A').find((r) => r.input.resourceProfile === 'gpu-2x')
  await f.engine.execute('A', frozen.id, frozen.digest, signal())
  assert.equal(f.calls.find((c) => c.method === 'POST').body.resource_profile, 'gpu-2x')
  await assert.rejects(
    f.engine.prepare('A', { ...deployInput, resourceProfile: 'gpu-8x' }, signal(), null),
    /SERVING_PROFILE_NOT_AVAILABLE/,
  )
  await assert.rejects(
    f.engine.prepare('A', { ...deployInput, resourceProfile: 'gpu-16x' }, signal(), null),
    /CLOUD_INPUT_INVALID/,
  )
  const result = await invoke('research', 'read_serving_profiles', { projectId: project }, async () => ({
    items: [
      {
        site: 'synthetic',
        resourceProfile: 'gpu-2x',
        gpuCount: 2,
        allocationMode: 'per_gpu',
        maxCompletionTokens: 8192,
        startupParameters: { context_length: { minimum: 256, maximum: 4096 } },
        token: 'PRIVATE',
      },
    ],
  }))
  assert.equal(result.items[0].allocationMode, 'per_gpu')
  assert.equal(result.items[0].gpuCount, 2)
  assert.equal(result.items[0].maxCompletionTokens, 8192)
  assert.equal(result.items[0].startupParameters.context_length.maximum, 4096)
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/)
})

test('URL benchmarks preserve one import across unknown replies, readiness, source archive and isolated retries', async () => {
  const importId = job,
    bmv = 'bmv_url_fixed',
    input = {
      operation: 'freeze-benchmark',
      projectId: project,
      name: 'Public benchmark',
      sourceUrl: 'https://github.com/example/data/blob/fixed/test.jsonl',
      sourceFormat: 'benchmark-cases-v1',
      sourceSha256: 'a'.repeat(64),
      scorer: 'exact-text-v1',
    }
  let phase = 'downloading',
    archive = 'queued',
    lose = true,
    retryLost = true,
    mismatch = false,
    denied = false
  const imported = () => ({
    projectId: project,
    importId: mismatch ? model : importId,
    state: phase,
    phase,
    sourceHost: 'github.com',
    sourceFormat: 'benchmark-cases-v1',
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-10T00:00:02Z',
    statusUrl: 'https://attacker.invalid/?token=PRIVATE',
    progress: { downloadedBytes: 50, totalBytes: 100, observedAt: '2026-12-10T00:00:02Z' },
    archive: { state: archive, url: 'https://attacker.invalid/private' },
    ...(phase === 'ready'
      ? {
          benchmark: {
            projectId: project,
            benchmarkVersionId: bmv,
            snapshotDigest: 'a'.repeat(64),
            caseCount: 4,
            runnerSpec: { secret: 'PRIVATE' },
          },
        }
      : {}),
  })
  const f = fixture((path, init) => {
    if (path === '/v1/projects' && denied) return { items: [] }
    if (path.endsWith('/benchmark/catalog')) return { items: [], scorers: ['exact-text-v1'] }
    if (path.endsWith('/benchmark/benchmarks') && init.method === 'POST') {
      if (lose) {
        lose = false
        throw new RequestError('TIMEOUT', 'unknown')
      }
      return imported()
    }
    if (path.endsWith(`/benchmark/imports/${importId}`)) return imported()
    if (path.endsWith(`/benchmark/imports/${importId}/retry-archive`)) {
      archive = 'retrying'
      if (retryLost) {
        retryLost = false
        throw new RequestError('TIMEOUT', 'unknown')
      }
      return imported()
    }
  })
  const r = await f.engine.prepare('A', input, signal(), null)
  assert.equal(
    f.calls.some((c) => c.method === 'POST'),
    false,
    'Preparing never downloads or dispatches the import',
  )
  for (const url of [
    'http://example.com/file',
    'https://localhost/file',
    'https://127.0.0.1/file',
    'https://10.1.1.1/file',
    'https://[::1]/file',
    'https://user:secret@example.com/file',
    'https://example.com/file?token=PRIVATE',
  ])
    await assert.rejects(f.engine.prepare('A', { ...input, sourceUrl: url }, signal(), null), /URL_INVALID/)
  await assert.rejects(
    f.engine.prepare('A', { ...input, catalogId: 'also' }, signal(), null),
    /ONE_BENCHMARK_SOURCE/,
  )
  assert.equal((await f.engine.prepare('A', input, signal(), null)).id, r.id)
  await f.engine.execute('A', r.id, r.digest, signal())
  assert.equal(f.engine.get('A', r.id).phase, 'unknown')
  const accepted = await f.engine.execute('A', r.id, r.digest, signal(), true)
  assert.equal(accepted.benchmarkImportId, importId)
  assert.equal(accepted.phase, 'downloading')
  const posts = f.calls.filter((c) => c.path.endsWith('/benchmark/benchmarks') && c.method === 'POST')
  assert.equal(posts[0].key, posts[1].key)
  assert.deepEqual(posts[0].body, posts[1].body)
  assert.ok(!JSON.stringify(accepted.observation).includes('PRIVATE'))
  assert.ok(!JSON.stringify(accepted.observation).includes('attacker'))
  phase = 'ready'
  archive = 'archiving'
  const ready = await f.engine.observe('A', r.id, signal())
  assert.equal(ready.phase, 'ready')
  assert.equal(ready.remoteId, bmv)
  assert.equal(ready.benchmarkImportId, importId)
  assert.equal(
    ready.observation.archive.state,
    'archiving',
    'A usable benchmark does not wait for COS archival',
  )
  // Fresh engine restores the original read path, never starts another URL import.
  const restored = new CloudEngine(f.store, f.engine.api, f.training, signal())
  archive = 'failed'
  const archived = await restored.observe('A', r.id, signal())
  assert.equal(archived.phase, 'ready')
  assert.equal(archived.observation.archive.state, 'failed')
  const retry = await restored.prepare(
    'A',
    { operation: 'benchmark-archive-retry', projectId: project, importId },
    signal(),
    null,
  )
  await restored.execute('A', retry.id, retry.digest, signal())
  assert.equal(restored.get('A', retry.id).phase, 'unknown')
  const before = f.calls.filter((c) => c.method === 'POST').length
  const reconciled = await restored.execute('A', retry.id, retry.digest, signal(), true)
  assert.equal(reconciled.phase, 'running')
  assert.equal(
    f.calls.filter((c) => c.method === 'POST').length,
    before,
    'A lost archive retry response is reconciled by GET only',
  )
  archive = 'archived'
  await restored.observe('A', retry.id, signal())
  assert.equal(restored.get('A', retry.id).phase, 'succeeded')
  mismatch = true
  await restored.observe('A', r.id, signal())
  assert.equal(restored.get('A', r.id).lastError, 'UPSTREAM_IMPORT_MISMATCH')
  assert.equal(
    restored.get('A', r.id).observation.archive.state,
    'failed',
    'A mismatched response never replaces the saved evidence',
  )
  await assert.rejects(restored.execute('B', r.id, r.digest, signal()), /NOT_FOUND/)
  denied = true
  await assert.rejects(restored.prepare('A', { ...input, name: 'Other' }, signal(), null), /PERMISSION/)
  assert.ok(
    f.calls.every((c) => !c.path.startsWith('https:')),
    'Only the platform fetches user-supplied source URLs',
  )
  const flat = fixture((path, init) =>
    path.endsWith('/benchmark/catalog')
      ? { items: [], scorers: ['exact-text-v1'] }
      : path.endsWith('/benchmark/benchmarks') && init.method === 'POST'
        ? { benchmarkVersionId: bmv, snapshotDigest: 'a'.repeat(64), caseCount: 4 }
        : undefined,
  )
  const flatRun = await flat.engine.prepare('A', input, signal(), null),
    flatReady = await flat.engine.execute('A', flatRun.id, flatRun.digest, signal())
  assert.equal(flatReady.phase, 'ready')
  assert.equal(flatReady.remoteId, bmv, 'The 200 union may return a settled frozen version directly')
})

test('1.4.50 compute catalogs preserve null capacity, prices and server pagination', async () => {
  const price = {
    site: 'synthetic',
    gpuModel: 'A100',
    gpuCount: 1,
    currency: 'CNY',
    perGpuHour: '1.2500',
    perHour: '1.2500',
  }
  const pools = await invoke('research', 'list_resource_pools', { projectId: project }, async () => ({
    projectId: project,
    items: [
      {
        poolId: 'p',
        status: 'observation_incomplete',
        freshness: 'stale',
        capacity: { gpuTotal: 4, gpuAvailable: null },
        queue: { queuedCount: 0, maxQueueDepth: 30, estimateRangeSeconds: [0, 30], token: 'PRIVATE_HOST' },
        prices: [price],
        hostname: 'PRIVATE_HOST',
        nodeIp: '10.0.0.1',
      },
    ],
  }))
  assert.equal(pools.items[0].capacity.gpuAvailable, null)
  assert.deepEqual(pools.items[0].queue, { queuedCount: 0, maxQueueDepth: 30, estimateRangeSeconds: [0, 30] })
  const queue = {
    queueDepth: 7,
    position: 4,
    jobsAhead: 3,
    waitSeconds: 42,
    estimateRangeSeconds: [168, 336],
    maxQueueWaitSeconds: 1800,
  }
  const { projection } = await import('../src/cloud/contracts.ts')
  const { jobObservation } = await import('../src/training/contracts.ts')
  assert.deepEqual(projection({ queue: { ...queue, privateKey: 'x' } }).queue, queue)
  assert.deepEqual(jobObservation({ id: job, state: 'pending', phase: 'pending', queue }).queue, queue)
  assert.equal(
    projection({ queue: { estimateRangeSeconds: [90, 2] } }).queue?.estimateRangeSeconds,
    undefined,
  )
  assert.equal(pools.items[0].prices[0].perGpuHour, '1.2500')
  assert.doesNotMatch(JSON.stringify(pools), /PRIVATE_HOST|10.0.0.1/)
  const args = { projectId: project, kind: 'training', offset: 10, limit: 10 }
  const page = await invoke('research', 'list_workloads', args, async (path) => {
    assert.match(path, /offset=10/)
    return {
      projectId: project,
      offset: 10,
      nextOffset: 20,
      summary: { total: 35 },
      items: [
        { workloadId: job, kind: 'training', state: 'queued', queue, gpuIds: ['GPU-synthetic'], price },
      ],
    }
  })
  assert.deepEqual(page.items[0].queue, queue)
  assert.equal(page.summary.total, 35)
  assert.equal(page.nextOffset, 20)
  assert.deepEqual(page.items[0].gpuIds, ['GPU-synthetic'])
  await assert.rejects(
    invoke('research', 'list_workloads', args, async () => ({
      projectId: project,
      items: [],
      nextOffset: 10,
    })),
    /UPSTREAM_PAGE_INVALID/,
  )
  await assert.rejects(
    invoke('research', 'list_resource_pools', { projectId: project }, async () => ({
      projectId: model,
      items: [],
    })),
    /UPSTREAM_PROJECT_MISMATCH/,
  )
  const lease = await mcpArguments(
    `/v1/projects/${project}/benchmark/leases?unboundOnly=true&offset=0&limit=10`,
  )
  assert.equal(lease.args.query.unboundOnly, true)
  assert.equal(lease.name, 'agh.listProjectLeases')
})
test('1.4.50 deployment selectors and independent stop overrides freeze correctly', async () => {
  const f = fixture((path) => {
    if (path === '/v1/projects') return { items: [{ projectId: project, role: 'admin' }] }
    if (path.endsWith('/serving-profiles'))
      return {
        items: [
          {
            site: 'synthetic',
            gpuModel: 'NVIDIA A100',
            gpuCount: 2,
            resourceProfile: 'gpu-2x',
            maxTtlSec: 1800,
          },
        ],
      }
    if (path.includes('/generation-defaults/'))
      return { maxCompletionTokens: 262144, customStopSequencesSupported: true }
  })
  const r = await f.engine.prepare(
    'A',
    { operation: 'deployment', projectId: project, modelVersionId: model, gpuModel: 'A100', gpuCount: 2 },
    signal(),
    null,
  )
  assert.equal(r.request.body.gpu_model, 'A100')
  assert.equal(r.request.body.gpu_count, 2)
  for (const input of [
    { gpuCount: 0, gpuModel: 'A100' },
    { resourceProfile: 'cpu-small', gpuModel: 'A100' },
    { gpuCount: 2, resourceProfile: 'gpu-1x' },
  ])
    await assert.rejects(
      f.engine.prepare(
        'A',
        { operation: 'deployment', projectId: project, modelVersionId: model, ...input },
        signal(),
        null,
      ),
      /invalid_gpu_model|GPU_COUNT_PROFILE_CONFLICT/,
    )
  const stops = await f.engine.prepare(
    'A',
    { operation: 'benchmark-default', projectId: project, scorer: 'exact-text-v1', stopSequences: [] },
    signal(),
    null,
  )
  assert.deepEqual(stops.request.body, { stopSequences: [] })
  const budget = await f.engine.prepare(
    'A',
    {
      operation: 'benchmark-default',
      projectId: project,
      scorer: 'exact-text-v1',
      maxCompletionTokens: 262144,
    },
    signal(),
    null,
  )
  assert.deepEqual(budget.request.body, { maxCompletionTokens: 262144 })
})
