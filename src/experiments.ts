import {comparisonBatchSize} from './contracts/comparison.js'
import {Type} from '@sinclair/typebox'
import {defineOperation} from './operations/context.js'
import {keyFor} from './planning/state.js'
import {createHash} from 'node:crypto'
import type {ServiceDef,OwnedStore} from '@agnes/extension-api'
import {requireConsole} from './operations/console.js'
import {publicEvidence} from './contracts/evidence.js'
import {UUID} from './contracts/queries.js'
import {digest,uuid} from './training/contracts.js'
import type {RequestApi} from './training/http.js'
type Row=Record<string,any>
const id=Type.String({pattern:'^[a-fA-F0-9-]{36}$'}),label=Type.String({minLength:1,maxLength:160})
function requireProjectId(value: unknown) {
  if (typeof value !== 'string' || !UUID.test(value) || value === '00000000-0000-0000-0000-000000000000') {
    throw Error('PROJECT_ID_REQUIRED')
  }
}
const metrics=(value:Row={})=>Object.fromEntries(Object.entries(value).filter(([k,v])=>/^[a-zA-Z][a-zA-Z0-9_.-]{0,127}$/.test(k)&&typeof v==='number'&&Number.isFinite(v)))
const key=(scope:string)=>'experiment:'+createHash('sha256').update(scope).digest('hex')+':'
export function experiments(store:OwnedStore,scope:string,projectId:string){let cursor:string|undefined;const result:Row[]=[];do{const page=store.scan({prefix:key(scope),limit:128,...(cursor?{cursor}:{})});for(const r of page.rows){const row=r.value as Row;if(row.projectId===projectId)result.push(row)}cursor=page.nextCursor}while(cursor);return result}
async function metadata(api:RequestApi,project:string,jobId:string,signal:AbortSignal){
 let offset=0;const seen=new Set<number>()
 for(let n=0;n<500;n++){if(seen.has(offset))throw Error('PAGINATION_INVALID');seen.add(offset);const page=await api(`/v1/projects/${project}/benchmark/v1/eval-jobs?offset=${offset}&limit=200`,{signal}) as Row;const row=page.items?.find((r:Row)=>r.cloudJobId===jobId);if(row)return row;if(page.nextOffset===null||page.nextOffset===undefined)break;offset=Number(page.nextOffset)}throw Error('EVALUATION_IDENTITY_NOT_FOUND')
}
async function cases(api:RequestApi,project:string,job:string,signal:AbortSignal){
 const found=new Map<string,Row>();let offset=0;const seen=new Set<number>()
 for(let n=0;n<251;n++){signal.throwIfAborted();if(seen.has(offset))throw Error('PAGINATION_INVALID');seen.add(offset)
  const page=await api(`/v1/projects/${project}/benchmark/v1/eval-jobs/${job}/cases?offset=${offset}&limit=200`,{signal}) as Row
  if(page.cloudJobId!==job||!Array.isArray(page.items))throw Error('UPSTREAM_JOB_MISMATCH')
  for(const r of page.items){if(typeof r.caseId!=='string'||found.has(r.caseId))throw Error('EVALUATION_CASE_ID_INVALID');found.set(r.caseId,publicEvidence({caseId:r.caseId,score:r.score,verdict:r.verdict,observedModel:r.observedModel,finish_reason:r.finish_reason,latencyMs:r.latencyMs,usage:r.usage,responseId:r.responseId,traceId:r.traceRef}))}
  if(found.size>50000)throw Error('BENCHMARK_CASE_LIMIT_EXCEEDED')
  if(page.nextOffset===null)return found
  if(!Number.isSafeInteger(page.nextOffset)||page.nextOffset<=offset)throw Error('PAGINATION_INVALID');offset=page.nextOffset
 }throw Error('CATALOG_READ_BUDGET_EXCEEDED')
}
// Statistics describe the entire aligned set. Filtering only affects the page of evidence.
type CaseQuery = {caseFilter?: string; caseSearch?: string}
function comparisonPage(ac:Map<string,Row>,bc:Map<string,Row>,offset:number,query:CaseQuery) {
 const stats={improved:0,regressed:0,unchanged:0,unscored:0}
 const latency={count:0,baseline:0,candidate:0},tokens={count:0,baseline:0,candidate:0}
 function pair(metric:typeof latency,a:number,b:number){
  if(Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b>=0){metric.count++; metric.baseline+=a;metric.candidate+=b}
 }
 const total=(usage?:Row)=>{
  if(!usage)return NaN
  if(usage.total_tokens!=null)return usage.total_tokens
  return [usage.prompt_tokens,usage.completion_tokens].every(n=>Number.isSafeInteger(n)&&n>=0)?usage.prompt_tokens+usage.completion_tokens:NaN
 }
 const term=query.caseSearch?.trim().toLowerCase()
 let left=0,right=0,binary=true
 const ids:string[]=[]
 for(const [id,a] of ac){
   const b=bc.get(id)!
   const scored=Number.isFinite(a.score)&&Number.isFinite(b.score)
   const change=!scored?'unscored':a.score<b.score?'improved':a.score>b.score?'regressed':'unchanged'
   stats[change]++
   if(scored){left+=a.score;right+=b.score}
   if(![0,1].includes(a.score)||![0,1].includes(b.score))binary=false
   pair(latency,a.latencyMs,b.latencyMs)
   pair(tokens,total(a.usage),total(b.usage))
   if(query.caseFilter&&query.caseFilter!=='all'&&change!==query.caseFilter)continue
   if(!term||id.toLowerCase().includes(term))ids.push(id)
 }
 const mean=(sum:number)=>ac.size&&!stats.unscored?sum/ac.size:null
 const size=comparisonBatchSize,rows=ids.sort().slice(offset,offset+size).map(caseId=>{
   const baseline=ac.get(caseId)!,candidate=bc.get(caseId)!
   const delta=Number.isFinite(baseline.score)&&Number.isFinite(candidate.score)?candidate.score-baseline.score:null
   return {caseId,baseline,candidate,delta}
 })
 return {caseSetDigest:digest([...ac.keys()].sort()),statistics:{...stats,binary,baseline:mean(left),candidate:mean(right),latency,tokens},
   caseCount:ac.size,filteredCount:ids.length,rows,offset,nextOffset:offset+size<ids.length?offset+size:null}
}
export async function compareEvaluations(api:RequestApi,project:string,baselineId:string,candidateId:string,signal:AbortSignal,cloud:Row[]=[],offset=0,collector?:(context:Row)=>Promise<{baseline:Map<string,Row>;candidate:Map<string,Row>;complete:boolean}>,query:CaseQuery={}):Promise<Row>{
 uuid(project);uuid(baselineId);uuid(candidateId);if(baselineId===candidateId)throw Error('DISTINCT_EVALUATIONS_REQUIRED')
 const ownA=cloud.find(r=>r.remoteId===baselineId),ownB=cloud.find(r=>r.remoteId===candidateId)
 const [a,b,am,bm]=await Promise.all([api(`/v1/projects/${project}/benchmark/v1/eval-jobs/${baselineId}`,{signal}),api(`/v1/projects/${project}/benchmark/v1/eval-jobs/${candidateId}`,{signal}),ownA?Promise.resolve({benchmarkVersionId:ownA.request.body.benchmarkVersionId,targetId:ownA.request.body.target?.targetId}):metadata(api,project,baselineId,signal),ownB?Promise.resolve({benchmarkVersionId:ownB.request.body.benchmarkVersionId,targetId:ownB.request.body.target?.targetId}):metadata(api,project,candidateId,signal)]) as Row[]
 if(a.cloudJobId!==baselineId||b.cloudJobId!==candidateId)throw Error('UPSTREAM_JOB_MISMATCH')
 const reasons:string[]=[]
 if(a.state!=='completed'||b.state!=='completed')reasons.push('两次评测均须完成；部分结果不能判定胜负。')
 if(!am.benchmarkVersionId||am.benchmarkVersionId!==bm.benchmarkVersionId)reasons.push('基线与候选未使用同一冻结题集。')
 if(!Number.isSafeInteger(a.totalCases)||a.totalCases<=0||a.totalCases!==b.totalCases||a.completedCases!==a.totalCases||b.completedCases!==b.totalCases)reasons.push('评测范围不同或尚未取得完整结果。')
 const ar=ownA,br=ownB
 const normalize=(value:unknown)=>typeof value==='string'?value.replace(/^sha256:(?=[a-f0-9]{64}$)/,''):value
 if(ar&&br&&digest([ar.request.body.runnerSpec,normalize(ar.request.body.snapshotDigest),Number(ar.request.body.caseLimit)>0?ar.request.body.caseLimit:null])!==digest([br.request.body.runnerSpec,normalize(br.request.body.snapshotDigest),Number(br.request.body.caseLimit)>0?br.request.body.caseLimit:null]))reasons.push('固定的 Runner、摘要或题目范围不同。')
 if(a.snapshotDigest&&b.snapshotDigest&&normalize(a.snapshotDigest)!==normalize(b.snapshotDigest))reasons.push('两次评测的题集摘要不一致。')
 const summary={modelEvidence:{baseline:ownA?.modelVersionId??null,candidate:ownB?.modelVersionId??null},baseline:{cloudJobId:baselineId,...publicEvidence(a),summaryMetrics:metrics(a.summaryMetrics??a.artifacts?.summaryMetrics??{})},candidate:{cloudJobId:candidateId,...publicEvidence(b),summaryMetrics:metrics(b.summaryMetrics??b.artifacts?.summaryMetrics??{})}}
 if(reasons.length)return {comparable:false,reasons,...summary,rows:[],offset,nextOffset:null}
 const frozen=await api(`/v1/projects/${project}/benchmark/benchmarks/${am.benchmarkVersionId}`,{signal}) as Row
 if(frozen.benchmarkVersionId!==am.benchmarkVersionId||!frozen.snapshotDigest||!frozen.runnerSpec)throw Error('BENCHMARK_TEMPLATE_NOT_READY')
 if([a.snapshotDigest,b.snapshotDigest,ar?.request?.body?.snapshotDigest,br?.request?.body?.snapshotDigest].some(d=>d&&normalize(d)!==normalize(frozen.snapshotDigest)))
   return {comparable:false,reasons:['评测记录与冻结题集的摘要不一致。'],...summary,rows:[],offset,nextOffset:null}
 const collected=collector?await collector({project,baselineId,candidateId,benchmarkVersionId:frozen.benchmarkVersionId,snapshotDigest:frozen.snapshotDigest,totalCases:a.totalCases}):null
 if(collected&&!collected.complete)return {state:'collecting',comparable:false,reasons:['正在分页读取完整逐题结果。'],...summary,receivedBaseline:collected.baseline.size,receivedCandidate:collected.candidate.size,totalCases:a.totalCases,rows:[],offset,nextOffset:null}
 const [ac,bc]=collected?[collected.baseline,collected.candidate]:await Promise.all([cases(api,project,baselineId,signal),cases(api,project,candidateId,signal)])
 if(ac.size!==a.totalCases||bc.size!==b.totalCases||ac.size!==bc.size||[...ac.keys()].some(k=>!bc.has(k)))return {comparable:false,reasons:['逐题结果不完整或 caseId 未完全对齐。'],...summary,rows:[],offset,nextOffset:null}
 return {comparable:true,reasons:[],...summary,benchmarkVersionId:frozen.benchmarkVersionId,snapshotDigest:frozen.snapshotDigest,generation:publicEvidence(frozen.generation),scorer:frozen.scorer??frozen.runnerSpec.scorer, ...comparisonPage(ac,bc,offset,query)}
}
type ExperimentRuntime=()=>Promise<{auth?:{status():{epoch?:string|null}};training?:{list(scope:string):any[]};cloud:{api:RequestApi;list(scope:string):any[]}}>
type ExperimentContext={store:OwnedStore;scope:string;signal:AbortSignal;operationId?:string}
export function createExperimentAccess(runtime:ExperimentRuntime){
 const pending=new Map<string,{at:number;signature:string;baseline:Map<string,Row>;candidate:Map<string,Row>;aOffset:number|null;bOffset:number|null;busy?:boolean}>()
 const collect=(scope:string,epoch:string,api:RequestApi,signal:AbortSignal)=>async(context:Row)=>{
  for(const [k,v]of pending)if(v.at<Date.now()-300000)pending.delete(k)
  const id=digest([scope,epoch,context.project,context.baselineId,context.candidateId]),signature=digest(context)
  let row=pending.get(id);if(!row||row.signature!==signature){if(pending.size>=4)pending.delete(pending.keys().next().value!);row={at:Date.now(),signature,baseline:new Map(),candidate:new Map(),aOffset:0,bOffset:0};pending.set(id,row)}row.at=Date.now();if(row.busy)return {baseline:row.baseline,candidate:row.candidate,complete:false};row.busy=true
  const read=async(job:string,map:Map<string,Row>,offsetKey:'aOffset'|'bOffset')=>{const deadline=Date.now()+10000;for(let count=0;count<12&&row![offsetKey]!==null&&Date.now()<deadline;count++){signal.throwIfAborted();const offset=row![offsetKey]!,page=await api(`/v1/projects/${context.project}/benchmark/v1/eval-jobs/${job}/cases?offset=${offset}&limit=200`,{signal}) as Row;if(page.cloudJobId!==job||!Array.isArray(page.items))throw Error('UPSTREAM_JOB_MISMATCH');for(const r of page.items){if(typeof r.caseId!=='string'||map.has(r.caseId))throw Error('EVALUATION_CASE_ID_INVALID');map.set(r.caseId,publicEvidence({caseId:r.caseId,score:r.score,verdict:r.verdict,observedModel:r.observedModel,finish_reason:r.finish_reason,latencyMs:r.latencyMs,usage:r.usage,responseId:r.responseId,traceId:r.traceRef}))}if(map.size>50000)throw Error('BENCHMARK_CASE_LIMIT_EXCEEDED');if(page.nextOffset!==null&&(!Number.isSafeInteger(page.nextOffset)||page.nextOffset<=offset))throw Error('PAGINATION_INVALID');row![offsetKey]=page.nextOffset}}
  try{await Promise.all([read(context.baselineId,row.baseline,'aOffset'),read(context.candidateId,row.candidate,'bOffset')]);const complete=row.aOffset===null&&row.bOffset===null;if(complete&&(row.baseline.size!==context.totalCases||row.candidate.size!==context.totalCases))pending.delete(id);return {baseline:row.baseline,candidate:row.candidate,complete}}catch(error){pending.delete(id);throw error}finally{row.busy=false}
 }
 return {
  async read(x:Row,c:ExperimentContext){
   requireProjectId(x.projectId)
   if(!!x.baselineJobId!==!!x.candidateJobId)throw Error('EVALUATION_PAIR_REQUIRED')
   const r=await runtime();if(x.baselineJobId&&x.candidateJobId)return compareEvaluations(r.cloud.api,x.projectId,x.baselineJobId,x.candidateJobId,c.signal,r.cloud.list(c.scope),x.offset??0,collect(c.scope,r.auth?.status().epoch??'test',r.cloud.api,c.signal),x);const items=experiments(c.store,c.scope,x.projectId);return {items:x.experimentId?items.filter(row=>row.id===x.experimentId):items}
  },
  async save(x:Row,c:ExperimentContext){
   requireProjectId(x.projectId)
  if(!c.operationId)throw Error('EXPERIMENT_OPERATION_REQUIRED');const rt=await runtime(),id=x.experimentId??c.operationId,storageKey=key(c.scope)+id,prior=c.store!.get(storageKey) as Row|undefined,inputDigest=digest(Object.fromEntries(Object.entries(x).filter(([field])=>!['workspaceId','operationId'].includes(field))))
  if(prior&&prior.lastOperationId===c.operationId){if(prior.lastInputDigest&&prior.lastInputDigest!==inputDigest)throw Error('EXPERIMENT_OPERATION_CHANGED');return prior}
  if((prior?.revision??0)!==x.expectedRevision||prior&&prior.projectId!==x.projectId)throw Error('EXPERIMENT_REVISION_CONFLICT')
  const rounds=x.rounds??prior?.rounds??[],validated=[],ownedTraining=rt.training?.list(c.scope)??[]
  for(const round of rounds){const job=await rt.cloud.api(`/v1/projects/${x.projectId}/training-jobs/${round.trainingJobId}`,{signal:c.signal}) as Row;if(job.id!==round.trainingJobId||job.projectId&&job.projectId!==x.projectId)throw Error('UPSTREAM_JOB_MISMATCH');const result=['succeeded','completed'].includes(job.state)?await rt.cloud.api(`/v1/projects/${x.projectId}/training-jobs/${round.trainingJobId}/results`,{signal:c.signal}) as Row:null;if(result?.jobId&&result.jobId!==round.trainingJobId)throw Error('UPSTREAM_JOB_MISMATCH');const outputId=result?.version_id??(result?.schema==='agh-eval.training-result/v1'&&result.status==='succeeded'?result.platform?.model_version_id:undefined);if(round.outputModelId&&outputId!==round.outputModelId)throw Error('EXPERIMENT_MODEL_MISMATCH');if(job.model_version_id&&job.model_version_id!==round.inputModelId)throw Error('EXPERIMENT_MODEL_MISMATCH');if(round.datasetVersionId&&job.dataset_version_id&&job.dataset_version_id!==round.datasetVersionId)throw Error('EXPERIMENT_DATASET_MISMATCH');const owned=ownedTraining.find(r=>r.remoteId===round.trainingJobId&&r.kind==='training');if(owned&&(owned.spec.projectId!==x.projectId||owned.spec.modelId!==round.inputModelId||round.datasetVersionId&&owned.spec.datasetId!==round.datasetVersionId||round.recipeId&&owned.spec.recipeId!==round.recipeId))throw Error('EXPERIMENT_TRAINING_INPUT_MISMATCH');validated.push({...round,...(owned?{datasetVersionId:owned.spec.datasetId,...(owned.spec.recipeId?{recipeId:owned.spec.recipeId}:{})}:{}),...(outputId?{outputModelId:uuid(outputId)}:{}),status:job.state,lineageVerified:!!owned})}
  let evidence:any=prior?.evidence
  if(x.decision&&x.decision!=='undecided'){const round=validated[x.roundIndex??validated.length-1];if(!round)throw Error('EXPERIMENT_ROUND_REQUIRED');if(!round.baselineJobId||!round.candidateJobId||!round.outputModelId)throw Error('EXPERIMENT_EVALUATIONS_REQUIRED');if(!round.lineageVerified)throw Error('EXPERIMENT_TRAINING_INPUT_EVIDENCE_REQUIRED');const owned=rt.cloud.list(c.scope);if(owned.find(r=>r.remoteId===round.baselineJobId)?.modelVersionId!==round.inputModelId||owned.find(r=>r.remoteId===round.candidateJobId)?.modelVersionId!==round.outputModelId)throw Error('EXPERIMENT_MODEL_EVIDENCE_REQUIRED');const result=await compareEvaluations(rt.cloud.api,x.projectId,round.baselineJobId,round.candidateJobId,c.signal,rt.cloud.list(c.scope),0,collect(c.scope,rt.auth?.status().epoch??'test',rt.cloud.api,c.signal));if(!result.comparable||result.statistics.unscored)throw Error('EXPERIMENT_NOT_COMPARABLE');evidence={benchmarkVersionId:result.benchmarkVersionId,snapshotDigest:result.snapshotDigest,caseCount:result.caseCount,baselineJobId:round.baselineJobId,candidateJobId:round.candidateJobId,checkedAt:new Date().toISOString()}}
  const decisions=[...(prior?.decisions??[])];if(x.decision&&x.decision!=='undecided')decisions.push({roundIndex:x.roundIndex??validated.length-1,decision:x.decision,evidence,note:x.note??'',recordedAt:new Date().toISOString()});
  const row={decisions,id,projectId:x.projectId,title:x.title,revision:(prior?.revision??0)+1,rounds:validated,decision:x.decision??'undecided',note:x.note??'',evidence:evidence??null,lastOperationId:c.operationId,lastInputDigest:inputDigest,updatedAt:new Date().toISOString()}
  if(Buffer.byteLength(JSON.stringify(row))>60000)throw Error('EXPERIMENT_STORAGE_LIMIT');
  return c.store!.transaction(()=>{const current=c.store!.get(storageKey) as Row|undefined;if(current&&current.lastOperationId===c.operationId){if(current.lastInputDigest&&current.lastInputDigest!==inputDigest)throw Error('EXPERIMENT_OPERATION_CHANGED');return current};if((current?.revision??0)!==x.expectedRevision)throw Error('EXPERIMENT_REVISION_CONFLICT');c.store!.set(storageKey,row);return row})
  },
 }
}
const readSchema=Type.Object({projectId:id,experimentId:Type.Optional(id),baselineJobId:Type.Optional(id),candidateJobId:Type.Optional(id),caseFilter:Type.Optional(Type.Union(['all','improved','regressed','unchanged','unscored'].map(v=>Type.Literal(v)))),caseSearch:Type.Optional(Type.String({maxLength:160})),offset:Type.Optional(Type.Integer({minimum:0}))},{additionalProperties:false})
const roundSchema=Type.Object({inputModelId:id,trainingJobId:id,outputModelId:Type.Optional(id),datasetVersionId:Type.Optional(id),recipeId:Type.Optional(label),baselineJobId:Type.Optional(id),candidateJobId:Type.Optional(id)},{additionalProperties:false})
const saveSchema=Type.Object({projectId:id,title:label,expectedRevision:Type.Integer({minimum:0}),experimentId:Type.Optional(id),rounds:Type.Optional(Type.Array(roundSchema,{maxItems:100})),decision:Type.Optional(Type.Union(['baseline','candidate','undecided'].map(value=>Type.Literal(value)))),roundIndex:Type.Optional(Type.Integer({minimum:0,maximum:99})),note:Type.Optional(Type.String({maxLength:2000}))},{additionalProperties:false})
const common={scope:'profile' as const,outputSchema:{type:'object'},timeoutMs:30000,maxResultBytes:262144}
const workspaceSchema=(schema:any)=>JSON.parse(JSON.stringify({...schema,required:['workspaceId',...schema.required],properties:{workspaceId:id,...schema.properties}}))
export function experimentServices(runtime:ExperimentRuntime):ServiceDef[]{
 const access=createExperimentAccess(runtime)
 return [
  {...common,name:'posttrain.experiments.read',kind:'query',inputSchema:workspaceSchema(readSchema),async handler(input,c){const x=input as Row,space=requireConsole(c,x.workspaceId);return access.read(x,{store:c.store!,scope:space.scope,signal:c.signal})}},
  {...common,name:'posttrain.experiments.save',kind:'effect',effectPolicy:{isDestructive:false,isOpenWorld:false,replay:'idempotent',requiresApproval:'never',approvalScopes:[]},inputSchema:workspaceSchema(saveSchema),async handler(input,c){if(!c.admission)throw Error('NATIVE_ADMISSION_REQUIRED');const x=input as Row,space=requireConsole(c,x.workspaceId);return access.save(x,{store:c.store!,scope:space.scope,signal:c.signal,operationId:c.admission.operationId})}},
 ]
}
/** Genuine conversation context and native console admission adapt to the same scoped domain logic. */
export function experimentTools(runtime:ExperimentRuntime){
 const access=createExperimentAccess(runtime)
 const result=(value:Row)=>({structured:value,content:[{type:'text' as const,text:JSON.stringify(value)}]})
 return [
  defineOperation({name:'posttrain_experiment_read',description:'Only for a real project ID and requested records. Never invent IDs. Answer from supplied scores without tools. Read experiments in this space or compare two native evaluations with same-benchmark evidence. A collecting result needs another bounded read. Statistics cover the full aligned pair. Use caseFilter and caseSearch to page through matching case IDs. No cloud writes or task creation.',parameters:readSchema,meta:{isReadOnly:true,isDestructive:false,isConcurrencySafe:true,isOpenWorld:true,replay:'safe',requiresApproval:'never'},async execute(input,c){if(!c.store)throw Error('POSTTRAIN_STORE_UNAVAILABLE');return result(await access.read(input,{store:c.store,scope:keyFor(c),signal:c.signal}))}}),
  defineOperation({name:'posttrain_experiment_save',description:'Save scoped experiment metadata and verified training lineage visible in the associated console. No cloud execution. Use a stable operationId for an identical replay, expectedRevision=0 for create, or read current revision before an edit with a new operationId. Decisions require complete comparable evaluations and verified input/output model evidence; otherwise keep undecided.',parameters:Type.Object({...saveSchema.properties,operationId:id},{additionalProperties:false}),meta:{isReadOnly:false,isDestructive:false,isConcurrencySafe:false,isOpenWorld:true,replay:'idempotent',requiresApproval:'never'},async execute(input,c){if(!c.store)throw Error('POSTTRAIN_STORE_UNAVAILABLE');return result(await access.save(input,{store:c.store,scope:keyFor(c),signal:c.signal,operationId:input.operationId}))}}),
 ]
}
