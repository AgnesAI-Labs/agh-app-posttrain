import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv'
import { apply, mountNativeWorkbench } from '../client/index.js'
import { followWorkbench } from '../src/ui/follow.ts'
import { workbenchReadService } from '../src/ui/read.ts'
import { keyFor } from '../src/planning/state.ts'
import { TrainingEngine } from '../src/training/engine.ts'
import { publishWorkbench, readWorkbench } from '../src/workbench.ts'

const require = createRequire(new URL('../../agnes-harness/packages/web-client/package.json', import.meta.url))
const { Window } = await import(pathToFileURL(require.resolve('happy-dom')).href)
const fixture = () => ({ components: [
  { id: 'state', kind: 'status', dataKey: 'state' }, { id: 'flow', kind: 'steps', dataKey: 'flow' },
  { id: 'metrics', kind: 'detail-card', dataKey: 'metrics', fields: [{ key: 'loss', label: 'Loss' }, { key: 'step', label: 'Step' }] },
  { id: 'curve', kind: 'chart', dataKey: 'curve', title: 'Loss', chartType: 'line', categoryKey: 'step', series: [{ key: 'loss', label: 'Loss' }] },
  { id: 'progress', kind: 'progress', dataKey: 'progress' },
], data: { state: '训练中', flow: [
  { id: 'done', label: '<img src=x onerror=alert(1)>', state: 'done', status: 'completed', description: 'Uploaded', details: '<script>unsafe()</script>', checkedAt: '2026-12-07T03:00:00Z' },
  { id: 'unknown', label: 'Submit', state: 'active', status: 'unknown', description: 'Awaiting receipt' },
  { id: 'cancelled', label: 'Cancel', state: 'done', status: 'cancelled' },
], metrics: { loss: 0, step: 3 }, curve: [{ step: '1', loss: 0 }, { step: '2', loss: -0.5 }, { step: '6', loss: -1 }], progress: { label: '3 / 6', value: 3, total: 6 } } })

test('native workbench renders supplied facts safely and preserves reading position, expanded details and focus on updates', async () => {
  // Exercise the public Host facade, not a permissive registration stub.
  const {createClientPanelTestHost}=await import('@agnes/web-client/testkit')
  const {homeEntries,workbenchPanels}=await import('@agnes/web-client')
  const descriptor=JSON.parse(await readFile(new URL('../client/agnes.client.json',import.meta.url),'utf8')).client
  const identity={packageId:'@agh/posttrain-plugin',rowId:'ext:agh-posttrain/main',revision:'test',publicConfig:{},services:descriptor.services,homeEntries:descriptor.homeEntries,binding:{owner:'ext:agh-posttrain/main',packageId:'@agh/posttrain-plugin',lifetime:'profile',availability:'active',integrity:'test',profileId:'test',activationId:'test'}}
  const host=await createClientPanelTestHost({apply(ctx){
    const previous=Object.getOwnPropertyDescriptor(globalThis,'CSSStyleSheet'),previousReact=Object.getOwnPropertyDescriptor(globalThis,'React')
    Object.defineProperty(globalThis,'React',{value:React,configurable:true})
    Object.defineProperty(globalThis,'CSSStyleSheet',{value:document.defaultView.CSSStyleSheet,configurable:true})
    ctx.effect(()=>()=>{if(previousReact)Object.defineProperty(globalThis,'React',previousReact);else delete globalThis.React;if(previous)Object.defineProperty(globalThis,'CSSStyleSheet',previous);else delete globalThis.CSSStyleSheet})
    return apply(ctx)
  }},identity,async(_module,name)=>{if(name==='posttrain.console.open')return {state:'completed',output:{workspace:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}}};if(name==='posttrain.console.read')return {output:{state:'empty',revision:'one',view:null,controls:{tasks:[{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',tool:'posttrain_plan',title:'保留的表单输入',savedDraft:true}],refs:{}}}};if(name==='posttrain.console.catalog')return {output:{tools:[],queries:[]}};assert.fail('Unexpected service '+name)},'zh-CN')
  try{
    assert.equal(homeEntries.get('posttrain-workbench')?.placement,'primary')
    const right=workbenchPanels.get('posttrain-workbench');assert.equal(right?.edge,'right')
    assert.equal(right.when({data:{session:{id:'synthetic'}}}),true);assert.equal(right.when({}),false)
    await host.render('posttrain-workbench')
    assert.match(host.container.textContent,/从数据准备到模型交付/);assert.doesNotMatch(host.container.textContent,/关联当前会话|新建任务|当前任务|草稿已保存|已保存的草稿/)
  }finally{await host.dispose()}
  assert.equal(homeEntries.get('posttrain-workbench'),undefined);assert.equal(workbenchPanels.get('posttrain-workbench'),undefined)
  for (const theme of ['light', 'dark']) for (const locale of ['zh-CN', 'en']) {
    const window = new Window(), mount = window.document.createElement('div')
    window.document.body.append(mount)
    const first = fixture(), before = JSON.stringify(first)
    const controller = mountNativeWorkbench(mount, first, { readTheme: () => theme, readLocale: () => locale })
    assert.equal(JSON.stringify(first), before)
    assert.equal(mount.querySelector('img,script,iframe,form,a'), null)
    assert.match(mount.textContent, /<img src=x onerror=alert\(1\)>/)
    assert.equal(mount.querySelector('.pt-workbench').dataset.theme, theme)
    assert.equal(mount.querySelectorAll('time').length, 1)
    assert.equal(mount.querySelector('[data-step-id=unknown] .pt-icon').dataset.status, 'unknown')
    assert.equal(mount.querySelector('[data-step-id=cancelled] .pt-icon').dataset.status, 'cancelled')
    const details = mount.querySelector('[data-step-id=done] details')
    details.open = true; details.querySelector('summary').focus(); mount.scrollTop = 90
    const next = fixture(); next.data.flow[0].details = 'Updated details'; next.data.metrics.step = 4
    controller.update(next)
    assert.equal(mount.querySelector('[data-step-id=done] details').open, true)
    assert.equal(window.document.activeElement.dataset.key ?? window.document.activeElement.parentElement.dataset.key, 'flow/done')
    assert.equal(mount.scrollTop, 90)
    assert.match(mount.textContent, /Updated details/)
    assert.equal(mount.querySelector('progress').value, 3)
    assert.equal(mount.querySelector('progress').max, 6)
    assert.deepEqual([...mount.querySelectorAll('.pt-chart tbody tr')].map(row => row.textContent), ['10', '2-0.5', '6-1'])
    assert.equal(Number(mount.querySelectorAll('.pt-chart circle')[1].getAttribute('cx')), 136)
    assert.doesNotMatch(mount.querySelector('polyline').getAttribute('points'), /NaN|Infinity/)
    assert.equal(window.document.adoptedStyleSheets.length, 1)
    controller.dispose(); assert.equal(window.document.adoptedStyleSheets.length, 0); assert.equal(mount.children.length, 0)
    await window.happyDOM.close()
  }
  const metadata = JSON.parse(await readFile(new URL('../artifacts/frontend-build-meta.json', import.meta.url), 'utf8'))
  assert.ok(Object.values(metadata.outputs).every(output => output.imports.every(item => item.external && ['react', '@agnes/web-client', '@agnes/web-ui'].includes(item.path))))
})

const turn = () => new Promise(resolve => setImmediate(resolve))
test('native read polling uses only current authorized session, refuses late responses and stops on teardown', async () => {
  let readiness = { status: 'ready', sessionId: 'A', epoch: 1 }, binding = { availability: 'active' }
  const pending = [], calls = [], received = []
  const source = { session: { readiness: { getSnapshot: () => readiness } }, availability: { getSnapshot: () => binding },
    profile: { services: { query(name, input, scope) { calls.push({ name, input, scope }); return new Promise(resolve => pending.push(resolve)) } } } }
  const first = followWorkbench(source, value => received.push(value))
  assert.deepEqual(calls[0], { name: 'posttrain.workbench.read', input: { sessionId: 'A' }, scope: { sessionReads: ['A'] } })
  readiness = { status: 'ready', sessionId: 'B', epoch: 2 }
  pending.shift()({ state: 'ready', revision: 'old-A', view: fixture() }); await turn()
  assert.deepEqual(received, [])
  first.stop()
  const second = followWorkbench(source, value => received.push(value))
  pending.shift()({ state: 'ready', revision: 'B', view: fixture() }); await turn()
  assert.equal(received.at(-1).revision, 'B')
  assert.equal(calls.at(-1).input.sessionId, 'B')
  second.stop(); await second.refresh(); assert.equal(calls.length, 2)
  readiness = { status: 'no-session', epoch: 3 }
  const absent = followWorkbench(source, () => assert.fail('No session, no result')); assert.equal(calls.length, 2); absent.stop()
  readiness = { status: 'ready', sessionId: 'B', epoch: 4 }
  const disabled = followWorkbench(source, () => assert.fail('Disabled module must discard its response'))
  binding = { availability: 'inactive' }; pending.shift()({ state: 'empty', revision: 'empty', view: null }); await turn(); disabled.stop()
})

function store() {
  const rows = new Map()
  return { get: key => structuredClone(rows.get(key)), set: (key, value) => rows.set(key, structuredClone(value)), delete: key => rows.delete(key), transaction: fn => fn(),
    scan: ({ prefix }) => ({ rows: [...rows].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value: structuredClone(value) })) }) }
}
test('workbench read service requires session-owner scope before data access and never writes or leaks other sessions', async () => {
  const owned = store(), signal = new AbortController().signal
  const context = key => ({ store: owned, session: { key, lane: 'main' }, signal, tools: { invoke: async () => assert.fail('No generic UI render') } })
  const engine = new TrainingEngine(owned, async () => assert.fail('No platform API'), signal)
  for (const key of ['A', 'B']) {
    const record = engine.prepare(keyFor(context(key)), { projectId: '11111111-1111-4111-8111-111111111111', modelId: '22222222-2222-4222-8222-222222222222', datasetId: '33333333-3333-4333-8333-333333333333', modelName: `Model ${key}`, datasetName: `Data ${key}`, goal: 'SFT' }, null)
    assert.equal(await publishWorkbench(context(key), { executions: [record] }), true)
  }
  let runtimeReads = 0, storeReads = 0
  const readOnly = { ...owned, get(key) { storeReads++; return owned.get(key) }, scan(input) { storeReads++; return owned.scan(input) }, set() { assert.fail('Query cannot write') }, delete() { assert.fail('Query cannot delete') }, transaction() { assert.fail('Query cannot begin a write transaction') } }
  const service = workbenchReadService(async () => { runtimeReads++; return { training: engine, cloud: { list: () => [] } } })
  const query = { store: readOnly, signal, sessionAccess: { async requireRead(id) { if (id !== 'A') throw Error('CAPABILITY_DENIED') } } }
  assert.equal(service.scope, 'profile'); assert.equal(service.kind, 'query')
  assert.equal(new AjvJsonSchemaValidator().getValidator(service.inputSchema)({ sessionId: 'A', lane: 'other' }).valid, false)
  await assert.rejects(service.handler({ sessionId: 'B' }, query), /CAPABILITY_DENIED/)
  assert.equal(runtimeReads, 0); assert.equal(storeReads, 0)
  await assert.rejects(service.handler({ sessionId: 'A' }, { ...query, sessionAccess: undefined }), /WORKBENCH_READ_UNAVAILABLE/)
  const snapshot = await service.handler({ sessionId: 'A' }, query)
  assert.equal(snapshot.state, 'ready'); assert.match(JSON.stringify(snapshot), /Model A/); assert.doesNotMatch(JSON.stringify(snapshot), /Model B/)
  const current = engine.list(keyFor(context('A')))[0]; current.phase = 'running'; current.observation = { trainer_summary: { global_step: 4, last_loss: 0.1 } }; engine.save(current)
  const updated = await service.handler({ sessionId: 'A' }, query)
  assert.notEqual(updated.revision, snapshot.revision)
  assert.ok(Object.values(updated.view.data).some(value => value?.step === 4 && value?.loss === 0.1))
  const {saveDraft}=await import('../src/operations/workspace.ts')
  for(const tool of ['posttrain_plan','posttrain_eval_prepare','posttrain_cloud_prepare'])saveDraft({...context('A'),origin:'visual'},{taskId:crypto.randomUUID(),expectedRevision:0,tool,args:tool==='posttrain_cloud_prepare'?{request:{operation:'deployment'}}:{modelId:'new-selection'}})
  const afterEditing=await service.handler({sessionId:'A'},query)
  assert.deepEqual(afterEditing.view,updated.view,'Tab changes and selects cannot replace the current execution or add draft steps')
  assert.equal(afterEditing.controls.tasks.filter(t=>t.savedDraft).length,3,'Form recovery stays available outside workflow history')
  const otherLane = { ...context('A'), session: { key: 'A', lane: 'other' } }
  assert.equal(readWorkbench(otherLane).state, 'empty')
})


test('shared visual drafts synchronize conversation changes, preserve conflicts, and isolate sessions and lanes', async()=>{
  const {saveDraft,workspaceState}=await import('../src/operations/workspace.ts')
  const {defineOperation}=await import('../src/operations/context.ts')
  const {Type}=await import('@sinclair/typebox')
  const owned=store(), signal=new AbortController().signal
  const context=key=>({store:owned,session:{key,lane:'main',workspaceRoot:'/synthetic'},signal,fs:{},tools:{invoke:async()=>assert.fail('No remote calls')}})
  const A=context('A'), B=context('B'), taskId='11111111-1111-4111-8111-111111111111'
  const args={projectId:'22222222-2222-4222-8222-222222222222',path:'first.jsonl'}
  saveDraft({...A,origin:'visual'},{taskId,expectedRevision:0,tool:'posttrain_upload_prepare',args})
  assert.equal(workspaceState(A).selectedTask.args.path,'first.jsonl')
  assert.equal(readWorkbench(A,{tasks:workspaceState(A).tasks}).state,'empty','Autosaved form inputs are not workflow operations')
  const legacyKey=`workbench-entry:${keyFor(A)}:draft-${taskId}`
  owned.set(legacyKey,{id:`draft-${taskId}`,group:`draft-${taskId}`,version:1,createdAt:'2026-12-08T00:00:00Z',updatedAt:'2026-12-08T00:00:00Z',phase:'draft',view:{...fixture(),title:'操作草稿',summary:'草稿已保存，尚未执行'}})
  assert.equal(readWorkbench(A).state,'empty','Previously persisted draft steps are hidden too')
  assert.ok(owned.get(legacyKey),'Read projection preserves historical storage and editable drafts')
  assert.equal(workspaceState(B).tasks.length,0)
  assert.equal(workspaceState({...A,session:{...A.session,lane:'other'}}).tasks.length,0)
  const prepare=defineOperation({name:'posttrain_upload_prepare',description:'Synthetic shared prepare',parameters:Type.Object({projectId:Type.String(),path:Type.String()}),meta:{isReadOnly:false,isDestructive:false,isConcurrencySafe:false,isOpenWorld:false,replay:'idempotent',requiresApproval:'never'},async execute(input){return{content:[],structured:{runId:'33333333-3333-4333-8333-333333333333',specDigest:'a'.repeat(64),phase:'prepared',kind:'upload'}}}})
  await prepare.execute({...args,path:'from-conversation.jsonl'},A)
  const changed=workspaceState(A).selectedTask
  assert.equal(changed.id,taskId);assert.equal(changed.source,'conversation');assert.equal(changed.args.path,'from-conversation.jsonl');assert.equal(changed.canExecute,true)
  assert.throws(()=>saveDraft({...A,origin:'visual'},{taskId,expectedRevision:1,tool:prepare.name,args}),/REVISION_CONFLICT/)
  saveDraft({...A,origin:'visual'},{taskId,expectedRevision:changed.revision,tool:prepare.name,args:{...args,path:'edited-after-prepare.jsonl'}})
  assert.equal(workspaceState(A).selectedTask.canExecute,false,'Editing cannot execute a request prepared from old inputs')
  const training=defineOperation({name:'posttrain_training_prepare',description:'Synthetic training preparation only',parameters:Type.Object({}),meta:{isReadOnly:false,isDestructive:false,isConcurrencySafe:false,isOpenWorld:false,replay:'idempotent',requiresApproval:'never'},async execute(){return{content:[],structured:{id:'44444444-4444-4444-8444-444444444444',digest:'b'.repeat(64),phase:'prepared',kind:'training',spec:{trainingOptions:{learning_rate:0.001}}}}}})
  await training.execute({},A);assert.equal(workspaceState(A).selectedTask.run.specDigest,'b'.repeat(64));assert.equal(workspaceState(A).selectedTask.run.platformDefaults,false);assert.equal(workspaceState(A).selectedTask.canExecute,true)
  let release;const gate=new Promise(resolve=>{release=resolve})
  const delayed=defineOperation({name:'posttrain_training_prepare',description:'Synthetic delayed prepare',parameters:Type.Object({}),meta:{isReadOnly:false,isDestructive:false,isConcurrencySafe:false,isOpenWorld:false,replay:'idempotent',requiresApproval:'never'},async execute(){await gate;return{content:[],structured:{id:'55555555-5555-4555-8555-555555555555',digest:'c'.repeat(64),phase:'prepared',kind:'training',spec:{}}}}})
  const original=workspaceState(A).selectedTask, pending=delayed.execute({},A)
  saveDraft({...A,origin:'visual'},{taskId:original.id,expectedRevision:original.revision,tool:original.tool,args:{}})
  release();await pending
  assert.equal(workspaceState({...A,workbenchTaskId:original.id}).selectedTask.revision,original.revision+1,'Late prepare cannot overwrite a newer saved draft')
  assert.notEqual(workspaceState(A).selectedTask.id,original.id,'Late prepare gets its own result task')
  const before=workspaceState(A)
  assert.equal(workspaceState(B).tasks.length,0);assert.deepEqual(workspaceState(A),before,'Readers never mutate drafts')
})

test('UI requests bind authenticated session and actor, refuse stale drafts and never replace native approval with input flags',async()=>{
  const {uiServices}=await import('../src/ui/actions.ts')
  const {defineOperation}=await import('../src/operations/context.ts')
  const {workspaceState,saveDraft}=await import('../src/operations/workspace.ts')
  const {Type}=await import('@sinclair/typebox')
  const {checkServiceDef}=await import('@agnes/extension-api')
  const managed=store(),owned=store(),signal=new AbortController().signal
  const actor={id:'synthetic-user',org:'local',role:'user',deptPath:[],attrs:{}}
  let effects=0
  const tool=defineOperation({name:'synthetic_effect',description:'Synthetic controlled effect',parameters:Type.Object({value:Type.String()},{additionalProperties:false}),meta:{isReadOnly:false,isDestructive:true,isConcurrencySafe:false,isOpenWorld:true,replay:'idempotent',requiresApproval:'always'},async execute(){effects++;return{content:[],structured:{done:true}}}})
  const all=uiServices(async()=>({uiStore:managed}),[tool],(ticket,c)=>({store:c.store,session:ticket.session,signal:c.signal,fs:{},timeoutMs:1000,approval:c.admission?.approval,tools:{invoke:async()=>assert.fail('No side tools')},origin:'visual',workbenchTaskId:ticket.taskId}))
  for(const service of all)assert.equal(checkServiceDef(service).ok,true,service.name)
  const get=name=>all.find(s=>s.name===`posttrain.ui.${name}`)
  const base={signal,source:'client-web',actor,session:{key:'A',lane:'main',workspaceRoot:'/synthetic',turn:0,step:0},store:owned}
  const bind=(args,over={})=>get('bind').handler({operationId:crypto.randomUUID(),taskId:'11111111-1111-4111-8111-111111111111',expectedRevision:0,tool:tool.name,args,action:'invoke',...over},base)
  assert.deepEqual(await bind({value:'x',approved:true}),{error:'UI_INPUT_INVALID'})
  const request=await bind({value:'x'})
  assert.equal(request.service,'posttrain.ui.execute')
  await assert.rejects(get('execute').handler({ticketId:request.ticketId},base),/NATIVE_APPROVAL/)
  assert.equal(effects,0)
  await assert.rejects(get('execute').prepare({ticketId:request.ticketId},{...base,actor:{...actor,id:'other'}}),/DENIED/)
  const prepared=await get('execute').prepare({ticketId:request.ticketId},base)
  const proof={operationId:request.operationId,prepared,approval:{requestId:'synthetic-approval',subjectRevision:'fixed',answeredBy:actor}}
  await get('execute').handler({ticketId:request.ticketId},{...base,admission:proof})
  assert.equal(effects,1)
  saveDraft({...base,origin:'visual'}, {taskId:'11111111-1111-4111-8111-111111111111',expectedRevision:0,tool:tool.name,args:{value:'latest'}})
  const stale=await bind({value:'another'})
  await assert.rejects(get('execute').prepare({ticketId:stale.ticketId},base),/REVISION_CONFLICT/)
  assert.equal(effects,1);assert.equal(workspaceState({...base,session:{...base.session,key:'B'}}).tasks.length,0)
})

test('independent console owns tasks without sessions, associates exact records and retains isolation and native approval',async()=>{
  const {consoleServices,requireConsole}=await import('../src/operations/console.ts')
  const {uiServices}=await import('../src/ui/actions.ts')
  const {defineOperation,invokeOperation}=await import('../src/operations/context.ts')
  const {saveDraft,workspaceState}=await import('../src/operations/workspace.ts')
  const {Type}=await import('@sinclair/typebox')
  const {checkServiceDef}=await import('@agnes/extension-api')
  const owned=store(),managed=store(),signal=new AbortController().signal,actor={id:'console-user',org:'local',role:'user',deptPath:[],attrs:{}}
  const base={store:owned,signal,actor,source:'client-web',admission:{operationId:crypto.randomUUID()},fs:{stat:()=>assert.fail('No Host filesystem'),read:()=>assert.fail('No Host filesystem')}}
  const services=consoleServices(async scope=>!!owned.get(scope),async()=>({uiStore:managed}))
  const service=name=>services.find(s=>s.name==='posttrain.console.'+name)
  for(const def of services)assert.equal(checkServiceDef(def).ok,true,def.name)
  const {workspace}=await service('create').handler({title:'Independent task'},base)
  assert.equal('session' in workspace,false)
  assert.equal((await service('open').handler({},base)).workspace.id,workspace.id,'Default console reuses the existing independent space')
  assert.equal((await service('open').handler({},base)).workspace.id,workspace.id,'Reopening without a session is idempotent')
  assert.equal((await service('list').handler({},base)).workspaces.length,1)
  const other={...base,actor:{...actor,id:'another-user'}}
  assert.equal((await service('list').handler({},other)).workspaces.length,0)
  assert.throws(()=>requireConsole(other,workspace.id),/DENIED/)
  let effects=0
  const tool=defineOperation({name:'posttrain_upload_prepare',description:'Synthetic operation through the same domain executor',parameters:Type.Object({path:Type.String()}),meta:{isReadOnly:false,isDestructive:false,isConcurrencySafe:false,isOpenWorld:false,replay:'idempotent',requiresApproval:'never'},async execute(input,context){assert.equal((await context.fs.stat(input.path)).size,3);return {content:[],structured:{runId:'66666666-6666-4666-8666-666666666666',specDigest:'d'.repeat(64),phase:'prepared',kind:'upload'}}}})
  const controlled=defineOperation({name:'synthetic_effect',description:'Synthetic native-approved operation',parameters:Type.Object({}),meta:{isReadOnly:false,isDestructive:true,isConcurrencySafe:false,isOpenWorld:true,replay:'idempotent',requiresApproval:'always'},async execute(){effects++;return {content:[],structured:{done:true}}}})
  const defs=uiServices(async()=>({uiStore:managed}),[tool,controlled],(ticket,c)=>({store:c.store,operationScope:ticket.scope,session:ticket.session,signal:c.signal,fs:c.fs,timeoutMs:1000,approval:c.admission?.approval,tools:{invoke:async()=>assert.fail('No external API')},origin:'visual',workbenchTaskId:ticket.taskId}))
  const ui=name=>defs.find(s=>s.name===name)
  const fileId=crypto.randomUUID(),taskId=crypto.randomUUID()
  const picked=await ui('posttrain.console.ingest').handler({workspaceId:workspace.id,fileId,name:'data.jsonl',size:3,sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',offset:0,data:'YWJj'},base)
  assert.equal(picked.localOnly,true)
  assert.match(picked.path,/posttrain-file:/)
  const bind=async(name,args,action='invoke',expectedRevision=0,context=base)=>ui('posttrain.console.bind').handler({workspaceId:workspace.id,operationId:crypto.randomUUID(),taskId,expectedRevision,tool:name,args,action},context)
  const denied=await bind(tool.name,{path:picked.path},'invoke',0,other);assert.match(denied.error,/DENIED/)
  assert.equal((await bind(tool.name,{path:'/arbitrary/secret'})).error,'CONSOLE_PICK_FILE_REQUIRED')
  const ticket=await bind(tool.name,{path:picked.path})
  const prepared=await ui(ticket.service).handler({ticketId:ticket.ticketId},{...base,admission:{operationId:ticket.operationId}})
  assert.equal(prepared.result.structured.phase,'prepared')
  assert.equal(workspaceState({store:owned,operationScope:workspace.scope}).tasks.length,1)
  const query=workbenchReadService(async()=>({training:{list:()=>[]},cloud:{list:()=>[]}}),true)
  assert.equal((await query.handler({workspaceId:workspace.id},base)).controls.selectedTask.id,taskId)
  await assert.rejects(query.handler({workspaceId:workspace.id},other),/DENIED/)
  // The session is supplied by the Host to the session effect, never accepted as an input field.
  const A={...base,session:{key:'A',lane:'main',workspaceRoot:'/synthetic'}}
  const associate=async(workspaceId,c)=>{const ticket=await service('link').handler({workspaceId},{...c,store:undefined});return service('connect').handler({ticketId:ticket.ticketId},{...c,session:undefined,admission:{operationId:ticket.operationId}})}
  await associate(workspace.id,A)
  assert.equal(keyFor(A),workspace.scope)
  assert.equal(workspaceState(A).selectedTask.id,taskId)
  assert.equal(workspaceState({...A,session:{...A.session,key:'B'}}).tasks.length,0)
  assert.equal(workspaceState({...A,session:{...A.session,lane:'other'}}).tasks.length,0)
  const latest=workspaceState(A).selectedTask
  saveDraft({...A,origin:'conversation'},{taskId,expectedRevision:latest.revision,tool:tool.name,args:{path:'conversation-edit'}})
  assert.equal((await query.handler({workspaceId:workspace.id},base)).controls.selectedTask.args.path,'conversation-edit')
  const record=await bind(controlled.name,{},'invoke',workspaceState(A).selectedTask.revision)
  const execute=ui('posttrain.ui.execute')
  await assert.rejects(execute.handler({ticketId:record.ticketId},base),/NATIVE_APPROVAL/)
  const frozen=await execute.prepare({ticketId:record.ticketId},base)
  const native={operationId:record.operationId,prepared:frozen,approval:{requestId:'native-console',subjectRevision:'revision',answeredBy:actor}}
  await execute.handler({ticketId:record.ticketId},{...base,admission:native});assert.equal(effects,1)
  await execute.handler({ticketId:record.ticketId},{...base,admission:native});assert.equal(effects,1,'Receipt replays cannot repeat effects')
  const {workspace:second}=await service('create').handler({title:'Other task'},base)
  await assert.rejects(associate(second.id,A),/HAS_RECORDS/)
  assert.equal(keyFor(A),workspace.scope,'A populated conversation cannot be redirected')
  const independent=(await service('open').handler({},base)).workspace
  assert.notEqual(independent.scope,workspace.scope,'The default console must not inherit a previously linked session scope')
  assert.equal(keyFor(A),workspace.scope,'Opening the independent console preserves the historical association')
})


test('approval waiting reads the native decision and resumes only the original operation after it ends',async()=>{
  const {waitEffectReceipt}=await import('../src/ui/effect-receipt.ts')
  for(const outcome of ['completed','refused','unknown']){
    const request={service:'posttrain.ui.execute',input:{ticketId:'synthetic-ticket'},operationId:'original-operation'}
    const waiting={state:'approval-required',operationId:request.operationId,decision:{id:'original-decision'}}
    let checks=0,dispatches=0,reads=0
    const ctx={agnes:{async call(method,input){assert.equal(method,'_agnes/v1/profile.decisions.list');assert.deepEqual(input,{});checks++;return {decisions:checks<=3?[{handle:{id:'other-decision'}},{handle:waiting.decision}]:[]}}},profile:{services:{async effect(service,input,options){assert.equal(checks,4,'No resubmission while the original decision remains pending');assert.equal(service,request.service);assert.deepEqual(input,request.input);assert.equal(options.operationId,request.operationId);dispatches++;return outcome==='completed'?{state:'running'}:{state:outcome}},async readOperation(service,id){assert.equal(service,request.service);assert.equal(id,request.operationId);reads++;return {state:'completed',output:{done:true}}}}}}
    const result=await waitEffectReceipt(ctx,request,waiting,{valid:()=>true,onWait:()=>{},delay:async()=>{}})
    assert.equal(result.state,outcome);assert.equal(dispatches,1);assert.equal(reads,outcome==='completed'?1:0)
  }
  for(const failure of ['unavailable','revoked','missing-handle','full-list','inconsistent']){
    let live=true,dispatches=0
    const receipt={state:'approval-required',decision:failure==='missing-handle'?undefined:{id:'one'}}
    const ctx={agnes:{async call(){if(failure==='unavailable')throw Error('offline');return {decisions:failure==='full-list'?Array.from({length:1000},(_,n)=>({handle:{id:String(n)}})):[]}}},profile:{services:{async effect(){dispatches++;return receipt},async readOperation(){assert.fail('Pending approval is not polled through an effect')}}}}
    await assert.rejects(waitEffectReceipt(ctx,{service:'posttrain.ui.execute',input:{ticketId:'one'},operationId:'same'},receipt,{valid:()=>live,onWait:()=>{},delay:async()=>{if(failure==='revoked')live=false}}))
    assert.equal(dispatches,failure==='inconsistent'?1:0,'An unavailable decision must not cause repeated effect submissions')
  }
})
