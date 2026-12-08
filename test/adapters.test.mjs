import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PUBLIC_API } from '../src/providers.ts'
import { loadCredential } from '../src/adapters/local-credentials.ts'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
test('private deployment file supplies both MCP tokens without credential-manager bindings or ambient mutation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'posttrain-credentials-'))
  const root = pathToFileURL(directory + '/')
  const file = join(directory, '.env.local')
  const environment = {}
  try {
    assert.equal(loadCredential('ops', root, environment), undefined)
    writeFileSync(file, `AGH_API_BASE_URL=${PUBLIC_API.baseUrl}\nAGH_BENCHMARK_TOKEN=synthetic-private\nEVAL_OPS_RESOURCE_TOKEN=\${AGH_BENCHMARK_TOKEN}\n`, { mode: 0o600 })
    assert.equal(loadCredential('ops', root, environment), 'synthetic-private')
    assert.equal(loadCredential('research', root, environment), 'synthetic-private')
    assert.deepEqual(environment, {})
    assert.equal(loadCredential('ops', root, { AGH_POSTTRAIN_OPS_TOKEN: 'explicit-override' }), 'explicit-override')
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('unsafe private files and references fail with safe errors before any remote call', () => {
  const directory = mkdtempSync(join(tmpdir(), 'posttrain-credentials-'))
  const root = pathToFileURL(directory + '/')
  const file = join(directory, '.env.local')
  try {
    writeFileSync(file, 'AGH_BENCHMARK_TOKEN=synthetic-private\n', { mode: 0o600 })
    if (process.platform !== 'win32') {
      chmodSync(file, 0o644)
      assert.throws(() => loadCredential('ops', root, {}), { code: 'CREDENTIAL_CONFIG_PERMISSIONS' })
      chmodSync(file, 0o600)
    }
    for (const [contents, code] of [
      ['AGH_API_BASE_URL=https://wrong.invalid\nAGH_BENCHMARK_TOKEN=synthetic-private', 'CREDENTIAL_CONFIG_BASE_MISMATCH'],
      ['AGH_BENCHMARK_TOKEN=${AGH_BENCHMARK_TOKEN}', 'CREDENTIAL_CONFIG_INVALID'],
      ['AGH_BENCHMARK_TOKEN="line1\nline2"', 'CREDENTIAL_CONFIG_INVALID'],
      ['#' + 'x'.repeat(33000), 'CREDENTIAL_CONFIG_INVALID'],
    ]) {
      writeFileSync(file, contents)
      assert.throws(() => loadCredential('research', root, {}), error => {
        assert.equal(error.code, code)
        assert.ok(!error.message.includes('synthetic-private'))
        return true
      })
    }
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

// Real SDK client/Streamable HTTP wire contract; the fake fetch never reaches a network.
function mcpWire(options = {}) {
  const calls = [], requests = []
  let tool = { name: 'agh.readApiSubject', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }
  const fetcher = async (url, init) => {
    assert.equal(String(url), PUBLIC_API.baseUrl + '/v1/mcp')
    assert.equal(init.redirect, 'error')
    requests.push({ method: init.method, token: new Headers(init.headers).get('authorization') })
    if (init.method === 'GET') return new Response(null, { status: 405 })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    const request = JSON.parse(init.body)
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 })
    const wrap = value => json({ jsonrpc: '2.0', id: request.id, result: value })
    if (request.method === 'initialize' && options.handshakeHttp) return new Response('PRIVATE_TOKEN', { status: options.handshakeHttp })
    if (request.method === 'initialize') return wrap({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'synthetic-platform', version: '1.4.19' } })
    if (request.method === 'tools/list') return wrap({ tools: [tool] })
    assert.equal(request.method, 'tools/call'); calls.push(request.params)
    if (options.http) return new Response('PRIVATE_TOKEN must never escape', { status: options.http })
    if (options.rpc) return json({ jsonrpc: '2.0', id: request.id, error: { code: options.rpc, message: 'PRIVATE_TOKEN' } })
    const payload = options.payload ?? { status: 200, data: { subject: 'a'.repeat(64) } }
    return wrap(options.legacy ? { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: options.isError ?? false } : { structuredContent: payload, content: [], isError: options.isError ?? false })
  }
  return { fetcher, calls, requests, setTool(value) { tool = value } }
}
test('public MCP handshakes, discovers tools and unwraps new/old business envelopes without local servers', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  for (const legacy of [false, true]) {
    const wire = mcpWire({ legacy }); let token = 'synthetic-first'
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
    } finally { await client.close() }
    await assert.rejects(client.api('/v1/me'), /CLOSED/)
  }
})
test('public MCP distinguishes business HTTP status, protocol rejection and ambiguous writes; 204 needs no JSON', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  for (const opts of [{ payload: { status: 400, data: { code: 'invalid_dataset', detail: 'PRIVATE_TOKEN' } }, isError: true, expected: 'rejected', status: 400 },
    { http: 503, expected: 'unknown', status: 503 }, { http: 401, expected: 'rejected', status: 401 },
    { payload: { status: 503, data: { code: 'upstream_unavailable' } }, isError: true, expected: 'unknown', status: 503 },
    { rpc: -32602, expected: 'rejected' }, { payload: { data: {} }, expected: 'unknown' }]) {
    const wire = mcpWire(opts); wire.setTool({ name: 'agh.createProjectDatasetUpload', inputSchema: { type: 'object', properties: { path: { type: 'object' }, body: { type: 'object' }, idempotencyKey: { type: 'string' } }, required: ['path', 'body', 'idempotencyKey'], additionalProperties: false } })
    const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
    try { await assert.rejects(client.api('/v1/projects/11111111-1111-4111-8111-111111111111/dataset-uploads', { method: 'POST', key: 'same-key', body: { name: 'test.jsonl', size: 1, sha256: 'a'.repeat(64), format: 'benchmark-cases-v1' } }), error => { assert.equal(error.outcome, opts.expected); if(opts.status) assert.equal(error.status,opts.status); assert.doesNotMatch(error.message,/PRIVATE_TOKEN/); return true }) } finally { await client.close() }
  }
  const wire = mcpWire({ payload: { status: 204 } }); wire.setTool({ name: 'agh.cancelEvaluationInProject', inputSchema: { type: 'object', properties: { path: { type: 'object' } }, required: ['path'], additionalProperties: false } })
  const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
  try { assert.deepEqual(await client.api('/v1/projects/11111111-1111-4111-8111-111111111111/benchmark/v1/eval-jobs/22222222-2222-4222-8222-222222222222/cancel', { method: 'POST' }), { acknowledged: true }) } finally { await client.close() }
})
test('public MCP validates discovered inputs before dispatch and preserves frozen keys/bodies on repeated calls', async () => {
  const { createPublicMcp, mcpArguments } = await import('../src/adapters/public-mcp.ts')
  const wire = mcpWire({ payload: { status: 201, data: { upload_id: 'synthetic' } } })
  wire.setTool({ name: 'agh.createProjectDatasetUpload', inputSchema: { type: 'object', properties: { path: { type: 'object' }, body: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false }, idempotencyKey: { type: 'string' } }, required: ['path','body','idempotencyKey'], additionalProperties: false } })
  const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
  const path='/v1/projects/11111111-1111-4111-8111-111111111111/dataset-uploads'
  try {
    await assert.rejects(client.api(path,{method:'POST',key:'same-key',body:{name:'file.jsonl',purpose:'evaluation'}}), /MCP_ARGUMENTS_INVALID/)
    assert.equal(wire.calls.length,0)
    for(let i=0;i<2;i++)await client.api(path,{method:'POST',key:'same-key',body:{name:'file.jsonl'}})
    assert.deepEqual(wire.calls[0],wire.calls[1])
    await assert.rejects(client.api('/projects/11111111-1111-4111-8111-111111111111/training/v1/model-inspections',{method:'POST'}),/NOT_SUPPORTED/)
    const events=await mcpArguments('/v1/projects/11111111-1111-4111-8111-111111111111/failure-events?traceId='+ 'a'.repeat(32)+'&cursor=2&limit=10')
    assert.equal(events.name,'agh.listProjectFailureEvents');assert.equal(events.write,false);assert.deepEqual(events.args.query,{traceId:'a'.repeat(32),cursor:2,limit:10})
    const bases=await mcpArguments('/v1/base-models?page=1&availability=deployable');assert.equal(bases.args.query.availability,'deployable')
    const form=new FormData();form.append('file',new Blob(['one']),'one.jsonl');form.append('format','benchmark-cases-v1')
    const args=await mcpArguments('/v1/projects/11111111-1111-4111-8111-111111111111/datasets',{method:'POST',form})
    assert.deepEqual(args.args.body,{fileName:'one.jsonl',fileBase64:'b25l',format:'benchmark-cases-v1'})
    const large=new FormData();large.append('file',new Blob([new Uint8Array(512*1024+1)]),'big.jsonl');await assert.rejects(mcpArguments('/v1/projects/11111111-1111-4111-8111-111111111111/datasets',{method:'POST',form:large}),/512_KIB/)
  }finally{await client.close()}
})

test('a failed handshake certifies no business dispatch and can reconnect without changing the frozen request', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  const options={handshakeHttp:503,payload:{status:201,data:{upload_id:'synthetic'}}},wire=mcpWire(options)
  wire.setTool({name:'agh.createProjectDatasetUpload',inputSchema:{type:'object',properties:{path:{type:'object'},body:{type:'object'},idempotencyKey:{type:'string'}},additionalProperties:false},outputSchema:{type:'object',required:['not-an-envelope']}})
  const client=createPublicMcp(()=> 'synthetic',new AbortController().signal,wire.fetcher)
  try {
    const path='/v1/projects/11111111-1111-4111-8111-111111111111/dataset-uploads',init={method:'POST',key:'same-key',body:{name:'one.jsonl'}}
    await assert.rejects(client.api(path,init),error=>error.outcome==='rejected'&&error.status===503)
    assert.equal(wire.calls.length,0)
    options.handshakeHttp=undefined
    // A local SDK output-schema diagnostic must not be interpreted as a remote JSON-RPC refusal.
    assert.deepEqual(await client.api(path,init),{upload_id:'synthetic'})
    assert.equal(wire.calls[0].arguments.idempotencyKey,'same-key')
  } finally { await client.close() }
})

test('closing a profile aborts a pending public MCP handshake without dispatching a tool', async () => {
  const { createPublicMcp } = await import('../src/adapters/public-mcp.ts')
  let entered;const ready=new Promise(resolve=>{entered=resolve})
  const client=createPublicMcp(()=> 'synthetic',new AbortController().signal,async(_url,init)=>{
    entered();return await new Promise((_resolve,reject)=>{if(init.signal.aborted)reject(init.signal.reason);else init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})})
  })
  const rejected=assert.rejects(client.api('/v1/me'),error=>error.outcome==='rejected')
  await ready;await client.close();await rejected;assert.equal(client.status().connection,'closed')
})
