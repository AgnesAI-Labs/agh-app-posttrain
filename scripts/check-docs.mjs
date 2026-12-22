import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')
const manifest = JSON.parse(read('package.json'))
const shipped = manifest.files.filter((file) => file.startsWith('docs/') || file.endsWith('.md'))
const entryPoints = ['README.md', 'docs/README.en.md', 'CHANGELOG.md']

export function checkArchiveDocs(entries) {
  const docs = entries
    .split(/\r?\n/)
    .filter(
      (p) => /^package\/(docs\/|.*\.md$)/i.test(p) && !p.endsWith('/') && !p.startsWith('package/skills/'),
    )
    .map((p) => p.slice('package/'.length))
  assert.deepEqual(docs.sort(), [...shipped].sort(), 'Unexpected or missing documentation in archive')
}

function checkDocs() {
  assert.ok(!manifest.files.includes('docs'), 'List each distributed document in package.json')
  for (const file of shipped) {
    assert.match(
      file,
      /^(?:README|CHANGELOG|THIRD-PARTY-NOTICES|docs\/(?:README\.en|plugin(?:\.en)?|guide\/[a-z.-]+))\.md$/,
    )
    assert.ok(statSync(join(root, file)).isFile())
  }
  const { en, 'zh-CN': zh } = manifest.agnesDocs
  assert.notEqual(en, zh, 'Each locale needs its own plugin page')
  for (const file of [...entryPoints, en, zh])
    assert.ok(shipped.includes(file), 'Missing packaged page ' + file)
  for (const file of [en, zh]) {
    assert.ok(statSync(join(root, file)).size <= 65_536, file)
    assert.match(read(file), /^# .+\n\n[^#\[\s]/, 'Plugin help needs a visible introduction: ' + file)
  }
  const pages = [
    'README.md',
    'CHANGELOG.md',
    ...readdirSync(join(root, 'docs'), { recursive: true })
      .filter((path) => path.endsWith('.md'))
      .map((path) => 'docs/' + path.replaceAll('\\', '/')),
  ]
  for (const file of pages) {
    if (file.startsWith('docs/guide/')) {
      const pair = file.endsWith('.en.md') ? file.replace('.en.md', '.md') : file.replace('.md', '.en.md')
      assert.ok(shipped.includes(file) && shipped.includes(pair), 'Missing bilingual guide: ' + file)
    }
    const body = read(file).replace(/^```[^\n]*\n[\s\S]*?^```/gm, '')
    assert.equal(body.match(/^# .+/gm)?.length, 1, 'Expected one page title in ' + file)
    for (const [, href] of body.matchAll(/(?:\]\(|^\[[^\]]+\]:\s*)([^\s)]+)/gm)) {
      const development = 'https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/'
      if (href.startsWith(development))
        assert.ok(pages.includes('docs/development/' + href.slice(development.length)), href)
      if (/^(?:https:\/\/|mailto:)/.test(href)) continue
      const [path, fragment] = decodeURIComponent(href).split('#')
      const target = path ? posix.join(posix.dirname(file), path) : file
      const message = file + ' -> ' + href
      assert.ok(
        !target.startsWith('../') &&
          !path.startsWith('/') &&
          statSync(join(root, target), { throwIfNoEntry: false })?.isFile(),
        message,
      )
      if (shipped.includes(file))
        assert.ok(manifest.files.includes(target), 'Link outside archive: ' + message)
      if (fragment) {
        const headings = [...read(target).matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
          title
            .toLowerCase()
            .replace(/[^\p{L}\p{N} _-]/gu, '')
            .replaceAll(' ', '-'),
        )
        assert.ok(headings.includes(fragment), message)
      }
    }
  }
  console.log('Checked local links in %d pages and both plugin locales.', pages.length)
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) checkDocs()
