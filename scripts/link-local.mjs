// Development only. Use the preview SDK's official linker, never package its generated files.
import { access, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const plugin = fileURLToPath(new URL('../', import.meta.url))
const source = process.argv[2]
if (!source || process.argv.length !== 3)
  throw Error('Usage: node scripts/link-local.mjs <trusted AGH checkout>')
const root = await realpath(source)
const target = join(plugin, '.sdk')
const manifest = JSON.parse(await readFile(join(plugin, 'package.json'), 'utf8'))
const dependencies = { ...manifest.dependencies, ...manifest.devDependencies }
const sdk = JSON.parse(await readFile(join(root, 'packages/extension-api/package.json'), 'utf8'))
if (sdk.name !== '@agnes/extension-api' || sdk.version !== dependencies[sdk.name]) {
  throw Error(
    'Build with Extension API ' + dependencies['@agnes/extension-api'] + ', received ' + sdk.version,
  )
}
for (const name of Object.keys(dependencies)) {
  if (!name.startsWith('@agnes/') || name === '@agnes/host') continue
  const file = join(root, 'packages', name.slice('@agnes/'.length), 'dist/src/index.d.ts')
  await access(file).catch(() => {
    throw Error('Build the SDK declarations first. Missing ' + file)
  })
}
const existing = await realpath(join(target, 'node_modules/@agnes/host')).catch((e) => {
  if (e.code !== 'ENOENT') throw e
})
if (existing && existing !== join(root, 'packages/host'))
  throw Error('SDK checkout changed. Use a clean plugin directory.')
const { linkLocal } = await import(pathToFileURL(join(root, 'templates/link-local.mjs')).href)
await mkdir(target, { recursive: true })
await writeFile(
  join(target, 'package.json'),
  JSON.stringify({ private: true, devDependencies: dependencies }, null, 2) + '\n',
)
await linkLocal(target)
console.log(
  'Linked preview SDK ' + sdk.version + '. Install plugin dependencies with pnpm install --frozen-lockfile.',
)
