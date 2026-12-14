import { generateKeyPairSync } from 'node:crypto'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const aghRoot = fileURLToPath(new URL('../../agnes-harness/', import.meta.url))
const pluginRoot = fileURLToPath(new URL('../', import.meta.url))
const requireAgh = createRequire(aghRoot + '/package.json')
const { chromium } = requireAgh('@playwright/test')
const { build } = createRequire(pluginRoot + '/package.json')('esbuild')
const output = await mkdtemp(join(tmpdir(), 'posttrain-native-browser-'))
console.log(JSON.stringify({output,stage:'start'}))
const react = (await build({ absWorkingDir: aghRoot, stdin: { contents: 'export {default,Children,Component,PureComponent,Fragment,StrictMode,Suspense,cloneElement,createContext,createElement,createFactory,createRef,forwardRef,isValidElement,lazy,memo,startTransition,useCallback,useContext,useDebugValue,useDeferredValue,useEffect,useId,useImperativeHandle,useInsertionEffect,useLayoutEffect,useMemo,useReducer,useRef,useState,useSyncExternalStore,useTransition,version} from "react"; export { createRoot } from "react-dom/client"; export {jsx,jsxs} from "react/jsx-runtime"', resolveDir: aghRoot + '/packages/web-client' }, bundle: true, platform: 'browser', format: 'esm', write: false })).outputFiles[0].text
const ui = (await build({absWorkingDir:aghRoot,stdin:{contents:'export {Icon,reportSuccess,resolveFeedback} from "@agnes/web-ui"',resolveDir:aghRoot+'/packages/web-client'},bundle:true,platform:'browser',format:'esm',external:['react'],banner:{js:"import * as fixtureReact from 'react';const require=name=>{if(name==='react')return fixtureReact.default??fixtureReact;if(name==='react/jsx-runtime')return fixtureReact;throw Error('Unexpected fixture external '+name)};"},write:false})).outputFiles[0].text
const client = await readFile(pluginRoot + '/client/index.js', 'utf8')
const projection = { components: [
  { id: 'state', kind: 'status', dataKey: 'state' },
  { id: 'flow', kind: 'steps', title: '流程记录', dataKey: 'flow' },
  { id: 'metrics', kind: 'detail-card', title: '训练指标', dataKey: 'metrics', fields: [{ key: 'step', label: '训练步数' }, { key: 'epoch', label: 'Epoch' }, { key: 'loss', label: 'Loss' }] },
  { id: 'progress', kind: 'progress', dataKey: 'progress' },
  { id: 'loss', kind: 'chart', title: 'Loss 趋势', dataKey: 'loss', categoryKey: 'step', series: [{ key: 'loss', label: 'Loss' }] },
], data: { state: '训练中', flow: [
  { id: 'plan', label: '训练规划', state: 'done', status: 'completed', description: '规划已确认', checkedAt: '2026-12-07T03:38:00Z', details: '模型：示例模型 A\n训练数据：客服问答\n目标：提升回答一致性' },
  { id: 'upload', label: '上传训练数据', state: 'done', status: 'completed', description: '数据已就绪 · 50 条', checkedAt: '2026-12-07T03:39:00Z', details: '50 条训练数据已校验' },
  { id: 'train', label: '模型训练', state: 'active', status: 'running', description: '训练中 · 24 / 80 步', checkedAt: '2026-12-07T03:42:00Z', details: '准备模型和数据：已完成\n训练与导出：进行中' },
  { id: 'eval', label: '评测题集', state: 'done', status: 'completed', description: '题集已登记 · 950 条', checkedAt: '2026-12-07T03:42:00Z' },
], metrics: { step: 24, epoch: 1, loss: 0.734125 }, progress: { value: 24, total: 80, label: '24 / 80 步' }, loss: [{ step: '1', loss: 2.2 }, { step: '6', loss: 1.8 }, { step: '12', loss: 1.2 }, { step: '24', loss: 0.734125 }] } }
const safe = value => JSON.stringify(value).replaceAll('<', '\\u003c')
const formCatalog = [{name:'posttrain_plan',schema:{type:'object',properties:{action:{type:'string',enum:['start','update','refresh','confirm']},goal:{type:'string'},projectId:{type:'string'}},required:['action']},approval:false},{name:'posttrain_eval_prepare',schema:{type:'object',properties:{path:{type:'string'},name:{type:'string'},benchmarkId:{type:'string'},inputFormat:{type:'string',enum:['alpaca-sft-v1','benchmark-cases-v1']},expectedCases:{type:'integer'}},required:['path','name','benchmarkId','inputFormat']},approval:false}]
const projectId='11111111-1111-4111-8111-111111111111',modelId='22222222-2222-4222-8222-222222222222',deploymentId='33333333-3333-4333-8333-333333333333',benchmarkId='44444444-4444-4444-8444-444444444444'
const fixtureCatalogs=[{query:'list_projects',args:{},value:{items:[{projectId,name:'示例训练项目'}]}},{query:'list_project_models',args:{projectId},value:{items:[{id:modelId,name:'示例中文模型',ready_at:'2026-12-07T10:00:00Z'},{id:'22222222-9999-4999-8999-999999999999',name:'示例中文模型',ready_at:'2026-12-08T10:00:00Z'}]}},{query:'list_base_models',args:{},value:{items:[{id:modelId,name:'示例基础模型',ready_at:'2026-12-07',trainable:true}]}},{query:'list_datasets',args:{projectId},value:{items:[{id:modelId,name:'示例训练集',samples:50,state:'ready',can_train:true,format:'alpaca-sft-v1'}]}}]
fixtureCatalogs.push({query:'read_training_inputs',args:{projectId},value:{models:[modelId,'66666666-6666-4666-8666-666666666666'],datasets:[modelId,'77777777-7777-4777-8777-777777777777']}},{query:'list_training_recipes',args:{projectId},value:{items:[{recipeId:'sft-lora-v1',trainingObjective:'sft',updateMethod:'lora',datasetFormat:'alpaca-sft-v1',options:{learning_rate:{type:'number',minimum:0.000001,maximum:0.01,default:0.0002}}},{recipeId:'sft-full-v1',trainingObjective:'sft',updateMethod:'full',datasetFormat:'alpaca-sft-v1',options:{}},{recipeId:'dpo-lora-v1',trainingObjective:'dpo',updateMethod:'lora',datasetFormat:'alpaca-pairwise-v1',options:{}}]}})
fixtureCatalogs.push({query:'read_serving_profiles',args:{projectId},value:{items:[{site:'synthetic-a',framework:'vllm',startupProfile:'synthetic-gpu',resourceProfile:'gpu-1x',maxTtlSec:1800,maxCompletionTokens:4096,startupParameters:{context_length:{minimum:1024,maximum:8192,default:4096}}}]}});
const fixtureRefs={cloud:[{runId:deploymentId,operation:'deployment',phase:'ready',projectId,name:'中文模型服务',specDigest:'a'.repeat(64)},{runId:benchmarkId,operation:'freeze-benchmark',phase:'ready',projectId,name:'中文留出题集 · 950 题',specDigest:'b'.repeat(64)}],benchmarks:[{runId:benchmarkId,name:'本地中文留出题集',phase:'ready',caseCount:950,specDigest:'b'.repeat(64)}],training:[]}
formCatalog.push({name:'posttrain_training_submit',approval:true,schema:{type:'object'}},{name:'posttrain_training_prepare',schema:{type:'object',properties:{}},approval:false},{name:'posttrain_cloud_prepare',schema:{type:'object',properties:{request:{anyOf:[{type:'object',properties:{operation:{const:'deployment'},projectId:{type:'string'},modelVersionId:{type:'string'},resourceProfile:{type:'string'}}},{type:'object',properties:{operation:{const:'evaluation'},projectId:{type:'string'},deploymentId:{type:'string'},benchmarkVersionId:{type:'string'},deploymentRunId:{type:'string'},benchmarkRunId:{type:'string'},caseLimit:{type:'integer'},resourceProfile:{type:'string'}}}]}},required:['request']},approval:false},{name:'posttrain_cloud_execute',schema:{type:'object',properties:{runId:{type:'string'},specDigest:{type:'string'}}},approval:true})
formCatalog.push({name:'posttrain_project_read',schema:{type:'object',properties:{query:{type:'string'},args:{type:'object'}},required:['query','args']},approval:false})
formCatalog.find(t=>t.name==='posttrain_cloud_prepare').schema.properties.request.anyOf.push({type:'object',properties:{operation:{const:'freeze-benchmark'},name:{type:'string',maxLength:128},sourceUrl:{type:'string',maxLength:2048},sourceFormat:{type:'string',enum:['benchmark-cases-v1','gsm8k-source-v1']},sourceSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},scorer:{type:'string',enum:['exact-text-v1','gsm8k-v1']}}});
const loginPublicKey=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({format:'der',type:'spki'}).toString('base64')
const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><style nonce="fixture">main{display:flex;min-width:0}html,body,#root{margin:0;height:100%;font:14px system-ui}html[data-theme=dark]{--agnes-bg-page:#13161e;--agnes-bg-surface:#1d222d;--agnes-bg-subtle:#242a36;--agnes-text-primary:#e8ecf4;--agnes-text-secondary:#a1acc0;--agnes-line-primary:#343e4e;--agnes-brand-primary:#a09cff;--agnes-brand-on-primary:#151322;--agnes-brand-emphasis-soft:#292742}#root{height:100vh;max-width:100%;border:1px solid #ddd;box-sizing:border-box}</style><script nonce="fixture" type="importmap">{"imports":{"react":"/react.js","react/jsx-runtime":"/react.js","@agnes/web-client":"/host.js","@agnes/web-ui":"/ui.js"}}</script></head><body><div id="root"></div><script type="module" nonce="fixture">
import {createElement as h,createRoot} from 'react'; import {apply} from '/plugin.js';
document.documentElement.dataset.theme=new URL(location.href).searchParams.get('theme')==='dark'?'dark':'light';
let loggedIn=!new URL(location.href).searchParams.has('login');let readiness={status:'ready',sessionId:'A',epoch:1};let binding={availability:'active',lifetime:'profile'};const bindingSubscribers=new Set();const subscribers=new Set();let nextRevision=1;let hold=false;let release;let entry;const disposed=[];
const fixtureRead=(name,args)=>{
 if(name==='list_training_resources')return {defaultSite:'synthetic',defaultGpuCount:1,items:[{site:'synthetic',gpuModel:'A100',gpuCount:1,price:{currency:'CNY',perGpuHour:'2.0000',perHour:'2.0000'}},{site:'synthetic',gpuModel:'A100',gpuCount:2,price:{currency:'CNY',perGpuHour:'2.0000',perHour:'4.0000'}}]};
 if(name==='list_benchmark_resource_profiles')return {items:[{resourceProfile:'cpu-small',cpu:2,memoryGb:4,gpu:0,supported:true,available:true},{resourceProfile:'gpu-1x',cpu:4,memoryGb:16,gpu:1,supported:true,available:false,unavailableReason:'observation_incomplete'}]};
 if(name==='list_benchmark_leases')return {items:[],offset:0,nextOffset:null};
 if(name==='list_resource_pools')return {projectId:args.projectId,items:[{poolId:'synthetic-pool',purpose:'training',site:'synthetic',status:'observation_incomplete',freshness:'stale',capacity:{gpuTotal:4,gpuAvailable:null},queue:{queuedCount:0},gpuModels:['A100'],prices:[]}]};
 if(name==='list_workloads')return {projectId:args.projectId,summary:{total:23},offset:args.offset??0,nextOffset:(args.offset??0)+args.limit<23?(args.offset??0)+args.limit:null,items:Array.from({length:Math.min(args.limit,23-(args.offset??0))},(_,i)=>({workloadId:'aaaaaaaa-aaaa-4aaa-8aaa-'+String((args.offset??0)+i).padStart(12,'0'),kind:args.kind??'training',name:'统一任务 '+((args.offset??0)+i+1),state:'running',gpuCount:1,site:'synthetic',gpuIds:['GPU-synthetic'],progress:{},queue:{}}))};

 const now=new Date().toISOString();
 if(window.paginationTest&&name==='list_training_jobs'){if(args.page===2&&window.failTrainingNext)throw Error('SYNTHETIC_NEXT_PAGE_FAILURE');const start=args.page===2?(window.paginationCount??33)+1:1,count=args.page===2?7:window.paginationCount??33;return {items:Array.from({length:count},(_,i)=>{const n=start+i;return {id:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0'),name:'训练任务 '+String(n).padStart(2,'0'),dataset_name:'客服问答训练数据集.jsonl',state:n%3===0?'running':'succeeded',created_at:new Date(Date.UTC(2026,11,10,12,0,0)-n*60000).toISOString()}}),next_page:args.page===2||!window.paginationMore?null:2};}
 if(window.contract1445){
  if(name==='list_benchmark_catalog')return {items:[],scorers:['exact-text-v1','gsm8k-v1']};
  if(name==='read_training_logs')return {items:[],nextOffset:null};
  if(name==='read_workload_observation'&&args.kind==='training')return {kind:'training',workloadId:args.workloadId,state:'running',phase:'training',terminal:false,pollAfterSeconds:1,traceId:'a'.repeat(32),observedAt:now,progress:{unit:'steps',completed:window.contractStep,total:50},lossSeries:[{step:window.contractStep,value:window.contractStep===2?0:1/window.contractStep,observedAt:now,source:'native_workflow_logs'}],metrics:[]};
  if(name==='read_evaluation')return {cloudJobId:args.cloudJobId,state:'running',completedCases:window.evalCases,totalCases:10,partialMetrics:{completedCases:window.evalCases,totalCases:10,summaryMetrics:{accuracy:0}}};
  if(name==='read_benchmark_import')return {importId:args.importId,state:window.importReady?'ready':'downloading',phase:window.importReady?'ready':'downloading',sourceHost:'github.com',sourceFormat:'benchmark-cases-v1',progress:{downloadedBytes:window.importReady?100:40,totalBytes:100,observedAt:now},archive:{state:window.importReady?'failed':'queued',error:window.importReady?{code:'benchmark_source_archive_unavailable',retryable:true}:undefined},...(window.importReady?{benchmark:{benchmarkVersionId:'bmv_url_ready',snapshotDigest:'a'.repeat(64),caseCount:4}}:{})};
  if(name==='read_workload_trace')return {projectId:args.projectId,traceId:args.traceId,items:[{kind:'training',jobId:'88888888-8888-4888-8888-888888888888',traceId:args.traceId}],anchor:null,nextOffset:null};
 }

 if(window.remoteHistoryMode&&name==='list_training_jobs')return {items:[{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',name:'同名历史训练',dataset_name:'同名历史数据.jsonl',state:'succeeded',phase:'ready',created_at:now},{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',name:'同名历史训练',dataset_name:'同名历史数据.jsonl',state:'succeeded',phase:'ready',created_at:now}],next_page:null};
 if(window.remoteHistoryMode&&['dddddddd-dddd-4ddd-8ddd-dddddddddddd','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'].includes(args.workloadId??args.jobId)&&['read_workload_observation','read_training_observations'].includes(name))return {id:args.jobId,kind:'training',state:'succeeded',phase:'ready',terminal:true,observedAt:now,progress:{completed:50,total:50,unit:'steps'},trainer_summary:{global_step:50,last_loss:1,trend:[{step:50,loss:1}]}};
 if(window.remoteHistoryMode&&name==='read_training_result'){
  if(args.jobId==='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'&&window.failHistoricalResult)throw Error('SYNTHETIC_RESULT_NOT_READY');
  return args.jobId==='dddddddd-dddd-4ddd-8ddd-dddddddddddd'?{kind:'manifest-receipt',versionId:'${modelId}'}:{kind:'training-result',jobId:args.jobId,platform:{model_version_id:'22222222-9999-4999-8999-999999999999'}};
 }

 if((args.workloadId??args.jobId)==='99999999-9999-4999-8999-999999999999'&&['read_workload_observation','read_training_observations'].includes(name))return {id:args.jobId,kind:'training',state:'succeeded',phase:'ready',terminal:true,observedAt:now,progress:{completed:4,total:4,unit:'steps'},trainer_summary:{global_step:4,last_loss:1,trend:[{step:4,loss:1}]}};
 if(window.liveStage!==undefined){
  const stage=window.liveStage,id='88888888-8888-4888-8888-888888888888';
  if(name==='list_training_jobs')return {items:[{id,name:'中文客服 · SFT',state:'pending',phase:'checking_data',created_at:now}],next_page:null};
  if(name==='read_workload_observation'&&args.kind==='training')return {kind:'training',workloadId:id,state:stage===0?'pending':'running',phase:stage===0?'checking_data':stage===1?'preparing_model':'training',terminal:false,pollAfterSeconds:2,observedAt:now,progress:{completed:null,total:stage>1&&stage!==6?50:null,percent:null,unit:'steps'},metrics:stage===6?[{name:'train/loss',value:.4,step:6,observedAt:now}]:[]};
  if(name==='read_training_observations')return {id,telemetry:stage===6?{phases:{trainer_plan_observed:{timestamp:now,details:{total_steps:50}}}}:stage===5?{phases:{trainer_step_observed:{timestamp:now,details:{global_step:5,loss:.6,epoch:.1}}}}:null,state:stage===0?'pending':'running',phase:stage<2?'preparing_model':'training',round_id:null,attempt_id:null,attempts:[],trainer_state:stage<2||stage>=4?'unavailable':'available',progress:{global_step:stage===2?2:stage===3?3:null,total_steps:stage>1&&stage!==6?50:null},trainer_summary:stage===2?{global_step:2,last_loss:1.5,trend:[{step:1,loss:2},{step:2,loss:1.5}]}:stage===3?{global_step:3,last_loss:1.2,trend:[{step:3,loss:1.2}]}:null};
  if(name==='read_training_logs')return {jobId:id,items:[],telemetry:{phases:stage===4?{trainer_step_observed:{timestamp:now,details:{global_step:4,loss:.8,epoch:.08}}}:{}}};
 }

 if(name==='list_training_jobs')return {items:[{id:'88888888-8888-4888-8888-888888888888',name:'中文客服 · SFT',model_name:'示例中文模型',dataset_name:'示例训练集',state:'running',phase:'running',created_at:now}],next_page:null};
 if((name==='read_workload_observation'||name==='read_training_observations')&&window.failObservations)throw Error('SYNTHETIC_OBSERVATION_UNAVAILABLE');
 if(name==='read_workload_observation')return {kind:args.kind,workloadId:args.workloadId,state:window.observationState??'running',phase:window.observationState??'running',terminal:window.observationState==='completed',observedAt:now,pollAfterSeconds:2,progress:window.missingTotal?null:{completed:window.aggregateStep??24,total:80,percent:30,unit:args.kind==='evaluation'?'cases':'steps'},lastSuccessfulObservationAt:now,stageProgress:window.observationState==='completed'?undefined:{completed:1024,total:4096,percent:25,unit:'bytes',phase:'model_export',observedAt:now},stages:window.noStageHistory?[]:[{stage:'gpu_train_export',phase:window.observationState==='completed'?'succeeded':'running',startedAt:now,finishedAt:window.observationState==='completed'?now:null,observedAt:now,count:1}],metrics:[{name:'train/loss',value:.734125,step:24,observedAt:now,source:'synthetic_trainer'}]};
 if(name==='read_training_observations')return {progress:{global_step:window.trainerStep??24,total_steps:80,epoch:1.2,epoch_total:3,epoch_step:4,epoch_steps_total:20,step_seconds_p50:.24,as_of:now,estimated_finish_at:'2026-12-08T12:00:00Z',unavailable_reason:null},trainer_state:'available',trainer_source:'synthetic_trainer',gpu:{state:'allocated',device_count:1,observed_at:now},trainer_summary:{global_step:24,last_loss:.734125,epoch:1.2,log_updated_at:now,effective_options:{learning_rate:.0001,num_train_epochs:3,per_device_train_batch_size:4,max_steps:80,lora_rank:8},evaluation:[{step:12,loss:.8,learning_rate:.00002},{step:24,loss:.65,learning_rate:.00001}],trend:[{step:1,loss:2.2,learning_rate:.0001},{step:6,loss:1.8,learning_rate:.00005},{step:12,loss:1.2,learning_rate:.00002},{step:24,loss:.734125,learning_rate:.00001}]},rounds:[],attempts:[]};
 if(name==='read_training_gpu_metrics'&&window.gpuMissing)return {status:'unavailable',quality:'missing',reasonCodes:['gpu_observation_pending'],devices:[]};
 if(name==='read_training_gpu_metrics')return {status:'ok',quality:'fresh',source:window.contract1445?'training_pod_nvidia_smi':'runner_nvml',latestSampleAt:now,stepSeconds:60,reasonCodes:[],stage:{stage:'trainer',phase:'gpu_train_export',state:'running',startedAt:now,finishedAt:null},devices:[{deviceRef:'GPU 0',metrics:Object.fromEntries(['util_percent','fb_used_mib','fb_free_mib','fb_total_mib','temperature_c','power_w'].map((k,i)=>[k,[{at:new Date(Date.now()-60000).toISOString(),value:0},{at:now,value:[74,1024,8192,9216,45,128][i]}]])),sampleCountByMetric:Object.fromEntries(['util_percent','fb_used_mib','fb_free_mib','fb_total_mib','temperature_c','power_w'].map(k=>[k,2]))}]};
 if(name==='read_deployment_metrics')return {stepSeconds:60,series:[{name:'gpu.utilization',deviceRef:'GPU 0',unit:'%',samples:[{at:new Date(Date.now()-60000).toISOString(),value:0},{at:now,value:74}]}]};
 if(name.endsWith('_logs'))return {items:[{timestamp:now,level:'info',event:'training.progress',diagnostic:{message:'合成测试日志 · 24 / 80 步'},details:{global_step:24,loss:.734125,learning_rate:.00001,grad_norm:0,bytes:0,total_bytes:4096,speed_bps:128,elapsed_seconds:1.2}}],nextOffset:null};
 if(window.evalCatalogTest&&name==='list_deployments')return args.page===2?{items:[{deploymentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'项目已有服务',state:'ready',expiresAt:'2999-01-01T00:00:00Z'}],next_page:null}:{items:[{deploymentId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',name:'已停止的服务',state:'deleted'}],next_page:2};
 if(window.evalCatalogTest&&name==='list_project_benchmarks'){if(window.failBenchmarkOptions)throw Error('SYNTHETIC_DIRECTORY_UNAVAILABLE');return {items:window.emptyBenchmarkOptions?[]:[{benchmarkVersionId:'bmv_existing',name:'项目已有题集',caseCount:50},{benchmarkVersionId:'bmv_existing',name:'项目已有题集',caseCount:50}],next_page:null};}
 if(name==='list_project_members')return {items:[{subject:'a'.repeat(64),role:'owner'}]};
 if(name==='list_project_tokens')return {items:[{tokenId:'${benchmarkId}',name:'合成凭据元数据',scopes:['read'],createdAt:now,revokedAt:null}]};
 if(name==='list_deployments')return {items:[{deploymentId:'99999999-9999-4999-8999-999999999999',name:'客服推理服务',state:'running',updatedAt:now}],next_page:null};
 if(name==='read_deployment')return {state:'running',weightPreparation:{downloadedBytes:1024,totalBytes:4096,state:'downloading'},queue:{position:1}};
 if(name==='list_evaluations'&&window.loadingTest)return {items:[{cloudJobId:args.offset?'cccccccc-cccc-4ccc-8ccc-cccccccccccc':'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',state:'completed',benchmarkVersionId:'bmv_existing'}],nextOffset:args.offset?null:200};
 if(name==='list_evaluations'&&window.experimentTest)return {items:[{cloudJobId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',state:'completed',benchmarkVersionId:'bmv_existing'},{cloudJobId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',state:'completed',benchmarkVersionId:'bmv_existing'}],nextOffset:null};
 if(name==='list_evaluations')return {items:[{cloudJobId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'中文能力验证',state:'running',updatedAt:now}],nextOffset:null};
 if(name==='read_evaluation')return {state:'running',completedCases:24,totalCases:80,partialMetrics:{completedCases:24,totalCases:80,summaryMetrics:{accuracy:.75}}};
 if(name==='read_evaluation_cases')return {items:[{caseId:'case-01',verdict:'pass',responseText:'合成模型回答',latencyMs:128,usage:{total_tokens:40}}],nextOffset:args.offset===0?20:null};
 if(name==='list_project_benchmarks')return {items:[{benchmarkVersionId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',name:'中文测试题集',state:'ready'}],next_page:null};
 return structuredClone(catalogs.find(c=>c.query===name)?.value??{items:[]});
};
const fixture=window.syntheticRecovery,initial=${safe(projection)};window.queries=[];window.held=false;const tasks=new Map(fixture?.tasks),tickets=new Map(fixture?.tickets);let activeTaskId=fixture?.activeTaskId??null;window.effectCalls=fixture?.effects??[];window.approvalReads=[];window.assistance=fixture?.assistance??[];window.chatInputs=new Map();window.chatAttempts=[];window.failAssistance=false;const formCatalog=${safe(formCatalog)};
let plan=fixture?.plan??null;const catalogs=fixture?.catalogs??${safe(fixtureCatalogs)},refs=fixture?.refs??${safe(fixtureRefs)};
window.syntheticHostSnapshot=()=>({tasks:[...tasks],tickets:[...tickets],activeTaskId,effects:window.effectCalls,assistance:window.assistance,catalogs,refs,plan});
const pendingFor=workspaceId=>[...tickets].flatMap(([ticketId,t])=>{
 if(t.session===workspaceId&&t.retryingRecipe)return [{ticketId,operationId:t.operationId,taskId:t.taskId,tool:t.tool,retryingRecipe:true}];
 if(t.session!==workspaceId||!t.decision)return [];
 const handoff=Boolean(t.delayedAssistance?.launchPending);
 return t.receipt&&!handoff?[]:[{ticketId,operationId:t.operationId,taskId:t.taskId,tool:t.tool,handoff}];
});
const makeSnapshot=id=>{const view=structuredClone(initial);view.data.state=id==='B'?'B 会话训练中':'A 会话训练中';view.data.flow[0].details=id==='B'?'模型：示例模型 B':'模型：示例模型 A';view.data.metrics.step=nextRevision===1?24:25;const list=[...tasks.values()].filter(t=>t.session===id).sort((a,b)=>String(b.updatedAt??'').localeCompare(String(a.updatedAt??'')));return {state:'ready',revision:id+'-'+nextRevision+'-'+(window.selectedReadTask??'active'),view,controls:{revision:id+'-'+nextRevision+'-'+(window.selectedReadTask??'active'),activeTaskId,assistance:window.assistance,pending:pendingFor(id),plan,planRevision:plan?.revision??null,tasks:list.map(({args,...task})=>({...task,operation:args.request?.operation??null})),selectedTask:list.find(t=>t.id===window.selectedReadTask)||list.find(t=>t.id===activeTaskId)||null,catalogs,refs:window.excludeCloudRefs?{...refs,cloud:[]}:refs}}};
window.completedTraining=()=>{
 if(window.trainingFixtureReady)return;window.trainingFixtureReady=true;
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',runId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 plan={id:'prior-plan',revision:30,phase:'confirmed-draft',blockers:[],args:{action:'update',projectId:'${projectId}',modelId:'${modelId}',datasetId:'${modelId}',goal:'上一轮训练目标',successCriteria:'旧验收'}};
 tasks.set(id,{id,revision:2,session:'C',tool:'posttrain_training_prepare',title:'模型训练',args:{},run:{runId,specDigest:'c'.repeat(64),phase:'succeeded',kind:'training'},updatedAt:new Date().toISOString()});activeTaskId=id;
 refs.training.push({runId,phase:'succeeded',kind:'training',specDigest:'c'.repeat(64),projectId:'${projectId}',outputModelId:'${modelId}',remoteId:'99999999-9999-4999-8999-999999999999',datasetName:'已核实的训练数据集',name:'已完成的历史训练'});
 catalogs.find(c=>c.query==='list_project_models').value.items.push({id:'66666666-6666-4666-8666-666666666666',name:'另一基础模型',ready_at:'2026-12-07',trainable:true});
 catalogs.find(c=>c.query==='list_datasets').value.items.push({id:'77777777-7777-4777-8777-777777777777',name:'另一训练集',samples:32,state:'ready',can_train:true,format:'alpaca-sft-v1'});nextRevision++;
};
window.externalEdit=goal=>{const task=tasks.get(activeTaskId);if(!task)throw Error('No shared draft');task.args.goal=goal;task.revision++;task.source='visual';nextRevision++};
let locale='zh-CN';const localeListeners=new Set(),localeCatalogs=new Map();window.setLocale=value=>{locale=value;for(const fn of localeListeners)fn()};let consoleEntry;const spaces=[{id:'C',title:'独立控制台任务'},{id:'D',title:'另一份任务'}];
const ctx={agnes:{workspace:{list:async()=>({items:window.projects??[{path:'/synthetic/AGH',workspaceId:'route-project',name:'AGH',available:true}]}),ensure:async name=>{window.projects??=[];const workspace=window.projects.find(r=>r.name===name)??{path:'/synthetic/'+name,workspaceId:'post-training-project',name,available:true};if(!window.projects.includes(workspace))window.projects.push(workspace);return {workspace}}},session:{list:async({q})=>({items:window.chatSessions?.has(q.text)?[{sessionId:q.text,...window.chatTitles?.get(q.text)}]:[]}),rename:async(id,title)=>{window.chatTitles??=new Map();window.chatTitles.set(id,{title,titleSource:'user'});return {title,archived:false}}},createSession:async options=>{window.chatCreates??=[];window.chatCreates.push(options);window.chatSessions??=new Map();if(!window.chatSessions.has(options.sessionKey))window.chatSessions.set(options.sessionKey,{id:options.sessionKey});const session=window.chatSessions.get(options.sessionKey);session.followUp=async()=>{throw Error('USER_INPUT_MUST_NOT_BE_FABRICATED')};if(window.failCreation){window.failCreation=false;throw Error('SYNTHETIC_CREATE_RESPONSE_LOST')}return session},call:async()=>({decisions:window.nativeDecision?[{handle:{id:window.nativeDecision.id}}]:[]}),services:{call:async(name)=>{if(name==='posttrain.assist.session'&&!window.oldAssistant)return {protocol:'ordinary-v1',sessionId:readiness.sessionId};throw Error('SESSION_QUERY_NOT_ALLOWED_IN_CONSOLE')},effect:async(name,input,options)=>{window.effectCalls.push({name,input,session:true});if(name==='posttrain.assist.start'){window.chatAttempts.push({id:options.sessionId,input,...options});window.chatInputs.set(options.operationId,{id:options.sessionId,input,...options});if(window.failAssistance)throw Error('SYNTHETIC_LOST_RESPONSE');return {queued:true}}if(name==='posttrain.console.link'){const ticketId=crypto.randomUUID(),operationId=crypto.randomUUID();tickets.set(ticketId,{connect:input.workspaceId||'S-'+readiness.sessionId,sessionId:readiness.sessionId});if(window.holdLink){window.linkHeld=true;await new Promise(resolve=>window.releaseLink=resolve)}return {output:{ticketId,operationId,service:'posttrain.console.connect'}}};throw Error('UNEXPECTED_SESSION_EFFECT')}}},session:{readiness:{getSnapshot:()=>readiness,subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)}}},availability:{getSnapshot:()=>binding,subscribe:fn=>{bindingSubscribers.add(fn);return()=>bindingSubscribers.delete(fn)}},theme:{getSnapshot:()=>document.documentElement.dataset.theme||'light',subscribe:()=>()=>{}},locale:{t:(key,vars)=>{const catalogs=[...localeCatalogs.values()].reverse();const template=catalogs.map(c=>c[locale]?.[key]).find(v=>v!==undefined)??catalogs.map(c=>c.en?.[key]).find(v=>v!==undefined)??key;return template.replace(/\\{(\\w+)\\}/g,(match,name)=>vars&&Object.hasOwn(vars,name)?String(vars[name]):match)},getSnapshot:()=>locale,subscribe:fn=>{localeListeners.add(fn);return()=>localeListeners.delete(fn)},register:(namespace,catalog)=>{localeCatalogs.set(namespace,catalog);return()=>localeCatalogs.delete(namespace)},bind:namespace=>(key,vars)=>{const template=localeCatalogs.get(namespace)?.[locale]?.[key]??localeCatalogs.get(namespace)?.en?.[key]??key;return template.replace(/\\{(\\w+)\\}/g,(match,name)=>vars&&Object.hasOwn(vars,name)?String(vars[name]):match)}},effect:fn=>disposed.push(fn()),homeEntries:{register:value=>{consoleEntry=value;disposed.push(()=>consoleEntry=undefined);return()=>consoleEntry=undefined}},workbenchPanels:{register:value=>{entry=value;disposed.push(()=>{entry=undefined});return()=>{entry=undefined}}},profile:{services:{effect:async(name,input)=>{
window.effectCalls.push({name,input});
if(name==='posttrain.assist.launch'){
 const row=window.assistance.find(r=>r.id===input.assistanceId);if(!row)throw Error('ASSIST_ACCESS_DENIED');
 if(input.stage==='failed'){row.state='connection-failed';row.error='ASSIST_CHAT_CREATION_FAILED';return {state:'completed',output:{}}}
 if(input.stage==='prepare'){row.error=null;row.launchSessionId??=crypto.randomUUID();row.launchCwd??=input.cwd;row.title??=(input.locale==='en'?'Training':'训练')+' · '+row.runId.slice(0,8)}
 else{if(input.sessionId!==row.launchSessionId)throw Error('ASSIST_CONVERSATION_CONFLICT');row.sessionId=input.sessionId;row.state=input.stage==='submitted'?'handed-off':'waiting-agent';if(input.stage==='submitted')row.launchPending=false}
 nextRevision++;return {state:'completed',output:{sessionId:row.launchSessionId,cwd:row.launchCwd,agent:'@agh/posttrain-plugin#task-assistant',title:row.title,alreadyQueued:row.launchPending===false}};
}
if(name==='posttrain.assist.action'){const row=window.assistance.find(r=>r.id===input.assistanceId);if(input.action==='read')row.unread=false;if(input.action==='stop')row.state='stopped';nextRevision++;return {state:'completed',output:row};}
if(name==='posttrain.auth.login'){if(JSON.stringify(input).includes('synthetic-browser-token'))throw Error('PLAINTEXT_IN_SERVICE_INPUT');loggedIn=true;return {state:'completed',output:{authenticated:true}}}
if(name==='posttrain.auth.logout'){loggedIn=false;return {state:'completed',output:{authenticated:false,state:'logged-out'}}}
if(name==='posttrain.console.open')return {state:'completed',output:{workspace:spaces[0]}};
if(name==='posttrain.console.connect'){if(window.refuseLink)return {state:'failed',code:'CONSOLE_SESSION_HAS_RECORDS'};const id=tickets.get(input.ticketId)?.connect;if(!spaces.some(s=>s.id===id))spaces.push({id,title:'会话任务 · '+tickets.get(input.ticketId)?.sessionId,sourceSessionId:tickets.get(input.ticketId)?.sessionId});return {state:'completed',output:{workspace:spaces.find(s=>s.id===id)}}};
if(name==='posttrain.console.create'){const workspace={id:crypto.randomUUID(),title:input.title};spaces.push(workspace);return {state:'completed',output:{workspace}}}
if(name==='posttrain.console.ingest')return {state:'completed',output:{received:input.offset+atob(input.data).length,total:input.size,path:input.offset+atob(input.data).length===input.size?'posttrain-file://'+input.fileId+'/'+input.name:null}};
if(name==='posttrain.console.bind'){const ticketId=crypto.randomUUID();tickets.set(ticketId,{...input,session:input.workspaceId});return {state:'completed',output:{ticketId,operationId:input.operationId,service:input.action==='invoke'&&formCatalog.some(tool=>tool.name===input.tool&&tool.approval)?'posttrain.ui.execute':'posttrain.ui.local'}}}
const t=tickets.get(input.ticketId);if(!t||!spaces.some(s=>s.id===t.session))throw Error('SCOPE_MISMATCH');
if(t.action==='invoke'&&t.tool==='posttrain_training_submit'){
 if(document.querySelector('dialog.pt-task-drawer')?.open)throw Error('PLUGIN_MODAL_BLOCKS_NATIVE_APPROVAL');
 if(!t.decision){t.decision={id:crypto.randomUUID()};window.nativeDecision=t.decision;const modal=document.createElement('div');modal.setAttribute('role','dialog');modal.setAttribute('aria-label','合成原生审批');modal.style.cssText='position:fixed;inset:20%;z-index:999999;background:Canvas;color:CanvasText;padding:24px';for(const label of ['允许一次','拒绝']){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{t.answer=label==='允许一次';window.nativeDecision=null;modal.remove()};modal.append(b)}document.body.append(modal);return {state:'approval-required',decision:t.decision};}
 if(t.answer===undefined)return {state:'approval-required',decision:t.decision};
 if(!t.answer)return {state:'refused'};
 if(window.holdSubmitDispatch){window.submitDispatchHeld=true;await new Promise(resolve=>window.releaseSubmitDispatch=resolve)}
 if(window.submitResponseUnknown)return {state:'unknown'};
 return acceptTraining(t);
}
const before=tasks.get(t.taskId);if((before?.revision??0)!==t.expectedRevision)return {state:'refused',code:'UI_REVISION_CONFLICT'};
if(t.action==='invoke'&&t.tool==='posttrain_project_read'){if(window.unknownRead===t.args.query){window.unknownReadHeld=true;await new Promise(resolve=>window.releaseUnknownRead=resolve);return {state:'unknown'}}window.readStarts??=[];window.readStarts.push({name:t.args.query,args:t.args.args});if(t.args.query==='list_training_jobs'&&t.args.args.page===2&&window.holdTrainingNext){window.trainingNextHeld=true;await new Promise(resolve=>window.releaseTrainingNext=resolve)}if(window.blockQueries?.[t.args.query])await new Promise((resolve,reject)=>(window.blockedReads??=[]).push({name:t.args.query,resolve,reject}));if(window.failQueries?.[t.args.query])throw Error('SYNTHETIC_READ_FAILURE');if(t.args.query==='read_training_result'&&window.holdTrainingResults){window.trainingResultsHeld=true;await new Promise(resolve=>(window.trainingResultReleases??=[]).push(resolve))}if(t.args.query==='list_project_members'&&window.holdMembers){window.membersHeld=true;await new Promise(resolve=>window.releaseMembers=resolve);window.membersHeld=false}if(t.args.query==='read_training_observations'&&window.holdTrainer)await new Promise(resolve=>window.releaseTrainer=resolve);if(t.args.query==='read_workload_observation'&&window.holdAggregate)await new Promise(resolve=>window.releaseAggregate=resolve);if(t.args.query==='read_training_logs'&&window.holdLogs)await new Promise(resolve=>window.releaseLogs=resolve);if(t.args.query==='read_training_gpu_metrics'&&window.holdGpu)await new Promise(resolve=>window.releaseGpu=resolve);return {state:'completed',output:{result:{structured:fixtureRead(t.args.query,t.args.args)}}};}
if(t.action==='save'){const task={id:t.taskId,revision:t.expectedRevision+1,tool:t.tool,args:structuredClone(t.args),title:t.tool==='posttrain_eval_prepare'?'评测题集':'训练草案',source:'visual',session:t.session,updatedAt:new Date().toISOString()};if(t.tool==='posttrain_plan'){plan??={id:crypto.randomUUID(),revision:0};plan={...plan,id:!before&&t.args.action==='start'?crypto.randomUUID():plan.id,revision:plan.revision+1,phase:'draft-ready',blockers:['需要重新校验'],args:structuredClone(t.args)}}tasks.set(task.id,task);activeTaskId=task.id;nextRevision++;const savedPlanRevision=plan?.revision??null;if(window.prevalidatedRefresh&&t.tool==='posttrain_plan'){plan.revision+=3;plan.blockers=[];}return {state:'completed',output:{task,planRevision:savedPlanRevision}}}if(t.action==='invoke'&&t.tool==='posttrain_plan'&&plan){if(t.args.action!=='start'&&t.args.expectedRevision!==plan.revision)throw Error('POSTTRAIN_REVISION_CONFLICT');if((t.args.action!=='confirm'||window.holdSubmitConfirmation)&&window.holdSubmitCheck){t.retryingRecipe=window.coldRecipe;window.submitCheckHeld=true;await new Promise(resolve=>window.releaseSubmitCheck=resolve);t.retryingRecipe=false}
 if(t.args.action!=='confirm'){window.submitCheckValidated=true;if(window.refreshBindingOnCheck)binding={...binding,...(window.changeBindingIdentity?{activationId:'different-activation'}:{})};if(window.refreshBindingOnCheck&&!window.changeBindingIdentity)for(const notify of bindingSubscribers)notify();if(window.failSubmitCheck)throw Error('SYNTHETIC_VALIDATION_UNAVAILABLE');}
 const {action,confirmation,expectedRevision,...values}=t.args;plan={...plan,revision:plan.revision+1,phase:window.validationUnavailable||window.validationBlocked?'blocked':action==='confirm'?'confirmed-draft':'draft-ready',blockers:window.validationUnavailable?['平台查询未完成，尚无法判断训练配置是否有效；请重试或检查权限。']:window.validationBlocked?['基础模型版本未就绪或不在当前查询页；请核对页码']:[],missing:[],checks:[...(window.validationUnavailable?[{id:'project',label:'查询训练输入、数据与配方',state:'error',failure:{query:'list_training_recipes',code:window.coldRecipe?'recipe_observation_unavailable':'MCP_HTTP_ERROR',status:503}}]:[]),{id:'identity',label:'连接项目平台',state:'done'},{id:'validate',label:'校验版本与训练资格',state:window.validationUnavailable?'pending':window.validationBlocked?'error':'done'}],args:{...values,action:'update'}};
 tasks.set(t.taskId,{...before,args:{...plan.args,expectedRevision:plan.revision},revision:before.revision+1,updatedAt:new Date().toISOString()});activeTaskId=t.taskId;nextRevision++;
 return {state:'completed',output:{result:{structured:{id:plan.id,revision:plan.revision,phase:plan.phase,blockers:plan.blockers,missing:plan.missing,checks:plan.checks}}}};
}
if(t.action==='invoke'&&t.tool==='posttrain_cloud_prepare'){
 const runId=crypto.randomUUID(),digest='e'.repeat(64),operation=t.args.request.operation;
 tasks.set(t.taskId,{...before,run:{runId,specDigest:digest,phase:'prepared',kind:'cloud'},canExecute:true,updatedAt:new Date().toISOString()});activeTaskId=t.taskId;nextRevision++;
 refs.cloud.push({runId,phase:'prepared',operation,projectId:t.args.request.projectId,name:operation,specDigest:digest});
 return {state:'completed',output:{result:{structured:{id:runId,digest,phase:'prepared',operation,review:t.args.request}}}};
}
if(t.action==='invoke'&&t.tool==='posttrain_training_prepare'&&plan){if(window.holdSubmitPrepare){window.submitPrepareHeld=true;await new Promise(resolve=>window.releaseSubmitPrepare=resolve)}
 if(plan.phase!=='confirmed-draft')throw Error('CONFIRMED_TRAINING_PLAN_REQUIRED');const runId=crypto.randomUUID(),digest='d'.repeat(64);
 tasks.set(t.taskId,{...before,run:{runId,specDigest:digest,phase:'prepared',kind:'training'},canExecute:true,updatedAt:new Date().toISOString()});activeTaskId=t.taskId;nextRevision++;
 refs.training.push({runId,phase:'prepared',kind:'training',specDigest:digest,projectId:plan.args.projectId,name:'新的训练请求'});
 return {state:'completed',output:{result:{structured:{id:runId,digest,phase:'prepared',kind:'training',spec:{...plan.args,planId:plan.id,...(window.swapPreparedConfig?{modelId:'66666666-6666-4666-8666-666666666666'}:{})}}}}};
}
return {state:'completed',output:{result:{structured:{phase:'prepared'}}}}
},readOperation:async(name,operationId,options)=>{
 if(window.failReceiptPoll){window.failReceiptPoll=false;throw Error('synthetic receipt outage')}
 if(name!=='posttrain.ui.execute'||options?.includeApprovalStatus!==true)throw Error('UNEXPECTED_RECEIPT_POLL')
 const ticket=[...tickets.values()].find(t=>t.operationId===operationId)
 window.approvalReads.push(operationId)
 if(!ticket?.decision)return {state:'unknown'}
 return ticket.receipt??{state:'approval-required',approvalStatus:ticket.answer===undefined?'pending':ticket.answer?'allowed':'rejected'}
},query:async(name,input,scope)=>{
window.queries.push({name,input,scope});if(name==='posttrain.assist.inbox')return {items:window.assistance.filter(r=>r.unread||r.launchPending)};if(name==='posttrain.assist.read')return {items:window.assistance};if(name==='posttrain.console.list')return {workspaces:spaces};if(name==='posttrain.console.catalog')return {tools:formCatalog,queries:[]};
if(name==='posttrain.assist.recoverhandoff'){
 const ticket=tickets.get(input.ticketId)
 if(!ticket?.delayedAssistance||ticket.operationId!==input.operationId||ticket.session!==input.workspaceId)throw Error('UNEXPECTED_ASSISTANCE_RECOVERY')
 if(!window.acceptanceAvailable)return {state:'pending'}
 if(!window.assistance.includes(ticket.delayedAssistance))window.assistance.push(ticket.delayedAssistance)
 return {state:'accepted',assistance:ticket.delayedAssistance}
}
if(name==='posttrain.experiments.read'){if(window.holdExperiments)await new Promise(resolve=>window.releaseExperiments=resolve);if(input.baselineJobId)return {comparable:true,reasons:[],caseCount:2,benchmarkVersionId:'bmv_existing',snapshotDigest:'a'.repeat(64),baseline:{cloudJobId:input.baselineJobId,summaryMetrics:{accuracy:0}},candidate:{cloudJobId:input.candidateJobId,summaryMetrics:{accuracy:.5}},rows:[{caseId:'case-01',baseline:{score:0,observedModel:'baseline',finish_reason:'stop'},candidate:{score:1,observedModel:'candidate',finish_reason:'stop'},delta:1}],nextOffset:null};return {items:[]}};
 if(name==='posttrain.auth.status'&&window.loginFailure)throw Error('SYNTHETIC_CONNECTION_LOST');
 if(name==='posttrain.auth.status')return {state:loggedIn?'authenticated':'logged-out',authenticated:loggedIn,persistence:'memory',epoch:'fixture'};
if(name==='posttrain.auth.challenge')return {challengeId:crypto.randomUUID(),publicKey:${safe(loginPublicKey)}};
if(name==='posttrain.console.read'){window.selectedReadTask=input.taskId;const snapshot=makeSnapshot(input.workspaceId);if(window.changePlanAfterValidation&&window.submitCheckValidated&&plan?.phase==='draft-ready'){plan.revision++;window.changePlanAfterValidation=false}if(input.runId)snapshot.controls.detail={runId:input.runId,kind:'training',phase:refs.training.find(r=>r.runId===input.runId)?.phase??'succeeded',result:refs.training.find(r=>r.runId===input.runId)?.phase==='succeeded'?{versionId:'${modelId}'}:null,projectId:'${projectId}',configuration:window.receiptTest?{projectId:'${projectId}',projectName:'示例训练项目',modelName:'示例模型',datasetName:'long-training-dataset-name-with-version-and-project-id.jsonl',recipeId:'sft-lora-v1',trainingObjective:'sft',updateMethod:'lora',goal:'提升客服回答一致性',successCriteria:'以真实评测结果核验',trainingOptions:{learning_rate:0,num_train_epochs:3,max_steps:50,lora_rank:8}}:{modelName:'示例模型',goal:'合成目标'}};if(window.contract1445&&input.runId==='abababab-abab-4bab-8bab-abababababab')snapshot.controls.detail={runId:input.runId,kind:'cloud',operation:'freeze-benchmark',phase:window.importReady?'ready':'downloading',projectId:'${projectId}',benchmarkImportId:'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd',observation:fixtureRead('read_benchmark_import',{importId:'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd'})};if(window.receiptTest&&snapshot.controls.detail)snapshot.controls.detail.result=window.receiptMissingResult?null:{versionId:'${modelId}',kind:'manifest-receipt',resourceReleased:false,platform:{model_version_id:'${modelId}'}};if(hold&&input.workspaceId==='C'){hold=false;window.held=true;await new Promise(resolve=>release=resolve)}return snapshot}
if(name!=='posttrain.workbench.read'||scope.sessionReads[0]!==input.sessionId)throw Error('UNEXPECTED_QUERY');window.selectedReadTask=input.taskId;const snapshot=makeSnapshot(input.sessionId);if(hold&&input.sessionId==='A'){hold=false;window.held=true;await new Promise(resolve=>release=resolve)}return snapshot
}}}};
for(const key of ['session','availability','profile']){const value=ctx[key];Object.defineProperty(ctx,key,{get:()=>value,enumerable:false})}
function acceptTraining(ticket){
 if(ticket.receipt)return ticket.receipt
 window.acceptedTrainingCount=(window.acceptedTrainingCount??0)+1
 for(const ref of refs.training)if(ref.runId===ticket.args.runId)ref.phase='accepted'
 for(const task of tasks.values())if(task.run?.runId===ticket.args.runId)task.run.phase='accepted'
 let assistance
 if(ticket.agentAssist){
  assistance={id:crypto.randomUUID(),taskId:ticket.taskId,runId:ticket.args.runId,kind:'training',workspaceId:ticket.session,state:'awaiting-session',sessionId:null,launchProtocol:ticket.nativeHandoff?'host-v1':'system-v1',launchPending:true,unread:false}
  if(ticket.delayed)ticket.delayedAssistance=assistance
  else window.assistance.push(assistance)
  nextRevision++
 }
 return ticket.receipt={state:'completed',output:{result:{structured:{phase:ticket.delayed?'submitting':'accepted'}},...(ticket.delayed?{assistancePending:true}:assistance?{assistance}:{})}}
}
window.advanceCheckedPlan=()=>{plan.revision+=3;nextRevision++;};
window.completeApprovedReceipt=()=>{const ticket=[...tickets.values()].findLast(t=>t.answer===true);if(!ticket)throw Error('NO_APPROVED_OPERATION');ticket.delayed=true;acceptTraining(ticket);return {workspaceId:ticket.session,ticketId:[...tickets].find(([,t])=>t===ticket)[0],operationId:ticket.operationId,taskId:ticket.taskId}}
window.useAdditiveUi=()=>{delete ctx.agnes.workspace;delete ctx.agnes.createSession;delete ctx.agnes.session;delete ctx.locale.bind};
const additive=new URLSearchParams(location.search).get('additive')
if(additive)window.useAdditiveUi()
if(additive==='matched'){
 const operations=new Map();window.handoffStarts=[]
 ctx.profile.handoffs={
  async readOperation(action,operationId){
   if(action!=='assist')throw Error('UNDECLARED_HANDOFF');
   return operations.get(operationId)??{state:'refused',code:'HANDOFF_NOT_FOUND'}
  },
  async start(action,input,{operationId}){
   const row=window.assistance.find(r=>r.id===input.taskRef&&r.launchProtocol==='host-v1');
   if(action!=='assist'||operationId!==input.taskRef||!row)throw Error('UNAUTHORIZED_TASK_REF')
   window.handoffStarts.push(input.taskRef)
   if(!operations.has(operationId)){
    operations.set(operationId,{state:'pending',code:'HANDOFF_RETRY_START'})
    return {state:'queued'}
   }
   row.launchPending=false
   operations.set(operationId,{state:'completed',sessionId:'ordinary-'+input.taskRef})
   return operations.get(operationId)
  }
 }
}
apply(ctx);if(!entry||entry.edge!=='right'||entry.id!=='posttrain-workbench')throw Error('RIGHT_PANEL_MISSING');if(!entry.when({data:{session:{id:'A'}}}))throw Error('SESSION_PANEL_HIDDEN');if(entry.when({}))throw Error('PANEL_VISIBLE_WITHOUT_SESSION');window.panelRegistered=()=>Boolean(entry);const root=createRoot(document.getElementById('root'));root.render(h(entry.component));window.openPage=(id,selection)=>{if(id!==consoleEntry.id)throw Error('UNKNOWN_PAGE');root.render(h(consoleEntry.component,{context:{selection}}))};window.openConsole=id=>window.openPage('posttrain-workbench',{workspaceId:id});window.openProgress=()=>root.render(h(entry.component));
window.addUrlBenchmark=()=>{refs.cloud.push({runId:'abababab-abab-4bab-8bab-abababababab',operation:'freeze-benchmark',phase:'downloading',projectId:'${projectId}',benchmarkImportId:'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd',name:'网址导入测试',specDigest:'a'.repeat(64)});nextRevision++};window.update=()=>{nextRevision++};window.holdNext=()=>{hold=true;window.held=false};window.switchSession=id=>{readiness=id?{status:'ready',sessionId:id,epoch:(readiness.epoch??0)+1}:{status:'no-session',epoch:(readiness.epoch??0)+1};for(const fn of subscribers)fn()};window.releaseOld=()=>release?.();window.dispose=()=>{root.unmount();for(const off of disposed)off?.()};
</script></body></html>`
const assets = new Map([['/', ['text/html', pageHtml]], ['/react.js', ['text/javascript', react]],['/ui.js',['text/javascript',ui]], ['/plugin.js', ['text/javascript', client]],['/host.js',['text/javascript',`export const homeNavigation={open:(id,selection)=>window.openPage(id,selection)}`]]])
const server = createServer((request, response) => { const asset = assets.get(new URL(request.url,'http://localhost').pathname); if (!asset) return response.writeHead(404).end(); response.writeHead(200, { 'Content-Type': asset[0], 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'nonce-fixture'; style-src 'nonce-fixture'; connect-src 'self'; img-src 'none'" }); response.end(asset[1]) })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
if(process.argv.includes('--serve-only')){console.log(JSON.stringify({url:`http://127.0.0.1:${server.address().port}/`,output}));await new Promise(()=>{})}
async function historicalVersionChecks(page,theme,width){
 await page.evaluate(()=>{window.remoteHistoryMode=true;window.holdTrainingResults=true;window.failHistoricalResult=true;window.openConsole('C')});
 await page.getByLabel('所属项目',{exact:true}).selectOption(projectId);
 assert.equal(await page.evaluate(()=>window.trainingResultsHeld===true),false,'Training lists do not eagerly fetch every historical result');
 await page.getByRole('button',{name:'读取输出版本',exact:true}).nth(0).click();await page.getByRole('button',{name:'读取输出版本',exact:true}).nth(1).click();
 await page.waitForFunction(()=>window.trainingResultsHeld===true);
 await page.getByText('正在读取输出版本…',{exact:true}).nth(1).waitFor();
 assert.equal(await page.getByText('正在读取输出版本…',{exact:true}).count(),2,'Only the two explicitly requested historical jobs are read');
 assert.equal(await page.locator('tr[data-training-output-id]').count(),0);
 await page.evaluate(()=>{window.holdTrainingResults=false;for(const release of window.trainingResultReleases??[])release()});
 const first=page.locator('tr[data-training-output-id="'+modelId+'"]');await first.waitFor();
 await page.getByText('输出版本读取失败，可刷新重试',{exact:true}).waitFor();
 assert.equal(await page.locator('tr[data-training-output-id]').count(),1,'A failed result cannot replace the other job’s valid output');
 await page.evaluate(()=>window.failHistoricalResult=false);
 await page.getByRole('button',{name:'刷新数据',exact:true}).click();
 await page.locator('tr[data-training-output-id="22222222-9999-4999-8999-999999999999"]').waitFor();
 await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-remote-training-output.png`)});
 await first.getByRole('button',{name:'查看详情',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.readStarts.filter(r=>r.name==='list_training_artifacts').length),0,'Artifact directories are not eagerly read on entering completed training');
 await page.getByText('训练产物',{exact:true}).click();
 await page.waitForFunction(()=>window.readStarts.some(r=>r.name==='list_training_artifacts'));
 await page.getByRole('button',{name:'返回列表',exact:true}).click();
 await page.getByLabel('搜索任务',{exact:true}).fill(modelId);
 assert.equal(await page.locator('tbody tr').count(),1);
 assert.match(await first.innerText(),/dddddddd/,'The selected model version resolves back to its native training task');
 await first.getByRole('button',{name:'部署此版本',exact:true}).click();
 assert.equal(await page.getByLabel('模型版本',{exact:true}).getAttribute('data-selected-id'),modelId);
 const evidence=page.getByRole('region',{name:'已选模型版本',exact:true});
 await evidence.getByText('dddddddd-dddd-4ddd-8ddd-dddddddddddd',{exact:true}).waitFor();
 await evidence.getByText('此版本已与平台训练任务的结果核对。',{exact:true}).waitFor();
 await page.getByLabel('模型版本',{exact:true}).click();
 const option=page.getByRole('option',{name:new RegExp(modelId)});
 assert.match(await option.innerText(),/来源任务.*dddddddd/);
 await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-remote-model-link.png`)});
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'准备模型部署',exact:true}).click();
 await page.getByRole('button',{name:'查看请求详情',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.action==='invoke'&&c.input.tool==='posttrain_cloud_prepare').at(-1).input.args.request.modelVersionId),modelId);
 assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>['posttrain_training_submit','posttrain_cloud_execute'].includes(c.input?.tool)).length),0,'Linking and preparing do not submit a cloud task');
}
async function selectTrainingModel(page,id,source='base'){
 await page.getByRole('combobox',{name:/^(基础模型|Base model)$/}).click()
 await page.getByRole('tab',{name:source==='base'?/^(平台基础模型|Platform base models)$/:/^(项目模型|Project models)$/}).click()
 await page.getByRole('combobox',{name:/^(搜索模型版本|Search model versions)$/}).fill(id)
 await page.getByRole('option',{name:new RegExp(id)}).click()
}
async function selectModelVersion(page,id){
 await page.getByLabel('模型版本',{exact:true}).click();
 await page.getByRole('combobox',{name:'搜索模型版本',exact:true}).fill(id);
 await page.getByRole('option',{name:new RegExp(id)}).click();
}
async function trainingVersionChecks(page,theme,width){
 await page.evaluate(()=>window.completedTraining());
 const nav=page.getByRole('navigation',{name:'后训练功能分区'});
 await nav.getByRole('button',{name:'我的训练',exact:true}).click();
 const row=page.locator('tr[data-training-output-id="'+modelId+'"]');
 await row.waitFor();
 assert.match(await row.innerText(),/输出版本.*22222222-2/);
 await row.getByText('输出版本',{exact:false}).click();
 await row.getByText(modelId,{exact:true}).waitFor();
 await page.getByLabel('搜索任务',{exact:true}).fill(modelId);
 assert.equal(await page.locator('tbody tr').count(),1,'The output version ID finds the corresponding training run');
 await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-training-output-version.png`)});
 await row.getByRole('button',{name:'部署此版本',exact:true}).click();
 const picker=page.getByLabel('模型版本',{exact:true});
 assert.equal(await picker.getAttribute('data-selected-id'),modelId);
 await picker.click();
 const list=page.getByRole('listbox',{name:'可部署的模型版本',exact:true});
 const corresponding=list.getByRole('option',{name:new RegExp(modelId)});
 assert.match(await corresponding.innerText(),/22222222-2/,'The training row and deployment option show the same short ID');
 await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-model-picker-expanded.png`)});
 const search=page.getByRole('combobox',{name:'搜索模型版本',exact:true});
 await search.fill('no-such-version');
 await page.getByText('没有匹配的版本，请换个名称或 ID。',{exact:true}).waitFor();
 assert.equal(await picker.getAttribute('data-selected-id'),modelId,'A missing search result cannot change the selected model');
 await search.fill('22222222-9999-4999-8999-999999999999');
 await search.press('ArrowDown');await search.press('Enter');
 assert.equal(await picker.getAttribute('data-selected-id'),'22222222-9999-4999-8999-999999999999');
 await picker.click();await page.keyboard.press('Escape');
 assert.equal(await page.getByRole('dialog',{name:'部署模型服务',exact:true}).isVisible(),true,'Escape closes only the picker before the operation drawer');
 await picker.click();
 await page.getByRole('button',{name:'清除选择',exact:true}).click();
 assert.equal(await picker.getAttribute('data-selected-id'),'','Clearing selection must not silently choose another model');
 await selectModelVersion(page,modelId);
 await page.evaluate(()=>window.setLocale('en'));
 const englishPicker=page.getByRole('combobox',{name:'Model version',exact:true});
 await englishPicker.click();
 await page.getByRole('combobox',{name:'Search model versions',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await englishPicker.getAttribute('data-selected-id'),modelId);
 await page.evaluate(()=>window.setLocale('zh-CN'));
 await page.getByRole('button',{name:'准备模型部署',exact:true}).click();
 await page.getByRole('button',{name:'查看请求详情',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.action==='invoke'&&c.input.tool==='posttrain_cloud_prepare').at(-1).input.args.request.modelVersionId),modelId);
 await page.keyboard.press('Escape');
 await page.getByLabel('搜索任务',{exact:true}).fill('');
}
async function completionChecks(page,theme,width){
 const nav=page.getByRole('navigation',{name:'后训练功能分区'});
 const savedCount=()=>page.evaluate(()=>window.effectCalls.filter(call=>call.name==='posttrain.console.bind'&&call.input.action==='save').length);
 try {
    await trainingVersionChecks(page,theme,width);
    const beforeNewModules=await savedCount();

    await nav.getByRole('button',{name:'模型资产',exact:true}).click();
    await page.getByRole('button',{name:'部署模型',exact:true}).click();
    const versionSelect=page.getByLabel('模型版本',{exact:true});
    await selectModelVersion(page,'22222222-9999-4999-8999-999999999999');
    const selectedVersion=page.getByRole('region',{name:'已选模型版本',exact:true});
    await selectedVersion.getByText('22222222-9999-4999-8999-999999999999',{exact:true}).waitFor();
    assert.match(await selectedVersion.innerText(),/2026-12-08 \d{2}:\d{2}:\d{2}/,'Date order is unambiguous in either UI language');
    assert.equal(await selectedVersion.getByText('此版本已与本工作台的成功训练记录核对。',{exact:true}).count(),0);
    assert.equal(await selectedVersion.getByText('训练来源尚未核实；请按完整版本 ID 核对，不能仅凭名称判断。',{exact:true}).count(),1);
    await versionSelect.click();
    const versionLabels=await page.getByRole('listbox',{name:'可部署的模型版本',exact:true}).getByRole('option').allTextContents();
    await page.keyboard.press('Escape');
    assert.equal(new Set(versionLabels).size,versionLabels.length);
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-model-selection.png`)});
    assert.equal(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'Identity evidence wraps inside a narrow drawer');
    await page.keyboard.press('Escape');

    await page.evaluate(()=>window.holdMembers=true);
    await nav.getByRole('button',{name:'项目管理',exact:true}).click();
    await page.getByRole('heading',{name:'项目管理',exact:true}).waitFor();
    await page.waitForFunction(()=>window.membersHeld===true);
    await page.getByRole('button',{name:'租约查询与释放',exact:true}).click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).filter(b=>b.textContent==='刷新数据').at(-1)?.disabled===false);
    assert.equal(await page.getByRole('button',{name:'刷新数据',exact:true}).last().isEnabled(),true,'Switching away from a pending read cannot leave the lease query disabled');
    await page.evaluate(()=>{window.holdMembers=false;window.releaseMembers()});
    await page.waitForFunction(()=>window.membersHeld===false);
    assert.equal(await page.getByText('a'.repeat(64),{exact:true}).count(),0,'A late members response cannot populate the lease panel');
    await page.getByRole('button',{name:'成员',exact:true}).click();
    await page.getByText('a'.repeat(64),{exact:true}).waitFor();
    await page.getByRole('button',{name:'创建项目',exact:true}).click();
    await page.getByRole('heading',{name:'创建项目',exact:true}).waitFor();
    await page.getByLabel('项目名称',{exact:true}).fill('合成新项目');
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-project-create.png`)});
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'项目凭据',exact:true}).click();
    await page.getByText('合成凭据元数据',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'签发项目凭据',exact:true}).count(),1);
    assert.equal(await page.getByRole('button',{name:'撤销凭据',exact:true}).count(),1);
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-project-credentials.png`)});
    await page.evaluate(()=>window.setLocale('en'));
    await page.getByRole('button',{name:'Project management',exact:true}).waitFor();
    await page.getByRole('heading',{name:'Project management',exact:true}).waitFor();
    await page.evaluate(()=>window.setLocale('zh-CN'));
    await page.evaluate(()=>window.experimentTest=true);
    await nav.getByRole('button',{name:'实验对比',exact:true}).click();
    await page.getByRole('heading',{name:'实验与同题对比',exact:true}).waitFor();
    await page.getByLabel('实验名称',{exact:true}).fill('合成多轮实验');
    await page.getByLabel('基线评测',{exact:true}).selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    await page.getByLabel('候选评测',{exact:true}).selectOption('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
    await page.getByRole('button',{name:'读取同题对比',exact:true}).click();
    await page.getByRole('heading',{name:'同题条件已核验',exact:true}).waitFor();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-experiments.png`)});
    await nav.getByRole('button',{name:'我的数据',exact:true}).click();
    await page.getByRole('button',{name:'上传数据',exact:true}).click();
    await page.getByLabel('文件来源',{exact:true}).selectOption('workspace');
    await page.getByLabel('工作区文件路径',{exact:true}).fill('/synthetic/large-evaluation.jsonl');
    assert.equal(await page.getByRole('dialog').isVisible(),true,'Editing a new file source cannot be closed by an older dialog close event');
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-workspace-file.png`)});
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'登记云端题集',exact:true}).click();
    await page.getByLabel('题集来源',{exact:true}).selectOption('catalog');
    await page.getByLabel('平台题集',{exact:true}).waitFor();
    await page.getByLabel('题集来源',{exact:true}).selectOption('dataset');
    await page.getByLabel('评测数据版本',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await savedCount(),beforeNewModules,'New module navigation and source selection create no extra remote requests');

 }catch(error){await page.screenshot({animations:'disabled',path:join(output,`completion-failure-${theme}-${width}.png`)});console.log(JSON.stringify({stage:'completion-failure',body:await page.locator('body').innerText(),labels:await page.locator('label').allTextContents()}));throw error}
}
let browser
try {
  browser = await chromium.launch({ headless: true })
  const submissionOnly=process.argv.includes('--submission-only'),submissionCase=process.argv.find(arg=>arg.startsWith('--submission-case='))?.split('=')[1];
  const loadingOnly=process.argv.includes('--loading-only');
  const paginationOnly=process.argv.includes('--pagination-only');
  const modelPickerOnly=process.argv.includes('--model-picker-only');
  const selectStyleOnly=process.argv.includes('--select-style-only');
  const contractOnly=process.argv.includes('--contract-1445-only');
  const additiveOnly=process.argv.includes('--additive-only');
  const approvalOnly=process.argv.includes('--approval-only');
  const receiptOnly=process.argv.includes('--receipt-only');
  const recipeOnly=process.argv.includes('--recipe-only'),monitorOnly=process.argv.includes('--monitor-only');
  const results = [],reconnectOnly=process.argv.includes('--reconnect-only'),assistanceOnly=process.argv.includes('--assistance-only'),conversationOnly=process.argv.includes('--conversation-only'),completionOnly=process.argv.includes('--completion-only'),historyOnly=process.argv.includes('--history-only')
  if(submissionOnly)for(const [theme,width,outcome] of [['light',1280,'recipe-recovered'],['dark',390,'recipe-exhausted'],['light',1280,'read-unknown'],['dark',390,'read-unknown'],['light',1280,'untouched-close'],['dark',390,'untouched-close'],['light',1280,'new-intent'],['light',1280,'prevalidated-refresh'],['light',1280,'connection-recovered'],['light',1280,'binding-refresh'],['dark',390,'binding-refresh'],['light',1280,'binding-changed'],['light',1280,'check-failed'],['light',1280,'query-unavailable'],['dark',390,'query-unavailable'],['light',1280,'slow-dispatch'],['light',1280,'allowed'],['dark',390,'allowed'],['light',1280,'blocked'],['dark',390,'refused'],['light',1280,'changed'],['light',1280,'closed'],['light',1280,'unknown'],['light',1280,'stale-plan']].filter(([, ,name])=>!submissionCase||name===submissionCase)){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
   const readOnlyCase=['read-unknown','untouched-close'].includes(outcome)
   await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}${readOnlyCase?'&additive=matched':''}`);await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(outcome=>{if(outcome==='new-intent')window.completedTraining();window.openConsole('C')},outcome)
   await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
   if(readOnlyCase)await page.evaluate(outcome=>{if(outcome==='read-unknown')window.unknownRead='list_training_recipes';else window.blockQueries={list_training_recipes:true}},outcome)
   await page.getByRole('button',{name:'新建训练',exact:true}).click()
   if(readOnlyCase){
    await page.getByRole('heading',{name:'用你的数据训练模型',exact:true}).waitFor()
    if(outcome==='read-unknown'){
     await page.waitForFunction(()=>window.unknownReadHeld===true);await page.evaluate(()=>window.releaseUnknownRead())
     const recipes=page.getByLabel('训练配方',{exact:true})
     await recipes.getByRole('option',{name:'读取失败，请重试',exact:true}).waitFor({state:'attached'})
     assert.equal(await recipes.locator('option').count(),1,'Failed reads hide cached alternatives')
     assert.equal(await recipes.isDisabled(),true)
     await page.evaluate(()=>window.unknownRead=null)
     await page.getByRole('button',{name:'重试读取配方',exact:true}).click()
     await recipes.selectOption('sft-lora-v1')
    }
    await page.getByRole('button',{name:width===390?'关闭操作面板':'关闭',exact:true}).click()
    if(outcome==='untouched-close')await page.evaluate(()=>{window.blockQueries={};for(const read of window.blockedReads??[])read.resolve()})
    assert.equal(await page.locator('dialog.pt-task-drawer').count(),0)
    assert.equal(await page.getByText('正在核对原云任务是否已受理；请勿重复提交。',{exact:true}).count(),0,'Closing an untouched form must not report a cloud submission')
    assert.equal(await page.getByRole('status',{name:'训练提交进度',exact:true}).count(),0)
    assert.equal(await page.evaluate(()=>window.queries.filter(q=>q.name==='posttrain.assist.recoverhandoff').length),0,'Read-only options must not enter cloud acceptance or handoff recovery')
    assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.tool!=='posttrain_project_read').length),0,'Opening and closing creates no plan, preparation, approval or cloud submission')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-${outcome}-closed.png`),fullPage:true})
    assert.deepEqual(errors,[]);results.push({theme,width,outcome,noCloudSubmissionNotice:true,noWriteRecovery:true,noRequestSaved:true,errors:0});await page.close();continue
   }
   await selectTrainingModel(page,modelId);await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId);await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1');await page.getByLabel('业务目标',{exact:true}).fill('一次提交并清晰反馈')
   assert.equal(await page.getByRole('button',{name:'提交训练',exact:true}).isDisabled(),true,'Missing acceptance criteria block submission locally')
   await page.getByLabel('验收条件',{exact:true}).fill('完成训练并登记版本')
   assert.equal(await page.getByRole('button',{name:'校验训练配置',exact:true}).count(),0,'The form offers only one submission action')
   assert.equal(await page.getByRole('button',{name:'提交训练',exact:true}).count(),1)
   await page.evaluate(outcome=>{window.prevalidatedRefresh=outcome==='prevalidated-refresh';window.holdSubmitConfirmation=outcome==='prevalidated-refresh';window.refreshBindingOnCheck=['binding-refresh','binding-changed'].includes(outcome);window.changeBindingIdentity=outcome==='binding-changed';window.failSubmitCheck=outcome==='check-failed';window.holdSubmitCheck=true;window.holdSubmitPrepare=true;window.validationBlocked=outcome==='blocked';window.coldRecipe=outcome.startsWith('recipe-');window.validationUnavailable=['query-unavailable','recipe-exhausted'].includes(outcome);window.swapPreparedConfig=outcome==='changed';window.holdSubmitDispatch=outcome==='slow-dispatch';window.submitResponseUnknown=outcome==='unknown';window.changePlanAfterValidation=outcome==='stale-plan'},outcome)
   await page.getByRole('button',{name:'提交训练',exact:true}).dblclick()
   assert.equal(await page.getByRole('status',{name:'训练提交进度',exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}),true,'Submission progress stays in view independently of form scrolling')
   await page.waitForFunction(()=>window.submitCheckHeld===true)
   const progress=page.getByRole('status',{name:'训练提交进度',exact:true})
   assert.equal(await progress.getAttribute('aria-busy'),'true');await progress.getByText('正在校验训练配置…',{exact:true}).waitFor()
   assert.equal(await page.getByLabel('业务目标',{exact:true}).isDisabled(),true)
   assert.equal(await page.getByRole('button',{name:'正在校验训练配置…',exact:true}).isDisabled(),true)
   assert.equal(await page.getByRole('button',{name:'确认配置并准备训练请求',exact:true}).count(),0)
   if(width===390){await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await progress.locator('.pt-action-spinner').evaluate(el=>getComputedStyle(el).animationName),'none');await page.evaluate(()=>window.setLocale('en'));await page.getByRole('status',{name:'Training submission progress',exact:true}).getByText('Validating training configuration…',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Validating training configuration…',exact:true}).isDisabled(),true);await page.screenshot({path:join(output,`${theme}-${width}-${outcome}-english-reduced-motion.png`),fullPage:true});await page.evaluate(()=>window.setLocale('zh-CN'))}
   await page.screenshot({path:join(output,`${theme}-${width}-${outcome}-validating.png`),fullPage:true})
   if(outcome.startsWith('recipe-'))await progress.getByText('平台正在检查训练环境，正在自动重试读取配方…',{exact:true}).waitFor()
   if(outcome==='closed')await page.getByRole('button',{name:'关闭',exact:true}).click()
   if(outcome==='connection-recovered'){await page.evaluate(()=>window.loginFailure=true);await page.getByText('与后训练服务的连接暂时中断，正在自动重连。当前配置已保留，恢复前暂停提交。',{exact:true}).waitFor();assert.equal(await progress.getAttribute('aria-busy'),'true','A failed background login read must not terminate the approved user intent')}
   await page.evaluate(()=>{window.holdSubmitCheck=false;window.releaseSubmitCheck()})
   if(outcome==='connection-recovered'){assert.equal(await page.evaluate(()=>window.submitPrepareHeld===true),false,'No new preparation dispatch while connection health is unavailable');await page.evaluate(()=>window.loginFailure=false);await page.getByRole('dialog',{name:'用你的数据训练模型',exact:true}).getByRole('button',{name:'重试连接',exact:true}).click()}
   if(outcome==='recipe-exhausted'){
    const retry=page.getByRole('button',{name:'重试提交',exact:true})
    await retry.waitFor()
    assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'一次提交并清晰反馈')
    assert.equal(await page.getByLabel('训练配方',{exact:true}).inputValue(),'sft-lora-v1')
    assert.equal(await page.evaluate(()=>window.effectCalls.some(c=>c.input.tool==='posttrain_training_submit')),false)
    await page.evaluate(()=>{window.validationUnavailable=false;window.coldRecipe=false})
    await retry.click()
   }
   if(['blocked','query-unavailable','closed','stale-plan','binding-changed','check-failed'].includes(outcome)){
    if(outcome==='blocked'){await page.getByText('训练配置校验未通过',{exact:true}).waitFor();assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'一次提交并清晰反馈')}
    else if(outcome==='query-unavailable'){
     await page.getByText('未能完成训练校验',{exact:true}).waitFor();await page.getByText('MCP_HTTP_ERROR',{exact:true}).waitFor();await page.getByText('HTTP 503',{exact:false}).waitFor()
     assert.equal(await page.getByText('数据集不属于当前项目/查询页，或尚未获准训练',{exact:true}).count(),0)
     assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'一次提交并清晰反馈');assert.equal(await page.getByRole('button',{name:'提交训练',exact:true}).isEnabled(),true)
     await page.waitForFunction(()=>document.querySelector('.pt-task-form')?.scrollTop===0);assert.equal(await page.getByText('未能完成训练校验',{exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}),true,'Failure details must be brought into view without another click');await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-${outcome}-diagnostic.png`),fullPage:true})
     await page.evaluate(()=>window.setLocale('en'));await page.getByText('Training validation could not be completed',{exact:true}).waitFor();await page.getByText('Read failed',{exact:true}).waitFor();await page.evaluate(()=>window.setLocale('zh-CN'))
    }
    else if(outcome==='stale-plan')await page.getByText('训练配置或请求状态已变化，请重新核对后提交。',{exact:true}).waitFor()
    else if(outcome==='closed')assert.equal(await progress.count(),0,'Closed forms leave no submission steps on the main page')
    else {await page.waitForFunction(()=>document.querySelector('.pt-submit-progress')?.getAttribute('aria-busy')==='false');assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'一次提交并清晰反馈');if(outcome==='check-failed')await page.getByText('SYNTHETIC_VALIDATION_UNAVAILABLE',{exact:true}).waitFor()}
    if(outcome!=='closed')assert.equal(await progress.getAttribute('aria-busy'),'false','Every interrupted validation must finish its visible progress')
    assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.input.action==='invoke'&&['posttrain_training_prepare','posttrain_training_submit'].includes(c.input.tool)).length),0)
   }else{
    await page.waitForFunction(()=>window.submitPrepareHeld===true)
    await progress.getByText('正在准备训练请求…',{exact:true}).waitFor();assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'一次提交并清晰反馈')
    await page.screenshot({path:join(output,`${theme}-${width}-${outcome}-preparing.png`),fullPage:true})
    await page.evaluate(()=>{window.holdSubmitPrepare=false;window.releaseSubmitPrepare()})
    if(outcome==='changed'){
     await page.getByText('训练配置或请求状态已变化，请重新核对后提交。',{exact:true}).waitFor()
     assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.input.tool==='posttrain_training_submit').length),0)
    }else{
     const approval=page.getByRole('dialog',{name:'合成原生审批',exact:true});await approval.waitFor()
     assert.equal(await page.locator('dialog.pt-task-drawer[open]').count(),0,'The plugin drawer cannot cover native approval')
     await approval.getByRole('button',{name:outcome==='refused'?'拒绝':'允许一次',exact:true}).click()
     if(outcome==='slow-dispatch'){await page.waitForFunction(()=>window.submitDispatchHeld===true);assert.equal(await page.locator('dialog.pt-task-drawer[open]').count(),0,'The business drawer stays closed after approval without another confirmation');await page.locator('.pt-task-submit-inline').waitFor({state:'visible'});assert.match(await page.locator('.pt-task-submit-inline').innerText(),/正在提交训练任务/);assert.equal(await page.locator('.pt-task-center .pt-submit-progress:visible').count(),0,'Waiting for cloud acceptance uses no main-page step card');assert.equal(await page.evaluate(()=>window.acceptedTrainingCount??0),0);assert.equal(await page.getByRole('button',{name:'继续核对原审批',exact:true}).count(),0,'Automatic submission shows no additional confirmation or recovery action');await page.screenshot({path:join(output,`${theme}-${width}-${outcome}-waiting.png`),fullPage:true});await page.evaluate(()=>{window.holdSubmitDispatch=false;window.releaseSubmitDispatch()})}
     if(outcome==='refused'){await page.getByText('操作被拒绝；当前输入仍保留。',{exact:true}).waitFor();await page.getByRole('status',{name:'训练提交进度',exact:true}).getByText('已停止后续准备',{exact:true}).waitFor()}
     else if(outcome==='unknown'){await page.getByText('提交结果待核对',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'提交训练',exact:true}).count(),0)}
     else {await page.getByText('平台已受理，请查看任务进度；受理不代表完成。',{exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('dialog.pt-task-drawer'));assert.equal(await progress.count(),0,'Success leaves no step card on the main page');assert.equal(await page.locator('.pt-task-center .pt-submit-progress').count(),0);await page.screenshot({path:join(output,`${theme}-${width}-${outcome}-accepted-list.png`),fullPage:true});if(outcome==='new-intent')assert.notEqual(await page.evaluate(()=>window.syntheticHostSnapshot().plan.id),'prior-plan','A new submission starts its own intent instead of reusing the previous trained plan')}
     assert.equal(await page.evaluate(()=>new Set(window.effectCalls.filter(c=>c.input.tool==='posttrain_training_submit').map(c=>c.input.operationId)).size),1,'Double clicks and native approval use one logical submission')
    }
   }
   assert.deepEqual(errors,[]);results.push({theme,width,outcome,oneSubmitClick:outcome!=='recipe-exhausted',stageFeedback:true,nativeApprovalOnly:true,errors:0});await page.close()
  }
  if(paginationOnly)for(const [theme,width]of [['light',1280],['dark',390]]){
   const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
   try{
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole)
    await page.evaluate(()=>{window.paginationTest=true;window.paginationCount=33;window.paginationMore=true;window.openConsole('C')})
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    const list=page.getByRole('region',{name:'任务与资产列表',exact:true}),rows=list.locator('tbody > tr')
    await list.getByRole('button',{name:'训练任务 01',exact:true}).waitFor()
    await page.screenshot({path:join(output,`${theme}-${width}-pagination-initial.png`),fullPage:true})
    assert.equal(await rows.count(),10,'33 loaded jobs must not produce 33 visible rows')
    const pager=page.getByRole('navigation',{name:'任务列表分页',exact:true})
    assert.equal(await list.getByRole('button',{name:'加载更多',exact:true}).count(),0,'Directory pagination has one next-page action')
    assert.equal(await pager.getByRole('button',{name:'上一页',exact:true}).isDisabled(),true)
    await pager.getByRole('button',{name:'下一页',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 11',exact:true}).waitFor()
    await pager.getByRole('button',{name:'第 4 页',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 31',exact:true}).waitFor()
    assert.equal(await rows.count(),3)
    assert.equal(await page.evaluate(()=>window.readStarts.some(r=>r.name==='list_training_jobs'&&r.args.page===2)),false,'Display pages do not prefetch cloud history')
    await list.getByRole('button',{name:'训练任务 31',exact:true}).click()
    await page.getByRole('button',{name:'返回列表',exact:true}).click()
    await pager.getByRole('button',{name:'第 4 页',exact:true}).and(page.locator('[aria-current=page]')).waitFor()
    await page.evaluate(()=>{window.failTrainingNext=true})
    await pager.getByRole('button',{name:'下一页',exact:true}).click()
    await page.getByText('下一页读取失败，请重试。',{exact:true}).waitFor()
    assert.equal(await rows.count(),3,'A failed cloud page preserves the current display page')
    await page.evaluate(()=>{window.failTrainingNext=false;window.holdTrainingNext=true})
    await pager.getByRole('button',{name:'下一页',exact:true}).click()
    await page.waitForFunction(()=>window.trainingNextHeld===true)
    await pager.getByRole('button',{name:'下一页',exact:true}).and(page.locator('[aria-busy=true]')).waitFor()
    assert.equal(await pager.getByRole('button',{name:'下一页',exact:true}).isDisabled(),true,'Pending clicks cannot dispatch duplicate pages')
    assert.equal(await rows.count(),3)
    await page.evaluate(()=>{window.holdTrainingNext=false;window.releaseTrainingNext()})
    await list.getByRole('button',{name:'训练任务 40',exact:true}).waitFor()
    assert.equal(await rows.count(),10,'New source records fill the current display page without expanding the table')
    await pager.getByRole('button',{name:'第 4 页',exact:true}).and(page.locator('[aria-current=page]')).waitFor()
    assert.equal(await pager.getByRole('button',{name:'下一页',exact:true}).isDisabled(),true,'An exhausted source disables Next')
    await page.getByLabel('每页条数',{exact:true}).selectOption('20')
    await list.getByRole('button',{name:'训练任务 01',exact:true}).waitFor()
    assert.equal(await rows.count(),20)
    await page.getByLabel('每页条数',{exact:true}).selectOption('10')
    await pager.getByRole('button',{name:'第 3 页',exact:true}).click()
    await page.getByRole('searchbox',{name:'搜索任务',exact:true}).fill('训练任务 33')
    await list.getByRole('button',{name:'训练任务 33',exact:true}).waitFor()
    assert.equal(await rows.count(),1)
    await pager.getByRole('button',{name:'第 1 页',exact:true}).and(page.locator('[aria-current=page]')).waitFor()
    await page.getByRole('searchbox',{name:'搜索任务',exact:true}).fill('')
    await list.getByRole('button',{name:'训练任务 01',exact:true}).waitFor()
    await list.getByRole('button',{name:'进行中',exact:true}).click()
    assert.equal(await rows.count(),10)
    await list.getByRole('button',{name:'全部',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 01',exact:true}).waitFor()
    await page.locator('.pt-task-pagination').scrollIntoViewIfNeeded()
    await page.screenshot({path:join(output,`${theme}-${width}-pagination-ready.png`),fullPage:true})
    const scroll=page.locator('.pt-task-list > .pt-task-table-scroll')
    assert.ok(await scroll.evaluate(el=>el.clientHeight<=Math.min(560,innerHeight*.6)+1),'Table height is bounded')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Pager does not overflow the viewport')
    await page.evaluate(()=>window.setLocale('en'))
    await page.getByRole('navigation',{name:'Task list pagination',exact:true}).waitFor()
    assert.equal(await page.getByLabel('Rows per page',{exact:true}).inputValue(),'10')
    await page.screenshot({path:join(output,`${theme}-${width}-pagination-english.png`),fullPage:true})
    await page.evaluate(()=>{window.setLocale('zh-CN');window.paginationCount=30;window.paginationMore=true})
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 01',exact:true}).waitFor()
    await pager.getByRole('button',{name:'第 3 页',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 21',exact:true}).waitFor()
    await pager.getByRole('button',{name:'下一页',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 31',exact:true}).waitFor()
    await pager.getByRole('button',{name:'第 4 页',exact:true}).and(page.locator('[aria-current=page]')).waitFor()
    assert.equal(await rows.count(),7,'Reading beyond a full display page advances to the new page')
    await pager.getByRole('button',{name:'上一页',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 21',exact:true}).waitFor()
    await pager.getByRole('button',{name:'下一页',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 31',exact:true}).waitFor()
    await page.evaluate(()=>{window.paginationCount=7;window.paginationMore=false})
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    await list.getByRole('button',{name:'训练任务 07',exact:true}).waitFor()
    await page.waitForFunction(()=>document.querySelectorAll('.pt-task-list tbody > tr').length===7)
    assert.equal(await pager.getByRole('button',{name:'下一页',exact:true}).isDisabled(),true)
    await page.evaluate(()=>{window.paginationCount=0})
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    await list.getByRole('heading',{name:'还没有匹配的任务或资产',exact:true}).waitFor()
    assert.equal(await pager.getByRole('button',{name:'下一页',exact:true}).isDisabled(),true)
    assert.deepEqual(errors,[]);results.push({theme,width,pagination33:true,scopedSearch:true,pageSize:true,sourceFailureRecovery:true,nextReadsMore:true,partialPageNoSkippedRows:true,fullPageAdvances:true,detailReturn:true,localized:true,empty:true,errors:0})
   }catch(error){await page.screenshot({path:join(output,`${theme}-${width}-pagination-failure.png`),fullPage:true});throw error}finally{await page.close()}
  }
  if(loadingOnly)for(const [theme,width] of [['light',1280],['dark',390]]){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
   await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
   await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>{window.loadingTest=true;window.openConsole('C')})
   await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
   await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).waitFor()
   const nav=page.getByRole('navigation',{name:'后训练功能分区'})
   await page.evaluate(()=>{window.blockQueries={list_project_models:true};window.failQueries={list_model_imports:true};window.readStarts=[]})
   await nav.getByRole('button',{name:'模型资产',exact:true}).click()
   await page.getByRole('button',{name:'客服推理服务',exact:true}).waitFor({timeout:5000})
   assert.ok(await page.evaluate(()=>window.blockedReads.some(r=>r.name==='list_project_models')),'A slow model directory is still pending while services already paint')
   await page.locator('.pt-task-notice.is-warning').filter({hasText:'读取失败；已有数据保留。'}).waitFor()
   await page.getByRole('region',{name:'任务与资产列表',exact:true}).and(page.locator('[aria-busy=true]')).waitFor({timeout:3000})
   assert.equal(await page.locator('.pt-task-load-status [role=status]').filter({hasText:'正在读取…'}).count(),0,'Background directory reads do not add visible notices')
   assert.doesNotMatch(await page.locator('.pt-task-project').innerText(),/正在分块读取|正在刷新/)
   assert.equal(await page.evaluate(()=>window.readStarts.filter(r=>r.name==='read_training_result').length),0,'Model pages do not enrich unrelated training history')
   await page.screenshot({path:join(output,`${theme}-${width}-partial-directories.png`),fullPage:true})
   await page.evaluate(()=>{window.blockQueries={read_workload_observation:true};window.failQueries={}})
   await page.getByRole('button',{name:'客服推理服务',exact:true}).click()
   await page.waitForFunction(()=>window.readStarts.some(r=>r.name==='read_deployment'))
   await page.getByText('downloading',{exact:true}).first().waitFor({timeout:5000})
   await page.getByRole('button',{name:'资源监控',exact:true}).click()
   await page.locator('.pt-task-chart svg').first().waitFor({timeout:5000})
   await page.getByRole('button',{name:'返回列表',exact:true}).click()
   await page.evaluate(()=>{window.blockQueries={list_datasets:true,list_project_benchmarks:true}})
   await nav.getByRole('button',{name:'我的数据',exact:true}).click()
   await page.waitForFunction(()=>window.blockedReads.some(r=>r.name==='list_project_benchmarks'))
   await page.locator('.pt-task-subnav').getByRole('button',{name:'训练数据',exact:true}).click()
   await page.locator('.pt-task-initial-read').waitFor()
   assert.equal(await page.locator('.pt-task-load-status [role=status]').count(),0,'Initial reads stay quiet as well')
   assert.equal(await page.locator('.pt-task-empty').count(),0,'A pending first read is not presented as an empty result')
   await page.screenshot({path:join(output,`${theme}-${width}-quiet-initial-read.png`),fullPage:true})
   await page.locator('.pt-task-subnav').getByRole('button',{name:'全部',exact:true}).click()
   await page.evaluate(()=>{window.blockQueries.list_project_benchmarks=false;for(const read of window.blockedReads??[])if(read.name==='list_project_benchmarks')read.resolve()})
   await page.getByRole('button',{name:'中文测试题集',exact:true}).waitFor({timeout:5000})
   // Old requests finish after navigation: neither rows nor failure notices may leak into this section.
   await page.evaluate(()=>{for(const read of window.blockedReads??[])if(read.name!=='list_datasets')read.reject(Error('SYNTHETIC_STALE_FAILURE'))})
   await page.waitForTimeout(100)
   assert.equal(await page.locator('.pt-task-notice.is-warning').filter({hasText:'读取失败；已有数据保留。'}).count(),0)
   await page.evaluate(()=>{window.blockQueries={};window.holdExperiments=true;window.readStarts=[]})
   await nav.getByRole('button',{name:'实验对比',exact:true}).click()
   await page.getByLabel('基线评测',{exact:true}).selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
   assert.doesNotMatch(await page.locator('.pt-task-center').innerText(),/实验记录 · 正在读取|评测目录 · 正在读取/)
   assert.equal(await page.evaluate(()=>window.readStarts.filter(r=>r.name==='list_evaluations').length),1,'Only the first page is fetched while local experiments are held: '+JSON.stringify(await page.evaluate(()=>window.readStarts)))
   await page.getByRole('button',{name:'加载更多评测',exact:true}).click()
   await page.getByLabel('候选评测',{exact:true}).selectOption('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
   assert.equal(await page.evaluate(()=>window.readStarts.filter(r=>r.name==='list_evaluations').length),2,JSON.stringify(await page.evaluate(()=>window.readStarts)))
   await page.evaluate(()=>{window.holdExperiments=false;window.releaseExperiments?.();for(const read of window.blockedReads??[])read.resolve()})
   await page.screenshot({path:join(output,`${theme}-${width}-incremental-experiments.png`),fullPage:true})
   await page.evaluate(()=>{window.holdMembers=true})
   await nav.getByRole('button',{name:'项目管理',exact:true}).click()
   await page.waitForFunction(()=>window.membersHeld===true)
   await page.locator('.pt-task-center > div[aria-busy=true]').waitFor()
   assert.doesNotMatch(await page.locator('.pt-task-center').innerText(),/正在读取…/)
   await page.evaluate(()=>{window.holdMembers=false;window.releaseMembers()})
   await page.locator('.pt-task-center > div[aria-busy=false]').waitFor()
   assert.deepEqual(errors,[]);results.push({theme,width,partialDirectories:true,quietBackgroundReads:true,quietInitialRead:true,quietProjectReads:true,independentDeploymentPanels:true,noUnrelatedHistoryReads:true,incrementalExperiments:true,lateFailuresIgnored:true,errors:0})
   await page.close()
  }
  if(contractOnly)for(const [theme,width]of [['light',1280],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
    try{
     await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
     await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>{window.contract1445=true;window.contractStep=2;window.evalCases=0;window.holdTrainer=true;window.openConsole('C')})
     await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
     await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).click()
     const loss=page.locator('.pt-task-chart').filter({has:page.getByRole('heading',{name:'Loss 趋势',exact:true})})
     await page.waitForFunction(()=>document.querySelectorAll('.pt-task-detail svg circle').length>0)
     for(const step of [3,5]){await page.evaluate(step=>window.contractStep=step,step);await page.waitForFunction(step=>[...document.querySelectorAll('.pt-task-metrics strong')].some(e=>e.textContent===String(step)),step)}
     assert.match(await loss.innerText(),/已收到 3 个实际采样点/);await loss.scrollIntoViewIfNeeded();await page.screenshot({path:join(output,`${theme}-${width}-native-loss.png`),fullPage:true})
     await page.getByRole('button',{name:'训练监控',exact:true}).click()
     await page.getByText('训练容器 NVIDIA-SMI',{exact:true}).waitFor()
     await page.getByRole('button',{name:'返回列表',exact:true}).click()
     await page.evaluate(()=>{window.holdTrainer=false;window.releaseTrainer?.();window.holdAggregate=true})
     await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:'模型评测',exact:true}).click()
     await page.getByRole('button',{name:'中文能力验证',exact:true}).click()
     for(const count of [0,2,4]){await page.evaluate(n=>window.evalCases=n,count);await page.waitForFunction(n=>{const p=[...document.querySelectorAll('.pt-task-metrics>div')].find(e=>e.textContent.includes('已完成题数'));return p?.querySelector('strong')?.textContent===String(n)},count)}
     await page.getByText('当前为部分结果，不能作为最终评测结论。',{exact:true}).waitFor()
     await page.screenshot({path:join(output,`${theme}-${width}-evaluation-progress.png`),fullPage:true})
     await page.getByRole('button',{name:'返回列表',exact:true}).click()
     await page.evaluate(()=>{window.holdAggregate=false;window.releaseAggregate?.()})
     await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:'我的数据',exact:true}).click()
     await page.getByRole('button',{name:'从网址导入题集',exact:true}).click()
     await page.getByLabel('题集文件网址',{exact:true}).fill('https://github.com/example/data/blob/fixed/test.jsonl')
     await page.getByLabel('题集名称',{exact:true}).fill('网址合成题集')
     await page.getByLabel('网址数据格式',{exact:true}).selectOption('benchmark-cases-v1')
     await page.getByLabel('评分器',{exact:true}).selectOption('exact-text-v1')
     await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-url-import-form.png`),fullPage:true})
     await page.getByRole('button',{name:'准备题集登记',exact:true}).click()
     await page.getByRole('button',{name:'确认本次操作',exact:true}).waitFor()
     const request=await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.action==='invoke'&&c.input.tool==='posttrain_cloud_prepare').at(-1).input.args.request)
     assert.equal(request.sourceFormat,'benchmark-cases-v1');assert.equal(request.sourceUrl,'https://github.com/example/data/blob/fixed/test.jsonl');assert.equal(request.scorer,'exact-text-v1');assert.equal(request.catalogId,undefined)
     await page.keyboard.press('Escape');await page.evaluate(()=>window.addUrlBenchmark())
     await page.getByRole('button',{name:'网址导入测试',exact:true}).click()
     await page.getByText('平台正在下载、校验并冻结题集；尚未就绪。',{exact:true}).waitFor()
     await page.evaluate(()=>window.importReady=true)
     await page.getByText('题集已就绪，可用于评测；原文件归档状态单独显示。',{exact:true}).waitFor({timeout:12000})
     await page.getByRole('button',{name:'重试题集归档',exact:true}).waitFor()
     await page.screenshot({path:join(output,`${theme}-${width}-url-import-ready.png`),fullPage:true})
     await page.evaluate(()=>window.setLocale('en'));await page.getByRole('heading',{name:'Benchmark URL import',exact:true}).waitFor()
     assert.equal(await page.locator('.pt-task-center').evaluate(el=>el.scrollWidth<=el.clientWidth+1).catch(()=>page.locator('body').evaluate(el=>el.scrollWidth<=el.clientWidth+1)),true)
     assert.deepEqual(errors,[]);results.push({theme,width,nativeLossWithBlockedTrainer:true,gpuSource:true,progressWithBlockedAggregate:true,urlPrepare:true,readyBeforeArchive:true,localized:true,errors:0})
    }catch(error){await page.screenshot({path:join(output,`${theme}-${width}-contract-failure.png`),fullPage:true});console.log(JSON.stringify({errors,body:await page.locator('body').innerText()}));throw error}finally{await page.close()}
  }
  if(additiveOnly)for(const [theme,width]of [['light',1280],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&login=1&additive=legacy`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>window.openConsole('C'))
    await page.getByRole('heading',{name:'登录后训练工作台',exact:true}).waitFor()
    await page.getByLabel('访问 Token',{exact:true}).fill('synthetic-browser-token')
    await page.getByRole('button',{name:'登录工作台',exact:true}).click()
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'新建训练',exact:true}).click()
    assert.equal(await page.getByLabel('Agent 协助',{exact:true}).isEnabled(),false)
    await page.getByText('当前宿主或界面模式不支持 Agent 协助；请使用支持任务交接的版本。',{exact:true}).waitFor()
    assert.equal(await page.getByLabel('训练配方',{exact:true}).isEnabled(),true,'Manual training remains available')
    await page.evaluate(()=>window.setLocale('en'))
    await page.getByText('Agent assistance is unavailable in this host or interface mode. Use a version that supports task handoffs.',{exact:true}).waitFor()
    assert.deepEqual(errors,[]);results.push({theme,width,manualWorkbench:true,noRawSdkRequired:true,assistanceUnavailableExplicit:true,localized:true,errors:0});await page.close()
  }
  if(additiveOnly){
    const url=`http://127.0.0.1:${server.address().port}/?additive=matched`,errors=[]
    let page
    async function openFresh(fixture){
      page=await browser.newPage({viewport:{width:1280,height:900}})
      page.on('pageerror',e=>errors.push(e.message))
      if(fixture)await page.addInitScript(state=>{window.syntheticRecovery=state},fixture)
      await page.goto(url)
      await page.waitForFunction(()=>!!window.openConsole)
      if(fixture)assert.equal(await page.evaluate(()=>sessionStorage.length),0)
      await page.evaluate(()=>{if(!window.syntheticRecovery)window.completedTraining();window.openConsole('C')})
    }
    async function closeAndReopen(){
      const fixture=await page.evaluate(()=>window.syntheticHostSnapshot())
      await page.close()
      await openFresh(fixture)
    }
    try{
      await openFresh()
      await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
      await page.getByRole('button',{name:'新建训练',exact:true}).click()
      await selectTrainingModel(page,modelId)
      await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId)
      await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1')
      await page.getByLabel('业务目标',{exact:true}).fill('恢复原操作并交接')
      await page.getByLabel('验收条件',{exact:true}).fill('完成训练并登记版本')
      await page.getByLabel('Agent 协助',{exact:true}).check()
      await page.getByRole('button',{name:'提交训练',exact:true}).click()
      await page.getByRole('dialog',{name:'合成原生审批',exact:true}).waitFor()
      const rejected=await page.evaluate(()=>window.effectCalls.findLast(c=>c.input.tool==='posttrain_training_submit').input)
      await page.evaluate(()=>window.openProgress())
      await page.getByRole('button',{name:'拒绝',exact:true}).click()
      await closeAndReopen()
      await page.waitForFunction(id=>window.approvalReads.includes(id),rejected.operationId)
      await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
      await page.getByRole('button',{name:'新的训练请求',exact:true}).click()
      await page.getByRole('button',{name:'继续确认',exact:true}).click()
      assert.equal(await page.getByLabel('Agent 协助',{exact:true}).isChecked(),false,'The rejected request does not opt in a new operation')
      await page.getByLabel('Agent 协助',{exact:true}).check()
      await page.getByRole('button',{name:'提交训练',exact:true}).click()
      await page.getByRole('dialog',{name:'合成原生审批',exact:true}).waitFor()
      const submissions=()=>page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.ui.execute').length)
      const before=await submissions()
      await page.evaluate(()=>window.openProgress())
      await page.getByRole('button',{name:'允许一次',exact:true}).click()
      const {taskId,...original}=await page.evaluate(()=>window.completeApprovedReceipt())
      assert.equal(taskId,rejected.taskId,'A fresh approved attempt can target the same frozen request after rejection')
      assert.notEqual(original.operationId,rejected.operationId)
      await closeAndReopen()
      const recoveries=()=>page.evaluate(()=>window.queries.filter(q=>q.name==='posttrain.assist.recoverhandoff').map(q=>q.input))
      await page.waitForFunction(()=>window.queries.filter(q=>q.name==='posttrain.assist.recoverhandoff').length>=2)
      assert.equal(await page.evaluate(()=>window.handoffStarts.length),0,'Pending cloud acceptance cannot start a native handoff')
      await page.evaluate(()=>{window.acceptanceAvailable=true})
      await page.getByText('任务已提交，Agent 会话已创建，可从 AGH 侧边栏进入。',{exact:true}).waitFor()
      assert.equal(await submissions(),before,'Recovering a completed original receipt never replays the cloud effect')
      const observed=await page.evaluate(()=>({starts:window.handoffStarts,reference:window.assistance[0].id,rawCreates:window.chatCreates??[],inbox:window.queries.filter(q=>q.name==='posttrain.assist.inbox'),reads:window.approvalReads}))
      assert.deepEqual(observed.starts,[observed.reference,observed.reference],'Retry uses the exact same native handoff identity')
      assert.deepEqual(observed.rawCreates,[])
      assert.deepEqual(observed.inbox,[])
      assert.ok(observed.reads.includes(original.operationId))
      const checked=await recoveries()
      assert.ok(checked.length>=3)
      assert.deepEqual(checked,checked.map(()=>original),'Only the original workspace and approved operation are queried')
      const consoleReads=await page.evaluate(()=>window.queries.filter(q=>q.name==='posttrain.console.read').length)
      await page.waitForFunction(count=>window.queries.filter(q=>q.name==='posttrain.console.read').length>count,consoleReads)
      assert.deepEqual(await recoveries(),checked,'Terminal work has no additional recovery polling')
      assert.deepEqual(errors,[])
      results.push({sameRunRetryAfterRejectedReload:true,additiveRecoveryFromFreshTab:true,delayedAcceptance:true,exactHandoffRetry:true,noRawSdk:true,errors:0})
    }finally{await page?.close()}
  }
  if(approvalOnly)for(const [theme,width]of [['light',1280],['dark',390]])for(const outcome of ['allowed','refused','receipt-outage','receipt-outage-refused']){
    const page=await browser.newPage({viewport:{width,height:1000}}),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    try{
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&login=1`)
      await page.waitForFunction(()=>!!window.openConsole)
      await page.evaluate(()=>{window.useAdditiveUi();window.openConsole('C')})
      await page.getByRole('heading',{name:'登录后训练工作台',exact:true}).waitFor()
      await page.getByLabel('访问 Token',{exact:true}).fill('synthetic-browser-token')
      await page.getByRole('button',{name:'登录工作台',exact:true}).click()
      await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
      await page.getByRole('button',{name:'新建训练',exact:true}).click()
      await selectTrainingModel(page,modelId)
      await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId)
      await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1')
      await page.getByLabel('业务目标',{exact:true}).fill('测试目标')
      await page.getByLabel('验收条件',{exact:true}).fill('完成训练并登记版本')
      await page.getByRole('button',{name:'提交训练',exact:true}).click()
      const native=page.getByRole('dialog',{name:'合成原生审批',exact:true})
      await native.waitFor()
      await page.waitForFunction(()=>window.approvalReads.length>0)
      assert.equal(await page.locator('dialog.pt-task-drawer').evaluate(el=>el.open),false)
      assert.equal(await page.evaluate(()=>window.acceptedTrainingCount??0),0)
      if(outcome.startsWith('receipt-outage')){
        await page.evaluate(()=>window.failReceiptPoll=true)
        await page.getByRole('status').filter({hasText:'synthetic receipt outage'}).waitFor()
        assert.equal(await page.locator('dialog.pt-task-drawer').evaluate(el=>el.open),false,'A failed receipt read must not put the business dialog over the native approval')
      }
      await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-${outcome}-approval.png`)})
      await native.getByRole('button',{name:outcome.endsWith('refused')?'拒绝':'允许一次',exact:true}).click()
      const expected=outcome.endsWith('refused')?'操作被拒绝；当前输入仍保留。':outcome==='receipt-outage'?'原操作已完成。':'平台已受理，请查看任务进度；受理不代表完成。'
      await page.getByText(expected,{exact:true}).waitFor()
      assert.equal(await page.evaluate(()=>window.acceptedTrainingCount??0),outcome.endsWith('refused')?0:1)
      if(outcome.endsWith('refused'))assert.equal(await page.locator('dialog.pt-task-drawer').evaluate(el=>el.open),true);else if(['allowed','receipt-outage'].includes(outcome))assert.equal(await page.locator('dialog.pt-task-drawer[open]').count(),0,'Success returns to the list without another confirmation')
      assert.deepEqual(errors,[])
      await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-${outcome}-settled.png`)})
      results.push({theme,width,outcome,restrictedSdk:true,approvalVisible:true,originalOperationOnly:true,nativeAuthorityPreserved:true,errors:0})
    }catch(error){await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-${outcome}-failure.png`)});console.error(await page.locator('body').innerText());throw error}
    finally{await page.close()}
  }
  if(receiptOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',1280],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>{window.receiptTest=true;window.completedTraining();window.openConsole('C')})
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'已完成的历史训练',exact:true}).click()
    const receipt=page.locator('.pt-receipt');await receipt.locator(':scope > summary').click()
    await receipt.scrollIntoViewIfNeeded()
    assert.match(await receipt.innerText(),/训练配置|结果回执/)
    assert.match(await receipt.innerText(),/学习率\s*0/)
    assert.equal(await receipt.locator('dd dl').count(),0)
    assert.equal(await receipt.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'Receipt must fit the viewport')
    const tech=receipt.locator(':scope > .pt-receipt-group');assert.equal(await tech.evaluate(el=>el.open),false)
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-receipt-zh.png`)})
    await tech.locator(':scope > summary').click();await tech.getByText('训练器摘要',{exact:true}).click()
    await tech.getByText('最近 Loss',{exact:true}).waitFor()
    assert.equal(await receipt.locator('dd dl').count(),0)
    assert.equal(await receipt.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    await page.context().grantPermissions(['clipboard-read','clipboard-write'])
    await receipt.getByRole('button',{name:'复制 输出模型版本',exact:true}).click()
    await receipt.getByRole('button',{name:'复制 输出模型版本',exact:true}).getByText('已复制',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),modelId)
    await tech.locator(':scope > summary').click()
    await page.evaluate(()=>window.setLocale('en'))
    await receipt.getByRole('heading',{name:'Training configuration',exact:true}).waitFor()
    assert.match(await receipt.innerText(),/Result receipt/)
    await receipt.scrollIntoViewIfNeeded()
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-receipt-en.png`)})
    await page.evaluate(()=>{window.receiptMissingResult=true})
    await page.getByRole('button',{name:'Refresh status',exact:true}).click()
    await receipt.getByText('No result receipt has been provided yet',{exact:true}).waitFor()
    assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>window.effectCalls.filter(e=>e.name==='posttrain.ui.execute').length),0)
    results.push({theme,width,receipt:true,localized:true,copy:true,partialReceipt:true,noCloudWrites:true,errors:0});await page.close()
  }
  if(selectStyleOnly)for(const [theme,width]of [['light',1280],['dark',1280],['light',390],['dark',390]]){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
   async function checkNative(context){
    const values=await page.locator('.pt-console select').evaluateAll(elements=>elements.filter(el=>el.getBoundingClientRect().width&&el.getBoundingClientRect().height).map(el=>{const s=getComputedStyle(el);return {label:el.labels?.[0]?.textContent??el.getAttribute('aria-label'),radius:s.borderRadius,border:s.borderTopWidth,appearance:s.appearance,arrow:s.backgroundImage,height:parseFloat(s.minHeight),font:s.fontSize,paddingStart:s.paddingInlineStart,paddingEnd:s.paddingInlineEnd,scheme:s.colorScheme}}))
    assert.ok(values.length,context+' renders native selectors')
    for(const v of values){assert.equal(v.radius,'8px',context+': '+v.label);assert.equal(v.border,'1px');assert.equal(v.appearance,'none');assert.match(v.arrow,/linear-gradient/);assert.ok(v.height>=40);assert.equal(v.font,'12px');assert.equal(v.paddingStart,'14px');assert.equal(v.paddingEnd,'40px');assert.equal(v.scheme,theme)}
   }
   try{
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>window.openConsole('C'))
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).waitFor()
    await checkNative('Project and pagination')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-select-toolbar.png`),fullPage:true})
    await page.getByRole('button',{name:'新建训练',exact:true}).click()
    const data=page.getByLabel('训练数据集',{exact:true}),recipe=page.getByLabel('训练配方',{exact:true}),model=page.getByRole('combobox',{name:'基础模型',exact:true})
    await data.selectOption(modelId);await recipe.selectOption('sft-lora-v1')
    await checkNative('Training form')
    const base=await model.evaluate(el=>{const s=getComputedStyle(el);return {radius:s.borderRadius,border:s.borderTopWidth,height:s.minHeight,padding:s.paddingInlineStart}})
    assert.deepEqual(base,{radius:'8px',border:'1px',height:'52px',padding:'14px'})
    assert.equal(await recipe.evaluate(el=>getComputedStyle(el).minHeight),'52px')
    await page.keyboard.press('Tab');await recipe.focus()
    assert.equal(await recipe.evaluate(el=>getComputedStyle(el).outlineWidth),'2px')
    await page.emulateMedia({reducedMotion:'reduce'})
    assert.equal(await recipe.evaluate(el=>getComputedStyle(el).transitionDuration),'0s')
    await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'active'})
    assert.equal(await recipe.evaluate(el=>getComputedStyle(el).appearance),'auto')
    assert.equal(await recipe.evaluate(el=>getComputedStyle(el).backgroundImage),'none')
    await page.emulateMedia({forcedColors:'none'})
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-select-training.png`),fullPage:true})
    await page.evaluate(()=>{window.blockQueries={list_datasets:true}})
    await data.locator('..').locator('..').getByRole('button',{name:'刷新选项',exact:true}).click()
    await data.and(page.locator(':disabled')).waitFor()
    assert.equal(await data.evaluate(el=>getComputedStyle(el).cursor),'not-allowed')
    assert.equal(await data.evaluate(el=>getComputedStyle(el).opacity),'0.55')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-select-disabled.png`),fullPage:true})
    await page.evaluate(()=>{window.blockQueries={};for(const r of window.blockedReads??[])r.resolve()})
    await data.and(page.locator(':enabled')).waitFor();assert.equal(await data.inputValue(),modelId)
    await page.getByRole('button',{name:'关闭操作面板',exact:true}).click()
    const nav=page.getByRole('navigation',{name:'后训练功能分区'})
    await nav.getByRole('button',{name:'模型资产',exact:true}).click()
    await page.getByRole('button',{name:'部署模型',exact:true}).click()
    await page.getByText('更多设置',{exact:true}).click()
    await page.getByLabel('推理框架',{exact:true}).and(page.locator(':enabled')).waitFor()
    await checkNative('Deployment form')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-select-deployment.png`),fullPage:true})
    await page.getByRole('button',{name:'关闭操作面板',exact:true}).click()
    await nav.getByRole('button',{name:'模型评测',exact:true}).click()
    await page.getByRole('button',{name:'新建评测',exact:true}).click()
    await page.getByLabel('评测范围',{exact:true}).waitFor();await checkNative('Evaluation form')
    await page.getByRole('button',{name:'关闭操作面板',exact:true}).click()
    await nav.getByRole('button',{name:'实验对比',exact:true}).click()
    await page.getByLabel('基线评测',{exact:true}).waitFor();await checkNative('Experiment comparison')
    await nav.getByRole('button',{name:'项目管理',exact:true}).click()
    await page.getByRole('button',{name:'默认生成预算',exact:true}).click()
    await page.getByLabel('评分器',{exact:true}).waitFor();await checkNative('Project management')
    await nav.getByRole('button',{name:'我的训练',exact:true}).click()
    await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).click()
    await page.getByRole('button',{name:'训练监控',exact:true}).click()
    await page.getByRole('combobox',{name:/训练轮次/}).waitFor();await checkNative('Training monitor')
    await page.getByRole('button',{name:'返回列表',exact:true}).click()
    await nav.getByRole('button',{name:'模型资产',exact:true}).click()
    await page.getByRole('button',{name:'客服推理服务',exact:true}).click()
    await page.getByRole('button',{name:'资源监控',exact:true}).click()
    await page.getByRole('combobox',{name:/监控窗口/}).waitFor();await checkNative('Deployment monitor')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-select-monitor.png`),fullPage:true})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Selects do not overflow the page')
    assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>['posttrain_training_submit','posttrain_cloud_execute'].includes(c.input?.tool)).length),0)
    assert.deepEqual(errors,[]);results.push({theme,width,consistentSelectors:true,formAndToolbarDensities:true,focus:true,reducedMotion:true,highContrast:true,disabledAndRecovery:true,monitorAndManagement:true,noCloudWrites:true,errors:0})
   }catch(error){await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-select-failure.png`),fullPage:true});throw error}finally{await page.close()}
  }
  if(modelPickerOnly)for(const [theme,width]of [['light',1280],['dark',390]]){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
   try{
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole)
    await page.evaluate(()=>{window.completedTraining();window.blockQueries={list_project_models:true};window.openConsole('C')})
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'新建训练',exact:true}).click()
    const field=page.getByRole('combobox',{name:'基础模型',exact:true})
    assert.equal(await page.getByLabel('模型来源',{exact:true}).count(),0,'No separate model source dropdown remains')
    await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId)
    await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1')
    await page.getByLabel('业务目标',{exact:true}).fill('只切换模型来源的视图')
    await field.click()
    const tabs=page.getByRole('tablist',{name:'模型分类',exact:true}),list=page.getByRole('listbox',{name:'可训练的模型',exact:true})
    assert.equal(await tabs.getByRole('tab').count(),2)
    await tabs.getByRole('tab',{name:'平台基础模型',exact:true}).and(page.locator('[aria-selected=true]')).waitFor()
    await list.getByRole('option',{name:new RegExp(modelId)}).click()
    assert.equal(await field.getAttribute('data-selected-id'),modelId)
    const selectedLabel=await field.innerText()
    await field.click()
    await tabs.getByRole('tab',{name:'项目模型',exact:true}).click()
    await page.waitForFunction(()=>window.blockedReads?.some(r=>r.name==='list_project_models'))
    await list.and(page.locator('[aria-busy=true]')).waitFor()
    assert.equal(await field.getAttribute('data-selected-id'),modelId,'Browsing a different source does not clear the selection')
    assert.equal(await field.innerText(),selectedLabel,'Browsing sources does not rename the selected model even when an ID belongs to both catalogs')
    await page.evaluate(()=>{window.blockQueries={};window.failQueries={list_project_models:true};for(const r of window.blockedReads??[])r.resolve()})
    await page.getByText('资源读取失败，请重试。',{exact:true}).waitFor()
    assert.equal(await list.locator('[role=option]:not([aria-disabled=true])').count(),0,'Failed source reads cannot enable stale options')
    await page.screenshot({path:join(output,`${theme}-${width}-model-picker-failed.png`),fullPage:true})
    await tabs.getByRole('tab',{name:'平台基础模型',exact:true}).click()
    await list.getByRole('option',{name:new RegExp(modelId)}).and(page.locator('[aria-disabled=false]')).waitFor()
    await tabs.getByRole('tab',{name:'项目模型',exact:true}).click()
    await page.evaluate(()=>window.failQueries={})
    await page.locator('.pt-training-model-picker').getByRole('button',{name:'刷新选项',exact:true}).click()
    const projectOption=list.getByRole('option',{name:/66666666-6666-4666-8666-666666666666/})
    await projectOption.and(page.locator('[aria-disabled=false]')).waitFor()
    assert.equal(await list.getByRole('option',{name:/22222222-9999-4999-8999-999999999999/}).count(),0,'Catalog membership alone is not training eligibility')
    await page.screenshot({path:join(output,`${theme}-${width}-model-picker-project.png`),fullPage:true})
    await projectOption.click()
    assert.equal(await field.getAttribute('data-selected-id'),'66666666-6666-4666-8666-666666666666')
    await field.click()
    await tabs.getByRole('tab',{name:'项目模型',exact:true}).press('ArrowLeft')
    await tabs.getByRole('tab',{name:'平台基础模型',exact:true}).and(page.locator('[aria-selected=true]')).waitFor()
    assert.equal(await list.getByRole('option').count(),1,'Base tab does not include project-only outputs')
    await page.screenshot({path:join(output,`${theme}-${width}-model-picker-base.png`),fullPage:true})
    await tabs.getByRole('tab',{name:'平台基础模型',exact:true}).press('Escape')
    assert.equal(await field.getAttribute('data-selected-id'),'66666666-6666-4666-8666-666666666666','Escape after browsing preserves the chosen model')
    assert.equal(await page.getByLabel('训练数据集',{exact:true}).inputValue(),modelId)
    assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'只切换模型来源的视图')
    await field.click()
    await tabs.getByRole('tab',{name:'项目模型',exact:true}).click()
    const search=page.getByRole('combobox',{name:'搜索模型版本',exact:true})
    await search.fill('66666666-6666-4666-8666-666666666666')
    assert.equal(await list.getByRole('option').count(),1)
    await search.press('Enter')
    assert.equal(await field.getAttribute('aria-expanded'),'false')
    await page.evaluate(()=>window.setLocale('en'))
    await page.getByRole('combobox',{name:'Base model',exact:true}).click()
    await page.getByRole('tablist',{name:'Model category',exact:true}).waitFor()
    await page.getByRole('tab',{name:'Project models',exact:true}).click()
    await page.screenshot({path:join(output,`${theme}-${width}-model-picker-en.png`),fullPage:true})
    assert.equal(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.input?.action==='save'||['posttrain_training_submit','posttrain_cloud_execute'].includes(c.input?.tool)).length),0,'Selection never saves a draft or submits a cloud job')
    assert.deepEqual(errors,[]);results.push({theme,width,twoTabs:true,noSourceDropdown:true,sourceFailureRecovery:true,eligibility:true,fullModelId:true,preservesSelectionAndInputs:true,keyboard:true,localized:true,errors:0})
   }catch(error){await page.screenshot({path:join(output,`${theme}-${width}-model-picker-failure.png`),fullPage:true});throw error}finally{await page.close()}
  }
  if(recipeOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>{window.completedTraining();window.openConsole('C')})
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'新建训练',exact:true}).click()
    const picker=page.getByLabel('训练配方',{exact:true}),before=await page.evaluate(()=>window.effectCalls.length)
    await picker.selectOption('sft-lora-v1')
    await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId)
    await page.getByLabel('参数更新方式',{exact:true}).selectOption('full')
    assert.match(await picker.locator('option:checked').textContent(),/自定义/)
    assert.equal(await page.getByLabel('训练数据集',{exact:true}).inputValue(),modelId,'Axis edits do not silently erase the dataset')
    await page.getByLabel('参数更新方式',{exact:true}).selectOption('lora');assert.equal(await picker.inputValue(),'sft-lora-v1')
    await page.getByLabel('训练目标',{exact:true}).selectOption('dpo')
    assert.match(await picker.locator('option:checked').textContent(),/自定义/)
    const mismatch=page.getByLabel('训练数据集',{exact:true}).locator('option[value="'+modelId+'"]')
    assert.equal(await mismatch.getAttribute('disabled'),'');assert.match(await mismatch.textContent(),/格式不匹配/)
    assert.ok(await page.getByLabel('训练数据集',{exact:true}).locator('option').count()>1,'Datasets remain visible with a reason when the objective changes')
    await page.getByRole('button',{name:'重置为配方配置',exact:true}).click()
    assert.equal(await page.getByLabel('训练目标',{exact:true}).inputValue(),'sft')
    assert.equal(await page.getByLabel('参数更新方式',{exact:true}).inputValue(),'lora')
    assert.equal(await page.getByLabel('训练数据集',{exact:true}).inputValue(),modelId)
    await page.getByText('训练参数与其他要求',{exact:true}).click()
    const rate=page.getByLabel('学习率',{exact:true});assert.equal(await rate.inputValue(),'0.0002')
    await rate.fill('0.0003');assert.match(await picker.locator('option:checked').textContent(),/自定义（基于 sft-lora-v1）/)
    await rate.fill('0.0002');assert.equal(await picker.inputValue(),'sft-lora-v1')
    await rate.fill('0.0004');await page.getByRole('button',{name:'重置为配方配置',exact:true}).click();assert.equal(await rate.inputValue(),'0.0002')
    await picker.selectOption('sft-full-v1');assert.equal(await rate.count(),0,'Switching recipe drops incompatible parameters')
    await picker.selectOption('sft-lora-v1');await rate.fill('0.0003')
    assert.equal(await page.evaluate(()=>window.effectCalls.length),before,'Editing recipes never saves, publishes or starts a cloud task')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-recipe-custom.png`)})
    assert.equal(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    await page.evaluate(()=>window.setLocale('en'));await page.getByRole('heading',{name:'Train a model with your data',exact:true}).waitFor()
    assert.match(await page.getByLabel('Training recipe',{exact:true}).locator('option:checked').textContent(),/Custom \(based on sft-lora-v1\)/)
    assert.equal(await page.getByLabel('Learning rate',{exact:true}).inputValue(),'0.0003')
    assert.deepEqual(errors,[]);results.push({theme,width,recipeDefaults:true,editableAxes:true,datasetVisibleWithReasons:true,customAndRestore:true,switchClearsOverrides:true,localized:true,noCloudWrites:true,errors:0});await page.close()
  }
  if(monitorOnly)for(const [theme,width,lang,noStageHistory]of [['light',1280,'zh-CN',false],['dark',390,'en',true]]){
    const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(missing=>{window.observationState='completed';window.gpuMissing=true;window.noStageHistory=missing;window.openConsole('C')},noStageHistory)
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).click()
    await page.getByText('任务已结束，显示最后收到的真实采样。',{exact:true}).waitFor()
    const stageCard=page.locator('section.pt-task-card').filter({has:page.getByRole('heading',{name:'阶段进度',exact:true})})
    const fallback=stageCard.getByText('任务已结束，可展开查看已完成阶段与归档历史。',{exact:true})
    if(noStageHistory)await fallback.waitFor()
    else {
      await stageCard.getByText('训练与导出 · 已完成',{exact:true}).waitFor()
      assert.equal(await fallback.count(),0)
      await page.getByText('查看输入、导出与归档观测',{exact:true}).click()
      const history=page.getByRole('row').filter({has:page.getByRole('cell',{name:'训练与导出',exact:true})})
      await history.getByRole('cell',{name:'已完成',exact:true}).waitFor()
    }
    await page.getByRole('button',{name:'训练监控',exact:true}).click()
    await page.getByText('GPU 采样尚未就绪',{exact:true}).waitFor()
    await page.getByText('任务已结束，正在限时补查迟到的 GPU 采样。',{exact:true}).waitFor()
    await page.evaluate(()=>window.gpuMissing=false)
    try{await page.getByRole('heading',{name:'GPU 0 · GPU 利用率 (%)',exact:true}).waitFor({timeout:22000})}catch(error){console.log(JSON.stringify({errors,body:await page.locator('body').innerText(),calls:await page.evaluate(()=>window.effectCalls.slice(-8))}));throw error}
    await page.evaluate(()=>window.gpuMissing=true)
    await page.getByRole('button',{name:'刷新 GPU 监控',exact:true}).click()
    await page.getByText('当前采样窗口暂缺，显示上次取得的历史采样。',{exact:true}).waitFor()
    assert.equal(await page.getByRole('heading',{name:'GPU 0 · GPU 利用率 (%)',exact:true}).count(),1)
    if(lang==='en')await page.evaluate(()=>window.setLocale('en'))
    await page.screenshot({path:join(output,`${theme}-${width}-terminal-gpu.png`),fullPage:true})
    assert.deepEqual(errors,[]);results.push({theme,width,lang,terminalGpuRecovery:true});await page.close()
  }
  if(reconnectOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>window.openConsole('C'))
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'新建训练',exact:true}).click()
    await selectTrainingModel(page,modelId)
    await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId);await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1')
    await page.getByLabel('业务目标',{exact:true}).fill('断线期间保留这份配置')
    await page.getByLabel('验收条件',{exact:true}).fill('完成训练并登记版本')
    await page.evaluate(()=>window.loginFailure=true)
    const dialog=page.getByRole('dialog')
    await dialog.getByRole('status').filter({hasText:'连接暂时中断，正在自动重连。当前表单已保留。'}).waitFor()
    assert.equal(await page.locator('.pt-login').count(),0,'A failed status read never turns an authenticated workbench into a login page')
    assert.equal(await page.getByLabel('基础模型',{exact:true}).getAttribute('data-selected-id'),modelId)
    assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'断线期间保留这份配置')
    assert.equal(await dialog.getByRole('button',{name:'提交训练',exact:true}).isDisabled(),true)
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-reconnecting.png`)})
    await page.evaluate(()=>window.loginFailure=false)
    await dialog.getByRole('button',{name:'重试连接',exact:true}).click()
    await dialog.getByRole('status').filter({hasText:'连接暂时中断，正在自动重连。当前表单已保留。'}).waitFor({state:'hidden'})
    assert.equal(await page.getByLabel('基础模型',{exact:true}).getAttribute('data-selected-id'),modelId)
    assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'断线期间保留这份配置')
    assert.equal(await dialog.getByRole('button',{name:'提交训练',exact:true}).isEnabled(),true)
    assert.deepEqual(errors,[]);results.push({theme,width,transientFailureDoesNotLogout:true,unsavedModelAndGoalPreserved:true,submissionPausedUntilRecovery:true,reconnectedWithoutToken:true,errors:0});await page.close()
  }
  if(assistanceOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('BROWSER_ERROR '+e.message)})
    await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>{window.completedTraining();window.openConsole('C')})
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByRole('button',{name:'新建训练',exact:true}).click()
    await selectTrainingModel(page,modelId)
    await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId)
    await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1')
    await page.getByLabel('业务目标',{exact:true}).fill('人工与 Agent 协作验证')
    await page.getByLabel('验收条件',{exact:true}).fill('完成训练并登记版本')
    await page.evaluate(()=>window.switchSession(undefined))
    const beforeOptIn=await page.evaluate(()=>window.effectCalls.length)
    await page.getByLabel('Agent 协助',{exact:true}).click()
    assert.equal(await page.getByLabel('Agent 协助',{exact:true}).isChecked(),true)
    assert.equal(await page.evaluate(()=>window.effectCalls.length),beforeOptIn,'Checkbox is only an opt-in; no chat or association is needed')
    if(width!==1280)await page.evaluate(()=>{window.failCreation=true})
    await page.getByRole('button',{name:'提交训练',exact:true}).click()
    await page.getByRole('dialog',{name:'合成原生审批',exact:true}).waitFor()
    await page.getByRole('button',{name:'允许一次',exact:true}).click()
    await page.waitForFunction(()=>window.chatCreates?.length>=1)
    if(width===1280)await page.waitForFunction(()=>window.chatAttempts.length>=1)
    assert.equal(await page.evaluate(()=>window.chatSessions.size),1)
    assert.equal(await page.evaluate(()=>window.chatCreates[0].cwd),'/synthetic/Post-training')
    assert.equal(await page.evaluate(()=>window.effectCalls.find(c=>c.name==='posttrain.assist.launch'&&c.input.stage==='prepare').input.locale),'zh-CN')
    assert.equal(await page.evaluate(()=>window.projects.length),1,'The project is reused')
    assert.equal(await page.evaluate(()=>window.effectCalls.some(c=>['posttrain.console.link','posttrain.console.connect'].includes(c.name))),false,'Standalone workbench is never attached to an existing chat')
    assert.equal(new URL(page.url()).searchParams.has('session'),false,'Creating the task chat does not hijack the workbench')
    await page.keyboard.press('Escape')
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    await page.waitForFunction(()=>window.assistance[0].launchPending===false,{},{timeout:20000})
    assert.equal(await page.evaluate(()=>window.chatSessions.size),1,'Automatic retry reuses the reserved chat')
    assert.equal(await page.evaluate(()=>window.chatInputs.size),1,'Only one native startup command is queued')
    const firstChat=await page.evaluate(()=>[...window.chatTitles.entries()][0])
    assert.match(firstChat[1].title,/^训练 · /)
    await page.evaluate(()=>{const first=window.assistance[0];window.assistance.push({...first,id:crypto.randomUUID(),runId:crypto.randomUUID(),sessionId:null,launchSessionId:undefined,launchCwd:undefined,title:undefined,state:'awaiting-session',launchPending:true})})
    await page.waitForFunction(()=>window.chatTitles.size===2&&window.chatInputs.size===2,{},{timeout:20000})
    assert.equal(await page.evaluate(id=>window.chatTitles.get(id).title,firstChat[0]),firstChat[1].title,'A second task never erases the first chat title')
    await page.evaluate(()=>window.openConsole('C'))
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    assert.equal(await page.evaluate(()=>[...window.chatTitles.values()].every(r=>!!r.title)),true,'Titles survive client view changes')

    assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.tool==='posttrain_training_submit'&&c.input.action==='invoke').length),1)
    assert.equal(await page.locator('.pt-assist-inbox,.pt-space-toolbar').count(),0)
    await page.evaluate(()=>{window.assistance[0].state='completed';window.assistance[0].unread=true;window.update()})
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    assert.equal(await page.getByRole('link',{name:'进入协作会话',exact:true}).count(),0)
    assert.equal(await page.getByRole('button',{name:'关联当前会话',exact:true}).count(),0)
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-standalone-agent.png`)})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    await page.evaluate(()=>window.setLocale('en'));await page.getByRole('heading',{name:'Post-training workbench',exact:true}).waitFor()
    assert.equal(await page.getByRole('link',{name:'Open collaboration',exact:true}).count(),0)
    assert.deepEqual(errors,[]);results.push({theme,width,noSelectedChatRequired:true,standaloneWorkbenchUnchanged:true,newTaskChat:true,automaticRetryReusesChat:true,oneCloudSubmission:true,noConversationControlsOrHistory:true,errors:0});await page.close()
  }

  if(conversationOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',390]]){
    const page=await browser.newPage({viewport:{width,height:900}}),errors=[]
    page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
    await page.getByRole('button',{name:'打开独立工作台',exact:true}).click()
    await page.getByLabel('所属项目',{exact:true}).waitFor()
    const reads=()=>window.queries.filter(q=>q.name==='posttrain.console.read').map(q=>q.input.workspaceId)
    await page.waitForFunction(()=>window.queries.some(q=>q.name==='posttrain.console.read'&&q.input.workspaceId==='C'))
    await page.evaluate(()=>{window.assistance=[{id:'old',workspaceId:'C',state:'completed',unread:true,launchPending:false,sessionId:'A'}];window.switchSession(null)})
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    await page.evaluate(()=>window.switchSession('B'))
    await page.getByRole('button',{name:'刷新数据',exact:true}).click()
    assert.equal(await page.locator('.pt-space-toolbar,.pt-assist-inbox').count(),0)
    assert.equal(await page.evaluate(()=>window.effectCalls.some(c=>['posttrain.console.link','posttrain.console.connect'].includes(c.name))),false)
    assert.deepEqual([...new Set(await page.evaluate(reads))],['C'],'Session changes cannot change workbench scope')
    await page.evaluate(()=>window.setLocale('en'))
    await page.getByRole('heading',{name:'Post-training workbench',exact:true}).waitFor()
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-independent-workbench.png`)})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    assert.deepEqual(errors,[]);results.push({theme,width,noConversationAssociation:true,stableIndependentScope:true,noConversationControlsOrHistory:true,localized:true,errors:0});await page.close()
  }

  if(historyOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',390]]){const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`);await page.waitForFunction(()=>!!window.openConsole);await historicalVersionChecks(page,theme,width);assert.deepEqual(errors,[]);results.push({theme,width,remoteHistoryWithoutLocalRecords:true,partialFailureAndRetry:true,exactOutputDeployment:true,errors:0});await page.close()}
  if(completionOnly)for(const [theme,width]of [['light',1280],['light',390],['dark',390]]){const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`);await page.waitForFunction(()=>!!window.openConsole);await page.evaluate(()=>window.openConsole('C'));await page.getByLabel('所属项目',{exact:true}).selectOption(projectId);await completionChecks(page,theme,width);assert.deepEqual(errors,[]);results.push({theme,width,newCapabilities:true,errors:0});await page.close()}

  for(const [theme,width] of (submissionOnly||loadingOnly||paginationOnly||modelPickerOnly||selectStyleOnly||contractOnly||additiveOnly||approvalOnly||receiptOnly||recipeOnly||monitorOnly||reconnectOnly||assistanceOnly||completionOnly||historyOnly||conversationOnly?[]:[['light',1280],['light',480],['dark',300]])){
    const page=await browser.newPage({viewport:{width,height:800}})
    const errors=[];page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?login=1&theme=${theme}`)
    await page.getByText('请先前往后训练工作台，填写 Token 并登录。').waitFor()
    assert.equal((await page.evaluate(()=>window.queries)).some(q=>q.name==='posttrain.workbench.read'),false)
    await page.evaluate(()=>window.openConsole('C'))
    await page.getByRole('heading',{name:'登录后训练工作台'}).waitFor()
    assert.equal(await page.locator('#posttrain-login-token').getAttribute('type'),'password')
    assert.equal(await page.locator('html').evaluate(e=>e.scrollWidth>e.clientWidth),false)
    assert.equal((await page.evaluate(()=>window.effectCalls)).length,0)
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.pt-login-card')).opacity==='1')
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-login.png`)})
    await page.getByLabel('访问 Token',{exact:true}).fill('synthetic-browser-token')
    await page.getByLabel('显示 Token',{exact:true}).click()
    assert.equal(await page.locator('#posttrain-login-token').getAttribute('type'),'text')
    const beforeLanguage=await page.evaluate(()=>window.effectCalls.length)
    await page.evaluate(()=>window.setLocale('en'))
    await page.getByRole('heading',{name:'Sign in to your workbench',exact:true}).waitFor()
    assert.equal(await page.getByLabel('Access Token',{exact:true}).inputValue(),'synthetic-browser-token')
    assert.equal(await page.getByLabel('Hide Token',{exact:true}).getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('html').evaluate(e=>e.scrollWidth>e.clientWidth),false)
    assert.equal(await page.evaluate(()=>window.effectCalls.length),beforeLanguage,'Changing language must not invoke services')
    assert.doesNotMatch(await page.locator('.pt-login').innerText(),/[\u3400-\u9fff]/)
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-login-en.png`)})
    await page.evaluate(()=>window.setLocale('zh-CN'))
    await page.getByRole('heading',{name:'登录后训练工作台',exact:true}).waitFor()
    assert.equal(await page.getByRole('checkbox').count(),0)
    assert.equal(await page.getByText('仅本次服务运行有效',{exact:true}).count(),1)
    await page.getByRole('button',{name:'登录工作台',exact:true}).click()
    await page.getByRole('heading',{name:'后训练工作台',exact:true}).waitFor()
    const calls=await page.evaluate(()=>window.effectCalls)
    const login=calls.find(c=>c.name==='posttrain.auth.login')
    assert.ok(login.input.sealed.data);assert.equal(login.input.remember,undefined)
    assert.equal(JSON.stringify(calls).includes('synthetic-browser-token'),false)
    assert.equal(await page.evaluate(()=>localStorage.length),0)
    await page.getByRole('button',{name:'退出登录',exact:true}).click()
    await page.getByRole('heading',{name:'登录后训练工作台'}).waitFor()
    assert.equal(await page.getByLabel('访问 Token',{exact:true}).inputValue(),'')
    assert.deepEqual(errors,[])
    await page.emulateMedia({reducedMotion:'reduce'})
    assert.equal(await page.locator('.pt-login-card').evaluate(el=>getComputedStyle(el).animationName),'none')
    results.push({theme,width,login:'passed',memoryOnly:true,reducedMotion:true,plaintextServiceInput:false});await page.close()
  }
  for (const [theme, width] of (submissionOnly||loadingOnly||paginationOnly||modelPickerOnly||selectStyleOnly||contractOnly||additiveOnly||approvalOnly||receiptOnly||recipeOnly||monitorOnly||reconnectOnly||assistanceOnly||completionOnly||historyOnly||conversationOnly?[]:[['light', 1280], ['dark', 1280], ['light', 390], ['dark', 390]])) {
    const page = await browser.newPage({ viewport: { width, height: 740 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    const errors = [], external = []
    page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('request', request => { if (!request.url().startsWith(`http://127.0.0.1:${server.address().port}/`)) external.push(request.url()) })
    await page.addInitScript(theme => { document.addEventListener('DOMContentLoaded',()=>document.documentElement.dataset.theme=theme) }, theme)
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    try { await page.locator('.pt-steps').waitFor({timeout:8000}) } catch (error) { console.log(JSON.stringify({errors,body:await page.locator('body').innerText(),output})); await page.screenshot({animations:'disabled',path:join(output,'failure.png')}); throw error }
    assert.equal(await page.locator('iframe').count(), 0)
    assert.ok((await page.locator('[data-testid=posttrain-native-view]').boundingBox()).height > 600)
    assert.equal(await page.locator('.pt-step').count(), 4)
    assert.equal(await page.locator('html').evaluate(el => el.scrollWidth > el.clientWidth), false)
    const summary = page.locator('[data-step-id=plan] summary')
    await summary.focus(); await page.keyboard.press('Enter')
    assert.equal(await summary.evaluate(el=>el.parentElement.open), true)
    await page.screenshot({ path: join(output, `${theme}-${width}-workflow.png`) })
    await page.evaluate(()=>window.update())
    await page.waitForFunction(()=>document.querySelector('.pt-fields dd')?.textContent==='25')
    assert.equal(await summary.evaluate(el=>el.parentElement.open), true)
    assert.equal(await summary.evaluate(el=>el===document.activeElement), true)
    const scroll = page.locator('[data-testid=posttrain-native-view]')
    await scroll.evaluate(el=>el.scrollTop=el.scrollHeight)
    const before = await scroll.evaluate(el=>el.scrollTop)

    await page.evaluate(()=>window.setLocale('en'))
    await page.getByText('Training plan',{exact:true}).waitFor()
    assert.equal(await summary.evaluate(el=>el.parentElement.open),true)
    assert.equal(await summary.evaluate(el=>el===document.activeElement),true)
    assert.equal(await scroll.evaluate(el=>el.scrollTop),before)
    assert.match(await page.locator('.pt-progress').innerText(),/24 \/ 80 steps/)
    assert.match(await page.locator('[data-step-id=plan] .pt-detail').innerText(),/示例模型 A/)
    await page.evaluate(()=>window.setLocale('zh-CN'))
    await page.getByText('训练规划',{exact:true}).waitFor()

    await page.evaluate(()=>window.update()); await page.waitForTimeout(2200)
    assert.equal(await scroll.evaluate(el=>el.scrollTop), before)
    await page.screenshot({ path: join(output, `${theme}-${width}-metrics.png`) })
    await page.evaluate(()=>window.holdNext()); await page.waitForFunction(()=>window.held)
    await page.evaluate(()=>window.switchSession('B'))
    await page.waitForFunction(()=>document.querySelector('.pt-state')?.textContent==='B 会话训练中')
    await page.evaluate(()=>window.releaseOld()); await page.waitForTimeout(50)
    assert.equal(await page.locator('.pt-state').textContent(), 'B 会话训练中')
    assert.equal(await page.locator('[data-step-id=plan] details').evaluate(el=>el.open), false)
    await page.evaluate(()=>{window.liveStage=0;window.switchSession(null);window.openConsole('C')})
    await page.getByRole('navigation',{name:'后训练功能分区'}).waitFor()
    const nav=page.getByRole('navigation',{name:'后训练功能分区'});
    assert.equal(await nav.getByRole('button').count(),7);
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId);
    await nav.getByRole('button',{name:'资源与任务',exact:true}).click();
    await page.getByText('观测不完整',{exact:true}).waitFor();
    assert.match(await page.locator('.pt-compute-panel').innerText(),/已验证空闲 GPU.*—/s);
    await page.getByRole('button',{name:'全部任务',exact:true}).click();
    await page.getByText('统一任务 1',{exact:true}).waitFor();
    assert.equal(await page.locator('.pt-compute-panel tbody tr').count(),10);
    await page.locator('.pt-compute-panel').getByRole('button',{name:'下一页',exact:true}).click();
    await page.getByText('统一任务 11',{exact:true}).waitFor();
    assert.equal(await page.locator('.pt-compute-panel tbody tr').count(),10);
    await page.getByLabel('任务类型',{exact:true}).selectOption('deployment');
    await page.getByText('统一任务 1',{exact:true}).waitFor();
    await nav.getByRole('button',{name:'我的训练',exact:true}).click();

    try{await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).waitFor()}catch(error){console.log(JSON.stringify({errors,body:await page.locator('body').innerText(),calls:await page.evaluate(()=>window.effectCalls.slice(-8))}));throw error};
    assert.equal(await page.locator('.pt-studio').count(),0);
    assert.equal(await page.locator('.pt-console .pt-steps').count(),0,'Independent console has no workflow stepper');
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-task-list.png`)});
    await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).click();
    await page.getByText('等待调度',{exact:true}).waitFor();
    await page.locator('.pt-energy').scrollIntoViewIfNeeded();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.waitForFunction(()=>document.querySelector('.pt-energy')?.dataset.motion==='static');
    assert.equal(await page.getByRole('progressbar').count(),0,'Pending has no measured percentage');
    const waitingFrame=await page.locator('.pt-energy canvas').evaluate(el=>el.toDataURL());
    await page.waitForTimeout(180);
    assert.equal(await page.locator('.pt-energy canvas').evaluate(el=>el.toDataURL()),waitingFrame,'Pending must not show a heartbeat');
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-pending-live.png`)});
    await page.evaluate(()=>{window.liveStage=1;window.holdLogs=true});
    await page.waitForFunction(()=>document.querySelector('.pt-energy')?.dataset.motion==='active');
    const firstFrame=await page.locator('.pt-energy canvas').evaluate(el=>el.toDataURL());
    await page.waitForTimeout(180);
    assert.notEqual(await page.locator('.pt-energy canvas').evaluate(el=>el.toDataURL()),firstFrame,'Running monitor trace must animate');
    await page.locator('.pt-energy').screenshot({path:join(output,`${theme}-${width}-heartbeat.png`)});
    await page.evaluate(()=>window.liveStage=2);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='4');
    await page.locator('.pt-task-metrics').getByText('1.5',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>!!window.releaseLogs),true,'The primary Loss must render while logs are still pending');
    await page.evaluate(()=>{window.holdLogs=false;window.releaseLogs?.();window.releaseLogs=null});
    await page.evaluate(()=>window.liveStage=3);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='6');
    await page.locator('.pt-task-metrics').getByText('1.2',{exact:true}).waitFor();
    await page.getByText('已收到 3 个实际采样点',{exact:true}).waitFor();
    await page.evaluate(()=>window.liveStage=4);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='8');
    await page.locator('.pt-task-metrics').getByText('0.8',{exact:true}).waitFor();
    await page.getByText('已收到 4 个实际采样点',{exact:true}).waitFor();
    await page.evaluate(()=>window.liveStage=5);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='10');
    await page.getByText('已收到 5 个实际采样点',{exact:true}).waitFor();
    await page.evaluate(()=>window.liveStage=6);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='12');
    await page.getByText('已收到 6 个实际采样点',{exact:true}).waitFor();
    await page.locator('.pt-task-chart').first().scrollIntoViewIfNeeded();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-training-incremental.png`)});
    await page.evaluate(()=>window.liveStage=undefined);
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();
    await page.locator('.pt-task-metrics').getByText('0.7341',{exact:true}).waitFor();
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'),'30');
    // A permanently slow primary endpoint must not stop repeated updates from its sibling.
    await page.evaluate(()=>{window.holdTrainer=true;window.aggregateStep=26});
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();
    await page.waitForFunction(()=>!!window.releaseTrainer);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='32.5');
    await page.evaluate(()=>window.aggregateStep=28);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='35');
    assert.equal(await page.evaluate(()=>!!window.releaseTrainer),true,'Aggregate polling continues while Trainer is pending');
    await page.evaluate(()=>{window.holdTrainer=false;window.releaseTrainer?.();window.releaseTrainer=null;window.aggregateStep=undefined;window.holdAggregate=true;window.trainerStep=32});
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();
    await page.waitForFunction(()=>!!window.releaseAggregate);
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='40');
    await page.locator('.pt-task-metrics').getByText('0.7341',{exact:true}).waitFor();
    await page.evaluate(()=>{window.holdAggregate=false;window.releaseAggregate?.();window.releaseAggregate=null;window.trainerStep=undefined});
    await page.getByRole('button',{name:'返回列表',exact:true}).click();
    await page.getByRole('button',{name:'中文客服 · SFT',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='30');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>document.querySelector('.pt-energy')?.dataset.motion==='static');
    await page.locator('.pt-energy').scrollIntoViewIfNeeded();
    await page.emulateMedia({reducedMotion:'no-preference'});
    try{await page.waitForFunction(()=>document.querySelector('.pt-energy')?.dataset.motion==='active')}catch(error){await page.screenshot({animations:'disabled',path:join(output,'motion-failure.png')});console.log(JSON.stringify({output,stage:'motion',motion:await page.locator('.pt-energy').evaluate(e=>({html:e.outerHTML,box:e.getBoundingClientRect(),hidden:document.hidden,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,canvas:!!e.querySelector('canvas').getContext('2d'),parent: e.parentElement.innerText}))}));throw error};
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-training-observation.png`)});
    await page.emulateMedia({reducedMotion:'reduce'});
    try{await page.waitForFunction(()=>document.querySelector('.pt-energy')?.dataset.motion==='static')}catch(error){console.log(JSON.stringify({stage:'stop-motion',reduced:await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),body:await page.locator('.pt-energy').getAttribute('data-motion')}));throw error};
    const stillFrame=await page.locator('.pt-energy canvas').evaluate(el=>el.toDataURL());
    await page.waitForTimeout(180);
    assert.equal(await page.locator('.pt-energy canvas').evaluate(el=>el.toDataURL()),stillFrame,'Reduced-motion monitor must remain still');
    await page.evaluate(()=>window.missingTotal=true);
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'),'30','A temporary missing sample retains the last measured progress');
    await page.evaluate(()=>window.failObservations=true);
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();
    await page.getByText('最新观测暂不可用；保留上次数据，请重试。',{exact:true}).waitFor();
    assert.equal(await page.locator('.pt-energy').getAttribute('data-motion'),'static');
    await page.evaluate(()=>{window.missingTotal=false;window.failObservations=false;window.observationState='completed'});
    await page.getByRole('button',{name:'刷新状态',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.pt-task-heading .pt-task-status')?.textContent==='已完成');
    assert.equal(await page.locator('.pt-energy').getAttribute('data-motion'),'static');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{window.holdGpu=true;window.observationState='running'});
    await page.getByRole('button',{name:'训练监控',exact:true}).click();
    await page.getByRole('heading',{name:'学习率采样',exact:true}).waitFor();
    await page.waitForFunction(()=>!!window.releaseGpu);
    assert.ok(await page.getByRole('img',{name:'学习率采样',exact:true}).count(),'Trainer metrics render while GPU monitoring is pending');
    await page.evaluate(()=>{window.holdGpu=false;window.releaseGpu?.();window.releaseGpu=null});
    await page.getByRole('heading',{name:'GPU 0 · GPU 利用率 (%)',exact:true}).waitFor();
    await page.getByRole('heading',{name:'GPU 0 · GPU 功耗 (W)',exact:true}).waitFor();
    await page.getByRole('heading',{name:'学习率采样',exact:true}).waitFor();
    await page.getByRole('heading',{name:'训练器评估 Loss',exact:true}).waitFor();
    assert.ok(await page.getByRole('img',{name:'学习率采样',exact:true}).locator('rect').count(),'Learning rates use discrete columns');
    assert.equal(await page.getByRole('img',{name:'训练器评估 Loss',exact:true}).locator('polyline').count(),0,'Sparse evaluations use scatter points');
    assert.equal(await page.locator('.pt-metric-gauge').count(),1);
    await page.getByRole('img',{name:'显存占用时间图',exact:true}).waitFor();
    await page.getByRole('img',{name:'温度采样区间',exact:true}).waitFor();
    assert.ok(await page.getByRole('img',{name:'GPU 0 · GPU 功耗 (W)',exact:true}).locator('polygon').count(),'Power uses an area chart');
    await page.getByText('查看 Trainer 生效参数',{exact:true}).click();
    await page.getByText('单卡批量大小',{exact:true}).waitFor();
    await page.getByRole('heading',{name:'训练器指标',exact:true}).scrollIntoViewIfNeeded();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-trainer-metrics.png`)});
    await page.getByRole('heading',{name:'GPU 0 · GPU 利用率 (%)',exact:true}).scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>!!document.querySelector('.pt-gauge-particles'));
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-gpu-metrics.png`)});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>!document.querySelector('.pt-gauge-particles'));
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.getByText('查看 GPU 原始采样',{exact:true}).click();
    await page.locator('.pt-gpu-device details table').waitFor();
    assert.equal(await page.locator('.pt-gpu-device details tbody tr').count(),12,'All six GPU metrics retain both raw samples');
    assert.ok(await page.locator('.pt-task-chart svg').count());
    await page.getByRole('button',{name:'日志',exact:true}).click();
    await page.getByText('梯度范数',{exact:true}).waitFor();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-structured-logs.png`)});
    await page.getByText('合成测试日志 · 24 / 80 步',{exact:true}).waitFor();
    await page.getByRole('button',{name:'返回列表',exact:true}).click();
    const savedCount=()=>page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.action==='save').length);
    const beforeInputs=await savedCount();
    await page.getByRole('button',{name:'新建训练',exact:true}).click();
    await page.getByRole('dialog').waitFor();
    const primary=page.getByRole('button',{name:'提交训练',exact:true});
    await primary.waitFor();
    const footerVisible=()=>primary.evaluate(el=>{const box=el.getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight});
    assert.equal(await footerVisible(),true,'Primary action is visible before scrolling the long form');
    assert.equal(await page.getByLabel('模型来源',{exact:true}).count(),0);

    await selectTrainingModel(page,modelId);
    await page.getByLabel('训练数据集',{exact:true}).selectOption(modelId);
    await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1');
    await page.getByLabel('业务目标',{exact:true}).fill('页面内临时配置');
    await page.locator('.pt-task-form').evaluate(el=>el.scrollTop=0);
    assert.equal(await footerVisible(),true,'Actions remain visible after the body returns to its top');

    await page.waitForTimeout(1000);
    assert.equal(await savedCount(),beforeInputs,'Ordinary edits never persist or form a request');
    await page.evaluate(()=>window.setLocale('en'));
    await page.getByRole('heading',{name:'Train a model with your data',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Business goal',{exact:true}).inputValue(),'页面内临时配置');
    await page.evaluate(()=>window.setLocale('zh-CN'));
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-new-training.png`)});
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(),0);
    for(const [name,heading] of [['我的数据','数据与题集'],['模型资产','模型与服务'],['模型评测','评测任务']]){
      await nav.getByRole('button',{name,exact:true}).click();
      await page.getByRole('heading',{name:heading,exact:true}).waitFor();
      await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-${name}.png`)});
    }
    await page.evaluate(()=>{window.evalCatalogTest=true;window.excludeCloudRefs=true;window.update()});
    await page.getByRole('button',{name:'新建评测',exact:true}).click();
    const evaluateButton=page.getByRole('button',{name:'准备评测请求',exact:true});
    await page.getByRole('button',{name:'加载更多服务',exact:true}).waitFor();
    assert.equal(await evaluateButton.isDisabled(),true,'Unavailable/unselected resources cannot prepare evaluation');
    assert.equal(await page.getByLabel('模型服务',{exact:true}).locator('option[value="cccccccc-cccc-4ccc-8ccc-cccccccccccc"]').isDisabled(),true);
    await page.getByRole('button',{name:'加载更多服务',exact:true}).click();
    await page.getByLabel('模型服务',{exact:true}).selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    await page.getByLabel('评测题集',{exact:true}).selectOption('bmv_existing');
    assert.equal(await page.getByLabel('评测题集',{exact:true}).locator('option[value="bmv_existing"]').count(),1,'Duplicate directory entries do not duplicate options');
    assert.equal(await evaluateButton.isDisabled(),false,'Project resources are selectable with no local execution refs');
    assert.equal(await savedCount(),beforeInputs,'Selecting project resources performs no save or submit');
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-evaluation-project-assets.png`)});
    await page.evaluate(()=>window.failBenchmarkOptions=true);
    await page.getByRole('button',{name:'刷新评测题集',exact:true}).click();
    await page.getByText('资源读取失败，请重试。',{exact:true}).waitFor();
    assert.equal(await evaluateButton.isDisabled(),true,'A failed directory refresh cannot permit preparation');
    assert.equal(await page.getByLabel('模型服务',{exact:true}).inputValue(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Independent benchmark refresh preserves the selected service');
    await page.evaluate(()=>{window.failBenchmarkOptions=false;window.emptyBenchmarkOptions=true});
    await page.getByRole('button',{name:'刷新评测题集',exact:true}).click();
    await page.getByRole('option',{name:'当前项目尚无云端题集',exact:true}).waitFor({state:'attached'});
    assert.equal(await evaluateButton.isDisabled(),true,'A removed benchmark cannot survive as an authorized candidate');
    await page.evaluate(()=>window.emptyBenchmarkOptions=false);
    await page.getByRole('button',{name:'刷新评测题集',exact:true}).click();
    await evaluateButton.waitFor();
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='准备评测请求')?.disabled);
    await page.evaluate(()=>window.setLocale('en'));
    await page.getByRole('button',{name:'Refresh model services',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Model service',{exact:true}).inputValue(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    await page.evaluate(()=>window.setLocale('zh-CN'));
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{window.evalCatalogTest=false;window.excludeCloudRefs=false;window.update()});
    await page.getByRole('button',{name:'中文能力验证',exact:true}).click();
    await page.getByText('当前为部分结果，不能作为最终评测结论。',{exact:true}).waitFor();
    await page.getByRole('button',{name:'逐题结果',exact:true}).click();
    await page.getByText('合成模型回答',{exact:true}).waitFor();
    await page.getByRole('button',{name:'下一页',exact:true}).click();
    await page.getByRole('button',{name:'第一页',exact:true}).waitFor();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-evaluation-cases.png`)});
    await nav.getByRole('button',{name:'模型资产',exact:true}).click();
    await page.getByRole('button',{name:'客服推理服务',exact:true}).click();
    await page.getByText('资源准备',{exact:true}).waitFor();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-deployment.png`)});
    assert.equal(await savedCount(),beforeInputs,'Navigation and inspection never save form input');
    assert.equal(await page.locator('html').evaluate(e=>e.scrollWidth>e.clientWidth),false);
    await page.reload();await page.evaluate(()=>window.openConsole('C'));
    await page.getByRole('button',{name:'新建训练',exact:true}).waitFor();
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId);
    await page.getByRole('button',{name:'新建训练',exact:true}).click();
    await page.getByLabel('业务目标',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('业务目标',{exact:true}).inputValue(),'','Refresh resets ordinary input');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{window.completedTraining();window.openProgress()});
    await page.locator('.pt-state').waitFor();
    assert.equal(await page.getByRole('navigation',{name:'后训练功能分区'}).count(),0);
    await page.evaluate(()=>window.openConsole('C'));
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId);
    await page.getByRole('button',{name:'已完成的历史训练',exact:true}).click();
    await page.getByRole('button',{name:'部署此模型版本',exact:true}).waitFor();
    await page.getByRole('button',{name:'部署此模型版本',exact:true}).click();
    assert.equal(await page.getByLabel('模型版本',{exact:true}).getAttribute('data-selected-id'),modelId,'Training action selects the exact output, not a newer same-name version');
    const selection=page.getByRole('region',{name:'已选模型版本',exact:true});
    await selection.getByText(modelId,{exact:true}).waitFor();
    await selection.getByText('已核实的训练数据集',{exact:true}).waitFor();
    await page.getByLabel('模型版本',{exact:true}).click();
    const labels=await page.getByRole('listbox',{name:'可部署的模型版本',exact:true}).getByRole('option').allTextContents();
    await page.keyboard.press('Escape');
    assert.equal(labels.filter(label=>label.includes('示例中文模型')).length,2);
    assert.equal(new Set(labels).size,labels.length,'Identical names have distinct option labels');
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-model-identity.png`)});
    await selectModelVersion(page,'22222222-9999-4999-8999-999999999999');
    await selection.getByText('22222222-9999-4999-8999-999999999999',{exact:true}).waitFor();
    assert.equal(await selection.getByText('已核实的训练数据集',{exact:true}).count(),0,'Switching versions cannot retain the previous provenance');
    await page.evaluate(()=>window.setLocale('en'));
    await page.getByRole('region',{name:'Selected model version',exact:true}).waitFor();
    await page.evaluate(()=>window.setLocale('zh-CN'));
    await selectModelVersion(page,modelId);
    await page.getByRole('button',{name:'准备模型部署',exact:true}).click();
    await page.getByRole('button',{name:'查看请求详情',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind'&&c.input.action==='invoke'&&c.input.tool==='posttrain_cloud_prepare').at(-1).input.args.request.modelVersionId),modelId,'Prepared deployment carries the exact selected immutable version');
    await page.getByRole('button',{name:'查看请求详情',exact:true}).click();
    await page.getByRole('heading',{name:'模型服务',exact:true}).waitFor();
    assert.equal(await nav.getByRole('button',{name:'模型资产',exact:true}).getAttribute('aria-current'),'page','Contextual deployment details switch to their owning area');
    await nav.getByRole('button',{name:'我的训练',exact:true}).click();
    await page.getByRole('button',{name:'新建训练',exact:true}).click();
        await selectTrainingModel(page,'66666666-6666-4666-8666-666666666666','project');
    await page.getByLabel('训练数据集',{exact:true}).selectOption('77777777-7777-4777-8777-777777777777');
    await page.getByLabel('训练配方',{exact:true}).selectOption('sft-lora-v1');
    await page.getByLabel('业务目标',{exact:true}).fill('新的训练目标');
    await page.getByLabel('验收条件',{exact:true}).fill('新的验收条件');
    await page.evaluate(()=>window.validationBlocked=true);
    await page.getByRole('button',{name:'提交训练',exact:true}).click();
    await page.getByRole('heading',{name:'训练配置校验未通过',exact:true}).waitFor();
    await page.getByText('基础模型版本未就绪或不在当前查询页；请核对页码',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'确认配置并准备训练请求',exact:true}).count(),0);
    assert.equal(await page.getByText('本次操作已完成，请查看进度跟踪。',{exact:true}).count(),0);
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-validation-blocked.png`)});
    await page.evaluate(()=>window.setLocale('en'));
    await page.getByRole('heading',{name:'Training validation did not pass',exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('.pt-training-review').innerText(),/[\u3400-\u9fff]/);
    await page.evaluate(()=>window.setLocale('zh-CN'));

    await page.evaluate(()=>window.validationBlocked=false);
    await page.getByLabel('业务目标',{exact:true}).fill('校验后修改的训练目标');
    await page.getByRole('heading',{name:'配置已修改，请重新校验',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'确认配置并准备训练请求',exact:true}).count(),0);
    await page.getByRole('button',{name:'提交训练',exact:true}).click();
    await page.getByRole('dialog',{name:'合成原生审批',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.acceptedTrainingCount??0),0,'Automatic preparation cannot submit before native approval');
    assert.equal(await page.locator('dialog.pt-task-drawer').evaluate(el=>el.open),false,'Plugin top layer yields before the Host approval opens');
    await page.getByRole('button',{name:'拒绝',exact:true}).click();
    await page.getByRole('dialog',{name:'提交训练请求',exact:true}).waitFor();
    await page.getByText('操作被拒绝；当前输入仍保留。',{exact:true}).waitFor();
    await page.getByRole('button',{name:'查看请求详情',exact:true}).click();
    await page.getByRole('heading',{name:'新的训练请求',exact:true}).waitFor();
    await page.getByRole('button',{name:'继续确认',exact:true}).click();
    await page.getByRole('button',{name:'提交训练',exact:true}).click();
    await page.getByRole('dialog',{name:'合成原生审批',exact:true}).waitFor();
    await page.screenshot({animations:'disabled',path:join(output,`${theme}-${width}-native-approval-visible.png`)});
    await page.getByRole('button',{name:'允许一次',exact:true}).click();
    await page.getByText('平台已受理，请查看任务进度；受理不代表完成。',{exact:true}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('dialog.pt-task-drawer'));
    assert.equal(await page.locator('.pt-task-center .pt-submit-progress').count(),0);
    await completionChecks(page,theme,width);
    const queryCount = await page.evaluate(()=>window.queries.length)
    await page.evaluate(()=>window.dispose()); await page.waitForTimeout(2200)
    assert.equal(await page.evaluate(()=>window.queries.length), queryCount)
    assert.equal(await page.evaluate(()=>window.panelRegistered()), false)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    results.push({theme,width,taskListAndDetails:true,projectEvaluationOptionsWithoutLocalRefs:true,evaluationOptionPagination:true,evaluationOptionFailureAndEmptyStates:true,metricSpecificCharts:true,allGpuSamples:true,metricParticlesRespectReducedMotion:true,independentGpuReads:true,pendingPollingWithoutHeartbeat:true,primaryMetricsDoNotWaitForLogs:true,automaticIncrementalStepsAndLoss:true,particlesRespectReducedMotion:true,noAutosave:true,refreshResetsInputs:true,sevenModules:true,projectAdministration:true,experimentWorkspace:true,workspaceFileInput:true,threeBenchmarkSources:true,secondTrainingPreparedWithoutSubmit:true,crossAreaContextualRequestDetails:true,nativeApprovalNotOccluded:true,nativeRefusalRestoresForm:true,localePreservesInputs:true,rightProgressUnchanged:true,cleanupStoppedPolling:true,externalRequests:0,errors:0})
    await page.close()
  }
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify({ output, results }))
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)) }
