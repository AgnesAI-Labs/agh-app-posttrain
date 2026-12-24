import { readFile } from 'node:fs/promises'
import { verifySdk } from './sdk.mjs'
import { build } from 'esbuild'
import { compileSkills } from './skill-bundle.mjs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { writeNotices } from './third-party-notices.mjs'
verifySdk()
const root = fileURLToPath(new URL('../', import.meta.url))
const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
const { rm: removeDist, readdir: listDist } = await import('node:fs/promises')
// Existing absolute stdio commands may still serve old pinned sessions. Never erase their legacy binaries.
for (const entry of await listDist(new URL('../dist/', import.meta.url)).catch(() => []))
  if (entry !== 'mcp')
    await removeDist(new URL('../dist/' + entry, import.meta.url), { recursive: true, force: true })
const result = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' })
if (result.status !== 0) process.exit(result.status ?? 1)
const clientTypes = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.client.json'], {
  cwd: root,
  stdio: 'inherit',
})
if (clientTypes.status !== 0) process.exit(clientTypes.status ?? 1)
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
if (
  manifest.exports['.'] !== './dist/index.js' ||
  manifest.version !== (await import('../dist/providers.js')).VERSION
)
  throw Error('Check the plugin entry and version in package.json and src/providers.ts')
const { skills, watchGuides, replySections } = await compileSkills()
const backend = await build({
  absWorkingDir: root,
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  metafile: true,
  legalComments: 'eof',
  external: ['@agnes/plugin-runtime', '@agnes/protocol'],
  define: {
    POSTTRAIN_SKILLS: JSON.stringify(skills),
    POSTTRAIN_WATCH_GUIDES: JSON.stringify(watchGuides),
    POSTTRAIN_REPLY_SECTIONS: JSON.stringify(replySections),
  },
  plugins: [
    {
      name: 'exact-host-typebox',
      setup(build) {
        build.onResolve({ filter: /^@sinclair\/typebox$/ }, (args) => ({ path: args.path, external: true }))
      },
    },
  ],
})
const { mkdir, writeFile, rm } = await import('node:fs/promises')
// New packages ship only dist/index.js; retained legacy binaries are excluded by package.files.
await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true })
await writeFile(
  new URL('../artifacts/backend-build-meta.json', import.meta.url),
  JSON.stringify(backend.metafile, null, 2),
)
await writeNotices(root, backend.metafile)

// Retain the reviewed page identity for Host native admission. The client mounts an independent sidebar console and a read-only conversation progress panel.
await mkdir(new URL('../client/', import.meta.url), { recursive: true })
await writeFile(
  new URL('../client/agnes.client.json', import.meta.url),
  JSON.stringify(
    {
      client: {
        id: 'posttrain-workbench',
        entry: './index.js',
        lifetime: 'profile',
        supportsAdditiveUi: true,
        homeEntries: [{ id: 'posttrain-workbench', placement: 'primary' }],
        handoffs: [
          {
            id: 'assist',
            workspace: 'Post-training',
            agent: '@agh/posttrain-plugin#task-assistant',
            prepare: 'posttrain.assist.preparehandoff',
            start: 'posttrain.assist.start',
          },
        ],
        services: [
          'posttrain.assist.preparehandoff',
          'posttrain.assist.recoverhandoff',
          'posttrain.assist.start',
          'posttrain.assist.retry',
          'posttrain.assist.launch',
          'posttrain.assist.inbox',
          'posttrain.auth.status',
          'posttrain.auth.accounts',
          'posttrain.auth.history',
          'posttrain.auth.challenge',
          'posttrain.auth.login',
          'posttrain.auth.logout',
          'posttrain.auth.receipt',
          'posttrain.experiments.read',
          'posttrain.experiments.save',
          'posttrain.workbench.read',
          'posttrain.ui.catalog',
          'posttrain.ui.bind',
          'posttrain.ui.ingest',
          'posttrain.ui.local',
          'posttrain.ui.execute',
          'posttrain.console.open',
          'posttrain.console.selectproject',
          'posttrain.console.read',
          'posttrain.console.catalog',
          'posttrain.console.lookup',
          'posttrain.console.training',
          'posttrain.console.bind',
          'posttrain.console.ingest',
        ],
      },
    },
    null,
    2,
  ) + '\n',
)
const frontend = await build({
  absWorkingDir: root,
  entryPoints: ['src/ui/client.ts'],
  outfile: 'client/index.js',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  loader: { '.css': 'text' },
  metafile: true,
  legalComments: 'eof',
  external: ['react', '@agnes/web-client', '@agnes/web-ui'],
})
for (const output of Object.values(frontend.metafile.outputs))
  for (const imported of output.imports)
    if (!['react', '@agnes/web-client', '@agnes/web-ui'].includes(imported.path) || !imported.external)
      throw Error('WORKBENCH_RUNTIME_IMPORT_REFUSED')
await writeFile(
  new URL('../artifacts/frontend-build-meta.json', import.meta.url),
  JSON.stringify(frontend.metafile, null, 2),
)
await rm(new URL('../client/workbench.js', import.meta.url), { force: true })
