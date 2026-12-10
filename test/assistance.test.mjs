import {test} from 'node:test'
import assert from 'node:assert/strict'
import {AssistCoordinator} from '../src/assist/coordinator.ts'
import {TaskMonitor} from '../src/assist/monitor.ts'
import {assistanceTools,assistanceServices} from '../src/assist/entry.ts'
import {bindingKey,assistBindingKey,keyFor,sessionScope} from '../src/planning/state.ts'
import {workspaceState,saveDraft} from '../src/operations/workspace.ts'
import {checkServiceDef,defaultToolPolicy} from '@agnes/extension-api'
const id='11111111-1111-4111-8111-111111111111',workspace='22222222-2222-4222-8222-222222222222',taskId='33333333-3333-4333-8333-333333333333'
const target={kind:'training',projectId:workspace,taskId},other={kind:'deployment',projectId:id,taskId:id}
const signal=()=>new AbortController().signal
function store(){const map=new Map();return {map,get:k=>structuredClone(map.get(k)),set:(k,v)=>map.set(k,structuredClone(v)),delete:k=>map.delete(k),transaction:f=>f(),scan:({prefix})=>({rows:[...map].filter(([k])=>k.startsWith(prefix)).map(([key,value])=>({key,value:structuredClone(value)}))})}}
function fixture(){const owned=store(),domain=store(),wakes=[],state={phase:'running',kind:'training',id,remoteId:taskId,attempt:1,spec:{projectId:workspace,modelId:workspace,modelName:'Synthetic',datasetId:workspace}},input={owner:'owner',scope:'shared',workspaceId:workspace,taskId,runId:id,kind:'training'};let auth=true,reads=0,denied=false,pause
 const runtime={training:{get(scope,run){assert.equal(scope,'shared');assert.equal(run,id);return structuredClone(state)}},cloud:{get(scope,run){return structuredClone({...state,id:run,input:{operation:'deployment',projectId:workspace}})}}}
 const wakePort={async enqueue(request){wakes.push(request);return {wakeId:'wake-'+wakes.length,state:'queued'}},async read(id){return {wakeId:id,state:'delivered'}}}
 const api=async(path,init)=>{reads++;assert.equal(init.method??'GET','GET');if(denied)throw Error('PROJECT_ACCESS_DENIED');if(pause)await pause(init.signal);const task=path.split('/').at(-1),kind=path.split('/').at(-2);return {workloadId:task,projectId:path.split('/')[3],kind,state:state.phase,phase:state.phase,terminal:['succeeded','failed'].includes(state.phase),pollAfterSeconds:5}}
 const monitor=new TaskMonitor(owned,wakePort,api,signal(),()=>auth)
 const create=()=>new AssistCoordinator(owned,wakePort,runtime,signal(),()=>auth,()=>{},monitor)
 const c={store:domain,session:{key:'ordinary-chat',lane:'main'}}
 const due=()=>{for(const [key,row]of owned.map)if(key.startsWith('task-watch:'))owned.set(key,{...row,nextAt:0})}
 return {assist:create(),create,monitor,owned,domain,wakes,state,input,c,due,setAuth:v=>auth=v,setDenied:v=>denied=v,setPause:v=>pause=v,reads:()=>reads,runtime}
}
test('handoff creates an ordinary chat without importing manual drafts or binding future tools',async()=>{
 const f=fixture(),row=f.assist.request(f.input);f.assist.request(f.input)
 assert.equal(f.assist.list('shared','owner').length,1);assert.equal(row.launchPending,true)
 const plan=f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training')
 f.assist.launch(row.id,'owner','failed');assert.equal(f.assist.list('shared','owner')[0].error,'ASSIST_CHAT_CREATION_FAILED')
 const again=f.assist.launch(row.id,'owner','prepare','/another');assert.equal(again.sessionId,plan.sessionId);assert.equal(again.cwd,plan.cwd)
 const chat={...f.c,session:{key:plan.sessionId,lane:'main'}}
 assert.throws(()=>f.assist.launch(row.id,'another','created',undefined,plan.sessionId),/ACCESS_DENIED/)
 f.assist.launch(row.id,'owner','created',undefined,plan.sessionId)
 saveDraft({store:f.domain,operationScope:'shared'},{taskId,expectedRevision:0,tool:'posttrain_plan',args:{goal:'Manual draft'}})
 const watched=await f.assist.watch(chat,{bind:async()=>({bindingId:'watch'})},signal(),row.id)
 assert.deepEqual(watched.task,target);assert.equal(keyFor(chat),sessionScope(plan.sessionId,'main'))
 assert.equal(workspaceState(chat).selectedTask,null)
 saveDraft(chat,{taskId:id,expectedRevision:0,tool:'posttrain_plan',args:{goal:'Another task requested in chat'}})
 assert.equal(workspaceState(chat).selectedTask.args.goal,'Another task requested in chat')
 assert.equal(workspaceState({store:f.domain,operationScope:'shared'}).selectedTask.args.goal,'Manual draft')
 assert.equal(f.domain.get(bindingKey(plan.sessionId)),undefined);assert.equal(f.domain.get(assistBindingKey(plan.sessionId)),undefined)
 await f.assist.kickoff(row.id,'owner',plan.sessionId,{bind:async()=>({bindingId:'start'})},signal())
 assert.deepEqual(f.wakes.at(-1).event.data.task,target);assert.equal(f.assist.list('shared','owner')[0].state,'handed-off')
 assert.throws(()=>f.assist.stop(row.id,'owner'),/HANDOFF_COMPLETE/)
 assert.equal(f.assist.list('shared','another').length,0)
})
test('one conversation tracks multiple explicit tasks; watch ids remain session-owned and account authorization is rechecked',async()=>{
 const f=fixture(),a=await f.monitor.watch(f.c,{bind:async()=>({bindingId:'a'})},signal(),target),b=await f.monitor.watch(f.c,{bind:async()=>({bindingId:'b'})},signal(),other)
 assert.notEqual(a.watchId,b.watchId);await assert.rejects(f.monitor.status(f.c,signal()),/TASK_REQUIRED/)
 assert.deepEqual((await f.monitor.status(f.c,signal(),b.watchId)).task,other)
 await assert.rejects(f.monitor.status({...f.c,session:{key:'foreign',lane:'main'}},signal(),a.watchId),/ACCESS_DENIED/)
 await assert.rejects(f.monitor.status({...f.c,session:{key:f.c.session.key,lane:'child'}},signal(),a.watchId),/ACCESS_DENIED/)
 f.setDenied(true);await assert.rejects(f.monitor.status(f.c,signal(),a.watchId),/ACCESS_DENIED/)
 await assert.rejects(f.monitor.watch(f.c,{bind:async()=>assert.fail('Permission denial must precede wake binding')},signal(),target),/ACCESS_DENIED/)
 f.setDenied(false);f.monitor.stop(f.c,a.watchId)
 assert.equal((await f.monitor.status(f.c,signal(),b.watchId)).state,'tracking')
 assert.equal(keyFor(f.c),sessionScope(f.c.session.key,'main'))
})
test('conversation notifications survive loss of the handoff receipt, deduplicate events and pause on logout',async()=>{
 const f=fixture(),row=f.assist.request(f.input),plan=f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training')
 f.assist.launch(row.id,'owner','created',undefined,plan.sessionId)
 const chat={...f.c,session:{key:plan.sessionId,lane:'main'}},watched=await f.assist.watch(chat,{bind:async()=>({bindingId:'a'})},signal(),row.id)
 f.owned.delete('assist:'+row.id)
 f.setAuth(false);const reads=f.reads();f.due();await f.monitor.tick();assert.equal(f.reads(),reads)
 f.setAuth(true);f.state.phase='exporting';await f.monitor.tick();await f.monitor.tick();await f.monitor.tick()
 assert.equal(f.wakes.length,1);assert.deepEqual(f.wakes[0].event.data.task,target)
 f.state.phase='succeeded';f.due();await f.monitor.tick();await f.monitor.tick();await f.monitor.tick()
 assert.equal(f.wakes.length,2);assert.equal((await f.monitor.status(chat,signal(),watched.watchId)).terminal,true)
 f.monitor.stop(chat,watched.watchId);f.state.phase='running';f.due();await f.monitor.tick();assert.equal(f.wakes.length,2)
 assert.equal((await f.monitor.status(chat,signal(),watched.watchId)).state,'stopped')
})
test('legacy automatic and manual scope keys cannot affect ordinary tools',async()=>{
 const f=fixture();f.domain.set(assistBindingKey(f.c.session.key),{scope:'shared',taskId})
 assert.equal(keyFor(f.c),sessionScope(f.c.session.key,'main'))
 f.domain.set(bindingKey(f.c.session.key),{scope:'user-explicit-space'})
 assert.equal(keyFor(f.c),sessionScope(f.c.session.key,'main'))
 const services=assistanceServices(async()=>({assist:f.assist,monitor:f.monitor}));for(const service of services)assert.equal(checkServiceDef(service).ok,true,service.name)
 const tools=assistanceTools(async()=>({assist:f.assist,monitor:f.monitor})),watch=tools.find(t=>t.name==='posttrain_assist_watch')
 const context={...f.c,signal:signal(),wake:{bind:async()=>({bindingId:'a'})}}
 await assert.rejects(watch.execute({task:target,assistanceId:id},context),/AMBIGUOUS/)
 const observed=await watch.execute({task:other},context);assert.deepEqual(observed.structured.task,other)
})
test('accepted intent survives the browser and does not create a chat for unaccepted work',async()=>{
 const f=fixture();f.state.remoteId=null;f.state.phase='prepared';f.assist.prepareRequest(f.input);await f.assist.tick();assert.equal(f.assist.list('shared','owner').length,0)
 f.state.remoteId=taskId;f.state.phase='queued';const recovered=f.create();await recovered.tick();assert.equal(recovered.list('shared','owner')[0].state,'awaiting-session')
 f.setAuth(false);f.state.phase='succeeded';await recovered.tick();assert.equal(recovered.list('shared','owner')[0].unread,false)
 f.setAuth(true);await recovered.tick();assert.equal(recovered.list('shared','owner')[0].unread,true);assert.equal(f.reads(),0)
})
test('monitor shutdown aborts observation and stopped subscriptions cannot be revived by a late read',async()=>{
 const f=fixture(),a=await f.monitor.watch(f.c,{bind:async()=>({bindingId:'a'})},signal(),target)
 let release,entered
 const started=new Promise(resolve=>entered=resolve)
 f.setPause(async()=>{entered();await new Promise(resolve=>release=resolve)})
 f.due();const pending=f.monitor.tick();await started;f.monitor.stop(f.c,a.watchId);release();await pending
 assert.equal(f.wakes.length,0);assert.equal((await f.monitor.status(f.c,signal(),a.watchId)).state,'stopped')
 const g=fixture();await g.monitor.watch(g.c,{bind:async()=>({bindingId:'b'})},signal(),target)
 let observing;const began=new Promise(resolve=>observing=resolve)
 g.setPause(async signal=>{observing();await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))})
 g.due();g.monitor.start();await began;await g.monitor.close();assert.equal(g.wakes.length,0)
})
test('accepted tasks pre-register tracking under opt-in, localize system events and expose a read-only first query',async()=>{
 for(const locale of ['en','zh-CN'])for(const phase of ['pending','queued','waiting_resources','scheduling']){
  const f=fixture();f.state.phase=phase
  const row=f.assist.request(f.input),plan=f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training',undefined,locale)
  assert.equal(plan.title,(locale==='en'?'Training':'训练')+' · '+taskId.slice(0,8))
  f.assist.launch(row.id,'owner','created',undefined,plan.sessionId)
  const wake={bind:async()=>({bindingId:'native-start'})}
  const started=await f.assist.kickoff(row.id,'owner',plan.sessionId,wake,new AbortController().signal)
  assert.equal(started.queued,true);assert.equal(f.reads(),0);assert.equal(f.wakes.length,1)
  assert.equal(f.wakes[0].event.name,'posttrain.assist.started');assert.equal(f.wakes[0].event.data.assistanceId,row.id);assert.deepEqual(f.wakes[0].event.data.task,target)
  assert.match(f.wakes[0].event.data.instruction,/posttrain_assist_status/)
  const first=f.wakes[0].event,chat={...f.c,session:{key:plan.sessionId,lane:'main'}}
  assert.equal(first.data.locale,locale);assert.equal(first.summary,(locale==='en'?'Training':'训练')+' · '+taskId.slice(0,8))
  assert.match(first.data.instruction,locale==='en'?/Reply in English/:/Reply in Simplified Chinese/)
  const tool=assistanceTools(async()=>({assist:f.assist,monitor:f.monitor})).find(t=>t.name==='posttrain_assist_status')
  assert.equal(tool.meta.isReadOnly,true);assert.equal(tool.meta.deferLoading,false)
  assert.equal(defaultToolPolicy.decide({call:{name:tool.name,args:{watchId:first.data.watchId}},policy:tool.meta,tainted:true,fullAccess:false,approvalMode:'manual'},signal()).effect,'allow')
  assert.equal((await tool.execute({watchId:first.data.watchId},{...chat,signal:signal()})).structured.observation.state,phase)
  f.state.phase='succeeded';f.due();await f.monitor.tick()
  assert.equal(f.wakes[1].event.data.locale,locale)
  assert.equal(f.wakes[1].event.summary,locale==='en'?'Post-training task status updated':'后训练任务状态已更新')
  await f.create().kickoff(row.id,'owner',plan.sessionId,wake,new AbortController().signal)
  assert.equal(f.wakes.filter(w=>w.event.name==='posttrain.assist.started').length,1,'Restart/retry must not start another turn')
  assert.equal(f.assist.list('shared','owner')[0].launchPending,false)
  await assert.rejects(f.assist.kickoff(row.id,'owner','another-chat',wake,new AbortController().signal),/ACCESS_DENIED/)
 }
 const f=fixture();f.state.remoteId=null;f.state.phase='unknown';assert.throws(()=>f.assist.request(f.input),/NOT_SUBMITTED/)
 f.assist.prepareRequest(f.input);await f.assist.tick();assert.equal(f.assist.list('shared','owner').length,0)
})
test('kickoff refuses missing authority and stopping during bind prevents an initial wake',async()=>{
 const f=fixture(),row=f.assist.request(f.input),plan=f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training');f.assist.launch(row.id,'owner','created',undefined,plan.sessionId)
 await assert.rejects(f.assist.kickoff(row.id,'owner',plan.sessionId,undefined,new AbortController().signal),/WAKE_UNAVAILABLE/)
 await assert.rejects(f.assist.kickoff(row.id,'another-owner',plan.sessionId,{bind:async()=>({bindingId:'x'})},new AbortController().signal),/ACCESS_DENIED/)
 await assert.rejects(f.assist.kickoff(row.id,'owner',plan.sessionId,{bind:async()=>{f.assist.stop(row.id,'owner');return {bindingId:'x'}}},new AbortController().signal),/STOPPED/)
 assert.equal(f.wakes.length,0)
 const denied=fixture(),dr=denied.assist.request(denied.input),dp=denied.assist.launch(dr.id,'owner','prepare','/synthetic/Post-training')
 denied.assist.launch(dr.id,'owner','created',undefined,dp.sessionId);denied.setDenied(true)
 await denied.assist.kickoff(dr.id,'owner',dp.sessionId,{bind:async()=>({bindingId:'deny'})},signal())
 const event=denied.wakes[0].event,chat={...denied.c,session:{key:dp.sessionId,lane:'main'}}
 assert.equal(denied.reads(),0,'Accepted tasks start even before telemetry exists')
 await assert.rejects(denied.monitor.status(chat,signal(),event.data.watchId),/ACCESS_DENIED/)
 denied.due();await denied.monitor.tick();const saved=denied.owned.scan({prefix:'task-watch:'}).rows[0].value
 assert.equal(saved.observation.source,'submission-receipt');assert.equal(saved.error,'PROJECT_ACCESS_DENIED')
})

test('a verified startup refusal permits a fresh native command without changing the task or chat',async()=>{
 const f=fixture(),row=f.assist.request(f.input),first=f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training')
 f.assist.launch(row.id,'owner','created',undefined,first.sessionId)
 const wake={bind:async()=>({bindingId:'native-start'})}
 await f.assist.kickoff(row.id,'owner',first.sessionId,wake,new AbortController().signal)
 const record=f.owned.get('assist:'+row.id);record.startWakeState='refused';record.inputQueued=false;f.owned.set('assist:'+row.id,record)
 await assert.rejects(f.assist.kickoff(row.id,'owner',first.sessionId,wake,new AbortController().signal),/RETRY_REQUIRED/)
 const second=f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training')
 assert.equal(second.sessionId,first.sessionId);assert.notEqual(second.startCommandId,first.startCommandId)
 assert.equal(f.assist.launch(row.id,'owner','prepare','/synthetic/Post-training').startCommandId,second.startCommandId)
 await f.assist.kickoff(row.id,'owner',first.sessionId,wake,new AbortController().signal)
 assert.notEqual(f.wakes[0].idempotencyKey,f.wakes[1].idempotencyKey)
 assert.equal(f.state.remoteId,taskId)
})
