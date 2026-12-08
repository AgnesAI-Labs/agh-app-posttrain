export type Row = Record<string, any>
export type Area = 'training' | 'data' | 'models' | 'evaluation'
export const areas: {id:Area;label:string;subtitle:string;icon:'bot'|'file-text'|'monitor'|'activity'}[] = [
  {id:'training',label:'我的训练',subtitle:'配置与训练记录',icon:'bot'},
  {id:'data',label:'我的数据',subtitle:'训练数据与评测题集',icon:'file-text'},
  {id:'models',label:'模型资产',subtitle:'导入、部署与推理服务',icon:'monitor'},
  {id:'evaluation',label:'模型评测',subtitle:'题集评测与结果',icon:'activity'},
]
export const workflows:Row = {
  training:{area:'training',tool:'posttrain_plan',title:'用你的数据训练模型',description:'选择训练数据和基模，调整配置，创建可追踪的训练任务。',primary:['modelId','datasetId','goal','successCriteria'],advanced:['method','recipeId','trainingOptions','resourcePreference','budget','constraints'],cta:'校验训练配置'},
  trainRequest:{area:'training',tool:'posttrain_training_prepare',title:'训练请求',description:'使用已确认的训练配置准备固定请求。准备不会提交训练。',primary:[],advanced:[],cta:'准备训练请求'},
  upload:{area:'data',tool:'posttrain_upload_prepare',title:'上传训练数据',description:'独立上传训练集，不需要先选择模型或创建训练计划。',primary:[],advanced:['path'],file:true,cta:'检查并准备上传'},
  benchmark:{area:'data',tool:'posttrain_eval_prepare',title:'导入评测题集',description:'自动转换并保留全部用例。导入题集不会发起评测。',primary:['name','inputFormat'],advanced:['path','benchmarkId','expectedCases'],file:true,cta:'检查并准备题集'},
  freeze:{area:'data',tool:'posttrain_cloud_prepare',operation:'freeze-benchmark',title:'登记云端题集',description:'把工作台已导入的题集固定为云端评测版本。',primary:['localBenchmarkRunId','name'],advanced:['scorer','split','license','maxCompletionTokens','stopSequences'],cta:'准备题集登记'},
  deployment:{area:'models',tool:'posttrain_cloud_prepare',operation:'deployment',title:'部署模型服务',description:'选择已有模型即可部署，无需先执行训练。',primary:['modelVersionId'],advanced:['resourceProfile','startupProfile','framework','site','contextLength','maxCompletionTokens','ttlSec'],cta:'准备模型部署'},
  import:{area:'models',tool:'posttrain_cloud_prepare',operation:'model-import',title:'导入平台基模',description:'从运维已登记的模型来源中选择。',primary:['sourceRef'],advanced:[],cta:'检查模型来源'},
  download:{area:'models',tool:'posttrain_cloud_prepare',operation:'model-download',title:'从地址下载模型',description:'使用平台支持的模型仓库地址。',primary:['url'],advanced:['revision'],cta:'准备模型下载'},
  chat:{area:'models',tool:'posttrain_cloud_prepare',operation:'chat',title:'模型试聊',description:'对已就绪的模型服务发送一条问题。',primary:['deploymentRunId','prompt'],advanced:['maxTokens'],cta:'准备试聊请求'},
  evaluation:{area:'evaluation',tool:'posttrain_cloud_prepare',operation:'evaluation',title:'发起模型评测',description:'选择就绪模型服务和云端题集；不依赖训练流程。',primary:['deploymentRunId','benchmarkRunId'],advanced:['resourceProfile','leaseRunId'],cta:'准备评测请求'},
  stop:{area:'models',tool:'posttrain_cloud_prepare',operation:'stop-deployment',title:'停止模型服务',description:'仅停止选中的模型服务，仍需单独审批。',primary:['deploymentRunId'],advanced:[],cta:'准备停止请求'},
  release:{area:'models',tool:'posttrain_cloud_prepare',operation:'lease-release',title:'释放评测资源',description:'释放指定租约；平台确认释放后才显示已释放。',primary:['leaseRunId'],advanced:[],cta:'准备释放请求'},
  resources:{area:'models',tool:'posttrain_cloud_prepare',operation:'lease-acquire',title:'申请评测资源',description:'只申请评测资源，不代表支持指定训练卡。',primary:['profile'],advanced:['ttlSec'],cta:'准备资源申请'},
}
export const areaOf=(tool:string,args:Row,kind?:string):Area=>tool.startsWith('posttrain_eval_')||tool.startsWith('posttrain_upload_')||kind==='upload'?'data':tool==='posttrain_cloud_prepare'?(['freeze-benchmark','benchmark-default'].includes(args.request?.operation)?'data':args.request?.operation==='evaluation'?'evaluation':'models'):tool.startsWith('posttrain_cloud_')?'models':'training'
export function workflowOf(tool:string,args:Row):string|undefined{return Object.keys(workflows).find(key=>workflows[key].tool===tool&&(!workflows[key].operation||workflows[key].operation===args.request?.operation))}
export const statusLabel=(phase:string)=>({prepared:'待审批',ready:'已就绪',succeeded:'已完成',completed:'已完成',running:'进行中',accepted:'已受理',queued:'排队中',uploading:'上传中',verifying:'校验中',starting:'启动中',active:'使用中',cancelled:'已取消',canceled:'已取消',rejected:'请求被拒绝',failed:'执行失败',unknown:'待核对',deleted:'已停止',released:'已释放',expired:'已到期',retired:'已退役',blocked:'待处理',draft:'草稿'}[phase]??phase)
export const labels:Row={projectId:'所属项目',modelId:'基础模型',modelVersionId:'模型版本',datasetId:'训练数据集',goal:'训练目标',successCriteria:'验收条件',method:'训练方式',recipeId:'训练配方',resourcePreference:'资源要求',budget:'预算意向',constraints:'其他要求',path:'工作区文件路径',name:'题集名称',inputFormat:'数据格式',benchmarkId:'题集标识',expectedCases:'预期用例数',localBenchmarkRunId:'本地题集',scorer:'评分器',split:'用途划分',license:'数据许可',maxCompletionTokens:'最大输出 Token',stopSequences:'停止条件（每行一条）',resourceProfile:'资源规格',startupProfile:'启动配置',framework:'推理框架',site:'站点',contextLength:'上下文长度',ttlSec:'保留时间（秒）',sourceRef:'平台模型来源',url:'模型仓库地址',revision:'仓库版本',deploymentRunId:'模型服务',benchmarkRunId:'评测题集',leaseRunId:'评测资源（可选）',prompt:'试聊问题',maxTokens:'回答 Token 上限',profile:'评测资源规格',learning_rate:'学习率',num_train_epochs:'训练 Epoch',per_device_train_batch_size:'每卡批大小',max_steps:'最大步数',lora_rank:'LoRA Rank'}
export function cached(state:Row,query:string,project?:string){return (state.catalogs??[]).find((c:Row)=>c.query===query&&(!c.args.projectId||c.args.projectId===project))?.value}
export function assetOptions(key:string,state:Row,args:Row):Row[]{
 const project=args.projectId??args.request?.projectId,items=(q:string)=>cached(state,q,project)?.items??[]
 const named=(rows:Row[])=>rows.map(r=>({value:r.id??r.projectId??r.sourceRef??r.recipeId,label:r.name??r.title??r.id??r.projectId??r.sourceRef,disabled:false})).filter(r=>r.value)
 if(key==='projectId')return named(items('list_projects').length?items('list_projects'):state.plan?.projects??[])
 if(key==='modelId')return named(items('list_base_models').length?items('list_base_models').filter((r:Row)=>r.trainable!==false&&r.ready_at!==null):state.plan?.models??[])
 if(key==='modelVersionId')return items('list_project_models').map((r:Row)=>({value:r.id,label:`${r.name}${r.ready_at===null?' · 尚未就绪':''}`,disabled:r.ready_at===null}))
 if(key==='datasetId')return named(items('list_datasets').length?items('list_datasets').filter((r:Row)=>r.can_train!==false&&r.state==='ready'):state.plan&&state.plan.args?.projectId===project?(state.plan.datasets??[]):[])
 if(key==='recipeId')return items('list_training_recipes').map((r:Row)=>({value:r.recipeId??r.id,label:r.name??r.recipeId??r.id}))
 if(key==='sourceRef')return items('list_model_import_sources').map((r:Row)=>({value:r.sourceRef??r.id,label:r.name??r.sourceRef??r.id}))
 if(key==='scorer')return (cached(state,'list_benchmark_catalog',project)?.scorers??[]).map((r:string)=>({value:r,label:r}))
 const refs=state.refs??{},cloud=(refs.cloud??[]).filter((r:Row)=>!project||r.projectId===project)
 if(key==='localBenchmarkRunId')return(refs.benchmarks??[]).filter((r:Row)=>r.phase==='ready').map((r:Row)=>({value:r.runId,label:`${r.name} · ${r.caseCount} 题`}))
 const kinds:Row={deploymentRunId:'deployment',benchmarkRunId:'freeze-benchmark',leaseRunId:'lease-acquire'}
 if(kinds[key])return cloud.filter((r:Row)=>r.operation===kinds[key]&&['ready','succeeded','active'].includes(r.phase)).map((r:Row)=>({value:r.runId,label:r.name&&r.name!==r.operation?r.name:`${key==='deploymentRunId'?'模型服务':key==='benchmarkRunId'?'云端题集':'评测资源'} · ${r.runId.slice(0,8)}`}))
 return []
}
export function businessSchema(catalog:Row[],tool:string,args:Row):Row{
 let schema=catalog.find(t=>t.name===tool)?.schema??{}
 if(tool==='posttrain_cloud_prepare'){schema=schema.properties?.request??{};schema=(schema.anyOf??schema.oneOf??[]).find((s:Row)=>s.properties?.operation?.const===args.request?.operation)??{}}
 return schema
}
