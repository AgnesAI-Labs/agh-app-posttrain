import { hostPath } from '../scripts/sdk.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineAgnesPlugin } from '@agnes/plugin-runtime'
import { createAuthorTestkit } from '@agnes/host/author-testkit'
import { trainingTools } from '../src/training/tools.ts'
import { cloudTools } from '../src/cloud/tools.ts'
import { assistanceTools } from '../src/assist/entry.ts'
import { AssistCoordinator } from '../src/assist/coordinator.ts'
import { TaskMonitor } from '../src/assist/monitor.ts'
import { keyFor, sessionScope, assistBindingKey, bindingKey } from '../src/planning/state.ts'
import { loginTool } from '../src/auth/gate.ts'
import { workspaceState } from '../src/operations/workspace.ts'

test('actual Host requires native approval of the frozen training request and injects proof only after allow-once', async () => {
  for (const verdict of ['rejected', 'allowed-once']) {
    let submitted = false,
      injected = false
    const trainingOptions = {
      num_train_epochs: 1.5,
      per_device_train_batch_size: 2,
      max_steps: 50,
      lora_rank: 16,
    }
    const tools = trainingTools(async () => ({
      get() {
        return { kind: 'training', spec: { trainingOptions } }
      },
      async submit(scope, runId, specDigest) {
        submitted = true
        assert.match(scope, /^plan:[a-f0-9]{64}$/)
        return {
          id: runId,
          kind: 'training',
          digest: specDigest,
          phase: 'queued',
          remoteId: null,
          updatedAt: '2026-12-04T00:00:00Z',
          lastError: null,
          spec: {
            projectId: 'synthetic',
            modelName: 'Synthetic',
            modelId: 'synthetic',
            datasetName: 'Synthetic',
            datasetId: 'synthetic',
            trainingOptions,
          },
          artifactsState: 'pending',
          resourceClosure: 'platform-managed-unconfirmed',
          artifacts: [],
        }
      },
    }))
    const original = tools.find((tool) => tool.name === 'posttrain_training_submit')
    const plugin = defineAgnesPlugin({
      inject: ['tools'],
      apply(ctx) {
        ctx.tools.register({
          ...original,
          async execute(input, context) {
            injected = !!context.approval
            return original.execute(input, context)
          },
        })
      },
    })
    const kit = await createAuthorTestkit({
      plugin,
      version: '0.2.0',
      capabilities: { store: true, ui: true },
      approval: async () => ({
        verdict,
        answeredBy: { id: 'synthetic-reviewer', org: 'local', role: 'owner', deptPath: [], attrs: {} },
      }),
    })
    try {
      const session = await kit.openSession()
      const result = await session.invoke('posttrain_training_submit', {
        runId: '44444444-4444-4444-8444-444444444444',
        specDigest: 'a'.repeat(64),
        platformDefaults: false,
      })
      await session.assertApproval(verdict)
      assert.equal(submitted, verdict === 'allowed-once', JSON.stringify(result))
      assert.equal(injected, verdict === 'allowed-once', JSON.stringify(result))
      if (verdict === 'rejected') {
        assert.equal(result.isError, true)
        await session.assertRefused('posttrain_training_submit')
        assert.deepEqual(await session.effects(), [])
      } else {
        assert.equal(result.structured.phase, 'queued')
        assert.ok((await session.effects()).some((event) => event.type === 'effect/settled'))
      }
    } finally {
      await kit.dispose()
    }
  }
})

test('actual Host keeps handoff chats ordinary, supports other task subscriptions and preserves native cloud approvals', async () => {
  for (const legacy of [false, true])
    for (const name of ['posttrain_cloud_execute', 'posttrain_cloud_cancel'])
      for (const verdict of ['rejected', 'allowed-once']) {
        let executed = false,
          domain,
          chatId = 'normal-posttrain-chat',
          approvals = 0
        const record = {
          id: '44444444-4444-4444-8444-444444444444',
          input: {
            operation: 'evaluation',
            projectId: '11111111-1111-4111-8111-111111111111',
            deploymentId: '55555555-5555-4555-8555-555555555555',
            benchmarkVersionId: 'bmv_project_existing',
          },
          digest: 'a'.repeat(64),
          phase: 'queued',
          remoteId: '66666666-6666-4666-8666-666666666666',
          observedAt: null,
          lastError: null,
          createdAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        }
        const rows = new Map(),
          store = {
            get: (k) => structuredClone(rows.get(k)),
            set: (k, v) => rows.set(k, structuredClone(v)),
            transaction: (f) => f(),
            scan: ({ prefix }) => ({
              rows: [...rows]
                .filter(([key]) => key.startsWith(prefix))
                .map(([key, value]) => ({ key, value: structuredClone(value) })),
            }),
          }
        const wakes = {
          enqueue: async (request) => {
            assert.ok(!('navigationCard' in request), 'Older hosts still receive plain wakes')
            return { wakeId: 'synthetic-start', state: 'queued' }
          },
          read: async () => ({ wakeId: 'synthetic-start', state: 'delivered' }),
        }
        const monitor = new TaskMonitor(
          store,
          wakes,
          async (path, init) => {
            assert.equal(init.method ?? 'GET', 'GET')
            return {
              workloadId: path.split('/').at(-1),
              projectId: record.input.projectId,
              kind: path.split('/').at(-2),
              state: 'queued',
              terminal: false,
            }
          },
          new AbortController().signal,
          () => true,
        )
        const assist = new AssistCoordinator(
          store,
          wakes,
          { cloud: { get: () => record } },
          new AbortController().signal,
          () => true,
          () => {},
          monitor,
        )
        const handoff = assist.request({
          owner: 'synthetic-owner',
          scope: 'original-workbench-space',
          workspaceId: '22222222-2222-4222-8222-222222222222',
          taskId: '33333333-3333-4333-8333-333333333333',
          runId: record.id,
          kind: 'evaluation',
        })
        const plan = assist.launch(handoff.id, 'synthetic-owner', 'prepare', '/synthetic/Post-training')
        chatId = plan.sessionId
        assist.launch(handoff.id, 'synthetic-owner', 'created', undefined, chatId)
        await assist.kickoff(
          handoff.id,
          'synthetic-owner',
          chatId,
          { bind: async () => ({ bindingId: 'synthetic-start-binding' }) },
          new AbortController().signal,
        )
        const initialWatch = store.get('assist:' + handoff.id).watchId
        const cloud = cloudTools(async () => ({
          get(scope) {
            assert.equal(scope, sessionScope(chatId, 'main'))
            return record
          },
          async prepare(scope, input) {
            assert.equal(scope, sessionScope(chatId, 'main'))
            return { ...record, input, phase: 'prepared' }
          },
          async execute() {
            executed = true
            return record
          },
          async cancel() {
            executed = true
            return record
          },
        }))
        const runtime = async () => ({
          assist,
          monitor,
          auth: {
            request: (work) =>
              work({
                epoch: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
                scoped: (store) => store,
                controller: new AbortController(),
              }),
          },
        })
        const plugin = defineAgnesPlugin({
          inject: ['tools'],
          apply(ctx) {
            for (const tool of [
              ...assistanceTools(runtime),
              ...cloud.filter((t) => ['posttrain_cloud_prepare', name].includes(t.name)),
            ])
              ctx.tools.register(
                loginTool(
                  {
                    ...tool,
                    async execute(input, c) {
                      domain = c.store
                      if (legacy)
                        c.store.set(assistBindingKey(c.session.key), {
                          scope: 'original-workbench-space',
                          taskId: handoff.taskId,
                        })
                      assert.equal(keyFor(c), sessionScope(chatId, 'main'))
                      assert.equal(c.store.get(bindingKey(c.session.key)), undefined)
                      return tool.execute(input, c)
                    },
                  },
                  runtime,
                ),
              )
          },
        })
        const kit = await createAuthorTestkit({
          plugin,
          version: '0.4.0',
          capabilities: { store: true, ui: true, wake: true },
          approval: async () => {
            approvals++
            return {
              verdict,
              answeredBy: { id: 'synthetic-reviewer', org: 'local', role: 'owner', deptPath: [], attrs: {} },
            }
          },
        })
        try {
          const session = await kit.openSession({ key: chatId })
          const first = await session.invoke('posttrain_assist_status', { watchId: initialWatch })
          assert.equal(first.structured.task.taskId, record.remoteId)
          assert.equal(approvals, 0, 'Initial registered tracking needs only a direct read, no approval')
          const target = { kind: 'training', projectId: record.input.projectId, taskId: record.id }
          const second = await session.invoke('posttrain_assist_watch', { task: target })
          assert.deepEqual(second.details.navigationCard.navigation.selection, target)
          assert.deepEqual(second.structured.task, target)
          assert.notEqual(second.structured.watchId, first.structured.watchId)
          const prepared = await session.invoke('posttrain_cloud_prepare', { request: record.input })
          assert.equal(prepared.details?.navigationCard, undefined)
          assert.equal(prepared.structured?.phase, 'prepared', JSON.stringify(prepared))
          assert.equal(executed, false)
          assert.equal(
            workspaceState({ store: domain, session: { key: chatId, lane: 'main' } }).selectedTask.run.runId,
            record.id,
          )
          assert.equal(
            workspaceState({ store: domain, operationScope: 'original-workbench-space' }).selectedTask,
            null,
          )
          const before = await session.effects(),
            result = await session.invoke(name, {
              runId: record.id,
              specDigest: record.digest,
              loginEpoch: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
            })
          await session.assertApproval(verdict)
          assert.equal(executed, verdict === 'allowed-once', JSON.stringify(result))
          if (verdict === 'allowed-once' && name === 'posttrain_cloud_execute')
            assert.deepEqual(result.details.navigationCard.navigation.selection, {
              kind: 'evaluation',
              projectId: record.input.projectId,
              taskId: record.remoteId,
            })
          else assert.equal(result.details?.navigationCard, undefined)
          if (verdict === 'rejected') assert.deepEqual(await session.effects(), before)
          else assert.equal(result.structured.phase, 'queued')
        } finally {
          await kit.dispose()
        }
      }
})

test('actual Host and code bridge preserve preparation blockers and accept explicit platform-default SFT without submission', async () => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(hostPath('packages/cli/package.json'))
  const { createBridge } = await import(pathToFileURL(require.resolve('@agnes/code')).href)
  const { TrainingEngine } = await import('../src/training/engine.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const project = '11111111-1111-4111-8111-111111111111',
    model = '22222222-2222-4222-8222-222222222222',
    data = '33333333-3333-4333-8333-333333333333'
  let preference = 'A100',
    calls = 0,
    engine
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
    projects: [{ id: project, name: 'Synthetic project' }],
    models: [{ id: model, name: 'Synthetic model' }],
    datasets: [{ id: data, name: 'Synthetic dataset' }],
    request: { goal: 'SFT', successCriteria: 'Review', budget: '', method: 'SFT 指令微调（配方由平台决定）' },
  }
  const prepare = trainingTools(async () => engine).find((tool) => tool.name === 'posttrain_training_prepare')
  const plugin = defineAgnesPlugin({
    inject: ['tools'],
    apply(ctx) {
      ctx.tools.register({
        ...prepare,
        async execute(input, context) {
          context.store.set(keyFor(context), {
            ...plan,
            request: { ...plan.request, resourcePreference: preference },
          })
          engine = new TrainingEngine(
            context.store,
            async (path, init = {}) => {
              calls++
              assert.equal(init.method ?? 'GET', 'GET')
              if (path === '/v1/projects') return { items: [{ projectId: project, role: 'editor' }] }
              if (path.includes('/datasets?'))
                return { items: [{ id: data, state: 'ready', can_train: true }] }
              if (path.endsWith('/inputs')) return { models: [model], datasets: [data] }
              if (path.includes('/models?'))
                return { items: [{ id: model, ready_at: '2026-12-01T00:00:00Z' }] }
              if (path.startsWith('/v1/base-models?'))
                return { items: [{ id: model, ready_at: '2026-12-01T00:00:00Z' }] }
              throw Error('UNEXPECTED_ROUTE')
            },
            context.signal,
          )
          return prepare.execute(input, context)
        },
      })
    },
  })
  const kit = await createAuthorTestkit({
    plugin,
    version: '0.3.2',
    capabilities: { store: true, ui: true, wake: true },
  })
  try {
    const session = await kit.openSession()
    const bridge = createBridge({
      signal: new AbortController().signal,
      tools: { list: () => [prepare], invoke: (name, args) => session.invoke(name, args) },
    })
    const invoke = (id) =>
      bridge({ jsonrpc: '2.0', id, method: 'bridge.tools.invoke', params: { name: prepare.name, args: {} } })
    const blocked = await invoke('blocked')
    assert.equal(blocked.error, undefined)
    assert.equal(blocked.result.code, 'CARD_SELECTION_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT')
    assert.equal(blocked.result.trainingSubmitted, false)
    assert.equal(calls, 0)
    preference = '平台默认训练卡'
    const frozen = await invoke('default-sft')
    assert.equal(frozen.error, undefined)
    assert.equal(frozen.result.phase, 'prepared', JSON.stringify(frozen))
    assert.equal(frozen.result.remoteId, null)
    assert.ok(calls > 0)
  } finally {
    await kit.dispose()
  }
})

test('actual Host code bridge reports cloud preparation blockers without creating unknown outcomes', async () => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(hostPath('packages/cli/package.json'))
  const { createBridge } = await import(pathToFileURL(require.resolve('@agnes/code')).href)
  let code = 'EXECUTION_NOT_FOUND'
  const prepare = cloudTools(async () => ({
    async prepare() {
      throw Object.assign(Error(code), { allowedScorers: ['exact-text-v1'], secret: 'PRIVATE' })
    },
  })).find((tool) => tool.name === 'posttrain_cloud_prepare')
  const plugin = defineAgnesPlugin({
    inject: ['tools'],
    apply(ctx) {
      ctx.tools.register(prepare)
    },
  })
  const kit = await createAuthorTestkit({
    plugin,
    version: '0.3.3',
    capabilities: { store: true, ui: true, wake: true },
  })
  try {
    const session = await kit.openSession()
    const bridge = createBridge({
      signal: new AbortController().signal,
      tools: { list: () => [prepare], invoke: (name, args) => session.invoke(name, args) },
    })
    const blockers = [
      'EXECUTION_NOT_FOUND',
      'BENCHMARK_DATASET_FORMAT_REQUIRED',
      'BENCHMARK_SCORER_NOT_AVAILABLE',
      'ORIGINAL_OPERATION_MUST_BE_RESOLVED',
    ]
    for (code of blockers) {
      const result = await bridge({
        jsonrpc: '2.0',
        id: code,
        method: 'bridge.tools.invoke',
        params: {
          name: prepare.name,
          args: {
            request: {
              operation: 'freeze-benchmark',
              projectId: '11111111-1111-4111-8111-111111111111',
              name: 'Synthetic',
              datasetRunId: '33333333-3333-4333-8333-333333333333',
            },
          },
        },
      })
      assert.equal(result.error, undefined)
      assert.equal(result.result.code, code, JSON.stringify(result))
      if (code === 'BENCHMARK_DATASET_FORMAT_REQUIRED') assert.equal(result.result.recovery, undefined)
      assert.equal(result.result.status, 'blocked')
      assert.equal(result.result.remoteWriteDispatched, false)
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE|internal bridge error|TOOL_OUTCOME_UNKNOWN/)
    }
    const effects = await session.effects()
    const intents = effects.filter((event) => event.type === 'effect/intent')
    const settled = effects.filter((event) => event.type === 'effect/settled')
    assert.equal(intents.length, blockers.length)
    assert.equal(settled.length, intents.length)
    for (const { data } of intents) {
      assert.equal(data.tool.name, prepare.name)
      const receipts = settled.filter((event) => event.data.effectId === data.effectId)
      assert.equal(receipts.length, 1)
      // Older Hosts record a returned blocker as a completed call. Newer Hosts preserve isError.
      assert.ok(['ok', 'error'].includes(receipts[0].data.outcome))
    }
  } finally {
    await kit.dispose()
  }
})

test('actual Host consolidates native legacy surfaces into one read-only workbench and keeps its identity on updates', async () => {
  const { defineTool } = await import('@agnes/plugin-runtime')
  const { Type } = await import('@sinclair/typebox')
  const { publishWorkbench, readWorkbench, workbenchHandle } = await import('../src/workbench.ts')
  const { TrainingEngine } = await import('../src/training/engine.ts')
  const { executionSurface } = await import('../src/training/workbench.ts')
  const { keyFor } = await import('../src/planning/state.ts')
  const plugin = defineAgnesPlugin({
    inject: ['tools'],
    apply(ctx) {
      ctx.tools.register(
        defineTool({
          name: 'synthetic_workbench',
          description: 'Publish a synthetic workbench without business API access.',
          parameters: Type.Object({ step: Type.Integer({ minimum: 1, maximum: 2 }) }),
          meta: {
            isReadOnly: false,
            isDestructive: false,
            isConcurrencySafe: false,
            isOpenWorld: false,
            replay: 'idempotent',
            requiresApproval: 'never',
          },
          async execute(input, context) {
            const engine = new TrainingEngine(
              context.store,
              async () => assert.fail('No business API may be called'),
              context.signal,
            )
            const scope = keyFor(context)
            const training = engine.prepare(
              scope,
              {
                projectId: '11111111-1111-4111-8111-111111111111',
                modelId: '22222222-2222-4222-8222-222222222222',
                datasetId: '33333333-3333-4333-8333-333333333333',
                modelName: 'Synthetic model',
                datasetName: 'Synthetic data',
                goal: 'SFT',
              },
              null,
            )
            const upload = engine.prepareUpload(scope, {
              projectId: training.spec.projectId,
              path: 'synthetic.json',
              name: 'Synthetic data',
              size: 10,
              sha256: 'a'.repeat(64),
              source: 'workspace',
            })
            if (input.step === 1)
              for (const record of [training, upload]) {
                const id = `legacy-${record.id}`
                const rendered = await context.tools.invoke(
                  'ui_render',
                  { surface: executionSurface(record, id, 1) },
                  { signal: context.signal },
                )
                assert.equal(Boolean(rendered.isError), false, JSON.stringify(rendered))
                context.store.set(`execution-ui:${record.id}`, { id, revision: 1 })
              }
            training.phase = 'running'
            training.observation = {
              trainer_summary: {
                global_step: input.step,
                last_loss: 1 / input.step,
                trend: [{ step: input.step, loss: 1 / input.step }],
              },
            }
            engine.save(training)
            const workbench = await publishWorkbench(context, { executions: engine.list(scope) })
            return {
              content: [{ type: 'text', text: JSON.stringify({ workbench }) }],
              structured: { workbench, snapshot: readWorkbench(context), handle: workbenchHandle(context) },
            }
          },
        }),
      )
    },
  })
  const kit = await createAuthorTestkit({
    plugin,
    version: '0.3.4',
    packageDirs: { '@agnes/base': hostPath('packages/base') },
    capabilities: { store: true, ui: true },
    approval: async () => ({
      verdict: 'allowed-once',
      answeredBy: { id: 'synthetic-reviewer', org: 'local', role: 'owner', deptPath: [], attrs: {} },
    }),
  })
  try {
    const session = await kit.openSession()
    const initial = await session.invoke('synthetic_workbench', { step: 1 })
    assert.equal(initial.structured?.workbench, true, JSON.stringify(initial))
    assert.equal((await session.uiRead()).surfaces.filter((row) => row.status === 'open').length, 0)
    assert.equal(initial.structured.snapshot.state, 'ready')
    assert.equal(initial.structured.handle.native, true)
    const current = await session.invoke('synthetic_workbench', { step: 2 })
    assert.equal(current.structured.workbench, true)
    assert.equal(current.structured.handle.id, initial.structured.handle.id)
    assert.ok(
      Object.values(current.structured.snapshot.view.data).some(
        (value) => value && typeof value === 'object' && value.step === 2,
      ),
    )
    assert.equal((await session.uiRead()).surfaces.filter((row) => row.status === 'open').length, 0)
    const facts = await session.facts()
    assert.ok(!facts.some((row) => row.type === 'tool/result' && row.data.code === 'TOOL_OUTCOME_UNKNOWN'))
  } finally {
    await kit.dispose()
  }
})

test('one Host bridge query returns a training report without nested approvals or cloud writes', async () => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(hostPath('packages/cli/package.json'))
  const { createBridge } = await import(pathToFileURL(require.resolve('@agnes/code')).href)
  const { projectReadTool } = await import('../src/project-tools.ts')
  const { invoke } = await import('../src/queries/project.ts')
  const projectId = crypto.randomUUID(),
    jobId = crypto.randomUUID(),
    versionId = crypto.randomUUID()
  const runtime = async () => ({
    auth: { request: (fn) => fn({ scoped: (store) => store, controller: new AbortController() }) },
    query: (provider, name, args, signal) =>
      invoke(
        provider,
        name,
        args,
        async (path) => {
          if (path === '/v1/projects') return { items: [{ projectId, name: 'Demo' }] }
          if (path.endsWith('/training/' + jobId))
            return { kind: 'training', workloadId: jobId, state: 'succeeded', terminal: true }
          if (path.endsWith('/observations'))
            return { id: jobId, state: 'succeeded', phase: 'ready', trainer_summary: { last_loss: 1.25 } }
          if (path.endsWith('/metrics')) return { jobId, devices: [], status: 'unavailable' }
          if (path.endsWith('/results')) return { version_id: versionId, manifest_sha256: 'b'.repeat(64) }
          throw Error('UNEXPECTED_ROUTE')
        },
        signal,
      ),
  })
  const read = loginTool(projectReadTool(runtime), runtime)
  const plugin = defineAgnesPlugin({
    inject: ['tools'],
    apply(ctx) {
      ctx.tools.register(read)
    },
  })
  const kit = await createAuthorTestkit({
    plugin,
    version: '0.21.0',
    capabilities: { store: true },
    approval: async () => assert.fail('Unexpected approval for a read'),
  })
  try {
    const session = await kit.openSession()
    const bridge = createBridge({
      signal: new AbortController().signal,
      tools: { list: () => [read], invoke: (name, args) => session.invoke(name, args) },
    })
    const response = await bridge({
      jsonrpc: '2.0',
      id: 'summary',
      method: 'bridge.tools.invoke',
      params: {
        name: read.name,
        args: { query: 'read_training_report', args: { projectName: 'Demo', jobId } },
      },
    })
    assert.equal(response.error, undefined)
    assert.equal(response.result.result.versionId, versionId)
    assert.equal(response.result.trainer.trainer_summary.last_loss, 1.25)
    const effects = await session.effects()
    const intents = effects.filter((event) => event.type === 'effect/intent')
    assert.deepEqual(
      intents.map(({ data }) => [data.tool?.name, data.replay]),
      [['posttrain_project_read', 'safe']],
    )
    assert.ok(
      effects.some(
        ({ type, data }) =>
          type === 'effect/settled' && data.effectId === intents[0].data.effectId && data.outcome === 'ok',
      ),
    )
  } finally {
    await kit.dispose()
  }
})
