import { hostPath } from '../scripts/sdk.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv'
import { apply, mountNativeWorkbench } from '../client/index.js'
import { createLoginMonitor } from '../src/ui/login-state.ts'
import {
  canLaunchAssistance,
  handoffAssistance,
  followAssistanceLaunches,
  handoffAcceptedTask,
} from '../src/ui/assist.ts'
import { followWorkbench, followConsole } from '../src/ui/follow.ts'
import { workbenchReadService } from '../src/ui/read.ts'
import { keyFor } from '../src/planning/state.ts'
import { TrainingEngine } from '../src/training/engine.ts'
import { publishWorkbench, readWorkbench } from '../src/workbench.ts'

const require = createRequire(hostPath('packages/web-client/package.json'))
const { Window } = await import(pathToFileURL(require.resolve('happy-dom')).href)
const fixture = () => ({
  components: [
    { id: 'state', kind: 'status', dataKey: 'state' },
    { id: 'flow', kind: 'steps', dataKey: 'flow' },
    {
      id: 'metrics',
      kind: 'detail-card',
      dataKey: 'metrics',
      fields: [
        { key: 'loss', label: 'Loss' },
        { key: 'step', label: 'Step' },
      ],
    },
    {
      id: 'curve',
      kind: 'chart',
      dataKey: 'curve',
      title: 'Loss',
      chartType: 'line',
      categoryKey: 'step',
      series: [{ key: 'loss', label: 'Loss' }],
    },
    { id: 'progress', kind: 'progress', dataKey: 'progress' },
  ],
  data: {
    state: '训练中',
    flow: [
      {
        id: 'done',
        label: '<img src=x onerror=alert(1)>',
        state: 'done',
        status: 'completed',
        description: 'Uploaded',
        details: '<script>unsafe()</script>',
        checkedAt: '2026-12-07T03:00:00Z',
      },
      { id: 'unknown', label: 'Submit', state: 'active', status: 'unknown', description: 'Awaiting receipt' },
      { id: 'cancelled', label: 'constructor', state: 'done', status: 'cancelled' },
    ],
    metrics: { loss: 0, step: 3 },
    curve: [
      { step: '1', loss: 0 },
      { step: '2', loss: -0.5 },
      { step: '6', loss: -1 },
    ],
    progress: { label: '3 / 6 步', value: 3, total: 6 },
  },
})

test('native workbench renders supplied facts safely and preserves reading position, expanded details and focus on updates', async () => {
  // Exercise the public Host facade, not a permissive registration stub.
  const { createClientPanelTestHost } = await import('@agnes/web-client/testkit')
  const { homeEntries, workbenchPanels } = await import('@agnes/web-client')
  const descriptor = JSON.parse(
    await readFile(new URL('../client/agnes.client.json', import.meta.url), 'utf8'),
  ).client
  const identity = {
    packageId: '@agh/posttrain-plugin',
    rowId: 'ext:agh-posttrain/main',
    revision: 'test',
    publicConfig: {},
    services: descriptor.services,
    homeEntries: descriptor.homeEntries,
    binding: {
      owner: 'ext:agh-posttrain/main',
      packageId: '@agh/posttrain-plugin',
      lifetime: 'profile',
      availability: 'active',
      integrity: 'test',
      profileId: 'test',
      activationId: 'test',
    },
  }
  for (const language of ['zh-CN', 'en']) {
    const host = await createClientPanelTestHost(
      {
        apply(ctx) {
          const previous = Object.getOwnPropertyDescriptor(globalThis, 'CSSStyleSheet'),
            previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React')
          Object.defineProperty(globalThis, 'React', { value: React, configurable: true })
          Object.defineProperty(globalThis, 'CSSStyleSheet', {
            value: document.defaultView.CSSStyleSheet,
            configurable: true,
          })
          ctx.effect(() => () => {
            if (previousReact) Object.defineProperty(globalThis, 'React', previousReact)
            else delete globalThis.React
            if (previous) Object.defineProperty(globalThis, 'CSSStyleSheet', previous)
            else delete globalThis.CSSStyleSheet
          })
          return apply(ctx)
        },
      },
      identity,
      async (_module, name) => {
        if (name === 'posttrain.auth.status')
          return {
            output: {
              state: 'authenticated',
              authenticated: true,
              persistence: 'memory',
              epoch: 'synthetic',
            },
          }
        if (name === 'posttrain.console.list')
          return {
            output: {
              workspaces: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Synthetic workbench' }],
            },
          }
        if (name === 'posttrain.console.open')
          return { state: 'completed', output: { workspace: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } } }
        if (name === 'posttrain.console.read')
          return {
            output: {
              state: 'empty',
              revision: 'one',
              view: null,
              controls: {
                tasks: [
                  {
                    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                    tool: 'posttrain_plan',
                    title: '保留的表单输入',
                    savedDraft: true,
                  },
                ],
                refs: {},
              },
            },
          }
        if (name === 'posttrain.console.catalog') return { output: { tools: [], queries: [] } }
        assert.fail('Unexpected service ' + name)
      },
      language,
    )
    try {
      assert.equal(homeEntries.get('posttrain-workbench')?.placement, 'primary')
      const right = workbenchPanels.get('posttrain-workbench')
      assert.equal(right?.edge, 'right')
      assert.equal(right.when({ data: { session: { id: 'synthetic' } } }), true)
      assert.equal(right.when({}), false)
      await host.render('posttrain-workbench')
      assert.match(
        host.container.textContent,
        language === 'en'
          ? /Post-training workbench.*List viewLive monitor/
          : /后训练工作台.*列表视图实时监控/,
      )
      assert.match(host.container.textContent, language === 'en' ? /My training/ : /我的训练/)
      assert.match(host.container.textContent, language === 'en' ? /Visual training/ : /可视化训练/)
      assert.doesNotMatch(
        host.container.textContent,
        /posttrain\.copy\.|新建任务|当前任务|草稿已保存|已保存的草稿/,
      )
    } finally {
      await host.dispose()
    }
    assert.equal(homeEntries.get('posttrain-workbench'), undefined)
    assert.equal(workbenchPanels.get('posttrain-workbench'), undefined)
  }
  for (const theme of ['light', 'dark'])
    for (const locale of ['zh-CN', 'en']) {
      const window = new Window(),
        mount = window.document.createElement('div')
      window.document.body.append(mount)
      const first = fixture(),
        before = JSON.stringify(first)
      const controller = mountNativeWorkbench(mount, first, {
        readTheme: () => theme,
        readLocale: () => locale,
      })
      assert.equal(JSON.stringify(first), before)
      assert.equal(mount.querySelector('.pt-state').textContent, locale === 'en' ? 'Training' : '训练中')
      assert.match(
        mount.querySelector('.pt-progress').textContent,
        locale === 'en' ? /3 \/ 6 steps/ : /3 \/ 6 步/,
      )
      assert.equal(mount.querySelector('img,script,iframe,form,a'), null)
      assert.match(mount.textContent, /<img src=x onerror=alert\(1\)>/)
      assert.equal(mount.querySelector('.pt-workbench').dataset.theme, theme)
      assert.equal(mount.querySelectorAll('time').length, 1)
      assert.equal(mount.querySelector('[data-step-id=unknown] .pt-icon').dataset.status, 'unknown')
      assert.equal(mount.querySelector('[data-step-id=cancelled] .pt-icon').dataset.status, 'cancelled')
      assert.equal(mount.querySelector('[data-step-id=cancelled] .pt-label').textContent, 'constructor')
      const details = mount.querySelector('[data-step-id=done] details')
      details.open = true
      details.querySelector('summary').focus()
      mount.scrollTop = 90
      const next = fixture()
      next.data.flow[0].details = 'Updated details'
      next.data.metrics.step = 4
      controller.update(next)
      assert.equal(mount.querySelector('[data-step-id=done] details').open, true)
      assert.equal(
        window.document.activeElement.dataset.key ?? window.document.activeElement.parentElement.dataset.key,
        'flow/done',
      )
      assert.equal(mount.scrollTop, 90)
      assert.match(mount.textContent, /Updated details/)
      assert.equal(mount.querySelector('progress').value, 3)
      assert.equal(mount.querySelector('progress').max, 6)
      assert.deepEqual(
        [...mount.querySelectorAll('.pt-chart tbody tr')].map((row) => row.textContent),
        ['10', '2-0.5', '6-1'],
      )
      assert.equal(Number(mount.querySelectorAll('.pt-chart circle')[1].getAttribute('cx')), 136)
      assert.doesNotMatch(mount.querySelector('polyline').getAttribute('points'), /NaN|Infinity/)
      assert.equal(window.document.adoptedStyleSheets.length, 1)
      controller.dispose()
      assert.equal(window.document.adoptedStyleSheets.length, 0)
      assert.equal(mount.children.length, 0)
      await window.happyDOM.close()
    }
  const metadata = JSON.parse(
    await readFile(new URL('../artifacts/frontend-build-meta.json', import.meta.url), 'utf8'),
  )
  assert.ok(
    Object.values(metadata.outputs).every((output) =>
      output.imports.every(
        (item) => item.external && ['react', '@agnes/web-client', '@agnes/web-ui'].includes(item.path),
      ),
    ),
  )
})

const turn = () => new Promise((resolve) => setImmediate(resolve))
test('native read polling uses only current authorized session, refuses late responses and stops on teardown', async () => {
  let readiness = { status: 'ready', sessionId: 'A', epoch: 1 },
    binding = { availability: 'active' }
  const pending = [],
    calls = [],
    received = []
  const source = {
    session: { readiness: { getSnapshot: () => readiness } },
    availability: { getSnapshot: () => binding },
    profile: {
      services: {
        query(name, input, scope) {
          calls.push({ name, input, scope })
          return new Promise((resolve) => pending.push(resolve))
        },
      },
    },
  }
  const first = followWorkbench(source, (value) => received.push(value))
  assert.deepEqual(calls[0], {
    name: 'posttrain.workbench.read',
    input: { sessionId: 'A' },
    scope: { sessionReads: ['A'] },
  })
  readiness = { status: 'ready', sessionId: 'B', epoch: 2 }
  pending.shift()({ state: 'ready', revision: 'old-A', view: fixture() })
  await turn()
  assert.deepEqual(received, [])
  first.stop()
  const second = followWorkbench(source, (value) => received.push(value))
  binding = { ...binding }
  pending.shift()({ state: 'ready', revision: 'B', view: fixture() })
  await turn()
  assert.equal(received.at(-1).revision, 'B')
  assert.equal(calls.at(-1).input.sessionId, 'B')
  second.stop()
  await second.refresh()
  assert.equal(calls.length, 2)
  readiness = { status: 'no-session', epoch: 3 }
  const absent = followWorkbench(source, () => assert.fail('No session, no result'))
  assert.equal(calls.length, 2)
  absent.stop()
  readiness = { status: 'ready', sessionId: 'B', epoch: 4 }
  const disabled = followWorkbench(source, () => assert.fail('Disabled module must discard its response'))
  binding = { availability: 'inactive' }
  pending.shift()({ state: 'empty', revision: 'empty', view: null })
  await turn()
  disabled.stop()
  binding = { availability: 'active' }
  let listener
  const visibility = {
    hidden: true,
    addEventListener(_name, fn) {
      listener = fn
    },
    removeEventListener(_name, fn) {
      if (listener === fn) listener = undefined
    },
  }
  const count = calls.length,
    independent = followConsole(
      source,
      'C',
      () => undefined,
      (value) => received.push(value),
      2000,
      visibility,
    )
  assert.equal(calls.length, count, 'Hidden console projections do not poll')
  visibility.hidden = false
  listener()
  assert.equal(calls.length, count + 1, 'Returning to the page reads immediately')
  visibility.hidden = true
  listener()
  pending.shift()({ state: 'empty', revision: 'C', view: null })
  await turn()
  independent.stop()
  assert.equal(listener, undefined, 'Visibility subscriptions are disposed')
})

function store() {
  const rows = new Map()
  return {
    get: (key) => structuredClone(rows.get(key)),
    set: (key, value) => rows.set(key, structuredClone(value)),
    delete: (key) => rows.delete(key),
    transaction: (fn) => fn(),
    scan: ({ prefix }) => ({
      rows: [...rows]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: structuredClone(value) })),
    }),
  }
}
test('visual benchmark snapshots stay under the normalized workspace or scoped virtual root', async () => {
  const { putFile, overlayFiles } = await import('../src/operations/files.ts')
  const { evalBenchmarkTools } = await import('../src/eval-benchmark.ts')
  const { invokeOperation } = await import('../src/operations/context.ts')
  const { resolve } = await import('node:path')
  const prepare = evalBenchmarkTools(async () => ({})).find((tool) => tool.name === 'posttrain_eval_prepare')
  const cases = Array.from({ length: 12 }, (_, i) => ({ caseId: 'c' + i, prompt: 'Q' + i, answer: 'A' }))
  for (const root of [undefined, resolve('synthetic') + '/']) {
    for (const ext of ['json', 'jsonl']) {
      const context = {
        operationScope: crypto.randomUUID(),
        store: store(),
        origin: 'visual',
        fs: {},
        signal: new AbortController().signal,
        ...(root ? { session: { key: 'qa', lane: 'main', workspaceRoot: root } } : {}),
      }
      const path = 'posttrain-file://' + crypto.randomUUID() + '/local.' + ext
      // A full-size JSONL upload expands when the local library nests prompt and answer.
      const atLimit = !root && ext === 'jsonl'
      const rows = atLimit
        ? Array.from({ length: 1024 }, (_, i) => {
            const item = { caseId: String(i), prompt: '', answer: 'A' }
            return { ...item, prompt: 'Q'.repeat(4095 - JSON.stringify(item).length) }
          })
        : cases
      const source =
        ext === 'json' ? JSON.stringify(rows) : rows.map((c) => JSON.stringify(c)).join('\n') + '\n'
      if (atLimit) assert.equal(Buffer.byteLength(source), 4 * 1024 * 1024)
      putFile(context.store, keyFor(context), path, Buffer.from(source))
      const input = {
        path,
        inputFormat: 'benchmark-cases-v1',
        name: 'Synthetic',
        benchmarkId: 'test',
        expectedCases: rows.length,
      }
      const { structured } = await invokeOperation(prepare, input, context)
      assert.equal(structured.phase, 'prepared')
      assert.equal(structured.caseCount, rows.length)
      assert.equal((await invokeOperation(prepare, input, context)).structured.runId, structured.runId)
      if (root) {
        for (const name of ['tmp/posttrain-eval/../escape', 'tmp/posttrain-eval-other/escape'])
          await assert.rejects(
            overlayFiles(context).create(root + name, Buffer.from('x')),
            /UI_FILE_PATH_REFUSED/,
          )
      }
    }
  }
})
test('workbench read service requires session-owner scope before data access and never writes or leaks other sessions', async () => {
  const owned = store(),
    signal = new AbortController().signal
  const context = (key) => ({
    store: owned,
    session: { key, lane: 'main' },
    signal,
    tools: { invoke: async () => assert.fail('No generic UI render') },
  })
  const engine = new TrainingEngine(owned, async () => assert.fail('No platform API'), signal)
  for (const key of ['A', 'B']) {
    const record = engine.prepare(
      keyFor(context(key)),
      {
        projectId: '11111111-1111-4111-8111-111111111111',
        modelId: '22222222-2222-4222-8222-222222222222',
        datasetId: '33333333-3333-4333-8333-333333333333',
        modelName: `Model ${key}`,
        datasetName: `Data ${key}`,
        goal: 'SFT',
      },
      null,
    )
    assert.equal(await publishWorkbench(context(key), { executions: [record] }), true)
  }
  let runtimeReads = 0,
    storeReads = 0
  const readOnly = {
    ...owned,
    get(key) {
      storeReads++
      return owned.get(key)
    },
    scan(input) {
      storeReads++
      return owned.scan(input)
    },
    set() {
      assert.fail('Query cannot write')
    },
    delete() {
      assert.fail('Query cannot delete')
    },
    transaction() {
      assert.fail('Query cannot begin a write transaction')
    },
  }
  const service = workbenchReadService(async () => {
    runtimeReads++
    return { training: engine, cloud: { list: () => [] } }
  })
  const query = {
    store: readOnly,
    signal,
    sessionAccess: {
      async requireRead(id) {
        if (id !== 'A') throw Error('CAPABILITY_DENIED')
      },
    },
  }
  assert.equal(service.scope, 'profile')
  assert.equal(service.kind, 'query')
  assert.equal(
    new AjvJsonSchemaValidator().getValidator(service.inputSchema)({ sessionId: 'A', lane: 'other' }).valid,
    false,
  )
  await assert.rejects(service.handler({ sessionId: 'B' }, query), /CAPABILITY_DENIED/)
  assert.equal(runtimeReads, 0)
  assert.equal(storeReads, 0)
  await assert.rejects(
    service.handler({ sessionId: 'A' }, { ...query, sessionAccess: undefined }),
    /WORKBENCH_READ_UNAVAILABLE/,
  )
  const snapshot = await service.handler({ sessionId: 'A' }, query)
  assert.equal(snapshot.state, 'ready')
  assert.match(JSON.stringify(snapshot), /Model A/)
  assert.doesNotMatch(JSON.stringify(snapshot), /Model B/)
  const current = engine.list(keyFor(context('A')))[0]
  current.phase = 'running'
  current.observation = { trainer_summary: { global_step: 4, last_loss: 0.1 } }
  engine.save(current)
  const updated = await service.handler({ sessionId: 'A' }, query)
  const detail = await service.handler({ sessionId: 'A', runId: current.id }, query)
  assert.equal(detail.controls.detail.observation.trainer_summary.global_step, 4)
  const cross = engine.list(keyFor(context('B')))[0]
  assert.equal(
    (await service.handler({ sessionId: 'A', runId: cross.id }, query)).controls.detail,
    null,
    'Detail cannot select another scope',
  )
  assert.doesNotMatch(JSON.stringify(detail.controls.detail), /Model B|wakeBinding|idempotencyKey/)
  assert.notEqual(updated.revision, snapshot.revision)
  assert.ok(Object.values(updated.view.data).some((value) => value?.step === 4 && value?.loss === 0.1))
  const { saveDraft } = await import('../src/operations/workspace.ts')
  for (const tool of ['posttrain_plan', 'posttrain_eval_prepare', 'posttrain_cloud_prepare'])
    saveDraft(
      { ...context('A'), origin: 'visual' },
      {
        taskId: crypto.randomUUID(),
        expectedRevision: 0,
        tool,
        args:
          tool === 'posttrain_cloud_prepare'
            ? { request: { operation: 'deployment' } }
            : { modelId: 'new-selection' },
      },
    )
  const afterEditing = await service.handler({ sessionId: 'A' }, query)
  assert.deepEqual(
    afterEditing.view,
    updated.view,
    'Tab changes and selects cannot replace the current execution or add draft steps',
  )
  assert.equal(
    afterEditing.controls.tasks.filter((t) => t.savedDraft).length,
    3,
    'Form recovery stays available outside workflow history',
  )
  const output = '44444444-4444-4444-8444-444444444444'
  current.result = { versionId: output }
  engine.save(current)
  assert.equal(
    (await service.handler({ sessionId: 'A' }, query)).controls.refs.training[0].outputModelId,
    undefined,
    'An unfinished training record cannot claim an output',
  )
  current.phase = 'succeeded'
  engine.save(current)
  const successful = (await service.handler({ sessionId: 'A' }, query)).controls.refs.training[0]
  assert.equal(successful.outputModelId, output)
  assert.equal(successful.datasetId, current.spec.datasetId)
  current.result = { platform: { model_version_id: output } }
  engine.save(current)
  assert.equal(
    (await service.handler({ sessionId: 'A' }, query)).controls.refs.training[0].outputModelId,
    output,
    'Both validated result contracts identify their output',
  )
  current.result = { versionId: 'invalid' }
  engine.save(current)
  assert.equal(
    (await service.handler({ sessionId: 'A' }, query)).controls.refs.training[0].outputModelId,
    undefined,
  )
  const otherLane = { ...context('A'), session: { key: 'A', lane: 'other' } }
  assert.equal(readWorkbench(otherLane).state, 'empty')
})

test('shared visual drafts synchronize conversation changes, preserve conflicts, and isolate sessions and lanes', async () => {
  const { saveDraft, workspaceState } = await import('../src/operations/workspace.ts')
  const { defineOperation } = await import('../src/operations/context.ts')
  const { Type } = await import('@sinclair/typebox')
  const owned = store(),
    signal = new AbortController().signal
  const context = (key) => ({
    store: owned,
    session: { key, lane: 'main', workspaceRoot: '/synthetic' },
    signal,
    fs: {},
    tools: { invoke: async () => assert.fail('No remote calls') },
  })
  const A = context('A'),
    B = context('B'),
    taskId = '11111111-1111-4111-8111-111111111111'
  const args = { projectId: '22222222-2222-4222-8222-222222222222', path: 'first.jsonl' }
  saveDraft(
    { ...A, origin: 'visual' },
    { taskId, expectedRevision: 0, tool: 'posttrain_upload_prepare', args },
  )
  assert.equal(workspaceState(A).selectedTask.args.path, 'first.jsonl')
  assert.equal(workspaceState(A).selectedTask.title, '上传训练集')
  const { observeOperation } = await import('../src/operations/workspace.ts')
  const upload = { ...args, purpose: 'evaluation', format: 'benchmark-cases-v1' }
  const evalContext = context('eval')
  saveDraft(evalContext, { taskId, expectedRevision: 0, tool: 'posttrain_upload_prepare', args: upload })
  assert.equal(workspaceState(evalContext).selectedTask.title, '上传评测数据')
  observeOperation(evalContext, 'posttrain_upload_prepare', upload, {
    kind: 'upload',
    runId: crypto.randomUUID(),
    specDigest: 'a'.repeat(64),
    phase: 'prepared',
  })
  assert.equal(workspaceState(evalContext).tasks[0].title, '上传评测数据')
  assert.equal(
    readWorkbench(A, { tasks: workspaceState(A).tasks }).state,
    'empty',
    'Autosaved form inputs are not workflow operations',
  )
  const legacyKey = `workbench-entry:${keyFor(A)}:draft-${taskId}`
  owned.set(legacyKey, {
    id: `draft-${taskId}`,
    group: `draft-${taskId}`,
    version: 1,
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
    phase: 'draft',
    view: { ...fixture(), title: '操作草稿', summary: '草稿已保存，尚未执行' },
  })
  assert.equal(readWorkbench(A).state, 'empty', 'Previously persisted draft steps are hidden too')
  assert.ok(owned.get(legacyKey), 'Read projection preserves historical storage and editable drafts')
  assert.equal(workspaceState(B).tasks.length, 0)
  assert.equal(workspaceState({ ...A, session: { ...A.session, lane: 'other' } }).tasks.length, 0)
  const prepare = defineOperation({
    name: 'posttrain_upload_prepare',
    description: 'Synthetic shared prepare',
    parameters: Type.Object({ projectId: Type.String(), path: Type.String() }),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
      replay: 'idempotent',
      requiresApproval: 'never',
    },
    async execute() {
      return {
        content: [],
        structured: {
          runId: '33333333-3333-4333-8333-333333333333',
          specDigest: 'a'.repeat(64),
          phase: 'prepared',
          kind: 'upload',
        },
      }
    },
  })
  await prepare.execute({ ...args, path: 'from-conversation.jsonl' }, A)
  const changed = workspaceState(A).selectedTask
  assert.equal(changed.id, taskId)
  assert.equal(changed.source, 'conversation')
  assert.equal(changed.args.path, 'from-conversation.jsonl')
  assert.equal(changed.canExecute, true)
  assert.throws(
    () => saveDraft({ ...A, origin: 'visual' }, { taskId, expectedRevision: 1, tool: prepare.name, args }),
    /REVISION_CONFLICT/,
  )
  saveDraft(
    { ...A, origin: 'visual' },
    {
      taskId,
      expectedRevision: changed.revision,
      tool: prepare.name,
      args: { ...args, path: 'edited-after-prepare.jsonl' },
    },
  )
  assert.equal(
    workspaceState(A).selectedTask.canExecute,
    false,
    'Editing cannot execute a request prepared from old inputs',
  )
  const training = defineOperation({
    name: 'posttrain_training_prepare',
    description: 'Synthetic training preparation only',
    parameters: Type.Object({}),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
      replay: 'idempotent',
      requiresApproval: 'never',
    },
    async execute() {
      return {
        content: [],
        structured: {
          id: '44444444-4444-4444-8444-444444444444',
          digest: 'b'.repeat(64),
          phase: 'prepared',
          kind: 'training',
          spec: { trainingOptions: { learning_rate: 0.001 } },
        },
      }
    },
  })
  await training.execute({}, A)
  assert.equal(workspaceState(A).selectedTask.run.specDigest, 'b'.repeat(64))
  assert.equal(workspaceState(A).selectedTask.run.platformDefaults, false)
  assert.equal(workspaceState(A).selectedTask.canExecute, true)
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const delayed = defineOperation({
    name: 'posttrain_training_prepare',
    description: 'Synthetic delayed prepare',
    parameters: Type.Object({}),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
      replay: 'idempotent',
      requiresApproval: 'never',
    },
    async execute() {
      await gate
      return {
        content: [],
        structured: {
          id: '55555555-5555-4555-8555-555555555555',
          digest: 'c'.repeat(64),
          phase: 'prepared',
          kind: 'training',
          spec: {},
        },
      }
    },
  })
  const original = workspaceState(A).selectedTask,
    pending = delayed.execute({}, A)
  saveDraft(
    { ...A, origin: 'visual' },
    { taskId: original.id, expectedRevision: original.revision, tool: original.tool, args: {} },
  )
  release()
  await pending
  assert.equal(
    workspaceState({ ...A, workbenchTaskId: original.id }).selectedTask.revision,
    original.revision + 1,
    'Late prepare cannot overwrite a newer saved draft',
  )
  assert.notEqual(workspaceState(A).selectedTask.id, original.id, 'Late prepare gets its own result task')
  const before = workspaceState(A)
  assert.equal(workspaceState(B).tasks.length, 0)
  assert.deepEqual(workspaceState(A), before, 'Readers never mutate drafts')

  // A new training draft is a new intent, even when the eventual model/data are identical.
  // Never deduplicate it to a completed or unknown earlier submission.
  const { begin, read: readPlan, save: savePlan } = await import('../src/planning/state.ts')
  for (const phase of ['succeeded', 'unknown']) {
    const R = context('repeat-' + phase),
      scope = keyFor(R)
    const { plan: oldPlan } = begin(R, {
      action: 'start',
      projectId: args.projectId,
      modelId: taskId,
      datasetId: args.projectId,
      goal: 'Original goal',
      successCriteria: 'Review',
      method: 'SFT',
    })
    oldPlan.phase = 'confirmed-draft'
    oldPlan.confirmation = { text: 'Confirmed original configuration', at: new Date().toISOString() }
    oldPlan.executionReady = true
    owned.set(scope, oldPlan)
    const engine = new TrainingEngine(
      owned,
      async () => assert.fail('Draft creation must not call the platform'),
      signal,
    )
    const spec = {
      projectId: args.projectId,
      modelId: taskId,
      datasetId: args.projectId,
      projectName: 'Synthetic project',
      modelName: 'Synthetic model',
      datasetName: 'Synthetic dataset',
      modelPage: 1,
      datasetPage: 1,
      goal: 'Original goal',
      successCriteria: 'Review',
      planId: oldPlan.id,
    }
    const prior = engine.prepare(scope, spec, null)
    prior.phase = phase
    engine.save(prior)
    await publishWorkbench(R, { plan: oldPlan, executions: [prior] })
    const historical = readWorkbench(R).view,
      oldRecord = engine.get(scope, prior.id),
      newTask = crypto.randomUUID()
    const first = saveDraft(
      { ...R, origin: 'visual' },
      {
        taskId: newTask,
        expectedRevision: 0,
        tool: 'posttrain_plan',
        args: { action: 'start', projectId: args.projectId },
      },
    )
    const next = readPlan(R)
    assert.notEqual(next.id, oldPlan.id, 'Explicitly starting a new draft must rotate the plan identity')
    assert.equal(next.confirmation, null)
    assert.equal(next.executionReady, false)
    assert.equal(next.modelId, null)
    assert.equal(next.datasetId, null)
    assert.equal(next.request.goal, '')
    assert.ok(next.revision > oldPlan.revision, 'Revision fences stay monotonic across new plans')
    assert.throws(
      () => begin(R, { action: 'confirm', expectedRevision: oldPlan.revision, confirmation: 'Old approval' }),
      /REVISION_CONFLICT/,
    )
    assert.throws(() => savePlan(R, oldPlan), /OPERATION_SUPERSEDED/)
    saveDraft(
      { ...R, origin: 'visual' },
      {
        taskId: newTask,
        expectedRevision: first.revision,
        tool: 'posttrain_plan',
        args: {
          action: 'start',
          projectId: args.projectId,
          modelId: taskId,
          datasetId: args.projectId,
          goal: 'Another goal',
        },
      },
    )
    assert.equal(readPlan(R).id, next.id, 'Autosaves of the same new draft cannot create further plans')
    assert.equal(readPlan(R).confirmation, null)
    assert.equal(readPlan(R).executionReady, false)
    assert.deepEqual(
      readWorkbench(R).view,
      historical,
      'Starting a draft must preserve all earlier progress records',
    )
    const repeated = engine.prepare(scope, { ...spec, planId: next.id }, null)
    assert.notEqual(repeated.id, prior.id)
    assert.notEqual(repeated.digest, prior.digest)
    assert.equal(
      engine.prepare(scope, { ...spec, planId: next.id }, null).id,
      repeated.id,
      'Retrying this new intent is still idempotent',
    )
    assert.deepEqual(
      engine.get(scope, prior.id),
      oldRecord,
      'An old completed/unknown execution is never reset or replaced',
    )
  }
})

test('transient reads enforce account and workspace scope without persisting tickets or catalogs', async () => {
  const { uiServices } = await import('../src/ui/actions.ts')
  const { projectReadTool } = await import('../src/project-tools.ts')
  const { consoleActor } = await import('../src/operations/console.ts')
  const owned = store(),
    workspaceId = crypto.randomUUID(),
    loginEpoch = crypto.randomUUID()
  const actor = { id: 'user', org: 'local', role: 'user' }
  const c = { actor, source: 'client-web', store: owned, admission: {}, signal: new AbortController().signal }
  owned.set('console-space:' + workspaceId, { id: workspaceId, owner: consoleActor(c) })
  const target = { kind: 'deployment', projectId: crypto.randomUUID(), taskId: crypto.randomUUID() }
  let allowed = false
  let failDataset = false
  let switchOnRead = false
  let activeLogin = loginEpoch
  const requests = []
  const tool = projectReadTool(async () => ({
    query: async (_, name, args) => {
      requests.push([name, args])
      if (switchOnRead && name === 'list_training_resources') activeLogin = crypto.randomUUID()
      if (failDataset && name === 'list_datasets') throw Error('sensitive debug text')
      if (name === 'list_projects') return { name, items: allowed ? [{ projectId: target.projectId }] : [] }
      if (name === 'read_workload_observation') return { ...args, state: 'deleted' }
      return { name, ...args }
    },
  }))
  const lookup = uiServices(
    async () => ({ auth: { require: () => ({ epoch: activeLogin }) }, uiStore: owned }),
    [tool],
    () => assert.fail('No ticket'),
  ).find((s) => s.name === 'posttrain.console.lookup')
  assert.ok(lookup, 'single-step lookup unavailable')
  assert.equal(lookup.kind, 'query')
  delete c.admission
  const input = { workspaceId, loginEpoch, query: 'list_projects', args: {} }
  const reply = await lookup.handler(input, c)
  assert.equal(reply.result.structured.name, 'list_projects')
  assert.ok(reply.timing.queryMs >= 0)
  const card = { ...input, target, sentAtMs: Date.now() - 50 }
  const denied = await lookup.handler(card, c)
  assert.equal(denied.result.structured.linkedObservation, undefined)
  assert.deepEqual(
    requests.map(([name]) => name),
    ['list_projects', 'list_projects'],
  )
  allowed = true
  const linked = await lookup.handler(card, c)
  assert.equal(linked.result.structured.linkedObservation?.workloadId, target.taskId)
  assert.equal(linked.result.structured.linkedDetail.deploymentId, target.taskId)
  assert.ok(linked.timing.dispatchMs >= 50)
  const evaluation = await lookup.handler({ ...card, target: { ...target, kind: 'evaluation' } }, c)
  assert.equal(evaluation.result.structured.linkedDetail.cloudJobId, target.taskId)
  await assert.rejects(
    lookup.handler({ ...card, target: { ...target, taskId: 'bad' } }, c),
    /UI_INPUT_INVALID/,
  )
  await assert.rejects(lookup.handler({ ...card, query: 'list_workloads' }, c), /UI_INPUT_INVALID/)
  const options = await lookup.handler(
    { ...input, query: 'list_datasets', args: { projectId: target.projectId, page: 1 } },
    c,
  )
  assert.equal(options.result.structured.name, 'list_datasets')
  const recipe = await lookup.handler(
    { ...input, query: 'list_training_recipes', args: { projectId: target.projectId } },
    c,
  )
  assert.equal(recipe.result.structured.name, 'list_training_recipes')
  const projectId = target.projectId
  const sources = [
    'list_base_models',
    'list_datasets',
    'list_training_resources',
    'list_training_recipes',
    'read_training_inputs',
  ]
  const form = { ...input, query: 'read_training_form', args: { projectId, sources } }
  const batch = await lookup.handler(form, c)
  assert.deepEqual(requests.slice(-5), [
    ['list_base_models', { page: 1, availability: 'prepared' }],
    ['list_datasets', { projectId, page: 1 }],
    ...sources.slice(2).map((name) => [name, { projectId }]),
  ])
  for (const name of sources) assert.equal(batch.result.structured[name].value.name, name)
  assert.equal(batch.result.structured.list_base_models.value.projectId, undefined)
  for (const [query, expected, forbidden] of [
    [
      'read_deployment_form',
      [
        ['list_project_models', { projectId, page: 1 }],
        ['list_base_models', { page: 1, availability: 'deployable' }],
        ['read_serving_profiles', { projectId }],
        ['read_capacity', { projectId }],
      ],
      'list_deployments',
    ],
    [
      'read_evaluation_form',
      [
        ['list_deployments', { projectId, page: 1 }],
        ['list_project_benchmarks', { projectId, page: 1 }],
        ['list_benchmark_resource_profiles', { projectId }],
        ['read_capacity', { projectId }],
      ],
      'read_serving_profiles',
    ],
  ]) {
    const args = { projectId, sources: expected.map(([name]) => name) }
    const result = await lookup.handler({ ...input, query, args }, c)
    assert.deepEqual(requests.slice(-expected.length), expected)
    for (const [name] of expected) assert.equal(result.result.structured[name].value.name, name)
    const count = requests.length
    await assert.rejects(
      lookup.handler({ ...input, query, args: { projectId, sources: ['read_capacity', forbidden] } }, c),
      /UI_INPUT_INVALID/,
    )
    assert.equal(requests.length, count)
  }
  failDataset = true
  const partial = await lookup.handler({ ...form, args: { projectId, sources: sources.slice(0, 2) } }, c)
  assert.equal(partial.result.structured.list_base_models.value.name, 'list_base_models')
  assert.deepEqual(partial.result.structured.list_datasets, { code: 'QUERY_UNAVAILABLE' })
  assert.equal(partial.result.structured.list_training_recipes, undefined)
  assert.ok(!JSON.stringify(partial).includes('sensitive debug text'))
  for (const args of [
    { projectId, sources: ['list_projects'] },
    { projectId, sources: [] },
    { projectId, sources: ['list_datasets', 'list_datasets'] },
    { projectId: 'bad', sources },
    { projectId, sources, override: true },
  ]) {
    await assert.rejects(lookup.handler({ ...form, args }, c), /UI_INPUT_INVALID/)
  }
  switchOnRead = true
  await assert.rejects(lookup.handler(form, c), /LOGIN_CHANGED/)
  switchOnRead = false
  await assert.rejects(lookup.handler(form, c), /LOGIN_CHANGED/)
  await assert.rejects(
    lookup.handler({ ...form, loginEpoch: activeLogin }, { ...c, signal: AbortSignal.abort() }),
    { name: 'AbortError' },
  )
  activeLogin = loginEpoch
  for (const [query, args] of Object.entries({
    list_project_members: { projectId },
    list_project_invitations: {},
    list_failure_events: { projectId, workloadId: target.taskId },
    read_workload_trace: { projectId, traceId: 'b'.repeat(32) },
    read_benchmark_import: { projectId, importId: target.taskId },
    read_model_training_result: { projectId, modelVersionId: target.taskId },
  })) {
    const response = await lookup.handler({ ...input, query, args }, c)
    assert.equal(response.result.structured.name, query)
    assert.deepEqual(requests.at(-1), [query, args])
  }
  assert.equal(owned.scan({ prefix: '' }).rows.length, 1)
  await assert.rejects(lookup.handler({ ...input, loginEpoch: crypto.randomUUID() }, c), /LOGIN_CHANGED/)
  await assert.rejects(lookup.handler(input, { ...c, actor: { ...actor, id: 'other' } }), /ACCESS_DENIED/)
  await assert.rejects(lookup.handler({ ...input, query: 'list_project_tokens' }, c), /UI_INPUT_INVALID/)
  await assert.rejects(lookup.handler({ ...input, query: 'posttrain_cloud_execute' }, c), /UI_INPUT_INVALID/)
})

test('UI requests bind authenticated session and actor, refuse stale drafts and never replace native approval with input flags', async () => {
  const { uiServices } = await import('../src/ui/actions.ts')
  const { defineOperation } = await import('../src/operations/context.ts')
  const { workspaceState, saveDraft } = await import('../src/operations/workspace.ts')
  const { Type } = await import('@sinclair/typebox')
  const { checkServiceDef } = await import('@agnes/extension-api')
  const managed = store(),
    owned = store(),
    signal = new AbortController().signal
  const actor = { id: 'synthetic-user', org: 'local', role: 'user', deptPath: [], attrs: {} }
  let effects = 0
  const tool = defineOperation({
    name: 'synthetic_effect',
    description: 'Synthetic controlled effect',
    parameters: Type.Object({ value: Type.String() }, { additionalProperties: false }),
    meta: {
      isReadOnly: false,
      isDestructive: true,
      isConcurrencySafe: false,
      isOpenWorld: true,
      replay: 'idempotent',
      requiresApproval: 'always',
    },
    async execute() {
      effects++
      return { content: [], structured: { done: true } }
    },
  })
  const all = uiServices(
    async () => ({ uiStore: managed }),
    [tool],
    (ticket, c) => ({
      store: c.store,
      session: ticket.session,
      signal: c.signal,
      fs: {},
      timeoutMs: 1000,
      approval: c.admission?.approval,
      tools: { invoke: async () => assert.fail('No side tools') },
      origin: 'visual',
      workbenchTaskId: ticket.taskId,
    }),
  )
  for (const service of all) assert.equal(checkServiceDef(service).ok, true, service.name)
  const get = (name) => all.find((s) => s.name === `posttrain.ui.${name}`)
  const base = {
    signal,
    source: 'client-web',
    actor,
    session: { key: 'A', lane: 'main', workspaceRoot: '/synthetic', turn: 0, step: 0 },
    store: owned,
  }
  const bind = (args, over = {}) =>
    get('bind').handler(
      {
        operationId: crypto.randomUUID(),
        taskId: '11111111-1111-4111-8111-111111111111',
        expectedRevision: 0,
        tool: tool.name,
        args,
        action: 'invoke',
        ...over,
      },
      base,
    )
  assert.deepEqual(await bind({ value: 'x', approved: true }), { error: 'UI_INPUT_INVALID' })
  const request = await bind({ value: 'x' })
  assert.equal(request.service, 'posttrain.ui.execute')
  await assert.rejects(get('execute').handler({ ticketId: request.ticketId }, base), /NATIVE_APPROVAL/)
  assert.equal(effects, 0)
  await assert.rejects(
    get('execute').prepare({ ticketId: request.ticketId }, { ...base, actor: { ...actor, id: 'other' } }),
    /DENIED/,
  )
  const prepared = await get('execute').prepare({ ticketId: request.ticketId }, base)
  const proof = {
    operationId: request.operationId,
    prepared,
    approval: { requestId: 'synthetic-approval', subjectRevision: 'fixed', answeredBy: actor },
  }
  await get('execute').handler({ ticketId: request.ticketId }, { ...base, admission: proof })
  assert.equal(effects, 1)
  saveDraft(
    { ...base, origin: 'visual' },
    {
      taskId: '11111111-1111-4111-8111-111111111111',
      expectedRevision: 0,
      tool: tool.name,
      args: { value: 'latest' },
    },
  )
  const stale = await bind({ value: 'another' })
  await assert.rejects(get('execute').prepare({ ticketId: stale.ticketId }, base), /REVISION_CONFLICT/)
  assert.equal(effects, 1)
  assert.equal(workspaceState({ ...base, session: { ...base.session, key: 'B' } }).tasks.length, 0)
})

test('authenticated workbench can resume only its own default space without opening it again', async () => {
  const { consoleServices } = await import('../src/operations/console.ts')
  const { loginServices } = await import('../src/auth/services.ts')
  const { accountStore } = await import('../src/auth/account-store.ts')
  const base = {
    store: store(),
    actor: { id: 'A', org: 'local', role: 'user' },
    source: 'client-web',
    admission: {},
  }
  let subject = 'a'.repeat(64)
  const scoped = (s) => accountStore(s, subject, false, new AbortController().signal)
  const auth = {
    status: () => ({ authenticated: true, state: 'authenticated' }),
    require: () => ({ scoped }),
  }
  const status = loginServices(async () => ({ auth })).find((s) => s.name === 'posttrain.auth.status')
  const resume = async (c = base) => (await status.handler({}, c)).defaultWorkspaceId
  assert.equal(await resume(), undefined)
  const { workspace } = await consoleServices()
    .find((s) => s.name === 'posttrain.console.open')
    .handler({}, { ...base, store: scoped(base.store) })
  assert.equal(await resume(), workspace.id, 'existing owned workspace requires an extra open')
  assert.equal(await resume({ ...base, actor: { ...base.actor, id: 'B' } }), undefined)
  subject = 'b'.repeat(64)
  assert.equal(await resume(), undefined)
  subject = 'a'.repeat(64)
  scoped(base.store).delete('console-space:' + workspace.id)
  assert.equal(await resume(), undefined)
})

test('independent console publishes live recipe retries only to the originating login and clears them on recovery', async (t) => {
  const { consoleServices } = await import('../src/operations/console.ts')
  const { uiServices } = await import('../src/ui/actions.ts')
  const { projectReadTool } = await import('../src/project-tools.ts')
  const { RequestError } = await import('../src/training/http.ts')
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10000 })
  const base = {
    store: store(),
    signal: new AbortController().signal,
    actor: { id: 'synthetic', org: 'local', role: 'user' },
    source: 'client-web',
    admission: { operationId: crypto.randomUUID() },
  }
  const { workspace } = await consoleServices()
    .find((s) => s.name === 'posttrain.console.open')
    .handler({}, base)
  const workspaceId = workspace.id,
    operationId = crypto.randomUUID()
  let cold = true,
    epoch = 'initial'
  const runtime = {
    uiStore: store(),
    auth: { require: () => ({ epoch }) },
    training: { list: () => [] },
    cloud: { list: () => [] },
    async query() {
      if (cold) throw new RequestError('recipe_observation_unavailable', 'rejected', 503)
      return { items: [{ recipeId: 'fresh' }] }
    },
  }
  const defs = uiServices(
    async () => runtime,
    [projectReadTool(async () => runtime)],
    (ticket, c) => ({ ...c, operationScope: ticket.scope, origin: 'visual', workbenchTaskId: ticket.taskId }),
  )
  const service = (name) => defs.find((s) => s.name === name)
  const status = workbenchReadService(async () => runtime, true)
  const pending = async () =>
    (await status.handler({ workspaceId }, base)).controls.pending.filter((row) => row.retryingRecipe)
  const ticket = await service('posttrain.console.bind').handler(
    {
      workspaceId,
      operationId,
      taskId: crypto.randomUUID(),
      expectedRevision: 0,
      tool: 'posttrain_project_read',
      args: { query: 'list_training_recipes', args: { projectId: crypto.randomUUID() } },
      action: 'invoke',
    },
    base,
  )
  const normalQuery = runtime.query
  for (const [status, code, query = 'list_project_tokens', reason = 'PRIVATE_UPSTREAM_DETAILS'] of [
    [403, 'CREDENTIALS_FORBIDDEN'],
    [404, 'CREDENTIALS_NOT_FOUND'],
    [503, 'CREDENTIALS_UNAVAILABLE'],
    [503, 'PROJECT_READ_UNAVAILABLE', 'list_project_invitations'],
    [403, 'PROJECT_READ_FORBIDDEN', 'list_project_members'],
  ]) {
    runtime.query = async () => {
      throw new RequestError(reason, 'rejected', status)
    }
    if (query !== 'list_project_tokens') {
      const response = await service('posttrain.console.lookup').handler(
        {
          workspaceId,
          loginEpoch: epoch,
          query,
          args: query === 'list_project_members' ? { projectId: crypto.randomUUID() } : {},
        },
        { ...base, admission: undefined },
      )
      assert.deepEqual(response.result, { isError: true, structured: { code } })
      assert.doesNotMatch(JSON.stringify(response), /PRIVATE_UPSTREAM/)
    }
    const id = crypto.randomUUID()
    const bound = await service('posttrain.console.bind').handler(
      {
        workspaceId,
        operationId: id,
        taskId: crypto.randomUUID(),
        expectedRevision: 0,
        tool: 'posttrain_project_read',
        args: { query, args: query === 'list_project_invitations' ? {} : { projectId: crypto.randomUUID() } },
        action: 'invoke',
      },
      base,
    )
    const output = await service(bound.service).handler(
      { ticketId: bound.ticketId },
      { ...base, admission: { operationId: id } },
    )
    assert.equal(output.error, code)
    assert.doesNotMatch(JSON.stringify(output), /PRIVATE_UPSTREAM/)
  }
  runtime.query = normalQuery
  const response = service(ticket.service).handler(
    { ticketId: ticket.ticketId },
    { ...base, admission: { operationId } },
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    (await pending()).map((row) => row.operationId),
    [operationId],
  )
  epoch = 'other'
  assert.deepEqual(await pending(), [])
  epoch = 'initial'
  cold = false
  t.mock.timers.tick(2000)
  assert.equal((await response).result.structured.items[0].recipeId, 'fresh')
  assert.deepEqual(await pending(), [])
})

test('independent console owns tasks without sessions, ignores legacy links and retains isolation and native approval', async () => {
  const { consoleServices, requireConsole } = await import('../src/operations/console.ts')
  const { uiServices } = await import('../src/ui/actions.ts')
  const { defineOperation } = await import('../src/operations/context.ts')
  const { saveDraft, workspaceState } = await import('../src/operations/workspace.ts')
  const { Type } = await import('@sinclair/typebox')
  const { checkServiceDef } = await import('@agnes/extension-api')
  const owned = store(),
    managed = store(),
    signal = new AbortController().signal,
    actor = { id: 'console-user', org: 'local', role: 'user', deptPath: [], attrs: {} }
  const base = {
    store: owned,
    signal,
    actor,
    source: 'client-web',
    admission: { operationId: crypto.randomUUID() },
    fs: { stat: () => assert.fail('No Host filesystem'), read: () => assert.fail('No Host filesystem') },
  }
  const services = consoleServices()
  const service = (name) => services.find((s) => s.name === 'posttrain.console.' + name)
  for (const def of services) assert.equal(checkServiceDef(def).ok, true, def.name)
  const { workspace } = await service('create').handler({ title: 'Independent task' }, base)
  assert.equal('session' in workspace, false)
  assert.equal(
    (await service('open').handler({}, base)).workspace.id,
    workspace.id,
    'Default console reuses the existing independent space',
  )
  assert.equal(
    (await service('open').handler({}, base)).workspace.id,
    workspace.id,
    'Reopening without a session is idempotent',
  )
  assert.equal((await service('list').handler({}, base)).workspaces.length, 1)
  const other = { ...base, actor: { ...actor, id: 'another-user' } }
  assert.equal((await service('list').handler({}, other)).workspaces.length, 0)
  assert.throws(() => requireConsole(other, workspace.id), /DENIED/)
  let effects = 0
  const tool = defineOperation({
    name: 'posttrain_upload_prepare',
    description: 'Synthetic operation through the same domain executor',
    parameters: Type.Object({ path: Type.String() }),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
      replay: 'idempotent',
      requiresApproval: 'never',
    },
    async execute(input, context) {
      assert.equal((await context.fs.stat(input.path)).size, file.size)
      return {
        content: [],
        structured: {
          runId: '66666666-6666-4666-8666-666666666666',
          specDigest: 'd'.repeat(64),
          phase: 'prepared',
          kind: 'upload',
        },
      }
    },
  })
  const controlled = defineOperation({
    name: 'synthetic_effect',
    description: 'Synthetic native-approved operation',
    parameters: Type.Object({}),
    meta: {
      isReadOnly: false,
      isDestructive: true,
      isConcurrencySafe: false,
      isOpenWorld: true,
      replay: 'idempotent',
      requiresApproval: 'always',
    },
    async execute() {
      effects++
      return { content: [], structured: { done: true } }
    },
  })
  const defs = uiServices(
    async () => ({ uiStore: managed }),
    [tool, controlled],
    (ticket, c) => ({
      store: c.store,
      operationScope: ticket.scope,
      session: ticket.session,
      signal: c.signal,
      fs: c.fs,
      timeoutMs: 1000,
      approval: c.admission?.approval,
      tools: { invoke: async () => assert.fail('No external API') },
      origin: 'visual',
      workbenchTaskId: ticket.taskId,
    }),
  )
  const ui = (name) => defs.find((s) => s.name === name)
  const taskId = crypto.randomUUID()
  const { ingestFile } = await import('../src/ui/file-ingest.ts')
  const { inspectJsonData } = await import('@agnes/protocol')
  const { fileBytes } = await import('../src/operations/files.ts')
  const limit = 4 * 1024 * 1024
  const sample = Buffer.from(
    JSON.stringify({ instruction: '示例', input: '问'.repeat(120), output: '答' }) + '\n',
  )
  const bytes = Buffer.alloc(limit, ' ')
  bytes.fill(sample, 0, Math.floor(limit / sample.length) * sample.length)
  const file = new File([bytes], 'data.jsonl')
  const validChunk = new AjvJsonSchemaValidator().getValidator(ui('posttrain.console.ingest').inputSchema)
  await assert.rejects(ingestFile({ file: new File([bytes, ' '], 'too-big.jsonl') }), /4 MiB/)
  const transfers = []
  const picked = await ingestFile({
    file,
    workspaceId: workspace.id,
    training: true,
    isCurrent: () => true,
    setNotice: () => {},
    async localEffect(name, input, admission) {
      assert.ok(
        inspectJsonData({ input, presentation: { service: name } }, 131072).ok,
        'File chunk exceeds the AGH prepared effect limit',
      )
      transfers.push(input)
      assert.equal(validChunk(input).valid, true)
      assert.equal(validChunk({ ...input, size: limit + 1 }).valid, false)
      const output = await ui(name).handler(input, { ...base, admission })
      assert.equal(output.localOnly, true)
      return { state: 'completed', output }
    },
  })
  assert.deepEqual(fileBytes(managed, workspace.scope, picked.path), bytes)
  assert.match(picked.path, /posttrain-file:/)
  assert.equal(transfers.length, 1, 'Repeated 4 MiB sample should fit in one local request')
  assert.ok(transfers[0].gzipSize < limit)
  const compressed = transfers[0]
  for (const [patch, code] of [
    [{ size: limit - 1 }, /UI_FILE_DIGEST_MISMATCH/],
    [{ sha256: '0'.repeat(64) }, /UI_FILE_DIGEST_MISMATCH/],
    [{ data: Buffer.alloc(compressed.gzipSize).toString('base64') }, /UI_FILE_DIGEST_MISMATCH/],
  ]) {
    const invalid = { ...compressed, fileId: crypto.randomUUID(), ...patch }
    assert.match((await ui('posttrain.console.ingest').handler(invalid, base)).error, code)
    assert.equal(
      fileBytes(managed, workspace.scope, 'posttrain-file://' + invalid.fileId + '/' + invalid.name),
      undefined,
    )
  }
  // A browser without gzip must still transfer a full-size part and a tail, in order.
  const original = globalThis.CompressionStream
  const fallback = Buffer.alloc(100 * 1024, ' ')
  fallback.fill(sample, 0, Math.floor(fallback.length / sample.length) * sample.length)
  const received = []
  try {
    globalThis.CompressionStream = undefined
    const raw = await ingestFile({
      file: new File([fallback], '测'.repeat(174) + '.jsonl'),
      workspaceId: workspace.id,
      training: true,
      isCurrent: () => true,
      setNotice: (_, progress) => received.push(progress.received),
      async localEffect(name, input, admission) {
        assert.equal(input.gzipSize, undefined)
        assert.ok(inspectJsonData({ input, presentation: { service: name } }, 131072).ok)
        assert.equal(validChunk(input).valid, true)
        if (input.offset) {
          const wrong = await ui(name).handler({ ...input, offset: input.offset - 1 }, base)
          assert.equal(wrong.error, 'UI_FILE_OFFSET_CONFLICT')
        }
        return { state: 'completed', output: await ui(name).handler(input, { ...base, admission }) }
      },
    })
    assert.deepEqual(received, [90 * 1024, fallback.length])
    assert.deepEqual(fileBytes(managed, workspace.scope, raw.path), fallback)
  } finally {
    globalThis.CompressionStream = original
  }
  const bind = async (name, args, action = 'invoke', expectedRevision = 0, context = base) =>
    ui('posttrain.console.bind').handler(
      {
        workspaceId: workspace.id,
        operationId: crypto.randomUUID(),
        taskId,
        expectedRevision,
        tool: name,
        args,
        action,
      },
      context,
    )
  const denied = await bind(tool.name, { path: picked.path }, 'invoke', 0, other)
  assert.match(denied.error, /DENIED/)
  assert.equal((await bind(tool.name, { path: '/arbitrary/secret' })).error, 'CONSOLE_PICK_FILE_REQUIRED')
  const large = await ui('posttrain.console.bind').handler(
    {
      workspaceId: workspace.id,
      workspaceFile: true,
      operationId: crypto.randomUUID(),
      taskId: crypto.randomUUID(),
      expectedRevision: 0,
      tool: tool.name,
      args: { path: '/synthetic/large.jsonl' },
      action: 'invoke',
    },
    base,
  )
  assert.equal(large.error, 'CONSOLE_PICK_FILE_REQUIRED')
  const deniedLarge = await ui('posttrain.console.bind').handler(
    {
      workspaceId: workspace.id,
      workspaceFile: true,
      operationId: crypto.randomUUID(),
      taskId: crypto.randomUUID(),
      expectedRevision: 0,
      tool: tool.name,
      args: { path: '/synthetic/large.jsonl' },
      action: 'invoke',
    },
    other,
  )
  assert.match(deniedLarge.error, /DENIED/)

  const ticket = await bind(tool.name, { path: picked.path })
  const prepared = await ui(ticket.service).handler(
    { ticketId: ticket.ticketId },
    { ...base, admission: { operationId: ticket.operationId } },
  )
  assert.equal(prepared.result.structured.phase, 'prepared')
  assert.equal(workspaceState({ store: owned, operationScope: workspace.scope }).tasks.length, 1)
  const query = workbenchReadService(
    async () => ({ training: { list: () => [] }, cloud: { list: () => [] } }),
    true,
  )
  assert.equal((await query.handler({ workspaceId: workspace.id }, base)).controls.selectedTask.id, taskId)
  await assert.rejects(query.handler({ workspaceId: workspace.id }, other), /DENIED/)
  assert.equal(service('link'), undefined)
  assert.equal(service('connect'), undefined)
  assert.equal((await query.handler({ workspaceId: workspace.id }, base)).controls.assistance, undefined)
  const A = { ...base, session: { key: 'A', lane: 'main', workspaceRoot: '/synthetic' } }
  const { bindingKey } = await import('../src/planning/state.ts')
  owned.set(bindingKey('A'), { workspaceId: workspace.id, scope: workspace.scope })
  assert.notEqual(keyFor(A), workspace.scope, 'Legacy links cannot redirect ordinary chat operations')
  assert.equal(workspaceState(A).tasks.length, 0)
  saveDraft(
    { ...A, origin: 'conversation' },
    {
      taskId: crypto.randomUUID(),
      expectedRevision: 0,
      tool: tool.name,
      args: { path: 'conversation-edit' },
    },
  )
  assert.notEqual(workspaceState(A).selectedTask.id, taskId)
  assert.equal(workspaceState({ ...A, session: { ...A.session, key: 'B' } }).tasks.length, 0)
  assert.equal(workspaceState({ ...A, session: { ...A.session, lane: 'other' } }).tasks.length, 0)
  assert.equal(
    (await query.handler({ workspaceId: workspace.id }, base)).controls.selectedTask.args.path,
    picked.path,
  )
  const record = await bind(
    controlled.name,
    {},
    'invoke',
    workspaceState({ store: owned, operationScope: workspace.scope }).selectedTask.revision,
  )
  const execute = ui('posttrain.ui.execute')
  await assert.rejects(execute.handler({ ticketId: record.ticketId }, base), /NATIVE_APPROVAL/)
  const frozen = await execute.prepare({ ticketId: record.ticketId }, base)
  const native = {
    operationId: record.operationId,
    prepared: frozen,
    approval: { requestId: 'native-console', subjectRevision: 'revision', answeredBy: actor },
  }
  await execute.handler({ ticketId: record.ticketId }, { ...base, admission: native })
  assert.equal(effects, 1)
  await execute.handler({ ticketId: record.ticketId }, { ...base, admission: native })
  assert.equal(effects, 1, 'Receipt replays cannot repeat effects')
  assert.equal(
    (await service('open').handler({}, base)).workspace.id,
    workspace.id,
    'Opening preserves existing independent history even if an old link exists',
  )
  assert.ok(owned.get('console-space:' + workspace.id), 'Existing workbench records are preserved')
})

test('approval recovery reads only the original receipt and replays only an explicitly allowed request', async () => {
  const { approvalEnded, readOriginalReceipt, waitEffectReceipt } = await import(
    '../src/ui/effect-receipt.ts'
  )
  const request = {
    service: 'posttrain.ui.execute',
    input: { ticketId: 'synthetic-ticket' },
    operationId: 'original-operation',
  }
  const approval = (approvalStatus) => ({ state: 'approval-required', approvalStatus })
  const complete = { state: 'completed', output: { assistance: { id: 'accepted-task-ref' } } }
  for (const { receipts, result, replay } of [
    { receipts: [approval('pending'), approval('allowed'), complete], result: complete, replay: true },
    { receipts: [complete], result: complete, replay: false },
    { receipts: [{ state: 'unknown' }], result: { state: 'unknown' }, replay: false },
    ...['rejected', 'expired', 'withdrawn'].map((status) => ({
      receipts: [approval(status)],
      result: approval(status),
      replay: false,
    })),
  ]) {
    const calls = []
    const ctx = {
      profile: {
        services: {
          async effect(service, input, options) {
            calls.push({ service, input, operationId: options.operationId })
            return { state: 'running' }
          },
          async readOperation(service, id, options) {
            assert.equal(service, request.service)
            assert.equal(id, request.operationId)
            assert.deepEqual(options, { includeApprovalStatus: true })
            return receipts.shift()
          },
        },
      },
    }
    assert.deepEqual(
      await waitEffectReceipt(ctx, request, approval(), {
        valid: () => true,
        onWait: () => {},
        delay: async () => {},
      }),
      result,
    )
    assert.deepEqual(calls, replay ? [request] : [])
  }
  const ctx = {
    profile: {
      services: {
        effect: async () => assert.fail('Unverified approval must not dispatch'),
        readOperation: async () => approval(),
      },
    },
  }
  await assert.rejects(
    waitEffectReceipt(ctx, request, approval(), {
      valid: () => true,
      onWait: () => {},
      delay: async () => {},
    }),
    /UI_APPROVAL_STATE_UNAVAILABLE/,
  )
  ctx.profile.services.readOperation = async () => approval('pending')
  assert.deepEqual(
    await waitEffectReceipt(ctx, request, approval(), {
      valid: () => true,
      onWait: () => {},
      delay: async () => {},
      maxReads: 2,
    }),
    approval('pending'),
  )
  const unavailable = { state: 'refused', code: 'OPERATION_NOT_RECORDED' },
    startCalls = []
  ctx.profile.services.readOperation = async () => unavailable
  ctx.profile.services.effect = async (service, input, { operationId }) => {
    startCalls.push({ service, input, operationId })
    return approval('pending')
  }
  const readOnly = { valid: () => true, onWait: () => {}, delay: async () => {}, maxReads: 1 }
  assert.deepEqual(await waitEffectReceipt(ctx, request, undefined, readOnly), unavailable)
  assert.deepEqual(startCalls, [])
  assert.deepEqual(
    await waitEffectReceipt(ctx, request, undefined, { ...readOnly, resumeUnrecorded: true }),
    approval('pending'),
  )
  assert.deepEqual(startCalls, [request])
  ctx.profile.services.readOperation = async () => approval('rejected')
  assert.equal(approvalEnded(await readOriginalReceipt(ctx, request.service, request.operationId)), true)
  ctx.profile.services.readOperation = async () => ({ state: 'refused', code: 'ACTIVATION_CHANGED' })
  assert.equal(approvalEnded(await readOriginalReceipt(ctx, request.service, request.operationId)), false)
  const replayed = new Set(),
    attempts = []
  ctx.profile.services.readOperation = async () => approval('allowed')
  ctx.profile.services.effect = async (service, input, { operationId }) => {
    attempts.push({ service, input, operationId })
    throw Error('RESPONSE_LOST')
  }
  const options = { valid: () => true, onWait: () => {}, maxReads: 1, replayed }
  await assert.rejects(waitEffectReceipt(ctx, request, undefined, options), /RESPONSE_LOST/)
  await assert.rejects(waitEffectReceipt(ctx, request, undefined, options), /UI_APPROVAL_STATE_UNAVAILABLE/)
  assert.deepEqual(attempts, [request])
})

test('accepted additive assistance addresses the same host handoff across refresh and never replays an uncertain start', async () => {
  const taskRef = crypto.randomUUID()
  const row = { id: taskRef, launchProtocol: 'host-v1' },
    calls = []
  let receipt = { state: 'refused', code: 'HANDOFF_NOT_FOUND' },
    nextReceipt
  const ctx = {
    profile: {
      handoffs: {
        async readOperation(action, operationId) {
          assert.equal(action, 'assist')
          assert.equal(operationId, taskRef)
          const current = receipt
          if (nextReceipt) {
            receipt = nextReceipt
            nextReceipt = undefined
          }
          return current
        },
        async start(action, input, options) {
          calls.push({ action, input, options })
          receipt = { state: 'completed', sessionId: 'native-chat' }
          return receipt
        },
      },
    },
  }
  assert.equal(canLaunchAssistance(ctx), true)
  assert.deepEqual(await handoffAcceptedTask(ctx, 'workbench', row, () => true), {
    state: 'completed',
    sessionId: 'native-chat',
  })
  assert.deepEqual(await handoffAcceptedTask(ctx, 'workbench', row, () => true), {
    state: 'completed',
    sessionId: 'native-chat',
  })
  receipt = { state: 'queued' }
  nextReceipt = { state: 'pending', code: 'HANDOFF_RETRY_START' }
  assert.deepEqual(await handoffAcceptedTask(ctx, 'workbench', row, () => true, { delay: async () => {} }), {
    state: 'completed',
    sessionId: 'native-chat',
  })
  receipt = { state: 'unknown' }
  assert.deepEqual(await handoffAcceptedTask(ctx, 'workbench', row, () => true), { state: 'unknown' })
  receipt = { state: 'refused', code: 'HANDOFF_ACCESS_DENIED' }
  assert.deepEqual(await handoffAcceptedTask(ctx, 'workbench', row, () => true), receipt)
  const original = { action: 'assist', input: { taskRef }, options: { operationId: taskRef } }
  assert.deepEqual(calls, [original, original])
})

test('recipe selectors use advertised settings and project inputs without static fallback', async () => {
  const { assetOptions, trainingSelection, changeReference, referenceField } = await import(
    '../src/ui/visual-model.ts'
  )
  const state = {
    catalogs: [
      {
        query: 'list_training_recipes',
        args: { projectId: 'p' },
        value: {
          items: [
            { recipeId: 'sft-lora-v1', trainingObjective: 'sft', updateMethod: 'lora' },
            { recipeId: 'sft-full-v1', trainingObjective: 'sft', updateMethod: 'full' },
          ],
        },
      },
      {
        query: 'read_training_inputs',
        args: { projectId: 'p', recipeId: 'sft-lora-v1' },
        value: { models: ['result-model'], datasets: ['train'] },
      },
      {
        query: 'list_project_models',
        args: { projectId: 'p' },
        value: {
          items: [
            { id: 'result-model', name: 'Prior output', ready_at: '2026-12-08' },
            { id: 'unavailable', name: 'Unavailable', ready_at: '2026-12-08' },
          ],
        },
      },
    ],
  }
  const t = (s) => s,
    args = { projectId: 'p', recipeId: 'sft-lora-v1', trainingOptions: { lora_rank: 16 } }
  const { describe } = await import('../src/ui/canvas/data.ts')
  assert.equal(
    describe({ state, args: { ...args, modelId: 'unavailable' } }, undefined, t).modelId,
    undefined,
  )
  assert.equal(
    describe({ state, args: { ...args, modelId: 'result-model' } }, undefined, t).modelId,
    'result-model',
  )
  assert.equal(trainingSelection(state, args).updateMethod, 'lora')
  const [loraRecipe, fullRecipe] = state.catalogs[0].value.items
  const gated = {
    catalogs: [
      {
        ...state.catalogs[0],
        value: {
          items: [loraRecipe, fullRecipe],
          recipes: [
            { ...loraRecipe, available: false },
            { ...fullRecipe, available: true },
          ],
        },
      },
    ],
  }
  const staleSelection = trainingSelection(gated, args)
  assert.equal(staleSelection.recipe, undefined)
  assert.deepEqual(
    staleSelection.recipes.map((r) => r.recipeId),
    [fullRecipe.recipeId],
  )
  assert.deepEqual(
    staleSelection.catalog.map((r) => r.recipeId),
    [loraRecipe.recipeId, fullRecipe.recipeId],
  )
  assert.deepEqual(
    assetOptions('modelId', state, { ...args, recipeId: 'sft-full-v1' }, t),
    [],
    'A previous recipe cannot authorize a new selection',
  )
  assert.deepEqual(
    assetOptions('recipeId', state, args, t).map((o) => o.value),
    ['sft-lora-v1', 'sft-full-v1'],
  )
  assert.deepEqual(assetOptions('recipeId', state, { projectId: 'other' }, t), [])
  assert.deepEqual(
    assetOptions('modelId', state, args, t).map((o) => o.value),
    ['result-model'],
  )
  state.catalogs.push({
    query: 'list_base_models',
    args: { availability: 'prepared' },
    value: {
      items: [
        { id: 'base-one', name: 'Base model', ready_at: '2026-12-08', trainable: true },
        { id: 'unavailable', name: 'Not trainable', ready_at: '2026-12-08', trainable: false },
      ],
    },
  })
  state.catalogs
    .find((c) => c.query === 'read_training_inputs')
    .value.models.push('base-one', 'unavailable', 'result-two')
  state.catalogs
    .find((c) => c.query === 'list_project_models')
    .value.items.push(
      { id: 'base-one', name: 'Base model', ready_at: '2026-12-08' },
      { id: 'result-two', name: 'Prior output', ready_at: '2026-12-08' },
    )
  assert.deepEqual(
    assetOptions('modelId', state, args, t, 'base').map((o) => o.value),
    ['base-one'],
    'Base source excludes historical outputs and non-trainable catalog entries',
  )
  const projectIds = () => assetOptions('modelId', state, args, t, 'project').map((o) => o.value)
  assert.deepEqual(projectIds(), [], 'Unverified versions stay hidden before project ownership loads')
  const quota = { projectId: 'p', items: [] }
  state.catalogs.push({ query: 'read_model_quota', args: { projectId: 'p' }, value: quota })
  assert.deepEqual(projectIds(), [], 'A new project has no outputs even if all platform bases are visible')
  const retained = (modelVersionId, reservationKind) => ({
    modelVersionId,
    reservationKind,
    retentionState: 'retained',
  })
  quota.items.push(
    retained('result-model', 'training_output'),
    retained('result-two', 'model_import'),
    retained('base-one', 'model_import'),
    retained('unavailable', 'training_output'),
    retained('unlisted', 'training_output'),
  )
  const candidates = state.catalogs.find((c) => c.query === 'list_project_models').value.items
  const eligibleIds = state.catalogs.find((c) => c.query === 'read_training_inputs').value.models
  for (const id of ['temporary', 'reserved', 'not-ready', 'unknown', 'base-on-next-page']) {
    candidates.push({ id, name: 'Base model', ready_at: id === 'not-ready' ? null : '2026-12-08' })
    eligibleIds.push(id)
  }
  quota.items.push(
    retained('temporary', 'temporary_output'),
    { ...retained('reserved', 'model_import'), retentionState: 'reserved' },
    retained('not-ready', 'training_output'),
  )
  state.catalogs.find((c) => c.query === 'list_base_models').value.next_page = 2
  assert.deepEqual(projectIds(), ['result-model', 'result-two'])
  quota.projectId = 'other'
  assert.deepEqual(projectIds(), [], 'Reject mismatched project responses')
  quota.projectId = 'p'
  state.plan = { args, models: candidates }
  const withoutInputs = {
    ...state,
    catalogs: state.catalogs.filter((c) => c.query !== 'read_training_inputs'),
  }
  assert.deepEqual(assetOptions('modelId', withoutInputs, args, t, 'project'), [], 'No draft fallback')
  const projectOptions = assetOptions('modelId', state, args, t, 'project')
  assert.equal(
    projectOptions.filter((o) => o.label.startsWith('Prior output')).length,
    2,
    'Same-name versions keep separate identities',
  )
  assert.equal(
    new Set(projectOptions.filter((o) => o.label.startsWith('Prior output')).map((o) => o.label)).size,
    2,
  )
  assert.deepEqual(
    assetOptions(
      'modelId',
      { catalogs: state.catalogs.filter((c) => c.query !== 'list_base_models') },
      args,
      t,
      'base',
    ),
    [],
    'Missing base catalog cannot silently expand to all project models',
  )

  state.catalogs.push(
    {
      query: 'list_deployments',
      args: { projectId: 'p' },
      value: {
        items: [
          { deploymentId: 'ready', state: 'ready', expiresAt: '2999-01-01T00:00:00Z' },
          { deploymentId: 'stopped', state: 'deleted' },
          { deploymentId: 'expired', state: 'ready', expiresAt: '2000-01-01T00:00:00Z' },
        ],
      },
    },
    {
      query: 'list_project_benchmarks',
      args: { projectId: 'p' },
      value: { items: [{ benchmarkVersionId: 'version-one', name: 'Existing benchmark', caseCount: 50 }] },
    },
  )
  assert.deepEqual(
    assetOptions('deploymentId', state, args, t)
      .filter((o) => !o.disabled)
      .map((o) => o.value),
    ['ready'],
    'Project services do not require local execution records; stopped/expired services are disabled',
  )
  assert.deepEqual(
    assetOptions('benchmarkVersionId', state, args, t).map((o) => o.value),
    ['version-one'],
    'Use the immutable version identifier from the project directory',
  )
  assert.deepEqual(
    assetOptions('benchmarkVersionId', state, { projectId: 'other' }, t),
    [],
    'Other projects cannot supply candidates',
  )
  state.catalogs
    .find((c) => c.query === 'list_deployments')
    .value.items.push(
      { deploymentId: 'starting', state: 'starting' },
      { deploymentId: 'queued', state: 'queued' },
    )
  assert.deepEqual(
    assetOptions('deploymentId', state, { request: { projectId: 'p', operation: 'stop-deployment' } }, t)
      .filter((o) => !o.disabled)
      .map((o) => o.value),
    ['ready', 'starting', 'queued'],
  )
  assert.equal(
    referenceField({ deploymentRunId: 'local' }, 'deploymentId', 'deploymentRunId'),
    'deploymentRunId',
  )
  assert.deepEqual(changeReference({ deploymentRunId: 'local', projectId: 'p' }, 'deploymentId', 'remote'), {
    deploymentId: 'remote',
    projectId: 'p',
  })
  assert.deepEqual(changeReference({ deploymentId: 'remote' }, 'deploymentRunId', 'local'), {
    deploymentRunId: 'local',
  })
  const { deploymentModels } = await import('../src/ui/model-identity.ts')
  const first = '12345678-1111-4111-8111-111111111111',
    second = '12345678-2222-4222-8222-222222222222'
  const versions = {
    catalogs: [
      {
        query: 'list_project_models',
        args: { projectId: 'p' },
        value: {
          items: [
            { id: first, name: 'Identical output', ready_at: '2026-12-08T10:00:00Z' },
            { id: second, name: 'Identical output', ready_at: '2026-12-09T10:00:00Z' },
            { id: 'not-ready', name: 'Waiting', ready_at: null },
            { id: 'no-time', name: 'Unknown time' },
          ],
        },
      },
      {
        query: 'list_base_models',
        args: { availability: 'deployable' },
        value: { items: [{ id: first, name: 'Catalog alias', ready_at: '2026-12-08T10:00:00Z' }] },
      },
    ],
    refs: {
      training: [
        {
          kind: 'training',
          runId: 'local',
          projectId: 'p',
          phase: 'succeeded',
          outputModelId: second,
          datasetName: 'Verified dataset',
        },
        { kind: 'training', runId: 'other', projectId: 'other', phase: 'succeeded', outputModelId: first },
        { kind: 'training', runId: 'pending', projectId: 'p', phase: 'running', outputModelId: first },
      ],
    },
  }
  const versionOptions = assetOptions('modelVersionId', versions, { request: { projectId: 'p' } }, t)
  assert.equal(
    versionOptions.length,
    4,
    'Repeated immutable IDs deduplicate without hiding same-name versions',
  )
  assert.equal(
    versionOptions[0].value,
    second,
    'Latest observed readiness sorts first, without auto-selection',
  )
  assert.equal(
    new Set(versionOptions.map((o) => o.label.split(' · ')[0])).size,
    4,
    'Short prefix collisions must extend until unique',
  )
  assert.match(versionOptions[0].label, /2026-12-09 \d{2}:\d{2}:\d{2}.*本工作台训练产物/)
  assert.match(versionOptions[1].label, /平台基础模型.*Identical output/)
  assert.equal(versionOptions.find((o) => o.value === 'not-ready').disabled, true)
  assert.match(versionOptions.find((o) => o.value === 'no-time').label, /就绪时间未提供/)
  assert.equal(
    deploymentModels(versions, 'p').find((r) => r.id === first).training,
    undefined,
    'Other projects and unfinished runs cannot claim provenance',
  )
  assert.equal(deploymentModels(versions, 'p')[0].training.datasetName, 'Verified dataset')
  const { modelShortId, trainingOutputId } = await import('../src/ui/model-identity.ts')
  assert.equal(
    modelShortId(second, versions, 'p'),
    deploymentModels(versions, 'p')[0].shortId,
    'Training list and deployment selector use identical short IDs, including prefix collisions',
  )
  assert.equal(trainingOutputId({ kind: 'training', phase: 'succeeded', outputModelId: second }), second)
  assert.equal(trainingOutputId({ kind: 'training', phase: 'running', outputModelId: second }), undefined)
  assert.equal(
    trainingOutputId({ kind: 'training', phase: 'succeeded', modelId: first, remoteId: second }),
    undefined,
    'A task or input model ID cannot stand in for an output version',
  )
  const mergedTraining = (await import('../src/ui/task-center-model.ts')).taskRows(
    {
      refs: {
        training: [
          {
            kind: 'training',
            phase: 'succeeded',
            projectId: 'p',
            runId: 'run',
            remoteId: 'job',
            outputModelId: second,
          },
        ],
      },
    },
    'p',
    'training',
    [
      {
        kind: 'training',
        phase: 'succeeded',
        projectId: 'p',
        id: 'job',
        remoteId: 'job',
        datasetName: 'Verified dataset',
      },
    ],
  )
  assert.equal(mergedTraining.length, 1)
  assert.equal(trainingOutputId(mergedTraining[0]), second)

  assert.deepEqual(
    assetOptions('modelVersionId', versions, { projectId: 'other' }, t).map((o) => o.value),
    [first],
    'Only the public base catalog survives a project switch',
  )
  state.catalogs.push({
    query: 'read_serving_profiles',
    args: { projectId: 'p' },
    value: { items: [{ site: 'site-a', resourceProfile: 'gpu-2x' }] },
  })
  assert.deepEqual(
    assetOptions('resourceProfile', state, { request: { projectId: 'p', operation: 'deployment' } }, t).map(
      (o) => o.value,
    ),
    ['gpu-2x'],
  )
  assert.deepEqual(
    assetOptions('resourceProfile', state, { request: { projectId: 'p', operation: 'evaluation' } }, t),
    [],
    'Serving and lease profile catalogs must not supply evaluation candidates',
  )
  const { Field } = await import('../src/ui/visual.ts')
  const { renderToStaticMarkup } = createRequire(hostPath('packages/web/package.json'))('react-dom/server')
  const markup = renderToStaticMarkup(
    React.createElement(Field, {
      name: 'resourceProfile',
      schema: { type: 'string' },
      state,
      args: { request: { projectId: 'p', operation: 'evaluation' } },
      onChange() {},
      t,
    }),
  )
  assert.match(markup, /<select/)
  assert.doesNotMatch(markup, /cpu-small|gpu-2x/)
  const { selectTrainingRecipe, recipeDefaults, recipeIsCustom } = await import(
    '../src/ui/training-recipe.ts'
  )
  const configured = {
    recipeId: 'team/sft-adapter-v2',
    trainingObjective: 'sft',
    updateMethod: 'lora',
    options: {
      learning_rate: { type: 'number', default: 0.0002 },
      max_steps: { type: 'integer', minimum: 1 },
      lora_rank: { type: 'integer', default: 16 },
    },
  }
  const selected = selectTrainingRecipe(
    { ...args, trainingOptions: { max_steps: 50 }, method: 'LoRA' },
    configured,
  )
  assert.deepEqual(
    selected.trainingOptions,
    { learning_rate: 0.0002, lora_rank: 16 },
    'Only advertised defaults are loaded; old overrides never cross a recipe switch',
  )
  assert.equal(selected.recipeId, 'team/sft-adapter-v2')
  for (const recipeId of ['cpt-lora-v1', 'cpt-freeze-v1']) {
    const cpt = selectTrainingRecipe(
      { ...selected, thinkingPolicy: 'disabled' },
      { recipeId, trainingObjective: 'cpt', options: {} },
    )
    assert.equal(cpt.thinkingPolicy, undefined)
  }
  assert.equal(selected.trainingObjective, 'sft')
  assert.equal(selected.updateMethod, 'lora')
  assert.equal(selected.method, '')
  assert.equal(recipeIsCustom(selected, configured), false)
  assert.equal(
    recipeIsCustom({ ...selected, trainingOptions: { lora_rank: 32, learning_rate: 0.0002 } }, configured),
    true,
  )
  assert.equal(
    recipeIsCustom({ ...selected, trainingOptions: { lora_rank: 16, learning_rate: 0.0002 } }, configured),
    false,
    'Restoring values restores the recipe label independent of key order',
  )
  assert.equal(
    recipeIsCustom(
      { ...selected, trainingOptions: { ...selected.trainingOptions, max_steps: 50 } },
      configured,
    ),
    true,
  )
  assert.deepEqual(recipeDefaults({ options: { learning_rate: { default: NaN } } }), {})
  assert.equal(selectTrainingRecipe(selected, undefined).recipeId, null)
  const { changeTrainingAxis, selectExecutionRecipe } = await import('../src/ui/training-recipe.ts')
  const full = {
    recipeId: 'team/sft-full-v2',
    trainingObjective: 'sft',
    updateMethod: 'full',
    options: { learning_rate: { type: 'number', default: 0.0001 } },
  }
  const dpo = {
    recipeId: 'team/dpo-lora-v2',
    trainingObjective: 'dpo',
    updateMethod: 'lora',
    options: { learning_rate: { type: 'number', default: 0.0002 } },
  }
  const recipes = [configured, full, dpo]
  const customFull = changeTrainingAxis(selected, recipes, 'updateMethod', 'full')
  assert.equal(customFull.recipeId, full.recipeId)
  assert.equal(customFull.recipeSourceId, configured.recipeId)
  assert.equal(recipeIsCustom(customFull, full), true)
  assert.equal(Object.hasOwn(customFull.trainingOptions, 'lora_rank'), false)
  const restored = changeTrainingAxis(customFull, recipes, 'updateMethod', 'lora')
  assert.equal(restored.recipeId, configured.recipeId)
  assert.equal(recipeIsCustom(restored, configured), false)
  const customDpo = changeTrainingAxis(selected, recipes, 'trainingObjective', 'dpo')
  assert.equal(customDpo.recipeId, dpo.recipeId)
  assert.equal(customDpo.recipeSourceId, configured.recipeId)
  const unavailable = changeTrainingAxis(selected, recipes, 'updateMethod', 'not-advertised')
  assert.equal(unavailable.recipeId, null, 'Unsupported combinations never reuse an incompatible base ID')
  const ambiguous = changeTrainingAxis(
    selected,
    [...recipes, { ...full, recipeId: 'other/full' }],
    'updateMethod',
    'full',
  )
  assert.equal(ambiguous.recipeId, null, 'Several matching recipes require an explicit choice')
  assert.equal(selectExecutionRecipe(ambiguous, full).recipeSourceId, configured.recipeId)
  const { trainingDatasetOptions } = await import('../src/ui/training-datasets.ts')
  const rows = [
    { id: 'ready', name: 'Ready', state: 'ready', can_train: true, format: 'alpaca-sft-v1' },
    { id: 'other', name: 'Pairwise', state: 'ready', can_train: true, format: 'alpaca-pairwise-v1' },
    { id: 'unknown-format', name: 'Missing format', state: 'ready', can_train: true },
    { id: 'not-ready', state: 'invalid', can_train: true, format: 'alpaca-sft-v1' },
  ]
  const inputs = { datasets: rows.map((r) => r.id) },
    dataChoices = trainingDatasetOptions(rows, inputs, 'alpaca-sft-v1', t)
  assert.deepEqual(
    dataChoices.map((o) => o.value),
    rows.map((r) => r.id),
    'Incompatible and incomplete metadata remain visible, never an empty-project claim',
  )
  const mixed = [
    { ...rows[0], id: 'train', name: 'eval.benchmark.jsonl' },
    { ...rows[0], id: 'blocked', can_train: false },
    { ...rows[0], id: 'pending', can_train: undefined },
    { ...rows[0], id: 'eval-one', name: 'Same', format: 'benchmark-cases-v1', can_train: false },
    { ...rows[0], id: 'eval-two', name: 'Same', format: 'benchmark-cases-v1' },
    { ...rows[3], id: 'invalid', format: 'benchmark-cases-v1' },
    { ...rows[0], id: 'eval-only', purpose: 'evaluation' },
  ]
  const directory = {
    catalogs: [
      ...state.catalogs,
      { query: 'list_datasets', args: { projectId: 'p' }, value: { items: mixed } },
    ],
  }
  const training = assetOptions('datasetId', directory, args, t)
  assert.deepEqual(
    training.map((o) => o.value),
    ['train', 'blocked', 'pending'],
  )
  assert.equal(training[0].disabled, false)
  assert.match(training[1].label, /该数据集暂不可用于训练/)
  assert.match(training[2].label, /训练资格待核验/)
  assert.ok(training.slice(1).every((o) => o.disabled))
  const evaluation = assetOptions('datasetVersionId', directory, { request: { projectId: 'p' } }, t)
  assert.deepEqual(
    evaluation.map((o) => o.value),
    ['eval-one', 'eval-two'],
  )
  assert.notEqual(evaluation[0].label, evaluation[1].label)
  assert.deepEqual(assetOptions('datasetVersionId', directory, { projectId: 'other' }, t), [])
  assert.deepEqual(assetOptions('datasetId', directory, { projectId: 'other' }, t), [])
  const sameNames = trainingDatasetOptions(
    [
      { ...rows[0], id: 'aaaaaaaa-1', name: 'Same' },
      { ...rows[0], id: 'bbbbbbbb-2', name: 'Same' },
    ],
    { datasets: ['aaaaaaaa-1', 'bbbbbbbb-2'] },
    'alpaca-sft-v1',
    t,
  )
  assert.notEqual(sameNames[0].label, sameNames[1].label)
  assert.match(sameNames[0].label, /aaaaaaaa/)
  assert.equal(dataChoices[0].disabled, false)
  assert.match(dataChoices[1].label, /与当前训练配方不匹配/)
  assert.equal(dataChoices[1].disabled, true)
  assert.match(dataChoices[2].label, /待核验/)
  assert.equal(dataChoices[3].disabled, true)
  assert.ok(
    trainingDatasetOptions(rows, inputs, 'alpaca-sft-v1', t, 'unavailable').every((o) => o.disabled),
    'A failed current eligibility read cannot use stale authorization as availability',
  )
  assert.ok(trainingDatasetOptions(rows, undefined, 'alpaca-sft-v1', t).every((o) => o.disabled))
})

// Shared presentation contract: do not turn absent observations into artificial progress.
test('task center uses only measured progress and scoped asset identities', async () => {
  const {
    category,
    rowSummary,
    workloadPrice,
    showProgress,
    observedProgress,
    remoteRows,
    retainTrainingResults,
    activeStates,
    heartbeatActive,
    taskRows,
    evaluationTitle,
    taskTimes,
    deploymentLifetime,
    requestedRun,
    listPage,
  } = await import('../src/ui/task-center-model.ts')
  const loaded = Array.from({ length: 33 }, (_, id) => ({ id }))
  assert.deepEqual(
    listPage(loaded, 1, 10).items,
    loaded.slice(0, 10),
    'Cloud page size does not dictate rendered row count',
  )
  assert.deepEqual(listPage(loaded, 4, 10), {
    index: 4,
    pages: 4,
    start: 31,
    end: 33,
    items: loaded.slice(30),
  })
  assert.equal(listPage(loaded, 4, 20).index, 2, 'Changing count or page size clamps to a real display page')
  assert.deepEqual(listPage([], 4, 10), { index: 1, pages: 1, start: 0, end: 0, items: [] })
  const { consoleRecord } = await import('../src/ui/records.ts')
  const { managementReceipt } = await import('../src/ui/visual-model.ts')
  const invite = { projectId: 'p', operation: 'member-invite', observation: { accepted: false } }
  assert.deepEqual(managementReceipt('p', invite, undefined), invite.observation)
  assert.equal(managementReceipt('other', invite, undefined), undefined)
  for (const operation of ['stop-deployment', 'token-issue', 'token-revoke']) {
    assert.equal(
      managementReceipt('p', { projectId: 'p', operation, observation: { receiptRef: 'scoped' } }, undefined),
      undefined,
    )
  }
  assert.equal(
    managementReceipt('other', undefined, { projectId: 'p', observation: invite.observation }),
    undefined,
    'A late receipt stays bound to its original project',
  )
  assert.deepEqual(
    managementReceipt('p', { operation: 'project-create', observation: { projectId: 'p' } }, undefined),
    { projectId: 'p' },
  )
  const { operationMessage, trainingReview } = await import('../src/ui/operation-feedback.ts')
  assert.match(
    operationMessage('posttrain_training_submit', { phase: 'unknown', lastError: 'internal_error' }),
    /待核对/,
  )
  assert.match(operationMessage('posttrain_cloud_execute', { phase: 'failed' }), /未完成/)
  const now = Date.parse('2026-12-08T12:00:00Z')
  assert.equal(
    deploymentLifetime(
      { queue: { requestExpiresAt: '2026-12-08T12:10:00Z', estimatedWaitSeconds: 1142 } },
      now,
    ).atRisk,
    true,
  )
  assert.equal(deploymentLifetime({}, now).remaining, null)
  assert.equal(
    deploymentLifetime({ state: 'queued', queue: { position: 1 }, expiresAt: '2026-12-08T12:10:00Z' }, now)
      .remaining,
    null,
  )
  const { queueText, queueFull } = await import('../src/ui/queue.ts')
  const { copy } = await import('../src/ui/messages.ts')
  const t = (s, v) => copy('zh-CN', s, v)
  const q = { position: 4, queueDepth: 7, jobsAhead: 3, waitSeconds: 42, estimateRangeSeconds: [168, 336] }
  assert.match(queueText({ state: 'queued', queue: q }, t), /4.*7.*前方.*3.*3.*6.*分钟.*42/)
  assert.match(queueText({ state: 'pending', queue: { position: 1, jobsAhead: 0 } }, t), /队首/)
  assert.equal(queueText({ state: 'running', queue: q }, t), '')
  assert.equal(queueText({ state: 'queued', queue: null, aggregate: { queue: q } }, t), '')
  assert.match(
    queueFull(
      {
        lastError: 'queue_full',
        errorEvidence: { details: { queueDepth: 30, maxQueueDepth: 30, retryAfterSeconds: 25 } },
      },
      t,
    ),
    /30.*30.*25/,
  )
  assert.equal(queueFull({ lastError: 'rate_limited' }, t), '')
  const linked = {
    refs: {
      cloud: [
        { operation: 'deployment', runId: 'new-service', projectId: 'p', phase: 'ready' },
        { operation: 'evaluation', runId: 'new-evaluation', projectId: 'p', phase: 'prepared' },
      ],
    },
  }
  assert.equal(requestedRun(linked, 'p', 'new-service').area, 'models')
  assert.equal(requestedRun(linked, 'p', 'new-evaluation').area, 'evaluation')
  assert.equal(requestedRun(linked, 'other', 'new-service'), undefined)
  const assets = [
    {
      kind: 'dataset',
      projectId: 'p',
      id: 'dataset',
      remoteId: 'dataset',
      phase: 'ready',
      samples: 16,
      format: 'alpaca-sft-v1',
    },
  ]
  assert.equal(category('data', { kind: 'upload', format: 'benchmark-cases-v1' }), 'benchmark')
  assert.equal(category('data', { kind: 'upload', purpose: 'evaluation' }), 'benchmark')
  assert.equal(category('data', { operation: 'freeze-benchmark' }), 'cloud')
  const attempts = ['prepared', 'rejected', 'failed', 'unknown', 'ready'].map((phase) => ({
    operation: 'freeze-benchmark',
    phase,
    runId: phase,
    projectId: 'p',
    remoteId: phase === 'ready' ? 'bmv_ok' : null,
  }))
  assert.deepEqual(
    taskRows({ refs: { cloud: attempts } }, 'p', 'data', [])
      .map((r) => r.runId)
      .sort(),
    ['ready', 'unknown'],
  )
  assert.equal(category('models', { operation: 'artifact-download' }), 'imports')
  const stopped = { operation: 'deployment', phase: 'stopped', expiresAt: '2026-12-19T22:25:21Z' }
  assert.match(
    rowSummary(stopped, (s) => s),
    /原定到期时间/,
  )
  const price = { perGpuHour: 0, perHour: 0 }
  assert.equal(workloadPrice({ ...stopped, price }), undefined)
  assert.equal(workloadPrice({ kind: 'deployment', state: 'deleted', price }), undefined)
  assert.equal(workloadPrice({ kind: 'deployment', state: 'ready', price }), price)
  const released = rowSummary({ ...stopped, resourceReleasedAt: '2026-12-19T22:03:03Z' }, (s) => s)
  assert.match(released, /资源释放时间/)
  assert.doesNotMatch(released, /到期/)
  assert.match(
    rowSummary({ ...stopped, phase: 'ready' }, (s) => s),
    /^到期 /,
  )
  assert.match(
    rowSummary({ kind: 'model', sourceJobId: '06e97c8c-test' }, (s) => s),
    /06e97c8c/,
  )
  assert.match(
    rowSummary({ operation: 'evaluation', score: 0, completedCases: 0, totalCases: 10 }, (s) => s),
    /0 \/ 10/,
  )
  const { scoreValue } = await import('../src/ui/insights.tsx')
  assert.equal(scoreValue('exact_match', 8 / 12), '66.67%')
  assert.equal(scoreValue('accuracy', 0), '0%')
  assert.equal(scoreValue('loss', 0.25), 0.25)
  const { trainingOutputId } = await import('../src/ui/model-identity.ts')
  const localJob = {
    kind: 'training',
    projectId: 'p',
    remoteId: 'job',
    runId: 'run',
    phase: 'running',
    observedAt: '2026-01-01T10:00:00Z',
  }
  const trainingRows = (job, local = localJob) =>
    taskRows(
      { refs: { training: [local] } },
      'p',
      'training',
      remoteRows('list_training_jobs', { items: [{ id: 'job', ...job }] }, 'p'),
    )
  const finished = trainingRows({
    state: 'succeeded',
    phase: 'ready',
    outputModelId: 'output',
    updated_at: '2026-01-01T10:03:00Z',
  })
  assert.equal(finished.length, 1)
  assert.equal(finished[0].phase, 'succeeded')
  assert.equal(finished.filter((r) => activeStates.has(r.phase)).length, 0)
  assert.equal(finished[0].runId, 'run')
  assert.equal(finished[0].observedAt, '2026-01-01T10:03:00Z')
  assert.equal(trainingOutputId(finished[0]), 'output')
  const previousJobs = { items: [{ id: 'job', state: 'succeeded', outputModelId: 'output' }] }
  const lateJobs = retainTrainingResults(previousJobs, {
    items: [
      { id: 'job', state: 'running' },
      { id: 'other', state: 'running' },
    ],
  })
  assert.equal(lateJobs.items[0].state, 'succeeded')
  assert.equal(lateJobs.items[0].outputModelId, 'output')
  assert.equal(lateJobs.items[1].state, 'running')
  assert.equal(retainTrainingResults(previousJobs, { items: [] }).items.length, 0)
  const stale = trainingRows(
    { state: 'running' },
    { ...localJob, phase: 'succeeded', outputModelId: 'output' },
  )
  assert.equal(stale[0].phase, 'succeeded')
  assert.equal(trainingOutputId(stale[0]), 'output')
  for (const state of ['failed', 'cancelled', 'canceled']) {
    const [row] = trainingRows({ state, phase: 'ended' })
    assert.equal(row.phase, state)
    assert.equal(trainingOutputId(row), undefined)
  }
  const version = { kind: 'model', projectId: 'p', id: 'selected', phase: 'ready' }
  const releases = ['prepared', 'rejected', 'failed', 'retired'].map((phase) => ({
    projectId: 'p',
    runId: 'action-' + phase,
    operation: 'model-release',
    phase,
  }))
  assert.deepEqual(taskRows({ refs: { cloud: releases } }, 'p', 'models', [version]), [version])
  const rejection = { operation: 'model-release', phase: 'rejected', lastError: 'not_found' }
  assert.match(operationMessage('posttrain_cloud_execute', { structured: rejection }), /未找到/)
  assert.match(
    operationMessage('posttrain_cloud_execute', { ...rejection, lastError: 'model_in_use' }),
    /占用/,
  )
  assert.match(operationMessage('posttrain_cloud_execute', { ...rejection, phase: 'unknown' }), /待核对/)
  const historical = taskRows(
    {
      refs: {
        cloud: [
          { operation: 'planned-training', projectId: 'p', runId: 'old', retired: true, phase: 'running' },
        ],
      },
    },
    'p',
    'models',
    [],
  )[0]
  assert.equal(historical.phase, 'history')
  assert.equal(historical.savedPhase, 'running')
  const evaluation = taskRows(
    {
      refs: {
        cloud: [
          {
            operation: 'evaluation',
            projectId: 'p',
            runId: 'a',
            remoteId: 'abcdef01',
            modelVersionId: '12345678',
            phase: 'completed',
          },
        ],
      },
    },
    'p',
    'evaluation',
    [
      {
        operation: 'evaluation',
        projectId: 'p',
        remoteId: 'abcdef01',
        name: '评测任务 · abcdef01',
        phase: 'completed',
      },
    ],
  )[0]
  assert.equal(
    evaluationTitle(evaluation, (s) => s),
    '模型评测 · 模型 12345678 · abcdef01',
  )
  const end = '2025-01-01T10:00:00Z'
  const sync = '2025-01-01T11:00:00Z'
  const local = { local: true, observedAt: sync, phase: 'completed' }
  assert.equal(taskTimes(local, {}, 'completed').observed, undefined)
  assert.equal(
    taskTimes(local, { aggregate: { state: 'completed', observedAt: end } }, 'completed').observed,
    end,
  )
  assert.equal(
    taskTimes(local, { finishedAt: 'invalid', aggregate: { finishedAt: end } }, 'completed').finish,
    end,
  )
  assert.equal(taskTimes({ operation: 'deployment' }, { resourceReleasedAt: end }, 'deleted').release, end)
  assert.deepEqual(taskTimes({ operation: 'deployment' }, { resourceReleasedAt: end }, 'running'), {})
  const stoppedRows = taskRows(
    {
      refs: {
        cloud: [
          { operation: 'deployment', projectId: 'p', runId: 'a', remoteId: 's', phase: 'ready' },
          { operation: 'stop-deployment', projectId: 'p', runId: 'b', remoteId: 's', phase: 'deleting' },
        ],
      },
    },
    'p',
    'models',
    [],
  )
  assert.equal(stoppedRows.length, 1)
  assert.equal(stoppedRows[0].phase, 'deleting')
  assert.equal(stoppedRows[0].stopHistory[0].runId, 'b')
  assert.equal(
    taskRows(
      {
        refs: {
          cloud: [{ operation: 'evaluation', projectId: 'p', runId: 'a', remoteId: 'e', phase: 'accepted' }],
        },
      },
      'p',
      'evaluation',
      [{ operation: 'evaluation', projectId: 'p', remoteId: 'e', phase: 'completed' }],
    )[0].phase,
    'completed',
  )
  const invalid = taskRows(
    {
      refs: {
        training: [{ kind: 'upload', projectId: 'p', runId: 'local', datasetId: 'dataset', phase: 'ready' }],
      },
    },
    'p',
    'data',
    assets.map((a) => ({ ...a, phase: 'invalid' })),
  )
  assert.equal(invalid[0].phase, 'invalid')
  const merged = taskRows(
    {
      refs: {
        training: [
          {
            kind: 'upload',
            projectId: 'p',
            runId: 'local',
            remoteId: 'upload-job',
            datasetId: 'dataset',
            phase: 'ready',
          },
        ],
      },
    },
    'p',
    'data',
    assets,
  )
  assert.equal(merged.length, 1)
  assert.equal(merged[0].samples, 16)
  assert.equal(merged[0].runId, 'local')
  assert.equal(merged[0].remoteId, 'upload-job')
  assert.equal(
    taskRows(
      {
        refs: {
          training: [
            {
              kind: 'upload',
              projectId: 'p',
              runId: 'direct',
              remoteId: null,
              datasetId: 'dataset',
              phase: 'ready',
            },
          ],
        },
      },
      'p',
      'data',
      assets,
    ).length,
    1,
    'Direct uploads merge by their confirmed dataset even without an upload job',
  )
  assert.equal(
    taskRows(
      {
        refs: {
          training: [{ kind: 'upload', projectId: 'p', runId: 'unknown', phase: 'unknown', name: 'same' }],
        },
      },
      'p',
      'data',
      assets,
    ).length,
    2,
  )
  const blocked = { revision: 3, phase: 'blocked', blockers: ['Model unavailable'], missing: [], checks: [] }
  assert.match(operationMessage('posttrain_plan', { structured: blocked }), /未通过/)
  assert.doesNotMatch(operationMessage('posttrain_plan', { structured: blocked }), /操作已完成|进度跟踪/)
  const workspace = {
    tool: 'posttrain_plan',
    dirty: false,
    planRevision: 3,
    lastResult: { structured: blocked },
  }
  assert.equal(trainingReview({ plan: blocked }, workspace).phase, 'blocked')
  assert.equal(trainingReview({ plan: blocked }, workspace).canConfirm, false)
  const passed = { ...blocked, revision: 4, phase: 'draft-ready', blockers: [] }
  workspace.planRevision = 4
  workspace.lastResult = { structured: passed }
  assert.equal(trainingReview({ plan: passed }, workspace).canConfirm, true)
  assert.equal(trainingReview({ plan: blocked }, workspace).phase, 'syncing')
  assert.equal(trainingReview({ plan: { ...passed, revision: 5 } }, workspace).canConfirm, false)
  assert.equal(trainingReview({ plan: passed }, { ...workspace, dirty: true }).phase, 'changed')
  const { mergeTrainingObservation } = await import('../src/training/live-observation.ts')
  assert.equal(activeStates.has('pending'), true, 'Pending is an observed, polling state')
  for (const state of ['pending', 'queued', 'accepted', 'waiting_resources'])
    assert.equal(heartbeatActive(state), false, 'Waiting states keep polling without a heartbeat')
  assert.equal(heartbeatActive('running', 'waiting_resources'), false)
  assert.equal(heartbeatActive('running', 'training'), true)
  assert.equal(heartbeatActive('succeeded', 'ready'), false)
  let observation = {
    id: 'job',
    round_id: 'round',
    attempt_id: 'attempt',
    state: 'running',
    progress: { global_step: 2, total_steps: 50 },
    trainer_summary: {
      global_step: 2,
      last_loss: 1.5,
      trend: [
        { step: 1, loss: 2 },
        { step: 2, loss: 1.5 },
      ],
    },
    aggregate: { progress: { completed: null, total: 50, percent: null } },
  }
  observation = mergeTrainingObservation(undefined, observation)
  assert.equal(
    observedProgress({ kind: 'training', observation }).percent,
    4,
    'Null aggregate values cannot hide real detailed counters',
  )
  observation = mergeTrainingObservation(observation, {
    ...observation,
    trainer_summary: { global_step: 3, last_loss: 0, trend: [{ step: 3, loss: 0 }] },
    progress: { global_step: 3, total_steps: 50 },
  })
  assert.equal(observation.trainer_summary.trend.length, 3, 'Rolling API windows accumulate actual history')
  assert.equal(observation.trainer_summary.last_loss, 0, 'A real zero loss is not missing')
  observation = mergeTrainingObservation(
    observation,
    { ...observation, trainer_summary: null, progress: { global_step: null, total_steps: 50 } },
    {
      jobId: 'job',
      roundId: 'round',
      attemptId: 'attempt',
      telemetry: {
        phases: {
          trainer_step_observed: {
            timestamp: '2026-12-08T08:00:01Z',
            details: { global_step: 4, loss: 0.8, epoch: 0.08 },
          },
        },
      },
    },
  )
  assert.equal(observedProgress({ kind: 'training', observation }).percent, 8)
  assert.equal(observation.trainer_summary.trend.length, 4)
  const metrics = mergeTrainingObservation(undefined, {
    id: 'job',
    state: 'running',
    phase: 'training',
    round_id: null,
    attempt_id: null,
    trainer_summary: { global_step: 7, epoch: 0.14, trend: [] },
    progress: { global_step: null, total_steps: null },
    aggregate: {
      workloadId: 'job',
      kind: 'training',
      progress: { completed: null, total: null },
      metrics: [
        { name: 'train/loss', value: 0.75, step: 7, observedAt: null },
        { name: 'gpu.utilization', value: 80, step: 90 },
      ],
    },
    telemetry: { phases: { trainer_plan_observed: { details: { total_steps: 50 } } } },
  })
  assert.ok(
    Math.abs(metrics.progress.percent - 14) < 1e-9,
    'A real aggregate Trainer sample and planned total yield live progress',
  )
  assert.deepEqual(metrics.trainer_summary.trend, [{ step: 7, loss: 0.75 }])
  assert.equal(
    metrics.trainer_summary.epoch,
    0.14,
    'An aggregate Loss at the same step must preserve the detailed Trainer epoch',
  )
  const native = mergeTrainingObservation(undefined, {
    id: 'job',
    aggregate: {
      workloadId: 'job',
      kind: 'training',
      progress: { completed: 2, total: 50 },
      lossSeries: [
        { step: 1, value: 1.2, observedAt: '2026-12-10T00:00:01Z', source: 'native_workflow_logs' },
        { step: 2, value: 0, observedAt: '2026-12-10T00:00:02Z', source: 'native_workflow_logs' },
      ],
    },
  })
  assert.deepEqual(
    native.trainer_summary.trend.map((p) => [p.step, p.loss]),
    [
      [1, 1.2],
      [2, 0],
    ],
    'Native rolling Loss must render before final Trainer summaries',
  )
  const growing = mergeTrainingObservation(native, {
    id: 'job',
    aggregate: {
      workloadId: 'job',
      kind: 'training',
      lossSeries: [
        { step: 3, value: 0.8, observedAt: '2026-12-10T00:00:03Z', source: 'native_workflow_logs' },
      ],
    },
  })
  assert.deepEqual(
    growing.trainer_summary.trend.map((p) => p.step),
    [1, 2, 3],
  )
  assert.equal(growing.trainer_summary.last_loss, 0.8)
  assert.equal(growing.trainer_summary.log_updated_at, '2026-12-10T00:00:03Z')
  const selectedAttempt = mergeTrainingObservation(undefined, {
    id: 'job',
    round_id: 'old',
    attempt_id: 'old',
    aggregateCurrent: false,
    aggregate: growing.aggregate,
  })
  assert.equal(
    selectedAttempt.trainer_summary,
    null,
    'Current native samples never appear in a selected historical attempt',
  )
  const differentJob = mergeTrainingObservation(growing, {
    id: 'other',
    aggregate: { workloadId: 'job', kind: 'training', lossSeries: growing.aggregate.lossSeries },
  })
  assert.equal(differentJob.trainer_summary, null)
  const old = { bytes: 4495, totalBytes: 999524930, percent: 0, observedAt: '2026-01-01T00:00:00Z' }
  const fresh = {
    bytes: 999524930,
    totalBytes: 999524930,
    percent: 100,
    phase: 'verified',
    observedAt: '2026-01-01T00:01:00Z',
  }
  for (const [detail, aggregate] of [
    [old, fresh],
    [fresh, old],
  ]) {
    const progress = observedProgress({
      operation: 'deployment',
      observation: {
        weightPreparation: detail,
        aggregate: {
          progress: { ...aggregate, bytes: undefined, completed: aggregate.bytes, unit: 'bytes' },
        },
      },
    })
    assert.equal(progress.percent, 100)
    assert.equal(progress.total, 999524930)
    assert.equal(progress.completed, 999524930)
    assert.equal(progress.unit, 'bytes')
  }
  const cases = observedProgress({
    operation: 'evaluation',
    observation: {
      completedCases: 3,
      totalCases: 10,
      aggregate: { progress: { completed: 1, total: 10, percent: 10 } },
    },
  })
  assert.equal(cases.completed, 3)
  assert.equal(cases.percent, 30, 'Verified Runner progress can advance ahead of a stale aggregate')
  assert.equal(
    observedProgress({
      operation: 'evaluation',
      observation: {
        completedCases: 2,
        totalCases: 10,
        aggregate: { progress: { completed: 4, total: 10 } },
      },
    }).completed,
    4,
    'A lagging detail cannot hide newer verified aggregate progress',
  )
  assert.equal(
    observedProgress({
      operation: 'evaluation',
      observation: {
        state: 'completed',
        completedCases: 3,
        totalCases: 10,
        aggregate: { progress: { completed: 4, total: 10 } },
      },
    }).completed,
    3,
    'A final native receipt remains authoritative',
  )

  const ahead = mergeTrainingObservation(metrics, {
    ...metrics,
    aggregate: { workloadId: 'job', kind: 'training', progress: { completed: 9, total: 50, unit: 'steps' } },
  })
  assert.equal(
    ahead.progress.global_step,
    9,
    'Fresh aggregate counters must advance even while the detailed Trainer snapshot lags',
  )
  assert.equal(
    ahead.trainer_summary.last_loss,
    0.75,
    'Advancing a counter must not fabricate a new Loss sample',
  )
  const countOnly = mergeTrainingObservation(undefined, {
    id: 'job',
    telemetry: { phases: { trainer_step_observed: { details: { global_step: 50, total_steps: 50 } } } },
  })
  assert.equal(countOnly.samples_retained, false, 'No Loss sample must not be labelled as retained Loss')
  assert.equal(countOnly.trainer_summary.trend.length, 0)
  const noStep = mergeTrainingObservation(undefined, {
    id: 'job',
    aggregate: { metrics: [{ name: 'train/loss', value: 0.8 }] },
  })
  assert.equal(
    noStep.trainer_summary,
    null,
    'A Loss without a step is not assigned an invented chart position',
  )
  const wrong = mergeTrainingObservation(
    undefined,
    { id: 'job', round_id: 'round', attempt_id: 'attempt', attempts: [{}, {}] },
    { jobId: 'other', items: [{ step: 8, details: { loss: 0.1 } }] },
  )
  assert.equal(wrong.trainer_summary, null, 'Another job cannot supply metrics')
  const lagged = mergeTrainingObservation(
    observation,
    {
      ...observation,
      trainer_summary: null,
      phase: 'training',
      progress: { global_step: 0, total_steps: 50 },
    },
    {
      jobId: 'job',
      roundId: 'round',
      attemptId: 'attempt',
      items: [{ step: 5, timestamp: '2026-12-08T08:00:02Z', details: { loss: 0.7 } }],
    },
  )
  assert.equal(lagged.progress.global_step, 5, 'An initialized counter cannot hide a newer measured log step')
  assert.equal(
    lagged.trainer_summary.trend.length,
    5,
    'A lagging counter does not clear same-attempt history',
  )
  const staleSummary = mergeTrainingObservation(observation, {
    ...observation,
    phase: 'training',
    progress: { global_step: 2, total_steps: 50 },
    trainer_summary: { global_step: 2, last_loss: 1.5, trend: [{ step: 2, loss: 1.5 }] },
  })
  assert.equal(staleSummary.progress.global_step, 4)
  assert.equal(
    staleSummary.trainer_summary.last_loss,
    0.8,
    'A lagging summary cannot replace a newer measured Loss',
  )
  const wrongAttempt = mergeTrainingObservation(
    undefined,
    { id: 'job', round_id: 'round', attempt_id: 'attempt', attempts: [{ attempt_id: 'attempt' }] },
    { jobId: 'job', roundId: 'round', attemptId: 'other', items: [{ step: 9, details: { loss: 0.1 } }] },
  )
  assert.equal(wrongAttempt.trainer_summary, null, 'A mismatched log attempt cannot supply metrics')
  const counterOnly = mergeTrainingObservation(
    observation,
    { ...observation, trainer_summary: null },
    {
      jobId: 'job',
      roundId: 'round',
      attemptId: 'attempt',
      items: [{ step: 6, timestamp: '2026-12-08T08:00:03Z', details: {} }],
    },
  )
  assert.equal(
    counterOnly.trainer_summary.log_updated_at,
    '2026-12-08T08:00:01Z',
    'A step-only observation must not make an older Loss sample look fresh',
  )
  const ambiguous = mergeTrainingObservation(
    undefined,
    { id: 'job', round_id: 'round', attempt_id: null, attempts: [{}, {}] },
    { jobId: 'job', roundId: 'round', items: [{ step: 9, details: { loss: 0.1 } }] },
  )
  assert.equal(ambiguous.trainer_summary, null, 'Unscoped logs cannot join multiple attempts')
  const wrongSummary = mergeTrainingObservation(undefined, {
    id: 'job',
    attempt_id: 'attempt',
    attempts: [{ attempt_id: 'other', trainer_summary: { global_step: 3, last_loss: 0.1 } }],
  })
  assert.equal(
    wrongSummary.trainer_summary,
    null,
    'A sole mismatched attempt summary is not current evidence',
  )
  const next = mergeTrainingObservation(observation, {
    id: 'job',
    round_id: 'new-round',
    attempt_id: 'new-attempt',
    progress: { global_step: 1, total_steps: 10 },
    trainer_summary: { global_step: 1, last_loss: 2, trend: [{ step: 1, loss: 2 }] },
  })
  assert.equal(next.trainer_summary.trend.length, 1, 'Separate attempts never share a Loss curve')
  const retained = mergeTrainingObservation(observation, {
    ...observation,
    trainer_summary: null,
    progress: { global_step: null, total_steps: 50 },
  })
  assert.equal(retained.samples_retained, true)
  assert.equal(retained.trainer_summary.trend.length, 4)
  assert.equal(observedProgress({ kind: 'training', phase: 'running' }).percent, null)
  for (const state of ['ready', 'expired', 'succeeded', 'failed', 'cancelled', 'unknown'])
    assert.equal(showProgress(state, false, { percent: null }), false)
  assert.equal(showProgress('running', false, { percent: null }), true)
  assert.equal(showProgress('running', true, { percent: null }), false)
  assert.equal(showProgress('succeeded', true, { percent: 100 }), true)
  assert.equal(showProgress('expired', true, { percent: 40 }), false)
  assert.equal(observedProgress({ observation: { progress: { completed: 0, total: 80 } } }).percent, 0)
  assert.equal(observedProgress({ observation: { progress: { completed: 4, total: 0 } } }).percent, null)
  const prepared = { runId: 'local-set', specDigest: 'digest', phase: 'prepared' }
  const ready = { ...prepared, phase: 'ready', registry: 'posttrain-local', independentReady: true }
  const listedPhase = (receipt, row = prepared) =>
    taskRows({ refs: { benchmarks: [row] } }, 'A', 'data', [], [receipt])[0].phase
  assert.equal(listedPhase(ready), 'ready')
  for (const mismatch of [
    { runId: 'other' },
    { specDigest: 'changed' },
    { registry: 'eval-local' },
    { independentReady: false },
    { phase: 'failed' },
  ]) {
    assert.equal(listedPhase({ ...ready, ...mismatch }), 'prepared')
  }
  assert.equal(listedPhase(ready, { ...prepared, phase: 'failed' }), 'failed')
  const rows = taskRows(
    { refs: { training: [{ kind: 'training', runId: 'local', remoteId: 'remote', projectId: 'A' }] } },
    'A',
    'training',
    [{ kind: 'training', id: 'remote' }],
  )
  assert.equal(rows.length, 1)
  assert.equal(
    taskRows(
      { refs: { training: [{ kind: 'training', runId: 'other', projectId: 'B' }] } },
      'A',
      'training',
      [],
    ).length,
    0,
  )
  const record = consoleRecord({
    id: 'synthetic',
    kind: 'upload',
    phase: 'uploading',
    spec: { size: 128, path: '/private/file', projectId: 'A' },
    transferredBytes: 0,
    observation: { token: 'private', signedUrl: 'https://private' },
  })
  assert.equal(record.progress.percent, 0)
  assert.doesNotMatch(JSON.stringify(record), /private|signedUrl|token/)
})

test('platform historical training outputs resolve without local records and reject stale or mismatched results', async () => {
  const { collectTrainingOutputs, resultOutputId } = await import('../src/ui/training-result-link.ts')
  const { deploymentModels } = await import('../src/ui/model-identity.ts')
  const project = '11111111-1111-4111-8111-111111111111',
    model = '22222222-2222-4222-8222-222222222222',
    job = '33333333-3333-4333-8333-333333333333',
    other = '44444444-4444-4444-8444-444444444444'
  const receipt = { kind: 'manifest-receipt', versionId: model }
  assert.equal(resultOutputId(receipt, job), model)
  assert.equal(
    resultOutputId({ kind: 'training-result', jobId: job, platform: { model_version_id: model } }, job),
    model,
  )
  assert.throws(
    () =>
      resultOutputId({ kind: 'training-result', jobId: other, platform: { model_version_id: model } }, job),
    /UPSTREAM_JOB_MISMATCH/,
  )
  assert.throws(
    () => resultOutputId({ kind: 'manifest-receipt', versionId: job.slice(0, 8) }, job),
    /TRAINING_OUTPUT_UNAVAILABLE/,
  )
  const row = {
      projectId: project,
      kind: 'training',
      phase: 'succeeded',
      remoteId: job,
      name: 'Same name',
      datasetName: 'Same data',
    },
    outputs = [],
    cache = new Map()
  await collectTrainingOutputs(
    [
      row,
      { ...row, runId: 'duplicate-local' },
      { ...row, projectId: other },
      { ...row, remoteId: other, phase: 'running' },
    ],
    project,
    async (name, args) => {
      assert.equal(name, 'read_training_result')
      assert.deepEqual(args, { projectId: project, jobId: job })
      return receipt
    },
    cache,
    () => true,
    (r) => outputs.push(r),
  )
  assert.equal(outputs.length, 1)
  assert.equal(outputs[0].outputModelId, model)
  const state = {
    refs: { training: [] },
    trainingOutputs: outputs,
    catalogs: [
      {
        query: 'list_project_models',
        args: { projectId: project },
        value: { items: [{ id: model, name: 'Unrelated display name', ready_at: '2026-12-09' }] },
      },
    ],
  }
  assert.equal(deploymentModels(state, project)[0].source, '平台训练产物')
  assert.equal(
    deploymentModels(state, project)[0].training.remoteId,
    job,
    'Provenance follows the result ID, never the model name',
  )
  assert.equal(
    deploymentModels(
      { ...state, trainingOutputs: outputs.map((r) => ({ ...r, projectId: other })) },
      project,
    )[0].training,
    undefined,
  )
  let now = 1000,
    failed = true
  const missing = [],
    negative = new Map()
  const query = async () => {
    if (failed) throw Error('not published')
    return receipt
  }
  await collectTrainingOutputs(
    [row],
    project,
    query,
    negative,
    () => true,
    (r) => missing.push(r),
    () => now,
  )
  assert.equal(missing.at(-1).outputState, 'unavailable')
  failed = false
  await collectTrainingOutputs(
    [row],
    project,
    query,
    negative,
    () => true,
    (r) => missing.push(r),
    () => now,
  )
  assert.equal(missing.at(-1).outputModelId, undefined, 'Negative results observe a retry delay')
  now += 30000
  await collectTrainingOutputs(
    [row],
    project,
    query,
    negative,
    () => true,
    (r) => missing.push(r),
    () => now,
  )
  assert.equal(missing.at(-1).outputModelId, model)
  let valid = true
  const releases = [],
    dispatched = [],
    stale = []
  const jobs = Array.from({ length: 5 }, (_, i) => ({
    ...row,
    remoteId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  }))
  const pending = collectTrainingOutputs(
    jobs,
    project,
    async (_name, args) => {
      dispatched.push(args.jobId)
      return new Promise((resolve) => releases.push(() => resolve(receipt)))
    },
    new Map(),
    () => valid,
    (r) => stale.push(r),
  )
  assert.equal(releases.length, 3, 'At most three historical result reads run concurrently')
  valid = false
  for (const release of releases) release()
  await pending
  assert.equal(stale.length, 0, 'A context change rejects completed old reads')
  assert.equal(dispatched.length, 3, 'A context change stops dispatch of queued jobs')
})

test('transient login reads retain verified status, bound retries and discard late or disposed responses', async () => {
  const requests = [],
    timers = new Map()
  let next = 0
  const monitor = createLoginMonitor(
    () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    {
      setTimer: (fn, delay) => {
        const id = ++next
        timers.set(id, { fn, delay })
        return id
      },
      clearTimer: (id) => timers.delete(id),
    },
  )
  const run = (delay) => {
    const found = [...timers].find(([, timer]) => timer.delay === delay)
    assert.ok(found, `Missing timer ${delay}`)
    timers.delete(found[0])
    found[1].fn()
  }
  const off = monitor.subscribe(() => {}),
    offSecond = monitor.subscribe(() => {})
  assert.equal(requests.length, 1, 'Both mounted views share one status read')
  const loggedIn = { state: 'authenticated', authenticated: true, epoch: 'verified-login' }
  requests[0].resolve(loggedIn)
  await turn()
  assert.equal(monitor.getSnapshot().status.authenticated, true)
  monitor.refresh()
  assert.ok(
    [...timers.values()].some((timer) => timer.delay === 15000),
    'Allow a slow status read during an authenticated operation',
  )
  requests[1].reject(Error('connection lost'))
  await turn()
  assert.equal(monitor.getSnapshot().failed, true)
  assert.equal(monitor.getSnapshot().status.epoch, 'verified-login')
  monitor.refresh()
  run(8000)
  assert.equal(monitor.getSnapshot().failed, true)
  monitor.refresh()
  const count = requests.length
  monitor.refresh()
  assert.equal(requests.length, count, 'At most two native reads remain outstanding')
  requests[3].resolve(loggedIn)
  await turn()
  assert.equal(monitor.getSnapshot().failed, false)
  requests[2].resolve({ state: 'logged-out', authenticated: false })
  await turn()
  assert.equal(
    monitor.getSnapshot().status.authenticated,
    true,
    'An older delayed reply cannot overwrite a successful retry',
  )
  monitor.refresh()
  requests[4].resolve({ state: 'logged-out', authenticated: false })
  await turn()
  assert.equal(
    monitor.getSnapshot().status.authenticated,
    false,
    'A current authoritative logout still revokes the UI login',
  )
  monitor.refresh()
  monitor.accept({ ...loggedIn, epoch: 'next-login' })
  requests[5].resolve(loggedIn)
  await turn()
  assert.equal(monitor.getSnapshot().status.epoch, 'next-login')
  monitor.refresh()
  off()
  offSecond()
  requests[6].resolve(loggedIn)
  await turn()
  assert.equal(monitor.getSnapshot().status, undefined)
  assert.equal(timers.size, 0)
})

test('launch recovery ignores legacy receipts and resumes only opted-in system launches', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    value: { location: { href: 'http://synthetic.test/' } },
    configurable: true,
  })
  try {
    for (const launchProtocol of [undefined, 'system-v1'])
      for (const state of ['completed', 'stopped', 'archived', 'awaiting-session']) {
        const calls = [],
          row = {
            id: 'historical-assist',
            workspaceId: 'C',
            state,
            launchProtocol,
            launchPending: true,
            unread: false,
          }
        const ctx = {
          availability: { getSnapshot: () => ({ availability: 'active' }) },
          locale: { getSnapshot: () => 'zh-CN' },
          agnes: {
            workspace: {
              list: async () => ({ items: [{ available: true, name: 'Post-training', path: '/synthetic' }] }),
              ensure: async () => assert.fail('Existing project must be reused'),
            },
            session: {
              list: async () => ({ items: [{ sessionId: 'synthetic-chat' }] }),
              rename: async () => {},
            },
            createSession: async (options) => {
              calls.push(options)
              return { id: options.sessionKey, followUp: async () => {} }
            },
          },
          profile: {
            services: {
              query: async (name) =>
                name === 'posttrain.assist.inbox'
                  ? { items: [row] }
                  : { authenticated: true, epoch: 'fixture' },
              effect: async () => ({
                state: 'completed',
                output: {
                  sessionId: 'synthetic-chat',
                  title: 'Training · fixture',
                  cwd: '/synthetic',
                  agent: '@agh/posttrain-plugin#task-assistant',
                },
              }),
            },
          },
        }
        const stop = followAssistanceLaunches(ctx)
        try {
          await new Promise((resolve) => setImmediate(resolve))
          assert.equal(
            calls.length,
            launchProtocol === 'system-v1' && !['stopped', 'archived'].includes(state) ? 1 : 0,
            state + ' must not revive a legacy automatic launch',
          )
        } finally {
          stop()
        }
      }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  }
})

test('terminal GPU checks recover delayed data, preserve history, stop at a finite budget and ignore disposed reads', async () => {
  const { monitorTrainingGpu } = await import('../src/ui/training-gpu-state.ts')
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  const fake = () => {
    let now = 0,
      id = 0,
      visible = true
    const tasks = new Map()
    return {
      clock: {
        now: () => now,
        visible: () => visible,
        later: (fn, ms) => {
          tasks.set(++id, { fn, at: now + ms })
          return id
        },
        cancel: (key) => tasks.delete(key),
      },
      hide: () => (visible = false),
      show: () => (visible = true),
      async advance(ms) {
        now += ms
        const due = [...tasks].filter(([, v]) => v.at <= now)
        for (const [id, v] of due) {
          tasks.delete(id)
          v.fn()
        }
        await flush()
      },
    }
  }
  const samples = {
    status: 'ok',
    quality: 'historical',
    source: 'synthetic',
    latestSampleAt: '2026-01-01T00:00:00Z',
    devices: [{ deviceRef: 'gpu', metrics: { util_percent: [{ at: '2026-01-01T00:00:00Z', value: 0 }] } }],
  }
  const empty = { status: 'unavailable', reasonCodes: ['gpu_observation_pending'], devices: [] }
  let f = fake(),
    states = [],
    ready = false
  let stop = monitorTrainingGpu({
    terminal: true,
    budget: { reads: 0 },
    clock: f.clock,
    request: async () => (ready ? samples : empty),
    publish: (s) => states.push(s),
  })
  await flush()
  assert.equal(states.at(-1).retrying, true)
  ready = true
  await f.advance(15000)
  assert.equal(
    states.at(-1).value.devices[0].metrics.util_percent[0].value,
    0,
    'A real zero sample is displayed after terminal recovery',
  )
  assert.equal(states.at(-1).retrying, false)
  stop()
  f = fake()
  states = []
  let budget = { reads: 0 }
  stop = monitorTrainingGpu({
    terminal: true,
    budget,
    clock: f.clock,
    request: async () => empty,
    publish: (s) => states.push(s),
  })
  await flush()
  for (let i = 0; i < 21; i++) await f.advance(15000)
  assert.equal(budget.reads, 20, 'The terminal read budget is a bounded public behavior')
  assert.equal(states.at(-1).exhausted, true)
  stop()
  // Reopening a panel cannot silently reset the same stream budget.
  stop = monitorTrainingGpu({
    terminal: true,
    budget,
    clock: f.clock,
    request: async () => assert.fail('Exhausted automatic budget must not issue another request'),
    publish: (s) => states.push(s),
  })
  await flush()
  assert.equal(states.at(-1).exhausted, true)
  stop()
  f = fake()
  states = []
  f.hide()
  budget = { reads: 0 }
  stop = monitorTrainingGpu({
    terminal: true,
    budget,
    clock: f.clock,
    request: async () => empty,
    publish: (s) => states.push(s),
  })
  await f.advance(300001)
  assert.equal(budget.reads, 0)
  assert.equal(states.at(-1).exhausted, true)
  stop()
  f = fake()
  states = []
  stop = monitorTrainingGpu({
    terminal: true,
    budget: { reads: 0 },
    clock: f.clock,
    initial: samples,
    request: async () => empty,
    publish: (s) => states.push(s),
  })
  await flush()
  assert.equal(states.at(-1).value.retained, true)
  assert.equal(states.at(-1).value.latestSampleAt, samples.latestSampleAt)
  assert.equal(states.at(-1).value.devices[0].deviceRef, 'gpu')
  stop()
  let release
  states = []
  stop = monitorTrainingGpu({
    terminal: false,
    budget: { reads: 0 },
    clock: f.clock,
    request: () => new Promise((resolve) => (release = resolve)),
    publish: (s) => states.push(s),
  })
  stop()
  release(samples)
  await flush()
  assert.equal(states.length, 1)
  assert.equal(states[0].value, undefined, 'A disposed request cannot publish into another task or panel')
})

test('trial chat distinguishes a length stop from local clipping even for old receipts', async () => {
  const { ChatNotice, Facts } = await import('../src/ui/facts.ts')
  const { consoleRecord } = await import('../src/ui/records.ts')
  const { renderToStaticMarkup } = createRequire(hostPath('packages/web/package.json'))('react-dom/server')
  const t = (text) => text
  const { observation } = consoleRecord({
    input: { operation: 'chat' },
    observation: {
      replyTruncated: false,
      finish_reason: 'length',
      reply: '<think>',
      effectiveMaxTokens: 128,
    },
  })
  const facts = renderToStaticMarkup(React.createElement(Facts, { value: observation, t }))
  assert.match(facts, /回答已截断.*>是</)
  assert.match(facts, /&lt;think&gt;/)
  assert.match(facts, /实际输出上限.*128/)
  const notice = (record) => renderToStaticMarkup(React.createElement(ChatNotice, { observation: record, t }))
  assert.match(notice(observation), /关闭深度思考/)
  assert.match(notice({ replyTruncated: true, finish_reason: 'stop' }), /8,192/)
  assert.equal(notice({ replyTruncated: false, finish_reason: 'stop' }), '')
  const bounded = consoleRecord({
    input: {
      operation: 'chat',
      messages: [{ role: 'assistant', content: 'private input', reasoning_content: 'private reasoning' }],
    },
    observation: { reply: '回答', reasoning_content: '测'.repeat(32000), replyTruncated: false },
  })
  assert.ok(Buffer.byteLength(JSON.stringify(bounded)) <= 60000)
  assert.doesNotMatch(JSON.stringify(bounded), /private/)
  assert.equal(bounded.observation.reply, '回答')
  assert.equal(bounded.observation.reasoningTruncated, true)
  assert.equal(bounded.observation.replyTruncated, false)
  const folded = renderToStaticMarkup(
    React.createElement(Facts, { value: { reply: 'final answer', reasoning_content: 'separate text' }, t }),
  )
  assert.match(folded, /<details><summary>思考过程<\/summary>.*separate text.*<\/details>/)
  assert.equal(folded.split('separate text').length, 2)
})

test('evaluation cases keep empty scored text distinct from missing text and fold raw answers', async () => {
  const { EvaluationOverview } = await import('../src/ui/insights.tsx')
  const { TaskCases } = await import('../src/ui/task-cases.tsx')
  const { renderToStaticMarkup } = createRequire(hostPath('packages/web/package.json'))('react-dom/server')
  const overview = (data) =>
    renderToStaticMarkup(
      React.createElement(EvaluationOverview, {
        data,
        progress: {},
        config: { preserveThinking: true },
        terminal: true,
        t: (v) => v,
      }),
    )
  assert.doesNotMatch(overview({}), /保留历史思考|深度思考/)
  assert.match(
    overview({ enableThinking: true, preserveThinking: false }),
    /深度思考<\/span><b>是.*保留历史思考<\/span><b>否/,
  )
  const render = (extra) =>
    renderToStaticMarkup(
      React.createElement(TaskCases, { extra, caseFilter: 'all', t: (x) => x, button: () => null }),
    )
  const markup = render({
    items: [
      {
        caseId: 'one',
        responseText: '<think>unfinished',
        scoredResponseText: '',
        thinkingIncomplete: true,
        thinkingTruncatedByStop: true,
      },
      { caseId: 'two', responseText: '<think>ok</think>B', scoredResponseText: 'B', thinkingStripped: true },
      { caseId: 'old', responseText: 'legacy' },
    ],
  })
  assert.match(markup, /评分文本为空.*思考未完成.*停止符截断.*<details>.*原始回答.*&lt;think&gt;unfinished/)
  assert.match(markup, /评分文本.*B.*已剥离思考.*&lt;think&gt;ok/)
  assert.match(markup, /legacy/)
})

test('training receipt groups readable configuration and results without nesting definition lists', async () => {
  const { TrainingReceipt } = await import('../src/ui/receipt-details.ts')
  const { renderToStaticMarkup } = createRequire(hostPath('packages/web/package.json'))('react-dom/server')
  const t = (v, vars = {}) => v.replace(/\{(.*?)\}/g, (_, key) => String(vars[key]))
  const { consoleRecord } = await import('../src/ui/records.ts')
  const record = consoleRecord({
    id: 'synthetic',
    kind: 'training',
    phase: 'succeeded',
    spec: {
      projectId: 'project',
      modelName: '<script>unsafe()</script>',
      trainingObjective: 'sft',
      updateMethod: 'lora',
      trainingOptions: { learning_rate: 0, max_steps: 50 },
    },
    result: {
      versionId: '22222222-2222-4222-8222-222222222222',
      resourceReleased: false,
      receiptRef: 'private-receipt',
    },
    observation: {
      trainer_summary: { effective_options: { max_steps: 42 } },
      telemetry: { source: 'technical-event' },
    },
  })
  assert.equal(record.configuration.trainingObjective, 'sft')
  assert.equal(record.configuration.updateMethod, 'lora')
  const markup = renderToStaticMarkup(React.createElement(TrainingReceipt, { ...record, t, locale: 'zh-CN' }))
  const window = new Window()
  window.document.body.innerHTML = markup
  const root = window.document.querySelector('.pt-receipt')
  assert.equal(root.open, false)
  assert.match(root.textContent, /训练配置|结果回执/)
  assert.equal(
    root.querySelectorAll('dd dl').length,
    0,
    'Object groups never become a value column of another object',
  )
  assert.match(root.textContent, /学习率0/, 'A reported zero stays zero')
  assert.match(
    root.textContent,
    /实际生效参数最大训练步数42/,
    'Effective options remain separate from submitted options',
  )
  assert.match(root.textContent, /资源已释放否/, 'False release evidence is retained')
  assert.equal(root.querySelectorAll('script').length, 0, 'Business values render as text')
  assert.match(root.textContent, /<script>unsafe/)
  assert.equal(root.querySelector('button').getAttribute('aria-label'), '复制 项目 ID')
  assert.doesNotMatch(
    root.textContent,
    /private-receipt|technical-event/,
    'Receipt references stay hidden and technical data is collapsed',
  )
  const empty = renderToStaticMarkup(
    React.createElement(TrainingReceipt, {
      configuration: {},
      result: null,
      observation: {},
      t,
      locale: 'en',
    }),
  )
  assert.match(empty, /尚未提供结果回执/)
  assert.doesNotMatch(empty, /已完成/)
  window.happyDOM.abort()
})

test('assistance chat titles persist independently, survive lost replies and preserve existing names', async () => {
  const metadata = new Map(),
    records = new Map(),
    starts = [],
    renamed = []
  let loseRename = false,
    denyRename = false,
    wrongSession = false
  const make = () => ({
    availability: { getSnapshot: () => ({ availability: 'active' }) },
    locale: { getSnapshot: () => 'en' },
    agnes: {
      workspace: {
        list: async () => ({ items: [{ available: true, name: 'Post-training', path: '/synthetic' }] }),
        ensure: async () => assert.fail('Existing project must be reused'),
      },
      createSession: async (options) => {
        if (!metadata.has(options.sessionKey))
          metadata.set(options.sessionKey, { sessionId: options.sessionKey })
        return { id: wrongSession ? 'wrong' : options.sessionKey }
      },
      session: {
        list: async ({ q }) => ({
          items: [...metadata.values()].filter((r) => r.sessionId === q.text).map((r) => ({ ...r })),
        }),
        rename: async (id, title) => {
          if (denyRename) throw Error('CAPABILITY_DENIED')
          metadata.set(id, { sessionId: id, title, titleSource: 'user' })
          renamed.push(id)
          if (loseRename) {
            loseRename = false
            throw Error('REPLY_LOST')
          }
          return metadata.get(id)
        },
      },
      services: {
        effect: async (_name, _input, { sessionId }) => {
          assert.ok(metadata.get(sessionId)?.title, 'Name must be durable before the first system turn')
          starts.push(sessionId)
          return { queued: true }
        },
      },
    },
    profile: {
      services: {
        query: async () => ({ authenticated: true, epoch: 'fixture' }),
        effect: async (_name, input) => {
          let row = records.get(input.assistanceId)
          if (!row) {
            row = {
              sessionId: input.assistanceId + '-chat',
              title: input.assistanceId,
              created: false,
              queued: false,
            }
            records.set(input.assistanceId, row)
          }
          if (input.stage === 'created') row.created = true
          if (input.stage === 'submitted') row.queued = true
          return {
            state: 'completed',
            output: {
              ...row,
              cwd: '/synthetic',
              agent: '@agh/posttrain-plugin#task-assistant',
              alreadyQueued: row.queued,
            },
          }
        },
      },
    },
  })
  const restricted = {
    agnes: { services: {} },
    profile: {
      services: { query: () => assert.fail('A restricted client must not read pending launch commands') },
    },
  }
  assert.equal(canLaunchAssistance(restricted), false)
  followAssistanceLaunches(restricted)()
  await assert.rejects(handoffAssistance(restricted, 'C', { id: 'blocked' }), /ASSIST_CLIENT_UNAVAILABLE/)
  const ctx = make()
  assert.equal(canLaunchAssistance(ctx), true)
  await handoffAssistance(ctx, 'C', { id: 'Training · aaaaaaaa' })
  await handoffAssistance(ctx, 'C', { id: 'Deployment · bbbbbbbb' })
  assert.deepEqual(
    [...metadata.values()].map((r) => r.title),
    ['Training · aaaaaaaa', 'Deployment · bbbbbbbb'],
    'Creating B never erases A',
  )
  loseRename = true
  await assert.rejects(handoffAssistance(ctx, 'C', { id: 'Evaluation · cccccccc' }), /REPLY_LOST/)
  const id = 'Evaluation · cccccccc-chat'
  assert.ok(metadata.get(id).title)
  assert.equal(starts.includes(id), false)
  await handoffAssistance(make(), 'C', { id: 'Evaluation · cccccccc' })
  assert.equal(
    renamed.filter((r) => r === id).length,
    1,
    'Recovery reads saved metadata after a lost rename response',
  )
  const manual = 'Training · manual-chat'
  metadata.set(manual, { sessionId: manual, title: 'My chosen title', titleSource: 'user' })
  await handoffAssistance(make(), 'C', { id: 'Training · manual' })
  assert.equal(metadata.get(manual).title, 'My chosen title')
  denyRename = true
  await assert.rejects(handoffAssistance(make(), 'C', { id: 'refused' }), /CAPABILITY_DENIED/)
  assert.equal(records.get('refused').created, false)
  assert.equal(starts.includes('refused-chat'), false)
  denyRename = false
  wrongSession = true
  await assert.rejects(handoffAssistance(make(), 'C', { id: 'wrong' }), /CONFLICT/)
  assert.equal(renamed.includes('wrong'), false)
})

test('locale copy renders through the shared t surface without requiring bind', async () => {
  const { createClientPanelTestHost } = await import('@agnes/web-client/testkit')
  const { useCopy } = await import('../src/ui/locale.ts')
  const { catalog } = await import('../src/ui/messages.ts')
  function Probe({ ctx }) {
    const t = useCopy(ctx)
    return React.createElement('p', null, t('复制 {field}', { field: 'Task ID' }), ' / ', t('Business label'))
  }
  for (const language of ['en', 'zh-CN'])
    for (const scoped of [false, true]) {
      const identity = {
        packageId: '@agh/posttrain-plugin',
        rowId: 'web:locale-fixture',
        revision: 'fixture',
        homeEntries: [{ id: 'locale-probe', placement: 'primary' }],
        binding: {
          owner: 'web:locale-fixture',
          packageId: '@agh/posttrain-plugin',
          lifetime: 'profile',
          availability: 'active',
          integrity: 'fixture',
          profileId: 'test',
          activationId: 'test',
        },
      }
      const host = await createClientPanelTestHost(
        {
          apply(ctx) {
            ctx.effect(() => ctx.locale.register('@agh/posttrain-plugin', catalog))
            const locale = scoped
              ? {
                  getSnapshot: ctx.locale.getSnapshot,
                  subscribe: ctx.locale.subscribe,
                  t(key, vars) {
                    assert.equal(this, locale)
                    return ctx.locale.t(key, vars)
                  },
                }
              : ctx.locale
            if (scoped)
              assert.equal(locale.bind, undefined, 'The native additive locale facade has no bind method')
            ctx.homeEntries.register({
              id: 'locale-probe',
              order: 0,
              placement: 'primary',
              icon: 'file',
              titleKey: 'posttrain.copy.复制',
              component: () => React.createElement(Probe, { ctx: { ...ctx, locale } }),
            })
          },
        },
        identity,
        async () => assert.fail('No backend or credentials are needed for locale rendering'),
        language,
      )
      try {
        await host.render('locale-probe')
        assert.equal(
          host.container.textContent,
          (language === 'en' ? 'Copy Task ID' : '复制 Task ID') + ' / Business label',
        )
      } finally {
        await host.dispose()
      }
    }
})

test('detail reads share in-flight status and reuse only recent completed pages until refresh', async (t) => {
  const { createTaskReads } = await import('../src/ui/task-reads.ts')
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const status = 'read_workload_observation',
    cases = 'read_evaluation_cases'
  const target = { kind: 'evaluation', workloadId: 'job', projectId: 'p' }
  const page = { cloudJobId: 'job', projectId: 'p', offset: 0 }
  let state = 'running',
    count = 0,
    valid = true,
    pending = false
  const source = async () => ({
    state,
    count: ++count,
    ...(pending ? { reason: { retryAction: 'poll' } } : {}),
  })
  const read = createTaskReads(source, () => valid)
  const first = read(status, target)
  assert.equal(first, read(status, target))
  assert.notDeepEqual(await first, await read(status, target))
  state = 'completed'
  pending = true
  assert.notDeepEqual(await read(status, target), await read(status, target))
  pending = false
  const final = await read(status, target)
  const result = await read(cases, page)
  t.mock.timers.tick(500)
  assert.deepEqual(await read(status, target), final)
  assert.deepEqual(await read(cases, page), result)
  assert.notDeepEqual(await read(cases, { ...page, offset: 20 }), result)
  assert.notDeepEqual(await createTaskReads(source, () => true)(cases, page), result)
  t.mock.timers.tick(30000)
  assert.notDeepEqual(await read(status, target), final)
  assert.notDeepEqual(await read(cases, page), result)
  valid = false
  await assert.rejects(read(cases, page), /READ_SCOPE_CHANGED/)
})

test('option directories expire, refresh explicitly and never cross a login, workspace or project', async () => {
  const { createOptionCache, formReader, shareReads } = await import('../src/ui/read-loading.ts')
  let now = 0
  const cache = createOptionCache(() => now)
  const scope = { loginEpoch: 'one', workspaceId: 'work', projectId: 'A', generation: 0 }
  await assert.rejects(
    cache.read(scope, 'read_model_quota', { projectId: 'A', page: 2 }, async () => ({ projectId: 'B' })),
    /READ_SCOPE_CHANGED/,
  )
  const args = { availability: 'prepared', page: 1 }
  const source = async () => ({ items: ['old'] })
  const fresh = async () => ({ items: ['fresh'] })
  const load = (s = scope, input = args, force = false) =>
    cache.read(s, 'list_base_models', input, fresh, force)
  await cache.read(scope, 'list_base_models', args, source)
  assert.deepEqual(await load(), { items: ['old'] })
  for (const change of [
    { loginEpoch: 'two' },
    { workspaceId: 'other' },
    { projectId: 'B' },
    { generation: 1 },
  ]) {
    await cache.read(scope, 'list_base_models', args, source, true)
    assert.deepEqual(await load({ ...scope, ...change }), { items: ['fresh'] })
  }
  await cache.read(scope, 'list_base_models', args, source, true)
  assert.deepEqual(await load(scope, { ...args, availability: 'deployable' }), { items: ['fresh'] })
  assert.deepEqual(await load(scope, args, true), { items: ['fresh'] })
  await cache.read(scope, 'list_base_models', args, source, true)
  now += 31000
  assert.deepEqual(await load(), { items: ['fresh'] })
  await assert.rejects(
    cache.read(
      scope,
      'list_base_models',
      args,
      async () => {
        throw Error('denied')
      },
      true,
    ),
    /denied/,
  )
  assert.deepEqual(await cache.read(scope, 'list_base_models', args, source), { items: ['old'] })
  const dataset = { projectId: 'A', page: 1 }
  await assert.rejects(
    cache.read({ ...scope, projectId: 'B' }, 'list_datasets', dataset, () => assert.fail('foreign project')),
    /READ_SCOPE_CHANGED/,
  )
  const models = (read, mode) => cache.read(scope, 'list_project_models', dataset, read, mode)
  await models(source)
  let complete
  const background = models(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
    'background',
  )
  assert.deepEqual(
    await models(fresh),
    { items: ['old'] },
    'Reopen keeps a valid model directory while the list refreshes',
  )
  complete({ items: ['updated'] })
  await background
  assert.deepEqual(await models(source), { items: ['updated'] })
  await assert.rejects(
    models(async () => {
      throw Error('revoked')
    }, 'background'),
    /revoked/,
  )
  assert.deepEqual(await models(fresh), { items: ['fresh'] })
  const stale = models(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
    'background',
  )
  now += 31000
  assert.deepEqual(await models(source), { items: ['old'] })
  complete({ items: ['expired'] })
  await stale
  assert.deepEqual(await models(fresh), { items: ['old'] })
  await cache.read(scope, 'list_datasets', dataset, source)
  await assert.rejects(
    cache.read(scope, 'list_datasets', dataset, async () => ({ next_page: 1 }), true),
    /PAGINATION_INVALID/,
  )
  assert.deepEqual(await cache.read(scope, 'list_datasets', dataset, fresh), { items: ['fresh'] })
  assert.deepEqual(await cache.read(scope, 'list_datasets', { ...dataset, page: 2 }, source), {
    items: ['old'],
  })
  cache.clear()
  const batches = []
  const openTraining = (s) => {
    const grouped = formReader(
      'training',
      s.projectId,
      shareReads(
        async (query, input) => {
          assert.equal(query, 'read_training_form')
          batches.push(input)
          return Object.fromEntries(input.sources.map((name) => [name, { value: { items: [s.projectId] } }]))
        },
        () => true,
      ),
    )
    return Promise.all(
      ['list_base_models', 'read_training_inputs'].map((name) => {
        const params = name === 'list_base_models' ? args : { projectId: s.projectId }
        return cache.read(s, name, params, () => grouped(name, params))
      }),
    )
  }
  await openTraining(scope)
  await openTraining(scope)
  now += 16000
  await openTraining(scope)
  const other = await openTraining({ ...scope, projectId: 'B' })
  assert.deepEqual(
    other.map((r) => r.items),
    [['B'], ['B']],
  )
  assert.deepEqual(batches, [
    { projectId: 'A', sources: ['list_base_models', 'read_training_inputs'] },
    { projectId: 'A', sources: ['read_training_inputs'] },
    { projectId: 'B', sources: ['list_base_models', 'read_training_inputs'] },
  ])
  // A list fetch that is already in flight must not be repeated in the drawer.
  const pending = Promise.withResolvers()
  const requests = []
  const shared = shareReads(
    async (name, params) => {
      requests.push([name, params])
      if (name === 'list_project_models') return pending.promise
      return {
        read_capacity: { value: { gpuTotal: 2 } },
        read_serving_profiles: { code: 'QUERY_UNAVAILABLE' },
      }
    },
    () => true,
  )
  const inFlight = shared('list_project_models', dataset)
  const deployment = formReader('deployment', scope.projectId, shared)
  const reused = deployment('list_project_models', dataset)
  const capacity = deployment('read_capacity', { projectId: 'A' })
  const profiles = deployment('read_serving_profiles', { projectId: 'A' })
  await assert.rejects(profiles, /QUERY_UNAVAILABLE/)
  assert.deepEqual(await capacity, { gpuTotal: 2 })
  pending.resolve({ items: ['m'] })
  assert.deepEqual(await reused, await inFlight)
  assert.deepEqual(requests, [
    ['list_project_models', dataset],
    ['read_deployment_form', { projectId: 'A', sources: ['read_capacity', 'read_serving_profiles'] }],
  ])
  const unsigned = { ...scope, loginEpoch: null }
  await cache.read(unsigned, 'list_base_models', args, source)
  assert.deepEqual(await load(unsigned), { items: ['fresh'] })
  let finish
  const late = cache.read(
    scope,
    'list_base_models',
    args,
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    true,
  )
  await load({ ...scope, projectId: 'B' })
  finish({ items: ['old'] })
  await late
  assert.deepEqual(await load(), { items: ['fresh'] })
})

test('console reads share pending requests, start independent reads immediately and discard expired scopes', async () => {
  const { shareReads, refreshDirectory, appendDirectory } = await import('../src/ui/read-loading.ts')
  let valid = true
  const releases = []
  const read = shareReads(
    () => new Promise((resolve, reject) => releases.push({ resolve, reject })),
    () => valid,
  )
  const first = read('models', { projectId: 'A', page: 1 })
  assert.equal(first, read('models', { page: 1, projectId: 'A' }))
  const other = read('models', { projectId: 'B', page: 1 })
  const rest = Array.from({ length: 6 }, (_, i) => read('datasets', { projectId: 'A', page: i + 1 }))
  assert.equal(releases.length, 8, 'Unrelated queries must start before any earlier query settles')
  releases[1].reject(Error('upstream'))
  await assert.rejects(other, /upstream/)
  releases[0].resolve({ items: ['A'] })
  assert.deepEqual(await first, { items: ['A'] })
  const retry = read('models', { projectId: 'A', page: 1 })
  assert.equal(releases.length, 9)
  valid = false
  const rejected = [...rest, retry].map((p) => assert.rejects(p, /READ_SCOPE_CHANGED/))
  for (const entry of releases.slice(2)) entry.resolve({})
  await Promise.all(rejected)
  await assert.rejects(read('models'), /READ_SCOPE_CHANGED/)
  assert.equal(releases.length, 9)
  const appended = appendDirectory(
    { items: [{ id: 'A' }, { id: 'B', state: 'running' }], next_page: 2 },
    { items: [{ id: 'B', state: 'succeeded' }, { id: 'C' }], next_page: null },
  )
  assert.deepEqual(
    appended.items,
    [{ id: 'A' }, { id: 'B', state: 'succeeded' }, { id: 'C' }],
    'Overlapping cloud pages update the same ID without duplicating display rows',
  )
  assert.equal(appended.next_page, null)
  assert.equal(appended.firstPageSize, 2)
  assert.equal(appended.expanded, true)
  const previous = {
    items: [{ id: 'A', name: 'same' }, { id: 'B', name: 'same' }, { id: 'C' }],
    firstPageSize: 1,
    expanded: true,
    next_page: 3,
  }
  const refreshed = refreshDirectory(previous, { items: [{ id: 'B', state: 'ready' }], next_page: 2 })
  assert.deepEqual(refreshed.items, [{ id: 'B', state: 'ready' }, { id: 'C' }])
  assert.equal(refreshed.next_page, 3, 'A background refresh retains the explicit next-page cursor')
  assert.deepEqual(
    refreshDirectory({ ...previous, expanded: false }, { items: [{ id: 'D' }], next_page: 2 }).items,
    [{ id: 'D' }],
    'An explicit refresh resets accumulated pages',
  )
})

test('training submission checks the prepared configuration against the clicked intent before requesting approval', async () => {
  const { sameBinding } = await import('../src/ui/binding.ts')
  const binding = {
    lifetime: 'profile',
    owner: 'plugin',
    packageId: 'package',
    integrity: 'hash',
    profileId: 'profile',
    activationId: 'activation',
    availability: 'active',
  }
  assert.equal(sameBinding(binding, { ...binding }), true)
  for (const key of Object.keys(binding))
    assert.equal(
      sameBinding(binding, { ...binding, [key]: 'changed' }),
      false,
      `A changed ${key} must invalidate the old scope`,
    )
  assert.equal(sameBinding(binding, undefined), false)
  const { assertTrainingDraft, assertPreparedTraining } = await import('../src/ui/training-submission.ts')
  const input = {
    projectId: 'project',
    modelId: 'model',
    datasetId: 'data',
    recipeId: 'recipe',
    trainingOptions: { max_steps: 50, learning_rate: 0 },
    goal: 'quality',
    successCriteria: 'evaluate',
  }
  const result = {
    kind: 'training',
    phase: 'prepared',
    id: 'run',
    digest: 'digest',
    spec: { ...input, planId: 'plan' },
  }
  const draft = { id: 'plan', revision: 8, args: input }
  assert.doesNotThrow(() => assertTrainingDraft(draft, input))
  assert.doesNotThrow(() => assertTrainingDraft({ ...draft, revision: 11 }, input))
  for (const key of ['modelId', 'datasetId', 'recipeId', 'goal', 'successCriteria'])
    assert.throws(
      () => assertTrainingDraft({ ...draft, args: { ...input, [key]: 'changed' } }, input),
      /TRAINING_CONFIGURATION_CHANGED/,
    )
  assert.throws(
    () => assertTrainingDraft({ ...draft, args: { ...input, trainingOptions: { max_steps: 100 } } }, input),
    /TRAINING_CONFIGURATION_CHANGED/,
  )
  assert.doesNotThrow(() => assertPreparedTraining(result, input, 'plan'))
  const requested = { ...input, thinkingPolicy: 'last_turn_only' }
  const prepared = { ...result, spec: { ...result.spec, thinkingPolicy: 'last_turn_only' } }
  assert.doesNotThrow(() => assertPreparedTraining(prepared, requested, 'plan'))
  assert.doesNotThrow(() => assertTrainingDraft({ ...draft, args: requested }, requested))
  for (const stale of [input, { ...input, thinkingPolicy: 'disabled' }]) {
    assert.throws(
      () => assertTrainingDraft({ ...draft, args: stale }, requested),
      /TRAINING_CONFIGURATION_CHANGED/,
    )
    assert.throws(
      () => assertTrainingDraft({ ...draft, args: requested }, stale),
      /TRAINING_CONFIGURATION_CHANGED/,
    )
    assert.throws(() => assertPreparedTraining(prepared, stale, 'plan'), /TRAINING_CONFIGURATION_CHANGED/)
  }
  const { trainingReviewFields, cloudReviewFields } = await import('../src/ui/approval-fields.ts')
  assert.ok(
    trainingReviewFields(requested, false).reviewFields.find((field) => field.label['zh-CN'] === '思考策略')
      ?.value,
  )
  const evaluation = cloudReviewFields(
    'posttrain_cloud_execute',
    { operation: 'evaluation' },
    { enableThinking: true, preserveThinking: false },
  )
  assert.equal(
    evaluation.reviewFields.find((field) => field.label['zh-CN'] === '保留历史思考')?.value.en,
    'Off',
  )
  for (const key of [
    'site',
    'gpuModel',
    'gpuCount',
    'preferredGpuModels',
    'projectId',
    'modelId',
    'datasetId',
    'recipeId',
    'goal',
    'successCriteria',
    'planId',
  ]) {
    assert.throws(
      () => assertPreparedTraining({ ...result, spec: { ...result.spec, [key]: 'changed' } }, input, 'plan'),
      /TRAINING_CONFIGURATION_CHANGED/,
    )
  }
  assert.throws(
    () =>
      assertPreparedTraining(
        { ...result, spec: { ...result.spec, trainingOptions: { max_steps: 100 } } },
        input,
        'plan',
      ),
    /TRAINING_CONFIGURATION_CHANGED/,
  )
  assert.throws(
    () => assertPreparedTraining({ ...result, phase: 'unknown' }, input, 'plan'),
    /TRAINING_PREPARATION_NOT_CONFIRMED/,
  )
  assert.throws(
    () => assertPreparedTraining({ ...result, spec: undefined }, input, 'plan'),
    /TRAINING_PREPARATION_NOT_CONFIRMED/,
  )
})
