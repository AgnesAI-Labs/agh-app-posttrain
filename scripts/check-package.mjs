import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'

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
const nativeClient = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/client/agnes.client.json'], { encoding: 'utf8' })).client
assert.equal(nativeClient.lifetime, 'profile')
assert.equal(nativeClient.intelligentComponents, undefined)
assert.deepEqual(nativeClient.services, ['posttrain.workbench.read','posttrain.ui.catalog','posttrain.ui.bind','posttrain.ui.ingest','posttrain.ui.local','posttrain.ui.execute','posttrain.console.list','posttrain.console.open','posttrain.console.create','posttrain.console.link','posttrain.console.connect','posttrain.console.read','posttrain.console.catalog','posttrain.console.bind','posttrain.console.ingest'])
assert.deepEqual(nativeClient.homeEntries, [{ id: 'posttrain-workbench', placement: 'primary' }], 'Reviewed identity admits the native client')
assert.equal(manifest.agnes.application.presentation.navigation.entries[0], '@agh/posttrain-plugin#posttrain-workbench')

let privateConfig
try { privateConfig = parseEnv(await readFile(new URL('../.env.local', import.meta.url), 'utf8')) }
catch (error) { if (error.code !== 'ENOENT') throw new Error('Private configuration check failed') }
if (privateConfig) {
  const bytes = execFileSync('tar', ['-xOzf', archive], { maxBuffer: 8 * 1024 * 1024 })
  for (const name of ['AGH_BENCHMARK_TOKEN', 'EVAL_OPS_RESOURCE_TOKEN']) {
    const value = privateConfig[name]
    if (value && !value.startsWith('${') && bytes.includes(Buffer.from(value)))
      throw new Error('PRIVATE_CREDENTIAL_INCLUDED')
  }
}
const source = JSON.parse(await readFile(new URL('../../agnes-harness/package.json', import.meta.url), 'utf8'))
const manager = createPackageManager({ dataDir: join(root, 'data'), cwd: root,
  agnesVersion: source.version, ceiling: ['ui', 'store', 'wake', 'network', 'filesystem.read', 'filesystem.write', 'tools.invoke', 'managedServices'] })
const preview = await manager.inspect(join(root, 'profile'), { type: 'file', ref: `file:${archive}` })
console.log(JSON.stringify({ archive, id: preview.id, version: preview.version,
  privateConfigExcluded: true, blockers: preview.blockers, warnings: preview.warnings }, null, 2))
assert.deepEqual(preview.blockers, [], 'Package inspection refused')
// No install, trust, enable or application adoption. Keep the temporary archive for review.
