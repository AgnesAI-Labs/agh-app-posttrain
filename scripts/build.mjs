import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { writeNotices } from './third-party-notices.mjs'
const root = fileURLToPath(new URL('../', import.meta.url))
const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
const { rm: removeDist, readdir: listDist } = await import('node:fs/promises')
// Existing absolute stdio commands may still serve old pinned sessions. Never erase their legacy binaries.
for (const entry of await listDist(new URL('../dist/', import.meta.url)).catch(() => []))
  if (entry !== 'mcp') await removeDist(new URL('../dist/' + entry, import.meta.url), { recursive: true, force: true })
const result = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], { cwd: root, stdio: 'inherit' })
if (result.status !== 0) process.exit(result.status ?? 1)
const clientTypes = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.client.json'], { cwd: root, stdio: 'inherit' })
if (clientTypes.status !== 0) process.exit(clientTypes.status ?? 1)
const catalog = JSON.parse(await readFile(new URL('../skills/catalog.json', import.meta.url), 'utf8'))
const boundaries = await readFile(new URL('../skills/references/boundaries.md', import.meta.url), 'utf8')
const responseStyle = await readFile(new URL('../skills/references/response-style.md', import.meta.url), 'utf8')
const chartStyle = await readFile(new URL('../skills/references/chart-expression.md', import.meta.url), 'utf8')
const skills = await Promise.all(catalog.map(async ({ name, description, references = [], replyGuide }) => {
  if (!/^posttrain-[a-z-]+$/.test(name)) throw Error('SKILL_NAME_INVALID')
  const source = await readFile(new URL(`../skills/${name}/SKILL.md`, import.meta.url), 'utf8')
  if (!source.startsWith(`---\nname: ${name}\ndescription: ${description}\n---\n`)) throw Error('SKILL_CATALOG_MISMATCH: '+name)
  if (replyGuide && !references.includes(replyGuide)) throw Error('SKILL_REPLY_GUIDE_UNPACKAGED: '+name)
  if (new Set(references).size !== references.length || references.some(r => ['boundaries.md','response-style.md','chart-expression.md'].includes(r)))
    throw Error('DUPLICATE_SKILL_REFERENCE: '+name)
  const resources = await Promise.all(references.map(async reference => {
    if (!/^[a-z-]+\.md$/.test(reference)) throw Error('SKILL_REFERENCE_INVALID')
    return readFile(new URL(`../skills/references/${reference}`, import.meta.url), 'utf8')
  }))
  return { name, description, body: [source.replace(/^---\n[\s\S]*?\n---\n/, ''), ...resources, ...(['posttrain-monitor','posttrain-compare'].includes(name)?[chartStyle]:[]), ...(name==='posttrain-assist'?[]:[boundaries])].join('\n\n') }
}))
const replySections = [
  { id: 'posttrain:reply-style', order: 182, content: responseStyle },
]
// Direct status reads can bypass skill_read. Supply only the selected task's
// guidance there, never interpolate a tool argument into the system prompt.
const watchGuides = { charts: chartStyle }
for (const [kind, name] of Object.entries({ monitoring:'monitor', training:'train', evaluation:'evaluate', deployment:'deploy', diagnostics:'recover' })) {
  const guide = catalog.find(entry => entry.name === 'posttrain-' + name)?.replyGuide
  if (!guide) throw Error('WATCH_GUIDE_MISSING: '+kind)
  watchGuides[kind] = await readFile(new URL('../skills/references/'+guide, import.meta.url), 'utf8')
}
if (Buffer.byteLength(JSON.stringify(replySections)) > 1400) throw Error('REPLY_CONTEXT_TOO_LARGE')
// Check the shipped prompt surfaces including inlined references, not the developer docs.
for (const { name, text } of [
  ...skills.map(skill => ({ name: skill.name, text: skill.description + '\n' + skill.body })),
  ...replySections.map(section => ({ name: section.id, text: section.content })),
]) {
  if (/\b[vV]?\d+\.\d+\.\d+\b|(?:Eval|OpenAPI|协议包)\s*\d+\.\d+|^#+ .*(?:增补目录|变更记录|版本更新)/im.test(text))
    throw Error('PROMPT_RELEASE_NOTES: ' + name)
}
for(const skill of skills) {
  if(Buffer.byteLength(skill.body)>32768)throw Error('SKILL_BODY_TOO_LARGE: '+skill.name)
}
if (new Set(skills.map(s => s.name)).size !== skills.length) throw Error('DUPLICATE_SKILL')
const backend = await build({ absWorkingDir: root, entryPoints: ['src/index.ts'], outfile: 'dist/index.js',
  bundle: true, platform: 'node', format: 'esm', target: 'node24', metafile: true, legalComments: 'eof',
  external: ['@agnes/plugin-runtime', '@agnes/protocol'],
  define: { POSTTRAIN_SKILLS: JSON.stringify(skills), POSTTRAIN_WATCH_GUIDES: JSON.stringify(watchGuides), POSTTRAIN_REPLY_SECTIONS: JSON.stringify(replySections) },
  plugins: [{ name: 'exact-host-typebox', setup(build) {
    build.onResolve({ filter: /^@sinclair\/typebox$/ }, args => ({ path: args.path, external: true }))
  } }] })
const { mkdir, writeFile, rm } = await import('node:fs/promises')
// New packages ship only dist/index.js; retained legacy binaries are excluded by package.files.
await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true })
await writeFile(new URL('../artifacts/backend-build-meta.json', import.meta.url), JSON.stringify(backend.metafile, null, 2))
await writeNotices(root, backend.metafile)

// Retain the reviewed page identity for Host native admission. The client mounts an independent sidebar console and a read-only conversation progress panel.
await mkdir(new URL('../client/', import.meta.url), { recursive: true })
await writeFile(new URL('../client/agnes.client.json', import.meta.url), JSON.stringify({ client: {
  id: 'posttrain-workbench', entry: './index.js', lifetime: 'profile',
  supportsAdditiveUi: true,
  homeEntries: [{ id: 'posttrain-workbench', placement: 'primary' }],
  handoffs: [{ id: 'assist', workspace: 'Post-training', agent: '@agh/posttrain-plugin#task-assistant', prepare: 'posttrain.assist.preparehandoff', start: 'posttrain.assist.start' }],
  services: ['posttrain.assist.preparehandoff','posttrain.assist.recoverhandoff','posttrain.assist.start','posttrain.assist.retry','posttrain.assist.launch','posttrain.assist.inbox','posttrain.auth.status','posttrain.auth.accounts','posttrain.auth.history','posttrain.auth.challenge','posttrain.auth.login','posttrain.auth.logout','posttrain.auth.receipt','posttrain.experiments.read','posttrain.experiments.save','posttrain.workbench.read','posttrain.ui.catalog','posttrain.ui.bind','posttrain.ui.ingest','posttrain.ui.local','posttrain.ui.execute','posttrain.console.open','posttrain.console.selectproject','posttrain.console.read','posttrain.console.catalog','posttrain.console.bind','posttrain.console.ingest'],
} }, null, 2) + '\n')
const frontend = await build({ absWorkingDir: root, entryPoints: ['src/ui/client.ts'], outfile: 'client/index.js',
  bundle: true, platform: 'browser', format: 'esm', target: 'es2022', loader: { '.css': 'text' }, metafile: true, legalComments: 'eof',
  external: ['react', '@agnes/web-client', '@agnes/web-ui'],
})
for (const output of Object.values(frontend.metafile.outputs)) for (const imported of output.imports)
  if (!['react', '@agnes/web-client', '@agnes/web-ui'].includes(imported.path) || !imported.external) throw Error('WORKBENCH_RUNTIME_IMPORT_REFUSED')
await writeFile(new URL('../artifacts/frontend-build-meta.json', import.meta.url), JSON.stringify(frontend.metafile, null, 2))
await rm(new URL('../client/workbench.js', import.meta.url), { force: true })
