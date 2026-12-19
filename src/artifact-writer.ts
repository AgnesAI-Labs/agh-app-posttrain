// Fixed program for the session's sandbox. No shell, platform credentials, URLs or
// workspace modules. Only the approved manifest and bounded base64 frames enter stdin.
export const writerSource = String.raw`
import { mkdir, lstat, open, link, unlink, realpath } from 'node:fs/promises'
import { randomUUID, createHash } from 'node:crypto'
import { join, parse, relative, sep } from 'node:path'
let part, handle, file, hash, dir, files, parent, index = 0, done = false

async function cleanup() {
  if (handle) await handle.close().catch(() => {})
  if (part) await unlink(part).catch(() => {})
  part = handle = undefined
}
process.on('SIGTERM', () => process.stdin.destroy())
process.on('SIGINT', () => process.stdin.destroy())

async function checkParent() {
  const now = await lstat(dir)
  if (!now.isDirectory() || now.dev !== parent.dev || now.ino !== parent.ino || await realpath(dir) !== dir)
    throw Error('UNSAFE_DIRECTORY')
}
async function prepare() {
  if (index === files.length) { done = true; return }
  await checkParent()
  file = join(dir, files[index].name)
  try { await lstat(file); throw Error('EXISTS') }
  catch (e) { if (e.code !== 'ENOENT') throw e }
  const tmp = join(dir, '.agh-' + randomUUID() + '.part')
  handle = await open(tmp, 'wx', 0o600)
  part = tmp
  hash = createHash('sha256')
  process.stdout.write('ready\n')
}
async function frame(line) {
  if (!files) {
    const manifest = JSON.parse(Buffer.from(line,'latin1').toString('utf8'))
    dir = manifest.directory
    files = manifest.files
    let ancestor = parse(dir).root
    for (const segment of relative(ancestor,dir).split(sep)) {
      ancestor = join(ancestor, segment)
      try { await lstat(ancestor) }
      catch (e) { if (e.code !== 'ENOENT') throw e; await mkdir(ancestor, {mode:0o700}) }
      if (!(await lstat(ancestor)).isDirectory()) throw Error('UNSAFE_DIRECTORY')
    }
    parent = await lstat(dir)
    return prepare()
  }
  if (line !== '.') {
    const chunk = Buffer.from(line, 'base64')
    hash.update(chunk)
    await handle.writeFile(chunk)
    return
  }
  if (hash.digest('hex') !== files[index].sha256) throw Error('DIGEST_MISMATCH')
  await handle.sync()
  await checkParent()
  const src = await lstat(part), fd = await handle.stat()
  if (!src.isFile() || src.dev !== fd.dev || src.ino !== fd.ino) throw Error('UNSAFE_DIRECTORY')
  // An exclusive link publishes only a complete file, including when another writer races us.
  await link(part, file)
  await cleanup()
  process.stdout.write('saved\n')
  index++
  await prepare()
}
try {
  let pending = ''
  for await (const chunk of process.stdin) {
    const lines = (pending + chunk.toString('latin1')).split('\n')
    pending = lines.pop()
    for (const line of lines) await frame(line)
    if (done) break
  }
  if (!done) throw Error('INTERRUPTED')
} catch (e) {
  const code = e.code === 'EEXIST' ? 'EXISTS' : e.code === 'ENOSPC' ? 'DISK_FULL'
    : ['EXISTS','UNSAFE_DIRECTORY','DIGEST_MISMATCH'].includes(e.message) ? e.message : 'WRITE_FAILED'
  process.stdout.write(code + '\n')
  process.exitCode = 1
} finally {
  await cleanup()
  process.stdin.destroy()
}
`
