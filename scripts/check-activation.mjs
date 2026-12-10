import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID,createHash,randomBytes,createCipheriv,publicEncrypt,createPublicKey,constants } from 'node:crypto'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
import { createTestHost } from '@agnes/host/testkit'
import { pluginRowSource, createLoader, buildCompleteRuntimeTarget } from '@agnes/host'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
const requireHost = createRequire(new URL('../../agnes-harness/packages/host/package.json',import.meta.url))
const { createPackageManager, runtimePluginSnapshotsFromInventory, RuntimeGenerationSnapshotStore, emptyLock, writeLock } = await import(pathToFileURL(requireHost.resolve('@agnes/package-manager')).href)
const requireDaemon = createRequire(new URL('../../agnes-harness/packages/daemon/package.json',import.meta.url))
const {createPackageAdminService,FilePackageOperationStore}=await import(pathToFileURL(requireDaemon.resolve('@agnes/daemon-admin/packages/index')).href)
import { createPluginRow, buildRuntimeTarget } from '@agnes/plugin-runtime/host'

// Exercise the delivered archive through isolated install/trust, generation copying and the production loader.
// This home has no credentials and never calls the platform, trains, evaluates or changes the user's application.
const archive = process.argv[2]
assert.ok(archive, 'Archive path required')
const root = await mkdtemp(join(tmpdir(), 'posttrain-delivery-'))
const profile = join(root, 'profiles', 'local-dev')
await mkdir(profile, {recursive:true})
writeLock(profile,{...emptyLock('local-dev','5.25.0'),resolvedProfileHash:`sha256-${'0'.repeat(64)}`,seams:Object.fromEntries(['approval','checkpoint','billing','verifier','repair','artifacts','principals'].map(name=>[name,{provider:'local'}])),policySnapshot:{capabilityCeiling:['ui','store','wake','network','filesystem.read','filesystem.write','tools.invoke','managedServices'],workspacePackages:'require-project-trust'}})
const manager = createPackageManager({dataDir:root,cwd:root,agnesVersion:'5.25.0',references:async()=>[],ceiling:['ui','store','wake','network','filesystem.read','filesystem.write','tools.invoke','managedServices']})
let host
const previousFetch=globalThis.fetch
const remoteCalls=[]
globalThis.fetch=async(url,init={})=>{
  assert.equal(String(url),'https://aicloud.agnes-ai.cn/api/agh-eval/v1/mcp')
  if(init.method==='DELETE')return new Response(null,{status:204})
  if(init.method==='GET')return new Response(null,{status:405})
  const request=JSON.parse(init.body)
  if(request.method==='notifications/initialized')return new Response(null,{status:202})
  const wrap=result=>new Response(JSON.stringify({jsonrpc:'2.0',id:request.id,result}),{headers:{'Content-Type':'application/json'}})
  if(request.method==='initialize')return wrap({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'synthetic-login-platform',version:'1.4.19'}})
  if(request.method==='tools/list')return wrap({tools:[{name:'agh.readApiSubject',inputSchema:{type:'object',properties:{},additionalProperties:false}}]})
  assert.equal(request.method,'tools/call');assert.equal(request.params.name,'agh.readApiSubject','No training, evaluation or remote business write is allowed in this fixture')
  remoteCalls.push(request.params.name)
  return wrap({content:[],structuredContent:{status:200,data:{subject:'a'.repeat(64)}}})
}
try {
  const source = {type:'file',ref:`file:${archive}`}
  const preview = await manager.inspect(profile, source)
  assert.deepEqual(preview.blockers, [])
  const entry = await manager.install(profile, source, {expectedIntegrity:preview.integrity})
  await manager.trust(profile,preview.id,{integrity:entry.integrity,capabilityHash:preview.capabilityHash})
  await manager.setEnabled(profile,preview.id,true)
  const inventory = await manager.inventory(profile)
  const admin=createPackageAdminService({manager,profileDirectory:async()=>profile,authoringHome:root,operations:new FilePackageOperationStore(join(root,'operations'))})
  const appPreview=await admin.call('_agnes/v1/applications.preview',{profile:'local-dev',packageId:preview.id},{audience:'admin',principalId:'synthetic-reviewer',clientId:'synthetic-client',permissions:['packages.read']})
  assert.equal(appPreview.declaration.presentation.navigation.entries[0],'@agh/posttrain-plugin#posttrain-workbench')
  assert.equal(appPreview.dependencies[0].pages[0].ref,'@agh/posttrain-plugin#posttrain-workbench','Native admission requires a reviewed page grant')
  assert.deepEqual(appPreview.dependencies.map(d=>d.packageId),[preview.id])
  const catalogue = runtimePluginSnapshotsFromInventory(inventory)
  const rowId='ext:agh-posttrain/main', owner=pluginRowSource(rowId)
  const target = buildRuntimeTarget({rows:[createPluginRow({id:rowId,plugin:`${preview.id}@${entry.integrity}/main`,snapshotDigest:entry.integrity,exportName:'main',entryRevision:entry.integrity,extrasRevision:'none',mountRevision:'native-ui-activation:v1',runtime:'in-process',inject:['tools','services','skills','profileRuntime']})],resources:{mcp:[],skills:{}},resourceRevision:'0'.repeat(64),compositeRevision:'0'.repeat(64)})
  const snapshots = new RuntimeGenerationSnapshotStore(profile)
  const generation = snapshots.create(target,catalogue,'posttrain-activation')
  const skills = createSkillCandidateRegistry({barrier:{quiesce:async(_id,publish)=>publish({})}})
  const kit = await createTestHost({dataDir:join(root,'host'),workspaceRoot:root,skillContribution:createSkillCordisService(skills),packageDirs:{'@agnes/base':fileURLToPath(new URL('../../agnes-harness/packages/base/',import.meta.url))},skillResources:{list:()=>[],read:()=>({ok:false,code:'NOT_FOUND'}),readFile:()=>({ok:false,code:'NOT_FOUND'})},runtimePluginCatalogue:generation.sources,extensionLoader:createLoader({cacheDir:join(root,'loader-cache'),hostRoot:fileURLToPath(new URL('../../agnes-harness/',import.meta.url)),agnesVersion:'5.25.0'}),serviceAuthority:{async resolve(){return {source:'client-web',subjectCredential:{kind:'local'},sessionReads:['ui-acceptance-A','ui-console-link'],grants:['posttrain.assist.inbox','posttrain.auth.status','posttrain.auth.challenge','posttrain.auth.login','posttrain.auth.logout','posttrain.framework.status','posttrain.workbench.read','posttrain.ui.catalog','posttrain.ui.bind','posttrain.ui.ingest','posttrain.ui.local','posttrain.ui.execute','posttrain.console.list','posttrain.console.open','posttrain.console.create','posttrain.console.link','posttrain.console.connect','posttrain.console.read','posttrain.console.catalog','posttrain.console.bind','posttrain.console.ingest'].map(name=>({extension:owner,name,range:'*'}))}}}})
  host=kit.host
  const complete = buildCompleteRuntimeTarget({rows:[...host.extensionRows.current(),target.tree.rows.find(row=>row.id===rowId)],resources:host.runtimeTargetSnapshot().resource.resources}).target
  try { await host.applyRuntimeTarget(complete) } catch (error) { console.error(JSON.stringify({convergence:host.ordinaryConvergence?.(),message:error.message})); throw error }
  const result = await host.profileServices.call({extension:owner,service:'posttrain.framework.status',input:{}},{kind:'local'})
  assert.equal(result.output.version,preview.version)
  const login=await host.profileServices.call({extension:owner,service:'posttrain.auth.status',input:{}},{kind:'local'})
  assert.equal(login.output.authenticated,false,'Fresh installs must not read old env files')
  for(let i=0;i<3;i++)assert.deepEqual((await host.profileServices.call({extension:owner,service:'posttrain.assist.inbox',input:{}},{kind:'local'})).output,{state:'logged-out',items:[]},'Polling while logged out is a successful empty state, never an internal error')
  const denied=await host.profileServices.call({extension:owner,service:'posttrain.console.open',input:{},operationId:randomUUID()},{kind:'local'}).catch(e=>({state:'failed',code:e.message}))
  assert.notEqual(denied.state,'completed','Logged-out console effects must refuse before opening a workspace')

  assert.equal(skills.snapshot().list().length,JSON.parse(await readFile(new URL('../skills/catalog.json',import.meta.url),'utf8')).length)
  const assistant=await host.resolveAgent('@agh/posttrain-plugin#task-assistant')
  assert.equal(assistant.permission.readOnly,false,'Collaboration retains the complete workflow')
  assert.deepEqual(assistant.permission.allow,[],'No read-only assistance tool whitelist')
  assert.equal(result.output.workbenchMode,'native-panel')
  assert.equal(inventory.packages[0].entry.application.presentation.navigation.entries[0],'@agh/posttrain-plugin#posttrain-workbench')
  const loginCall=(service,input={},operationId)=>host.profileServices.call({extension:owner,service,input,...(operationId?{operationId}:{})},{kind:'local'})
  const challenge=(await loginCall('posttrain.auth.challenge')).output
  const token='synthetic-host-'+randomUUID(),aes=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',aes,iv)
  cipher.setAAD(Buffer.from(challenge.challengeId))
  const encrypted=Buffer.concat([cipher.update(token),cipher.final(),cipher.getAuthTag()])
  const sealed={challengeId:challenge.challengeId,key:publicEncrypt({key:createPublicKey({key:Buffer.from(challenge.publicKey,'base64'),type:'spki',format:'der'}),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},aes).toString('base64'),iv:iv.toString('base64'),data:encrypted.toString('base64')}
  const obsolete=await loginCall('posttrain.auth.login',{sealed,remember:true},randomUUID()).catch(()=>({state:'failed'}))
  assert.notEqual(obsolete.state,'completed','Removed persistence options must refuse')
  let admitted=await loginCall('posttrain.auth.login',{sealed},randomUUID())
  while(admitted.state==='running'){await new Promise(r=>setTimeout(r,10));admitted=await host.profileServices.readOperation({extension:owner,service:'posttrain.auth.login',operationId:admitted.operationId},{kind:'local'})}
  assert.equal(admitted.state,'completed',JSON.stringify(admitted));assert.equal(admitted.output.authenticated,true,JSON.stringify(admitted))
  assert.equal((await loginCall('posttrain.auth.status')).output.authenticated,true)
  assert.deepEqual((await loginCall('posttrain.assist.inbox')).output,{state:'authenticated',items:[]})
  assert.deepEqual(remoteCalls,['agh.readApiSubject'])
  let nativeUiAcceptance=false
  if(process.argv.includes('--ui-acceptance')) {
    console.error('UI acceptance: standalone console without session')
    const profile=async(service,input,operationId)=>host.profileServices.call({extension:owner,service,input,...(operationId?{operationId}:{})},{kind:'local'})
    const created=await profile('posttrain.console.open',{},randomUUID())
    assert.equal(created.state,'completed',JSON.stringify(created));const workspaceId=created.output.workspace.id
    assert.equal((await profile('posttrain.console.list',{})).output.workspaces.length,1)
    const independentState=async()=> (await profile('posttrain.console.read',{workspaceId})).output
    assert.equal((await independentState()).state,'empty')
    const standaloneBytes=Buffer.from(Array.from({length:950},(_,n)=>JSON.stringify({instruction:`Independent question ${n}`,output:`Independent expected ${n}`})).join('\n')+'\n')
    const local=await profile('posttrain.console.ingest',{workspaceId,fileId:randomUUID(),name:'independent.jsonl',size:standaloneBytes.length,sha256:createHash('sha256').update(standaloneBytes).digest('hex'),offset:0,data:standaloneBytes.toString('base64')},randomUUID())
    assert.equal(local.state,'completed',JSON.stringify(local));assert.equal(local.output.localOnly,true)
    const standaloneTask=randomUUID(),standaloneArgs={path:local.output.path,inputFormat:'alpaca-sft-v1',benchmarkId:'independent-950',name:'Independent heldout',expectedCases:950}
    const independentBind=async(tool,args,expectedRevision,action='invoke')=>{
      const bound=await profile('posttrain.console.bind',{workspaceId,operationId:randomUUID(),taskId:standaloneTask,expectedRevision,tool,args,action},randomUUID())
      assert.equal(bound.state,'completed',JSON.stringify(bound));assert.ok(bound.output.ticketId,JSON.stringify(bound));return bound.output
    }
    const independentRun=t=>profile(t.service,{ticketId:t.ticketId},t.operationId)
    const standaloneSaved=await independentRun(await independentBind('posttrain_eval_prepare',standaloneArgs,0,'save'))
    assert.equal(standaloneSaved.state,'completed',JSON.stringify(standaloneSaved))
    const standalonePrepared=await independentRun(await independentBind('posttrain_eval_prepare',standaloneArgs,standaloneSaved.output.task.revision))
    assert.equal(standalonePrepared.state,'completed',JSON.stringify(standalonePrepared))
    const frozen=standalonePrepared.output.result.structured;assert.equal(frozen.caseCount,950)
    const standaloneImport=await independentBind('posttrain_eval_import',{runId:frozen.runId,specDigest:frozen.specDigest},(await independentState()).controls.selectedTask.revision)
    const independentApproval=await independentRun(standaloneImport);assert.equal(independentApproval.state,'approval-required',JSON.stringify(independentApproval))
    const decision=(await host.profileServices.listDecisions({kind:'local'})).find(s=>s.handle.id===independentApproval.decision.id)
    assert.ok(decision);assert.match(JSON.stringify(decision),/950/)
    const {waitEffectReceipt,observeApprovalChanges}=await import('../src/ui/effect-receipt.ts')
    const approvalBus=new EventTarget(),approvalChanges=observeApprovalChanges(approvalBus)
    let approvalWaits=0,resubmissions=0
    const independentImported=await waitEffectReceipt({
      profile:{services:{async effect(service,input,options){resubmissions++;assert.equal(approvalWaits,4,'Pending native approvals must not be resubmitted');assert.equal(service,standaloneImport.service);assert.deepEqual(input,{ticketId:standaloneImport.ticketId});assert.equal(options.operationId,standaloneImport.operationId);return independentRun(standaloneImport)},async readOperation(service,operationId){return host.profileServices.readOperation({extension:owner,service,operationId},{kind:'local'})}}},
    },{service:standaloneImport.service,input:{ticketId:standaloneImport.ticketId},operationId:standaloneImport.operationId},independentApproval,{approvalChanges,valid:()=>true,onWait:()=>{},delay:async()=>{
      approvalWaits++
      if(approvalWaits===4){await host.profileServices.answerDecision({handle:decision.handle,revision:decision.revision,commandId:randomUUID(),response:{option:'allowed-once',value:null}},{kind:'local'});approvalBus.dispatchEvent(new CustomEvent('agnes:decisions-changed',{detail:{decisionId:decision.handle.id}}))}
      else assert.equal((await host.profileServices.readOperation({extension:owner,service:standaloneImport.service,operationId:standaloneImport.operationId},{kind:'local'})).state,'approval-required')
    }})
    assert.equal(resubmissions,1,'Only the answered original approval resumes')
    assert.equal(independentImported.state,'completed',JSON.stringify(independentImported));assert.equal(independentImported.output.result.structured.independentReady,true)
    assert.deepEqual(await independentRun(standaloneImport),independentImported)
    assert.equal((await independentState()).controls.refs.benchmarks[0].caseCount,950)
    assert.equal((await independentState()).controls.refs.benchmarks[0].phase,'ready')
    console.error('UI acceptance: create session'); const key='ui-acceptance-A';await host.createSession({key,cwd:root})
    const sessionCall=async(service,input)=>{input={...input,loginEpoch:(await loginCall('posttrain.auth.status')).output.epoch};const commandId=randomUUID();return (await host.callService({sessionId:key,extension:owner,service,commandId,input},{kind:'local'},undefined,{commandId})).output}
    const profileCall=(service,input,operationId)=>host.profileServices.call({extension:owner,service,input,operationId},{kind:'local'})
    const state=async()=> (await host.profileServices.call({extension:owner,service:'posttrain.workbench.read',input:{sessionId:key},sessionReads:[key]},{kind:'local'})).output
    const bind=async(tool,args,taskId,expectedRevision,action='invoke')=>sessionCall('posttrain.ui.bind',{operationId:randomUUID(),tool,args,taskId,expectedRevision,action})
    const run=async(t)=>profileCall(t.service,{ticketId:t.ticketId},t.operationId)
    console.error('UI acceptance: catalog'); const catalogue=await host.callService({sessionId:key,extension:owner,service:'posttrain.ui.catalog',input:{}},{kind:'local'})
    assert.ok(catalogue.output.tools.some(t=>t.name==='posttrain_eval_import'&&t.approval===true))
    const bytes=Buffer.from(Array.from({length:950},(_,n)=>JSON.stringify({instruction:`Synthetic UI question ${n}`,output:`Expected ${n}`})).join('\n')+'\n')
    const fileId=randomUUID(),taskId=randomUUID(),sha256=createHash('sha256').update(bytes).digest('hex')
    console.error('UI acceptance: ingest'); const localFile=await sessionCall('posttrain.ui.ingest',{fileId,name:'synthetic-950.jsonl',size:bytes.length,sha256,offset:0,data:bytes.toString('base64')})
    assert.equal(localFile.received,bytes.length);assert.match(localFile.path,/^posttrain-file:/)
    const args={path:localFile.path,inputFormat:'alpaca-sft-v1',benchmarkId:'synthetic-ui-heldout',name:'Synthetic UI heldout',expectedCases:950}
    console.error('UI acceptance: save'); const draftTicket=await bind('posttrain_eval_prepare',args,taskId,0,'save');console.error('UI acceptance: draft bound'); const draft=await run(draftTicket)
    assert.equal(draft.state,'completed',JSON.stringify(draft))
    assert.equal((await state()).controls.selectedTask.args.expectedCases,950)
    console.error('UI acceptance: prepare'); const prepared=await run(await bind('posttrain_eval_prepare',args,taskId,draft.output.task.revision))
    assert.equal(prepared.state,'completed',JSON.stringify(prepared))
    const preparedRecord=prepared.output.result.structured
    assert.equal(preparedRecord.caseCount,950);assert.equal(preparedRecord.phase,'prepared')
    const approve=async(receipt,option)=>{
      assert.equal(receipt.state,'approval-required',JSON.stringify(receipt))
      const snapshot=(await host.profileServices.listDecisions({kind:'local'})).find(s=>s.handle.id===receipt.decision.id)
      assert.ok(snapshot);assert.match(JSON.stringify(snapshot),/950/)
      await host.profileServices.answerDecision({handle:snapshot.handle,revision:snapshot.revision,commandId:randomUUID(),response:{option,value:null}},{kind:'local'})
    }
    let current=(await state()).controls.selectedTask
    console.error('UI acceptance: native reject'); const denied=await bind('posttrain_eval_import',{runId:preparedRecord.runId,specDigest:preparedRecord.specDigest},taskId,current.revision)
    await approve(await run(denied),'rejected')
    assert.equal((await run(denied)).state,'refused')
    assert.equal((await state()).controls.selectedTask.run.phase,'prepared')
    console.error('UI acceptance: native allow'); const allowed=await bind('posttrain_eval_import',{runId:preparedRecord.runId,specDigest:preparedRecord.specDigest},taskId,current.revision)
    await approve(await run(allowed),'allowed-once')
    const imported=await run(allowed)
    assert.equal(imported.state,'completed',JSON.stringify(imported));assert.equal(imported.output.result.structured.independentReady,true)
    assert.deepEqual(await run(allowed),imported,'Same operation replays its receipt, never imports twice')
    const latest=await state();assert.equal(latest.controls.selectedTask.run.phase,'ready');assert.match(JSON.stringify(latest.view),/950/)
    console.error('UI acceptance: approval revision fence')
    const outdated=await bind('posttrain_eval_import',{runId:preparedRecord.runId,specDigest:preparedRecord.specDigest},taskId,latest.controls.selectedTask.revision)
    await approve(await run(outdated),'allowed-once')
    const edited=await run(await bind('posttrain_eval_prepare',{...args,name:'Edited after approval'},taskId,latest.controls.selectedTask.revision,'save'));assert.equal(edited.state,'completed')
    await assert.rejects(run(outdated),'Draft change after approval must refuse before dispatch')
    assert.equal((await state()).controls.selectedTask.args.name,'Edited after approval')
    await assert.rejects(host.profileServices.call({extension:owner,service:'posttrain.workbench.read',input:{sessionId:'ui-acceptance-B'},sessionReads:[key]},{kind:'local'}))
    await host.createSession({key:'ui-console-link',cwd:root})
    await assert.rejects(host.callService({sessionId:'ui-console-link',extension:owner,service:'posttrain.console.link',commandId:randomUUID(),input:{workspaceId,loginEpoch:(await loginCall('posttrain.auth.status')).output.epoch}},{kind:'local'}),'Removed association services must fail closed')
    const separate=(await host.profileServices.call({extension:owner,service:'posttrain.workbench.read',input:{sessionId:'ui-console-link'},sessionReads:['ui-console-link']},{kind:'local'})).output
    assert.equal(separate.controls.tasks.length,0,'A new conversation cannot inherit standalone drafts')
    assert.equal((await independentState()).controls.selectedTask.id,standaloneTask)
    assert.equal((await independentState()).controls.assistance,undefined,'Standalone reads do not expose conversation history')

    nativeUiAcceptance=true
  }
  const logout=await loginCall('posttrain.auth.logout',{},randomUUID());assert.equal(logout.state,'completed');assert.equal((await loginCall('posttrain.auth.status')).output.authenticated,false)
  assert.deepEqual(remoteCalls,['agh.readApiSubject'])
  console.log(JSON.stringify({loginAndLogout:true,readOnlyIdentityCalls:remoteCalls.length,version:preview.version,standaloneConsoleWithoutSession:nativeUiAcceptance,installedInIsolatedHome:true,productionGenerationActivated:true,statusServiceCallable:true,applicationDeclared:true,applicationPreviewPassed:true,nativeUiAcceptance,realTaskSubmitted:false,userApplicationChanged:false}))
} finally { globalThis.fetch=previousFetch;await host?.close(); await rm(root,{recursive:true,force:true}) }
