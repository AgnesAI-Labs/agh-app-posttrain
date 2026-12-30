import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [file, ...targets] = process.argv.slice(2)
if (!file || !targets.length)
  throw Error('Usage: pnpm run check:compatibility <archive.tgz> <trusted AGH checkout> [...]')
const archive = await realpath(file)
const artifact = await readFile(archive)
console.log('Archive SHA-256:', createHash('sha256').update(artifact).digest('hex'))

for (const target of targets) {
  const checkout = await realpath(target)
  const sdk = JSON.parse(await readFile(join(checkout, 'packages/extension-api/package.json'), 'utf8'))
  if (sdk.name !== '@agnes/extension-api') throw Error('Expected a trusted AGH SDK checkout')
  console.log('Testing Extension API', sdk.version)
  // Resolve the loader, testkit and tsx entirely from the target. Never relink the build tree.
  const { linkLocal } = await import(pathToFileURL(join(checkout, 'templates/link-local.mjs')).href)
  const dir = await mkdtemp(join(tmpdir(), 'posttrain-compat-'))
  try {
    for (const path of [
      'package.json',
      'skills/catalog.json',
      'src/contracts/control-characters.ts',
      'src/contracts/file-check.ts',
      'src/contracts/required.ts',
      'src/ui/effect-receipt.ts',
      'src/ui/file-ingest.ts',
      'src/ui/view-data.ts',
      'scripts/sdk.mjs',
      'scripts/check-activation.mjs',
    ]) {
      const destination = join(dir, path)
      await mkdir(dirname(destination), { recursive: true })
      await copyFile(new URL('../' + path, import.meta.url), destination)
    }
    await linkLocal(dir)
    if (!(await readFile(archive)).equals(artifact)) throw Error('Archive changed during verification')
    execFileSync(
      process.execPath,
      [
        'tools/toolchain/run.mjs',
        '--dir',
        dir,
        'exec',
        'node',
        '--import',
        'tsx',
        'scripts/check-activation.mjs',
        archive,
        '--ui-acceptance',
      ],
      { cwd: checkout, stdio: 'inherit' },
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
