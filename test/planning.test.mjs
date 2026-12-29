import { readWorkbench, workbenchHandle } from '../src/workbench.ts'
import { defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
const projection = (surface) => surface.data.workbench ?? surface
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPluginTestHost } from '@agnes/host/author-testkit'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
const mcpPublicToolName = (_server, tool) => tool
import { UiRenderParams, UiUpdateParams } from '@agnes/protocol/gen/intelligent-ui'
import { validIntelligentSurface } from '@agnes/protocol/intelligent-ui'
import { Value } from '@sinclair/typebox/value'
import { main } from '../dist/index.js'
import { createPlanTool } from '../src/planning/tool.ts'
import { readBatch } from '../src/queries/read-batch.ts'
import { RequestError } from '../src/training/http.ts'

const project = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const model = '33333333-3333-4333-8333-333333333333'
const dataset = '44444444-4444-4444-8444-444444444444'
const deniedData = '55555555-5555-4555-8555-555555555555'
const result = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
async function fixture(options = {}) {
  const storeDir = options.storeDir ?? (await mkdtemp(join(tmpdir(), 'posttrain-plan-test-')))
  const calls = [],
    surfaces = new Map(),
    revisions = []
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const routes = new Map([
    [
      mcpPublicToolName('agh-posttrain-ops', 'check_connection'),
      () => ({ remoteHealth: 'reachable', subject: 'a'.repeat(64) }),
    ],
    [
      mcpPublicToolName('agh-posttrain-research', 'check_connection'),
      () => ({ remoteHealth: 'reachable', subject: 'b'.repeat(64) }),
    ],
    [
      mcpPublicToolName('agh-posttrain-research', 'list_projects'),
      () => ({
        items: [
          { projectId: project, name: 'Synthetic project', role: options.role ?? 'owner' },
          { projectId: other, name: 'Another project', role: 'editor' },
        ],
      }),
    ],
    [
      mcpPublicToolName('agh-posttrain-research', 'list_base_models'),
      (args) => ({
        items:
          args.page === 2
            ? [{ id: model, name: 'Synthetic model v2', ready_at: '2026-01-01T00:00:00Z' }]
            : [
                {
                  id: model,
                  name: 'Synthetic model',
                  ready_at: options.unready ? null : '2026-01-01T00:00:00Z',
                },
              ],
        next_page: args.page === 2 ? null : 2,
      }),
    ],
    [
      mcpPublicToolName('agh-posttrain-research', 'list_project_models'),
      (args) => ({
        items: [
          {
            id: options.modelOnLaterPage && args.page !== 7 ? other : model,
            name: args.page === 2 ? 'Synthetic model v2' : 'Synthetic model',
            ready_at: options.unready ? null : '2026-01-01T00:00:00Z',
          },
        ],
        next_page: options.cyclicModels
          ? 1
          : options.modelOnLaterPage
            ? args.page === 7
              ? null
              : 7
            : args.page === 2
              ? null
              : 2,
      }),
    ],
    ['read_training_inputs', () => ({ models: options.noInputs ? [] : [model], datasets: [dataset] })],
    [
      'list_training_recipes',
      () => ({
        items: options.recipes ?? [
          {
            recipeId: 'sft-lora-v1',
            trainingObjective: 'sft',
            updateMethod: 'lora',
            options: Object.fromEntries(
              [
                'learning_rate',
                'num_train_epochs',
                'per_device_train_batch_size',
                'max_steps',
                'lora_rank',
              ].map((k) => [k, { type: 'number' }]),
            ),
          },
        ],
      }),
    ],
    [
      mcpPublicToolName('agh-posttrain-research', 'list_datasets'),
      (args) => ({
        items:
          args.projectId === project
            ? [
                {
                  id: dataset,
                  name: 'Synthetic data',
                  state: 'ready',
                  can_train: true,
                  samples: 50,
                  format: 'jsonl',
                },
                {
                  id: deniedData,
                  name: 'Synthetic denied',
                  state: 'ready',
                  can_train: false,
                  samples: 5,
                  format: 'jsonl',
                },
              ]
            : [],
        next_page: null,
      }),
    ],
    [
      mcpPublicToolName('agh-posttrain-ops', 'read_capacity'),
      () => ({
        supportedPurpose: 'eval_run',
        cpuTotal: 4,
        gpuTotal: 1,
        gpuAvailability: 'unknown',
        observedAt: '2026-01-01T00:00:00Z',
      }),
    ],
  ])
  const session = {
    key: options.sessionKey ?? 'synthetic-session',
    lane: 'main',
    workspaceRoot: '/synthetic',
    toolUseId: 'synthetic-call',
    depth: 0,
    generationDepth: 0,
  }
  const host = await createPluginTestHost(
    {
      ...main,
      apply(ctx, config) {
        main.apply(ctx, config)
        const visual = createPlanTool(undefined, async () => options.epoch ?? 'synthetic-login')
        if (options.visual)
          ctx.tools.register(
            defineTool({
              ...visual,
              name: 'synthetic_visual_plan',
              execute: (input, context) =>
                visual.execute(input, {
                  ...context,
                  origin: 'visual',
                  workbenchTaskId: options.taskId ?? 'synthetic-visual-task',
                }),
            }),
          )
        ctx.tools.register(
          defineTool({
            name: 'synthetic_native_snapshot',
            description: 'Read synthetic owned workbench records.',
            parameters: Type.Object({}, { additionalProperties: false }),
            meta: {
              isReadOnly: true,
              isDestructive: false,
              isOpenWorld: false,
              isConcurrencySafe: true,
              replay: 'safe',
              requiresApproval: 'never',
            },
            async execute(_input, context) {
              const value = { ...readWorkbench(context), handle: workbenchHandle(context) ?? null }
              return { structured: value, content: [{ type: 'text', text: JSON.stringify(value) }] }
            },
          }),
        )
      },
    },
    {
      packageDir: fileURLToPath(new URL('../', import.meta.url)),
      storeDir,
      services: {
        skills: createSkillCordisService(registry),
        profileRuntime: {
          register: () => ({
            get: async () => ({
              auth: {
                request: async (work) =>
                  work({ scoped: (store) => store, controller: new AbortController(), epoch: 'synthetic' }),
              },
              training: { list: () => [] },
              cloud: { list: () => [] },
            }),
          }),
        },
      },
      context: {
        session,
        tools: {
          list: () => [],
          async invoke(name, args, invokeOptions) {
            calls.push({ name, args })
            invokeOptions?.signal?.throwIfAborted()
            if (name === 'ui_render' || name === 'ui_update') {
              assert.equal(
                Value.Check(name === 'ui_render' ? UiRenderParams : UiUpdateParams, args),
                true,
                'Surface must satisfy the actual public protocol',
              )
              assert.equal(
                validIntelligentSurface(args.surface),
                true,
                'Surface data must satisfy native semantic checks',
              )
              assert.deepEqual(args.surface.placement, {
                inline: false,
                workbench: true,
                preferred: 'workbench',
              })
              assert.deepEqual(args.surface.actions, [])
              assert.ok(
                args.surface.components.every((item) => !['form', 'button-group'].includes(item.kind)),
              )
              if (options.uiFailure) return { ...result({ code: 'UI_UNAVAILABLE' }), isError: true }
              if (name === 'ui_update')
                assert.equal(surfaces.get(args.surfaceId)?.revision, args.expectedRevision)
              surfaces.set(args.surface.id, structuredClone(args.surface))
              revisions.push(structuredClone(args.surface))
              return result({ surface: args.surface })
            }
            if (name === 'posttrain_project_read') {
              name = args.query
              args = args.args ?? {}
            }
            assert.ok(routes.has(name), 'Only approved read-only MCP tools may be invoked')
            if (options.beforeQuery) await options.beforeQuery(name, args, invokeOptions?.signal)
            invokeOptions?.signal?.throwIfAborted()
            if (options.apiFailure)
              return {
                ...result({ code: 'UPSTREAM_UNAVAILABLE', detail: 'DO_NOT_ECHO_PRIVATE_DETAIL' }),
                isError: true,
              }
            return result(routes.get(name)(args))
          },
        },
      },
    },
  )
  return {
    host,
    calls,
    surfaces,
    revisions,
    session,
    storeDir,
    async read() {
      return (await host.invoke('posttrain_plan_read', {})).structured
    },
    async apply(input) {
      const existing = await this.read()
      const value = await host.invoke(options.visual ? 'synthetic_visual_plan' : 'posttrain_plan', {
        ...(input.action !== 'start' ? { expectedRevision: existing.revision } : {}),
        ...input,
      })
      const snapshot = (await host.invoke('synthetic_native_snapshot', {})).structured
      if (snapshot.state === 'ready') {
        const view = {
          id: snapshot.handle.id,
          revision: snapshot.handle.revision,
          title: '后训练工作台',
          placement: { inline: false, workbench: true, preferred: 'workbench' },
          actions: [],
          ...snapshot.view,
        }
        surfaces.set(view.id, view)
        revisions.push(structuredClone(view))
      }
      assert.deepEqual(
        value.structured,
        JSON.parse(value.content[0].text),
        'Tool result must be losslessly JSON-serializable at the Host boundary',
      )
      return value.structured
    },
    async dispose() {
      await host.dispose()
      if (!options.storeDir) await rm(storeDir, { recursive: true, force: true })
    },
  }
}
const currentSteps = (view) =>
  Object.entries(projection(view).data).find(
    ([key]) => key.startsWith('task-') && key.endsWith('-steps'),
  )?.[1] ?? []
const complete = {
  goal: '客服问答微调',
  successCriteria: '人工验收准确率达到 90%',
  projectId: project,
  modelId: model,
  datasetId: dataset,
}

test('native multi-turn planning preserves facts, checks real catalog versions and publishes only confirmed workbench milestones', async () => {
  const f = await fixture()
  try {
    const initial = await f.apply({ action: 'start', goal: complete.goal })
    assert.equal(initial.phase, 'waiting-input')
    assert.ok(initial.missing.includes('项目'))
    assert.equal(initial.pages.models.next, 2)
    assert.equal(initial.workbench, 'ready')
    assert.equal(f.revisions.length, 0, 'An unconfirmed planning draft must not create workflow history')
    const repeat = await f.apply({ action: 'start', goal: 'must not overwrite' })
    assert.equal(repeat.revision, initial.revision)
    assert.equal(repeat.request.goal, complete.goal)
    const selected = await f.apply({ action: 'update', projectId: project, modelId: model })
    assert.equal(selected.datasets[0].id, dataset)
    assert.equal(selected.capacity, null, 'Training planning no longer requests evaluation capacity')
    const ready = await f.apply({
      action: 'update',
      datasetId: dataset,
      successCriteria: complete.successCriteria,
      budget: '500元意向',
    })
    assert.equal(ready.phase, 'draft-ready')
    assert.equal(ready.projectId, project)
    assert.equal(ready.modelId, model)
    assert.equal(ready.datasetId, dataset)
    const confirmed = await f.apply({ action: 'confirm', confirmation: '确认这个训练规划' })
    assert.equal(confirmed.phase, 'confirmed-draft')
    const view = f.revisions.at(-1)
    assert.equal(view.components.find((component) => component.id === 'flow').kind, 'steps')
    assert.ok(currentSteps(view).every((step) => step.state !== 'pending'))
    assert.ok(
      !projection(view).components.some((component) =>
        ['tabs', 'detail-card', 'progress'].includes(component.kind),
      ),
    )
    assert.doesNotMatch(JSON.stringify(view), /能力边界|对接清单|待选择|待补全：|SHA-256/)
    assert.equal(confirmed.executionAuthorized, false)
    assert.equal(confirmed.executionReady, false)
    assert.equal(confirmed.resources, 'not-requested')
    assert.ok(confirmed.pending.some((item) => item.status === '已接入；需原生审批'))
    assert.ok(confirmed.pending.some((item) => item.owner === '运维'))
    for (const item of confirmed.pending) assert.doesNotMatch(item.source, /Eval \d|\d+\.\d+\.\d+/)
    assert.equal(f.surfaces.size, 1)
    assert.ok(
      f.revisions.every((surface) => surface.data.flow.every((step) => step.status === 'completed')),
      'Only confirmed planning milestones are published',
    )
    assert.equal(currentSteps(f.revisions.at(-1)).length, 6)
    assert.match(
      currentSteps(f.revisions.at(-1)).find((step) => step.id === 'requirements').details,
      /客服问答微调/,
    )
    assert.ok(currentSteps(f.revisions.at(-1)).find((step) => step.id === 'identity').checkedAt)
    assert.ok(currentSteps(f.revisions.at(-1)).every((step) => step.state === 'done'))
    assert.equal(confirmed.datasetId, dataset, 'The planner retains fixed versions outside the presentation')
    assert.doesNotMatch(JSON.stringify(confirmed), /aaaaaaaaaaaaaaaa|bbbbbbbbbbbbbbbb/)
    await f.apply({
      action: 'update',
      budget: '',
      resourcePreference: '平台默认训练卡',
      method: 'SFT 指令微调（配方由平台决定）',
    })
    const defaults = await f.apply({ action: 'confirm', confirmation: '确认平台默认 SFT 训练' })
    assert.equal(defaults.executionReady, true)
    assert.equal(defaults.executionAuthorized, false)
    const params = {
      learning_rate: 0.0002,
      num_train_epochs: 1.5,
      per_device_train_batch_size: 2,
      max_steps: 50,
      lora_rank: 16,
    }
    const changed = await f.apply({ action: 'update', recipeId: 'sft-lora-v1', trainingOptions: params })
    assert.equal(changed.confirmation, null)
    assert.equal(changed.phase, 'draft-ready')
    assert.deepEqual(changed.trainingOptions, params)
    assert.doesNotMatch(
      currentSteps(f.revisions.at(-1)).find((step) => step.id === 'requirements').details,
      /max_steps/,
      'Editing retains the last confirmed milestone',
    )
    await f.apply({ action: 'confirm', confirmation: '确认新的配方参数' })
    assert.match(
      currentSteps(f.revisions.at(-1)).find((step) => step.id === 'requirements').details,
      /max_steps/,
    )

    await f.apply({ action: 'update', resourcePreference: '平台默认训练卡，但必须 A100' })
    assert.equal((await f.apply({ action: 'confirm', confirmation: '保留自选卡约束' })).executionReady, false)
    const updated = await f.apply({ action: 'update', constraints: '下周再执行' })
    assert.equal(updated.phase, 'draft-ready')
    assert.equal(updated.confirmation, null)
    await assert.rejects(
      f.host.invoke('posttrain_plan', {
        action: 'update',
        expectedRevision: initial.revision,
        goal: 'stale',
      }),
      /POSTTRAIN_REVISION_CONFLICT/,
    )
    assert.equal((await f.read()).request.goal, complete.goal)
  } finally {
    await f.dispose()
  }
})

test('project membership, role, readiness, can_train and project changes fail closed; paging uses actual source pages', async () => {
  const later = await fixture({ modelOnLaterPage: true })
  try {
    const plan = await later.apply({ action: 'start', ...complete })
    assert.equal(
      plan.phase,
      'draft-ready',
      'A selected version on a later project page remains a valid training input',
    )
    assert.equal(plan.modelPage, 7, 'Retain the server cursor for exact prepare/submit revalidation')
    assert.equal(plan.models.find((row) => row.id === model)?.ready_at, '2026-01-01T00:00:00Z')
    assert.equal((await later.apply({ action: 'confirm', confirmation: '确认' })).modelPage, 7)
  } finally {
    await later.dispose()
  }
  const cyclic = await fixture({ modelOnLaterPage: true, cyclicModels: true })
  try {
    assert.equal((await cyclic.apply({ action: 'start', ...complete })).phase, 'blocked')
  } finally {
    await cyclic.dispose()
  }

  for (const [options, changes] of [
    [{ role: 'viewer' }, {}],
    [{ role: 'mystery' }, {}],
    [{ unready: true }, {}],
    [{}, { datasetId: deniedData }],
    [{}, { projectId: other }],
    [{}, { projectId: '99999999-9999-4999-8999-999999999999' }],
  ]) {
    const f = await fixture(options)
    try {
      const plan = await f.apply({ action: 'start', ...complete, ...changes })
      assert.equal(plan.phase, 'blocked')
      assert.ok(plan.blockers.length)
      const confirmed = await f.apply({ action: 'confirm', confirmation: '确认' })
      assert.equal(confirmed.confirmation, null)
      assert.equal(confirmed.executionAuthorized, false)
    } finally {
      await f.dispose()
    }
  }
  const f = await fixture()
  try {
    await f.apply({ action: 'start', ...complete })
    const changed = await f.apply({ action: 'update', projectId: other })
    assert.equal(changed.datasetId, null)
    assert.equal(changed.datasets.length, 0)
    const paged = await f.apply({ action: 'update', modelPage: 2 })
    assert.equal(paged.pages.models.next, null)
    assert.equal(paged.models[0].name, 'Synthetic model v2')
  } finally {
    await f.dispose()
  }
})

test('recipe cold observation waits, respects server delay, stops on exhaustion or abort and never re-reads sibling data', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 })
  const code = 'recipe_observation_unavailable',
    signal = new AbortController()
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  const times = [],
    cold = (evidence = {}) => new RequestError(code, 'rejected', 503, evidence)
  const query = async () => {
    times.push(Date.now())
    if (times.length < 4) throw cold(times.length === 2 ? { reason: { retryAfterSeconds: 5 } } : {})
    return 'fresh'
  }
  const batch = readBatch(
    [
      { name: 'list_training_recipes', read: query },
      { name: 'list_datasets', read: async () => Date.now() },
    ],
    signal.signal,
  )
  await flush()
  for (const delay of [2000, 5000, 8000]) {
    t.mock.timers.tick(delay)
    await flush()
  }
  assert.deepEqual(times, [10000, 12000, 17000, 25000])
  assert.deepEqual(await batch, ['fresh', 10000])
  const failing = (evidence = {}) =>
    readBatch(
      [
        {
          name: 'list_training_recipes',
          read: async () => {
            times.push(Date.now())
            throw cold(evidence)
          },
        },
      ],
      signal.signal,
    )
  const exhausted = assert.rejects(failing(), { code, status: 503, query: 'list_training_recipes' })
  await flush()
  for (const delay of [2000, 4000, 8000]) {
    t.mock.timers.tick(delay)
    await flush()
  }
  await exhausted
  assert.deepEqual(times.slice(4), [25000, 27000, 31000, 39000])
  await assert.rejects(failing({ retryable: false }), { code })
  await assert.rejects(failing({ retryAfterSeconds: 60 }), { code })
  const stopped = assert.rejects(failing(), { name: 'AbortError' })
  await flush()
  signal.abort()
  await stopped
  t.mock.timers.tick(30000)
  await flush()
  assert.equal(times.length, 11)
})

test('API errors block planning, UI errors preserve draft, cancellation needs refresh and concurrent refresh cannot be overwritten', async () => {
  const failed = await fixture({ apiFailure: true })
  try {
    const plan = await failed.apply({ action: 'start', ...complete })
    assert.equal(plan.phase, 'blocked')
    assert.equal(plan.checks.find((check) => check.id === 'identity').state, 'error')
    assert.doesNotMatch(
      plan.blockers.join(' '),
      /不在本次可见目录|未就绪|未获准训练/,
      'A failed read cannot establish missing membership or denied training eligibility',
    )
    assert.equal(plan.checks.find((check) => check.id === 'validate').state, 'pending')
    assert.equal(failed.revisions.length, 0, 'Unconfirmed validation errors stay with the editable plan')
    assert.doesNotMatch(JSON.stringify(plan), /DO_NOT_ECHO_PRIVATE_DETAIL/)
  } finally {
    await failed.dispose()
  }
  for (const [code, status, recover, expectedReads] of [
    ['MCP_HTTP_ERROR', 503, true, 2],
    ['MCP_HTTP_ERROR', 503, false, 2],
    ['FORBIDDEN', 403, false, 1],
    ['MCP_CONTRACT_MISMATCH', undefined, false, 1],
  ]) {
    let reads = 0
    const f = await fixture({
      beforeQuery: async (name) => {
        if (name !== 'list_training_recipes') return
        reads++
        if (!recover || reads === 1)
          throw status
            ? new RequestError(code, 'rejected', status, { token: 'DO_NOT_ECHO_PRIVATE_DETAIL' })
            : Error(code)
      },
    })
    try {
      const outcome = await f.apply({ action: 'start', ...complete, recipeId: 'sft-lora-v1' })
      assert.equal(outcome.phase, recover ? 'draft-ready' : 'blocked')
      assert.equal(
        reads,
        expectedReads,
        'Only transient read failures get one automatic retry; access/contract refusals never retry',
      )
      assert.equal(outcome.datasetId, dataset, 'The clicked configuration remains intact')
      assert.equal(outcome.executionAuthorized, false)
      if (!recover) {
        assert.doesNotMatch(outcome.blockers.join(' '), /未就绪|未获准训练|不在本次可见目录/)
        assert.equal(outcome.checks.find((check) => check.id === 'validate').state, 'pending')
        assert.deepEqual(outcome.checks.find((check) => check.id === 'project').failure, {
          query: 'list_training_recipes',
          code,
          ...(status ? { status } : {}),
        })
      }
      assert.doesNotMatch(JSON.stringify(outcome), /DO_NOT_ECHO_PRIVATE_DETAIL/)
    } finally {
      await f.dispose()
    }
  }
  const uiFailed = await fixture({ uiFailure: true })
  try {
    const plan = await uiFailed.apply({ action: 'start', ...complete })
    assert.equal(plan.phase, 'draft-ready')
    assert.equal(plan.workbench, 'ready', 'Native workbench does not depend on generic UI tools')
    assert.equal((await uiFailed.read()).datasetId, dataset)
  } finally {
    await uiFailed.dispose()
  }
  let release, entered
  const ready = new Promise((resolve) => {
    entered = resolve
  })
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let first = true
  const f = await fixture({
    beforeQuery: async () => {
      if (first) {
        first = false
        entered()
        await gate
      }
    },
  })
  try {
    const old = f.apply({ action: 'start', ...complete })
    // Attach rejection handling before starting the superseding request.
    const rejection = assert.rejects(old, /POSTTRAIN_OPERATION_SUPERSEDED/)
    await ready
    const fresh = await f.apply({ action: 'refresh' })
    release()
    await rejection
    assert.equal((await f.read()).revision, fresh.revision)
    const controller = new AbortController()
    controller.abort(new Error('synthetic cancellation'))
    await assert.rejects(
      f.host.invoke(
        'posttrain_plan',
        { action: 'refresh', expectedRevision: fresh.revision },
        controller.signal,
      ),
      /synthetic cancellation/,
    )
    assert.equal((await f.read()).revision, fresh.revision)
  } finally {
    release?.()
    await f.dispose()
  }
  let interrupt = true,
    signalEntered
  const inQuery = new Promise((resolve) => {
    signalEntered = resolve
  })
  const interrupted = await fixture({
    beforeQuery: async (_name, _args, signal) => {
      if (!interrupt) return
      signalEntered()
      await new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      )
    },
  })
  try {
    const controller = new AbortController()
    const pending = interrupted.host.invoke(
      'posttrain_plan',
      { action: 'start', ...complete },
      controller.signal,
    )
    const rejection = assert.rejects(pending, /cancel during actual query/)
    await inQuery
    controller.abort(new Error('cancel during actual query'))
    await rejection
    assert.equal((await interrupted.read()).phase, 'checking')
    assert.equal((await interrupted.read()).checks.find((check) => check.id === 'identity').state, 'active')
    interrupt = false
    assert.equal((await interrupted.apply({ action: 'refresh' })).phase, 'draft-ready')
  } finally {
    await interrupted.dispose()
  }
})

test('visual confirmation reuses only recent unchanged backend validation; independent reads overlap', async (t) => {
  const options = { visual: true },
    f = await fixture(options)
  const configuration = {
    ...complete,
    recipeId: 'sft-lora-v1',
    recipeSourceId: 'sft-lora-v1',
    trainingObjective: 'sft',
    updateMethod: 'lora',
    method: '',
    thinkingPolicy: 'last_turn_only',
    trainingOptions: { max_steps: 3, lora_rank: 8 },
  }
  try {
    const checked = await f.apply({ action: 'start', ...configuration })
    assert.equal(checked.thinkingPolicy, 'last_turn_only')
    options.apiFailure = true
    const confirmed = await f.apply({
      action: 'confirm',
      ...configuration,
      confirmation: 'Submit this exact configuration',
    })
    assert.equal(
      confirmed.phase,
      'confirmed-draft',
      'Immediate confirmation consumes the completed validation instead of querying the same catalogs again',
    )
    assert.equal(confirmed.executionAuthorized, false)
    assert.equal(
      confirmed.checks.find((c) => c.id === 'identity').checkedAt,
      checked.checks.find((c) => c.id === 'identity').checkedAt,
    )
    assert.equal(confirmed.capacity, null, 'Evaluation capacity is unrelated to training validation')
    assert.equal(
      f.calls.some((c) => c.args?.query === 'read_capacity'),
      false,
    )
    assert.equal(
      (await f.apply({ action: 'confirm', confirmation: 'Again' })).phase,
      'blocked',
      'Evidence is single use',
    )
  } finally {
    await f.dispose()
  }
  for (const fence of ['epoch', 'task', 'edit', 'revision', 'expiry', 'failed']) {
    const options = { visual: true },
      f = await fixture(options)
    try {
      if (fence === 'failed') options.apiFailure = true
      await f.apply({ action: 'start', ...complete })
      options.apiFailure = true
      if (fence === 'epoch') options.epoch = 'another-login'
      if (fence === 'task') options.taskId = 'another-task'
      if (fence === 'revision')
        await f.host.invoke('posttrain_plan', {
          action: 'update',
          expectedRevision: (await f.read()).revision,
          goal: 'Edited by another writer',
        })
      if (fence === 'expiry') {
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
        t.mock.timers.tick(30_001)
      }
      const outcome = await f.apply({
        action: 'confirm',
        confirmation: 'Confirm',
        ...(fence === 'edit' ? { goal: 'Changed configuration' } : {}),
      })
      assert.equal(
        outcome.phase,
        'blocked',
        fence + ' must read current backend facts instead of using prior evidence',
      )
      assert.equal(outcome.confirmation, null)
    } finally {
      t.mock.timers.reset()
      await f.dispose()
    }
  }
  let releaseProjects, releaseInputs
  const projects = new Promise((resolve) => {
      releaseProjects = resolve
    }),
    inputs = new Promise((resolve) => {
      releaseInputs = resolve
    })
  const wait = async (gate, signal) => {
    let abort
    try {
      await Promise.race([
        gate,
        new Promise((_, reject) => {
          abort = () => reject(signal.reason)
          signal.addEventListener('abort', abort, { once: true })
        }),
      ])
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }
  const parallel = await fixture({
    beforeQuery: async (name, _args, signal) => {
      if (name === 'list_projects') await wait(projects, signal)
      if (name === 'list_project_models') releaseProjects()
      if (name === 'read_training_inputs') await wait(inputs, signal)
      if (name === 'list_training_recipes') releaseInputs()
    },
  })
  try {
    const outcome = await parallel.host.invoke(
      'posttrain_plan',
      { action: 'start', ...complete },
      AbortSignal.timeout(3000),
    )
    assert.equal(
      outcome.structured.phase,
      'draft-ready',
      'Each independent read group completes even when its first response waits for another request in that group',
    )
    assert.equal(outcome.structured.capacity, null)
  } finally {
    releaseProjects()
    releaseInputs()
    await parallel.dispose()
  }
})

test('owned planning state survives same-version host reload and is isolated by session and lane', async () => {
  const storeDir = await mkdtemp(join(tmpdir(), 'posttrain-plan-restart-'))
  let f
  try {
    f = await fixture({ storeDir, visual: true })
    const plan = await f.apply({ action: 'start', ...complete })
    await f.dispose()
    f = await fixture({ storeDir, visual: true, apiFailure: true })
    assert.equal((await f.read()).id, plan.id)
    assert.equal(
      (await f.apply({ action: 'confirm', confirmation: 'After restart' })).phase,
      'blocked',
      'Persisted drafts cannot restore in-memory validation evidence',
    )
    f.session.key = 'another-session'
    assert.equal((await f.read()).state, 'not-started')
    await f.apply({ action: 'start', goal: 'other goal' })
    f.session.key = 'synthetic-session'
    f.session.lane = 'other-lane'
    assert.equal((await f.read()).state, 'not-started')
    f.session.lane = 'main'
    assert.equal((await f.read()).request.goal, complete.goal)
  } finally {
    await f?.dispose()
    await rm(storeDir, { recursive: true, force: true })
  }
})

test('training objective and update method must match a current project recipe and inputs', async () => {
  const dynamic = await fixture({
    recipes: [
      {
        recipeId: 'team/dpo-full-v3',
        trainingObjective: 'dpo',
        updateMethod: 'full',
        datasetFormat: 'jsonl',
        options: { learning_rate: { type: 'number', minimum: 0.00001, maximum: 0.001 } },
      },
    ],
  })
  try {
    const current = await dynamic.apply({
      action: 'start',
      ...complete,
      recipeId: 'team/dpo-full-v3',
      recipeSourceId: 'original/sft-lora',
      trainingOptions: { learning_rate: 0.0002 },
    })
    assert.equal(
      current.recipeSourceId,
      'original/sft-lora',
      'Display provenance survives planning without becoming the execution recipe',
    )
    assert.equal(current.phase, 'draft-ready')
    assert.equal(current.request.trainingObjective, 'dpo')
    assert.equal(current.request.updateMethod, 'full')
    assert.equal(
      (await dynamic.apply({ action: 'confirm', confirmation: 'Confirm the advertised DPO recipe' }))
        .executionReady,
      true,
    )
    const mismatched = await dynamic.apply({ action: 'update', trainingObjective: 'sft' })
    assert.equal(mismatched.phase, 'blocked')
    assert.ok(mismatched.blockers.some((v) => v.includes('不匹配')))
  } finally {
    await dynamic.dispose()
  }
  const badFormat = await fixture({
    recipes: [
      {
        recipeId: 'team/dpo-full-v3',
        trainingObjective: 'dpo',
        updateMethod: 'full',
        datasetFormat: 'alpaca-pairwise-v1',
      },
    ],
  })
  try {
    const current = await badFormat.apply({ action: 'start', ...complete, recipeId: 'team/dpo-full-v3' })
    assert.equal(current.phase, 'blocked')
    assert.ok(current.blockers.some((v) => v.includes('数据格式')))
  } finally {
    await badFormat.dispose()
  }

  const cpt = await fixture({
    visual: true,
    recipes: [{ recipeId: 'cpt-lora-v1', trainingObjective: 'cpt', updateMethod: 'lora' }],
  })
  try {
    const blocked = await cpt.apply({
      action: 'start',
      ...complete,
      recipeId: 'cpt-lora-v1',
      thinkingPolicy: 'disabled',
    })
    assert.equal(blocked.phase, 'blocked')
    assert.match(blocked.blockers.join(), /思考/)
    const inherited = await cpt.apply({ action: 'update', thinkingPolicy: 'inherit' })
    assert.equal(inherited.phase, 'draft-ready')
  } finally {
    await cpt.dispose()
  }

  for (const options of [{ noInputs: true }, { recipes: [] }, {}]) {
    const f = await fixture(options)
    try {
      const plan = await f.apply({
        action: 'start',
        ...complete,
        trainingObjective: 'sft',
        updateMethod: 'lora',
        recipeId: 'sft-lora-v1',
      })
      assert.equal(plan.phase, options.noInputs || options.recipes ? 'blocked' : 'draft-ready')
      if (!options.noInputs && !options.recipes) {
        const mismatch = await f.apply({ action: 'update', updateMethod: 'full' })
        assert.equal(mismatch.phase, 'blocked')
        assert.ok(mismatch.blockers.some((v) => v.includes('不匹配')))
        const fixed = await f.apply({ action: 'update', updateMethod: 'lora' })
        assert.equal(fixed.phase, 'draft-ready')
        const switched = await f.apply({ action: 'update', projectId: other })
        assert.equal(switched.recipeId, null)
        assert.equal(switched.recipeSourceId, undefined)
        assert.equal(switched.modelId, null)
        assert.equal(switched.request.updateMethod, '')
        assert.deepEqual(switched.trainingOptions, {})
      }
    } finally {
      await f.dispose()
    }
  }
})
