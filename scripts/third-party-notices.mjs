import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export async function writeNotices(root, metafile) {
  const dependencies = new Map()
  for (const file of Object.keys(metafile.inputs)) {
    let directory = dirname(resolve(root, file))
    if (!directory.includes('node_modules')) continue
    for (;;) {
      let metadata
      try {
        metadata = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
      } catch {}
      if (metadata?.name) {
        dependencies.set(`${metadata.name}@${metadata.version}`, { directory, metadata })
        break
      }
      const parent = dirname(directory)
      if (parent === directory) throw new Error('Bundled dependency provenance not found')
      directory = parent
    }
  }
  let text =
    '# Bundled plugin dependency notices\n\nGenerated from the esbuild input graph; do not edit license texts.\n'
  for (const [identity, { directory, metadata }] of [...dependencies].sort()) {
    const files = (await readdir(directory))
      .filter((name) => /^(license|licence|copying|notice)(\.|$)/i.test(name))
      .sort()
    if (!files.length) throw new Error(`Bundled dependency license not found: ${identity}`)
    text += `\n## ${identity}\n\nDeclared license: ${metadata.license ?? 'See license text'}\n`
    for (const file of files) text += `\n### ${file}\n\n${await readFile(join(directory, file), 'utf8')}\n`
  }
  await writeFile(join(root, 'THIRD-PARTY-NOTICES.md'), text.replaceAll('\r\n', '\n'))
}
