import {test} from 'node:test'
import assert from 'node:assert/strict'
import {AssistCoordinator} from '../src/assist/coordinator.ts'
import {TaskMonitor} from '../src/assist/monitor.ts'
import {assistanceTools,assistanceServices} from '../src/assist/entry.ts'
import {consoleActor,consoleServices} from '../src/operations/console.ts'
import {loginService} from '../src/auth/gate.ts'
import {RequestError} from '../src/training/http.ts'
import {uiServices} from '../src/ui/actions.ts'
import {workbenchReadService} from '../src/ui/read.ts'
import {TrainingEngine} from '../src/training/engine.ts'
import {trainingTools} from '../src/training/tools.ts'
import {defineOperation} from '../src/operations/context.ts'
import {Type} from '@sinclair/typebox'
import {bindingKey,assistBindingKey,keyFor,sessionScope} from '../src/planning/state.ts'
import {workspaceState,saveDraft} from '../src/operations/workspace.ts'
import {checkServiceDef,defaultToolPolicy} from '@agnes/extension-api'
const id='11111111-1111-4111-8111-111111111111',workspace='22222222-2222-4222-8222-222222222222',taskId='33333333-3333-4333-8333-333333333333'
const target={kind:'training',projectId:workspace,taskId},other={kind:'deployment',projectId:id,taskId:id}
const signal=()=>new AbortController().signal
function store(){const map=new Map();return {map,get:k=>structuredClone(map.get(k)),set:(k,v)=>map.set(k,structuredClone(v)),delete:k=>map.delete(k),transaction:f=>f(),scan:({prefix})=>({rows:[...map].filter(([k])=>k.startsWith(prefix)).map(([key,value])=>({key,value:structuredClone(value)}))})}}
function fixture(scope='shared'){const owned=store(),domain=store(),wakes=[],state={phase:'running',kind:'training',id,remoteId:taskId,attempt:1,spec:{projectId:workspace,modelId:workspace,modelName:'Synthetic',datasetId:workspace}},input={owner:'owner',scope,workspaceId:workspace,taskId,runId:id,kind:'training'};let auth=true,reads=0,denied=false,pause
 const runtime={training:{get(runScope,run){assert.equal(runScope,scope);assert.equal(run,id);return structuredClone(state)}},cloud:{get(runScope,run){assert.equal(runScope,scope);return structuredClone({...state,id:run,input:{operation:'deployment',projectId:workspace}})}}}
 const wakePort={async enqueue(request){wakes.push(request);return {wakeId:'wake-'+wakes.length,state:'queued'}},async read(id){return {wakeId:id,state:'delivered'}}}
 const api=async(path,init)=>{reads++;assert.equal(init.method??'GET','GET');if(denied)throw Error('PROJECT_ACCESS_DENIED');if(pause)await pause(init.signal);if(path.endsWith('/results'))return state.output??{version_id:id,manifest_sha256:'a'.repeat(64)};const task=path.split('/').at(-1),kind=path.split('/').at(-2);return {workloadId:task,projectId:path.split('/')[3],kind,state:state.phase,phase:state.phase,terminal:['succeeded','failed'].includes(state.phase),pollAfterSeconds:5,...state.telemetry}}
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
 assert.equal((await f.monitor.status(chat,signal(),watched.watchId)).observation.outputModelVersionId,id)
 f.state.output={jobId:id,version_id:id,manifest_sha256:'a'.repeat(64)}
 assert.equal((await f.monitor.status(chat,signal(),watched.watchId)).observation.outputModelVersionId,undefined)
 f.monitor.stop(chat,watched.watchId);f.state.phase='running';f.due();await f.monitor.tick();assert.equal(f.wakes.length,2)
 assert.equal((await f.monitor.status(chat,signal(),watched.watchId)).state,'stopped')
})
test('status adds diagnostic guidance only on failure or a current scheduling blocker',async()=>{
 const guides={monitoring:'monitor only',training:'train only',deployment:'deploy only',diagnostics:'diagnose'}
 const diagnostic=fixture()
 const check=assistanceTools(async()=>({monitor:diagnostic.monitor}),guides).find(t=>t.name==='posttrain_assist_status')
 const advice=async task=>(await check.execute({task},{...diagnostic.c,signal:signal()})).structured.replyGuide
 diagnostic.state.telemetry={lastError:{code:'historical'},reason:{code:'metric_samples_stale'}}
 assert.equal(await advice(target),'monitor only\ntrain only')
 diagnostic.state.phase='failed'
 assert.equal(await advice(target),'monitor only\ntrain only\ndiagnose')
 diagnostic.state.phase='queued'
 diagnostic.state.telemetry={schedulingBlocker:{code:'gpu_count_unavailable'}}
 assert.equal(await advice(other),'monitor only\ndeploy only\ndiagnose')
 diagnostic.state.telemetry.schedulingBlocker.historical=true
 assert.equal(await advice(other),'monitor only\ndeploy only')
 diagnostic.state.telemetry.schedulingBlocker.historical=false
 diagnostic.state.phase='succeeded'
 assert.equal(await advice(other),'monitor only\ndeploy only')
})
test('first useful series wakes a running task once, even across missing and rolling windows',async()=>{
 const f=fixture()
 const sample=async(count,start=1)=>{
   f.state.telemetry={series:[{name:'new_metric',points:Array.from({length:count},(_,i)=>({step:start+i,value:i/2}))}]}
   f.due();await f.monitor.tick();await f.monitor.tick()
 }
 const {watchId}=await f.monitor.watch(f.c,{bind:async()=>({bindingId:'watch'})},signal(),target)
 await sample(1);await sample(4)
 // Older versions offered a chart even for four points. Do not mark it notified.
 for(const [key,row] of f.owned.map)if(key.startsWith('task-watch:')){
   delete row.metricWindowNotified
   row.observation.replyCharts=[{sampleCount:4,firstStep:1,lastStep:4}]
   f.owned.set(key,row)
 }
 assert.equal(f.wakes.length,0)
 await sample(48)
 assert.equal(f.wakes.length,1)
 assert.equal(f.wakes[0].event.data.firstMetricWindow,true)
 assert.match(f.wakes[0].event.data.instruction,/include.*chart/i)
 const guides={monitoring:'monitor only',training:'train only',deployment:'deploy only'}
 const tool=assistanceTools(async()=>({monitor:f.monitor}),guides).find(t=>t.name==='posttrain_assist_status')
 const read=async input=>(await tool.execute(input,{...f.c,signal:signal()})).structured
 const status=await read({watchId:f.wakes[0].event.data.watchId})
 assert.equal(status.watchId,watchId)
 assert.equal(status.replyGuide,'monitor only\ntrain only')
 assert.equal((await read({task:other})).replyGuide,'monitor only\ndeploy only')
 assert.equal(status.observation.metricSummaries[0].latest.value,23.5)
 const chart=status.observation.replyCharts.find(c=>c.id===status.observation.metricSummaries[0].chartId)
 assert.match(chart.mermaid,/xychart-beta/)
 await sample(0);await sample(48,11);await sample(128,23)
 assert.equal(f.wakes.length,1)
 f.state.output={};f.state.phase='succeeded';await sample(128,23)
 assert.equal(f.wakes.length,1,'Give registration a bounded grace period')
 f.state.output={schema:'agh-eval.training-result/v1',status:'succeeded',jobId:taskId,platform:{model_version_id:id}}
 await sample(128,23)
 assert.equal((await read({watchId})).observation.outputModelVersionId,id)
 assert.equal(f.wakes.length,2)
 assert.ok(!f.wakes[1].event.data.firstMetricWindow)
 assert.doesNotMatch(f.wakes[1].event.data.instruction,/chart|firstMetricWindow|mermaid/i,'Routine phase changes should not prompt chart commentary')
 // Native loss telemetry and a simultaneous stage change produce a single event.
 const g=fixture()
 await g.monitor.watch(g.c,{bind:async()=>({bindingId:'another'})},signal(),target)
 g.state.telemetry={lossSeries:Array.from({length:128},(_,i)=>({step:i+23,value:i/7,observedAt:'2026-12-14T01:02:03Z',source:'native_workflow_logs'}))}
 g.state.phase='exporting'
 g.due();await g.monitor.tick();await g.monitor.tick()
 g.due();await g.monitor.tick()
 assert.equal(g.wakes.length,1)
 assert.equal(g.wakes[0].event.data.firstMetricWindow,true)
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
test('marked task handoff starts only the accepted opt-in with the original login and native session',async()=>{
 const f=fixture(),loginEpoch=crypto.randomUUID(),signalForLogin=new AbortController(),session={key:'native-created-session',lane:'main'}
 let epoch=loginEpoch,loggedIn=true
 const auth={require:()=>{if(!loggedIn)throw new RequestError('POSTTRAIN_LOGIN_REQUIRED','rejected');return {epoch,controller:signalForLogin}},request:async run=>run(auth.require())}
 const runtime=async()=>({auth,assist:f.assist,monitor:f.monitor})
 const services=assistanceServices(runtime)
 const service=name=>loginService(services.find(s=>s.name===name),runtime)
 const prepare=services.find(s=>s.name==='posttrain.assist.preparehandoff'),start=service('posttrain.assist.start')
 const context={source:'client-web',actor:{id:'user',org:'local',role:'user'},signal:signal()}
 const request={...f.input,owner:consoleActor(context),handoff:{loginEpoch,operationId:crypto.randomUUID()}}
 f.state.remoteId=null;f.state.phase='prepared'
 f.assist.prepareRequest(request)
 assert.throws(()=>f.assist.request(request),/NOT_SUBMITTED/)
 f.state.remoteId=taskId;f.state.phase='queued'
 assert.throws(()=>f.assist.request({...request,owner:'not-opted-in'}),/ACCESS_DENIED/)
 const accepted=f.assist.request(request)
 const plan=await prepare.handler({taskRef:accepted.id,locale:'en'},context)
 assert.deepEqual(plan,{title:'Training · '+taskId.slice(0,8),input:{assistanceId:accepted.id,loginEpoch,locale:'en'}})
 assert.equal(f.assist.list('shared',request.owner)[0].sessionId,null,'Preparing does not create or claim a session')
 assert.deepEqual(await prepare.handler({taskRef:accepted.id,locale:'en'},{...context,actor:{...context.actor,id:'another'}}),{state:'refused'})
 loggedIn=false
 assert.deepEqual(await prepare.handler({taskRef:accepted.id,locale:'en'},context),{state:'refused'})
 loggedIn=true
 const target={...context,session,wake:{bind:async()=>({bindingId:'ordinary-tracking'})}}
 const handoff={taskRef:accepted.id,sessionId:session.key,bindWake:async()=>({bindingId:'native-start'})}
 await assert.rejects(start.handler(plan.input,target),/ACCESS_DENIED/,'Ordinary invocation cannot claim the session')
 await assert.rejects(start.handler(plan.input,{...target,handoff:{...handoff,sessionId:'different'}}),/ACCESS_DENIED/)
 await assert.rejects(start.handler(plan.input,{...target,handoff:{...handoff,taskRef:workspace}}),/ACCESS_DENIED/)
 await assert.rejects(start.handler(plan.input,{...target,handoff:{...handoff,bindWake:undefined}}),/ACCESS_DENIED/,'A marked start cannot fall back to an ordinary wake')
 const marked={...target,handoff}
 epoch=crypto.randomUUID()
 assert.deepEqual(await prepare.handler({taskRef:accepted.id,locale:'en'},context),{state:'refused'})
 await assert.rejects(start.handler(plan.input,marked),/POSTTRAIN_LOGIN_CHANGED/)
 await assert.rejects(start.handler({...plan.input,loginEpoch:epoch},marked),/ACCESS_DENIED/,'A newly supplied login epoch cannot replace the original')
 epoch=loginEpoch
 f.state.remoteId=workspace
 assert.deepEqual(await prepare.handler({taskRef:accepted.id,locale:'en'},context),{state:'refused'})
 f.state.remoteId=taskId
 const started=await start.handler(plan.input,marked)
 assert.deepEqual(started,{sessionId:session.key,queued:true,wakeId:'wake-1'})
 assert.deepEqual(await start.handler(plan.input,marked),started)
 await assert.rejects(start.handler(plan.input,{...marked,session:{...session,key:'existing-session'},handoff:{...handoff,sessionId:'existing-session'}}),/CONVERSATION_CONFLICT/)
 assert.equal(f.assist.list('shared',request.owner)[0].sessionId,session.key)
 assert.deepEqual(f.wakes.map(wake=>[wake.event.name,wake.event.data.task,wake.event.data.locale]),[['posttrain.assist.started',{kind:'training',projectId:workspace,taskId},'en']])
 assert.equal(f.reads(),0)
 assert.equal(f.wakes[0].target.bindingId,'native-start')
 f.state.phase='running';f.due();await f.monitor.tick()
 assert.equal(f.wakes[1].event.name,'posttrain.task.changed')
 assert.equal(f.wakes[1].target.bindingId,'ordinary-tracking','Later monitoring events cannot consume the first-input wake authority')
})
test('a fresh workbench finds the unfinished original handoff after the ticket expires',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()})
 const domain=store(),actor={id:'console-user',org:'local',role:'user'}
 const context={source:'client-web',actor,signal:signal(),store:domain,admission:{operationId:crypto.randomUUID()}}
 const {workspace:space}=await consoleServices().find(s=>s.name==='posttrain.console.open').handler({},context)
 const {workspace:otherSpace}=await consoleServices().find(s=>s.name==='posttrain.console.create').handler({title:'Another workbench'},context)
 const f=fixture(space.scope);f.state.remoteId=null;f.state.phase='submitting';f.state.digest='d'.repeat(64)
 let submits=0,epoch=crypto.randomUUID()
 const tool=defineOperation({name:'posttrain_training_submit',description:'Synthetic accepted task',parameters:Type.Object({runId:Type.String(),specDigest:Type.String()}),meta:{isReadOnly:false,isDestructive:true,isConcurrencySafe:false,isOpenWorld:true,replay:'idempotent',requiresApproval:'always'},async execute(_,c){c.beforeCloudDispatch();submits++;return {content:[],structured:{phase:'submitting'}}}})
 const runtime=async()=>({uiStore:f.owned,assist:f.assist,training:{...f.runtime.training,list:()=>[]},cloud:{list:()=>[]},auth:{require:()=>({epoch})}})
 const defs=uiServices(runtime,[tool],(ticket,c)=>({store:c.store,operationScope:ticket.scope,signal:c.signal,approval:c.admission?.approval,origin:'visual',workbenchTaskId:ticket.taskId}))
 const service=name=>defs.find(s=>s.name===name)
 const original=await service('posttrain.console.bind').handler({workspaceId:space.id,operationId:crypto.randomUUID(),taskId,expectedRevision:0,tool:tool.name,args:{runId:id,specDigest:f.state.digest},action:'invoke',agentAssist:true,nativeHandoff:true},context)
 const recover=service('posttrain.assist.recoverhandoff'),execute=service(original.service)
 const input={workspaceId:space.id,ticketId:original.ticketId,operationId:original.operationId}
 assert.deepEqual(await recover.handler(input,context),{state:'refused'},'No accepted task is exposed before native approval')
 const prepared=await execute.prepare({ticketId:input.ticketId},context)
 const approval={requestId:'native',subjectRevision:'rev',answeredBy:actor}
 const output=await execute.handler({ticketId:input.ticketId},{...context,admission:{operationId:input.operationId,approval,prepared}})
 assert.equal(output.assistancePending,true)
 assert.deepEqual(await recover.handler(input,context),{state:'pending'})
 t.mock.timers.tick(16*60_000)
 f.state.remoteId=taskId;f.state.phase='queued'
 await f.assist.tick()
 const snapshot=workbenchReadService(runtime,true)
 const fresh={...context,signal:signal(),admission:undefined}
 const pending=async (workspaceId,c=fresh)=>(await snapshot.handler({workspaceId},c)).controls.pending
 assert.deepEqual((await pending(space.id)).map(({ticketId,operationId,handoff})=>({ticketId,operationId,handoff})),[{ticketId:input.ticketId,operationId:input.operationId,handoff:true}])
 assert.deepEqual(await pending(otherSpace.id),[])
 const receipt=await recover.handler(input,fresh)
 assert.equal(receipt.state,'accepted')
 assert.equal(f.assist.prepareHandoff(receipt.assistance.id,consoleActor(fresh),epoch,'en').title,'Training · '+taskId.slice(0,8))
 await assert.rejects(recover.handler({...input,workspaceId:otherSpace.id},fresh),/ACCESS_DENIED/)
 await assert.rejects(recover.handler({...input,operationId:crypto.randomUUID()},fresh),/ACCESS_DENIED/)
 await assert.rejects(recover.handler(input,{...fresh,actor:{...actor,id:'someone-else'}}),/DENIED/)
 const wake={bind:async()=>({bindingId:'ordinary-tracking'})}
 await f.assist.startHandoff({id:receipt.assistance.id,owner:consoleActor(fresh),loginEpoch:epoch,sessionId:'native-session',wake,bindWake:async()=>({bindingId:'native-start'}),signal:signal()})
 await f.assist.tick()
 assert.deepEqual(await pending(space.id),[],'Delivery retires the recovery from the workbench')
 epoch=crypto.randomUUID()
 await assert.rejects(recover.handler(input,fresh),/POSTTRAIN_LOGIN_CHANGED/)
 assert.equal(submits,1)
})

test('a failed training preflight leaves no assistant claim for the next login, but uncertain cloud writes retain theirs',async()=>{
 const domain=store(),actor={id:'console-user',org:'local',role:'user'}
 const context={source:'client-web',actor,signal:signal(),store:domain,admission:{operationId:crypto.randomUUID()}}
 const {workspace:space}=await consoleServices().find(s=>s.name==='posttrain.console.open').handler({},context)
 const f=fixture(space.scope)
 let epoch=crypto.randomUUID(),preflightFails=true,uncertain=true,posts=0
 const engine=new TrainingEngine(f.owned,async(path,{method})=>{
  if(method==='POST'){
   posts++
   if(uncertain)throw Error('SYNTHETIC_TRANSPORT_LOST')
   return {id:taskId,state:'queued'}
  }
  if(path==='/v1/projects'){
   if(preflightFails)throw Error('PROJECT_DIRECTORY_UNAVAILABLE')
   return {items:[{projectId:workspace,role:'owner'}]}
  }
  if(path.endsWith('/training-resources'))return {items:[{gpuModel:'A100'},{gpuModel:'H100'}]}
  if(path.includes('/datasets?'))return {items:[{id:workspace,state:'ready',can_train:true}]}
  if(path.endsWith('/inputs'))return {datasets:[workspace],models:[workspace]}
  if(path.includes('/models?'))return {items:[{id:workspace,ready_at:'2026-12-01T00:00:00Z'}]}
  assert.fail('Unexpected synthetic request: '+path)
 },signal())
 f.runtime.training=engine
 const preparedRun=engine.prepare(space.scope,{projectId:workspace,modelId:workspace,datasetId:workspace,modelPage:1,datasetPage:1,modelName:'Synthetic',preferredGpuModels:['H100','A100']},null)
 const runtime=async()=>({uiStore:f.owned,assist:f.assist,training:engine,auth:{require:()=>({epoch})}})
 const defs=uiServices(runtime,trainingTools(async()=>engine,async()=>false),(ticket,c)=>({store:c.store,operationScope:ticket.scope,signal:c.signal,approval:c.admission?.approval,origin:'visual',workbenchTaskId:ticket.taskId}))
 const service=name=>defs.find(s=>s.name===name)
 const recover=service('posttrain.assist.recoverhandoff')
 const bind=()=>service('posttrain.console.bind').handler({workspaceId:space.id,operationId:crypto.randomUUID(),taskId,expectedRevision:workspaceState({store:domain,operationScope:space.scope}).selectedTask?.revision??0,tool:'posttrain_training_submit',args:{runId:preparedRun.id,specDigest:preparedRun.digest,platformDefaults:true},action:'invoke',agentAssist:true,nativeHandoff:true},context)
 async function submit(ticket){
  const execute=service(ticket.service),input={ticketId:ticket.ticketId}
  const prepared=await execute.prepare(input,context)
  assert.equal(prepared.presentation.reviewFields.find(r=>r.label.en==='Base model').value,'Synthetic · '+workspace.slice(0,8))
  const fields=prepared.presentation.reviewFields
  assert.deepEqual(fields.filter(r=>r.label.en.startsWith('GPU preference')).map(r=>r.value),['H100','A100'])
  assert.ok(!fields.some(r=>r.value?.en==='Automatic'),'An ordered GPU preference must be visible before approval')
  assert.match(prepared.presentation.reviewFields.find(r=>r.label.en==='Agent assistance').value.en,/On/)
  return execute.handler(input,{...context,admission:{operationId:ticket.operationId,prepared,approval:{requestId:'native',subjectRevision:'rev',answeredBy:actor}}})
 }
 const first=await bind()
 assert.equal((await submit(first)).error,'PROJECT_DIRECTORY_UNAVAILABLE')
 assert.equal(engine.get(space.scope,preparedRun.id).phase,'prepared')
 assert.equal(posts,0)
 preflightFails=false;epoch=crypto.randomUUID()
 await assert.rejects(submit(first),/POSTTRAIN_LOGIN_CHANGED/)
 const approved=await bind()
 assert.equal((await submit(approved)).result.structured.phase,'unknown')
 await f.assist.tick()
 assert.deepEqual(await recover.handler({workspaceId:space.id,ticketId:approved.ticketId,operationId:approved.operationId},context),{state:'unknown'})
 uncertain=false
 epoch=crypto.randomUUID()
 const reapproval=await bind()
 assert.equal((await submit(reapproval)).error,'RECONCILE_SAME_IDEMPOTENCY_KEY_REQUIRED')
 assert.equal(posts,1)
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
