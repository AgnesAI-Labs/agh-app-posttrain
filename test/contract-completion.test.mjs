import { createPlanTool } from '../src/planning/tool.ts'
import { trainingTools } from '../src/training/tools.ts'
import { bindingKey } from '../src/planning/state.ts'
import { invokeOperation } from '../src/operations/context.ts'
import { consoleActor } from '../src/operations/console.ts'
import { checkServiceDef } from '@agnes/extension-api'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspectJsonData } from '@agnes/protocol'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { cloudTools } from '../src/cloud/tools.ts'
import { uiServices } from '../src/ui/actions.ts'
import { workspaceState } from '../src/operations/workspace.ts'
import { CloudEngine } from '../src/cloud/engine.ts'
import { TrainingEngine } from '../src/training/engine.ts'
import { ReceiptVault } from '../src/auth/receipts.ts'
import { tokenRest } from '../src/auth/token-rest.ts'
import { compareEvaluations, experimentServices, experimentTools } from '../src/experiments.ts'
import { pollDelay, releaseConfirmed } from '../src/contracts/evidence.ts'
import { administrationQuery } from '../src/queries/administration.ts'
import { mcpArguments } from '../src/adapters/public-mcp.ts'
const P = '11111111-1111-4111-8111-111111111111',
  M = '22222222-2222-4222-8222-222222222222',
  J = '33333333-3333-4333-8333-333333333333',
  D = '44444444-4444-4444-8444-444444444444',
  B = '55555555-5555-4555-8555-555555555555',
  C = '66666666-6666-4666-8666-666666666666',
  S = 'a'.repeat(64)
const signal = () => new AbortController().signal
function store() {
  const map = new Map()
  return {
    map,
    get: (k) => structuredClone(map.get(k)),
    set: (k, v) => map.set(k, structuredClone(v)),
    delete: (k) => map.delete(k),
    transaction: (f) => f(),
    scan: ({ prefix, limit = 128, cursor }) => {
      const a = [...map].filter(([k]) => k.startsWith(prefix) && (!cursor || k > cursor)).sort()
      return {
        rows: a.slice(0, limit).map(([key, value]) => ({ key, value: structuredClone(value) })),
        ...(a.length > limit ? { nextCursor: a[limit - 1][0] } : {}),
      }
    },
  }
}
test('console training checks the selected draft and freezes only that revision without submitting', async () => {
  const domain = store(),
    scope = 'synthetic-console',
    taskId = randomUUID()
  const context = {
    actor: { id: 'synthetic', role: 'owner' },
    source: 'client-web',
    store: domain,
    signal: signal(),
  }
  domain.set('console-space:' + C, { id: C, scope, owner: consoleActor(context) })
  const engine = new TrainingEngine(
    domain,
    async () => assert.fail('Unexpected remote request'),
    context.signal,
  )
  const reads = {
    check_connection: { remoteHealth: 'reachable', subject: S },
    list_projects: { items: [{ projectId: P, name: 'P', role: 'owner' }] },
    list_project_models: { items: [{ id: M, name: 'M', ready_at: '2026-01-01T00:00:00Z' }] },
    list_datasets: { items: [{ id: D, name: 'D', state: 'ready', can_train: true }] },
    read_training_inputs: { datasets: [D], models: [M] },
    list_training_recipes: {
      items: [{ recipeId: 'sft-lora-v1', trainingObjective: 'sft', updateMethod: 'lora' }],
    },
  }
  engine.client = {
    projects: { list: async () => reads.list_projects },
    datasets: { list: async () => reads.list_datasets },
    training: {
      inputs: async () => reads.read_training_inputs,
      recipes: async () => reads.list_training_recipes,
    },
    models: { list: async () => reads.list_project_models },
  }
  const runtime = { uiStore: store(), training: engine, auth: { require: () => ({ epoch: 'epoch' }) } }
  const defs = uiServices(
    async () => runtime,
    [createPlanTool(undefined, async () => 'epoch'), ...trainingTools(async () => engine)],
    (t) => ({
      store: domain,
      operationScope: t.scope,
      workbenchTaskId: t.taskId,
      signal: context.signal,
      origin: 'visual',
      tools: {
        invoke: async (name, { query }) => {
          assert.equal(name, 'posttrain_project_read')
          return { structured: reads[query] }
        },
      },
    }),
  )
  const service = defs.find((d) => d.name === 'posttrain.console.training')
  assert.equal(checkServiceDef(service).ok, true)
  const args = {
    action: 'start',
    projectId: P,
    modelId: M,
    datasetId: D,
    goal: 'train',
    successCriteria: 'review',
    recipeId: 'sft-lora-v1',
    trainingObjective: 'sft',
    updateMethod: 'lora',
  }
  const validate = { action: 'validate', workspaceId: C, taskId, expectedRevision: 0, save: true, args }
  const call = (input) => service.handler(input, { ...context, admission: { operationId: randomUUID() } })
  assert.equal((await call({ ...validate, workspaceId: J })).error, 'CONSOLE_ACCESS_DENIED')
  assert.equal((await call({ ...validate, args: { ...args, action: 'confirm' } })).error, 'UI_INPUT_INVALID')
  const checked = await call(validate)
  assert.equal(checked.plan?.phase, 'draft-ready', JSON.stringify(checked))
  const prepare = {
    action: 'prepare',
    workspaceId: C,
    taskId,
    args,
    expectedRevision: checked.task.revision,
    planId: checked.plan.id,
    planRevision: checked.plan.revision,
  }
  assert.equal(
    (await call({ ...prepare, planRevision: prepare.planRevision + 1 })).error,
    'TRAINING_CONFIGURATION_CHANGED',
  )
  assert.equal(
    (await call({ ...prepare, args: { ...args, modelId: B } })).error,
    'TRAINING_CONFIGURATION_CHANGED',
  )
  assert.equal((await call(validate)).error, 'UI_REVISION_CONFLICT')
  assert.deepEqual(engine.list(scope), [])
  reads.list_datasets.items[0].can_train = false
  const refused = await call(prepare)
  assert.equal(refused.result.isError, true)
  assert.deepEqual(engine.list(scope), [])
  reads.list_datasets.items[0].can_train = true
  const retry = await call({ ...validate, save: false, expectedRevision: refused.task.revision })
  const frozen = await call({
    ...prepare,
    expectedRevision: retry.task.revision,
    planRevision: retry.plan.revision,
  })
  assert.equal(frozen.task?.canExecute, true, JSON.stringify(frozen))
  assert.equal(frozen.task.run.runId, frozen.result.structured.id)
  assert.equal(frozen.task.run.specDigest, frozen.result.structured.digest)
  assert.equal(frozen.result.structured.spec.planId, checked.plan.id)
  assert.equal((await call(prepare)).error, 'UI_REVISION_CONFLICT')
  assert.deepEqual(
    engine.list(scope).map((r) => r.phase),
    ['prepared'],
  )
  assert.equal(defs.find((d) => d.name === 'posttrain.ui.execute').effectPolicy.requiresApproval, 'always')
})

test('new administrative operations freeze closed paths and bodies; refusal and native execution stay separate', async () => {
  const owned = store(),
    calls = [],
    vault = new ReceiptVault()
  let role = 'owner'
  const api = async (path, init = {}) => {
    calls.push({ path, ...init })
    if (!init.method || init.method === 'GET') {
      if (path === '/v1/projects') return { items: [{ projectId: P, role }] }
      if (path === '/v1/project-invitations') return { items: [{ projectId: P }] }
      return {
        download_url: 'https://synthetic.myqcloud.com/artifact?sign=private',
        expires_at: new Date(Date.now() + 60000).toISOString(),
      }
    }
    return {
      projectId: P,
      tokenId: B,
      token: 'synthetic-issued-secret',
      projectToken: { token: 'synthetic-issued-secret', tokenId: B },
      acknowledged: true,
      desiredShards: 2,
    }
  }
  const train = new TrainingEngine(owned, api, signal()),
    engine = new CloudEngine(
      owned,
      api,
      train,
      signal(),
      () => {},
      undefined,
      mcpArguments,
      () => true,
      (scope, op, raw) => vault.capture(scope, 'epoch', op, raw),
    )
  await assert.rejects(
    engine.prepare('scope', { operation: 'token-issue', name: 'Synthetic', projectId: P }, signal(), null),
    /RETIRED/,
  )
  const rows = [
    ['project-create', { name: 'Synthetic' }],
    ['member-invite', { subject: S, role: 'viewer' }],
    ['member-role', { subject: S, role: 'editor' }],
    ['member-remove', { subject: S }],
    ['invitation-answer', { accept: true }],
    ['token-revoke', { tokenId: B }],
    ['artifact-download', { jobId: J, artifactId: 'manifest' }],
    ['artifact-sign', { modelVersionId: M, artifactId: 'manifest' }],
    ['evaluation-scale', { cloudJobId: C, desiredShards: 2 }],
    ['evaluation-cancel', { cloudJobId: C }],
    ['training-cancel', { jobId: J }],
  ]
  for (const [operation, args] of rows) {
    const input = { operation, ...(operation === 'project-create' ? {} : { projectId: P }), ...args },
      count = calls.filter((c) => c.method && c.method !== 'GET').length,
      r = await engine.prepare('scope', input, signal(), null)
    assert.equal(r.phase, 'prepared')
    assert.equal(calls.filter((c) => c.method && c.method !== 'GET').length, count)
    await assert.rejects(engine.execute('other', r.id, r.digest, signal()), /NOT_FOUND/)
    await assert.rejects(engine.execute('scope', r.id, 'f'.repeat(64), signal()), /SPEC_CHANGED/)
    const executed = await engine.execute('scope', r.id, r.digest, signal())
    assert.equal(executed.phase, operation.endsWith('-cancel') ? 'cancelling' : 'succeeded')
    assert.ok(!JSON.stringify([...owned.map]).includes('synthetic-issued-secret'))
    assert.ok(!JSON.stringify([...owned.map]).includes('sign=private'))
    if (['project-create', 'artifact-download', 'artifact-sign'].includes(operation))
      assert.ok(executed.observation.receiptRef)
  }
  role = 'editor'
  await assert.rejects(
    engine.prepare('scope', { operation: 'member-remove', projectId: P, subject: S }, signal(), null),
    /ADMIN_PERMISSION/,
  )
})
test('a dismissed artifact request can be reselected, freshly approved and downloaded without a draft save', async () => {
  const domain = store(),
    vault = new ReceiptVault(),
    scope = 'artifact-test',
    downloads = []
  const api = async (path) => {
    if (path === '/v1/projects') return { items: [{ projectId: P, role: 'owner' }] }
    downloads.push(path)
    return {
      download_url: 'https://synthetic.myqcloud.com/config.json',
      expires_at: new Date(Date.now() + 60000).toISOString(),
    }
  }
  const engine = new CloudEngine(
    domain,
    api,
    new TrainingEngine(domain, api, signal()),
    signal(),
    () => {},
    undefined,
    mcpArguments,
    () => true,
    (key, op, raw) => vault.capture(key, 'epoch', op, raw),
  )
  const runtime = { uiStore: store(), cloud: engine, auth: { require: () => ({ epoch: 'epoch' }) } }
  const context = {
    actor: { id: 'synthetic', role: 'owner' },
    source: 'client-web',
    store: domain,
    signal: signal(),
  }
  domain.set('console-space:' + C, { id: C, scope, owner: consoleActor(context) })
  const defs = uiServices(
    async () => runtime,
    cloudTools(
      async () => engine,
      async () => false,
    ),
    (t, c) => ({
      store: domain,
      operationScope: t.scope,
      workbenchTaskId: t.taskId,
      signal: c.signal,
      origin: 'visual',
      approval: c.admission?.approval,
    }),
  )
  const service = (name) => defs.find((d) => d.name === name)
  for (const request of [
    { operation: 'artifact-sign', projectId: P, modelVersionId: M, artifactId: 'config.json' },
    { operation: 'artifact-download', projectId: P, jobId: J, artifactId: 'config.json' },
  ]) {
    const initial = downloads.length
    const dismissed = await engine.prepare(scope, request, signal(), null, true)
    const taskId = crypto.randomUUID()
    const bind = (tool, args, expectedRevision) =>
      service('posttrain.console.bind').handler(
        {
          workspaceId: C,
          operationId: crypto.randomUUID(),
          taskId,
          expectedRevision,
          tool,
          args,
          action: 'invoke',
        },
        { ...context, admission: { operationId: crypto.randomUUID() } },
      )
    const local = await bind('posttrain_cloud_prepare', { request, newAttempt: true }, 0)
    assert.equal(local.service, 'posttrain.ui.local')
    const result = await service(local.service).handler(
      { ticketId: local.ticketId },
      { ...context, admission: { operationId: local.operationId } },
    )
    assert.equal(result.result?.structured?.runId, dismissed.id)
    const task = workspaceState({
      store: domain,
      operationScope: scope,
      workbenchTaskId: taskId,
    }).selectedTask
    assert.ok(task.canExecute)
    const ticket = await bind(
      'posttrain_cloud_execute',
      { runId: task.run.runId, specDigest: task.run.specDigest },
      task.revision,
    )
    const execute = service(ticket.service),
      input = { ticketId: ticket.ticketId },
      prepared = await execute.prepare(input, context)
    assert.ok(prepared.presentation.reviewFields.some((field) => field.value === request.artifactId))
    assert.ok(
      prepared.presentation.reviewFields.some(
        (field) => field.value === (request.modelVersionId ?? request.jobId),
      ),
    )
    await assert.rejects(
      execute.handler(input, { ...context, admission: { operationId: ticket.operationId, prepared } }),
      /NATIVE_APPROVAL/,
    )
    assert.equal(downloads.length, initial)
    const approved = {
      ...context,
      admission: { operationId: ticket.operationId, prepared, approval: { requestId: 'native' } },
    }
    const delivered = await execute.handler(input, approved)
    assert.ok(delivered.result.structured.observation.receiptRef)
    const replay = await execute.handler(input, approved)
    assert.equal(
      replay.result.structured.observation.receiptRef,
      delivered.result.structured.observation.receiptRef,
    )
    assert.equal(downloads.length, initial + 1)
    assert.notEqual((await engine.prepare(scope, request, signal(), null, true)).id, dismissed.id)
  }
})
test('REST-only credential management uses the fixed origin and correct bearer/key, never arbitrary routes', async () => {
  const calls = [],
    fetcher = async (url, init) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ tokenId: B, name: 'synthetic', token: 'synthetic-new' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  await assert.rejects(
    tokenRest(
      'synthetic-login',
      `/v1/projects/${P}/tokens`,
      { method: 'POST', key: 'fixed-key', body: { name: 'synthetic' } },
      fetcher,
    ),
    /TOKEN_ROUTE_REFUSED/,
  )
  await tokenRest(
    'synthetic-login',
    `/v1/projects/${P}/tokens/${B}`,
    { method: 'DELETE', key: 'fixed-key' },
    fetcher,
  )
  assert.equal(calls[0].url, `https://aicloud.agnes-ai.cn/api/agh-eval/v1/projects/${P}/tokens/${B}`)
  assert.equal(calls[0].init.headers.Authorization, 'Bearer synthetic-login')
  assert.equal(calls[0].init.headers['Idempotency-Key'], 'fixed-key')
  await assert.rejects(
    tokenRest('x', '/v1/projects', { method: 'POST', key: 'x' }, fetcher),
    /TOKEN_ROUTE_REFUSED/,
  )
  await assert.rejects(
    tokenRest('x', `/v1/projects/${P}/tokens`, { method: 'POST' }, fetcher),
    /TOKEN_ROUTE_REFUSED/,
  )
  const metadata = await administrationQuery('list_project_tokens', { projectId: P }, async () => ({
    items: [{ tokenId: B, token: 'synthetic-private', name: 'x', scopes: ['read'], revokedAt: null }],
  }))
  assert.ok(!JSON.stringify(metadata).includes('synthetic-private'))
  assert.equal(metadata.items[0].tokenId, B)
})
test('one-time credentials are scoped, epoch fenced, encrypted and destroyed by reveal, expiry or logout', () => {
  const v = new ReceiptVault(),
    raw = { projectToken: { tokenId: B, token: 'synthetic-private' } },
    receipt = v.capture('A', 'epoch', 'project-create', raw)
  assert.ok(receipt.receiptRef)
  assert.equal(v.capture('A', 'epoch', 'token-issue', raw.projectToken).receiptRef, undefined)
  assert.ok(!JSON.stringify(receipt).includes('synthetic-private'))
  const pair = generateKeyPairSync('rsa', { modulusLength: 4096 }),
    key = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  assert.throws(() => v.reveal('B', 'epoch', receipt.receiptRef, key), /DENIED/)
  assert.throws(() => v.reveal('A', 'old', receipt.receiptRef, key), /DENIED/)
  const r = v.reveal('A', 'epoch', receipt.receiptRef, key)
  assert.equal(r.row.value, 'synthetic-private')
  r.consume()
  assert.throws(() => v.reveal('A', 'epoch', receipt.receiptRef, key), /DENIED/)
  assert.throws(
    () => v.capture('A', 'epoch', 'project-create', { ...raw, expires_at: 'bad-date' }),
    /EXPIRED/,
  )
  const again = v.capture('A', 'epoch', 'project-create', raw)
  v.clear()
  assert.throws(() => v.reveal('A', 'epoch', again.receiptRef, key), /DENIED/)
  assert.throws(
    () => v.capture('A', 'epoch', 'artifact-sign', { url: 'http://attacker.invalid/secret' }),
    /DESTINATION/,
  )
})
function comparisonFixture(options = {}) {
  return async (path) => {
    if (path.includes('/eval-jobs?'))
      return {
        items: [
          { cloudJobId: B, benchmarkVersionId: 'bmv_fixed', targetId: 'base' },
          {
            cloudJobId: C,
            benchmarkVersionId: options.different ? 'bmv_other' : 'bmv_fixed',
            targetId: 'candidate',
          },
        ],
        nextOffset: null,
      }
    if (path.includes('/cases?')) {
      const candidate = path.includes(C)
      return {
        cloudJobId: candidate ? C : B,
        items: candidate
          ? [
              { caseId: options.missing ? 'other' : 'b', score: 0, verdict: 'fail' },
              { caseId: 'a', score: 1, verdict: 'pass' },
            ]
          : [
              { caseId: 'a', score: 0, verdict: 'fail' },
              { caseId: 'b', score: 0, verdict: 'fail' },
            ],
        nextOffset: null,
      }
    }
    if (path.includes('/benchmark/benchmarks/'))
      return {
        benchmarkVersionId: 'bmv_fixed',
        snapshotDigest: S,
        runnerSpec: { scorer: 'exact-text-v1' },
        generation: { maxCompletionTokens: 128 },
      }
    const id = path.split('/').at(-1)
    return {
      cloudJobId: id,
      state: options.partial ? 'running' : 'completed',
      completedCases: options.partial ? 1 : 2,
      totalCases: 2,
      summaryMetrics: { accuracy: id === C ? 0.5 : 0 },
    }
  }
}
test('same-question comparison aligns caseId, keeps real zero, rejects incomplete or incompatible conditions', async () => {
  for (const [badPage, reason] of [
    [{ items: [{ caseId: ' ' }] }, /EVALUATION_CASE_ID_INVALID/],
    [{ items: [{ caseId: 'a' }, { caseId: 'a' }] }, /EVALUATION_CASE_ID_INVALID/],
    [{ nextOffset: 0 }, /PAGINATION_INVALID/],
    [{ cloudJobId: J }, /UPSTREAM_JOB_MISMATCH/],
  ]) {
    const read = comparisonFixture()
    await assert.rejects(
      compareEvaluations(
        async (path) => {
          const page = await read(path)
          return path.includes('/cases?') ? { ...page, ...badPage } : page
        },
        P,
        B,
        C,
        signal(),
      ),
      reason,
    )
  }
  const sensitive = async (path) => {
    const page = await comparisonFixture()(path)
    if (path.includes('/cases?'))
      page.items = page.items.map((row) => ({ ...row, caseId: 'token=SYNTHETIC_' + row.caseId }))
    return page
  }
  const masked = await compareEvaluations(sensitive, P, B, C, signal())
  assert.doesNotMatch(JSON.stringify(masked), /SYNTHETIC_/)
  const aliases = masked.rows.map((row) => row.caseId)
  assert.equal(new Set(aliases).size, 2)
  const filtered = await compareEvaluations(sensitive, P, B, C, signal(), [], 0, undefined, {
    caseSearch: aliases[0],
  })
  assert.deepEqual(
    filtered.rows.map((r) => r.caseId),
    [aliases[0]],
  )
  const x = await compareEvaluations(comparisonFixture(), P, B, C, signal())
  assert.equal(x.comparable, true)
  assert.equal(x.rows[0].caseId, 'a')
  assert.equal(x.rows[0].delta, 1)
  assert.equal(x.rows[1].delta, 0)
  assert.equal(x.statistics.improved, 1)
  assert.equal(x.statistics.baseline, 0)
  assert.equal(x.statistics.candidate, 0.5)
  assert.equal(x.statistics.latency.count, 0)
  const partial = await compareEvaluations(
    async (path) => {
      const page = await comparisonFixture()(path)
      if (path.includes('/cases?'))
        for (const row of page.items) {
          if (row.caseId === 'b') {
            delete row.score
            row.usage = { prompt_tokens: null, completion_tokens: null }
            continue
          }
          row.latencyMs = page.cloudJobId === B ? 0 : 20
          row.usage = { total_tokens: 3 }
        }
      return page
    },
    P,
    B,
    C,
    signal(),
    [],
    0,
    undefined,
    { caseFilter: 'unscored', caseSearch: 'b' },
  )
  assert.equal(partial.caseSetDigest, x.caseSetDigest)
  for (const [snapshotDigest, expected] of [
    ['sha256:' + S, true],
    ['b'.repeat(64), false],
  ]) {
    const verified = await compareEvaluations(
      async (path) => {
        const result = await comparisonFixture()(path)
        if (path.endsWith(C)) result.snapshotDigest = snapshotDigest
        return result
      },
      P,
      B,
      C,
      signal(),
    )
    assert.equal(verified.comparable, expected)
  }
  assert.equal(partial.statistics.unscored, 1)
  assert.equal(partial.statistics.baseline, null)
  assert.deepEqual(partial.statistics.latency, { count: 1, baseline: 0, candidate: 20 })
  assert.deepEqual(partial.statistics.tokens, { count: 1, baseline: 3, candidate: 3 })
  assert.equal(partial.rows[0].caseId, 'b')
  assert.equal(partial.rows[0].delta, null)
  for (const options of [{ different: true }, { partial: true }, { missing: true }])
    assert.equal((await compareEvaluations(comparisonFixture(options), P, B, C, signal())).comparable, false)
  await assert.rejects(compareEvaluations(comparisonFixture(), P, B, B, signal()), /DISTINCT/)
  const cloud = [
    {
      input: { operation: 'evaluation', projectId: P },
      remoteId: B,
      request: { body: { runnerSpec: { a: 1 }, snapshotDigest: S } },
    },
    {
      input: { operation: 'evaluation', projectId: P },
      remoteId: C,
      request: { body: { runnerSpec: { a: 1 }, snapshotDigest: S, caseLimit: 2 } },
    },
  ]
  assert.equal((await compareEvaluations(comparisonFixture(), P, B, C, signal(), cloud)).comparable, false)
  const foreign = cloud.map((r) => ({ ...r, input: { ...r.input, projectId: randomUUID() } }))
  assert.equal((await compareEvaluations(comparisonFixture(), P, B, C, signal(), foreign)).comparable, true)
})
test('experiment index pages are bounded, scoped and independent of the size of notes', async () => {
  const owned = store(),
    space = randomUUID(),
    c = {
      source: 'client-web',
      actor: { id: 'human', role: 'user', org: 'test' },
      store: owned,
      signal: signal(),
    }
  owned.set('console-space:' + space, {
    id: space,
    scope: 'index',
    owner: consoleActor(c),
    title: 'Synthetic',
    createdAt: new Date().toISOString(),
  })
  const [read, save] = experimentServices(async () => ({
    cloud: { api: comparisonFixture(), list: () => [] },
  }))
  const wanted = new Set()
  for (let i = 0; i < 55; i++) {
    const experimentId = randomUUID(),
      projectId = i % 10 ? P : M
    if (projectId === P) wanted.add(experimentId)
    await save.handler(
      {
        projectId,
        experimentId,
        workspaceId: space,
        title: 'Row',
        expectedRevision: 0,
        note: '验'.repeat(1900),
      },
      { ...c, admission: { operationId: randomUUID() } },
    )
  }
  const seen = []
  let cursor
  do {
    const page = await read.handler({ projectId: P, workspaceId: space, cursor }, c)
    assert.ok(inspectJsonData(page, read.maxResultBytes).ok)
    for (const item of page.items) {
      assert.equal(item.note, undefined)
      assert.equal(item.roundCount, 0)
      seen.push(item.id)
    }
    cursor = page.nextCursor
  } while (cursor && seen.length < 100)
  assert.deepEqual(seen.sort(), [...wanted].sort())
  assert.deepEqual(
    (await read.handler({ workspaceId: space, projectId: M, experimentId: seen[0] }, c)).items,
    [],
  )
})
test('experiment services refuse cross-owner workspaces and stale decisions before storing facts', async () => {
  const owned = store(),
    space = '77777777-7777-4777-8777-777777777777',
    actor = { id: 'human', role: 'user', org: 'test' },
    c = { source: 'client-web', actor, store: owned, signal: signal(), admission: { operationId: J } }
  const defs = experimentServices(async () => ({ cloud: { api: comparisonFixture(), list: () => [] } }))
  for (const definition of defs) assert.equal(checkServiceDef(definition).ok, true)
  await assert.rejects(defs[0].handler({ workspaceId: space, projectId: P }, c), /ACCESS_DENIED/)
  owned.set('console-space:' + space, {
    id: space,
    scope: 'owned',
    owner: consoleActor(c),
    title: 'Synthetic',
    createdAt: new Date().toISOString(),
  })
  const cloud = [
    {
      input: { operation: 'evaluation', projectId: P },
      remoteId: B,
      modelVersionId: M,
      request: {
        body: {
          benchmarkVersionId: 'bmv_fixed',
          snapshotDigest: S,
          runnerSpec: { scorer: 'exact-text-v1' },
          target: { targetId: 'base' },
        },
      },
    },
    {
      input: { operation: 'evaluation', projectId: P },
      remoteId: C,
      modelVersionId: D,
      request: {
        body: {
          benchmarkVersionId: 'bmv_fixed',
          snapshotDigest: S,
          runnerSpec: { scorer: 'exact-text-v1' },
          target: { targetId: 'candidate' },
        },
      },
    },
  ]
  const base = comparisonFixture(),
    api = async (path) =>
      path.endsWith(`/training-jobs/${J}/results`)
        ? { version_id: D }
        : path.endsWith(`/training-jobs/${J}`)
          ? { id: J, state: 'succeeded', projectId: P, model_version_id: M, dataset_version_id: D }
          : base(path)
  const runtime = async () => ({
      auth: { status: () => ({ epoch: 'test' }) },
      training: {
        list: (scope) =>
          scope === 'owned'
            ? [
                {
                  kind: 'training',
                  remoteId: J,
                  spec: { projectId: P, modelId: M, datasetId: D, recipeId: 'sft-lora-v1' },
                },
              ]
            : [],
      },
      cloud: { api, list: (scope) => (scope === 'owned' ? cloud : []) },
    }),
    services = experimentServices(runtime),
    save = services[1],
    read = services[0]
  const input = {
    workspaceId: space,
    projectId: P,
    experimentId: J,
    title: 'Synthetic two-round comparison',
    expectedRevision: 0,
    rounds: [{ inputModelId: M, outputModelId: D, trainingJobId: J, baselineJobId: B, candidateJobId: C }],
  }
  const saved = await save.handler(input, c)
  assert.equal(saved.revision, 1)
  assert.equal(saved.rounds[0].outputModelId, D)
  assert.equal(
    (await save.handler(input, c)).revision,
    1,
    'Native replay keeps the original local experiment',
  )
  c.admission = { operationId: D }
  await assert.rejects(save.handler(input, c), /REVISION_CONFLICT/)
  const compared = await read.handler(
    { workspaceId: space, projectId: P, baselineJobId: B, candidateJobId: C },
    c,
  )
  assert.equal(compared.comparable, true)
  assert.deepEqual(compared.modelEvidence, { baseline: M, candidate: D })
  const accepted = await save.handler(
    { ...input, expectedRevision: 1, decision: 'candidate', roundIndex: 0 },
    c,
  )
  assert.equal(accepted.decision, 'candidate')
  assert.equal(accepted.decisions[0].evidence.caseCount, 2)
  c.admission = { operationId: C }
  await assert.rejects(
    save.handler({ ...input, expectedRevision: 2, rounds: [{ ...input.rounds[0], outputModelId: P }] }, c),
    /MODEL_MISMATCH/,
  )
  const tools = experimentTools(runtime),
    context = {
      store: owned,
      session: { key: 'conversation', lane: 'main' },
      signal: signal(),
      tools: { invoke: () => assert.fail('No fabricated tool context') },
      fs: {},
    }
  owned.set(bindingKey('conversation', 'main'), { workspaceId: space, scope: 'owned' })
  const missingProject = '00000000-0000-0000-0000-000000000000'
  await assert.rejects(
    invokeOperation(tools[0], { projectId: missingProject }, context),
    /PROJECT_ID_REQUIRED/,
  )
  await assert.rejects(save.handler({ ...input, projectId: missingProject }, c), /PROJECT_ID_REQUIRED/)
  const fromConversation = await invokeOperation(tools[0], { projectId: P, experimentId: J }, context)
  assert.equal(
    fromConversation.structured.items.length,
    0,
    'Legacy links cannot expose workbench-local experiments in a chat',
  )
  const edited = await invokeOperation(
    tools[1],
    {
      projectId: P,
      experimentId: J,
      operationId: M,
      title: 'Independent chat experiment',
      expectedRevision: 0,
      note: 'separate workspace',
    },
    context,
  )
  assert.equal(edited.structured.revision, 1)
  assert.equal(
    (
      await invokeOperation(
        tools[1],
        {
          projectId: P,
          experimentId: J,
          operationId: M,
          title: 'Independent chat experiment',
          expectedRevision: 0,
          note: 'separate workspace',
        },
        context,
      )
    ).structured.revision,
    1,
  )
  await assert.rejects(
    invokeOperation(
      tools[1],
      {
        projectId: P,
        experimentId: J,
        operationId: M,
        title: 'Changed original body',
        expectedRevision: 0,
        note: 'separate workspace',
      },
      context,
    ),
    /OPERATION_CHANGED/,
  )
  assert.equal(
    (await read.handler({ workspaceId: space, projectId: P, experimentId: J }, c)).items[0].note,
    '',
  )
  assert.equal(
    (
      await invokeOperation(
        tools[0],
        { projectId: P },
        { ...context, session: { key: 'other', lane: 'main' } },
      )
    ).structured.items.length,
    0,
  )
  await assert.rejects(
    invokeOperation(tools[0], { projectId: P, workspaceId: space }, context),
    /INPUT_INVALID/,
  )
  await assert.rejects(
    invokeOperation(tools[0], { projectId: P, baselineJobId: B }, context),
    /PAIR_REQUIRED/,
  )
  await assert.rejects(
    invokeOperation(
      tools[1],
      { projectId: P, operationId: C, title: 'stale', experimentId: J, expectedRevision: 2 },
      context,
    ),
    /REVISION_CONFLICT/,
  )
  const renamed = await save.handler({ ...input, title: 'Rename', expectedRevision: 2 }, c)
  assert.equal(renamed.decision, 'candidate')
  assert.deepEqual(renamed.evidence, accepted.evidence)
  const metadata = await save.handler(
    { ...input, expectedRevision: 3, note: 'updated' },
    { ...c, admission: { operationId: randomUUID() } },
  )
  assert.equal(metadata.decision, 'candidate')
  assert.equal(metadata.decisions.length, 1)
  const revised = await save.handler(
    { ...input, expectedRevision: 4, rounds: [{ ...input.rounds[0], candidateJobId: J }] },
    { ...c, admission: { operationId: randomUUID() } },
  )
  assert.equal(revised.decision, 'undecided')
  assert.equal(revised.evidence, null)
  assert.equal(revised.decisions.length, 1)
  const exported = experimentTools(async () => ({
    ...(await runtime()),
    cloud: {
      api: async (path) =>
        path.endsWith(`/training-jobs/${J}/results`)
          ? {
              schema: 'agh-eval.training-result/v1',
              status: 'succeeded',
              jobId: J,
              platform: { model_version_id: D },
            }
          : api(path),
      list: () => cloud,
    },
  }))
  const fromExport = await invokeOperation(
    exported[1],
    {
      projectId: P,
      operationId: B,
      title: 'Public training export',
      expectedRevision: 0,
      rounds: [{ inputModelId: M, trainingJobId: J, outputModelId: D }],
    },
    context,
  )
  assert.equal(fromExport.structured.rounds[0].outputModelId, D)
  await assert.rejects(
    invokeOperation(
      tools[1],
      {
        projectId: P,
        operationId: C,
        title: 'Unverified history',
        expectedRevision: 0,
        rounds: input.rounds,
        decision: 'candidate',
      },
      { ...context, session: { key: 'unlinked', lane: 'main' } },
    ),
    /INPUT_EVIDENCE_REQUIRED/,
  )
})
test('polling and resource release use explicit evidence and preserve retry-after scheduling', () => {
  assert.equal(pollDelay({ pollAfterSeconds: 9 }), 9000)
  assert.equal(pollDelay({ terminal: true, reason: { retryAction: 'poll', retryAfterSeconds: 37 } }), 37000)
  assert.equal(releaseConfirmed({ state: 'deleted' }), false)
  assert.equal(releaseConfirmed({ state: 'deleted', resourceReleasedAt: '2026-12-08T00:00:00Z' }), true)
})

test('large same-question results resume across bounded reads and never claim incomplete rows comparable', async () => {
  const owned = store(),
    space = '77777777-7777-4777-8777-777777777777',
    actor = { id: 'human', role: 'user', org: 'test' },
    c = { source: 'client-web', actor, store: owned, signal: signal(), admission: { operationId: J } }
  owned.set('console-space:' + space, {
    id: space,
    scope: 'owned',
    owner: consoleActor(c),
    title: 'Synthetic',
    createdAt: new Date().toISOString(),
  })
  const base = comparisonFixture(),
    api = async (path) => {
      if (path.includes('/cases?')) {
        const url = new URL(path, 'https://synthetic.invalid'),
          offset = Number(url.searchParams.get('offset')),
          job = path.includes(C) ? C : B
        return {
          cloudJobId: job,
          items: Array.from({ length: Math.min(200, 5000 - offset) }, (_, i) => ({
            caseId: 'case-' + (offset + i),
            score: 0,
            verdict: 'fail',
          })),
          nextOffset: offset + 200 < 5000 ? offset + 200 : null,
        }
      }
      if (path.endsWith(B) || path.endsWith(C))
        return {
          cloudJobId: path.split('/').at(-1),
          state: 'completed',
          completedCases: 5000,
          totalCases: 5000,
          summaryMetrics: { accuracy: 0 },
        }
      return base(path)
    }
  const read = experimentServices(async () => ({
      auth: { status: () => ({ epoch: 'synthetic' }) },
      cloud: { api, list: () => [] },
    }))[0],
    input = { workspaceId: space, projectId: P, baselineJobId: B, candidateJobId: C }
  const stalled = experimentServices(async () => ({
    cloud: {
      list: () => [],
      api: async (path) =>
        path.includes('/cases?')
          ? {
              cloudJobId: path.includes(C) ? C : B,
              items: [],
              nextOffset: Number(new URL(path, 'https://example.org').searchParams.get('offset')) + 1,
            }
          : api(path),
    },
  }))[0]
  await assert.rejects(stalled.handler(input, c), /PAGINATION_STALLED/)
  const [first, concurrent] = await Promise.all([read.handler(input, c), read.handler(input, c)])
  assert.equal(concurrent.comparable, false)
  assert.equal(first.state, 'collecting')
  assert.equal(first.comparable, false)
  assert.equal(first.receivedBaseline, 2400)
  const second = await read.handler(input, c)
  assert.equal(second.state, 'collecting')
  assert.equal(second.receivedCandidate, 4800)
  const final = await read.handler(input, c)
  assert.equal(final.comparable, true)
  assert.equal(final.caseCount, 5000)
  assert.equal(final.rows.length, 100)
  assert.equal(final.rows[0].delta, 0)
  assert.equal(final.statistics.unchanged, 5000)
  const last = await read.handler({ ...input, caseFilter: 'unchanged', offset: 4900 }, c)
  assert.equal(last.filteredCount, 5000)
  assert.equal(last.rows.length, 100)
  assert.equal(last.nextOffset, null)
  const none = await read.handler({ ...input, caseFilter: 'regressed' }, c)
  assert.equal(none.filteredCount, 0)
  assert.deepEqual(none.rows, [])
})

test('multiturn training files preserve assistant reasoning and reject malformed rows', async () => {
  const { sampleCheck } = await import('../src/contracts/file-check.ts')
  const user = { role: 'user', content: '问' }
  const assistant = { role: 'assistant', content: '答', reasoning_content: '理由' }
  const inline = { role: 'assistant', content: '<think>分析</think>回答' }
  const check = (messages, training = true) => {
    const parser = sampleCheck(training)
    for (const byte of Buffer.from(JSON.stringify({ messages }) + '\n')) parser.feed(Uint8Array.of(byte))
    return parser.finish()
  }
  assert.equal(check([user, assistant, user, inline]), 1)
  assert.throws(() => check([user, assistant], false), /INVALID_DATA_SAMPLE/)
  for (const invalid of [
    [],
    [null],
    [user],
    [user, { ...assistant, reasoning_content: 1 }],
    [{ ...user, reasoning_content: 'no' }, assistant],
    [user, { ...assistant, content: 3 }],
  ]) {
    assert.throws(() => check(invalid), /INVALID_DATA_SAMPLE/)
  }
})

test('training upload binds the selected pairwise format to the approved bytes on both paths', async () => {
  const bytes = Buffer.from(
    JSON.stringify({
      messages: [
        { role: 'user', content: 'Q' },
        { role: 'assistant', content: 'A', reasoning_content: 'private reasoning' },
      ],
    }) + '\n',
  )
  const trainingFormat = 'alpaca-pairwise-v1'
  for (const strategy of ['direct', 'multipart']) {
    const engine = new TrainingEngine(store(), async () => assert.fail(), signal())
    const context = {
      operationScope: 'training-pairwise',
      signal: signal(),
      fs: { stat: async () => ({ kind: 'file', size: bytes.length }), read: async () => bytes },
    }
    const tools = trainingTools(
      async () => engine,
      async () => false,
    )
    const prepare = tools.find((t) => t.name === 'posttrain_upload_prepare')
    const execute = tools.find((t) => t.name === 'posttrain_upload_execute')
    const input = { projectId: P, path: 'train.jsonl' }
    const legacy = (await prepare.execute(input, context)).structured
    const prepared = (await prepare.execute({ ...input, trainingFormat }, context)).structured
    assert.notEqual(prepared.digest, legacy.digest)
    assert.equal(prepared.spec.trainingFormat, trainingFormat)
    assert.doesNotMatch(JSON.stringify(prepared), /private reasoning/)
    const dataset = {
      id: D,
      format: trainingFormat,
      state: 'ready',
      thinking_stats: { thinking_samples: 0, unexpected: 'PRIVATE' },
    }
    let sent
    engine.client = {
      projects: { list: async () => ({ items: [{ projectId: P, role: 'editor' }] }) },
      publishDataset: async (_, { form }) => {
        sent = form.get('format')
        assert.equal(await form.get('file').text(), bytes.toString())
        return dataset
      },
      startUpload: async (_, { body }) => {
        sent = body.format
        return { upload_id: J }
      },
      datasets: {
        upload: async () => ({ upload_id: J, name: input.path, size: bytes.length, state: 'ready', dataset }),
      },
    }
    const result = (
      await execute.execute(
        { runId: prepared.id, specDigest: prepared.digest, strategy },
        { ...context, approval: true },
      )
    ).structured
    assert.equal(sent, trainingFormat)
    assert.equal(result.phase, 'ready')
    assert.deepEqual(result.dataset.thinking_stats, { thinking_samples: 0 })
  }
})
