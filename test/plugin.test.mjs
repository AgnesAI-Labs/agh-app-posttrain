import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, mkdtemp, mkdir, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { createPluginTestHost } from '@agnes/host/author-testkit'
import { createLoader } from '@agnes/host'
import { Context } from '@agnes/cordis'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
import { main, statusTool, mcpDefinitions, mcpSetupTool } from '../dist/index.js'
import { Value } from '@sinclair/typebox/value'
import { checkProvidedExternals } from '@agnes/plugin-runtime/provided-externals'
import { RequestError } from '../src/training/http.ts'
const skillCatalog = JSON.parse(await readFile(new URL('../skills/catalog.json', import.meta.url), 'utf8'))
import { registrationCommands } from '../scripts/setup-mcp.mjs'

test('AGH public author host mounts status tool/query and disposes registrations', async () => {
  // Validate the distribution's actual external module contract, not checkout dependency resolution.
  const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const graph = JSON.parse(await readFile(new URL('../artifacts/backend-build-meta.json', import.meta.url), 'utf8'))
  checkProvidedExternals(metadata.agnes.hostProvidedExternals)
  for (const output of Object.values(graph.outputs)) for (const imported of output.imports)
    if (imported.external && !imported.path.startsWith('node:'))
      assert.ok(Object.hasOwn(metadata.agnes.hostProvidedExternals, imported.path), `Undeclared runtime external: ${imported.path}`)

  // Production importers relocate modules independently of loose package resources.
  const temporary = await mkdtemp(join(tmpdir(), 'posttrain-activation-'))
  const generation = join(temporary, 'generation', '1')
  await mkdir(join(generation, 'dist'), { recursive: true })
  await copyFile(new URL('../dist/index.js', import.meta.url), join(generation, 'dist/index.js'))
  await copyFile(new URL('../package.json', import.meta.url), join(generation, 'package.json'))
  const loader = createLoader({ cacheDir: join(temporary, 'cache'), hostRoot: fileURLToPath(new URL('../../agnes-harness/', import.meta.url)), agnesVersion: '5.25.0' })
  const relocated = await loader.import(join(generation, 'dist/index.js'))
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  await mkdir(join(temporary, 'store'), { recursive: true })
  let authenticated=false
  const runtime={auth:{status:()=>({authenticated,epoch:authenticated?'synthetic':null}),async request(work){if(!authenticated)throw new RequestError('POSTTRAIN_LOGIN_REQUIRED','rejected');return work({controller:new AbortController(),epoch:'synthetic'})}}}
  const host = await createPluginTestHost(relocated.main, {
    storeDir: join(temporary, 'store'),
    packageDir: fileURLToPath(new URL('../', import.meta.url)),
    services: { skills: createSkillCordisService(registry), profileRuntime: { register: () => ({ get: async () => runtime }) } },
  })
  try {
    const result = (await host.invoke(statusTool.name, {})).structured
    assert.equal(result.effectsEnabled, true)
    assert.equal(result.remoteHealth, 'not-checked')
    assert.equal((await host.invokeProfileService('posttrain.framework.status', {})).phase, 'execution')
    assert.equal(registry.snapshot().list().length, skillCatalog.length)
    for (const name of ['posttrain_plan_read','posttrain_workspace_read']) assert.equal((await host.invoke(name,{})).structured.code,'POSTTRAIN_LOGIN_REQUIRED')
    assert.equal((await host.invoke('posttrain_task_route',{task:'evaluation'})).structured.code,'POSTTRAIN_LOGIN_REQUIRED')
    authenticated=true
    const beforePlan = (await host.invoke('posttrain_plan_read', {})).structured
    assert.equal(beforePlan.state, 'not-started')
    for (const task of ['training-plan', 'training', 'evaluation', 'training-data-upload', 'benchmark-import', 'benchmark-register', 'deployment', 'chat', 'status', 'evaluation-data-upload', 'experiment', 'administration', 'recovery', 'unspecified']) {
      const routed = (await host.invoke('posttrain_task_route', { task })).structured
      assert.equal(routed.task, task)
      assert.equal(routed.executionAuthorized, false)
      assert.equal(routed.guidanceOnly, true)
      assert.equal(routed.requiresTrainingPlan, ['training-plan', 'training'].includes(task))
      for (const name of routed.tools) assert.ok(host.tools.has(name), `Unknown route tool ${name}`)
      if (!routed.requiresTrainingPlan) assert.ok(!routed.tools.some(name => name === 'posttrain_plan' || name.startsWith('posttrain_training_')))
      if (task === 'benchmark-import') {
        assert.deepEqual(routed.tools, ['posttrain_eval_prepare', 'posttrain_eval_import', 'posttrain_eval_status'])
        assert.doesNotMatch(routed.requiredInputs.join(' '), /项目|模型|训练/)
        assert.match(routed.stopAfter, /independentReady=true/)
      }
      if (task === 'training-data-upload') assert.doesNotMatch(routed.requiredInputs.join(' '), /模型|草案|训练目标/)
      if (task === 'unspecified') assert.deepEqual(routed.tools, [], 'Unclear requests never start training by default')
      if (task === 'training-plan') assert.deepEqual(routed.tools, ['posttrain_plan', 'posttrain_plan_read'])
    }
    assert.deepEqual((await host.invoke('posttrain_plan_read', {})).structured, beforePlan, 'Routing must not create or mutate a training draft')
    await assert.rejects(host.invoke('posttrain_task_route', { task: 'auto-run-everything' }), /Invalid arguments/)
    await assert.rejects(host.invoke('posttrain_task_route', { task: 'evaluation', approved: true }), /Invalid arguments/)
    assert.match(registry.read(registry.snapshot().list()[0].resourceId, {sessionKey:'synthetic-test'}).content, /原生审批|native|approval/)
    await assert.rejects(host.invoke(statusTool.name, { approved: true }), /Invalid arguments/)
    const controller = new AbortController(); controller.abort(new DOMException('Stopped', 'AbortError'))
    await assert.rejects(host.invoke(statusTool.name, {}, controller.signal), /Stopped/)
  } finally { await host.dispose(); await rm(temporary, {recursive:true,force:true}) }
  assert.equal(host.tools.size, 0)
  assert.equal(registry.snapshot().list().length, 0)
})
test('all packaged Skills resolve resource references and unload with plugin lifetime', async () => {
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const root = new Context()
  root.provide('skills', createSkillCordisService(registry))
  root.provide('tools', { register: () => () => {} })
  root.provide('services', { register: () => () => {} })
  root.provide('profileRuntime', { register: () => ({ get: async () => { throw new Error('NOT_USED') } }) })
  const fiber = root.plugin(main)
  try {
    await fiber.await()
    const skills = registry.snapshot().list()
    assert.equal(skills.length, skillCatalog.length)
    const names = new Set(skills.map(skill => skill.name))
    assert.ok(names.has('posttrain-start') && names.has('posttrain-recover') && names.has('posttrain-connect') && names.has('posttrain-compare'))
    for (const skill of skills) {
      const read = registry.read(skill.resourceId, { sessionKey: 'synthetic-test' })
      assert.equal(read.ok, true)
      assert.match(read.content, /原生审批|native|approval/)
      assert.doesNotMatch(read.content, /^---/)
      const definition=skillCatalog.find(entry=>entry.name===skill.name)
      assert.ok(definition,skill.name)
      assert.equal(skill.description,definition.description)
      for(const reference of definition.references??[]){const body=await readFile(new URL('../skills/references/'+reference,import.meta.url),'utf8');assert.ok(read.content.includes(body),`${skill.name} inlines its packaged reference ${reference}`)}
      if(skill.name!=='posttrain-assist')assert.match(read.content, /posttrain_task_route/, 'General workflow Skills carry the independent-task boundary')
    }
  } finally { await fiber.dispose(); await root.fiber.dispose() }
  assert.equal(registry.snapshot().list().length, 0)
})

test('bootstrap describes backend-owned public MCP without helper registration, secrets or local processes', async () => {
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const host = await createPluginTestHost(main, {
    packageDir: fileURLToPath(new URL('../', import.meta.url)),
    services: { skills: createSkillCordisService(registry), profileRuntime: { register: () => ({ get: async () => { throw new Error('NOT_USED') } }) } },
    context: { mcpManage: { request: () => assert.fail('No local MCP registration') } },
  })
  try {
    const plan = (await host.invoke(mcpSetupTool.name, {})).structured
    assert.equal(plan.connectionMode, 'plugin-managed-public-mcp')
    assert.equal(plan.endpoint, 'https://aicloud.agnes-ai.cn/api/agh-eval/v1/mcp')
    assert.equal(plan.remoteHealth, 'not-checked')
    assert.deepEqual(plan.definitions, [])
    assert.deepEqual(plan.next, { page:'posttrain-workbench' })
    assert.equal(plan.privateCredentialFile,undefined);assert.match(plan.instructions,/先点击左侧/)
    await assert.rejects(host.invoke(mcpSetupTool.name, { approved: true }), /Invalid arguments/)
    await assert.rejects(host.invoke('posttrain_project_read', { query: 'submitProjectTrainingJob', args: {} }), /Invalid arguments/)
  } finally { await host.dispose() }
})
test('compatibility definitions and registration script never start or register retired stdio servers', () => {
  assert.deepEqual(mcpDefinitions(), [])
  assert.deepEqual(registrationCommands('/synthetic/agh source'), [])
})
