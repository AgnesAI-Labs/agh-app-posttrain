import { API_VERSION } from '@agnes/extension-api'
import { sdkVersion, hostRoot, hostPath, hostVersion } from './sdk.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  randomUUID,
  createHash,
  randomBytes,
  createCipheriv,
  publicEncrypt,
  createPublicKey,
  constants,
} from 'node:crypto'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
import { ScriptedProvider } from '@agnes/host/author-testkit'
import { createTestHost } from '@agnes/host/testkit'
import { pluginRowSource, createLoader, buildCompleteRuntimeTarget } from '@agnes/host'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const requireHost = createRequire(hostPath('packages/host/package.json'))
const {
  createPackageManager,
  runtimePluginSnapshotsFromInventory,
  RuntimeGenerationSnapshotStore,
  emptyLock,
  writeLock,
} = await import(pathToFileURL(requireHost.resolve('@agnes/package-manager')).href)
const requireDaemon = createRequire(hostPath('packages/daemon/package.json'))
const { createPackageAdminService, FilePackageOperationStore } = await import(
  pathToFileURL(requireDaemon.resolve('@agnes/daemon-admin/packages/index')).href
)
import { createPluginRow, buildRuntimeTarget } from '@agnes/plugin-runtime/host'

// Exercise the delivered archive through isolated install/trust, generation copying and the production loader.
// This home has no credentials and never calls the platform, trains, evaluates or changes the user's application.
assert.equal(API_VERSION, sdkVersion, 'The runtime must match the selected SDK')
const archive = process.argv[2]
assert.ok(archive, 'Archive path required')
const root = await mkdtemp(join(tmpdir(), 'posttrain-delivery-'))
const profile = join(root, 'profiles', 'local-dev')
await mkdir(profile, { recursive: true })
writeLock(profile, {
  ...emptyLock('local-dev', hostVersion),
  resolvedProfileHash: `sha256-${'0'.repeat(64)}`,
  seams: Object.fromEntries(
    ['approval', 'checkpoint', 'billing', 'verifier', 'repair', 'artifacts', 'principals'].map((name) => [
      name,
      { provider: 'local' },
    ]),
  ),
  policySnapshot: {
    capabilityCeiling: [
      'hooks',
      'services',
      'ui',
      'store',
      'wake',
      'network',
      'exec',
      'filesystem.read',
      'filesystem.write',
      'tools.invoke',
      'managedServices',
    ],
    workspacePackages: 'require-project-trust',
  },
})
const manager = createPackageManager({
  dataDir: root,
  cwd: root,
  agnesVersion: hostVersion,
  references: async () => [],
  ceiling: [
    'hooks',
    'services',
    'ui',
    'store',
    'wake',
    'network',
    'exec',
    'filesystem.read',
    'filesystem.write',
    'tools.invoke',
    'managedServices',
  ],
})
let host
const previousFetch = globalThis.fetch
const remoteCalls = [],
  token = 'synthetic-host-' + randomUUID(),
  secondToken = 'synthetic-host-' + randomUUID()
const projectId = randomUUID()
const formReads = new Set()
let pendingForm
const model = { id: randomUUID(), name: 'synthetic-workbench-model' }
const query = { query: 'list_project_models', args: { projectId } }
let provider
function providerFactory(profile) {
  provider = new ScriptedProvider({
    models: profile.provider.routes.flatMap((route) => route.models ?? []),
    scripts: [
      [
        { type: 'text_delta', delta: '4' },
        { type: 'done', reason: 'stop' },
      ],
      ...[
        ['skill_read', { name: 'posttrain-train' }],
        ['tool_search', { query: 'posttrain_plan_read' }],
        ['tool_describe', { name: 'posttrain_plan_read' }],
        ['posttrain_plan_read', {}],
        ['tool_search', { query: 'posttrain_cloud_prepare' }],
        ['tool_describe', { name: 'posttrain_cloud_prepare' }],
        ['tool_describe', { name: 'posttrain_cloud_execute' }],
      ].map(([name, args]) => [
        { type: 'toolcall_end', via: 'native', call: { toolUseId: '', name, args, ordinal: 0 } },
        { type: 'done', reason: 'toolUse' },
      ]),
      [
        {
          type: 'toolcall_end',
          via: 'native',
          call: { toolUseId: '', name: 'posttrain_project_read', args: query, ordinal: 0 },
        },
        { type: 'done', reason: 'toolUse' },
      ],
      [
        { type: 'text_delta', delta: 'Model list received.' },
        { type: 'done', reason: 'stop' },
      ],
    ],
  })
  return provider
}
globalThis.fetch = async (url, init = {}) => {
  const international = String(url).startsWith('https://aicloud.agnes-ai.com/')
  const base = international
    ? 'https://aicloud.agnes-ai.com/api/agh-eval/v1'
    : 'https://aicloud.agnes-ai.cn/api/agh-eval/v1'
  if (String(url) === base + '/me' || String(url) === base + '/projects') {
    assert.equal(init.method, 'GET')
    const bearer = new Headers(init.headers).get('authorization')
    assert.ok([token, secondToken].some((value) => bearer === 'Bearer ' + value))
    const identity = String(url).endsWith('/me')
    remoteCalls.push(identity ? 'GET /me' : 'GET /projects')
    return Response.json(
      identity
        ? { subject: (bearer === 'Bearer ' + secondToken ? 'b' : 'a').repeat(64) }
        : { items: [{ projectId, name: 'Synthetic', role: 'owner' }] },
    )
  }
  const endpoint = String(url).slice(base.length)
  if (String(url).startsWith(base) && formReads.delete(endpoint)) {
    assert.equal(init.method, 'GET')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token)
    if (!formReads.size) pendingForm.resolve()
    // No directory may depend on the response of another one.
    await pendingForm.promise
    if (endpoint.endsWith('/benchmark/capacity'))
      return Response.json({
        allocated: { cpu: 0, memoryGb: 0, gpu: 0 },
        available: { cpu: 4, memoryGb: 8, gpu: 1 },
      })
    return Response.json(
      endpoint.endsWith('/inputs') ? { models: [], datasets: [] } : { items: [], next_page: null },
    )
  }
  assert.equal(String(url), base + '/mcp')
  if (init.method === 'DELETE') return new Response(null, { status: 204 })
  if (init.method === 'GET') return new Response(null, { status: 405 })
  const request = JSON.parse(init.body)
  if (request.method === 'notifications/initialized') return new Response(null, { status: 202 })
  const wrap = (result) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }), {
      headers: { 'Content-Type': 'application/json' },
    })
  if (request.method === 'initialize')
    return wrap({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'synthetic-login-platform', version: '1.4.19' },
    })
  if (request.method === 'tools/list')
    return wrap({
      tools: [
        {
          name: 'agh.readApiSubject',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        },
        {
          name: 'agh.listProjects',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        },
        {
          name: 'agh.listProjectModels',
          inputSchema: {
            type: 'object',
            properties: { path: { type: 'object' }, query: { type: 'object' } },
            additionalProperties: false,
          },
        },
      ],
    })
  if (request.method === 'tools/call' && request.params.name === 'agh.listProjects') {
    remoteCalls.push(request.params.name)
    return wrap({
      content: [],
      structuredContent: { status: 200, data: { items: [{ projectId, name: 'Synthetic', role: 'owner' }] } },
    })
  }
  if (request.method === 'tools/call' && request.params.name === 'agh.listProjectModels') {
    assert.deepEqual(request.params.arguments, { path: { projectId }, query: { page: 1 } })
    remoteCalls.push(request.params.name)
    return wrap({
      content: [],
      structuredContent: { status: 200, data: { items: [model], next_page: null } },
    })
  }
  assert.equal(request.method, 'tools/call')
  assert.equal(
    request.params.name,
    'agh.readApiSubject',
    'No training, evaluation or remote business write is allowed in this fixture',
  )
  remoteCalls.push(request.params.name)
  return wrap({
    content: [],
    structuredContent: {
      status: 200,
      data: {
        subject: (new Headers(init.headers).get('authorization') === 'Bearer ' + secondToken
          ? 'b'
          : 'a'
        ).repeat(64),
      },
    },
  })
}
try {
  const source = { type: 'file', ref: `file:${archive}` }
  const preview = await manager.inspect(profile, source)
  assert.deepEqual(preview.blockers, [])
  const entry = await manager.install(profile, source, { expectedIntegrity: preview.integrity })
  await manager.trust(profile, preview.id, {
    integrity: entry.integrity,
    capabilityHash: preview.capabilityHash,
  })
  await manager.setEnabled(profile, preview.id, true)
  const inventory = await manager.inventory(profile)
  const admin = createPackageAdminService({
    manager,
    profileDirectory: async () => profile,
    authoringHome: root,
    operations: new FilePackageOperationStore(join(root, 'operations')),
  })
  const apps = await admin.call(
    '_agnes/v1/applications.get',
    { profile: 'local-dev' },
    {
      audience: 'admin',
      principalId: 'synthetic-reviewer',
      clientId: 'synthetic-client',
      permissions: ['packages.read'],
    },
  )
  assert.ok(
    !apps.candidates.some((app) => app.packageId === preview.id),
    'Sidebar plugins should not appear in the application switcher',
  )
  const installed = inventory.packages.find((pkg) => pkg.id === preview.id)
  assert.equal(installed.entry.application, undefined)
  assert.deepEqual(
    installed.entry.sharedTools,
    JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).agnes.sharedTools,
  )
  const client = installed.contributions.find(
    (item) => item.kind === 'client' && item.client?.supportsAdditiveUi,
  )?.client
  assert.deepEqual(
    client?.homeEntries.map((page) => page.id),
    ['posttrain-workbench'],
  )
  assert.equal(client?.handoffs[0].agent, preview.id + '#task-assistant')
  const cards = installed.contributions.find(
    (item) => item.kind === 'client' && item.client?.id === 'posttrain-task-card',
  )?.client
  assert.equal(cards?.intelligentComponents?.[0]?.kind, '@agh/posttrain-plugin/task-card@2')
  const catalogue = runtimePluginSnapshotsFromInventory(inventory)
  const rowId = 'ext:agh-posttrain/main',
    owner = pluginRowSource(rowId)
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const rows = manifest.agnes.plugins.map((row) =>
    createPluginRow({
      id: row.id,
      plugin: `${preview.id}@${entry.integrity}/${row.export}`,
      snapshotDigest: entry.integrity,
      exportName: row.export,
      entryRevision: entry.integrity,
      extrasRevision: 'none',
      mountRevision: 'native-ui-activation:v1',
      runtime: row.runtime,
      inject: row.inject,
    }),
  )
  const target = buildRuntimeTarget({
    rows,
    resources: { mcp: [], skills: {} },
    resourceRevision: '0'.repeat(64),
    compositeRevision: '0'.repeat(64),
  })
  const snapshots = new RuntimeGenerationSnapshotStore(profile)
  const generation = snapshots.create(target, catalogue, 'posttrain-activation')
  const skills = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const kit = await createTestHost({
    provider: providerFactory,
    disableSessionTitle: true,
    dataDir: join(root, 'host'),
    workspaceRoot: root,
    skillContribution: createSkillCordisService(skills),
    packageDirs: { '@agnes/base': hostPath('packages/base') },
    skillResources: skills.snapshot(),
    runtimePluginCatalogue: generation.sources,
    extensionLoader: createLoader({
      cacheDir: join(root, 'loader-cache'),
      hostRoot: hostRoot,
      agnesVersion: hostVersion,
    }),
    serviceAuthority: {
      async resolve() {
        return {
          source: 'client-web',
          subjectCredential: { kind: 'local' },
          sessionReads: ['ui-acceptance-A', 'ui-console-link'],
          grants: [
            'posttrain.assist.inbox',
            'posttrain.auth.status',
            'posttrain.auth.accounts',
            'posttrain.auth.history',
            'posttrain.auth.challenge',
            'posttrain.auth.login',
            'posttrain.auth.logout',
            'posttrain.framework.status',
            'posttrain.workbench.read',
            'posttrain.ui.catalog',
            'posttrain.ui.bind',
            'posttrain.ui.ingest',
            'posttrain.ui.local',
            'posttrain.ui.execute',
            'posttrain.console.list',
            'posttrain.console.open',
            'posttrain.console.selectproject',
            'posttrain.console.create',
            'posttrain.console.link',
            'posttrain.console.connect',
            'posttrain.console.read',
            'posttrain.console.catalog',
            'posttrain.console.lookup',
            'posttrain.console.training',
            'posttrain.console.bind',
            'posttrain.console.ingest',
          ].map((name) => ({ extension: owner, name, range: '*' })),
        }
      },
    },
  })
  host = kit.host
  const complete = buildCompleteRuntimeTarget({
    rows: [
      ...host.extensionRows.current(),
      ...target.tree.rows.filter((row) => rows.some((plugin) => plugin.id === row.id)),
    ],
    resources: host.runtimeTargetSnapshot().resource.resources,
  }).target
  try {
    await host.applyRuntimeTarget(complete)
  } catch (error) {
    console.error(JSON.stringify({ convergence: host.ordinaryConvergence?.(), message: error.message }))
    throw error
  }
  const result = await host.profileServices.call(
    { extension: owner, service: 'posttrain.framework.status', input: {} },
    { kind: 'local' },
  )
  assert.equal(result.output.version, preview.version)
  const login = await host.profileServices.call(
    { extension: owner, service: 'posttrain.auth.status', input: {} },
    { kind: 'local' },
  )
  assert.equal(login.output.authenticated, false, 'Fresh installs must not read old env files')
  for (let i = 0; i < 3; i++)
    assert.deepEqual(
      (
        await host.profileServices.call(
          { extension: owner, service: 'posttrain.assist.inbox', input: {} },
          { kind: 'local' },
        )
      ).output,
      { state: 'logged-out', items: [] },
      'Polling while logged out is a successful empty state, never an internal error',
    )
  const denied = await host.profileServices
    .call(
      { extension: owner, service: 'posttrain.console.open', input: {}, operationId: randomUUID() },
      { kind: 'local' },
    )
    .catch((e) => ({ state: 'failed', code: e.message }))
  assert.notEqual(
    denied.state,
    'completed',
    'Logged-out console effects must refuse before opening a workspace',
  )

  assert.equal(
    skills.snapshot().list().length,
    JSON.parse(await readFile(new URL('../skills/catalog.json', import.meta.url), 'utf8')).length,
  )
  const assistant = await host.resolveAgent('@agh/posttrain-plugin#task-assistant')
  assert.equal(assistant.permission.readOnly, false, 'Collaboration retains the complete workflow')
  assert.deepEqual(assistant.permission.allow, [], 'No read-only assistance tool whitelist')
  assert.equal(result.output.workbenchMode, 'native-panel')
  assert.equal(result.output.workbenchPresentation, 'additive-ui')
  const loginCall = (service, input = {}, operationId) =>
    host.profileServices.call(
      { extension: owner, service, input, ...(operationId ? { operationId } : {}) },
      { kind: 'local' },
    )
  async function loginAs(token, options = {}) {
    const challenge = (
      await loginCall('posttrain.auth.challenge', options.region ? { region: options.region } : {})
    ).output
    const aes = randomBytes(32),
      iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', aes, iv)
    cipher.setAAD(Buffer.from(challenge.challengeId))
    const encrypted = Buffer.concat([cipher.update(token), cipher.final(), cipher.getAuthTag()])
    const sealed = {
      challengeId: challenge.challengeId,
      key: publicEncrypt(
        {
          key: createPublicKey({
            key: Buffer.from(challenge.publicKey, 'base64'),
            type: 'spki',
            format: 'der',
          }),
          padding: constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        aes,
      ).toString('base64'),
      iv: iv.toString('base64'),
      data: encrypted.toString('base64'),
    }
    const obsolete = await loginCall('posttrain.auth.login', { sealed, remember: true }, randomUUID()).catch(
      () => ({ state: 'failed' }),
    )
    assert.notEqual(obsolete.state, 'completed', 'Removed persistence options must refuse')
    return authenticate({ sealed, ...options })
  }
  async function authenticate(input) {
    let admitted = await loginCall('posttrain.auth.login', input, randomUUID())
    while (admitted.state === 'running') {
      await new Promise((r) => setTimeout(r, 10))
      admitted = await host.profileServices.readOperation(
        { extension: owner, service: 'posttrain.auth.login', operationId: admitted.operationId },
        { kind: 'local' },
      )
    }
    assert.equal(admitted.state, 'completed', JSON.stringify(admitted))
    assert.equal(admitted.output.authenticated, true, JSON.stringify(admitted))
    assert.equal(admitted.output.instruction, undefined)
  }
  const initial = (await loginCall('posttrain.auth.accounts')).output
  assert.deepEqual(initial.items, [])
  await loginAs(token, { revision: initial.revision, quick: true })
  const accounts = (await loginCall('posttrain.auth.accounts')).output
  assert.equal(accounts.items.length, 1)
  assert.equal(accounts.items[0].state, 'current')
  assert.equal(accounts.items[0].subject, undefined)
  const change = await loginCall(
    'posttrain.auth.history',
    { action: 'rename', accountId: accounts.items[0].id, revision: accounts.revision, alias: 'Personal' },
    randomUUID(),
  )
  assert.equal(change.state, 'completed')
  assert.equal((await loginCall('posttrain.auth.accounts')).output.items[0].alias, 'Personal')
  assert.equal((await loginCall('posttrain.auth.status')).output.authenticated, true)
  assert.deepEqual((await loginCall('posttrain.assist.inbox')).output, { state: 'authenticated', items: [] })
  assert.deepEqual(remoteCalls, ['GET /me'])
  // A fresh ordinary session must reuse the profile login, without a handoff or a second credential.
  const chat = await host.createSession({ key: 'ordinary-model-query', cwd: root, preset: 'standard' })
  await chat.enqueue('next-turn', { actor: chat.d.actor, content: [{ type: 'text', text: '2+2=?' }] })
  await chat.run({ until: 'turn-end', signal: AbortSignal.timeout(15000) })
  const first = provider.calls[0]
  const offered = first.tools.filter((t) => t.name.startsWith('posttrain_'))
  console.log(
    'Initial posttrain tools',
    offered.map((t) => t.name),
    Buffer.byteLength(JSON.stringify(offered)),
  )
  assert.deepEqual(offered.map((t) => t.name).sort(), [
    'posttrain_assist_status',
    'posttrain_assist_stop',
    'posttrain_assist_watch',
    'posttrain_framework_status',
    'posttrain_project_read',
    'posttrain_task_route',
  ])
  assert.ok(Buffer.byteLength(JSON.stringify(offered)) < 10000)
  assert.ok(!first.system.includes('posttrain:chart-expression'))
  assert.ok(first.system.includes('tools.skill_read') && first.system.includes('run_code'))
  assert.ok(!offered.some((tool) => tool.name === 'posttrain_plan_read'))
  assert.ok(!JSON.stringify(first.messages).includes('自定义参数须传'))
  for (const name of ['tool_search', 'tool_describe', 'skill_read'])
    assert.ok(
      first.tools.some((t) => t.name === name),
      name,
    )
  await chat.enqueue('next-turn', {
    actor: chat.d.actor,
    content: [
      {
        type: 'text',
        text: 'Read the training skill, discover cloud preparation and list models in the synthetic project.',
      },
    ],
  })
  await chat.run({ until: 'turn-end', signal: AbortSignal.timeout(15000) })
  assert.deepEqual(remoteCalls, ['GET /me', 'agh.listProjectModels'])
  assert.ok(
    JSON.stringify(provider.calls.at(-1).messages).includes('自定义参数须传'),
    'Training skill body must be readable',
  )
  assert.ok(provider.calls.at(-1).tools.some((t) => t.name === 'posttrain_plan_read'))
  assert.ok(
    JSON.stringify(provider.calls.at(-1).messages).includes('not-started'),
    'Deferred read must return the actual empty plan',
  )
  assert.ok(
    provider.calls.at(-1).tools.some((t) => t.name === 'posttrain_cloud_prepare'),
    'Deferred schema must be disclosed',
  )
  const visible = provider.calls.at(-1).tools.filter((t) => t.name.startsWith('posttrain_'))
  const preparation = visible.find((t) => t.name === 'posttrain_cloud_prepare')
  console.log(
    'Posttrain discovery',
    JSON.stringify({
      initial: offered.length,
      discovered: visible.length,
      prepareBytes: Buffer.byteLength(JSON.stringify(preparation)),
    }),
  )
  const execute = provider.calls.at(-1).tools.find((t) => t.name === 'posttrain_cloud_execute')
  assert.ok(
    execute && JSON.stringify(execute).includes('loginEpoch'),
    'Disclosed write schema must retain the login fence',
  )
  assert.ok(
    JSON.stringify(provider.calls.at(-1).messages).includes(model.id),
    'Ordinary chat must receive the synthetic model',
  )
  assert.ok(!JSON.stringify(provider.calls).includes(token))
  await chat.close()
  let nativeUiAcceptance = false
  if (process.argv.includes('--ui-acceptance')) {
    console.error('UI acceptance: standalone console without session')
    const profile = async (service, input, operationId) =>
      host.profileServices.call(
        { extension: owner, service, input, ...(operationId ? { operationId } : {}) },
        { kind: 'local' },
      )
    const created = await profile('posttrain.console.open', {}, randomUUID())
    assert.equal(created.state, 'completed', JSON.stringify(created))
    const workspaceId = created.output.workspace.id
    assert.equal((await profile('posttrain.console.list', {})).output.workspaces.length, 1)
    const independentState = async () => (await profile('posttrain.console.read', { workspaceId })).output
    assert.equal((await independentState()).state, 'empty')
    const staleTraining = await profile(
      'posttrain.console.training',
      {
        workspaceId,
        taskId: randomUUID(),
        action: 'validate',
        expectedRevision: 1,
        args: { action: 'update' },
      },
      randomUUID(),
    )
    assert.equal(staleTraining.state, 'completed', JSON.stringify(staleTraining))
    assert.equal(staleTraining.output.error, 'UI_REVISION_CONFLICT')
    const lookup = await profile('posttrain.console.lookup', {
      workspaceId,
      loginEpoch: (await loginCall('posttrain.auth.status')).output.epoch,
      query: 'list_projects',
      args: {},
    })
    assert.equal(lookup.state, undefined)
    assert.equal(lookup.output.result.structured.items[0].projectId, projectId)
    assert.equal(lookup.output.timing.calls, 1)
    const directories = {
      read_training_form: {
        list_training_recipes: 'training-recipes',
        read_training_inputs: 'inputs',
        list_base_models: '/base-models?page=1&availability=prepared',
        list_datasets: 'datasets?page=1',
        list_training_resources: 'training-resources',
      },
      read_deployment_form: {
        list_project_models: 'models?page=1',
        list_base_models: '/base-models?page=1&availability=deployable',
        read_serving_profiles: 'serving-profiles',
        read_capacity: 'benchmark/capacity',
      },
      read_evaluation_form: {
        list_deployments: 'deployments?page=1',
        list_project_benchmarks: 'benchmark/benchmarks?page=1',
        list_benchmark_resource_profiles: 'benchmark/resource-profiles',
        read_capacity: 'benchmark/capacity',
      },
    }
    for (const [query, paths] of Object.entries(directories)) {
      pendingForm = Promise.withResolvers()
      for (const endpoint of Object.values(paths))
        formReads.add(endpoint.startsWith('/') ? endpoint : '/projects/' + projectId + '/' + endpoint)
      const sources = Object.keys(paths)
      const form = await profile('posttrain.console.lookup', {
        workspaceId,
        loginEpoch: (await loginCall('posttrain.auth.status')).output.epoch,
        query,
        args: { projectId, sources },
      })
      assert.equal(form.output.timing.calls, sources.length)
      assert.equal(form.output.timing.mcpMs, 0)
      assert.deepEqual([...formReads], [])
      for (const source of sources) assert.ok(form.output.result.structured[source].value, source)
    }
    assert.equal((await independentState()).controls.catalogs.length, 0)
    const lastProjectId = randomUUID()
    assert.equal(
      (
        await profile(
          'posttrain.console.selectproject',
          { workspaceId, projectId: lastProjectId },
          randomUUID(),
        )
      ).state,
      'completed',
    )
    assert.equal((await independentState()).controls.lastProjectId, lastProjectId)
    const standaloneBytes = Buffer.from(
      Array.from({ length: 950 }, (_, n) =>
        JSON.stringify({
          caseId: String(n),
          prompt: `Independent question ${n} ${randomBytes(128).toString('base64')}`,
          answer: `Independent expected ${n}`,
        }),
      ).join('\n') + '\n',
    )
    const { ingestFile } = await import('../src/ui/file-ingest.ts')
    const progress = []
    const local = await ingestFile({
      file: new File([standaloneBytes], 'independent.jsonl'),
      workspaceId,
      training: false,
      isCurrent: () => true,
      setNotice: (_, detail) => progress.push(detail),
      async localEffect(name, input, options) {
        const receipt = await profile(name, input, options.operationId)
        assert.equal(receipt.state, 'completed', JSON.stringify(receipt))
        assert.equal(receipt.output.localOnly, true)
        return receipt
      },
    })
    assert.ok(progress.length > 1 && progress.at(-1).total < standaloneBytes.length)
    assert.equal(progress.at(-1).received, progress.at(-1).total)
    const standaloneTask = randomUUID(),
      standaloneArgs = {
        path: local.path,
        inputFormat: 'benchmark-cases-v1',
        benchmarkId: 'independent-950',
        name: 'Independent heldout',
        expectedCases: 950,
      }
    const independentBind = async (tool, args, expectedRevision, action = 'invoke') => {
      const bound = await profile(
        'posttrain.console.bind',
        {
          workspaceId,
          operationId: randomUUID(),
          taskId: standaloneTask,
          expectedRevision,
          tool,
          args,
          action,
        },
        randomUUID(),
      )
      assert.equal(bound.state, 'completed', JSON.stringify(bound))
      assert.ok(bound.output.ticketId, JSON.stringify(bound))
      return bound.output
    }
    const independentRun = (t) => profile(t.service, { ticketId: t.ticketId }, t.operationId)
    const standaloneSaved = await independentRun(
      await independentBind('posttrain_eval_prepare', standaloneArgs, 0, 'save'),
    )
    assert.equal(standaloneSaved.state, 'completed', JSON.stringify(standaloneSaved))
    const standalonePrepared = await independentRun(
      await independentBind('posttrain_eval_prepare', standaloneArgs, standaloneSaved.output.task.revision),
    )
    assert.equal(standalonePrepared.state, 'completed', JSON.stringify(standalonePrepared))
    const frozen = standalonePrepared.output.result.structured
    assert.equal(frozen.caseCount, 950)
    const standaloneImport = await independentBind(
      'posttrain_eval_import',
      { runId: frozen.runId, specDigest: frozen.specDigest },
      (await independentState()).controls.selectedTask.revision,
    )
    const independentApproval = await independentRun(standaloneImport)
    assert.equal(independentApproval.state, 'approval-required', JSON.stringify(independentApproval))
    const decision = (await host.profileServices.listDecisions({ kind: 'local' })).find(
      (s) => s.handle.id === independentApproval.decision.id,
    )
    assert.ok(decision)
    assert.match(JSON.stringify(decision), /950/)
    const { waitEffectReceipt } = await import('../src/ui/effect-receipt.ts')
    let approvalWaits = 0,
      resubmissions = 0
    const independentImported = await waitEffectReceipt(
      {
        profile: {
          services: {
            async effect(service, input, options) {
              resubmissions++
              assert.equal(approvalWaits, 4, 'Pending native approvals must not be resubmitted')
              assert.equal(service, standaloneImport.service)
              assert.deepEqual(input, { ticketId: standaloneImport.ticketId })
              assert.equal(options.operationId, standaloneImport.operationId)
              return independentRun(standaloneImport)
            },
            async readOperation(service, operationId, options) {
              return host.profileServices.readOperation(
                { extension: owner, service, operationId, ...options },
                { kind: 'local' },
              )
            },
          },
        },
      },
      {
        service: standaloneImport.service,
        input: { ticketId: standaloneImport.ticketId },
        operationId: standaloneImport.operationId,
      },
      independentApproval,
      {
        valid: () => true,
        onWait: () => {},
        delay: async () => {
          approvalWaits++
          if (approvalWaits === 4)
            await host.profileServices.answerDecision(
              {
                handle: decision.handle,
                revision: decision.revision,
                commandId: randomUUID(),
                response: { option: 'allowed-once', value: null },
              },
              { kind: 'local' },
            )
          else
            assert.equal(
              (
                await host.profileServices.readOperation(
                  {
                    extension: owner,
                    service: standaloneImport.service,
                    operationId: standaloneImport.operationId,
                  },
                  { kind: 'local' },
                )
              ).state,
              'approval-required',
            )
        },
      },
    )
    assert.equal(resubmissions, 1, 'Only the answered original approval resumes')
    assert.equal(independentImported.state, 'completed', JSON.stringify(independentImported))
    assert.equal(independentImported.output.result.structured.independentReady, true)
    assert.deepEqual(await independentRun(standaloneImport), independentImported)
    assert.equal((await independentState()).controls.refs.benchmarks[0].caseCount, 950)
    assert.equal((await independentState()).controls.refs.benchmarks[0].phase, 'ready')
    console.error('UI acceptance: create session')
    const key = 'ui-acceptance-A'
    await host.createSession({ key, cwd: root })
    const sessionCall = async (service, input) => {
      input = { ...input, loginEpoch: (await loginCall('posttrain.auth.status')).output.epoch }
      const commandId = randomUUID()
      return (
        await host.callService(
          { sessionId: key, extension: owner, service, commandId, input },
          { kind: 'local' },
          undefined,
          { commandId },
        )
      ).output
    }
    const profileCall = (service, input, operationId) =>
      host.profileServices.call({ extension: owner, service, input, operationId }, { kind: 'local' })
    const state = async () =>
      (
        await host.profileServices.call(
          {
            extension: owner,
            service: 'posttrain.workbench.read',
            input: { sessionId: key },
            sessionReads: [key],
          },
          { kind: 'local' },
        )
      ).output
    const bind = async (tool, args, taskId, expectedRevision, action = 'invoke') =>
      sessionCall('posttrain.ui.bind', {
        operationId: randomUUID(),
        tool,
        args,
        taskId,
        expectedRevision,
        action,
      })
    const run = async (t) => profileCall(t.service, { ticketId: t.ticketId }, t.operationId)
    console.error('UI acceptance: catalog')
    const catalogue = await host.callService(
      { sessionId: key, extension: owner, service: 'posttrain.ui.catalog', input: {} },
      { kind: 'local' },
    )
    assert.ok(catalogue.output.tools.some((t) => t.name === 'posttrain_eval_import' && t.approval === true))
    const bytes = Buffer.from(
      Array.from({ length: 950 }, (_, n) =>
        JSON.stringify({ caseId: String(n), prompt: `Synthetic UI question ${n}`, answer: `Expected ${n}` }),
      ).join('\n') + '\n',
    )
    const fileId = randomUUID(),
      taskId = randomUUID(),
      sha256 = createHash('sha256').update(bytes).digest('hex')
    console.error('UI acceptance: ingest')
    const localFile = await sessionCall('posttrain.ui.ingest', {
      fileId,
      name: 'synthetic-950.jsonl',
      size: bytes.length,
      sha256,
      offset: 0,
      data: bytes.toString('base64'),
    })
    assert.equal(localFile.received, bytes.length)
    assert.match(localFile.path, /^posttrain-file:/)
    const args = {
      path: localFile.path,
      inputFormat: 'benchmark-cases-v1',
      benchmarkId: 'synthetic-ui-heldout',
      name: 'Synthetic UI heldout',
      expectedCases: 950,
    }
    console.error('UI acceptance: save')
    const draftTicket = await bind('posttrain_eval_prepare', args, taskId, 0, 'save')
    console.error('UI acceptance: draft bound')
    const draft = await run(draftTicket)
    assert.equal(draft.state, 'completed', JSON.stringify(draft))
    assert.equal((await state()).controls.selectedTask.args.expectedCases, 950)
    console.error('UI acceptance: prepare')
    const prepared = await run(await bind('posttrain_eval_prepare', args, taskId, draft.output.task.revision))
    assert.equal(prepared.state, 'completed', JSON.stringify(prepared))
    const preparedRecord = prepared.output.result.structured
    assert.equal(preparedRecord.caseCount, 950)
    assert.equal(preparedRecord.phase, 'prepared')
    const approve = async (receipt, option) => {
      assert.equal(receipt.state, 'approval-required', JSON.stringify(receipt))
      const snapshot = (await host.profileServices.listDecisions({ kind: 'local' })).find(
        (s) => s.handle.id === receipt.decision.id,
      )
      assert.ok(snapshot)
      assert.match(JSON.stringify(snapshot), /950/)
      await host.profileServices.answerDecision(
        {
          handle: snapshot.handle,
          revision: snapshot.revision,
          commandId: randomUUID(),
          response: { option, value: null },
        },
        { kind: 'local' },
      )
    }
    const current = (await state()).controls.selectedTask
    console.error('UI acceptance: native reject')
    const denied = await bind(
      'posttrain_eval_import',
      { runId: preparedRecord.runId, specDigest: preparedRecord.specDigest },
      taskId,
      current.revision,
    )
    await approve(await run(denied), 'rejected')
    assert.equal((await run(denied)).state, 'refused')
    assert.equal((await state()).controls.selectedTask.run.phase, 'prepared')
    console.error('UI acceptance: native allow')
    const allowed = await bind(
      'posttrain_eval_import',
      { runId: preparedRecord.runId, specDigest: preparedRecord.specDigest },
      taskId,
      current.revision,
    )
    await approve(await run(allowed), 'allowed-once')
    const imported = await run(allowed)
    assert.equal(imported.state, 'completed', JSON.stringify(imported))
    assert.equal(imported.output.result.structured.independentReady, true)
    assert.deepEqual(await run(allowed), imported, 'Same operation replays its receipt, never imports twice')
    const latest = await state()
    assert.equal(latest.controls.selectedTask.run.phase, 'ready')
    assert.match(JSON.stringify(latest.view), /950/)
    console.error('UI acceptance: approval revision fence')
    const outdated = await bind(
      'posttrain_eval_import',
      { runId: preparedRecord.runId, specDigest: preparedRecord.specDigest },
      taskId,
      latest.controls.selectedTask.revision,
    )
    await approve(await run(outdated), 'allowed-once')
    const edited = await run(
      await bind(
        'posttrain_eval_prepare',
        { ...args, name: 'Edited after approval' },
        taskId,
        latest.controls.selectedTask.revision,
        'save',
      ),
    )
    assert.equal(edited.state, 'completed')
    await assert.rejects(run(outdated), 'Draft change after approval must refuse before dispatch')
    assert.equal((await state()).controls.selectedTask.args.name, 'Edited after approval')
    await assert.rejects(
      host.profileServices.call(
        {
          extension: owner,
          service: 'posttrain.workbench.read',
          input: { sessionId: 'ui-acceptance-B' },
          sessionReads: [key],
        },
        { kind: 'local' },
      ),
    )
    await host.createSession({ key: 'ui-console-link', cwd: root })
    await assert.rejects(
      host.callService(
        {
          sessionId: 'ui-console-link',
          extension: owner,
          service: 'posttrain.console.link',
          commandId: randomUUID(),
          input: { workspaceId, loginEpoch: (await loginCall('posttrain.auth.status')).output.epoch },
        },
        { kind: 'local' },
      ),
      'Removed association services must fail closed',
    )
    const separate = (
      await host.profileServices.call(
        {
          extension: owner,
          service: 'posttrain.workbench.read',
          input: { sessionId: 'ui-console-link' },
          sessionReads: ['ui-console-link'],
        },
        { kind: 'local' },
      )
    ).output
    assert.equal(separate.controls.tasks.length, 0, 'A new conversation cannot inherit standalone drafts')
    assert.equal((await independentState()).controls.selectedTask.id, standaloneTask)
    assert.equal(
      (await independentState()).controls.assistance,
      undefined,
      'Standalone reads do not expose conversation history',
    )

    const active = (await loginCall('posttrain.auth.accounts')).output
    const originalEpoch = (await loginCall('posttrain.auth.status')).output.epoch
    await authenticate({
      useCurrent: true,
      region: 'intl',
      accountId: active.items[0].id,
      revision: active.revision,
    })
    const switched = (await loginCall('posttrain.auth.status')).output
    assert.equal(switched.epoch, originalEpoch)
    assert.equal(switched.region, 'intl')
    assert.equal((await independentState()).controls.lastProjectId, lastProjectId)
    assert.equal((await independentState()).controls.refs.benchmarks[0].caseCount, 950)
    await loginAs(secondToken, { region: 'intl' })
    assert.equal((await loginCall('posttrain.auth.status')).output.region, 'intl')
    assert.deepEqual((await profile('posttrain.console.list', {})).output.workspaces, [])
    const crossRead = await profile('posttrain.console.read', { workspaceId }).catch(() => ({
      state: 'failed',
    }))
    assert.notEqual(crossRead.state, 'completed')
    const other = (await profile('posttrain.console.open', {}, randomUUID())).output.workspace.id
    assert.notEqual(other, workspaceId)
    assert.equal(
      (await profile('posttrain.console.read', { workspaceId: other })).output.controls.lastProjectId,
      undefined,
    )
    assert.notEqual(
      (
        await profile(
          'posttrain.console.selectproject',
          { workspaceId, projectId: randomUUID() },
          randomUUID(),
        ).catch(() => ({ state: 'failed' }))
      ).state,
      'completed',
    )
    assert.equal((await profile('posttrain.console.read', { workspaceId: other })).output.state, 'empty')
    const history = (await loginCall('posttrain.auth.accounts')).output
    assert.deepEqual(
      history.items.map((r) => r.state),
      ['current', 'quick'],
    )
    assert.deepEqual(
      history.items.map((r) => r.region),
      ['intl', 'intl'],
    )
    const target = history.items[1]
    assert.equal(target.alias, 'Personal')
    assert.equal(target.id, accounts.items[0].id)
    await authenticate({ accountId: target.id, revision: history.revision, useCached: true })
    assert.equal((await profile('posttrain.console.open', {}, randomUUID())).output.workspace.id, workspaceId)
    assert.equal((await independentState()).controls.refs.benchmarks[0].caseCount, 950)
    assert.equal((await independentState()).controls.lastProjectId, lastProjectId)
    nativeUiAcceptance = true
  }
  const logout = await loginCall('posttrain.auth.logout', {}, randomUUID())
  assert.equal(logout.state, 'completed')
  assert.equal((await loginCall('posttrain.auth.status')).output.authenticated, false)
  assert.ok((await loginCall('posttrain.auth.accounts')).output.items.every((r) => r.state === 'verify'))
  assert.deepEqual(remoteCalls, [
    'GET /me',
    'agh.listProjectModels',
    ...(nativeUiAcceptance ? ['GET /projects', 'GET /me', 'GET /me', 'GET /me'] : []),
  ])
  console.log(
    JSON.stringify({
      apiVersion: API_VERSION,
      loginAndLogout: true,
      ordinaryModelQuery: true,
      readOnlyIdentityCalls: remoteCalls.filter((name) => name === 'GET /me').length,
      version: preview.version,
      standaloneConsoleWithoutSession: nativeUiAcceptance,
      installedInIsolatedHome: true,
      productionGenerationActivated: true,
      statusServiceCallable: true,
      applicationDeclared: false,
      sidebarDeclared: true,
      sharedTools: installed.entry.sharedTools.length,
      nativeUiAcceptance,
      realTaskSubmitted: false,
      userApplicationChanged: false,
    }),
  )
} finally {
  globalThis.fetch = previousFetch
  await host?.close()
  await rm(root, { recursive: true, force: true })
}
