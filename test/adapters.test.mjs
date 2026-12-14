import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PUBLIC_API } from '../src/providers.ts'
import { LoginSession } from '../src/auth/session.ts'
import { loginServices } from '../src/auth/services.ts'
import { loginService, loginTool } from '../src/auth/gate.ts'
import {assistanceServices} from '../src/assist/entry.ts'
import {consoleActor} from '../src/operations/console.ts'
import { createPublicKey, publicEncrypt, randomBytes, createCipheriv, constants } from 'node:crypto'
import { RequestError } from '../src/training/http.ts'

const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
const memory = () => {const data=new Map();return {data,get:k=>data.get(k),set:(k,v)=>data.set(k,structuredClone(v)),delete:k=>data.delete(k),transaction:f=>f(),scan:({prefix})=>({rows:[...data].filter(([k])=>k.startsWith(prefix)).map(([key,value])=>({key,value}))})}}
function seal(auth,token,owner='human'){
  const {challengeId,publicKey}=auth.challenge(owner),key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(challengeId))
  const data=Buffer.concat([cipher.update(token),cipher.final(),cipher.getAuthTag()])
  return {challengeId,key:publicEncrypt({key:createPublicKey({key:Buffer.from(publicKey,'base64'),format:'der',type:'spki'}),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64'),iv:iv.toString('base64'),data:data.toString('base64')}
}
function setup(options={}){
  const store=options.store??memory(),calls=[],closed=[]
  const connect=(token,signal)=>({async api(path){calls.push({token,path,signal});signal.throwIfAborted();if(options.failure)throw options.failure;return {subject:options.subject??'a'.repeat(64)}},async close(){closed.push(token)},status(){return {connection:'connected'}}})
  return {auth:new LoginSession(store,new AbortController().signal,connect),store,calls,closed,options}
}
test('Token login is memory-only; logout revokes requests and no plaintext Token enters durable state',async()=>{
  const x=setup();const token='synthetic.'+'x'.repeat(900)
  await assert.rejects(x.auth.api('/v1/projects'),e=>e.code==='POSTTRAIN_LOGIN_REQUIRED');assert.equal(x.calls.length,0)
  const encrypted=seal(x.auth,token);assert.ok(!JSON.stringify(encrypted).includes(token))
  await x.auth.login('human',encrypted)
  assert.equal(x.auth.status().authenticated,true);assert.equal(x.auth.status().persistence,'memory')
  assert.ok(!JSON.stringify([...x.store.data]).concat(JSON.stringify(x.auth.status())).includes(token))
  assert.deepEqual(x.calls.map(c=>c.path),['/v1/me'])
  await assert.rejects(x.auth.login('human',encrypted),/LOGIN_FORM_EXPIRED/)
  const active=x.auth.require();await x.auth.logout();assert.equal(active.controller.signal.aborted,true)
  await assert.rejects(x.auth.api('/v1/projects'),e=>e.code==='POSTTRAIN_LOGIN_REQUIRED')
  await x.auth.close()
})
test('service restart requires login despite legacy remember metadata; status reads preserve the live login',async()=>{
  const x=setup();await x.auth.login('human',seal(x.auth,'synthetic.previous'))
  const context={source:'client-web',actor:{id:'human',org:'local',role:'user'}};let reads=0
  const inbox=assistanceServices(async()=>({auth:x.auth,assist:{all(owner){assert.equal(owner,consoleActor(context));reads++;return [{id:'only-unread',unread:true},{id:'already-read',unread:false},{id:'pending-start',launchPending:true,launchProtocol:'system-v1'}]}}})).find(s=>s.name==='posttrain.assist.inbox')
  assert.deepEqual(await inbox.handler({},context),{state:'authenticated',items:[{id:'pending-start',launchPending:true,launchProtocol:'system-v1'}]})
  const epoch=x.auth.status().epoch;assert.equal(x.auth.status().authenticated,true)
  await x.auth.logout()
  for(let i=0;i<3;i++)assert.deepEqual(await inbox.handler({},context),{state:'logged-out',items:[]})
  assert.equal(reads,1,'Logged-out polling never reads assistance task facts')
  await assert.rejects(inbox.handler({},{...context,actor:{...context.actor,role:'agent'}}),/ACCESS_DENIED/)
  await assert.rejects(inbox.handler({},{...context,source:'unreviewed-client'}),/ACCESS_DENIED/)
  await x.auth.login('human',seal(x.auth,'synthetic.previous'))
  assert.equal((await inbox.handler({},context)).items[0].id,'pending-start','A fresh login resumes only unfinished startup commands')
  assert.equal(reads,2)
  await x.auth.close();await assert.rejects(x.auth.api('/v1/projects'))
  x.store.set('login:remember',true);x.store.set('login:installation','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
  const restarted=setup({store:x.store})
  assert.equal(restarted.auth.status().authenticated,false);assert.equal(restarted.calls.length,0)
  assert.equal(x.store.get('login:remember'),undefined);assert.equal(x.store.get('login:installation'),undefined)
  await assert.rejects(restarted.auth.api('/v1/projects'),e=>e.code==='POSTTRAIN_LOGIN_REQUIRED')
  await restarted.auth.login('human',seal(restarted.auth,'synthetic.fresh'))
  assert.notEqual(restarted.auth.status().epoch,epoch)
  await restarted.auth.close()
})
test('login rejects invalid identities, account switching and cross-owner ciphertext',async()=>{
  const x=setup();await assert.rejects(x.auth.login('other',seal(x.auth,'synthetic.secret')),/LOGIN_FORM_EXPIRED/)
  x.options.failure=new RequestError('MCP_HTTP_ERROR','rejected',401)
  await assert.rejects(x.auth.login('human',seal(x.auth,'synthetic.secret')));assert.equal(x.auth.status().authenticated,false)
  x.options.failure=undefined;await x.auth.login('human',seal(x.auth,'synthetic.secret'));await x.auth.logout()
  x.options.subject='b'.repeat(64);await assert.rejects(x.auth.login('human',seal(x.auth,'different.account')),/LOGIN_ACCOUNT_MISMATCH/)
  await x.auth.close()
})
test('expired tokens revoke login; project permission failures do not log a valid account out',async()=>{
  const x=setup();await x.auth.login('human',seal(x.auth,'synthetic.secret'))
  x.options.failure=new RequestError('FORBIDDEN','rejected',403);await assert.rejects(x.auth.api('/v1/projects'));assert.equal(x.auth.status().authenticated,true)
  x.options.failure=new RequestError('UNAUTHORIZED','rejected',401);await assert.rejects(x.auth.api('/v1/projects'));assert.equal(x.auth.status().authenticated,false)
  await x.auth.close()
})
test('all business surfaces refuse logged-out calls and native effects cannot survive a login change',async()=>{
  const x=setup(),runtime=async()=>({auth:x.auth}),context={signal:new AbortController().signal}
  let executed=0
  const tool=loginTool({name:'synthetic',execute:async()=>{executed++;return {content:[]}}},runtime)
  assert.equal((await tool.execute({},context)).structured.code,'POSTTRAIN_LOGIN_REQUIRED');assert.equal(executed,0)
  const definition={name:'synthetic.effect',kind:'effect',scope:'profile',async prepare(input){return {input,presentation:{title:'Synthetic'},resourceRevision:'original'}},async handler(input,c){assert.equal(c.admission.prepared.resourceRevision,'original');executed++;return {ok:true}}}
  const service=loginService(definition,runtime)
  await assert.rejects(service.prepare({},context),e=>e.code==='POSTTRAIN_LOGIN_REQUIRED')
  await x.auth.login('human',seal(x.auth,'synthetic.secret'))
  const prepared=await service.prepare({},context)
  await x.auth.logout();await x.auth.login('human',seal(x.auth,'synthetic.secret'))
  await assert.rejects(service.handler({}, {...context,admission:{prepared}}),/POSTTRAIN_LOGIN_CHANGED/);assert.equal(executed,0)
  const fresh=await service.prepare({},context);assert.deepEqual(await service.handler({}, {...context,admission:{prepared:fresh}}),{ok:true})
  let sessionWrites=0
  const session=loginService({name:'session.effect',scope:'session',kind:'effect',inputSchema:{type:'object',properties:{}},async handler(input){assert.equal(input.loginEpoch,undefined);sessionWrites++;return {ok:true}}},runtime)
  const outward=loginTool({name:'outward',description:'Synthetic approved write',parameters:{type:'object',properties:{}},meta:{requiresApproval:'always'},async execute(input,c){assert.equal(input.loginEpoch,undefined);assert.ok(c.approval);return {content:[]}}},runtime)
  const oldEpoch=x.auth.require().epoch
  await session.handler({loginEpoch:oldEpoch},context)
  await outward.execute({loginEpoch:oldEpoch},{...context,approval:{requestId:'synthetic'}})
  await x.auth.logout();await x.auth.login('human',seal(x.auth,'synthetic.secret'))
  await assert.rejects(session.handler({loginEpoch:oldEpoch},context),/POSTTRAIN_LOGIN_CHANGED/)
  await assert.rejects(outward.execute({loginEpoch:oldEpoch},{...context,approval:{requestId:'synthetic'}}),/POSTTRAIN_LOGIN_CHANGED/)
  assert.equal(sessionWrites,1)
  await assert.rejects(session.handler({},context),/POSTTRAIN_LOGIN_CHANGED/)
  const services=loginServices(runtime),human={...context,source:'client-web',actor:{id:'h',org:'o',role:'user'},admission:{}}
  await assert.rejects(services[1].handler({}, {...human,source:'tool',actor:{...human.actor,role:'agent'}}),/LOGIN_OWNER_REQUIRED/)
  await x.auth.close()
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
  const wire = mcpWire({ payload: { status: 204,traceId:'a'.repeat(32),requestId:'synthetic-request' } }); wire.setTool({ name: 'agh.cancelEvaluationInProject', inputSchema: { type: 'object', properties: { path: { type: 'object' } }, required: ['path'], additionalProperties: false } })
  const client = createPublicMcp(() => 'synthetic', new AbortController().signal, wire.fetcher)
  try { assert.deepEqual(await client.api('/v1/projects/11111111-1111-4111-8111-111111111111/benchmark/v1/eval-jobs/22222222-2222-4222-8222-222222222222/cancel', { method: 'POST' }), { acknowledged: true,requestTrace:{traceId:'a'.repeat(32),requestId:'synthetic-request'} }) } finally { await client.close() }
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
