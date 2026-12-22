import { hostRoot, hostVersion } from '../scripts/sdk.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, mkdtemp, mkdir, copyFile, cp, readdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createPluginTestHost, createAuthorTestkit, ScriptedProvider } from '@agnes/host/author-testkit'
import { createLoader } from '@agnes/host'
import { Context } from '@agnes/cordis'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
import { main, statusTool, mcpDefinitions, mcpSetupTool } from '../dist/index.js'
import { checkProvidedExternals } from '@agnes/plugin-runtime/provided-externals'
import { CloudInput } from '../src/cloud/contracts.ts'
import { toolsFor } from '../src/queries/project.ts'
import { RequestError } from '../src/training/http.ts'
const releaseNotes = /\b\d+\.\d+\.\d+\b|Eval 5\.3|资源与诊断增补|没有评测规格目录|No card choice/i
const skillCatalog = JSON.parse(await readFile(new URL('../skills/catalog.json', import.meta.url), 'utf8'))
import { registrationCommands } from '../scripts/setup-mcp.mjs'

async function readReference(name) {
  const text = await readFile(new URL(`../skills/references/${name}`, import.meta.url), 'utf8')
  return text.replace(/\r\n/g, '\n')
}

test('skill bundles are identical for CRLF and LF checkouts', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'posttrain-skill-line-endings-'))
  try {
    await cp(new URL('../skills/', import.meta.url), join(temporary, 'skills'), { recursive: true })
    await mkdir(join(temporary, 'scripts'))
    await copyFile(
      new URL('../scripts/skill-bundle.mjs', import.meta.url),
      join(temporary, 'scripts/skill-bundle.mjs'),
    )
    const files = await readdir(join(temporary, 'skills'), { recursive: true })
    const markdown = files
      .filter((file) => file.endsWith('.md'))
      .map((file) => join(temporary, 'skills', file))
    for (const path of markdown) await writeFile(path, (await readFile(path, 'utf8')).replace(/\r\n/g, '\n'))
    const { compileSkills } = await import(pathToFileURL(join(temporary, 'scripts/skill-bundle.mjs')).href)
    const expected = await compileSkills()
    for (const path of markdown) await writeFile(path, (await readFile(path, 'utf8')).replace(/\n/g, '\r\n'))
    const actual = await compileSkills()
    assert.deepEqual(actual, expected)
    assert.ok(actual.skills.every(({ body }) => !body.includes('\r\n')))
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
})

test('AGH public author host mounts status tool/query and disposes registrations', async () => {
  // Validate the distribution's actual external module contract, not checkout dependency resolution.
  const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const graph = JSON.parse(
    await readFile(new URL('../artifacts/backend-build-meta.json', import.meta.url), 'utf8'),
  )
  checkProvidedExternals(metadata.agnes.hostProvidedExternals)
  for (const output of Object.values(graph.outputs))
    for (const imported of output.imports)
      if (imported.external && !imported.path.startsWith('node:'))
        assert.ok(
          Object.hasOwn(metadata.agnes.hostProvidedExternals, imported.path),
          `Undeclared runtime external: ${imported.path}`,
        )

  // Production importers relocate modules independently of loose package resources.
  const temporary = await mkdtemp(join(tmpdir(), 'posttrain-activation-'))
  const generation = join(temporary, 'generation', '1')
  await mkdir(join(generation, 'dist'), { recursive: true })
  await copyFile(new URL('../dist/index.js', import.meta.url), join(generation, 'dist/index.js'))
  await copyFile(new URL('../package.json', import.meta.url), join(generation, 'package.json'))
  const loader = createLoader({
    cacheDir: join(temporary, 'cache'),
    hostRoot: hostRoot,
    agnesVersion: hostVersion,
  })
  const relocated = await loader.import(join(generation, 'dist/index.js'))
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  await mkdir(join(temporary, 'store'), { recursive: true })
  let authenticated = false
  const runtime = {
    auth: {
      status: () => ({ authenticated, epoch: authenticated ? 'synthetic' : null }),
      async request(work) {
        if (!authenticated) throw new RequestError('POSTTRAIN_LOGIN_REQUIRED', 'rejected')
        return work({ scoped: (store) => store, controller: new AbortController(), epoch: 'synthetic' })
      },
    },
  }
  const host = await createPluginTestHost(relocated.main, {
    storeDir: join(temporary, 'store'),
    packageDir: fileURLToPath(new URL('../', import.meta.url)),
    services: {
      skills: createSkillCordisService(registry),
      profileRuntime: { register: () => ({ get: async () => runtime }) },
    },
  })
  try {
    assert.equal(metadata.agnes.application, undefined)
    assert.deepEqual(
      [...metadata.agnes.sharedTools].sort(),
      [...host.tools.keys()].sort(),
      'Only explicitly reviewed tools may be shared, and every registered post-training tool must be available in ordinary sessions',
    )
    assert.deepEqual(
      [...metadata.agnes.bundles['task-assistant'].profile.skills].sort(),
      skillCatalog.map((s) => s.name).sort(),
    )
    const status = await host.invoke(statusTool.name, {})
    assert.equal(status.structured.workbenchPresentation, 'additive-ui')
    assert.doesNotMatch(status.content[0].text, /contractVersion|mcpCatalogRevision|public-1\./)
    assert.ok(status.structured.mcpCatalogRevision)
    assert.equal(JSON.parse(status.content[0].text).login.authenticated, false)
    const result = status.structured
    assert.equal(result.effectsEnabled, true)
    for (const info of [result, JSON.parse(status.content[0].text)]) {
      assert.equal(
        info.capabilities.find((c) => c.id === 'eval-capacity-lease')?.state,
        'implemented-native-approval',
      )
    }
    assert.equal(result.remoteHealth, 'not-checked')
    assert.equal((await host.invokeProfileService('posttrain.framework.status', {})).phase, 'execution')
    assert.equal(registry.snapshot().list().length, skillCatalog.length)
    for (const name of ['posttrain_plan_read', 'posttrain_workspace_read'])
      assert.equal((await host.invoke(name, {})).structured.code, 'POSTTRAIN_LOGIN_REQUIRED')
    assert.equal(
      (await host.invoke('posttrain_task_route', { task: 'evaluation' })).structured.code,
      'POSTTRAIN_LOGIN_REQUIRED',
    )
    const skillText = registry
      .snapshot()
      .list()
      .map((skill) => registry.read(skill.resourceId, { sessionKey: 'synthetic-test' }).content)
      .join('\n')
    const referencedTools = new Set(skillText.match(/\bposttrain_[a-z_]+/g))
    for (const name of referencedTools) assert.ok(host.tools.has(name), 'Unknown Skill tool ' + name)
    for (const name of host.tools.keys())
      if (name.startsWith('posttrain_')) assert.ok(referencedTools.has(name), 'No Skill covers ' + name)
    authenticated = true
    const cloud = host.tools.get('posttrain_cloud_prepare')
    assert.equal(cloud.meta.deferLoading, true)
    const operations = cloud.parameters.properties.request.anyOf.map((s) => s.properties.operation.const)
    for (const name of [
      'token-issue',
      'token-revoke',
      'project-create',
      'artifact-download',
      'artifact-sign',
    ])
      assert.ok(!operations.includes(name))
    const reads = host.tools.get('posttrain_project_read').parameters
    assert.ok(!JSON.stringify(reads).includes('list_project_tokens'))
    assert.ok(!skillText.includes('token-issue'))
    const beforePlan = (await host.invoke('posttrain_plan_read', {})).structured
    assert.equal(beforePlan.state, 'not-started')
    for (const task of [
      'artifact-download',
      'training-plan',
      'training',
      'evaluation',
      'training-data-upload',
      'benchmark-import',
      'benchmark-register',
      'deployment',
      'chat',
      'status',
      'tracking',
      'evaluation-data-upload',
      'experiment',
      'administration',
      'recovery',
      'unspecified',
    ]) {
      const routed = (await host.invoke('posttrain_task_route', { task })).structured
      assert.equal(routed.task, task)
      assert.ok(
        skillCatalog.some((s) => s.name === routed.recommendedSkill),
        'Unregistered route for ' + task,
      )
      if (task === 'status') {
        assert.equal(routed.recommendedSkill, 'posttrain-monitor')
        assert.ok(!routed.tools.includes('posttrain_assist_watch'))
      }
      if (task === 'tracking') {
        assert.equal(routed.recommendedSkill, 'posttrain-assist')
        assert.deepEqual(
          new Set(routed.tools),
          new Set(['posttrain_assist_watch', 'posttrain_assist_status', 'posttrain_assist_stop']),
        )
      }
      assert.equal(routed.executionAuthorized, false)
      assert.equal(routed.guidanceOnly, true)
      assert.equal(routed.requiresTrainingPlan, ['training-plan', 'training'].includes(task))
      for (const name of routed.tools) assert.ok(host.tools.has(name), `Unknown route tool ${name}`)
      if (!routed.requiresTrainingPlan)
        assert.ok(
          !routed.tools.some((name) => name === 'posttrain_plan' || name.startsWith('posttrain_training_')),
        )
      if (task === 'benchmark-import') {
        assert.deepEqual(routed.tools, [
          'posttrain_eval_prepare',
          'posttrain_eval_import',
          'posttrain_eval_status',
        ])
        assert.doesNotMatch(routed.requiredInputs.join(' '), /项目|模型|训练/)
        assert.match(routed.stopAfter, /independentReady=true/)
      }
      if (task === 'training-data-upload')
        assert.doesNotMatch(routed.requiredInputs.join(' '), /模型|草案|训练目标/)
      if (task === 'unspecified')
        assert.deepEqual(routed.tools, [], 'Unclear requests never start training by default')
      if (task === 'training-plan') assert.deepEqual(routed.tools, ['posttrain_plan', 'posttrain_plan_read'])
    }
    assert.deepEqual(
      (await host.invoke('posttrain_plan_read', {})).structured,
      beforePlan,
      'Routing must not create or mutate a training draft',
    )
    await assert.rejects(
      host.invoke('posttrain_task_route', { task: 'auto-run-everything' }),
      /Invalid arguments/,
    )
    await assert.rejects(
      host.invoke('posttrain_task_route', { task: 'evaluation', approved: true }),
      /Invalid arguments/,
    )
    assert.match(
      registry.read(registry.snapshot().list()[0].resourceId, { sessionKey: 'synthetic-test' }).content,
      /原生审批|native|approval/,
    )
    await assert.rejects(host.invoke(statusTool.name, { approved: true }), /Invalid arguments/)
    const controller = new AbortController()
    controller.abort(new DOMException('Stopped', 'AbortError'))
    await assert.rejects(host.invoke(statusTool.name, {}, controller.signal), /Stopped/)
  } finally {
    await host.dispose()
    await rm(temporary, { recursive: true, force: true })
  }
  assert.equal(host.tools.size, 0)
  assert.equal(registry.snapshot().list().length, 0)
})
test('all packaged Skills resolve resource references and unload with plugin lifetime', async () => {
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const root = new Context()
  root.provide('self', { info: { apiVersion: '5.32.0' } })
  root.provide('skills', createSkillCordisService(registry))
  root.provide('tools', { register: () => () => {} })
  const hooks = new Map()
  root.provide('hooks', {
    register: (name, handler) => {
      hooks.set(name, handler)
      return () => hooks.delete(name)
    },
  })
  root.provide('services', { register: () => () => {} })
  root.provide('profileRuntime', {
    register: () => ({
      get: async () => {
        throw new Error('NOT_USED')
      },
    }),
  })
  const fiber = root.plugin(main)
  try {
    await fiber.await()
    const context = hooks.get('context')
    assert.equal(typeof context, 'function', 'Reply policy is a context hook, not an optional Skill read')
    const first = context({
      getSurface: () => assert.fail('Reply guidance must not depend on tool calls or conversation text'),
    })
    const second = context({
      getSurface: () => assert.fail('Background wakes and compaction must get the same stable policy'),
    })
    assert.deepEqual(first, second)
    assert.equal(
      first.additionalContext,
      undefined,
      'Keep the policy in stable sections rather than repeated runtime notes',
    )
    assert.ok(
      first.sections.every(
        (section) => section.delivery === undefined && typeof section.content === 'string',
      ),
    )
    const skills = registry.snapshot().list()
    const responseStyle = await readReference('response-style.md')
    assert.equal(
      first.sections.find((section) => section.id === 'posttrain:reply-style').content,
      responseStyle,
    )
    const chartStyle = await readReference('chart-expression.md')
    assert.ok(Buffer.byteLength(JSON.stringify(first.sections)) <= 1400)
    assert.equal(new Set(first.sections.map((section) => section.id)).size, first.sections.length)
    assert.equal(first.sections.length, 1, 'Only compact shared rules are always injected')
    first.sections[0].content = 'local fixture edit'
    assert.equal(
      context().sections[0].content,
      responseStyle,
      'A consumer cannot mutate the next request policy',
    )
    assert.equal(skills.length, skillCatalog.length)
    const bodies = new Map()
    const names = new Set(skills.map((skill) => skill.name))
    assert.doesNotMatch(responseStyle + chartStyle, releaseNotes)
    assert.match(responseStyle, /项目 *\| *结果/)
    assert.match(responseStyle, /阶段 *\| *状态 *\| *耗时/)
    assert.match(responseStyle, /outputModelVersionId/)
    assert.match(responseStyle, /login\.authenticated=false/)
    assert.match(responseStyle, /POSTTRAIN_LOGIN_REQUIRED/)
    // The first request must already explain the SDK path, before any skill is readable.
    assert.match(responseStyle, /run_code[\s\S]*tools\.skill_read/)
    assert.match(responseStyle, /Not available in this request \(mode\)/)
    assert.match(responseStyle, /tools\.posttrain_project_read/)
    assert.match(responseStyle, /tool_search/)
    assert.match(responseStyle, /tool_describe/)
    assert.match(responseStyle, /无关请求不加载/)
    assert.match(responseStyle, /澄清/)
    assert.match(chartStyle, /chartId/)
    assert.match(chartStyle, /replyCharts/)
    assert.ok(
      names.has('posttrain-start') &&
        names.has('posttrain-recover') &&
        names.has('posttrain-connect') &&
        names.has('posttrain-compare'),
    )
    for (const skill of skills) {
      const read = registry.read(skill.resourceId, { sessionKey: 'synthetic-test' })
      assert.equal(read.ok, true)
      assert.match(read.content, /原生审批|native|approval/)
      assert.doesNotMatch(read.content, /^---/)
      assert.doesNotMatch(skill.description + '\n' + read.content, releaseNotes, skill.name)
      bodies.set(skill.name.replace('posttrain-', ''), read.content)
      assert.ok(!read.content.includes(responseStyle), `${skill.name} does not duplicate context rules`)
      const definition = skillCatalog.find((entry) => entry.name === skill.name)
      assert.ok(definition, skill.name)
      assert.equal(
        read.content.includes(chartStyle),
        ['posttrain-monitor', 'posttrain-compare'].includes(skill.name),
      )
      for (const other of skillCatalog.filter((entry) => entry.replyGuide)) {
        const guide = await readReference(other.replyGuide)
        assert.equal(
          read.content.includes(guide),
          other.name === skill.name,
          'Only the relevant specialist is loaded',
        )
      }
      assert.equal(skill.description, definition.description)
      for (const reference of definition.references ?? []) {
        const body = await readReference(reference)
        assert.ok(read.content.includes(body), `${skill.name} inlines its packaged reference ${reference}`)
      }
      if (skill.name !== 'posttrain-assist')
        assert.match(
          read.content,
          /posttrain_task_route/,
          'General workflow Skills carry the independent-task boundary',
        )
    }
    // Check the actual registered payloads, including inlined references.
    const all = [...bodies.values()].join('\n')
    assert.doesNotMatch(all, /(?:不用|禁止|不得)\s*run_code/)
    assert.match(bodies.get('monitor'), /list_training_jobs[\s\S]*唯一匹配/)
    assert.match(bodies.get('deploy'), /仅咨询部署/)
    assert.match(bodies.get('compare'), /冻结版本[\s\S]*不能据此选优/)
    for (const name of ['compare', 'plan'])
      assert.match(bodies.get(name), /直接[\s\S]*结束本轮[\s\S]*不要再调用/)
    for (const variant of CloudInput.anyOf) {
      const op = variant.properties.operation.const
      if (op === 'token-revoke') continue
      assert.ok(all.includes('`' + op + '`'), 'Missing cloud operation ' + op)
    }
    const reads = new Set(
      ['research', 'ops'].flatMap((provider) =>
        toolsFor(provider)
          .map((tool) => tool.name)
          .filter((name) => name !== 'list_project_tokens'),
      ),
    )
    for (const [, query] of all.matchAll(/`((?:list|read|check)_[a-z_]+)`/g))
      assert.ok(reads.has(query), 'Unknown project query ' + query)
    for (const query of reads) assert.ok(all.includes('`' + query + '`'), 'Missing read query ' + query)
    for (const [name, required] of Object.entries({
      connect: [
        'check_connection',
        'UPSTREAM_UNREACHABLE',
        'posttrain_project_read',
        'login.authenticated=false',
      ],
      start: ['posttrain_task_route'],
      project: ['list_resource_pools', 'list_workloads'],
      model: ['read_training_result', 'artifact-sign'],
      data: ['read_benchmark_import', 'benchmark-archive-retry', 'posttrain_eval_import'],
      plan: ['list_training_recipes', 'list_training_resources'],
      train: ['posttrain_training_reconcile', 'platform.model_version_id'],
      deploy: ['read_serving_profiles', 'resourceReleasedAt'],
      evaluate: ['check_benchmark_context', 'list_benchmark_resource_profiles', 'list_benchmark_leases'],
      monitor: ['read_workload_observation', 'read_training_gpu_metrics'],
      recover: ['read_workload_trace', 'list_failure_events', 'retryAction'],
      compare: ['posttrain_experiment_save', 'comparable'],
      assist: ['posttrain_assist_status', 'posttrain_assist_stop', 'posttrain.task.changed'],
    }))
      for (const term of required) assert.ok(bodies.get(name)?.includes(term), name + ' missing ' + term)
    for (const [, name] of all.matchAll(/\b(posttrain-[a-z-]+)\b/g))
      assert.ok(names.has(name), 'Unknown Skill handoff ' + name)
    for (const name of names)
      if (name !== 'posttrain-start') assert.ok(bodies.get('start').includes(name), 'No handoff to ' + name)
    assert.doesNotMatch(bodies.get('data'), /list_workloads|gpu_model_mismatch/)
    assert.doesNotMatch(bodies.get('evaluate'), /训练选卡诊断|read_training_gpu_metrics/)
  } finally {
    await fiber.dispose()
    await root.fiber.dispose()
  }
  assert.equal(registry.snapshot().list().length, 0)
})

test('bootstrap describes backend-owned public MCP without helper registration, secrets or local processes', async () => {
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const host = await createPluginTestHost(main, {
    packageDir: fileURLToPath(new URL('../', import.meta.url)),
    services: {
      skills: createSkillCordisService(registry),
      profileRuntime: {
        register: () => ({
          get: async () => {
            throw new Error('NOT_USED')
          },
        }),
      },
    },
    context: { mcpManage: { request: () => assert.fail('No local MCP registration') } },
  })
  try {
    const plan = (await host.invoke(mcpSetupTool.name, {})).structured
    assert.equal(plan.connectionMode, 'plugin-managed-public-mcp')
    assert.equal(plan.endpoint, 'https://aicloud.agnes-ai.cn/api/agh-eval/v1/mcp')
    assert.equal(plan.remoteHealth, 'not-checked')
    assert.deepEqual(plan.definitions, [])
    assert.deepEqual(plan.next, { page: 'posttrain-workbench' })
    assert.equal(plan.privateCredentialFile, undefined)
    assert.match(plan.instructions, /posttrain_framework_status/)
    assert.doesNotMatch(plan.instructions, /请先点击/)
    await assert.rejects(host.invoke(mcpSetupTool.name, { approved: true }), /Invalid arguments/)
    await assert.rejects(
      host.invoke('posttrain_project_read', { query: 'submitProjectTrainingJob', args: {} }),
      /Invalid arguments/,
    )
  } finally {
    await host.dispose()
  }
})
test('compatibility definitions and registration script never start or register retired stdio servers', () => {
  assert.deepEqual(mcpDefinitions(), [])
  assert.deepEqual(registrationCommands('/synthetic/agh source'), [])
})

test('real Host requests contain reply policy without a skill_read or a status tool call', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const entry = manifest.agnes.plugins[0]
  const provider = new ScriptedProvider({
    scripts: [
      [
        { type: 'text_delta', delta: '合成状态已核对。' },
        { type: 'done', reason: 'stop' },
      ],
    ],
    onExhausted: 'repeat-last',
  })
  const kit = await createAuthorTestkit({
    plugin: { ...main, inject: entry.inject },
    version: manifest.version,
    capabilities: entry.capabilities,
    loop: { id: 'agnes.default', version: '1.0.0' },
    provider,
  })
  try {
    const session = await kit.openSession()
    for (const text of ['合成训练刚启动，还没有采样。', '收到合成跟踪更新：仍然没有采样。']) {
      await session.enqueue(text)
      await session.drive(12)
    }
    assert.ok(provider.calls.length >= 2, 'Both conversation turns reached the model boundary')
    const common = await readReference('response-style.md')
    const charts = await readReference('chart-expression.md')
    assert.match(charts, /静默省略/, 'The model must omit ineligible or repeated charts silently')
    assert.match(charts, /直接插入/, 'Eligible charts must still appear inline')
    for (const request of provider.calls) {
      for (const tool of request.tools ?? []) {
        if (tool.name?.startsWith('posttrain_')) assert.doesNotMatch(tool.description, releaseNotes)
      }
      assert.ok(request.system.includes(common), 'Shared reply policy must reach the actual model request')
      assert.ok(!request.system.includes(charts), 'Chart syntax loads only with relevant skills or evidence')
      for (const entry of skillCatalog.filter((entry) => entry.replyGuide)) {
        const guide = await readReference(entry.replyGuide)
        assert.ok(!request.system.includes(guide), entry.name + ' guide stays out of unrelated requests')
      }
    }
    assert.equal((await session.facts()).filter((event) => event.type === 'tool/call').length, 0)
  } finally {
    await kit.dispose()
  }
})
