import { apiClient, pathFor, prepare } from '../src/api/client.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mcpRoutes } from '../src/adapters/mcp-routes.ts'
import { mcpArguments } from '../src/adapters/public-mcp.ts'
import { workbenchRest } from '../src/adapters/workbench-rest.ts'
import { PUBLIC_API } from '../src/providers.ts'
import { projectReadTool } from '../src/project-tools.ts'
import { invoke } from '../src/queries/project.ts'
import { startTrainingRuntime } from '../src/training/runtime.ts'
import { LoginSession } from '../src/auth/session.ts'
import { loginServices } from '../src/auth/services.ts'
import { loginService, loginTool } from '../src/auth/gate.ts'
import { assistanceServices } from '../src/assist/entry.ts'
import { consoleServices, consoleActor } from '../src/operations/console.ts'
import { createPublicKey, publicEncrypt, randomBytes, createCipheriv, constants } from 'node:crypto'
import { RequestError } from '../src/training/http.ts'

const json = (data) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
const memory = () => {
  const data = new Map()
  return {
    data,
    get: (k) => data.get(k),
    set: (k, v) => data.set(k, structuredClone(v)),
    delete: (k) => data.delete(k),
    transaction: (f) => f(),
    scan: ({ prefix }) => ({
      rows: [...data].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value })),
    }),
  }
}
function seal(auth, token, owner = 'human') {
  const { challengeId, publicKey } = auth.challenge(owner),
    key = randomBytes(32),
    iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(challengeId))
  const data = Buffer.concat([cipher.update(token), cipher.final(), cipher.getAuthTag()])
  return {
    challengeId,
    key: publicEncrypt(
      {
        key: createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }),
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      key,
    ).toString('base64'),
    iv: iv.toString('base64'),
    data: data.toString('base64'),
  }
}
function setup(options = {}) {
  const store = options.store ?? memory(),
    calls = [],
    closed = []
  const connect = (token, signal) => ({
    rest(path) {
      return this.api(path)
    },
    async api(path) {
      calls.push({ token, path, signal })
      signal.throwIfAborted()
      if (options.failure) throw options.failure
      if (options.models && path.endsWith('/models?page=1')) return { items: options.models, next_page: null }
      return { subject: options.subject ?? 'a'.repeat(64) }
    },
    async close() {
      closed.push(token)
    },
    status() {
      return { connection: 'connected' }
    },
  })
  return {
    auth: new LoginSession(store, new AbortController().signal, connect),
    store,
    calls,
    closed,
    options,
  }
}
test('Token login is memory-only; logout revokes requests and no plaintext Token enters durable state', async () => {
  const x = setup()
  const token = 'synthetic.' + 'x'.repeat(900)
  await assert.rejects(x.auth.api('/v1/projects'), (e) => e.code === 'POSTTRAIN_LOGIN_REQUIRED')
  assert.equal(x.calls.length, 0)
  const encrypted = seal(x.auth, token)
  assert.ok(!JSON.stringify(encrypted).includes(token))
  await x.auth.login('human', encrypted)
  assert.equal(x.auth.status().authenticated, true)
  assert.equal(x.auth.status().persistence, 'memory')
  assert.equal(x.auth.status().instruction, undefined)
  assert.ok(
    !JSON.stringify([...x.store.data])
      .concat(JSON.stringify(x.auth.status()))
      .includes(token),
  )
  assert.deepEqual(
    x.calls.map((c) => c.path),
    ['/v1/me'],
  )
  await assert.rejects(x.auth.login('human', encrypted), /LOGIN_FORM_EXPIRED/)
  const active = x.auth.require()
  await x.auth.logout()
  assert.equal(active.controller.signal.aborted, true)
  await assert.rejects(x.auth.api('/v1/projects'), (e) => e.code === 'POSTTRAIN_LOGIN_REQUIRED')
  await x.auth.close()
})
test('service restart requires login despite legacy remember metadata; status reads preserve the live login', async () => {
  const x = setup()
  await x.auth.login('human', seal(x.auth, 'synthetic.previous'))
  const context = { source: 'client-web', actor: { id: 'human', org: 'local', role: 'user' } }
  let reads = 0
  const inbox = assistanceServices(async () => ({
    auth: x.auth,
    assist: {
      all(owner) {
        assert.equal(owner, consoleActor(context))
        reads++
        return [
          { id: 'only-unread', unread: true },
          { id: 'already-read', unread: false },
          { id: 'pending-start', launchPending: true, launchProtocol: 'system-v1' },
        ]
      },
    },
  })).find((s) => s.name === 'posttrain.assist.inbox')
  assert.deepEqual(await inbox.handler({}, context), {
    state: 'authenticated',
    items: [{ id: 'pending-start', launchPending: true, launchProtocol: 'system-v1' }],
  })
  const epoch = x.auth.status().epoch
  assert.equal(x.auth.status().authenticated, true)
  await x.auth.logout()
  for (let i = 0; i < 3; i++)
    assert.deepEqual(await inbox.handler({}, context), { state: 'logged-out', items: [] })
  assert.equal(reads, 1, 'Logged-out polling never reads assistance task facts')
  await assert.rejects(
    inbox.handler({}, { ...context, actor: { ...context.actor, role: 'agent' } }),
    /ACCESS_DENIED/,
  )
  await assert.rejects(inbox.handler({}, { ...context, source: 'unreviewed-client' }), /ACCESS_DENIED/)
  await x.auth.login('human', seal(x.auth, 'synthetic.previous'))
  assert.equal(
    (await inbox.handler({}, context)).items[0].id,
    'pending-start',
    'A fresh login resumes only unfinished startup commands',
  )
  assert.equal(reads, 2)
  await x.auth.close()
  await assert.rejects(x.auth.api('/v1/projects'))
  x.store.set('login:remember', true)
  x.store.set('login:installation', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
  const restarted = setup({ store: x.store })
  assert.equal(restarted.auth.status().authenticated, false)
  assert.equal(restarted.calls.length, 0)
  assert.equal(x.store.get('login:remember'), undefined)
  assert.equal(x.store.get('login:installation'), undefined)
  await assert.rejects(restarted.auth.api('/v1/projects'), (e) => e.code === 'POSTTRAIN_LOGIN_REQUIRED')
  await restarted.auth.login('human', seal(restarted.auth, 'synthetic.fresh'))
  assert.notEqual(restarted.auth.status().epoch, epoch)
  await restarted.auth.close()
})
test('account history revalidates exact identities, fences stale choices and forgets credentials without erasing data', async () => {
  const x = setup(),
    auth = x.auth,
    owner = 'human'
  const list = () => auth.accounts(owner),
    revision = () => list().revision
  const first = 'a'.repeat(64),
    second = 'a'.repeat(9) + 'b'.repeat(51) + 'aaaa'
  await auth.login(owner, seal(auth, 'synthetic.one'), { revision: revision(), quick: true, alias: 'Alpha' })
  const a = list().items[0].id,
    stale = revision()
  auth.require().scoped(x.store).set('private', 'A')
  x.options.subject = second
  await auth.login(owner, seal(auth, 'synthetic.two'), { revision: revision(), quick: true })
  assert.equal(auth.require().scoped(x.store).get('private'), undefined)
  const epoch = auth.require().epoch,
    b = list().items[0].id
  assert.deepEqual(
    list().items.map((r) => r.state),
    ['current', 'quick'],
  )
  assert.equal(list().items[0].maskedId, list().items[1].maskedId)
  assert.deepEqual(auth.accounts('other').items, [])
  const cached = (accountId = a) => ({ accountId, revision: revision(), useCached: true })
  await assert.rejects(auth.login('other', undefined, cached()), /ACCOUNT_HISTORY_CHANGED/)
  await assert.rejects(
    auth.login(owner, undefined, { ...cached(), revision: stale }),
    /ACCOUNT_HISTORY_CHANGED/,
  )
  await assert.rejects(
    auth.login(owner, seal(auth, 'synthetic.mismatch'), { revision: revision(), accountId: a }),
    /ACCOUNT_MISMATCH/,
  )
  await assert.rejects(auth.login(owner, seal(auth, 'synthetic.two'), cached()), /LOGIN_FORM_EXPIRED/)
  await assert.rejects(
    auth.editAccount(owner, { action: 'remove', accountId: b, revision: revision() }),
    /ACCOUNT_CURRENT/,
  )
  await assert.rejects(
    auth.editAccount(owner, { action: 'rename', accountId: a, revision: revision(), alias: 'synthetic.one' }),
    /ACCOUNT_ALIAS_INVALID/,
  )
  x.options.failure = new RequestError('MCP_HTTP_ERROR', 'rejected', 403)
  await assert.rejects(auth.login(owner, undefined, cached()))
  assert.equal(auth.require().epoch, epoch)
  assert.equal(list().items[1].state, 'quick')
  x.options.subject = first
  x.options.failure = undefined
  const previous = auth.require(),
    late = Promise.withResolvers()
  const oldRequest = auth.request(async () => {
    await late.promise
    throw new RequestError('MCP_HTTP_ERROR', 'rejected', 401)
  })
  await auth.login(owner, undefined, cached())
  late.resolve()
  await assert.rejects(oldRequest)
  assert.equal(x.calls.at(-1).token, 'synthetic.one')
  assert.equal(x.calls.at(-1).path, '/v1/me')
  assert.equal(auth.require().scoped(x.store).get('private'), 'A')
  assert.equal(previous.controller.signal.aborted, true)
  await assert.rejects(auth.logout(epoch), /ACCOUNT_HISTORY_CHANGED/)
  x.options.failure = new RequestError('MCP_HTTP_ERROR', 'rejected', 401)
  await assert.rejects(auth.login(owner, undefined, cached(b)), /ACCOUNT_TOKEN_EXPIRED/)
  assert.deepEqual(
    list().items.map((r) => r.state),
    ['current', 'verify'],
  )
  await auth.editAccount(owner, { action: 'rename', accountId: a, revision: revision(), alias: 'Personal' })
  assert.equal(list().items[0].alias, 'Personal')
  await auth.logout()
  assert.deepEqual(
    list().items.map((r) => r.state),
    ['verify', 'verify'],
  )
  await assert.rejects(auth.login(owner, undefined, cached()), /ACCOUNT_TOKEN_EXPIRED/)
  x.options.failure = undefined
  await auth.login(owner, seal(auth, 'synthetic.new'), { revision: revision(), accountId: a, quick: true })
  assert.equal(list().items.length, 2)
  x.options.subject = second
  await auth.login(owner, seal(auth, 'synthetic.other'))
  await auth.editAccount(owner, { action: 'remove', accountId: a, revision: revision() })
  await assert.rejects(auth.login(owner, undefined, cached()), /ACCOUNT_HISTORY_CHANGED/)
  x.options.subject = first
  await auth.login(owner, seal(auth, 'synthetic.final'), { revision: revision(), quick: true })
  assert.equal(auth.require().scoped(x.store).get('private'), 'A')
  assert.doesNotMatch(JSON.stringify(list()), /synthetic\.|a{64}/)
  assert.doesNotMatch(JSON.stringify([...x.store.data]), /synthetic\./)
  await auth.close()
  const restarted = setup({ store: x.store })
  assert.deepEqual(
    restarted.auth.accounts(owner).items.map((r) => r.state),
    ['verify', 'verify'],
  )
  await restarted.auth.close()
})
test('history is bounded, default switching drops the old token and storage failure leaves a verified login', async () => {
  const x = setup(),
    auth = x.auth,
    list = () => auth.accounts('human')
  for (let i = 0; i < 11; i++) {
    x.options.subject = i.toString(16).repeat(64)
    await auth.login('human', seal(auth, 'synthetic.' + i), { revision: list().revision, quick: true })
  }
  assert.equal(list().items.length, 10)
  assert.equal(
    list().items.some((r) => r.maskedId.startsWith('0000')),
    false,
  )
  await auth.login('human', seal(auth, 'rotated'))
  x.options.subject = 'b'.repeat(64)
  await auth.login('human', seal(auth, 'another'))
  assert.equal(list().items[1].state, 'verify')
  x.store.set = () => {
    throw Error('UNAVAILABLE')
  }
  await auth.login('human', seal(auth, 'last'))
  assert.ok(auth.status().authenticated && auth.status().message)
  assert.equal(
    list().items.some((r) => r.state === 'quick'),
    false,
  )
  await auth.close()
})
test('login rejects invalid identities and cross-owner ciphertext, isolates accounts and restores their workspaces', async () => {
  const x = setup()
  await assert.rejects(x.auth.login('other', seal(x.auth, 'synthetic.secret')), /LOGIN_FORM_EXPIRED/)
  x.options.failure = new RequestError('MCP_HTTP_ERROR', 'rejected', 401)
  await assert.rejects(x.auth.login('human', seal(x.auth, 'synthetic.secret')))
  assert.equal(x.auth.status().authenticated, false)
  const original = 'a'.repeat(64)
  x.store.set('login:subject', original)
  x.store.set('execution:old', { id: 'old' })
  const ctx = {
    store: x.store,
    source: 'client-web',
    actor: { id: 'human', org: 'local', role: 'user' },
    signal: new AbortController().signal,
  }
  const runtime = async () => ({ auth: x.auth })
  const [list, open] = consoleServices().map((def) => loginService(def, runtime))
  const workspace = async () =>
    (await open.handler({}, { ...ctx, admission: { prepared: await open.prepare({}, ctx) } })).workspace.id
  const facts = loginTool(
    {
      name: 'local',
      async execute({ save }, c) {
        if (save) c.store.set('execution:shared', { id: save })
        return c.store.scan({ prefix: 'execution:', limit: 128 }).rows.map((row) => row.value.id)
      },
    },
    runtime,
  )
  x.options.failure = undefined
  await x.auth.login('human', seal(x.auth, 'synthetic.secret'))
  const a = await workspace(),
    previous = x.auth.require()
  assert.deepEqual(await facts.execute({ save: 'A' }, ctx), ['old', 'A'])
  x.options.failure = new RequestError('MCP_HTTP_ERROR', 'rejected', 401)
  await assert.rejects(x.auth.login('human', seal(x.auth, 'invalid')))
  assert.equal(x.auth.require().epoch, previous.epoch)
  const late = Promise.withResolvers()
  const request = x.auth.request(async () => {
    await late.promise
    return x.auth.api('/v1/projects')
  })
  const prepared = await open.prepare({}, ctx)
  x.options.failure = undefined
  x.options.subject = 'b'.repeat(64)
  await x.auth.login('human', seal(x.auth, 'different.account'))
  late.resolve()
  await assert.rejects(request, (e) => e.code === 'POSTTRAIN_LOGIN_CHANGED')
  assert.ok(!x.calls.some((call) => call.path === '/v1/projects'))
  assert.equal(previous.controller.signal.aborted, true)
  await assert.rejects(open.handler({}, { ...ctx, admission: { prepared } }), /POSTTRAIN_LOGIN_CHANGED/)
  assert.deepEqual((await list.handler({}, ctx)).workspaces, [])
  assert.deepEqual(await facts.execute({}, ctx), [])
  assert.deepEqual(await facts.execute({ save: 'B' }, ctx), ['B'])
  const b = await workspace()
  assert.notEqual(b, a)
  await x.auth.logout()
  x.options.subject = original
  await x.auth.login('human', seal(x.auth, 'rotated'))
  assert.equal(await workspace(), a)
  assert.deepEqual(await facts.execute({}, ctx), ['old', 'A'])
  const restored = setup({ store: x.store, subject: 'b'.repeat(64) })
  await restored.auth.login('human', seal(restored.auth, 'rotated.b'))
  const spaces = await loginService(consoleServices()[0], async () => ({ auth: restored.auth })).handler(
    {},
    ctx,
  )
  assert.deepEqual(
    spaces.workspaces.map((row) => row.id),
    [b],
  )
  await restored.auth.close()
  await x.auth.close()
})
test('switch retires workers, stale writes and watches, then restores only the verified account', async (t) => {
  const store = memory(),
    signal = new AbortController().signal,
    calls = []
  store.set('execution:orphan', { id: 'orphan' })
  let shutdown
  const rt = await startTrainingRuntime(
    {
      store,
      signal,
      assertCurrent() {},
      ready() {},
      wakes: {},
      onShutdown(fn) {
        shutdown = fn
      },
    },
    (token) => ({
      rest(path) {
        return this.api(path)
      },
      async api(path) {
        calls.push([token, path])
        return { subject: token[0].repeat(64) }
      },
      async close() {},
    }),
  )
  t.after(() => shutdown())
  const login = (token) => rt.auth.login('human', seal(rt.auth, token))
  const c = { session: { key: 'same-chat', lane: 'main' } }
  const target = {
    kind: 'training',
    projectId: '11111111-1111-4111-8111-111111111111',
    taskId: '22222222-2222-4222-8222-222222222222',
  }
  await login('a.first')
  assert.deepEqual(rt.training.list(), [], 'Unbound legacy history is not claimed at first login')
  const old = rt.uiStore,
    engine = rt.training,
    monitor = rt.monitor
  const { watchId } = await monitor.watchAccepted(
    c,
    { bind: async () => ({ bindingId: 'local' }) },
    signal,
    target,
    { phase: 'queued', terminal: false },
    'en',
  )
  old.set('execution:shared', { id: 'first', scope: 'chat', kind: 'training', phase: 'prepared' })
  old.set('ui-ticket:pending', { id: 'first' })
  const receipt = rt.auth.receipts.capture('chat', rt.auth.require().epoch, 'project-create', {
    projectToken: { token: 'private' },
  })
  assert.ok(receipt.receiptRef)
  await login('b.second')
  assert.throws(() => old.set('execution:late', {}))
  assert.throws(() => engine.api('/v1/me'))
  assert.throws(() => rt.monitor.current(c, watchId), /ASSIST_ACCESS_DENIED/)
  assert.throws(
    () => rt.auth.receipts.reveal('chat', rt.auth.require().epoch, receipt.receiptRef, ''),
    /RECEIPT_EXPIRED_OR_DENIED/,
  )
  assert.deepEqual(rt.training.list(), [])
  assert.equal(rt.uiStore.get('ui-ticket:pending'), undefined)
  rt.uiStore.set('execution:shared', { id: 'second', scope: 'chat', kind: 'training', phase: 'prepared' })
  await monitor.tick()
  assert.deepEqual(calls, [
    ['a.first', '/v1/me'],
    ['b.second', '/v1/me'],
  ])
  await login('a.rotated')
  assert.equal(rt.monitor.current(c, watchId).state, 'tracking')
  assert.deepEqual(
    rt.training.list().map((r) => r.id),
    ['first'],
  )
  assert.throws(() => rt.uiStore.scan({ prefix: '', limit: 1 }), /INVALID_ACCOUNT_KEY/)
})
test('expired tokens revoke login; project permission failures do not log a valid account out', async () => {
  const x = setup()
  await x.auth.login('human', seal(x.auth, 'synthetic.secret'))
  const runtime = async () => ({
    auth: x.auth,
    query: (provider, name, args, signal) =>
      invoke(provider, name, args, (path, readSignal) => x.auth.api(path, { signal: readSignal }), signal),
  })
  const read = loginTool(projectReadTool(runtime), runtime)
  const query = () =>
    read.execute(
      { query: 'list_project_models', args: { projectId: '12345678-1234-4123-a123-123456789abc' } },
      { signal: new AbortController().signal },
    )
  x.options.models = [{ id: 'synthetic-model', name: 'Example' }]
  assert.deepEqual((await query()).structured.items, x.options.models)
  for (const [code, status] of [
    ['UPSTREAM_UNREACHABLE', undefined],
    ['MCP_READ_UNAVAILABLE', 503],
    ['FORBIDDEN', 403],
  ]) {
    x.options.failure = new RequestError(code, 'rejected', status, { private: 'synthetic.secret' })
    const result = await query()
    assert.equal(result.isError, true)
    assert.equal(result.structured.code, code)
    assert.equal(result.structured.status, status)
    assert.equal(result.structured.login.authenticated, true)
    assert.doesNotMatch(JSON.stringify(result), /synthetic.secret|请.*登录/)
    assert.equal(x.auth.status().authenticated, true)
  }
  x.options.failure = new RequestError('UNAUTHORIZED', 'rejected', 401)
  const expired = await query()
  assert.equal(expired.structured.status, 401)
  assert.equal(expired.structured.login.authenticated, false)
  assert.equal(x.auth.status().authenticated, false)
  assert.equal(x.auth.status().state, 'logged-out')
  assert.equal(x.auth.status().busy, false)
  assert.equal((await query()).structured.code, 'POSTTRAIN_LOGIN_REQUIRED')
  x.options.failure = undefined
  await x.auth.login('human', seal(x.auth, 'synthetic.renewed'))
  assert.equal(x.auth.status().authenticated, true)
  await x.auth.close()
})
test('all business surfaces refuse logged-out calls and native effects cannot survive a login change', async () => {
  const x = setup(),
    runtime = async () => ({ auth: x.auth }),
    context = { signal: new AbortController().signal }
  let executed = 0
  const tool = loginTool(
    {
      name: 'synthetic',
      execute: async () => {
        executed++
        return { content: [] }
      },
    },
    runtime,
  )
  assert.equal((await tool.execute({}, context)).structured.code, 'POSTTRAIN_LOGIN_REQUIRED')
  assert.equal(executed, 0)
  const definition = {
    name: 'synthetic.effect',
    kind: 'effect',
    scope: 'profile',
    async prepare(input) {
      return { input, presentation: { title: 'Synthetic' }, resourceRevision: 'original' }
    },
    async handler(_input, c) {
      assert.equal(c.admission.prepared.resourceRevision, 'original')
      executed++
      return { ok: true }
    },
  }
  const service = loginService(definition, runtime)
  await assert.rejects(service.prepare({}, context), (e) => e.code === 'POSTTRAIN_LOGIN_REQUIRED')
  await x.auth.login('human', seal(x.auth, 'synthetic.secret'))
  const prepared = await service.prepare({}, context)
  await x.auth.logout()
  await x.auth.login('human', seal(x.auth, 'synthetic.secret'))
  await assert.rejects(
    service.handler({}, { ...context, admission: { prepared } }),
    /POSTTRAIN_LOGIN_CHANGED/,
  )
  assert.equal(executed, 0)
  const fresh = await service.prepare({}, context)
  assert.deepEqual(await service.handler({}, { ...context, admission: { prepared: fresh } }), { ok: true })
  let sessionWrites = 0
  const session = loginService(
    {
      name: 'session.effect',
      scope: 'session',
      kind: 'effect',
      inputSchema: { type: 'object', properties: {} },
      async handler(input) {
        assert.equal(input.loginEpoch, undefined)
        sessionWrites++
        return { ok: true }
      },
    },
    runtime,
  )
  const outward = loginTool(
    {
      name: 'outward',
      description: 'Synthetic approved write',
      parameters: { type: 'object', properties: {} },
      meta: { requiresApproval: 'always' },
      async execute(input, c) {
        assert.equal(input.loginEpoch, undefined)
        assert.ok(c.approval)
        return { content: [] }
      },
    },
    runtime,
  )
  const oldEpoch = x.auth.require().epoch
  await session.handler({ loginEpoch: oldEpoch }, context)
  await outward.execute({ loginEpoch: oldEpoch }, { ...context, approval: { requestId: 'synthetic' } })
  await x.auth.logout()
  await x.auth.login('human', seal(x.auth, 'synthetic.secret'))
  await assert.rejects(session.handler({ loginEpoch: oldEpoch }, context), /POSTTRAIN_LOGIN_CHANGED/)
  await assert.rejects(
    outward.execute({ loginEpoch: oldEpoch }, { ...context, approval: { requestId: 'synthetic' } }),
    /POSTTRAIN_LOGIN_CHANGED/,
  )
  assert.equal(sessionWrites, 1)
  await assert.rejects(session.handler({}, context), /POSTTRAIN_LOGIN_CHANGED/)
  const services = loginServices(runtime),
    human = { ...context, source: 'client-web', actor: { id: 'h', org: 'o', role: 'user' }, admission: {} }
  for (const def of services.filter((s) => s.name.startsWith('posttrain.auth.'))) {
    for (const role of ['agent', 'extension'])
      await assert.rejects(
        def.handler({}, { ...human, actor: { ...human.actor, role } }),
        /LOGIN_OWNER_REQUIRED/,
      )
  }
  await assert.rejects(
    services[1].handler({}, { ...human, source: 'tool', actor: { ...human.actor, role: 'agent' } }),
    /LOGIN_OWNER_REQUIRED/,
  )
  await x.auth.close()
})
// Real SDK client/Streamable HTTP wire contract; the fake fetch never reaches a network.
function mcpWire(options = {}) {
  const calls = [],
    requests = []
  let tool = {
    name: 'agh.readApiSubject',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  }
  const fetcher = async (url, init) => {
    assert.equal(String(url), PUBLIC_API.baseUrl + '/v1/mcp')
    assert.equal(init.redirect, 'error')
    requests.push({ method: init.method, token: new Headers(init.headers).get('authorization') })
    if (init.method === 'GET') return new Response(null, { status: 405 })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    const request = JSON.parse(init.body)
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 })
    const wrap = (value) => json({ jsonrpc: '2.0', id: request.id, result: value })
    if (request.method === 'initialize' && options.handshakeHttp)
      return new Response('PRIVATE_TOKEN', { status: options.handshakeHttp })
    if (request.method === 'initialize')
      return wrap({
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'synthetic-platform', version: '1.4.19' },
      })
    if (request.method === 'tools/list') return wrap({ tools: [tool] })
    assert.equal(request.method, 'tools/call')
    calls.push(request.params)
    if (options.http) return new Response('PRIVATE_TOKEN must never escape', { status: options.http })
    if (options.rpc)
      return json({ jsonrpc: '2.0', id: request.id, error: { code: options.rpc, message: 'PRIVATE_TOKEN' } })
    const payload = options.payload ?? { status: 200, data: { subject: 'a'.repeat(64) } }
    return wrap(
      options.legacy
        ? { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: options.isError ?? false }
        : { structuredContent: payload, content: [], isError: options.isError ?? false },
    )
  }
  return {
    fetcher,
    calls,
    requests,
    setTool(value) {
      tool = value
    },
  }
}
test('public MCP handshakes, discovers tools and unwraps new/old business envelopes without local servers', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  for (const legacy of [false, true]) {
    const wire = mcpWire({ legacy })
    let token = 'synthetic-first'
    const client = createPublicMcp(() => token, new AbortController().signal, wire.fetcher)
    try {
      assert.equal(client.status().connection, 'not-checked')
      assert.equal((await client.api('/v1/me')).subject, 'a'.repeat(64))
      token = 'synthetic-rotated'
      await client.api('/v1/me')
      assert.equal(client.status().catalogSize, 1)
      assert.equal(wire.calls.length, 2)
      assert.deepEqual(wire.calls[0], { name: 'agh.readApiSubject', arguments: {} })
      assert.equal(wire.requests.at(-1).token, 'Bearer synthetic-rotated')
      await assert.rejects(client.api('https://other.invalid'), /NOT_SUPPORTED/)
      assert.equal(wire.calls.length, 2)
      assert.doesNotMatch(JSON.stringify(client.status()), /synthetic-first|synthetic-rotated/)
    } finally {
      await client.close()
    }
    await assert.rejects(client.api('/v1/me'), /CLOSED/)
  }
})
test('public MCP distinguishes business HTTP status, protocol rejection and ambiguous writes; 204 needs no JSON', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  for (const opts of [
    {
      payload: { status: 400, data: { code: 'invalid_dataset', detail: 'PRIVATE_TOKEN' } },
      isError: true,
      expected: 'rejected',
      status: 400,
    },
    { http: 503, expected: 'unknown', status: 503 },
    { http: 401, expected: 'rejected', status: 401 },
    {
      payload: { status: 503, data: { code: 'upstream_unavailable' } },
      isError: true,
      expected: 'unknown',
      status: 503,
    },
    { rpc: -32602, expected: 'rejected' },
    { payload: { data: {} }, expected: 'unknown' },
  ]) {
    const wire = mcpWire(opts)
    wire.setTool({
      name: 'agh.createProjectDatasetUpload',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'object' },
          body: { type: 'object' },
          idempotencyKey: { type: 'string' },
        },
        required: ['path', 'body', 'idempotencyKey'],
        additionalProperties: false,
      },
    })
    const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
    try {
      await assert.rejects(
        client.api('/v1/projects/11111111-1111-4111-8111-111111111111/dataset-uploads', {
          method: 'POST',
          key: 'same-key',
          body: { name: 'test.jsonl', size: 1, sha256: 'a'.repeat(64), format: 'benchmark-cases-v1' },
        }),
        (error) => {
          assert.equal(error.outcome, opts.expected)
          if (opts.status) assert.equal(error.status, opts.status)
          assert.doesNotMatch(error.message, /PRIVATE_TOKEN/)
          return true
        },
      )
    } finally {
      await client.close()
    }
  }
  const wire = mcpWire({ payload: { status: 204, traceId: 'a'.repeat(32), requestId: 'synthetic-request' } })
  wire.setTool({
    name: 'agh.cancelEvaluationInProject',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'object' } },
      required: ['path'],
      additionalProperties: false,
    },
  })
  const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
  try {
    assert.deepEqual(
      await client.api(
        '/v1/projects/11111111-1111-4111-8111-111111111111/benchmark/v1/eval-jobs/22222222-2222-4222-8222-222222222222/cancel',
        { method: 'POST' },
      ),
      { acknowledged: true, requestTrace: { traceId: 'a'.repeat(32), requestId: 'synthetic-request' } },
    )
  } finally {
    await client.close()
  }
})
test('public MCP validates discovered inputs before dispatch and preserves frozen keys/bodies on repeated calls', async () => {
  const { createPublicMcp, mcpArguments } = await import('../src/adapters/public-mcp.ts')
  const wire = mcpWire({ payload: { status: 201, data: { upload_id: 'synthetic' } } })
  wire.setTool({
    name: 'agh.createProjectDatasetUpload',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'object' },
        body: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
        idempotencyKey: { type: 'string' },
      },
      required: ['path', 'body', 'idempotencyKey'],
      additionalProperties: false,
    },
  })
  const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
  const path = '/v1/projects/11111111-1111-4111-8111-111111111111/dataset-uploads'
  try {
    await assert.rejects(
      client.api(path, {
        method: 'POST',
        key: 'same-key',
        body: { name: 'file.jsonl', purpose: 'evaluation' },
      }),
      /MCP_ARGUMENTS_INVALID/,
    )
    assert.equal(wire.calls.length, 0)
    for (let i = 0; i < 2; i++)
      await client.api(path, { method: 'POST', key: 'same-key', body: { name: 'file.jsonl' } })
    assert.deepEqual(wire.calls[0], wire.calls[1])
    await assert.rejects(
      client.api('/projects/11111111-1111-4111-8111-111111111111/training/v1/model-inspections', {
        method: 'POST',
      }),
      /NOT_SUPPORTED/,
    )
    const events = await mcpArguments(
      '/v1/projects/11111111-1111-4111-8111-111111111111/failure-events?traceId=' +
        'a'.repeat(32) +
        '&cursor=2&limit=10',
    )
    assert.equal(events.name, 'agh.listProjectFailureEvents')
    assert.equal(events.write, false)
    assert.deepEqual(events.args.query, { traceId: 'a'.repeat(32), cursor: 2, limit: 10 })
    const bases = await mcpArguments('/v1/base-models?page=1&availability=deployable')
    assert.equal(bases.args.query.availability, 'deployable')
    const form = new FormData()
    form.append('file', new Blob(['one']), 'one.jsonl')
    form.append('format', 'benchmark-cases-v1')
    const args = await mcpArguments('/v1/projects/11111111-1111-4111-8111-111111111111/datasets', {
      method: 'POST',
      form,
    })
    assert.deepEqual(args.args.body, {
      fileName: 'one.jsonl',
      fileBase64: 'b25l',
      format: 'benchmark-cases-v1',
    })
    const large = new FormData()
    large.append('file', new Blob([new Uint8Array(512 * 1024 + 1)]), 'big.jsonl')
    await assert.rejects(
      mcpArguments('/v1/projects/11111111-1111-4111-8111-111111111111/datasets', {
        method: 'POST',
        form: large,
      }),
      /512_KIB/,
    )
  } finally {
    await client.close()
  }
})

test('a failed handshake certifies no business dispatch and can reconnect without changing the frozen request', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  const options = { handshakeHttp: 503, payload: { status: 201, data: { upload_id: 'synthetic' } } },
    wire = mcpWire(options)
  wire.setTool({
    name: 'agh.createProjectDatasetUpload',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'object' }, body: { type: 'object' }, idempotencyKey: { type: 'string' } },
      additionalProperties: false,
    },
    outputSchema: { type: 'object', required: ['not-an-envelope'] },
  })
  const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
  try {
    const path = '/v1/projects/11111111-1111-4111-8111-111111111111/dataset-uploads',
      init = { method: 'POST', key: 'same-key', body: { name: 'one.jsonl' } }
    await assert.rejects(
      client.api(path, init),
      (error) => error.outcome === 'rejected' && error.status === 503,
    )
    assert.equal(wire.calls.length, 0)
    options.handshakeHttp = undefined
    // A local SDK output-schema diagnostic must not be interpreted as a remote JSON-RPC refusal.
    assert.deepEqual(await client.api(path, init), { upload_id: 'synthetic' })
    assert.equal(wire.calls[0].arguments.idempotencyKey, 'same-key')
  } finally {
    await client.close()
  }
})

test('closing a profile aborts a pending public MCP handshake without dispatching a tool', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  let entered
  const ready = new Promise((resolve) => {
    entered = resolve
  })
  const client = createPublicMcp(
    () => 'synthetic',
    new AbortController().signal,
    async (_url, init) => {
      entered()
      return await new Promise((_resolve, reject) => {
        if (init.signal.aborted) reject(init.signal.reason)
        else init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
      })
    },
  )
  const rejected = assert.rejects(client.api('/v1/me'), (error) => error.outcome === 'rejected')
  await ready
  await client.close()
  await rejected
  assert.equal(client.status().connection, 'closed')
})

test('one training report resolves a unique project, keeps measured charts and isolates optional failures', async () => {
  const projectId = crypto.randomUUID(),
    jobId = crypto.randomUUID(),
    versionId = crypto.randomUUID()
  const signal = new AbortController().signal
  let items = [{ name: 'project', projectId }],
    state = 'succeeded',
    gpuStatus = 503
  const runtime = {
    query: (provider, name, args, s) =>
      invoke(
        provider,
        name,
        args,
        async (path, requestSignal) => {
          assert.equal(requestSignal, signal)
          if (path === '/v1/projects') return { items }
          const root = '/v1/projects/' + projectId
          if (path === root + '/workload-observations/training/' + jobId)
            return {
              workloadId: jobId,
              kind: 'training',
              state,
              terminal: state === 'succeeded',
              lossSeries: Array.from({ length: 24 }, (_, i) => ({
                step: i + 1,
                value: 2 - i / 20,
                source: 'native_workflow_logs',
                observedAt: new Date(i * 1000).toISOString(),
              })),
            }
          if (path === root + '/training-jobs/' + jobId + '/observations')
            return { id: jobId, state, phase: 'training', trainer_summary: { last_loss: 1.1 } }
          if (path === root + '/training-jobs/' + jobId + '/metrics') {
            if (gpuStatus)
              throw new RequestError('GPU_UNAVAILABLE', 'rejected', gpuStatus, {
                private: 'synthetic-private',
              })
            return {
              jobId,
              status: 'ok',
              quality: 'fresh',
              stepSeconds: 60,
              devices: [
                {
                  deviceRef: 'GPU-0',
                  metrics: {
                    util_percent: Array.from({ length: 12 }, (_, i) => ({
                      at: new Date(i * 60000).toISOString(),
                      value: i,
                    })),
                  },
                },
              ],
            }
          }
          if (path === root + '/training-jobs/' + jobId + '/results' && state === 'succeeded')
            return { version_id: versionId, manifest_sha256: 'a'.repeat(64) }
          throw Error('unexpected read')
        },
        s,
      ),
  }
  const tool = projectReadTool(async () => runtime)
  const report = (args = { projectName: 'project', jobId }) =>
    tool.execute({ query: 'read_training_report', args }, { signal })
  const value = (await report()).structured
  assert.equal(value.result.versionId, versionId)
  assert.equal(value.observation.replyCharts[0].metric, 'Loss')
  assert.equal(value.unavailable.gpu.status, 503)
  assert.doesNotMatch(JSON.stringify(value), /synthetic-private/)
  gpuStatus = 401
  await assert.rejects(report(), (e) => e.status === 401)
  gpuStatus = 0
  state = 'running'
  const running = (await report({ projectId, jobId })).structured
  assert.equal(running.gpu.metricSummaries[0].metric, 'GPU Utilization')
  assert.equal(running.result, undefined)
  assert.equal(running.unavailable, undefined)
  items = [...items, { name: 'project', projectId: crypto.randomUUID() }]
  assert.equal((await report()).structured.code, 'PROJECT_AMBIGUOUS')
  items = []
  assert.equal((await report()).structured.code, 'PROJECT_NOT_FOUND')
  for (const args of [
    { projectId: 'project', jobId },
    { projectName: 'project', projectId, jobId },
    { projectId, jobId: 'bad' },
    { projectId, jobId, approved: true },
  ]) {
    assert.equal((await report(args)).structured.code, 'INVALID_ARGUMENTS')
  }
})

test('REST and MCP resolve each supported operation, query and replay key identically', async () => {
  let wire
  const rest = workbenchRest('synthetic', async (url, init) => {
    wire = { url, ...init }
    return json({ ok: true })
  })
  for (const row of mcpRoutes) {
    const params = Object.fromEntries([...row.path.matchAll(/\{(\w+)\}/g)].map((m) => [m[1], 'example']))
    const path = pathFor(row.operation, params)
    assert.equal(path, row.path.replace(/\{\w+\}/g, 'example'))
    const init = { method: row.method, ...(row.key ? { key: 'retry-123' } : {}) }
    const { name, args } = await mcpArguments(path, init)
    await rest(path, init)
    assert.equal(name, 'agh.' + row.operation)
    assert.equal(wire.url, PUBLIC_API.baseUrl + path)
    assert.equal(wire.method, row.method)
    assert.equal(wire.headers.get('Authorization'), 'Bearer synthetic')
    assert.equal(wire.headers.get('Idempotency-Key'), args.idempotencyKey ?? null)
    assert.equal(wire.redirect, 'error')
  }
  const path = '/v1/projects/alpha/datasets'
  await rest(path + '?page=3')
  assert.equal(wire.url, PUBLIC_API.baseUrl + path + '?page=3')
  assert.deepEqual((await mcpArguments(path + '?page=3')).args, {
    path: { projectId: 'alpha' },
    query: { page: 3 },
  })
  const form = new FormData()
  form.append('file', new Blob(['{}']), 'tiny.jsonl')
  await rest(path, { method: 'POST', form })
  assert.equal(wire.body, form)
  assert.equal(wire.headers.has('Content-Type'), false)
  const blocked = workbenchRest('synthetic', async () => {
    throw Error('unexpected transport')
  })
  for (const invalid of [
    path + '?page=1&page=2',
    path + '?constructor=1',
    '/v1/projects/./datasets',
    'https://example.org/v1/projects',
  ]) {
    await assert.rejects(
      blocked(invalid),
      (e) =>
        e.code === 'INVALID_ROUTE' ||
        e.code === 'MCP_ARGUMENTS_INVALID' ||
        e.code === 'PUBLIC_MCP_ROUTE_NOT_SUPPORTED',
    )
  }
  await assert.rejects(blocked('/v1/projects', { method: 'POST' }), /INVALID_IDEMPOTENCY_KEY/)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(blocked(path, { signal: controller.signal }), { name: 'AbortError' })
  for (const response of [new Response('bad gateway', { status: 502 }), json([]), new Response('not json')]) {
    const failed = workbenchRest('synthetic', async () => response)
    await assert.rejects(
      failed('/v1/projects', { method: 'POST', key: 'once', body: { name: 'test' } }),
      (e) => e.outcome === 'unknown',
    )
  }
})
test('simultaneous service and tool reads stay separate, queries cannot write and stale replies cannot cross logins', async () => {
  const x = setup(),
    { auth } = x,
    runtime = async () => ({ auth })
  const ctx = {
    store: x.store,
    source: 'client-web',
    actor: { id: 'human', org: 'local', role: 'user' },
    signal: new AbortController().signal,
  }
  await auth.login('human', seal(auth, 'synthetic.previous'))
  const started = Promise.withResolvers(),
    finish = Promise.withResolvers()
  auth.require().client.rest = workbenchRest('synthetic.previous', async (url, init) => {
    started.resolve({ url, signal: init.signal })
    return finish.promise
  })
  const query = loginService(
    { scope: 'profile', kind: 'query', handler: (input) => auth.api('/v1/projects', input) },
    runtime,
  )
  const tool = loginTool({ name: 'local', execute: () => auth.api('/v1/projects') }, runtime)
  await assert.rejects(
    auth.request(() => auth.api('/v1/projects/11111111-1111-4111-8111-111111111111/tokens'), 'agent'),
    /PUBLIC_MCP_ROUTE_NOT_SUPPORTED/,
  )
  const pending = query.handler({}, ctx)
  const { url, signal } = await started.promise
  assert.equal(url, PUBLIC_API.baseUrl + '/v1/projects')
  assert.deepEqual(await tool.execute({}, ctx), { subject: 'a'.repeat(64) })
  await assert.rejects(query.handler({ method: 'POST', key: 'write' }, ctx), /REST_READ_ONLY/)
  const effect = loginService(
    {
      kind: 'effect',
      scope: 'profile',
      handler: () => auth.api('/v1/projects', { method: 'POST', key: 'once', body: { name: 'test' } }),
    },
    runtime,
  )
  await assert.rejects(effect.handler({}, ctx), /POSTTRAIN_LOGIN_CHANGED/)
  const prepared = await effect.prepare({}, ctx)
  x.options.subject = 'b'.repeat(64)
  await auth.login('human', seal(auth, 'synthetic.next'))
  assert.equal(signal.aborted, true)
  finish.resolve(json({ items: [{ id: 'previous' }] }))
  await assert.rejects(pending, /POSTTRAIN_LOGIN_CHANGED/)
  await assert.rejects(effect.handler({}, { ...ctx, admission: { prepared } }), /POSTTRAIN_LOGIN_CHANGED/)
  const fresh = await effect.prepare({}, ctx)
  auth.require().client.rest = workbenchRest('synthetic.next', async (_url, init) =>
    json({ method: init.method, body: JSON.parse(init.body) }),
  )
  assert.deepEqual(await effect.handler({}, { ...ctx, admission: { prepared: fresh } }), {
    method: 'POST',
    body: { name: 'test' },
  })
  auth.require().client.rest = workbenchRest(
    'synthetic.next',
    async () => new Response('{"code":"EXPIRED"}', { status: 401 }),
  )
  await assert.rejects(query.handler({}, ctx), /EXPIRED/)
  assert.equal(auth.status().authenticated, false)
  await auth.close()
})

test('project queries reject a response carrying another project identity before projection', async () => {
  const projectId = '11111111-1111-4111-8111-111111111111'
  const foreign = '22222222-2222-4222-8222-222222222222'
  await assert.rejects(
    invoke('research', 'list_datasets', { projectId }, async () => ({
      projectId: foreign,
      items: [{ name: 'foreign' }],
      next_page: null,
    })),
    /UPSTREAM_PROJECT_MISMATCH/,
  )
})

test('typed client refuses a foreign row, project or operation on replay before dispatch', async () => {
  const request = prepare('releaseProjectDeployment', { projectId: 'alpha', deploymentId: 'one' })
  const client = apiClient(async () => {
    throw Error('UNEXPECTED_DISPATCH')
  })
  for (const [operation, project] of [
    ['releaseProjectDeployment', 'beta'],
    ['cancelEvaluationInProject', 'alpha'],
  ]) {
    await assert.rejects(
      client.replay(operation, project, request, 'stable', new AbortController().signal),
      /CLOUD_SPEC_CHANGED/,
    )
  }
  await assert.rejects(
    apiClient(async () => ({ items: [{ project_id: 'beta' }] })).datasets.list({ projectId: 'alpha' }),
    /UPSTREAM_PROJECT_MISMATCH/,
  )
  assert.throws(
    () => pathFor('readProjectDeployment', { projectId: 'alpha', deploymentId: '../beta' }),
    /INVALID_ROUTE/,
  )
})
