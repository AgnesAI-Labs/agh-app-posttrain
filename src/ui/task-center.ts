import {BenchmarkImportPanel} from './benchmark-import-panel.js'
import {archivePending} from '../contracts/benchmark-import.js'
import {monitorTrainingGpu,type GpuBudget,type GpuSnapshot} from './training-gpu-state.js'
import {useTrainingOutputs} from './training-output-state.js'
import {modelShortId,trainingOutputId} from './model-identity.js'
import {SampleChart} from './sample-chart.js'
import {TrainingOverview,TrainingMonitor,TelemetryDetails} from './training-panels.js'
import {mergeTrainingObservation,trainingStreamKey} from '../training/live-observation.js'
import {createElement as h,useEffect,useRef,useState,useSyncExternalStore} from 'react'
import type {ClientContext} from '@agnes/web-client'
import {Icon} from '@agnes/web-ui'
import {useCopy} from './locale.js'
import {useVisualWorkspace} from './visual-controller.js'
import {ModelResult} from './model-result.js'
import {Artifacts} from './artifacts.js'
import {ProjectManagement} from './project-management.js'
import {ExperimentPanel} from './experiment-panel.js'
import {Facts,Diagnostics,ReleaseEvidence,ReceiptReveal} from './facts.js'
import {TrainingReceipt} from './receipt-details.js'
import {pollDelay,pendingEvidence} from '../contracts/evidence.js'
import {OperationForm} from './operation-form.js'
import {PhaseStream} from './phase-stream.js'
import {areas,workflows,statusLabel,cached,type Area,type Row} from './visual-model.js'
import {taskRows,remoteRows,activeStates,heartbeatActive,recordArea,observedProgress,displayValue,deploymentLifetime,requestedRun} from './task-center-model.js'
import css from './task-center.css'
const unwrap=(v:any)=>v?.output??v
const queries:Record<Area,string[]>={management:[],experiments:[],training:['list_training_jobs'],data:['list_datasets','list_project_benchmarks'],models:['list_project_models','list_deployments','list_model_imports'],evaluation:['list_evaluations']}
const prerequisites:Record<string,string[]>={training:['list_base_models','read_training_inputs','list_project_models','list_datasets','list_training_recipes'],upload:[],benchmark:[],freeze:['list_benchmark_catalog','list_datasets'],deployment:['list_project_models','list_base_models','read_serving_profiles','read_capacity','list_training_jobs'],evaluation:[],import:['list_model_import_sources'],download:[],resources:['read_capacity'],chat:['list_deployments'],stop:['list_deployments'],'artifact-sign':['list_project_models'],'model-release':['list_project_models'],'benchmark-default':['list_benchmark_catalog']}
export function TaskCenter({ctx,state={},workspaceId,onSelect,refresh}:{ctx:ClientContext;state?:Row;workspaceId:string;onSelect(id:string):void;refresh():void}){
 const t=useCopy(ctx),theme=useSyncExternalStore(ctx.theme.subscribe,ctx.theme.getSnapshot)
 const w=useVisualWorkspace({ctx,state,onSelect,refresh,workspaceId}),read=useRef(w.readQuery);read.current=w.readQuery
 const [area,setArea]=useState<Area>('training'),[project,setProject]=useState(''),[projects,setProjects]=useState<Row[]>([]),[remote,setRemote]=useState<Record<string,Row>>({}),[catalogs,setCatalogs]=useState<Row[]>([]),[selected,setSelected]=useState<string>(),[filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[kind,setKind]=useState('all'),[workflow,setWorkflow]=useState<string>(),[loading,setLoading]=useState(false),[error,setError]=useState(''),[generation,setGeneration]=useState(0)
 const [evaluationOptions,setEvaluationOptions]=useState<Record<string,string>>({})
 const optionRequests=useRef<Record<string,number>>({}),catalogRef=useRef(catalogs);catalogRef.current=catalogs
 const live=useRef(true),epoch=useRef(0),formMemo=useRef<Record<string,Row>>({}),ready=w.catalogStatus==='ready'
 useEffect(()=>{live.current=true;const sheet=new CSSStyleSheet();sheet.replaceSync(css);document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];return()=>{live.current=false;document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet)}},[])
 useEffect(()=>{const result=w.lastResult?.structured??w.lastResult;if(result?.operation==='project-create'&&result.phase==='succeeded'){let current=true;void read.current('list_projects',{}).then((page:Row)=>{if(!current||!live.current)return;setProjects(page.items??[]);const created=result.observation?.projectId;if(created&&page.items?.some((p:Row)=>p.projectId===created))setProject(created)}).catch(()=>{if(current&&live.current)setError('项目目录暂不可用，请重试。')});return()=>{current=false}}},[w.lastResult])
 async function query(name:string,args:Row){const identity=epoch.current;const value=await read.current(name,args);if(live.current&&identity===epoch.current)setCatalogs(old=>[{query:name,args,value,observedAt:new Date().toISOString()},...old.filter(r=>r.query!==name||JSON.stringify(r.args)!==JSON.stringify(args))].slice(0,40));return value}
 useEffect(()=>{if(!ready)return;let current=true;query('list_projects',{}).then(result=>{if(!current||!live.current)return;setProjects(result.items??[]);if(result.items?.length===1)setProject(result.items[0].projectId)}).catch(()=>{if(current)setError('项目目录暂不可用，请重试。')});return()=>{current=false}},[ready,generation])
 useEffect(()=>{const id=++epoch.current;setError('');if(!ready||!project){setLoading(false);return}let current=true,timer:ReturnType<typeof setTimeout>;const load=async()=>{if(!current||id!==epoch.current||document.hidden){if(current)timer=setTimeout(load,15000);return}setLoading(true);try{const result:Record<string,Row>={};for(const name of queries[area])result[name]=await query(name,{projectId:project});if(current&&id===epoch.current){setRemote(result);setError('')}}catch{if(current&&id===epoch.current)setError('任务列表暂时无法刷新，已有记录仍保留。')}finally{if(current&&id===epoch.current){setLoading(false);timer=setTimeout(load,15000)}}};void load();return()=>{current=false;clearTimeout(timer)}},[project,area,ready,generation])
 useEffect(()=>{if(!ready||!project||area!=='training')return;void query('list_project_models',{projectId:project}).catch(()=>{})},[ready,project,area,generation])
 const baseRows=taskRows(state,project,area,Object.entries(remote).flatMap(([name,value])=>remoteRows(name,value,project))).filter(r=>area==='data'?(kind==='all'||kind==='training'?(kind==='all'||r.kind==='upload'||r.format==='alpaca-sft-v1'):r.kind==='benchmark'||['freeze-benchmark','benchmark-archive-retry'].includes(r.operation)||r.format==='benchmark-cases-v1'):area==='models'?(kind==='all'||kind==='versions'&&r.kind==='model'||kind==='services'&&['deployment','stop-deployment'].includes(r.operation)||kind==='imports'&&['model-import','model-download'].includes(r.operation)):true)
 const trainingJobs=area==='training'?baseRows:taskRows(state,project,'training',remoteRows('list_training_jobs',cached({catalogs:[...catalogs,...state.catalogs??[]]},'list_training_jobs',project)??{},project))
 const trainingOutputs=useTrainingOutputs(workspaceId,project,trainingJobs,read.current,generation)
 const rows=baseRows.map(r=>{const output=r.kind==='training'&&trainingOutputs.find(o=>o.remoteId===r.remoteId&&o.projectId===r.projectId);return output&&!r.outputModelId?{...r,outputModelId:output.outputModelId,outputState:output.outputState}:r})
 const identityState={...state,trainingOutputs,catalogs:[...catalogs,...state.catalogs??[]]}
 const current=rows.find(r=>r.key===selected),visible=rows.filter(r=>(filter==='all'||filter==='running'&&activeStates.has(r.phase)||filter==='done'&&['ready','succeeded','completed','deleted','released','retired'].includes(r.phase)||filter==='attention'&&['failed','unknown','rejected','blocked'].includes(r.phase))&&(!search||`${r.name??''} ${r.id} ${r.datasetName??''} ${trainingOutputId(r)??''}`.toLowerCase().includes(search.toLowerCase())))
 const formState={...identityState,workspaceId,evaluationOptions}
 async function loadEvaluationOptions(name:string,append=false,flow=workflow){
  if(!project&&name!=='list_base_models')return
  const identity=epoch.current,request=(optionRequests.current[name]??0)+1;optionRequests.current[name]=request
  const previous=name==='list_base_models'?catalogRef.current.find(c=>c.query===name&&c.args?.availability===(flow==='training'?'prepared':'deployable'))?.value:cached({catalogs:catalogRef.current},name,project),page=append?previous?.next_page:1
  if(append&&(page===null||page===undefined))return
  setEvaluationOptions(old=>({...old,[name]:'loading'}))
  try{
   const paged=['list_base_models','list_project_models','list_datasets','list_deployments','list_project_benchmarks','list_model_imports','read_model_quota'].includes(name)
   const args=name==='list_base_models'?{page,availability:flow==='training'?'prepared':'deployable'}:{projectId:project,...(paged?{page}:{})}
   const value=await read.current(name,args)
   if(!live.current||identity!==epoch.current||optionRequests.current[name]!==request)return
   if(value.next_page!==null&&value.next_page!==undefined&&(!Number.isSafeInteger(value.next_page)||value.next_page<=page))throw Error('PAGINATION_INVALID')
   setCatalogs(old=>{const latest=name==='list_base_models'?old.find(c=>c.query===name&&c.args?.availability===args.availability)?.value:cached({catalogs:old},name,project),items=append?[...(latest?.items??[]),...(value.items??[])]:value.items??[];return [{query:name,args,value:{...value,items},observedAt:new Date().toISOString()},...old.filter(c=>c.query!==name||(name==='list_base_models'?c.args?.availability!==args.availability:c.args?.projectId!==project))]})
   setEvaluationOptions(old=>({...old,[name]:'ready'}))
  }catch{if(live.current&&identity===epoch.current&&optionRequests.current[name]===request)setEvaluationOptions(old=>({...old,[name]:'unavailable'}))}
 }
 async function open(flow:string,initial?:Row){
  if(w.busy)return;setError('');const spec=workflows[flow];if(!spec){setError('操作暂不可用。');return}
  const remembered=formMemo.current[flow]
  const args=initial??(remembered?{...remembered,...(flow==='training'?{action:'start'}:{})}:flow==='training'?{action:'start',projectId:project}:flow==='benchmark'?{inputFormat:'alpaca-sft-v1'}:flow==='upload'?{projectId:project,purpose:'training'}:flow==='trainRequest'?{}:{request:{operation:spec.operation,...(project?{projectId:project}:{}),...(flow==='deployment'?{ttlSec:1800}:{})}})
  if(spec.operation==='project-create'&&args.request)delete args.request.projectId
  if(spec.tool==='posttrain_cloud_prepare')args.newAttempt=true
  if(!await w.start(spec.tool,spec.operation,args))return
  setWorkflow(flow)
  if(flow==='evaluation'){await Promise.allSettled([...['list_deployments','list_project_benchmarks'].map(name=>loadEvaluationOptions(name,false,flow)),query('read_capacity',{projectId:project})]);return}
  try{await Promise.all((prerequisites[flow]??[]).map(name=>loadEvaluationOptions(name,false,flow)))}catch{if(live.current)setError('选项暂不可用，请刷新后重试。')}
 }

 function close(){if(workflow&&w.tool===workflows[workflow].tool)formMemo.current[workflow]=JSON.parse(JSON.stringify(w.args));setWorkflow(undefined)}
 async function resumeRun(runId:string){const summary=(state.tasks??[]).find((task:Row)=>task.run?.runId===runId);if(!summary)return;const snapshot=unwrap(await ctx.profile.services.query('posttrain.console.read',{workspaceId,taskId:summary.id})),task=snapshot?.controls?.selectedTask;if(task&&await w.loadTask(task))setWorkflow(Object.keys(workflows).find(key=>workflows[key].tool===task.tool&&(!workflows[key].operation||workflows[key].operation===task.args?.request?.operation))??'training')}
 const action=(label:string,fn:()=>void,primary=false,disabled=false)=>h('button',{type:'button',className:`pt-task-btn${primary?' is-primary':''}`,disabled:disabled||w.busy,onClick:fn},t(label))
 async function more(name:string){const prev=remote[name];const next=prev?.next_page??prev?.nextOffset;if(next===undefined||next===null)return;setLoading(true);const identity=epoch.current;try{const value=await query(name,{projectId:project,...(name==='list_evaluations'?{offset:next}:{page:next})});if(identity===epoch.current)setRemote(old=>({...old,[name]:{...value,items:[...(old[name]?.items??[]),...(value.items??[])]}}))}catch{setError('下一页读取失败，请重试。')}finally{setLoading(false)}}
 const recordName=(r:Row)=>r.name&&r.name!==r.operation?r.name:t(r.operation==='deployment'?'模型服务':r.operation==='evaluation'?'模型评测':r.operation==='benchmark-archive-retry'?'重试题集归档':r.operation==='freeze-benchmark'?'云端题集':r.kind==='benchmark'?'本地题集':r.kind==='upload'?'上传训练数据':r.kind==='training'?'模型训练':r.operation==='stop-deployment'?'停止服务请求':'模型资产')
 const nav=(next:Area)=>{if(workflow&&w.tool===workflows[workflow].tool)formMemo.current[workflow]=JSON.parse(JSON.stringify(w.args));setWorkflow(undefined);setArea(next);setRemote({});setSelected(undefined);setKind('all');setFilter('all');setSearch('')}
 return h('div',{className:'pt-task-center'},h('nav',{'aria-label':t('后训练功能分区'),className:'pt-task-nav'},...areas.map(a=>h('button',{key:a.id,type:'button','aria-current':area===a.id?'page':undefined,onClick:()=>nav(a.id)},h(Icon,{name:a.icon,size:18}),t(a.label)))),
 h('div',{className:'pt-task-project'},h('label',null,t('所属项目'),h('select',{'aria-label':t('所属项目'),value:project,disabled:w.busy,onChange:(e:any)=>{if(e.target.value===project)return;epoch.current++;setProject(e.target.value);setSelected(undefined);setRemote({});setCatalogs([]);setEvaluationOptions({});formMemo.current={};setWorkflow(undefined)}},h('option',{value:''},t('请选择')), ...projects.map(p=>h('option',{key:p.projectId,value:p.projectId},p.name)))),action('刷新数据',()=>{setGeneration(n=>n+1);refresh()}),loading?h('span',{role:'status'},t('正在读取任务…')):null),
 (!workflow||w.nativeApproval)&&w.message?h('p',{role:'status',className:'pt-task-notice'},w.message):null,
 error?h('p',{role:'status',className:'pt-task-notice is-warning'},t(error)):null,
 ...(state.pending??[]).filter((p:Row)=>w.catalog.find((q:Row)=>q.name===p.tool)?.approval).map((p:Row)=>h('div',{key:p.operationId,className:'pt-task-notice'},t('有一项操作等待审批或结果核对'),action('继续核对原审批',()=>void w.resume(p)))),
 area==='management'?h(ProjectManagement,{ctx,workspaceId,projectId:project,query,open,t,w,records:state.refs?.cloud??[],resume:resumeRun}):area==='experiments'?h(ExperimentPanel,{ctx,workspaceId,projectId:project,query,open,t}):current?h(TaskDetail,{key:current.key,ctx,row:current,workspaceId,readQuery:query,theme,t,onBack:()=>setSelected(undefined),onRefresh:()=>{refresh();setGeneration(n=>n+1)},onResume:async()=>{const summary=(state.tasks??[]).find((task:Row)=>task.run?.runId===current.runId);const snapshot=summary?unwrap(await ctx.profile.services.query('posttrain.console.read',{workspaceId,taskId:summary.id})):null;const task=snapshot?.controls?.selectedTask;if(task&&await w.loadTask(task))setWorkflow(task.tool==='posttrain_training_prepare'?'trainRequest':Object.keys(workflows).find(key=>workflows[key].tool===task.tool&&(!workflows[key].operation||workflows[key].operation===task.args?.request?.operation))??'training')},onAction:(flow:string,args?:Row)=>void open(flow,args),onRecordAction:(name:string,input:Row)=>void w.recordAction(name,input,current.runId),busy:w.busy,recordName}):h('div',null,
 h('header',{className:'pt-task-heading'},h('div',null,h('h2',null,t(area==='training'?'训练任务':area==='data'?'数据与题集':area==='models'?'模型与服务':'评测任务')),h('p',null,t('任务与资产按项目管理，点击记录查看详情。'))),action(area==='training'?'新建训练':area==='data'?'上传数据':area==='models'?'部署模型':'新建评测',()=>void open(area==='training'?'training':area==='data'?'upload':area==='models'?'deployment':'evaluation'),true,!project)),
 h('div',{className:'pt-task-subnav'},...(area==='data'?[['all','全部'],['training','训练数据'],['benchmark','评测题集']]:area==='models'?[['all','全部'],['versions','模型版本'],['services','推理服务'],['imports','导入与下载']]:[]).map(([id,label])=>h('button',{key:id,type:'button','aria-pressed':kind===id,onClick:()=>setKind(id)},t(label))),area==='data'?h('div',{className:'pt-task-actions'},action('导入评测题集',()=>void open('benchmark')),action('登记云端题集',()=>void open('freeze')),action('从网址导入题集',()=>void open('freeze',{request:{operation:'freeze-benchmark',projectId:project,sourceFormat:'benchmark-cases-v1'}}))):area==='models'?h('div',{className:'pt-task-actions'},action('导入平台基模',()=>void open('import')),action('从地址下载',()=>void open('download')),action('申请评测资源',()=>void open('resources'))):null),
 h('section',{className:'pt-task-list','aria-label':t('任务与资产列表')},h('div',{className:'pt-task-filters'},h('div',{className:'pt-task-segments'},...[['all','全部'],['running','进行中'],['done','已完成或就绪'],['attention','需处理']].map(([id,label])=>h('button',{key:id,type:'button','aria-pressed':filter===id,onClick:()=>setFilter(id)},t(label)))),h('input',{type:'search',value:search,placeholder:t('搜索名称或标识'),'aria-label':t('搜索任务'),onChange:(e:any)=>setSearch(e.target.value)})),
 visible.length?h('div',{className:'pt-task-table-scroll'},h('table',null,h('thead',null,h('tr',null,...['名称','状态',area==='training'?'训练数据与输出版本':'数据或模型版本','更新时间','操作'].map(k=>h('th',{key:k,scope:'col'},t(k))))),h('tbody',null,...visible.map(r=>h('tr',{key:r.key,'data-training-output-id':trainingOutputId(r)},h('td',null,h('button',{type:'button',className:'pt-task-name',onClick:()=>setSelected(r.key)},recordName(r)),h('small',{title:r.remoteId??r.id},r.kind==='training'?t('任务 ID · {id}',{id:String(r.remoteId??r.id).slice(0,8)}):r.datasetName??r.format??r.remoteId??r.id)),h('td',null,h('span',{className:`pt-task-status is-${r.phase}`},t(statusLabel(r.phase??'unknown')))),h('td',null,r.kind==='training'?h('div',{className:'pt-training-output'},h('span',null,r.datasetName??'—'),trainingOutputId(r)?h('details',null,h('summary',null,t('输出版本'), ' · ',h('code',null,modelShortId(trainingOutputId(r)!,identityState,project))),h('code',{className:'pt-full-output-id'},trainingOutputId(r))):h('small',null,t(r.outputState==='loading'?'正在读取输出版本…':r.outputState==='unavailable'?'输出版本读取失败，可刷新重试':'尚未取得输出版本'))):r.caseCount?t(r.kind==='benchmark'?'{count} 道题 · 本地不可变快照':'{count} 道题 · 云端题集',{count:r.caseCount}):r.samples!==undefined?`${displayValue(r.samples)}`:r.datasetName??r.modelVersionId??'—'),h('td',null,r.observedAt||r.updatedAt||r.createdAt?new Date(r.observedAt??r.updatedAt??r.createdAt).toLocaleString(ctx.locale.getSnapshot()):'—'),h('td',null,h('button',{type:'button',className:'pt-task-link',onClick:()=>setSelected(r.key)},t('查看详情')),trainingOutputId(r)?h('button',{type:'button',className:'pt-task-link',disabled:w.busy,onClick:()=>void open('deployment',{request:{operation:'deployment',projectId:project,modelVersionId:trainingOutputId(r),ttlSec:1800}})},t('部署此版本')):null)))))):h('div',{className:'pt-task-empty',role:'status'},h(Icon,{name:areas.find(a=>a.id===area)!.icon,size:48}),h('h3',null,t(loading?'正在读取任务…':project?'还没有匹配的任务或资产':'选择项目以查看任务')),h('p',null,t('新建操作与已有任务分别管理，普通输入不会自动保存。'))),
 h('footer',{className:'pt-task-pagination'},h('span',null,t('已加载 {count} 项',{count:rows.length})),h('div',{className:'pt-task-actions'},...Object.entries(remote).filter(([,v])=>v.next_page!==undefined&&v.next_page!==null||v.nextOffset!==undefined&&v.nextOffset!==null).map(([name])=>h('button',{key:name,type:'button',className:'pt-task-btn',disabled:loading,onClick:()=>void more(name)},t('加载更多'))))))),
 workflow?h(OperationForm,{ctx,w,state:formState,workflow,onOptions:(name:string,append=false)=>void loadEvaluationOptions(name,append),onClose:close,onViewRun:(id:string)=>{const found=requestedRun(state,project,id);if(found){setWorkflow(undefined);setArea(found.area);setRemote({});setKind('all');setFilter('all');setSearch('');setSelected(found.row.key)}else{refresh();setError('请求详情正在同步，请稍后重试。')}}}):null)
}

function TaskDetail({ctx,row,workspaceId,readQuery,theme,t,onBack,onRefresh,onResume,onAction,onRecordAction,busy,recordName}:any){
 const [windowMinutes,setWindowMinutes]=useState(60),[stepSeconds,setStepSeconds]=useState(60),[metricFilter,setMetricFilter]=useState('')
 const [tab,setTab]=useState('overview'),[evidence,setEvidence]=useState<Row>(),[extra,setExtra]=useState<Row>(),[failed,setFailed]=useState(false),[offset,setOffset]=useState(0),[caseFilter,setCaseFilter]=useState('all'),[round,setRound]=useState(''),[attempt,setAttempt]=useState(''),[reload,setReload]=useState(0)
 const read=useRef(readQuery);read.current=readQuery
 const history=useRef(new Map<string,Row>()),lastObservation=useRef<Row>()
 const gpuCache=useRef(new Map<string,{budget:GpuBudget;snapshot:GpuSnapshot}>()),[gpuSnapshot,setGpuSnapshot]=useState<{key:string;state:GpuSnapshot}>(),[gpuReload,setGpuReload]=useState(0)
 useEffect(()=>{
  let live=true,timer:ReturnType<typeof setTimeout>,logsPending=false,nativePending=false,trainingPolling=false
  const trainingTimers=new Set<ReturnType<typeof setTimeout>>()
  setExtra(undefined);setFailed(false)
  // A slow optional log read must not hold back state, counters or Trainer samples.
  const enrichLogs=(target:Row)=>{
   if(logsPending)return;logsPending=true
   void read.current('read_training_logs',{projectId:target.projectId,jobId:target.id,...(target.round?{round_id:target.round}:{})}).then((logs:Row)=>{
    if(!live)return
    if(tab==='logs')setExtra(logs)
    const latest=lastObservation.current;if(!latest||trainingStreamKey(latest)!==target.key)return
    const merged=mergeTrainingObservation(latest,latest,logs);lastObservation.current=merged;history.current.set(target.key,merged)
    setEvidence(previous=>previous?{...previous,observation:merged}:previous)
   }).catch(()=>{if(live&&tab==='logs')setExtra({unavailable:true})}).finally(()=>{logsPending=false})
  }
  // Each source has its own cadence: a slow Trainer read cannot stall fresh aggregate progress (or vice versa).
  const watchTraining=(initial:Row,id:string,projectId:string)=>{
   trainingPolling=true
   let aggregate:Row|undefined,observed:Row|undefined
   const failures=new Set<string>(),finalReads={aggregate:0,trainer:0}
   const schedule=(source:'aggregate'|'trainer',delay:number)=>{const handle=setTimeout(()=>{trainingTimers.delete(handle);void poll(source)},delay);trainingTimers.add(handle)}
   const poll=async(source:'aggregate'|'trainer')=>{
    if(!live)return
    if(document.hidden){schedule(source,2000);return}
    const started=Date.now(),startedStream=observed?trainingStreamKey(observed):undefined
    try{
     const value=await read.current(source==='aggregate'?'read_workload_observation':'read_training_observations',source==='aggregate'?{projectId,kind:'training',workloadId:id}:{projectId,jobId:id,...(round?{round_id:round}:{})})
     if(!live)return
     if(source==='aggregate'){if(startedStream&&observed&&startedStream!==trainingStreamKey(observed))return;aggregate=value}
     else {if(observed&&trainingStreamKey(observed)!==trainingStreamKey(value))aggregate=undefined;observed=value}
     failures.delete(source)
     const retained=lastObservation.current&&(!round||lastObservation.current.round_id===round)?lastObservation.current:initial.observation
     const incoming={id,...(observed??retained??{}),aggregateCurrent:!round&&!attempt,aggregate:aggregate},key=trainingStreamKey(incoming)
     const observation=mergeTrainingObservation(history.current.get(key)??retained,incoming)
     lastObservation.current=observation;history.current.set(key,observation);if(history.current.size>8)history.current.delete(history.current.keys().next().value!)
     setEvidence({...initial,observation,phase:incoming.aggregate?.state??incoming.state??initial.phase,receivedAt:new Date().toISOString()});setFailed(false)
     enrichLogs({id,projectId,key,round:incoming.round_id??round})
    }catch{if(live){failures.add(source);setFailed(failures.size===2)}}finally{
     if(live){
      const phase=aggregate?.state??observed?.state??initial.phase,terminal=aggregate?.terminal===true||!activeStates.has(phase)
      // The final aggregate Loss can precede the full Trainer window; allow bounded follow-up reads.
      const needsFinal=terminal&&!observed?.trainer_summary?.trend?.length&&finalReads[source]++<3
      if(!terminal||needsFinal||pendingEvidence(aggregate)){const interval=pollDelay(source==='aggregate'?aggregate:observed);schedule(source,Math.max(0,interval-(Date.now()-started)))}
     }
    }
   }
   void poll('aggregate');void poll('trainer')
  }
  const watchEvaluation=(initial:Row,id:string,projectId:string)=>{
   trainingPolling=true
   let aggregate:Row|undefined,detail:Row|undefined
   const failures=new Set<string>(),finalReads={aggregate:0,detail:0}
   const poll=async(source:'aggregate'|'detail')=>{
    if(!live)return
    if(document.hidden){schedule(source,2000);return}
    try{
     const value=await read.current(source==='aggregate'?'read_workload_observation':'read_evaluation',source==='aggregate'?{projectId,kind:'evaluation',workloadId:id}:{projectId,cloudJobId:id})
     if(!live)return
     if(source==='aggregate')aggregate=value;else detail=value
     failures.delete(source)
     const observation={...initial.observation,...detail,aggregate,evaluationState:['completed','failed','cancelled','canceled'].includes(detail?.state)?detail!.state:aggregate?.terminal?aggregate.state:detail?.state??aggregate?.state,evaluationObservedAt:value.observedAt??new Date().toISOString()}
     setEvidence({...initial,observation,receivedAt:new Date().toISOString()});setFailed(false)
    }catch{if(live){failures.add(source);setFailed(failures.size===2)}}finally{
     if(live){const terminal=aggregate?.terminal===true||detail&&['completed','failed','cancelled','canceled'].includes(detail.state)
      if(!terminal||source==='detail'&&!['completed','failed','cancelled','canceled'].includes(detail?.state)&&finalReads.detail++<3||pendingEvidence(aggregate))schedule(source,pollDelay(source==='aggregate'?aggregate:detail))}
    }
   }
   const schedule=(source:'aggregate'|'detail',delay:number)=>{const handle=setTimeout(()=>{trainingTimers.delete(handle);void poll(source)},delay);trainingTimers.add(handle)}
   void poll('aggregate');void poll('detail')
  }
  const load=async()=>{
   if(!live)return
   if(document.hidden){timer=setTimeout(load,2000);return}
   let data:Row|undefined
   try{
    if(row.local){const raw=unwrap(await ctx.profile.services.query('posttrain.console.read',{workspaceId,runId:row.runId}));data=raw.controls?.detail;if(!data)throw Error('RECORD_UNAVAILABLE')}
    else data={...row,configuration:{projectId:row.projectId,projectName:row.projectName,modelName:row.model_name??row.modelName,datasetName:row.datasetName,modelVersionId:row.modelVersionId},observation:row}
    const id=data!.remoteId??row.remoteId,projectId=data!.projectId??row.projectId,kind=row.kind==='training'?'training':row.operation==='deployment'?'deployment':row.operation==='evaluation'?'evaluation':undefined
    if(id&&projectId&&kind){
     if(kind==='evaluation'&&tab==='overview'){watchEvaluation(data!,id,projectId);return}
     if(kind==='training'){
      watchTraining(data!,id,projectId);return
     }else{
      const aggregate=await read.current('read_workload_observation',{projectId,kind,workloadId:id});data!.observation={...data!.observation,aggregate};if(live)setEvidence({...data!,receivedAt:new Date().toISOString()})
      if(tab==='overview'){const value=await read.current(kind==='evaluation'?'read_evaluation':'read_deployment',{projectId,...(kind==='evaluation'?{cloudJobId:id}:{deploymentId:id})});data!.observation={...data!.observation,...value}}
      if(tab==='logs'){const value=await read.current(kind==='deployment'?'read_deployment_logs':'read_evaluation_logs',{projectId,...(kind==='deployment'?{deploymentId:id,offset,limit:50}:{cloudJobId:id,offset,limit:50})});if(live)setExtra(value)}
     }
     // Auxiliary panels cannot discard a successful state/progress observation.
     if(tab==='monitor'&&kind==='deployment'){try{const now=new Date(),value=await read.current('read_deployment_metrics',{projectId,deploymentId:id,stepSeconds,from:new Date(now.getTime()-windowMinutes*60000).toISOString(),to:now.toISOString(),...(metricFilter?{metric:[metricFilter]}:{})});if(live)setExtra(value)}catch{if(live)setExtra({unavailable:true})}}
      if(kind==='evaluation'&&!nativePending){nativePending=true;void read.current('read_evaluation_observations',{projectId,cloudJobId:id}).then((native:Row)=>{if(live){setEvidence(previous=>previous?{...previous,observation:{...previous.observation,...native}}:previous);if(tab==='monitor')setExtra(native)}}).catch(()=>{if(live&&tab==='monitor')setExtra({unavailable:true})}).finally(()=>{nativePending=false})}
     if(tab==='cases'){const value=await read.current('read_evaluation_cases',{projectId,cloudJobId:id,offset,limit:20});if(live)setExtra(value)}
    }else if(data!.benchmarkImportId&&projectId){const value=await read.current('read_benchmark_import',{projectId,importId:data!.benchmarkImportId});data!.observation=value;data!.phase=row.operation==='benchmark-archive-retry'?(value.archive.state==='archived'?'succeeded':value.archive.state==='failed'?'failed':'running'):value.state}
    else if(id&&projectId&&['model-import','model-download'].includes(row.operation)){data!.observation=await read.current('read_model_import',{projectId,importId:id})}
    if(live){data!.receivedAt=new Date().toISOString();setEvidence(data);setFailed(false)}
   }catch{if(live)setFailed(true)}finally{
    if(live&&!trainingPolling&&!row.retired&&!data?.retired){const aggregate=data?.observation?.aggregate,phase=aggregate?.state??data?.phase??row.phase
     if(activeStates.has(phase)&&aggregate?.terminal!==true||archivePending(data?.observation)||pendingEvidence(aggregate)||pendingEvidence(data?.observation))timer=setTimeout(load,pollDelay(aggregate??data?.observation))
    }
   }
  }
  void load();return()=>{live=false;clearTimeout(timer);for(const handle of trainingTimers)clearTimeout(handle)}
 },[row.key,row.phase,workspaceId,tab,offset,round,attempt,reload,windowMinutes,stepSeconds,metricFilter])
 const detail=evidence??row,observation=detail.observation??{},aggregate=observation.aggregate??{},progress=observedProgress(detail),phase=observation.evaluationState??aggregate.state??detail.phase,lastAt=observation.evaluationObservedAt??aggregate.observedAt??observation.observed_at??detail.observedAt??row.observedAt??detail.receivedAt,stale=failed||!!lastAt&&Date.now()-Date.parse(lastAt)>120000&&activeStates.has(phase),reason=aggregate.reason??observation.reason,trainer=observation.trainer_summary??{}
 const terminal=aggregate.terminal===true||['succeeded','completed','failed','cancelled','canceled'].includes(phase),gpuJob=detail.remoteId??row.remoteId,gpuProject=detail.projectId??row.projectId,gpuKey=JSON.stringify([gpuProject,gpuJob,round,attempt]),gpuEnabled=row.kind==='training'&&tab==='monitor'&&!!gpuJob&&!!gpuProject
 useEffect(()=>{
  if(!gpuEnabled)return
  let entry=gpuCache.current.get(gpuKey);if(!entry){entry={budget:{reads:0},snapshot:{loading:false,retrying:false,exhausted:false}};gpuCache.current.set(gpuKey,entry);if(gpuCache.current.size>8)gpuCache.current.delete(gpuCache.current.keys().next().value!)}
  const current=entry
  return monitorTrainingGpu({terminal,budget:current.budget,initial:current.snapshot.value,request:()=>read.current('read_training_gpu_metrics',{projectId:gpuProject,jobId:gpuJob,...(round?{round_id:round}:{}),...(attempt?{attempt_id:attempt}:{})}),publish:state=>{current.snapshot=state;setGpuSnapshot({key:gpuKey,state})}})
 },[gpuEnabled,gpuKey,terminal,gpuReload])
 const gpuState=gpuSnapshot?.key===gpuKey?gpuSnapshot.state:undefined
 const refreshGpu=()=>{const entry=gpuCache.current.get(gpuKey);if(entry)entry.budget={reads:0};setGpuReload(n=>n+1)}
 const deliveryWaiting=reason?.code==='model_registration_unconfirmed'&&reason.category==='waiting'&&reason.retryAction==='poll'&&!terminal
 const waitingCopy=!evidence?'正在读取训练观测…':deliveryWaiting?'训练已结束，正在等待平台登记模型版本。':phase==='unknown'?'提交结果待核对；请保留原请求，不要重复创建任务。':(aggregate.terminal===true||['succeeded','failed','cancelled','canceled'].includes(phase))&&!trainer.trend?.length?'任务已结束，平台尚未返回训练采样。':phase==='pending'||progress.phase==='checking_data'?'平台正在检查数据或等待调度，尚未产生训练步数。':progress.phase==='preparing_model'?'正在准备模型与训练环境，等待训练器上报。':progress.phase==='delivering'?'训练步数已完成，正在交付模型；任务尚未完成。':'等待平台上报新的训练步数和 Loss 采样。'
 const progressCopy=progress.completed!==undefined&&progress.total!==undefined?`${displayValue(progress.completed)} / ${displayValue(progress.total)} ${progress.unit==='steps'?t('步'):progress.unit==='cases'?t('题'):progress.unit==='bytes'?'B':''}${row.kind==='training'&&progress.phase==='delivering'?' · '+t('模型交付中'):''}`:t(row.kind==='training'?waitingCopy:'正在等待平台进度上报。')
 const button=(text:string,fn:()=>void,primary=false)=>h('button',{type:'button',className:`pt-task-btn${primary?' is-primary':''}`,disabled:busy,onClick:fn},t(text))
 const field=(name:string,value:any)=>h('div',{key:name},h('dt',null,t(({modelName:'基础模型',datasetName:'训练数据集',projectName:'所属项目',goal:'业务目标',successCriteria:'验收条件',recipeId:'训练配方',framework:'推理框架',site:'站点',resourceProfile:'资源规格',contextLength:'上下文长度',ttlSec:'保留时间（秒）',caseLimit:'评测范围',size:'文件字节数',format:'数据格式'} as Row)[name]??name)),h('dd',null,typeof value==='string'&&['产物状态','资源收尾'].includes(name)?t(value==='platform-managed-unconfirmed'?'平台托管，回收待确认':statusLabel(value)):displayValue(value)))
 const tabs=row.kind==='training'?[['overview','概览'],['monitor','训练监控'],['logs','日志']]:row.operation==='deployment'?[['overview','概览'],['monitor','资源监控'],['logs','日志']]:row.operation==='evaluation'?[['overview','概览'],['cases','逐题结果'],['logs','日志']]:[['overview','概览']]
 const selectedCases=(extra?.items??[]).filter((r:Row)=>caseFilter==='all'||r.verdict===caseFilter)
 const summary=observation.summaryMetrics??{},partial=observation.partialMetrics,lifetime=deploymentLifetime(observation),resultVersion=detail.result?.versionId??detail.result?.platform?.model_version_id??trainingOutputId(row)
 return h('section',{className:'pt-task-detail'},h('button',{type:'button',className:'pt-task-back',onClick:onBack},h(Icon,{name:'arrow-left',size:16}),t('返回列表')),h('header',{className:'pt-task-heading'},h('div',null,h('h2',null,recordName(row)),h('p',null,h('span',{className:`pt-task-status is-${phase}`},t(deliveryWaiting?'等待模型登记':statusLabel(phase))),h('span',null,lastAt?new Date(lastAt).toLocaleString(ctx.locale.getSnapshot()):t('尚未取得观测')))),h('div',{className:'pt-task-actions'},row.kind==='model'?button('退役版本',()=>onAction('model-release',{request:{operation:'model-release',projectId:row.projectId,modelVersionId:row.id}})):null,row.kind==='model'?button('下载产物',()=>onAction('artifact-sign',{request:{operation:'artifact-sign',projectId:row.projectId,modelVersionId:row.id}})):null,!row.local&&!row.retired&&row.kind==='training'&&activeStates.has(phase)?button('取消项目训练',()=>onAction('training-cancel',{request:{operation:'training-cancel',projectId:row.projectId,jobId:row.remoteId}})):null,!row.local&&!row.retired&&row.operation==='evaluation'&&activeStates.has(phase)?button('取消项目评测',()=>onAction('evaluation-cancel',{request:{operation:'evaluation-cancel',projectId:row.projectId,cloudJobId:row.remoteId}})):null,row.operation==='evaluation'&&activeStates.has(phase)?button('调整并发',()=>onAction('evaluation-scale',{request:{operation:'evaluation-scale',projectId:row.projectId,cloudJobId:row.remoteId}})):null,!row.local&&!row.retired&&row.operation==='deployment'&&['pending','accepted','queued','allocating','starting','running','preparing','failed','ready'].includes(phase)?button('停止服务',()=>onAction('stop',{request:{operation:'stop-deployment',projectId:row.projectId,deploymentId:row.remoteId}})):null,!row.local&&!row.retired&&row.operation==='deployment'&&phase==='ready'?button('试聊',()=>onAction('chat',{request:{operation:'chat',projectId:row.projectId,deploymentId:row.remoteId}})):null,row.kind==='training'&&['succeeded','completed'].includes(phase)&&resultVersion?button('部署此模型版本',()=>onAction('deployment',{request:{operation:'deployment',projectId:row.projectId,modelVersionId:resultVersion,ttlSec:1800}}),true):null,row.operation==='deployment'&&phase==='ready'?button('评测此服务',()=>onAction('evaluation',{request:{operation:'evaluation',projectId:row.projectId,...(row.local?{deploymentRunId:row.runId}:{deploymentId:row.remoteId})}}),true):null,row.kind==='upload'&&phase==='ready'&&detail.dataset?.format==='benchmark-cases-v1'?button('登记为云端题集',()=>onAction('freeze',{request:{operation:'freeze-benchmark',projectId:row.projectId,datasetVersionId:detail.dataset?.id,name:detail.name}}),true):null,button('刷新状态',()=>{onRefresh();setReload(n=>n+1)}),phase==='prepared'&&row.local&&!row.retired?button('继续确认',onResume,true):null,row.kind==='model'?button('部署',()=>onAction('deployment',{request:{operation:'deployment',projectId:row.projectId,modelVersionId:row.id}}),true):null,row.kind==='benchmark'&&row.phase==='ready'?button('登记到云端',()=>onAction('freeze',{request:{operation:'freeze-benchmark',projectId:row.projectId,localBenchmarkRunId:row.runId,name:row.name}}),true):null,row.local&&!row.retired&&phase==='unknown'&&!deliveryWaiting&&['training','cloud'].includes(row.kind)?button('核对原提交',()=>onRecordAction(row.kind==='training'?'posttrain_training_reconcile':'posttrain_cloud_execute',{runId:row.runId,specDigest:row.specDigest,...(row.kind==='training'?{platformDefaults:row.platformDefaults??true}:{reconcile:true})})):null,row.local&&!row.retired&&row.operation==='evaluation'&&['queued','running','accepted'].includes(phase)?button('取消评测',()=>onRecordAction('posttrain_cloud_cancel',{runId:row.runId,specDigest:row.specDigest})):null,row.local&&!row.retired&&['unknown','accepted','queued','running','uploading','verifying','starting'].includes(phase)?button('核对任务',()=>onRecordAction(['training','upload'].includes(row.kind)?'posttrain_execution_status':'posttrain_cloud_status',{runId:row.runId})):null,row.local&&!row.retired&&row.kind==='training'&&['accepted','queued','running'].includes(phase)?button('取消任务',()=>onRecordAction('posttrain_training_cancel',{runId:row.runId,specDigest:row.specDigest,platformDefaults:row.platformDefaults??true})):null,row.local&&!row.retired&&row.operation==='deployment'&&['pending','accepted','queued','allocating','ready','running','starting','preparing','failed'].includes(phase)?button('停止服务',()=>onAction('stop',{request:{operation:'stop-deployment',projectId:row.projectId,deploymentRunId:row.runId}})):null,row.local&&!row.retired&&row.operation==='lease-acquire'&&phase==='active'?button('释放资源',()=>onAction('release',{request:{operation:'lease-release',projectId:row.projectId,leaseRunId:row.runId}})):null,row.local&&!row.retired&&row.operation==='deployment'&&phase==='ready'?button('试聊',()=>onAction('chat',{request:{operation:'chat',projectId:row.projectId,deploymentRunId:row.runId}})):null)),
 row.retired?h('p',{role:'status',className:'pt-task-notice'},t('旧能力已停用，仅展示保存的历史记录；不再执行或轮询旧接口。')):null,
 failed?h('p',{role:'status',className:'pt-task-notice is-warning'},t('最新观测暂不可用；保留上次数据，请重试。')):null,
 h('nav',{'aria-label':t('任务详情'),className:'pt-task-detail-tabs'},...tabs.map(([id,label])=>h('button',{key:id,type:'button','aria-current':tab===id?'page':undefined,onClick:()=>{setTab(id);setOffset(0)}},t(label)))),
 h(PhaseStream,{active:heartbeatActive(phase,progress.phase)&&!stale&&!!lastAt,percent:progress.percent,label:t(deliveryWaiting?'等待模型登记':statusLabel(progress.phase??phase)),caption:progressCopy,qualifier:row.kind==='training'?t('训练步数'):row.operation==='deployment'?t('权重准备（不代表服务就绪）'):undefined,tone:!deliveryWaiting&&['failed','unknown','rejected'].includes(phase)?'warning':'normal',theme}),
 detail.errorEvidence||reason||observation.traceId||observation.requestTrace||observation.shards?h(Diagnostics,{key:row.key,observation:{...observation,reason:reason??detail.errorEvidence,traceId:observation.traceId??detail.errorEvidence?.traceId,requestTrace:observation.requestTrace??detail.errorEvidence?.requestTrace},query:readQuery,projectId:row.projectId,t}):null,
 row.operation==='deployment'&&lifetime.remaining!==null&&activeStates.has(phase)?h('p',{role:lifetime.atRisk?'alert':'status',className:`pt-task-notice${lifetime.atRisk?' is-warning':''}`},t(lifetime.atRisk?'预计排队时间已超过剩余有效期；此请求可能在就绪前到期。请等待原请求结束后调整保留时间。':'服务有效期包含排队与启动时间。'), ' ',t('剩余 {seconds} 秒',{seconds:lifetime.remaining})):null,
 tab==='overview'?h('div',null,detail.benchmarkImportId?h(BenchmarkImportPanel,{observation,projectId:row.projectId,importId:detail.benchmarkImportId,onAction,t}):null,row.kind==='model'?h(ModelResult,{projectId:row.projectId,modelVersionId:row.id,query:readQuery,t}):null,
 row.kind==='training'?h('div',{className:'pt-task-metrics'},metric(t('训练步数'),progress.completed),metric(t('总步数'),progress.total),metric('Loss',trainer.last_loss),metric('Epoch',trainer.epoch)):row.operation==='evaluation'?h('div',null,partial?h('p',{className:'pt-task-notice is-warning'},t('当前为部分结果，不能作为最终评测结论。')):null,h('p',{className:'pt-observation-note'},t('运行中的题数来自平台已核验的 Runner 进度，部分得分不代表最终结论。')),h('div',{className:'pt-task-metrics'},metric(t('已完成题数'),progress.completed),metric(t('总题数'),progress.total),...Object.entries(partial?.summaryMetrics??summary).map(([k,v])=>metric(k,v)))):row.kind==='upload'?h('div',{className:'pt-task-metrics'},metric(t('已上传字节'),detail.transferredBytes),metric(t('文件字节数'),detail.size),metric(t('数据条数'),detail.dataset?.samples)):null,
 row.kind==='training'&&resultVersion?h('section',{className:'pt-task-card'},h('h3',null,t('训练结果')),h('p',null,t('输出模型版本'), ' · ',resultVersion)):null,
 row.kind==='training'?h(TrainingOverview,{observation,terminal,receivedAt:detail.receivedAt,t,locale:ctx.locale.getSnapshot()}):null,
 h('div',{className:'pt-task-detail-grid'},row.kind==='training'?h(SampleChart,{title:t('Loss 趋势'),points:(trainer.trend??[]).map((p:Row)=>({x:p.step,y:p.loss})),unit:'Loss',t,live:activeStates.has(phase)&&!stale,emptyCopy:t(waitingCopy),sampleAt:trainer.log_updated_at,retained:observation.samples_retained,complete:terminal}):row.kind==='upload'||row.operation==='deployment'||['model-import','model-download'].includes(row.operation)?h('section',{className:'pt-task-card'},h('h3',null,t(row.kind==='upload'?'上传与校验':'资源准备')),h('dl',null,...Object.entries(observation.weightPreparation??observation.progress??detail.dataset??{}).filter(([,v])=>v===null||['string','number','boolean'].includes(typeof v)).slice(0,12).map(([k,v])=>field(k,v))),observation.queue?h('dl',null,field('排队位置',observation.queue.position),field('预计等待秒数',observation.queue.estimatedWaitSeconds)):null):null,
 h('section',{className:'pt-task-card'},h('h3',null,t('配置与版本')),h('dl',null,...Object.entries(detail.configuration??{}).filter(([k,v])=>!['projectId','modelId','datasetId'].includes(k)&&(v===null||['string','number','boolean'].includes(typeof v))).slice(0,16).map(([k,v])=>field(k,v)),detail.caseCount?field('题数',detail.caseCount):null,detail.artifactsState?field('产物状态',detail.artifactsState):null,detail.result?.versionId?field('模型版本',detail.result.versionId):null,detail.resourceClosure?field('资源收尾',detail.resourceClosure):null))),
 row.kind==='training'&&phase==='succeeded'?h('details',null,h('summary',null,t('查看训练产物')),h(Artifacts,{projectId:row.projectId,jobId:row.remoteId,phase,query:readQuery,onAction,t})):null,
 h(ReceiptReveal,{key:observation.receiptRef??'none',ctx,workspaceId,receipt:observation,t}),row.operation==='stop-deployment'||row.operation==='lease-release'?h(ReleaseEvidence,{observation,t}):null,row.kind==='training'?h(TrainingReceipt,{configuration:detail.configuration,result:detail.result,observation,t,locale:ctx.locale.getSnapshot()}):h('details',null,h('summary',null,t('完整配置与结果回执')),h(Facts,{value:{configuration:detail.configuration,result:detail.result,observation},t})),
 detail.lastError?h('p',{role:'status',className:'pt-task-notice is-warning'},detail.lastError):null):tab==='monitor'?h('div',null,row.kind==='training'?h('div',{className:'pt-task-observation-select'},h('label',null,t('训练轮次'),h('select',{value:round,onChange:(e:any)=>setRound(e.target.value)},h('option',{value:''},t('最新轮次')),...(observation.rounds??[]).map((r:Row)=>h('option',{key:r.round_id,value:r.round_id},r.ordinal??r.round_id)))),h('label',null,t('执行尝试'),h('select',{value:attempt,onChange:(e:any)=>setAttempt(e.target.value)},h('option',{value:''},t('最新尝试')),...(observation.attempts??[]).map((a:Row)=>h('option',{key:a.attempt_id,value:a.attempt_id},a.state??a.attempt_id))))):null,
 row.kind!=='training'&&extra?.reasonCodes?.length?h('p',{className:'pt-task-notice'},extra.reasonCodes.join(' · ')):null,
 row.operation==='deployment'?h('div',{className:'pt-task-actions'},h('label',null,t('监控窗口'),h('select',{value:windowMinutes,onChange:(e:any)=>setWindowMinutes(Number(e.target.value))},...[15,60,360,1440].map(v=>h('option',{key:v,value:v},v+' min')))),h('label',null,t('采样聚合间隔'),h('select',{value:stepSeconds,onChange:(e:any)=>setStepSeconds(Number(e.target.value))},...[45,60,300,900,3600].map(v=>h('option',{key:v,value:v},v+' s')))),h('label',null,t('指标'),h('select',{value:metricFilter,onChange:(e:any)=>setMetricFilter(e.target.value)},h('option',{value:''},t('全部指标')),...['gpu.utilization','gpu.memory.used','gpu.memory.free','gpu.temperature','gpu.power'].map(v=>h('option',{key:v,value:v},v)))),extra?.readinessProbe?h('section',{className:'pt-task-card'},h('h3',null,t('健康探测（非请求 P95/P99）')),h(Facts,{value:extra.readinessProbe,t})):null):null,
 row.operation==='evaluation'?h(Facts,{value:extra,t}):null,
 row.kind==='training'?h(TrainingMonitor,{observation,gpu:gpuState?.value,gpuState,onRefreshGpu:refreshGpu,terminal,attempt,t,live:heartbeatActive(phase,progress.phase)&&!stale,locale:ctx.locale.getSnapshot()}):extra?.devices?.length?extra.devices.flatMap((device:Row)=>Object.entries(device.metrics??{}).map(([name,points])=>h(SampleChart,{key:device.deviceRef+name,title:`${device.deviceRef} · ${name}`,points:(points as Row[]).map(p=>({x:Date.parse(p.at),y:p.value})),unit:name,t,time:true,stepSeconds:extra.stepSeconds}))):extra?.series?.length?extra.series.map((series:Row)=>h(SampleChart,{key:`${series.deviceRef}:${series.name}`,title:`${series.deviceRef??''} · ${series.name} (${series.unit??''})`,points:(series.samples??[]).map((p:Row)=>({x:Date.parse(p.at),y:p.value})),unit:series.unit,t,time:true,stepSeconds:extra.stepSeconds})):h('p',{className:'pt-task-empty',role:'status'},t(extra?'暂无可用采样；缺测不按零值绘制。':'正在读取监控采样…'))):tab==='logs'?h('section',{className:'pt-task-card'},h('h3',null,t('任务日志')),extra?.logs?h('pre',{className:'pt-task-log-text'},extra.logs):(extra?.items??[]).length?h('div',{className:'pt-task-logs'},...(extra!.items as Row[]).map((r:Row,i:number)=>h('article',{key:i},h('time',null,r.timestamp??r.at??r.time??'—'),h('span',null,r.level??r.code??r.event),h('div',null,r.message??r.event??r.text,h(Facts,{value:{diagnostic:r.diagnostic,traceId:r.traceId,requestId:r.requestId,shardId:r.shardId,podUid:r.podUid},t}),h(TelemetryDetails,{details:r.details,t,locale:ctx.locale.getSnapshot()}))))):h('p',{role:'status'},t(extra?'暂无生命周期日志。':'正在读取任务日志…')),offset>0?button('第一页',()=>setOffset(0)):null,extra?.nextOffset!==undefined&&extra.nextOffset!==null?button('下一页',()=>setOffset(extra.nextOffset)):null):h('section',{className:'pt-task-card'},h('p',{className:'pt-observation-note'},t('评分未通过不等于执行失败。exact-text-v1 要求回答格式与标准答案匹配；额外文字可能导致零分。')),h('div',{className:'pt-task-actions'},...[['all','全部'],['pass','通过'],['fail','未通过'],['error','执行错误'],['skipped','已跳过']].map(([id,label])=>h('button',{key:id,type:'button',className:'pt-task-btn','aria-pressed':caseFilter===id,onClick:()=>setCaseFilter(id)},t(label)))),h('div',{className:'pt-task-table-scroll'},h('table',null,h('thead',null,h('tr',null,...['用例','评分结果','模型回答','耗时（ms）','Token 与诊断'].map(label=>h('th',{key:label},t(label))))),h('tbody',null,...selectedCases.map((r:Row)=>h('tr',{key:r.caseId},h('td',null,r.caseId),h('td',null,t(({pass:'通过',fail:'未通过',error:'执行错误',skipped:'已跳过'} as Row)[r.verdict]??r.verdict)),h('td',{className:'pt-task-answer'},r.responseText),h('td',null,displayValue(r.latencyMs)),h('td',null,displayValue(r.usage?.total_tokens),h('details',null,h('summary',null,t('查看诊断')),h(Facts,{value:{reason:r.reason,score:r.score,observedModel:r.observedModel,finish_reason:r.finish_reason,usage:r.usage,responseId:r.responseId,traceRef:r.traceRef,shardId:r.shardId},t}))))))),selectedCases.length?null:h('p',{role:'status'},t(extra?'本页没有匹配的用例。':'正在读取逐题结果…')),h('div',{className:'pt-task-actions'},offset>0?button('第一页',()=>setOffset(0)):null,extra?.nextOffset!==undefined&&extra.nextOffset!==null?button('下一页',()=>setOffset(extra.nextOffset)):null))))
}
function metric(label:string,value:any){return h('div',{key:label},h('span',null,label),h('strong',null,displayValue(value)))}
