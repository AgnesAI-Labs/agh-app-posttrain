import {assistLocale,replyLanguage,type AssistLocale} from './locale.js'
import {createHash,randomUUID} from 'node:crypto'
import type {BoundWakes,OwnedStore,SessionWakePort} from '@agnes/extension-api'
import { enoughCoverage, type ReplyChart } from '../reply-charts.js'
import {trainingResult} from '../training/contracts.js'
import {workloadObservation} from '../training/observations.js'
import type {RequestApi} from '../training/http.js'

export type TaskTarget={kind:'training'|'deployment'|'evaluation';projectId:string;taskId:string}
type Conversation={session:{key:string;lane:string}}
type Row={locale?:AssistLocale;id:string;sessionId:string;lane:string;target:TaskTarget;generation:number;bindingId:string;state:'tracking'|'stopped'|'completed';observation:Record<string,any>;signature:string;metricWindowNotified?:boolean;registrationReads?:number;nextAt:number;event:any;error:string|null}
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export function taskTarget(value:unknown):TaskTarget{
 const v=value as TaskTarget
 if(!v||!['training','deployment','evaluation'].includes(v.kind)||!uuid.test(v.projectId)||!uuid.test(v.taskId))throw Error('ASSIST_TASK_INVALID')
 return {kind:v.kind,projectId:v.projectId.toLowerCase(),taskId:v.taskId.toLowerCase()}
}
const signature=(v:Record<string,any>,error:string|null=null)=>hash([error,v.state,v.phase,v.terminal,v.stageProgress?.stage,v.reason?.code === 'metric_samples_stale' ? null : v.reason?.code,v.result??null,v.outputModelVersionId,v.outputVerification])
const hasWindow=(v:Record<string,unknown>)=>Array.isArray(v.replyCharts)&&v.replyCharts.length>0
const code=(e:unknown)=>{const v=(e as any)?.code??(e as any)?.message;return typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,95}$/.test(v)?v:'ASSIST_OBSERVATION_UNAVAILABLE'}
/** Conversation-owned subscriptions. Targets are explicit remote identities; never an operation-space binding. */
export class TaskMonitor{
 private controller=new AbortController();private readonly signal:AbortSignal
 private timer:ReturnType<typeof setTimeout>|undefined;private cycle:Promise<void>|undefined;private stopped=false
 constructor(private store:OwnedStore,private wakes:BoundWakes,private api:RequestApi,signal:AbortSignal,private authenticated:()=>boolean,private assertCurrent:()=>void=()=>{}){this.signal=AbortSignal.any([signal,this.controller.signal])}
 private prefix(c:Conversation){if(!c.session?.key||!c.session.lane)throw Error('ASSIST_ACCESS_DENIED');return 'task-watch:'+hash([c.session.key,c.session.lane])+':'}
 private key(c:Conversation,target:TaskTarget){return this.prefix(c)+hash(target)}
 private rows(prefix='task-watch:'){const all:{key:string;row:Row}[]=[];let cursor:string|undefined;do{const p=this.store.scan({prefix,limit:128,...(cursor?{cursor}:{})});for(const v of p.rows)all.push({key:v.key,row:v.value as unknown as Row});cursor=p.nextCursor}while(cursor);return all}
 private put(key:string,row:Row){this.assertCurrent();this.signal.throwIfAborted();this.store.set(key,JSON.parse(JSON.stringify(row)))}
 private get(key:string){return this.store.get(key) as unknown as Row|undefined}
 private choose(c:Conversation,watchId?:string,target?:TaskTarget){
  if(target){const key=this.key(c,taskTarget(target));return {key,row:this.get(key)}}
  const rows=this.rows(this.prefix(c)).filter(v=>watchId?v.row.id===watchId:v.row.state!=='stopped')
  if(rows.length!==1)throw Error(watchId?'ASSIST_ACCESS_DENIED':'ASSIST_TASK_REQUIRED')
  return rows[0]
 }
 private delay(observation:Record<string,any>){return Math.min(60,Math.max(5,Number(observation.pollAfterSeconds)||10))*1000}
 private async read(target:TaskTarget,signal:AbortSignal){
  if(!this.authenticated())throw Error('POSTTRAIN_LOGIN_REQUIRED')
  const combined=AbortSignal.any([this.signal,signal,AbortSignal.timeout(25000)])
  const result=await workloadObservation(async(path,init)=>{
   const raw=await this.api(path,{...init,signal:combined}) as Record<string,unknown>
   if(raw.projectId!==undefined&&raw.projectId!==target.projectId)throw Error('UPSTREAM_JOB_MISMATCH')
   return raw
  },target.projectId,target.kind,target.taskId,combined)
  // A successful training observation may precede registration. Only the
  // selected project's job result can identify the output, never the base model.
  if(target.kind==='training' && result.terminal && ['succeeded','completed'].includes(String(result.state))){
   result.outputVerification='unconfirmed'
   try{
    const raw=await this.api(`/v1/projects/${target.projectId}/training-jobs/${target.taskId}/results`,
     {signal:AbortSignal.any([combined,AbortSignal.timeout(6000)])}) as Record<string,unknown>
    if((raw.projectId!==undefined&&raw.projectId!==target.projectId)||
       (raw.jobId!==undefined&&raw.jobId!==target.taskId))throw Error('UPSTREAM_JOB_MISMATCH')
    const receipt=trainingResult(raw)
    const version=receipt.kind==='manifest-receipt'?receipt.versionId:receipt.platform?.model_version_id
    if(typeof version==='string'&&uuid.test(version)){
     result.outputModelVersionId=version
     result.outputVerification='verified'
    }
   }catch{combined.throwIfAborted()}
  }
  this.assertCurrent();combined.throwIfAborted();return result
 }
 private view(row:Row){return {watchId:row.id,task:row.target,state:row.state,observation:row.observation,terminal:row.observation.terminal===true,error:row.error,
  instruction:row.state==='stopped'?'Tracking stopped. Ignore late events; this chat can still handle other tasks.':row.observation.terminal?'Report verified success or failure and suggest next steps. Writes still require user intent and native approval.':'Background tracking registered. This turn may end; native events will report status changes. This chat can freely handle other tasks.'}}
 private async register(c:Conversation,wake:SessionWakePort|undefined,signal:AbortSignal,target:TaskTarget,observation:Record<string,any>,before:Row|undefined,locale?:AssistLocale){
  const key=this.key(c,target)
  if(!this.authenticated())throw Error('POSTTRAIN_LOGIN_REQUIRED')
  if(!wake)throw Error('ASSIST_WAKE_UNAVAILABLE')
  const binding=await wake.bind();signal.throwIfAborted()
  const fresh=this.get(key)
  if((fresh?.generation??0)!==(before?.generation??0)||fresh?.state==='stopped'&&before?.state!=='stopped')throw Error('ASSIST_STATE_CHANGED')
  if(!fresh&&(this.rows(this.prefix(c)).length>=64||this.rows().length>=512))throw Error('ASSIST_WATCH_LIMIT')
  const row:Row={locale:assistLocale(locale??fresh?.locale),id:fresh?.id??randomUUID(),sessionId:c.session.key,lane:c.session.lane,target,generation:(fresh?.generation??0)+1,bindingId:binding.bindingId,state:observation.terminal&&observation.outputVerification!=='unconfirmed'&&!(observation.source==='submission-receipt'&&target.kind==='training')?'completed':'tracking',observation,registrationReads:observation.outputVerification==='unconfirmed'?1:0,signature:signature(observation),metricWindowNotified:hasWindow(observation),nextAt:Date.now()+this.delay(observation),event:null,error:null}
  this.put(key,row);return this.view(row)
 }
 async watch(c:Conversation,wake:SessionWakePort|undefined,signal:AbortSignal,target:TaskTarget,locale?:AssistLocale){
  target=taskTarget(target);const before=this.get(this.key(c,target))
  // An arbitrary tool-supplied id grants nothing: the API account must read this exact target first.
  const observation=await this.read(target,signal)
  return this.register(c,wake,signal,target,observation,before,locale)
 }
 /** Backend-only entry for this owner's verified submission receipt, never a tool/service input. */
 async watchAccepted(c:Conversation,wake:SessionWakePort|undefined,signal:AbortSignal,target:TaskTarget,receipt:{phase:string;terminal:boolean},locale:AssistLocale){
  target=taskTarget(target);const before=this.get(this.key(c,target))
  const phase=/^[a-zA-Z0-9_-]{1,64}$/.test(receipt.phase)?receipt.phase:'accepted'
  return this.register(c,wake,signal,target,{state:phase,phase,terminal:receipt.terminal,source:'submission-receipt'},before,locale)
 }
 // Backend handoff retries reuse a subscription without waiting for remote telemetry.
 current(c:Conversation,watchId:string){const {row}=this.choose(c,watchId);return this.view(row!)}
 async status(c:Conversation,signal:AbortSignal,watchId?:string,target?:TaskTarget){
  const chosen=this.choose(c,watchId,target)
  if(chosen.row?.state==='stopped')return this.view(chosen.row)
  const locator=target?taskTarget(target):chosen.row!.target,observation=await this.read(locator,signal)
  // A status query does not create or retarget a subscription and does not change the current draft.
  return {watchId:chosen.row?.id??null,task:locator,state:chosen.row?.state??'not-watching',observation,terminal:observation.terminal===true}
 }
 stop(c:Conversation,watchId?:string,target?:TaskTarget){const {key,row}=this.choose(c,watchId,target);if(!row)throw Error('ASSIST_WATCH_NOT_FOUND');row.state='stopped';row.generation++;row.event=null;this.put(key,row);return this.view(row)}
 async tick(){
  if(this.stopped||this.signal.aborted||!this.authenticated())return
  for(const {key,row:original}of this.rows()){
   if(this.stopped||this.signal.aborted||!this.authenticated())return
   if(original.state==='stopped')continue
   try{
    let row=original
    if(row.state==='tracking'&&Date.now()>=row.nextAt){
     const observation=await this.read(row.target,this.signal),fresh=this.get(key)
     if(!fresh||fresh.state==='stopped'||fresh.generation!==row.generation)continue
     // Legacy subscriptions may already have had sufficient data at upgrade.
     fresh.metricWindowNotified ??= Array.isArray(fresh.observation.replyCharts)
       && fresh.observation.replyCharts.some((chart:ReplyChart)=>enoughCoverage(
        chart.sampleCount,chart.lastStep-chart.firstStep+1,fresh.observation.trainer_summary?.total_steps))
     row=fresh;row.observation=observation;row.nextAt=Date.now()+this.delay(observation);row.error=null
     if(observation.outputVerification==='unconfirmed'){
      row.registrationReads=(row.registrationReads??0)+1
      if(row.registrationReads<3){
       row.nextAt=Date.now()+row.registrationReads*8000
       this.put(key,row)
       if(!row.event)continue
      }else row.state='completed'
     }else if(observation.terminal)row.state='completed'
     this.put(key,row)
    }
    if(!row.event && row.state==='tracking' && row.observation.outputVerification==='unconfirmed')continue
    const nextSignature=signature(row.observation,row.error)
    // Keep sampling out of the status signature. Coalesce readiness with a
    // simultaneous phase change and reuse the persisted event key on retries.
    const firstMetricWindow=!row.error && row.metricWindowNotified===false && hasWindow(row.observation)
    if(!row.event&&(nextSignature!==row.signature||firstMetricWindow)){
     row.event={state:'pending',signature:nextSignature,firstMetricWindow,key:hash([row.id,row.generation,nextSignature,firstMetricWindow])}
     this.put(key,row)
    }
    if(!row.event)continue
    const pending=row.event,generation=row.generation
    const locale=assistLocale(row.locale)
    const firstWindow=pending.firstMetricWindow===true
    const instruction=[
     replyLanguage(locale),
     'Call posttrain_assist_status directly with this watchId to verify current status. Apply the shared policy and task guidance silently.',
     ...(firstWindow?['Include the first useful chart inline if verified and not already shown.']:[]),
     'If terminal, report the outcome and verified observation.outputModelVersionId when present, with concise summary and stage tables. Never suggest looking up a verified version. Otherwise give only the change in 1-2 sentences without repeating prior tables, except for the first meaningful series. Use only precomputed metricSummaries ranges. Omit notification triggers and formatting decisions.',
     'Respect the latest user intent. Do not run code, change the current draft or submit cloud operations automatically.',
    ].join(' ')
    const receipt=pending.state==='pending'?await this.wakes.enqueue({
     target:{bindingId:row.bindingId},idempotencyKey:pending.key,
     event:{name:'posttrain.task.changed',summary:locale==='zh-CN'?'后训练任务状态已更新':'Post-training task status updated',
      data:{watchId:row.id,...(firstWindow?{firstMetricWindow:true}:{}),task:row.target,locale,instruction}},
    }):await this.wakes.read(pending.wakeId)
    const fresh=this.get(key);if(!fresh||fresh.state==='stopped'||fresh.generation!==generation)continue
    if(receipt.state==='delivered'){
     if(pending.firstMetricWindow)fresh.metricWindowNotified=true
     fresh.signature=pending.signature;fresh.event=null
    }
    else if(receipt.state==='refused'){fresh.error='ASSIST_WAKE_REFUSED';fresh.state='stopped';fresh.event=null}
    else fresh.event={...pending,...receipt}
    this.put(key,fresh)
   }catch(error){if(this.signal.aborted||this.stopped)return;const fresh=this.get(key);if(fresh&&fresh.state!=='stopped'&&fresh.generation===original.generation){fresh.error=code(error);fresh.nextAt=Date.now()+30000;this.put(key,fresh)}}
  }
 }
 start(){const loop=async()=>{if(this.stopped||this.signal.aborted)return;this.cycle=this.tick();await this.cycle.catch(()=>{});if(!this.stopped&&!this.signal.aborted)this.timer=setTimeout(()=>void loop(),2000)};void loop()}
 async close(){this.stopped=true;this.controller.abort();clearTimeout(this.timer);await this.cycle?.catch(()=>{})}
}
