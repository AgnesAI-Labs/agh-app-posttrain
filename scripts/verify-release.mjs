// Run from the plugin through the trusted AGH toolchain. Build exactly one archive in a fresh directory.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile, realpath, lstat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const { values, positionals } = parseArgs({
  options: {
    candidate: { type: 'boolean' },
    offline: { type: 'boolean' },
    'runtime-only': { type: 'boolean' },
  },
  allowPositionals: true,
})
if (!positionals.length)
  throw Error('Supply the trusted build SDK checkout followed by any additional compatibility checkouts.')
const targets = await Promise.all(positionals.map((path) => realpath(path)))
const [sdk] = targets
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
const revision = git('rev-parse', 'HEAD').trim()
const runtime = ['dist/index.js', 'client/index.js', 'client/agnes.client.json', 'THIRD-PARTY-NOTICES.md']
const inputs = [
  'dist/index.js',
  '.node-version',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.client.json',
  'biome.json',
  'LICENSE',
  'NOTICE',
  'THIRD-PARTY-NOTICES.md',
  'README.md',
  'client',
  'src',
  'scripts',
  'test',
  'docs',
  'skills',
  'CHANGELOG.md',
]
if (!values.candidate) git('ls-files', '--error-unmatch', '--', ...runtime)
const status = () => git('status', '--porcelain', '-uall', '--', ...inputs)
if (!values.candidate && status())
  throw Error('Release inputs must be committed. Use --candidate for a local review build.')
// A candidate can remove tracked pages before the developer stages the deletion.
const removed = new Set(
  values.candidate ? git('ls-files', '-z', '--deleted', '--', ...inputs).split('\0') : [],
)
const paths = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...inputs)
  .split('\0')
  .filter((path) => path && !removed.has(path))
  .sort()
const stage = await mkdtemp(join(tmpdir(), 'agh-posttrain-verify-'))
const work = join(stage, 'source')
const checks = []
const run = (...args) => {
  execFileSync(process.execPath, ['tools/toolchain/run.mjs', '--dir', work, ...args], {
    cwd: sdk,
    stdio: 'inherit',
  })
  checks.push(
    args[0] === 'run'
      ? args[1]
      : args[0] === 'exec'
        ? basename(args.find((arg) => arg.endsWith('.mjs')))
        : args[0],
  )
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
try {
  const sources = []
  for (const path of paths) {
    const file = join(root, path)
    if (!(await lstat(file)).isFile() || path.split('/').some((part) => part.startsWith('.env')))
      throw Error('Invalid source input: ' + path)
    const bytes = await readFile(file)
    sources.push([path, digest(bytes)])
    await mkdir(dirname(join(work, path)), { recursive: true })
    await writeFile(join(work, path), bytes)
  }
  const manifest = JSON.parse(await readFile(join(work, 'package.json'), 'utf8'))
  run('exec', 'node', 'scripts/link-local.mjs', sdk)
  run('install', '--frozen-lockfile', '--ignore-scripts', ...(values.offline ? ['--offline'] : []))
  for (const script of ['sdk:check', 'check:docs', 'format:check', 'typecheck', 'build']) run('run', script)
  const original = new Map(sources)
  for (const path of runtime) {
    if (digest(await readFile(join(work, path))) !== original.get(path))
      throw Error('Stale runtime file: ' + path + '. Run the plugin build and commit its outputs.')
  }
  console.log('Git runtime files match a clean build.')
  if (!values['runtime-only']) await verifyArchive(manifest, sources)
} finally {
  await rm(stage, { recursive: true, force: true })
}

async function verifyArchive(manifest, sources) {
  run('run', 'test')
  run('run', 'test:e2e')
  run('run', 'test:browser', '--completion-only')
  run('exec', 'node', '--import', 'tsx', 'scripts/check-task-cards.mjs')
  run('exec', 'node', '--import', 'tsx', 'scripts/eval-skills.mjs', 'export', join(stage, 'skills'))
  run('run', 'check:package', '--receipt', join(stage, 'inspection.json'))
  const inspection = JSON.parse(await readFile(join(stage, 'inspection.json'), 'utf8'))
  if (inspection.id !== manifest.name || inspection.version !== manifest.version)
    throw Error('Archive identity mismatch')
  const artifact = await readFile(inspection.archive)
  run('run', 'check:compatibility', inspection.archive, ...targets)
  if (!artifact.equals(await readFile(inspection.archive))) throw Error('Archive changed during verification')
  if (!values.candidate && (status() || revision !== git('rev-parse', 'HEAD').trim()))
    throw Error('Source changed during verification')
  const extensionApis = await Promise.all(
    targets.map(
      async (target) =>
        JSON.parse(await readFile(join(target, 'packages/extension-api/package.json'), 'utf8')).version,
    ),
  )
  const sha256 = digest(artifact)
  const receipt = {
    name: manifest.name,
    version: manifest.version,
    candidate: !!values.candidate,
    baseRevision: revision,
    sourceSha256: digest(JSON.stringify(sources)),
    sha256,
    extensionApis,
    node: process.version,
    checks,
    warnings: inspection.warnings,
  }
  const output = join(
    root,
    'artifacts',
    values.candidate ? 'candidates' : 'releases',
    manifest.version,
    sha256,
  )
  await mkdir(output, { recursive: true })
  await writeFile(join(output, basename(inspection.archive)), artifact, { flag: 'wx' })
  await writeFile(join(output, 'verification.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' })
  console.log('Verified archive directory', output)
}
