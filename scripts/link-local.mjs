import { linkLocal } from '../../agnes-harness/templates/link-local.mjs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, readlink, symlink } from 'node:fs/promises'
// This script is for the requested sibling checkout layout; no SDK registry installation.
const target = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'))
const require = createRequire(new URL('../../agnes-harness/packages/base/package.json', import.meta.url))
await linkLocal(target)
for (const name of ['esbuild', '@modelcontextprotocol/sdk']) {
  let source = dirname(require.resolve(`${name}/package.json`))
  // Some SDK exports resolve package.json to dist/cjs/package.json.
  for (;;) {
    let metadata
    try { metadata = JSON.parse(await readFile(join(source, 'package.json'), 'utf8')) }
    catch { /* Continue through intermediate dist directories. */ }
    if (metadata?.name === name) {
      const expected = manifest.dependencies?.[name] ?? manifest.devDependencies?.[name]
      if (metadata.version !== expected) throw new Error(`Expected ${name}@${expected}; use the matching AGH checkout`)
      break
    }
    const parent = dirname(source)
    if (parent === source) throw new Error(`Cannot find package root: ${name}`)
    source = parent
  }
  const path = join(target, 'node_modules', name)
  await mkdir(dirname(path), { recursive: true })
  try { await symlink(source, path, 'dir') }
  catch (error) {
    if (error.code !== 'EEXIST' || await readlink(path) !== source) throw error
  }
}
