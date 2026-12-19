// Development and acceptance only. Resolve the checkout selected by the preview linker.
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
function findHost() {
  try {
    return realpathSync(join(root, 'node_modules/@agnes/host'))
  } catch (cause) {
    throw new Error(
      'Missing preview SDK. Run node scripts/link-local.mjs <AGH checkout> and pnpm install --frozen-lockfile.',
      { cause },
    )
  }
}
export const hostRoot = dirname(dirname(findHost()))
export const hostPath = (...parts) => join(hostRoot, ...parts)
export const sdkVersion = readJson(hostPath('packages/extension-api/package.json')).version
// The preview Host version and the Extension API version have separate release cycles.
export const hostVersion = readJson(hostPath('packages/host/package.json')).version

export function verifySdk() {
  const manifest = readJson(join(root, 'package.json'))
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies }
  for (const [name, expected] of Object.entries(dependencies)) {
    if (!name.startsWith('@agnes/') && name !== 'react') continue
    const local = join(root, 'node_modules', name)
    const pkg = readJson(join(local, 'package.json'))
    // Host-provided external versions describe the loader contract, not the source package.
    const version = Object.hasOwn(manifest.agnes.hostProvidedExternals, name)
      ? readJson(hostPath('packages', name.slice('@agnes/'.length), 'package.json')).version
      : expected
    if (pkg.name !== name || pkg.version !== version)
      throw Error('Expected ' + name + '@' + version + ' but found ' + pkg.version)
    if (name === 'react') {
      if (realpathSync(local) !== realpathSync(hostPath('packages/web-client/node_modules/react')))
        throw Error('React must match the host instance')
    } else {
      const source = hostPath('packages', name.slice('@agnes/'.length))
      if (realpathSync(join(local, 'src')) !== realpathSync(join(source, 'src')))
        throw Error('Mixed SDK checkouts: ' + name)
    }
  }
  const declarations = readFileSync(
    join(root, 'node_modules/@agnes/extension-api/dist/src/version.d.ts'),
    'utf8',
  )
  if (
    sdkVersion !== dependencies['@agnes/extension-api'] ||
    (!declarations.includes("'" + sdkVersion + "'") && !declarations.includes('"' + sdkVersion + '"'))
  )
    throw Error('SDK declarations out of date. Rebuild and relink.')
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  verifySdk()
  console.log('SDK ready: Extension API ' + sdkVersion)
}
