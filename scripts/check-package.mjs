import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Development check through AGH's public package export, with a disposable profile.
const require = createRequire(new URL('../../agnes-harness/packages/host/package.json', import.meta.url))
const { packPlugin, createPackageManager } = await import(pathToFileURL(require.resolve('@agnes/package-manager')).href)
const root = await mkdtemp(join(tmpdir(), 'posttrain-package-check-'))
const plugin = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
// This standalone plugin has no managed application dependencies; bundled build inputs stay dev-only.
for (const id of Object.keys(manifest.dependencies ?? {}))
  assert.ok(Object.hasOwn(manifest.agnes.hostProvidedExternals, id), `Bundled dependency must not require another managed plugin: ${id}`)
const archive = await packPlugin(plugin, join(root, `posttrain-${manifest.version}.tgz`))
const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 })
assert.ok(!entries.split('\n').some(name => /(^|\/)\.env\.local$/.test(name)), 'Private configuration must not be distributed')
for (const file of ['skills/posttrain-connect/SKILL.md', 'client/agnes.client.json', 'client/index.js'])
  assert.ok(entries.split('\n').includes(`package/${file}`), 'Required plugin resource missing from archive')
assert.ok(!entries.split('\n').some(name => /package\/dist\/mcp\//.test(name)), 'Retired local MCP servers must not be shipped')
assert.ok(!entries.split('\n').includes('package/client/workbench.js'), 'Retired sandbox renderer must not be shipped')
const readPackedJson = path => JSON.parse(execFileSync('tar', ['-xOzf', archive, `package/${path}`], { encoding: 'utf8' }))
assert.deepEqual(readPackedJson('client/agnes.client.json'), { client: {
  id: 'posttrain-workbench',
  entry: './index.js',
  lifetime: 'profile',
  supportsAdditiveUi: true,
  homeEntries: [{ id: 'posttrain-workbench', placement: 'primary' }],
  handoffs: [{ id: 'assist', workspace: 'Post-training', agent: '@agh/posttrain-plugin#task-assistant', prepare: 'posttrain.assist.preparehandoff', start: 'posttrain.assist.start' }],
  services: ['posttrain.assist.preparehandoff','posttrain.assist.recoverhandoff','posttrain.assist.start','posttrain.assist.launch','posttrain.assist.inbox','posttrain.auth.status','posttrain.auth.challenge','posttrain.auth.login','posttrain.auth.logout','posttrain.auth.receipt','posttrain.experiments.read','posttrain.experiments.save','posttrain.workbench.read','posttrain.ui.catalog','posttrain.ui.bind','posttrain.ui.ingest','posttrain.ui.local','posttrain.ui.execute','posttrain.console.open','posttrain.console.read','posttrain.console.catalog','posttrain.console.bind','posttrain.console.ingest'],
} }, 'The packed client must preserve its native declarations without a static panel')
const packedManifest = readPackedJson('package.json')
assert.equal(packedManifest.supportsAdditiveUi, undefined)
assert.equal(packedManifest.agnes.supportsAdditiveUi, undefined)
assert.deepEqual(packedManifest.agnes.clientDescriptors, [{ rowId: 'ext:agh-posttrain/main', path: './client/agnes.client.json' }])
assert.deepEqual(packedManifest.agnes.application, {
  id: 'posttrain',
  presentation: { navigation: { entries: ['@agh/posttrain-plugin#posttrain-workbench'] } },
})
assert.deepEqual(packedManifest.agnes.plugins.map(row => row.id), ['ext:agh-posttrain/main'])
const {services, ...grants}=packedManifest.agnes.plugins[0].capabilities
assert.deepEqual(services.map(({name,kind,scope})=>[name,kind,scope]),[
  ['posttrain.assist.preparehandoff','query','profile'],
  ['posttrain.assist.start','effect','session'],
])
assert.deepEqual(services[1].inputSchema.required,['assistanceId','loginEpoch'])
assert.deepEqual(grants, {
  hooks: ['context'],
  ui: true,
  store: true,
  wake: true,
  network: ['aicloud.agnes-ai.cn', '*.myqcloud.com'],
  filesystem: { read: ['workspace/*'], write: ['workspace/tmp/posttrain-eval/*'] },
  managedServices: [{
    id: 'posttrainworker',
    scope: 'profile',
    artifact: { kind: 'in-process' },
    healthPath: '/health',
    listeners: [],
    startupTimeoutMs: 30000,
    shutdownTimeoutMs: 5000,
    apiVersion: '1.0.0',
    requires: [],
  }],
  'tools.invoke': true,
}, 'Task handoff must not widen the other packed plugin grants')

const source = JSON.parse(await readFile(new URL('../../agnes-harness/package.json', import.meta.url), 'utf8'))
const manager = createPackageManager({ dataDir: join(root, 'data'), cwd: root,
  agnesVersion: source.version, ceiling: ['hooks', 'services', 'ui', 'store', 'wake', 'network', 'filesystem.read', 'filesystem.write', 'tools.invoke', 'managedServices'] })
const preview = await manager.inspect(join(root, 'profile'), { type: 'file', ref: `file:${archive}` })
console.log(JSON.stringify({ archive, id: preview.id, version: preview.version,
  privateConfigExcluded: true, blockers: preview.blockers, warnings: preview.warnings }, null, 2))
assert.equal(manifest.agnes.plugins[0].capabilities.exec,undefined,'Memory-only login needs no keychain process permission')
assert.deepEqual(preview.blockers, [], 'Package inspection refused')
// No install, trust, enable or application adoption. Keep the temporary archive for review.

assert.ok(manifest.agnes.plugins.every(row=>!(row.capabilities.managedServices??[]).some(service=>service.sessions)), 'Ordinary chat collaboration must not request managed-session capability')
