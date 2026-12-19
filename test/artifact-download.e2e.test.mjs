import { VERSION } from '../src/providers.ts'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { artifactTools } from '../src/artifact-tools.ts'
import { main } from '../dist/index.js'
import { createPluginTestHost } from '@agnes/host/author-testkit'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
import { loginTool } from '../src/auth/gate.ts'

async function openProcess({ argv, cwd }) {
  assert.equal(argv[0], process.execPath)
  assert.doesNotMatch(argv.join(' '), /synthetic-signature|https:\/\//)
  const child = spawn(argv[0], argv.slice(1), { cwd, stdio: ['pipe', 'pipe', 'inherit'] })
  child.stdin.on('error', () => {})
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => resolve({ code }))
  })
  return {
    exited,
    onOutput(fn) {
      const send = (buf) => fn({ stream: 'stdout', text: buf.toString() })
      child.stdout.on('data', send)
      return () => child.stdout.off('data', send)
    },
    write: (text) =>
      new Promise((resolve, reject) => child.stdin.write(text, (e) => (e ? reject(e) : resolve()))),
    async signal(name) {
      child.kill(name)
    },
    async close() {
      child.kill('SIGKILL')
      await exited
    },
  }
}
async function fixture(t, hook) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'agh-local-artifacts-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const login = { epoch: randomUUID(), scoped: (store) => store, controller: new AbortController() }
  const projectId = randomUUID(),
    jobId = randomUUID()
  const data = [Buffer.from('{"model":"synthetic"}'), Buffer.alloc(8 * 1024 * 1024 + 9, 0xbb)]
  const files = ['config.json', 'adapter.safetensors'].map((name, i) => ({
    name,
    artifact_id: 'file-' + i,
    digest: { algorithm: 'sha256', value: createHash('sha256').update(data[i]).digest('hex') },
  }))
  const signs = []
  const runtime = async () => ({
    auth: {
      require: () => login,
      request: (fn) => fn(login),
      async api(path) {
        signs.push(path)
        const id = path.split('/').at(-1)
        return {
          artifact_id: id,
          download_url: 'https://synthetic.myqcloud.com/' + id + '?synthetic-signature',
          expires_at: new Date(Date.now() + 60000).toISOString(),
        }
      },
    },
    cloud: {
      async membership(id) {
        assert.equal(id, projectId)
      },
    },
    async query(provider, name, args) {
      assert.equal(provider, 'research')
      assert.equal(name, 'list_training_artifacts')
      return { items: [files[args.page - 1]], next_page: args.page === 1 ? 2 : null }
    },
  })
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    const index = Number(url.pathname.at(-1))
    return hook?.(index, options.signal) ?? new Response(data[index])
  }
  const tools = artifactTools(runtime, fetcher).map((tool) => loginTool(tool, runtime))
  const context = {
    signal: new AbortController().signal,
    session: { workspaceRoot: root, key: 'test', lane: 'main' },
    sandbox: { openProcess },
    approval: { requestId: 'test' },
  }
  async function call(action, args, ctx = {}) {
    const tool = tools.find((t) => t.name === 'posttrain_artifact_' + action)
    const result = await tool.execute(
      { ...args, ...(action === 'download' ? { loginEpoch: login.epoch } : {}) },
      { ...context, ...ctx },
    )
    assert.doesNotMatch(JSON.stringify(result), /synthetic-signature|myqcloud/)
    return result.structured
  }
  const prepare = async (directory = '权重', artifactIds = 'all', ctx) =>
    (await call('prepare', { directory, projectId, jobId, artifactIds }, ctx)).approvalInput
  return { call, prepare, data, root, signs, login, files, context, runtime, fetcher, jobId, projectId }
}
test('one approval binds a paginated batch and directory, streams and verifies exact bytes, never replays', async (t) => {
  const { call, prepare, data, root, signs, login, context } = await fixture(t)
  const input = await prepare()
  assert.deepEqual(input.fileNames, ['config.json', 'adapter.safetensors'])
  assert.equal(input.directory, join(root, '权重'))
  await assert.rejects(call('download', input, { approval: undefined }), /APPROVAL_REQUIRED/)
  await assert.rejects(call('download', { ...input, directory: root }), /MISMATCH/)
  await assert.rejects(call('download', { ...input, fileNames: ['config.json'] }), /MISMATCH/)
  await assert.rejects(
    call('download', input, { session: { ...context.session, lane: 'other' } }),
    /NOT_FOUND/,
  )
  assert.deepEqual(signs, [])
  await call('download', input)
  const status = await call('status', { downloadId: input.downloadId, waitMs: 5000 })
  assert.equal(status.state, 'completed', JSON.stringify(status))
  assert.equal(status.bytesTransferred, data[0].length + data[1].length)
  assert.equal(status.verifiedFiles.length, 2)
  for (const [i, file] of status.verifiedFiles.entries())
    assert.ok((await readFile(file.path)).equals(data[i]))
  assert.equal((await call('download', input)).state, 'completed')
  assert.equal(signs.length, 2)
  login.epoch = randomUUID()
  await assert.rejects(call('download', input), /NOT_FOUND/)
})
test('digest mismatch preserves earlier files and cleans incomplete writes', async (t) => {
  const { call, prepare, root } = await fixture(t, (index) => (index === 1 ? new Response('bad') : undefined))
  const input = await prepare('.')
  const result = await call('download', input)
  assert.equal(result.error, 'DIGEST_MISMATCH')
  assert.equal(result.verifiedFiles.length, 1)
  assert.deepEqual(await readdir(root), ['config.json'])
})
test('reject unsafe names, out of scope destinations, symlinks and preexisting files before signing', async (t) => {
  const { call, prepare, root, files, signs } = await fixture(t)
  await assert.rejects(prepare('../escape'), /INVALID_DOWNLOAD/)
  await assert.rejects(prepare(tmpdir()), /OUTSIDE_WORKSPACE/)
  await symlink(root, join(root, 'alias'))
  assert.equal((await call('download', await prepare('alias'))).error, 'UNSAFE_DIRECTORY')
  await writeFile(join(root, 'config.json'), 'original')
  assert.equal((await call('download', await prepare('.'))).error, 'EXISTS')
  assert.equal(await readFile(join(root, 'config.json'), 'utf8'), 'original')
  files[0].name = '../escape'
  await assert.rejects(prepare(), /UNSAFE_ARTIFACT/)
  assert.deepEqual(signs, [])
})
test('session writer survives the call, reports progress, and cancels cleanly', async (t) => {
  const { call, prepare, root } = await fixture(
    t,
    (_, signal) =>
      new Response(
        new ReadableStream({
          start(ctrl) {
            ctrl.enqueue(Buffer.from('data'))
            signal.addEventListener('abort', () => ctrl.error(Error('stopped')), { once: true })
          },
        }),
      ),
  )
  const input = await prepare('.', ['file-1'])
  const job = await call('download', input)
  assert.equal(job.state, 'running')
  assert.equal(job.currentBytes, 4)
  const status = await call('cancel', { downloadId: job.downloadId })
  assert.equal(status.state, 'cancelled')
  assert.deepEqual(await readdir(root), [])
})

test('distribution registers the session tools and writes to an explicitly authorized absolute directory', async (t) => {
  const { root, login, context, runtime, fetcher, jobId, projectId } = await fixture(t)
  const target = await realpath(await mkdtemp(join(tmpdir(), 'agh-destination-')))
  t.after(() => rm(target, { recursive: true, force: true }))
  const skills = createSkillCandidateRegistry({ barrier: { quiesce: async () => {} } })
  const originalFetch = globalThis.fetch
  globalThis.fetch = fetcher
  t.after(() => {
    globalThis.fetch = originalFetch
  })
  await mkdir(join(root, 'store'))
  const host = await createPluginTestHost(main, {
    storeDir: join(root, 'store'),
    services: {
      skills: createSkillCordisService(skills),
      profileRuntime: { register: () => ({ get: runtime }) },
    },
    context: { ...context, session: { ...context.session, fullAccess: true } },
  })
  t.after(() => host.dispose())
  const tool = host.tools.get('posttrain_artifact_download')
  assert.equal(tool.meta.requiresApproval, 'always')
  assert.deepEqual(tool.meta.paths, [{ arg: 'directory', access: 'write' }])
  const prepared = await host.invoke('posttrain_artifact_prepare', {
    projectId,
    jobId,
    directory: target,
    artifactIds: ['file-0'],
  })
  const saved = await host.invoke('posttrain_artifact_download', {
    ...prepared.structured.approvalInput,
    loginEpoch: login.epoch,
  })
  assert.equal(saved.structured.state, 'completed', JSON.stringify(saved))
  assert.equal(await readFile(join(target, 'config.json'), 'utf8'), '{"model":"synthetic"}')
})
test('expired, foreign and mismatched receipts never reach storage or chat', async (t) => {
  const { runtime, context, root, login, projectId, jobId } = await fixture(t)
  const rt = await runtime()
  for (const bad of [
    { download_url: 'https://example.org/secret' },
    { artifact_id: 'other' },
    { expires_at: 'invalid' },
  ]) {
    const run = async () => ({
      ...rt,
      auth: {
        ...rt.auth,
        api: async () => ({
          artifact_id: 'file-0',
          expires_at: new Date(Date.now() + 10000).toISOString(),
          download_url: 'https://test.myqcloud.com/secret',
          ...bad,
        }),
      },
    })
    const [plan, download] = artifactTools(run, async () => assert.fail('invalid URL fetched')).map((tool) =>
      loginTool(tool, run),
    )
    const prepared = await plan.execute(
      { projectId, jobId, directory: '.', artifactIds: ['file-0'] },
      context,
    )
    const out = await download.execute(
      { ...prepared.structured.approvalInput, loginEpoch: login.epoch },
      context,
    )
    assert.equal(out.structured.error, 'SIGNING_FAILED')
    assert.doesNotMatch(JSON.stringify(out), /secret/)
    assert.deepEqual(await readdir(root), [])
  }
})

test('Host admits the whole batch once and a refusal never requests file access', async (t) => {
  const { createAuthorTestkit } = await import('@agnes/host/author-testkit')
  const { defineAgnesPlugin } = await import('@agnes/plugin-runtime')
  for (const verdict of ['rejected', 'allowed-once']) {
    const { runtime, fetcher, projectId, jobId, login, signs } = await fixture(t)
    let approvals = 0
    const plugin = defineAgnesPlugin({
      inject: ['tools'],
      apply(ctx) {
        for (const tool of artifactTools(runtime, fetcher)) {
          // The author sandbox has no interactive process backend. Only supply that port.
          ctx.tools.register(
            loginTool(
              {
                ...tool,
                execute: (args, c) => tool.execute(args, { ...c, sandbox: { ...c.sandbox, openProcess } }),
              },
              runtime,
            ),
          )
        }
      },
    })
    const kit = await createAuthorTestkit({
      plugin,
      version: VERSION,
      capabilities: { exec: ['node'], filesystem: { read: ['workspace/*'], write: ['workspace/*'] } },
      approval: async () => {
        approvals++
        return {
          verdict,
          answeredBy: { id: 'synthetic-reviewer', org: 'local', role: 'owner', deptPath: [], attrs: {} },
        }
      },
    })
    try {
      const session = await kit.openSession()
      const plan = await session.invoke('posttrain_artifact_prepare', {
        projectId,
        jobId,
        directory: '.',
        artifactIds: 'all',
      })
      assert.ok(plan.structured?.approvalInput, JSON.stringify(plan))
      assert.equal(approvals, 0)
      const result = await session.invoke('posttrain_artifact_download', {
        ...plan.structured.approvalInput,
        loginEpoch: login.epoch,
      })
      assert.equal(approvals, 1, JSON.stringify(result))
      await session.assertApproval(verdict)
      if (verdict === 'rejected') {
        await session.assertRefused('posttrain_artifact_download')
        assert.deepEqual(signs, [])
      } else {
        assert.equal(result.structured?.state, 'completed', JSON.stringify(result))
        assert.equal(result.structured.verifiedFiles.length, 2)
        assert.equal(signs.length, 2)
      }
    } finally {
      await kit.dispose()
    }
  }
})

test('download capacity evicts finished history only and preserves active approvals across sessions', async (t) => {
  const { call, prepare, context } = await fixture(t)
  const pending = await prepare(),
    history = []
  for (let i = 0; i < 127; i++) {
    const input = await prepare()
    history.push(input)
    assert.equal(
      (
        await call('download', input, {
          sandbox: {
            openProcess: async () => {
              throw Error('unavailable')
            },
          },
        })
      ).state,
      'failed',
    )
  }
  await prepare('new', 'all', { session: { ...context.session, key: 'other' } })
  const status = (input) => call('status', { downloadId: input.downloadId })
  assert.equal((await status(pending)).state, 'prepared')
  assert.equal((await status(history.at(-1))).state, 'failed')
  await assert.rejects(call('download', history[0]), /DOWNLOAD_NOT_FOUND_OR_EXPIRED/)
  for (let i = 0; i < 126; i++) await prepare()
  await assert.rejects(prepare(), /DOWNLOAD_QUEUE_FULL/)
  assert.equal((await status(pending)).state, 'prepared')
})
