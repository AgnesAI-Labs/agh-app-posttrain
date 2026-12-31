import { hostRoot } from './sdk.mjs'
import { generateKeyPairSync } from 'node:crypto'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

import { parseArgs } from 'node:util'

const switches = [
  'additive-only',
  'approval-only',
  'canvas-only',
  'artifact-only',
  'assistance-only',
  'completion-only',
  'compute-only',
  'contract-1445-only',
  'conversation-only',
  'desktop-only',
  'history-only',
  'loading-only',
  'login-only',
  'model-picker-only',
  'monitor-only',
  'pagination-only',
  'receipt-only',
  'recipe-only',
  'reconnect-only',
  'select-style-only',
  'serve-only',
  'submission-only',
]
const { values: flags } = parseArgs({
  options: {
    ...Object.fromEntries(switches.map((name) => [name, { type: 'boolean' }])),
    'submission-case': { type: 'string' },
  },
  strict: true,
  allowPositionals: false,
})
const submissionCases = [
  ['light', 1280, 'recipe-recovered'],
  ['dark', 390, 'recipe-exhausted'],
  ['light', 1280, 'read-unknown'],
  ['dark', 390, 'read-unknown'],
  ['light', 1280, 'untouched-close'],
  ['dark', 390, 'untouched-close'],
  ['light', 1280, 'new-intent'],
  ['light', 1280, 'prevalidated-refresh'],
  ['light', 1280, 'connection-recovered'],
  ['light', 1280, 'binding-refresh'],
  ['dark', 390, 'binding-refresh'],
  ['light', 1280, 'binding-changed'],
  ['light', 1280, 'check-failed'],
  ['light', 1280, 'query-unavailable'],
  ['dark', 390, 'query-unavailable'],
  ['light', 1280, 'slow-dispatch'],
  ['light', 1280, 'allowed'],
  ['dark', 390, 'allowed'],
  ['light', 1280, 'blocked'],
  ['dark', 390, 'refused'],
  ['light', 1280, 'changed'],
  ['light', 1280, 'closed'],
  ['light', 1280, 'closed-preparing'],
  ['light', 1280, 'closed-deployment'],
  ['light', 1280, 'closed-evaluation'],
  ['light', 1280, 'queue-full'],
  ['light', 1280, 'unknown'],
  ['light', 1280, 'stale-plan'],
]
const submissionCase = flags['submission-case']
if (
  submissionCase !== undefined &&
  (!flags['submission-only'] || !submissionCases.some(([, , name]) => name === submissionCase))
) {
  throw new Error('Choose an existing --submission-case with --submission-only')
}
const selected = switches.filter((name) => flags[name] && name !== 'desktop-only')
if (
  selected.length > 1 &&
  (selected.includes('serve-only') ||
    selected.includes('login-only') ||
    (flags['compute-only'] && flags['completion-only']))
) {
  throw new Error('Incompatible browser scenarios. Run these flags separately.')
}
const results = []
const aghRoot = hostRoot
const pluginRoot = fileURLToPath(new URL('../', import.meta.url))
const requireAgh = createRequire(aghRoot + '/package.json')
const { chromium } = requireAgh('@playwright/test')
const { build } = createRequire(pluginRoot + '/package.json')('esbuild')
const output = await mkdtemp(join(tmpdir(), 'posttrain-native-browser-'))
console.log(JSON.stringify({ output, stage: 'start' }))
const react = (
  await build({
    absWorkingDir: aghRoot,
    stdin: {
      contents:
        'export {default,Children,Component,PureComponent,Fragment,StrictMode,Suspense,cloneElement,createContext,createElement,createFactory,createRef,forwardRef,isValidElement,lazy,memo,startTransition,useCallback,useContext,useDebugValue,useDeferredValue,useEffect,useId,useImperativeHandle,useInsertionEffect,useLayoutEffect,useMemo,useReducer,useRef,useState,useSyncExternalStore,useTransition,version} from "react"; export { createRoot } from "react-dom/client"; export {jsx,jsxs} from "react/jsx-runtime"',
      resolveDir: aghRoot + '/packages/web-client',
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
  })
).outputFiles[0].text
const ui = (
  await build({
    absWorkingDir: aghRoot,
    stdin: {
      contents: 'export {Icon,reportSuccess,resolveFeedback} from "@agnes/web-ui"',
      resolveDir: aghRoot + '/packages/web-client',
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    external: ['react'],
    banner: {
      js: "import * as fixtureReact from 'react';const require=name=>{if(name==='react')return fixtureReact.default??fixtureReact;if(name==='react/jsx-runtime')return fixtureReact;throw Error('Unexpected fixture external '+name)};",
    },
    write: false,
  })
).outputFiles[0].text
const client = await readFile(pluginRoot + '/client/index.js', 'utf8')
const projection = {
  components: [
    { id: 'state', kind: 'status', dataKey: 'state' },
    { id: 'flow', kind: 'steps', title: '流程记录', dataKey: 'flow' },
    {
      id: 'metrics',
      kind: 'detail-card',
      title: '训练指标',
      dataKey: 'metrics',
      fields: [
        { key: 'step', label: '训练步数' },
        { key: 'epoch', label: 'Epoch' },
        { key: 'loss', label: 'Loss' },
      ],
    },
    { id: 'progress', kind: 'progress', dataKey: 'progress' },
    {
      id: 'loss',
      kind: 'chart',
      title: 'Loss 趋势',
      dataKey: 'loss',
      categoryKey: 'step',
      series: [{ key: 'loss', label: 'Loss' }],
    },
  ],
  data: {
    state: '训练中',
    flow: [
      {
        id: 'plan',
        label: '训练规划',
        state: 'done',
        status: 'completed',
        description: '规划已确认',
        checkedAt: '2026-12-07T03:38:00Z',
        details: '模型：示例模型 A\n训练数据：客服问答\n目标：提升回答一致性',
      },
      {
        id: 'upload',
        label: '上传训练数据',
        state: 'done',
        status: 'completed',
        description: '数据已就绪 · 50 条',
        checkedAt: '2026-12-07T03:39:00Z',
        details: '50 条训练数据已校验',
      },
      {
        id: 'train',
        label: '模型训练',
        state: 'active',
        status: 'running',
        description: '训练中 · 24 / 80 步',
        checkedAt: '2026-12-07T03:42:00Z',
        details: '准备模型和数据：已完成\n训练与导出：进行中',
      },
      {
        id: 'eval',
        label: '评测题集',
        state: 'done',
        status: 'completed',
        description: '题集已登记 · 950 条',
        checkedAt: '2026-12-07T03:42:00Z',
      },
    ],
    metrics: { step: 24, epoch: 1, loss: 0.734125 },
    progress: { value: 24, total: 80, label: '24 / 80 步' },
    loss: [
      { step: '1', loss: 2.2 },
      { step: '6', loss: 1.8 },
      { step: '12', loss: 1.2 },
      { step: '24', loss: 0.734125 },
    ],
  },
}
const safe = (value) => JSON.stringify(value).replaceAll('<', '\\u003c')
const formCatalog = [
  {
    name: 'posttrain_plan',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'update', 'refresh', 'confirm'] },
        goal: { type: 'string' },
        projectId: { type: 'string' },
      },
      required: ['action'],
    },
    approval: false,
  },
  {
    name: 'posttrain_eval_prepare',
    schema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        name: { type: 'string' },
        benchmarkId: { type: 'string' },
        inputFormat: { type: 'string', enum: ['alpaca-sft-v1', 'benchmark-cases-v1'] },
        expectedCases: { type: 'integer' },
      },
      required: ['path', 'name', 'benchmarkId', 'inputFormat'],
    },
    approval: false,
  },
]
const projectId = '11111111-1111-4111-8111-111111111111',
  modelId = '22222222-2222-4222-8222-222222222222',
  deploymentId = '33333333-3333-4333-8333-333333333333',
  benchmarkId = '44444444-4444-4444-8444-444444444444'
formCatalog.push(
  {
    name: 'posttrain_upload_prepare',
    schema: { type: 'object', properties: { path: { type: 'string' } } },
    approval: false,
  },
  { name: 'posttrain_upload_execute', schema: { type: 'object' }, approval: true },
  { name: 'posttrain_execution_status', schema: { type: 'object' }, approval: false },
)
const fixtureCatalogs = [
  {
    query: 'list_projects',
    args: {},
    value: { items: [{ projectId, name: '示例训练项目', role: 'owner' }] },
  },
  {
    query: 'list_project_models',
    args: { projectId },
    value: {
      items: [
        { id: modelId, name: '示例中文模型', ready_at: '2026-12-07T10:00:00Z' },
        {
          id: '22222222-9999-4999-8999-999999999999',
          name: '示例中文模型',
          ready_at: '2026-12-08T10:00:00Z',
        },
      ],
    },
  },
  {
    query: 'list_base_models',
    args: {},
    value: { items: [{ id: modelId, name: '示例基础模型', ready_at: '2026-12-07', trainable: true }] },
  },
  {
    query: 'list_datasets',
    args: { projectId },
    value: {
      items: [
        {
          id: modelId,
          name: '示例训练集',
          samples: 50,
          state: 'ready',
          can_train: true,
          format: 'alpaca-sft-v1',
        },
      ],
    },
  },
]
fixtureCatalogs.push(
  {
    query: 'read_training_inputs',
    args: { projectId },
    value: {
      models: [modelId, '66666666-6666-4666-8666-666666666666'],
      datasets: [modelId, '77777777-7777-4777-8777-777777777777'],
    },
  },
  {
    query: 'list_training_recipes',
    args: { projectId },
    value: {
      items: [
        {
          recipeId: 'sft-lora-v1',
          trainingObjective: 'sft',
          updateMethod: 'lora',
          datasetFormat: 'alpaca-sft-v1',
          options: { learning_rate: { type: 'number', minimum: 0.000001, maximum: 0.01, default: 0.0002 } },
        },
        {
          recipeId: 'sft-full-v1',
          trainingObjective: 'sft',
          updateMethod: 'full',
          datasetFormat: 'alpaca-sft-v1',
          options: {},
        },
        {
          recipeId: 'dpo-lora-v1',
          trainingObjective: 'dpo',
          updateMethod: 'lora',
          datasetFormat: 'alpaca-pairwise-v1',
          options: {},
        },
      ],
    },
  },
)
const recipeFixture = fixtureCatalogs.find((c) => c.query === 'list_training_recipes').value
recipeFixture.recipes = [
  ...recipeFixture.items.map((r) => ({ ...r, available: true })),
  { recipeId: 'grpo-lora-v1', trainingObjective: 'grpo', updateMethod: 'lora', available: false },
  { recipeId: 'sft-qlora-v1', trainingObjective: 'sft', updateMethod: 'qlora', available: false },
]
fixtureCatalogs.push({
  query: 'read_serving_profiles',
  args: { projectId },
  value: {
    items: [
      {
        site: 'synthetic-a',
        framework: 'vllm',
        startupProfile: 'synthetic-gpu',
        resourceProfile: 'gpu-1x',
        maxTtlSec: 1800,
        maxCompletionTokens: 4096,
        startupParameters: { context_length: { minimum: 1024, maximum: 8192, default: 4096 } },
      },
    ],
  },
})
const fixtureRefs = {
  cloud: [
    {
      runId: deploymentId,
      operation: 'deployment',
      phase: 'ready',
      projectId,
      name: '中文模型服务',
      specDigest: 'a'.repeat(64),
    },
    {
      runId: benchmarkId,
      operation: 'freeze-benchmark',
      phase: 'ready',
      projectId,
      name: '中文留出题集 · 950 题',
      specDigest: 'b'.repeat(64),
    },
  ],
  benchmarks: [
    {
      runId: benchmarkId,
      name: '本地中文留出题集',
      phase: 'ready',
      caseCount: 950,
      specDigest: 'b'.repeat(64),
    },
  ],
  training: [],
}
formCatalog.push(
  { name: 'posttrain_training_submit', approval: true, schema: { type: 'object' } },
  { name: 'posttrain_training_prepare', schema: { type: 'object', properties: {} }, approval: false },
  {
    name: 'posttrain_cloud_prepare',
    schema: {
      type: 'object',
      properties: {
        request: {
          anyOf: [
            {
              type: 'object',
              properties: {
                operation: { const: 'model-release' },
                projectId: { type: 'string' },
                modelVersionId: { type: 'string' },
              },
            },
            {
              type: 'object',
              properties: {
                operation: { const: 'deployment' },
                projectId: { type: 'string' },
                modelVersionId: { type: 'string' },
                resourceProfile: { type: 'string' },
              },
            },
            {
              type: 'object',
              properties: {
                operation: { const: 'chat' },
                maxTokens: { type: 'integer', minimum: 1, maximum: 262144 },
                enableThinking: { type: 'boolean' },
                preserveThinking: { type: 'boolean' },
                seed: { type: 'integer', minimum: 0, maximum: 2147483647 },
                presencePenalty: { type: 'number', minimum: -2, maximum: 2 },
                frequencyPenalty: { type: 'number', minimum: -2, maximum: 2 },
              },
            },
            {
              type: 'object',
              properties: {
                operation: { const: 'evaluation' },
                enableThinking: { type: 'boolean' },
                preserveThinking: { type: 'boolean' },
                projectId: { type: 'string' },
                deploymentId: { type: 'string' },
                benchmarkVersionId: { type: 'string' },
                deploymentRunId: { type: 'string' },
                benchmarkRunId: { type: 'string' },
                caseLimit: { type: 'integer' },
                resourceProfile: { type: 'string' },
              },
            },
          ],
        },
      },
      required: ['request'],
    },
    approval: false,
  },
  {
    name: 'posttrain_cloud_execute',
    schema: { type: 'object', properties: { runId: { type: 'string' }, specDigest: { type: 'string' } } },
    approval: true,
  },
)
formCatalog.push({
  name: 'posttrain_project_read',
  schema: {
    type: 'object',
    properties: { query: { type: 'string' }, args: { type: 'object' } },
    required: ['query', 'args'],
  },
  approval: false,
})
formCatalog
  .find((t) => t.name === 'posttrain_cloud_prepare')
  .schema.properties.request.anyOf.push({
    type: 'object',
    properties: {
      operation: { const: 'freeze-benchmark' },
      name: { type: 'string', maxLength: 128 },
      sourceUrl: { type: 'string', maxLength: 2048 },
      sourceFormat: { type: 'string', enum: ['benchmark-cases-v1', 'gsm8k-source-v1'] },
      sourceSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      scorer: { type: 'string' },
    },
  })
const loginPublicKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .publicKey.export({ format: 'der', type: 'spki' })
  .toString('base64')
const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><style nonce="fixture">button{justify-content:center}main{display:flex;min-width:0}html,body,#root{margin:0;height:100%;font:14px system-ui}html[data-theme=dark]{--agnes-bg-page:#13161e;--agnes-bg-surface:#1d222d;--agnes-bg-subtle:#242a36;--agnes-text-primary:#e8ecf4;--agnes-text-secondary:#a1acc0;--agnes-line-primary:#343e4e;--agnes-brand-primary:#a09cff;--agnes-brand-on-primary:#151322;--agnes-brand-emphasis-soft:#292742}#root{height:100vh;max-width:100%;border:1px solid #ddd;box-sizing:border-box}</style><script nonce="fixture" type="importmap">{"imports":{"react":"/react.js","react/jsx-runtime":"/react.js","@agnes/web-client":"/host.js","@agnes/web-ui":"/ui.js"}}</script></head><body><div id="root"></div><script type="module" nonce="fixture">
import {createElement as h,createRoot} from 'react'; import {apply} from '/plugin.js';
document.documentElement.dataset.theme=new URL(location.href).searchParams.get('theme')==='dark'?'dark':'light';
let loggedIn=!new URL(location.href).searchParams.has('login');let readiness={status:'ready',sessionId:'A',epoch:1};let binding={availability:'active',lifetime:'profile'};const bindingSubscribers=new Set();const subscribers=new Set();let nextRevision=1;let hold=false;let release;let entry;const disposed=[];
const fixtureRead=(name,args)=>{
 const now=new Date().toISOString();
 if(name==='estimate_training_steps'&&window.autoEstimate){
  const count=args.gpu_count;
  return {queue_forecast:{queue_depth:3,max_queue_depth:30,jobs_ahead:3,estimate_range_seconds:[147,294]},estimated_total_steps:count===2?24:null,gpu_count:count??null,assumptions:['samples=48 (source=dataset:'+args.dataset_id+')','gpu_count='+(count??'unknown')+' (per_device_train_batch_size=1, gradient_accumulation_steps=1)','num_train_epochs=1.0','packing=false (1 sample per training sequence)','future_hint=private'],unavailable_reason:count?null:'gpu_count_unknown'}
 }
 if(name==='estimate_training_steps')return {estimated_total_steps:37,steps_per_epoch:37,effective_global_batch_size:4,assumptions:['Synthetic sample count']}
 if(name==='read_model_structure' && window.structureUnavailable)return {model_version_id:args.modelVersionId,structure_status:'unavailable'}
 if(name==='read_weight_analysis')return {analysis_id:'w1',other_modules:innerWidth===980?[]:['lm_head','embed_tokens'],comparison_mode:innerWidth===980?'single_version':'exported',status:'partial',reason_code:'on_demand_layer_inspection'}
 if(name==='read_weight_tensors')return {analysis_id:'w1',items:[{layer_index:args.layer_index,tensor_id:'v',module_path:'model.layers.'+args.layer_index+'.self_attn.v_proj',shape_source:args.layer_index===0?'config_template':'checkpoint_header',shape:[256,2048],dtype:'bfloat16',numel:524288,role:'weight',available_views:['trained','base','delta'],comparison_status:'compared',stats:{changed_count:innerWidth===1440?524288:0,epsilon:0}}]}
 if(name==='read_training_checkpoints')return {job_id:args.jobId,total_count:1,items:[{checkpoint_id:'test-save',step:9,resumable:false,size_bytes:2048,storage_status:'available',metrics:{train_loss:0}}]}
 if(name==='read_training_upload_progress')return {job_id:args.jobId,status:'completed',total_bytes:256,uploaded_bytes:256,progress_pct:100,points:[{at:'2026-01-01T01:02:03Z',phase:'upload',total_bytes:256,uploaded_bytes:24,progress_pct:9.375,speed_mbps:1.25},{at:'2026-01-01T01:02:15Z',phase:'upload',total_bytes:256,uploaded_bytes:256,progress_pct:100,speed_mbps:3.5}]}
 if(name==='read_structure_graph'&&window.v2Test){
  const ops=['rms_norm','linear','linear','linear','scaled_dot_product_attention','linear','rms_norm','linear','silu','linear','elementwise_mul','linear']
  return {graph_id:'test-graph',model_version_id:args.modelVersionId,view:args.view,layer_index:args.layer_index,source:'checkpoint_header',coverage:'complete',nodes:ops.map((op_type,i)=>({op_type,node_id:'op'+i,module_path:['norm','q_proj','k_proj','v_proj','attention','o_proj','post_norm','gate_proj','act','up_proj','mul','down_proj'][i]})),edges:[[0,1],[0,2],[0,3],[1,4],[2,4],[3,4],[4,5],[5,6],[6,7],[7,8],[6,9],[8,10],[9,10],[10,11]].map(([a,b])=>({from_node:'op'+a,to_node:'op'+b,kind:'data'}))}
 }
 if(name==='read_training_compute_events'&&args.graph_id)return {job_id:args.jobId,coverage:'sampled',events:[1,2].map(step=>({seq:step,step,phase:'forward',state:'completed',duration_ms:550,timing_mode:'measured',trace_id:'test'+step,graph_id:'test-graph',graph_stage:'training',node_ids:Array.from({length:12},(_,i)=>'op'+i),operator_spans:[0,1,4,8,11].map((i,j)=>({node_id:'op'+i,op_type:['rms_norm','linear','scaled_dot_product_attention','silu','linear'][j],direction:'forward',layer_sample:0,duration_ms:[12,25,40,2,1][j]*step,timing_mode:'measured'}))}))}
 if(name==='read_structure_graph')return {graph_id:'g',model_version_id:args.modelVersionId,view:args.view,layer_index:args.layer_index,source:args.layer_index===0?'config_template':'checkpoint_header',coverage:'complete',nodes:[{op_type:'linear',node_id:'v',tensor_ids:['v']}],edges:[]}
 if(name==='read_weight_tiles'){
 const matrix=fn=>Array.from({length:32},(_,y)=>Array.from({length:64},(_,x)=>fn(y,x)))
 const flat=args.view==='delta'&&innerWidth!==1440
 return {analysis_id:'w1',tensor_id:'v',view:args.view,aggregation:args.aggregation,row_edges:Array.from({length:33},(_,i)=>i*8),col_edges:Array.from({length:65},(_,i)=>i*32),grid:matrix((y,x)=>flat?0:(Math.sin(x*3+y)*Math.cos(y*41+x)*.28+.48+Math.sin(x*67)*.16)),counts:matrix(()=>256),missing_mask:matrix((y,x)=>!flat&&x===1&&y===0)}
 }
 if(name==='read_weight_values')return {analysis_id:'w1',tensor_id:'v',base_values:[[0.375]],trained_values:[[0.375]],delta_values:[[0]]}
 if(name==='read_model_structure')return {model_version_id:args.modelVersionId,structure_status:'ready',capabilities:{tensor_inventory:true,weight_diff:true,graph:true,tiles:true,values:innerWidth===1512},training:{trainable_params:null},artifact:{total_params:1100000000},base_architecture:{model_type:'llama',num_hidden_layers:22,hidden_size:2048,num_attention_heads:32},adapter:{method:'lora',binding_coverage:'partial',binding_source:'training_manifest',rank:13,trainable_params:0,total_params:1100000000,merge_state:'merged',target_modules:['q_proj','v_proj'],bindings:[{module:window.sparseBinding?'model.layers.1.self_attn.v_proj':'v_proj',group:'attention',shape:[256,2048],lora_a_shape:[13,2048],lora_b_shape:[256,13],params_per_layer:29952,total_module_params:window.sparseBinding?29952:658944}]}}
 if(name==='read_training_compute_events'&&window.lateHistory&&args.jobId.startsWith('99999999')){
  if(window.lateHistory==='pending'){window.lateHistory='ready';return {job_id:args.jobId,pipeline_version:'sft-lora-v1',coverage:'unavailable',events:[],has_more:false,next_cursor:null}}
  const last=args.after==='history'
  return {job_id:args.jobId,pipeline_version:'sft-lora-v1',coverage:'full',events:[{seq:last?2:1,span_id:last?'b':'a',phase:last?'export_model':'forward',state:'completed',duration_ms:last?1200:600,at:now}],has_more:!last,next_cursor:last?null:'history'}
 }
 if(name==='read_training_compute_events'&&window.noEvents)return {job_id:args.jobId,coverage:'unavailable',events:[],has_more:false,next_cursor:null}
 if(name==='read_training_compute_events'&&window.canvasObjective==='grpo')return {job_id:args.jobId,pipeline_version:window.canvasRecipe,coverage:'full',events:[{seq:1,phase:'advantage',span_id:'a',step:24,state:'started',at:now,group_id:'g',group_size:4,members:[1,0,0,0].map((reward,index)=>({index,reward,advantage:index?-0.29:0.87}))}],has_more:false,next_cursor:'1'}
 if(name==='read_training_compute_events'&&window.canvasObjective==='cpt')return {job_id:args.jobId,pipeline_version:window.canvasRecipe,coverage:'full',events:[{seq:1,phase:'pack',span_id:'a',state:'started',at:now}],has_more:false,next_cursor:'1'}
 if(name==='read_training_compute_events'&&window.canvasObjective==='dpo')return {job_id:args.jobId,pipeline_version:'dpo-lora-v1',coverage:'full',events:['policy_score','reference_score'].map((phase,index)=>({seq:index+1,phase,span_id:'s'+index,branch_id:index?'reference':'policy',state:'started',at:now})),has_more:false,next_cursor:'2'}
 if(name==='read_training_compute_events'&&window.canvasRecipe&&!window.recoveredCursor){window.recoveredCursor=true;return {expired:true}}
 if(name==='read_training_compute_events'&&window.batchedEvents)return {job_id:args.jobId,coverage:'full',events:[
   ...['forward','loss','backward','accumulate','optimizer_step'].map((phase,i)=>({phase,seq:i+1,step:23,state:'completed',span_id:String(i),duration_ms:400,at:now})),
   {seq:6,step:24,span_id:'live',phase:'backward',state:'started',at:now}
 ],has_more:false,next_cursor:'6'}
 if(name==='read_training_compute_events')return {job_id:args.jobId,coverage:'full',events:[{seq:1,span_id:'a',phase:'forward',state:'completed',duration_ms:400,at:now},{seq:2,span_id:'b',phase:'backward',state:'started',at:now}],has_more:false,next_cursor:'2'}
 // The pending-Trainer scenario must not receive samples from the separate history endpoint.
 if(name==='read_training_series'&&window.contract1445&&window.holdTrainer)return {job_id:args.jobId,kind:args.kind,points:[],has_more:false,next_cursor:null}
 if(name==='read_training_series'&&args.kind==='train'&&window.canvasRecipe&&!args.cursor)return {job_id:args.jobId,kind:args.kind,points:[{step:2,loss:2.011,observed_at:now}],has_more:true,next_cursor:'next'}
 if(name==='read_training_series')return {job_id:args.jobId,kind:args.kind,points:args.kind==='train'?[{step:3,loss:1.9381,observed_at:now}]:[],downsampled:false,has_more:false,next_cursor:null}

 if(name==='read_model_quota'&&window.quotaMode==='empty')return {projectId:args.projectId,items:[],next_page:null}
 if(name==='read_model_quota'&&window.quotaMode==='paged'&&args.page===1)return {projectId:args.projectId,items:[{modelVersionId:null,reservationKind:'training_output',retentionState:'reserved'}],next_page:2}
 if(name==='read_model_quota')return {projectId:args.projectId,items:[{modelVersionId:'66666666-6666-4666-8666-666666666666',reservationKind:'model_import',retentionState:'retained'}],next_page:null}
 if(name==='list_projects'&&window.noProjectAccess)return {items:[]};
 if(name==='list_projects'&&window.multiProject)return {items:[{projectId:'${projectId}',name:'示例训练项目',role:'owner'},{projectId:'${modelId}',name:'只读示例项目',role:'viewer'}]};
 if(window.moduleReview&&name==='list_datasets')return {items:[
  {id:'${modelId}',name:'就绪训练样本',state:'ready',format:'alpaca-sft-v1',can_train:true},
  {id:'dataset-invalid',name:'待修正样本',samples:0,state:'invalid',can_train:false,format:'alpaca-sft-v1'},
  {id:'dataset-eval',name:'评测数据样本',samples:50,state:'ready',can_train:false,format:'benchmark-cases-v1'}]}
 if(window.moduleReview&&name==='list_deployments')return {items:[{deploymentId:'99999999-9999-4999-8999-999999999999',name:'多轮测试服务',thinkingControlSupported:true,defaultThinkingEnabled:false,preserveThinkingSupported:true,defaultPreserveThinking:true,state:'ready',modelVersionId:'${modelId}',expiresAt:'2999-01-01T00:00:00Z'}]}
 if(window.moduleReview&&name==='read_deployment')return {deploymentId:args.deploymentId,state:'ready',modelVersionId:'${modelId}'}
 if(window.moduleReview&&name==='read_workload_observation'&&args.kind==='deployment')return {state:'ready',terminal:true}
 if(window.thinkingReview&&name==='read_model_training_result')return {kind:'training-result',platform:{model_version_id:args.modelVersionId},qualityWarnings:[{code:'likely_underfit',severity:'warning',message:'合成训练质量提示',metrics:{steps:10,finalLoss:13.69}}]}
 if(window.thinkingReview&&name==='list_deployments')return {items:[{deploymentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'支持思考',state:'ready',expiresAt:'2999-01-01T00:00:00Z'},{deploymentId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',name:'普通服务',state:'ready',thinkingControlSupported:false,expiresAt:'2999-01-01T00:00:00Z'}]}
 if(window.thinkingReview&&name==='read_deployment')return {deploymentId:args.deploymentId,thinkingControlSupported:true,defaultThinkingEnabled:true,preserveThinkingSupported:true,defaultPreserveThinking:false,state:'ready'}
 if(window.thinkingReview&&name==='list_project_benchmarks')return {items:[{benchmarkVersionId:'bmv_existing',name:'历史题集',caseCount:10,generation:{stopSequences:[String.fromCharCode(10)]}}]}
 if(window.artifactTest&&name==='read_model_training_result')return {kind:'training-result',platform:{model_version_id:args.modelVersionId},jobId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'}
 if(window.artifactTest&&name==='list_training_artifacts')return {items:['model.safetensors','config.json','generation_config.json','tokenizer.json','special_tokens_map.json'].map((name,i)=>({name,artifact_id:name,type:i?'model_metadata':'model_weights',digest:{algorithm:'sha256',value:'a17bc934'.repeat(8)}}))}
 if(name==='list_training_resources')return {defaultSite:'synthetic',defaultGpuCount:1,items:[{site:'synthetic',gpuModel:'A100',gpuCount:1,price:{currency:'CNY',perGpuHour:'2.0000',perHour:'2.0000'}},{site:'synthetic',gpuModel:'A100',gpuCount:2,price:{currency:'CNY',perGpuHour:'2.0000',perHour:'4.0000'}}]};
 if(name==='list_benchmark_resource_profiles')return {items:[{resourceProfile:'cpu-small',cpu:2,memoryGb:4,gpu:0,supported:true,available:true},{resourceProfile:'gpu-1x',cpu:4,memoryGb:16,gpu:1,supported:true,available:false,unavailableReason:'observation_incomplete'}]};
 if(name==='list_benchmark_leases')return {items:[],offset:0,nextOffset:null};
 if(name==='list_resource_pools'&&args.purpose&&window.queuePreview)return {items:[{poolId:'pool-'+args.purpose,purpose:args.purpose,freshness:'fresh',queue:{queueDepth:2,maxQueueDepth:20,estimateRangeSeconds:[90,192]}}]}
 if(name==='list_resource_pools')return {projectId:args.projectId,items:[{poolId:'synthetic-pool',purpose:'training',site:'synthetic',status:'observation_incomplete',freshness:'stale',capacity:{gpuTotal:4,gpuAvailable:null},queue:{queuedCount:0},gpuModels:['A100'],prices:[]}]};
 if(name==='list_workloads')return {projectId:args.projectId,summary:{total:23},offset:args.offset??0,nextOffset:(args.offset??0)+args.limit<23?(args.offset??0)+args.limit:null,items:Array.from({length:Math.min(args.limit,23-(args.offset??0))},(_,i)=>({workloadId:'aaaaaaaa-aaaa-4aaa-8aaa-'+String((args.offset??0)+i).padStart(12,'0'),kind:args.kind??'training',name:'统一任务 '+((args.offset??0)+i+1),state:args.status==='queued'?'queued':'running',gpuCount:1,site:'synthetic',gpuIds:['GPU-synthetic'],progress:{},queue:args.status==='queued'?{position:4,queueDepth:7,jobsAhead:3,waitSeconds:42,estimateRangeSeconds:[168,336]}:null}))};


 if(window.historicalReview && name==='read_workload_observation'&&args.kind==='deployment')return {kind:'deployment',workloadId:args.workloadId,state:'deleted',terminal:true,observedAt:now,finishedAt:'2025-01-01T10:00:00Z'};
 if(window.historicalReview && name==='read_deployment')return {state:'deleted',finishedAt:'2025-01-01T10:00:00Z',expiresAt:'2025-01-01T11:00:00Z'};
 if(name==='list_training_jobs'&&window.experimentTest)return {items:[{id:'88888888-8888-4888-8888-888888888888',model_version_id:'11111111-1111-4111-8111-111111111111',name:'中文选择题 · SFT',state:'completed'}]};
 if(window.paginationTest&&name==='list_training_jobs'){if(args.page===2&&window.failTrainingNext)throw Error('SYNTHETIC_NEXT_PAGE_FAILURE');const start=args.page===2?(window.paginationCount??33)+1:1,count=args.page===2?7:window.paginationCount??33;return {items:Array.from({length:count},(_,i)=>{const n=start+i;return {id:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0'),name:'训练任务 '+String(n).padStart(2,'0'),dataset_name:'客服问答训练数据集.jsonl',state:n%3===0?'running':'succeeded',created_at:new Date(Date.UTC(2026,11,10,12,0,0)-n*60000).toISOString()}}),next_page:args.page===2||!window.paginationMore?null:2};}
 if(name==='list_benchmark_catalog')return {items:[{catalogId:'gsm8k-test',name:'GSM8K',caseCount:1319,scorer:'gsm8k-v1'}],scorers:['exact-text-v1','gsm8k-v1','multiple-choice-v1']};
 if(window.contract1445){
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
 const liveJobId='88888888-8888-4888-8888-888888888888';
 if(window.liveStage!==undefined&&(name==='list_training_jobs'||(args.workloadId??args.jobId)===liveJobId)){
  const stage=window.liveStage,id=liveJobId;
  if(name==='list_training_jobs')return {items:[{id,name:'中文客服 · SFT',state:'pending',phase:'checking_data',created_at:now}],next_page:null};
  if(name==='read_workload_observation'&&args.kind==='training')return {kind:'training',workloadId:id,state:stage===0?'pending':'running',phase:stage===0?'checking_data':stage===1?'preparing_model':'training',terminal:false,pollAfterSeconds:2,observedAt:now,progress:{completed:null,total:stage>1&&stage!==6?50:null,percent:null,unit:'steps'},metrics:stage===6?[{name:'train/loss',value:.4,step:6,observedAt:now}]:[]};
  if(name==='read_training_observations')return {id,telemetry:stage===6?{phases:{trainer_plan_observed:{timestamp:now,details:{total_steps:50}}}}:stage===5?{phases:{trainer_step_observed:{timestamp:now,details:{global_step:5,loss:.6,epoch:.1}}}}:null,state:stage===0?'pending':'running',phase:stage<2?'preparing_model':'training',round_id:null,attempt_id:null,attempts:[],trainer_state:stage<2||stage>=4?'unavailable':'available',progress:{global_step:stage===2?2:stage===3?3:null,total_steps:stage>1&&stage!==6?50:null},trainer_summary:stage===2?{global_step:2,last_loss:1.5,trend:[{step:1,loss:2},{step:2,loss:1.5}]}:stage===3?{global_step:3,last_loss:1.2,trend:[{step:3,loss:1.2}]}:null};
  if(name==='read_training_logs')return {jobId:id,items:[],telemetry:{phases:stage===4?{trainer_step_observed:{timestamp:now,details:{global_step:4,loss:.8,epoch:.08}}}:{}}};
 }

 if(name==='list_training_jobs'&&window.staleTraining)return {items:[{id:'99999999-9999-4999-8999-999999999999',state:'succeeded',phase:'ready',outputModelId:'${modelId}',updated_at:now}],next_page:null};
 if(name==='list_training_jobs')return {items:[{id:'88888888-8888-4888-8888-888888888888',name:'中文客服 · '+(window.canvasObjective||'sft').toUpperCase(),...(window.canvasRecipe?{recipe_id:window.canvasRecipe}:{}),model_name:'示例中文模型',dataset_name:'示例训练集',state:'running',phase:'running',created_at:now,...(window.tableMetrics?{progress:{global_step:24,total_steps:80},trainer_summary:{last_loss:0.7341,trend:[{step:1,loss:1.2},{step:24,loss:0.7341}]}}:{})}],next_page:null};
 if((name==='read_workload_observation'||name==='read_training_observations')&&window.failObservations)throw Error('SYNTHETIC_OBSERVATION_UNAVAILABLE');
 if(name==='read_workload_observation'&&window.queueTest)return {kind:args.kind,workloadId:args.workloadId,state:'queued',phase:'queued',terminal:false,observedAt:now,pollAfterSeconds:1,queue:{position:4,queueDepth:7,jobsAhead:3,waitSeconds:42,estimateRangeSeconds:[168,336]}}
 if(name==='read_workload_observation')return {kind:args.kind,workloadId:args.workloadId,state:window.observationState??'running',phase:window.observationState??'running',terminal:window.observationState==='completed',observedAt:now,pollAfterSeconds:2,progress:window.missingTotal?null:{completed:window.aggregateStep??24,total:80,percent:30,unit:args.kind==='evaluation'?'cases':'steps'},lastSuccessfulObservationAt:now,stageProgress:window.observationState==='completed'?undefined:{completed:1024,total:4096,percent:25,unit:'bytes',phase:'model_export',observedAt:now},stages:window.noStageHistory?[]:[{stage:'gpu_train_export',phase:window.observationState==='completed'?'succeeded':'running',startedAt:now,finishedAt:window.observationState==='completed'?now:null,observedAt:now,count:1}],metrics:[{name:'train/loss',value:.734125,step:24,observedAt:now,source:'synthetic_trainer'}]};
 if(name==='read_training_observations')return {id:args.jobId,progress:{global_step:window.trainerStep??24,total_steps:80,epoch:window.noEvents?2.3541666666666665:1.2,epoch_total:3,epoch_step:4,epoch_steps_total:20,step_seconds_p50:.24,as_of:now,estimated_finish_at:'2026-12-08T12:00:00Z',unavailable_reason:null},trainer_state:'available',trainer_source:'synthetic_trainer',gpu:{state:'allocated',device_count:1,observed_at:now},trainer_summary:{global_step:24,last_loss:.734125,epoch:1.2,log_updated_at:now,effective_options:{learning_rate:.0001,num_train_epochs:3,per_device_train_batch_size:4,max_steps:80,lora_rank:8},evaluation:[{step:12,loss:.8,learning_rate:.00002},{step:24,loss:.65,learning_rate:.00001}],trend:[{step:1,loss:2.2,learning_rate:.0001},{step:6,loss:1.8,learning_rate:.00005},{step:12,loss:1.2,learning_rate:.00002},{step:24,loss:.734125,learning_rate:.00001}]},rounds:[],attempts:[]};
 if(name==='read_training_gpu_metrics'&&window.gpuMissing)return {status:'unavailable',quality:'missing',reasonCodes:['gpu_observation_pending'],devices:[]};
 if(name==='read_training_gpu_metrics')return {status:'ok',quality:'fresh',source:window.contract1445?'training_pod_nvidia_smi':'runner_nvml',latestSampleAt:now,stepSeconds:60,reasonCodes:[],stage:{stage:'trainer',phase:'gpu_train_export',state:'running',startedAt:now,finishedAt:null},devices:[{deviceRef:'GPU 0',metrics:Object.fromEntries(['util_percent','fb_used_mib','fb_free_mib','fb_total_mib','temperature_c','power_w'].map((k,i)=>[k,[{at:new Date(Date.now()-60000).toISOString(),value:0},{at:now,value:[74,1024,8192,9216,45,128][i]}]])),sampleCountByMetric:Object.fromEntries(['util_percent','fb_used_mib','fb_free_mib','fb_total_mib','temperature_c','power_w'].map(k=>[k,2]))}]};
 if(name==='read_deployment_metrics')return {stepSeconds:60,series:[{name:'gpu.utilization',deviceRef:'GPU 0',unit:'%',samples:[{at:new Date(Date.now()-60000).toISOString(),value:0},{at:now,value:74}]}]};
 if(name.endsWith('_logs'))return {items:[{timestamp:now,level:'info',event:'training.progress',diagnostic:{message:'合成测试日志 · 24 / 80 步'},details:{global_step:24,loss:.734125,learning_rate:.00001,grad_norm:0,bytes:0,total_bytes:4096,speed_bps:128,elapsed_seconds:1.2}}],nextOffset:null};
 if(window.evalCatalogTest&&name==='list_deployments')return args.page===2?{items:[{deploymentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'项目已有服务',state:'ready',expiresAt:'2999-01-01T00:00:00Z'}],next_page:null}:{items:[{deploymentId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',name:'已停止的服务',state:'deleted'}],next_page:2};
 if(window.evalCatalogTest&&name==='list_project_benchmarks'){if(window.failBenchmarkOptions)throw Error('SYNTHETIC_DIRECTORY_UNAVAILABLE');return {items:window.emptyBenchmarkOptions?[]:[{benchmarkVersionId:'bmv_existing',name:'项目已有题集',caseCount:50},{benchmarkVersionId:'bmv_existing',name:'项目已有题集',caseCount:50}],next_page:null};}
 if(name==='list_project_members'&&args.projectId==='${modelId}')return {items:[
  {subject:'a'.repeat(10)+'d'.repeat(48)+'a'.repeat(6),role:'viewer',accepted:true},
  {subject:'b'.repeat(64),role:'editor',accepted:false}]};
 if(name==='list_project_members')return {items:[{subject:'a'.repeat(64),role:'owner',accepted:true},{subject:'b'.repeat(64),role:'editor',accepted:false}]};
 if(name==='list_project_invitations')return {items:[{projectId:'${modelId}',name:'协作项目',role:'viewer',invitedBy:'c'.repeat(64)}]};
 if(name==='list_deployments')return {items:[{deploymentId:'99999999-9999-4999-8999-999999999999',name:'客服推理服务',state:'running',updatedAt:now}],next_page:null};
 if(name==='read_deployment')return {state:'running',weightPreparation:{downloadedBytes:1024,totalBytes:4096,state:'downloading'},queue:{position:1}};
 if(name==='list_evaluations'&&window.loadingTest)return {items:[{cloudJobId:args.offset?'cccccccc-cccc-4ccc-8ccc-cccccccccccc':'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',state:'completed',benchmarkVersionId:'bmv_existing'}],nextOffset:args.offset?null:200};
 if(name==='list_evaluations'&&window.experimentTest)return {items:[{cloudJobId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',state:'completed',benchmarkName:'中文数学选择题',totalCases:128,updatedAt:'2026-12-12T10:30:00Z',targetId:'agh-12345678',benchmarkVersionId:'bmv_existing'},{cloudJobId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',state:'completed',benchmarkName:'中文数学选择题',totalCases:128,updatedAt:'2026-12-14T10:30:00Z',targetId:'agh-87654321',benchmarkVersionId:'bmv_existing'}],nextOffset:null};
 if(name==='list_evaluations')return {items:[{cloudJobId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'中文能力验证',state:'running',updatedAt:now}],nextOffset:null};
 if(name==='read_evaluation'&&window.completedReview)return {thinkingDiagnostics:{incompleteThinkingCases:1,warnings:[{severity:'warning',message:'合成评测截断提示'}]},caseResults:[{caseId:'fail-02',scoredResponseText:'',thinkingIncomplete:true,responseText:'raw'}],cloudJobId:args.cloudJobId,leaseId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',state:'completed',completedCases:12,totalCases:12,summaryMetrics:{exact_match:8/12}};
 if(name==='read_evaluation_cases'&&window.completedReview)return {items:[{caseId:'pass-01',verdict:'pass'},{caseId:'fail-02',verdict:'fail'}],nextOffset:null};
 if(name==='read_evaluation')return {state:'running',completedCases:24,totalCases:80,partialMetrics:{completedCases:24,totalCases:80,summaryMetrics:{accuracy:.75}}};
 if(name==='read_evaluation_cases')return {items:[{caseId:'case-01',verdict:'pass',responseText:'合成模型回答',latencyMs:128,usage:{total_tokens:40}}],nextOffset:args.offset===0?20:null};
 if(name==='list_project_benchmarks')return {items:[{benchmarkVersionId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',name:'中文测试题集',caseCount:12,snapshotDigest:'a'.repeat(64),scorer:'exact-text-v1'}],next_page:null};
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
window.completedTraining=(stale=false)=>{
 if(window.trainingFixtureReady)return;window.trainingFixtureReady=true;
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',runId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 plan={id:'prior-plan',revision:30,phase:'confirmed-draft',blockers:[],args:{action:'update',projectId:'${projectId}',modelId:'${modelId}',datasetId:'${modelId}',goal:'上一轮训练目标',successCriteria:'旧验收'}};
 tasks.set(id,{id,revision:2,session:'C',tool:'posttrain_training_prepare',title:'模型训练',args:{},run:{runId,specDigest:'c'.repeat(64),phase:'succeeded',kind:'training'},updatedAt:new Date().toISOString()});activeTaskId=id;
 refs.training.push({runId,phase:'succeeded',kind:'training',specDigest:'c'.repeat(64),projectId:'${projectId}',outputModelId:'${modelId}',remoteId:'99999999-9999-4999-8999-999999999999',datasetName:'已核实的训练数据集',name:'已完成的历史训练'});
 if(stale){window.staleTraining=true;const job=refs.training.at(-1);job.phase='running';delete job.outputModelId}
 catalogs.find(c=>c.query==='list_project_models').value.items.push({id:'66666666-6666-4666-8666-666666666666',name:'另一基础模型',ready_at:'2026-12-07',trainable:true});
 catalogs.find(c=>c.query==='list_datasets').value.items.push({id:'77777777-7777-4777-8777-777777777777',name:'另一训练集',samples:32,state:'ready',can_train:true,format:'alpaca-sft-v1'});nextRevision++;
};
window.externalEdit=goal=>{const task=tasks.get(activeTaskId);if(!task)throw Error('No shared draft');task.args.goal=goal;task.revision++;task.source='visual';nextRevision++};
let locale='zh-CN';const localeListeners=new Set(),localeCatalogs=new Map();window.setLocale=value=>{locale=value;for(const fn of localeListeners)fn()};let consoleEntry;const spaces=[{id:'C',title:'独立控制台任务'},{id:'D',title:'另一份任务'}];
const readDirectory=async(t,input)=>{if(window.unknownRead===t.args.query){window.unknownReadHeld=true;await new Promise(resolve=>window.releaseUnknownRead=resolve);return {state:'unknown'}}window.readStarts??=[];window.readStarts.push({name:t.args.query,args:t.args.args});if(t.args.query==='list_training_jobs'&&t.args.args.page===2&&window.holdTrainingNext){window.trainingNextHeld=true;await new Promise(resolve=>window.releaseTrainingNext=resolve)}if(window.blockQueries?.[t.args.query])await new Promise((resolve,reject)=>(window.blockedReads??=[]).push({name:t.args.query,resolve,reject}));if(window.failQueries?.[t.args.query])throw Error('SYNTHETIC_READ_FAILURE');if(t.args.query==='read_training_result'&&window.holdTrainingResults){window.trainingResultsHeld=true;await new Promise(resolve=>(window.trainingResultReleases??=[]).push(resolve))}if(t.args.query==='list_project_members'&&window.holdMembers){window.membersHeld=true;await new Promise(resolve=>window.releaseMembers=resolve);window.membersHeld=false}if(t.args.query==='read_training_observations'&&window.holdTrainer)await new Promise(resolve=>window.releaseTrainer=resolve);if(t.args.query==='read_workload_observation'&&window.holdAggregate)await new Promise(resolve=>window.releaseAggregate=resolve);if(t.args.query==='read_training_logs'&&window.holdLogs)await new Promise(resolve=>window.releaseLogs=resolve);if(t.args.query==='read_training_gpu_metrics'&&window.holdGpu)await new Promise(resolve=>window.releaseGpu=resolve);const structured=fixtureRead(t.args.query,t.args.args)
if(input.target && t.args.query==='list_projects' && structured.items?.some(p=>p.projectId===input.target.projectId)){
 const {kind,taskId,projectId}=input.target
 const observe=(name,args)=>{window.readStarts.push({name,args});return fixtureRead(name,args)}
 return {state:'completed',output:{result:{structured:{...structured,
 linkedObservation:observe('read_workload_observation',{kind,workloadId:taskId,projectId}),
 linkedDetail:observe('read_'+kind,kind==='deployment'?{deploymentId:taskId,projectId}:{cloudJobId:taskId,projectId})}}}}
}
return {state:'completed',output:{result:{structured}}};}
async function trainingStep(t){
const before=tasks.get(t.taskId);
if(t.action==='save'){const task={id:t.taskId,revision:t.expectedRevision+1,tool:t.tool,args:structuredClone(t.args),title:t.tool==='posttrain_eval_prepare'?'评测题集':'训练草案',source:'visual',session:t.session,updatedAt:new Date().toISOString()};if(t.tool==='posttrain_plan'){plan??={id:crypto.randomUUID(),revision:0};plan={...plan,id:!before&&t.args.action==='start'?crypto.randomUUID():plan.id,revision:plan.revision+1,phase:'draft-ready',blockers:['需要重新校验'],args:structuredClone(t.args)}}tasks.set(task.id,task);activeTaskId=task.id;nextRevision++;const savedPlanRevision=plan?.revision??null;if(window.prevalidatedRefresh&&t.tool==='posttrain_plan'){plan.revision+=3;plan.blockers=[];}return {state:'completed',output:{task,planRevision:savedPlanRevision}}}if(t.action==='invoke'&&t.tool==='posttrain_plan'&&plan){if(t.args.action!=='start'&&t.args.expectedRevision!==plan.revision)throw Error('POSTTRAIN_REVISION_CONFLICT');if(t.args.action!=='confirm'&&window.holdSubmitCheck){t.retryingRecipe=window.coldRecipe;window.submitCheckHeld=true;await new Promise(resolve=>window.releaseSubmitCheck=resolve);t.retryingRecipe=false}
 if(t.args.action!=='confirm'){window.submitCheckValidated=true;if(window.refreshBindingOnCheck)binding={...binding,...(window.changeBindingIdentity?{activationId:'different-activation'}:{})};if(window.refreshBindingOnCheck&&!window.changeBindingIdentity)for(const notify of bindingSubscribers)notify();if(window.failSubmitCheck)throw Error('SYNTHETIC_VALIDATION_UNAVAILABLE');}
 const {action,confirmation,expectedRevision,...values}=t.args;plan={...plan,revision:plan.revision+1,phase:window.validationUnavailable||window.validationBlocked?'blocked':action==='confirm'?'confirmed-draft':'draft-ready',blockers:window.validationUnavailable?['平台查询未完成，尚无法判断训练配置是否有效；请重试或检查权限。']:window.validationBlocked?['基础模型版本未就绪或不在当前查询页；请核对页码']:[],missing:[],checks:[...(window.validationUnavailable?[{id:'project',label:'查询训练输入、数据与配方',state:'error',failure:{query:'list_training_recipes',code:window.coldRecipe?'recipe_observation_unavailable':'MCP_HTTP_ERROR',status:503}}]:[]),{id:'identity',label:'连接项目平台',state:'done'},{id:'validate',label:'校验版本与训练资格',state:window.validationUnavailable?'pending':window.validationBlocked?'error':'done'}],args:{...values,action:'update'}};
 tasks.set(t.taskId,{...before,args:{...plan.args,expectedRevision:plan.revision},revision:before.revision+1,updatedAt:new Date().toISOString()});activeTaskId=t.taskId;nextRevision++;
 return {state:'completed',output:{result:{structured:{id:plan.id,revision:plan.revision,phase:plan.phase,blockers:plan.blockers,missing:plan.missing,checks:plan.checks}}}};
}
if(t.action==='invoke'&&t.tool==='posttrain_training_prepare'&&plan){if(window.holdSubmitPrepare){window.submitPrepareHeld=true;await new Promise(resolve=>window.releaseSubmitPrepare=resolve)}
 if(plan.phase!=='confirmed-draft')throw Error('CONFIRMED_TRAINING_PLAN_REQUIRED');const runId=crypto.randomUUID(),digest='d'.repeat(64);
 tasks.set(t.taskId,{...before,run:{runId,specDigest:digest,phase:'prepared',kind:'training'},canExecute:true,updatedAt:new Date().toISOString()});activeTaskId=t.taskId;nextRevision++;
 refs.training.push({runId,phase:'prepared',kind:'training',specDigest:digest,projectId:plan.args.projectId,name:'新的训练请求'});
 return {state:'completed',output:{result:{structured:{id:runId,digest,phase:'prepared',kind:'training',spec:{...plan.args,planId:plan.id,...(window.swapPreparedConfig?{modelId:'66666666-6666-4666-8666-666666666666'}:{})}}}}};
}
}
const ctx={agnes:{workspace:{list:async()=>({items:window.projects??[{path:'/synthetic/AGH',workspaceId:'route-project',name:'AGH',available:true}]}),ensure:async name=>{window.projects??=[];const workspace=window.projects.find(r=>r.name===name)??{path:'/synthetic/'+name,workspaceId:'post-training-project',name,available:true};if(!window.projects.includes(workspace))window.projects.push(workspace);return {workspace}}},session:{list:async({q})=>({items:window.chatSessions?.has(q.text)?[{sessionId:q.text,...window.chatTitles?.get(q.text)}]:[]}),rename:async(id,title)=>{window.chatTitles??=new Map();window.chatTitles.set(id,{title,titleSource:'user'});return {title,archived:false}}},createSession:async options=>{window.chatCreates??=[];window.chatCreates.push(options);window.chatSessions??=new Map();if(!window.chatSessions.has(options.sessionKey))window.chatSessions.set(options.sessionKey,{id:options.sessionKey});const session=window.chatSessions.get(options.sessionKey);session.followUp=async()=>{throw Error('USER_INPUT_MUST_NOT_BE_FABRICATED')};if(window.failCreation){window.failCreation=false;throw Error('SYNTHETIC_CREATE_RESPONSE_LOST')}return session},call:async()=>({decisions:window.nativeDecision?[{handle:{id:window.nativeDecision.id}}]:[]}),services:{call:async(name)=>{if(name==='posttrain.assist.session'&&!window.oldAssistant)return {protocol:'ordinary-v1',sessionId:readiness.sessionId};throw Error('SESSION_QUERY_NOT_ALLOWED_IN_CONSOLE')},effect:async(name,input,options)=>{window.effectCalls.push({name,input,session:true});if(name==='posttrain.assist.start'){window.chatAttempts.push({id:options.sessionId,input,...options});window.chatInputs.set(options.operationId,{id:options.sessionId,input,...options});if(window.failAssistance)throw Error('SYNTHETIC_LOST_RESPONSE');return {queued:true}}if(name==='posttrain.console.link'){const ticketId=crypto.randomUUID(),operationId=crypto.randomUUID();tickets.set(ticketId,{connect:input.workspaceId||'S-'+readiness.sessionId,sessionId:readiness.sessionId});if(window.holdLink){window.linkHeld=true;await new Promise(resolve=>window.releaseLink=resolve)}return {output:{ticketId,operationId,service:'posttrain.console.connect'}}};throw Error('UNEXPECTED_SESSION_EFFECT')}}},session:{readiness:{getSnapshot:()=>readiness,subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)}}},availability:{getSnapshot:()=>binding,subscribe:fn=>{bindingSubscribers.add(fn);return()=>bindingSubscribers.delete(fn)}},theme:{getSnapshot:()=>document.documentElement.dataset.theme||'light',subscribe:fn=>{window.addEventListener('fixture-theme',fn);return()=>window.removeEventListener('fixture-theme',fn)}},locale:{t:(key,vars)=>{const catalogs=[...localeCatalogs.values()].reverse();const template=catalogs.map(c=>c[locale]?.[key]).find(v=>v!==undefined)??catalogs.map(c=>c.en?.[key]).find(v=>v!==undefined)??key;return template.replace(/\\{(\\w+)\\}/g,(match,name)=>vars&&Object.hasOwn(vars,name)?String(vars[name]):match)},getSnapshot:()=>locale,subscribe:fn=>{localeListeners.add(fn);return()=>localeListeners.delete(fn)},register:(namespace,catalog)=>{localeCatalogs.set(namespace,catalog);return()=>localeCatalogs.delete(namespace)},bind:namespace=>(key,vars)=>{const template=localeCatalogs.get(namespace)?.[locale]?.[key]??localeCatalogs.get(namespace)?.en?.[key]??key;return template.replace(/\\{(\\w+)\\}/g,(match,name)=>vars&&Object.hasOwn(vars,name)?String(vars[name]):match)}},effect:fn=>disposed.push(fn()),homeEntries:{register:value=>{consoleEntry=value;disposed.push(()=>consoleEntry=undefined);return()=>consoleEntry=undefined}},workbenchPanels:{register:value=>{entry=value;disposed.push(()=>{entry=undefined});return()=>{entry=undefined}}},profile:{services:{effect:async(name,input,options)=>{
window.effectCalls.push({name,input});
if(name==='posttrain.experiments.save'){
 const prior=window.experiments?.find(r=>r.id===input.experimentId)
 if(input.expectedRevision!==(prior?.revision??0))throw Error('EXPERIMENT_REVISION_CONFLICT')
 const row={...input,decision:input.decision??prior?.decision??'undecided',id:input.experimentId,updatedAt:new Date().toISOString(),revision:input.expectedRevision+1,rounds:input.rounds.map(r=>({...r,lineageVerified:true,outputModelId:'22222222-2222-4222-8222-222222222222'})),decisions:[...(prior?.decisions??[]),...(!input.decision||input.decision==='undecided'?[]:[{...input,recordedAt:new Date().toISOString()}])]}
 window.experiments=[row,...(window.experiments??[]).filter(r=>r.id!==row.id)]
 return {state:'completed',output:row}
}
if(name==='posttrain.assist.retry'){
 const ref=refs.training.find(r=>r.assistanceId===input.assistanceId)
 if(!ref||input.workspaceId!=='C'||!input.loginEpoch)throw Error('ASSIST_ACCESS_DENIED')
 ref.assistanceId=crypto.randomUUID()
 window.assistance.push({id:ref.assistanceId,runId:ref.runId,launchProtocol:'host-v1',launchPending:true})
 nextRevision++
 return {state:'completed',output:{id:ref.assistanceId,launchProtocol:'host-v1'}}
}
if(name==='posttrain.assist.launch'){
 const row=window.assistance.find(r=>r.id===input.assistanceId);if(!row)throw Error('ASSIST_ACCESS_DENIED');
 if(input.stage==='failed'){row.state='connection-failed';row.error='ASSIST_CHAT_CREATION_FAILED';return {state:'completed',output:{}}}
 if(input.stage==='prepare'){row.error=null;row.launchSessionId??=crypto.randomUUID();row.launchCwd??=input.cwd;row.title??=(input.locale==='en'?'Training':'训练')+' · '+row.runId.slice(0,8)}
 else{if(input.sessionId!==row.launchSessionId)throw Error('ASSIST_CONVERSATION_CONFLICT');row.sessionId=input.sessionId;row.state=input.stage==='submitted'?'handed-off':'waiting-agent';if(input.stage==='submitted')row.launchPending=false}
 nextRevision++;return {state:'completed',output:{sessionId:row.launchSessionId,cwd:row.launchCwd,agent:'@agh/posttrain-plugin#task-assistant',title:row.title,alreadyQueued:row.launchPending===false}};
}
if(name==='posttrain.assist.action'){const row=window.assistance.find(r=>r.id===input.assistanceId);if(input.action==='read')row.unread=false;if(input.action==='stop')row.state='stopped';nextRevision++;return {state:'completed',output:row};}
if(name==='posttrain.auth.history'){
  const row=window.historyRows.find(r=>r.id===input.accountId)
  if(input.action==='rename')row.alias=input.alias
  else window.historyRows=window.historyRows.filter(r=>r!==row)
  return {state:'completed',output:{updated:true}}
}
if(name==='posttrain.auth.login'){if(JSON.stringify(input).includes('synthetic-browser-token'))throw Error('PLAINTEXT_IN_SERVICE_INPUT');if(window.denySwitch)return {state:'completed',output:{state:'failed',code:'LOGIN_VERIFICATION_FAILED'}};if(loggedIn&&!input.useCurrent)window.alternateAccount=!input.useCached;window.loginRoute=input.region;loggedIn=true;return {state:'completed',output:{region:input.region,state:'authenticated',authenticated:true,epoch:window.alternateAccount?'fixture-b':'fixture',subject:(window.alternateAccount?'b':'a').repeat(64)}}}
if(name==='posttrain.auth.logout'){loggedIn=false;return {state:'completed',output:{authenticated:false,state:'logged-out'}}}
if(name==='posttrain.console.selectproject'){
 window.savedProjects??={};window.savedProjects[window.alternateAccount?'b':'a']=input.projectId;nextRevision++
 return {state:'completed',output:{saved:true}}
}
if(name==='posttrain.console.open')return {state:'completed',output:{workspace:spaces[0]}};
if(name==='posttrain.console.connect'){if(window.refuseLink)return {state:'failed',code:'CONSOLE_SESSION_HAS_RECORDS'};const id=tickets.get(input.ticketId)?.connect;if(!spaces.some(s=>s.id===id))spaces.push({id,title:'会话任务 · '+tickets.get(input.ticketId)?.sessionId,sourceSessionId:tickets.get(input.ticketId)?.sessionId});return {state:'completed',output:{workspace:spaces.find(s=>s.id===id)}}};
if(name==='posttrain.console.create'){const workspace={id:crypto.randomUUID(),title:input.title};spaces.push(workspace);return {state:'completed',output:{workspace}}}
if(name==='posttrain.console.ingest'&&window.ingestError){
 const error=window.ingestError;window.ingestError='';return {state:'completed',output:{error}}
}
if(name==='posttrain.console.ingest'&&window.holdIngest){
 await new Promise(resolve=>window.releaseIngest=resolve)
 window.holdIngest=false
 return {state:'completed',output:{error:'UI_INPUT_INVALID'}}
}
if(name==='posttrain.console.ingest'){
 const total=input.gzipSize??input.size, received=input.offset+atob(input.data).length;
 return {state:'completed',output:{received,total,path:received===total?'posttrain-file://'+input.fileId+'/'+input.name:null}};
}
if(name==='posttrain.console.training'){
 const {taskId,workspaceId:session,expectedRevision,args}=input
 const t={taskId,session,expectedRevision,args,tool:'posttrain_plan',operationId:options.operationId}
 if((tasks.get(taskId)?.revision??0)!==expectedRevision)throw Error('UI_REVISION_CONFLICT')
 if(input.action==='validate'){
   if(input.save)await trainingStep({...t,action:'save'})
   t.action='invoke'
   t.args={...args,action:plan?'update':'start',expectedRevision:plan?.revision}
   tickets.set(options.operationId,t)
   try{
     if(window.prevalidatedRefresh){
       window.submitCheckHeld=true;await new Promise(resolve=>window.releaseSubmitCheck=resolve)
     }else await trainingStep(t)
   }finally{tickets.delete(options.operationId)}
   const checked=structuredClone(plan)
   if(window.changePlanAfterValidation)plan.revision++
   return {state:'completed',output:{task:tasks.get(taskId),plan:checked}}
 }
 if(plan.id!==input.planId||plan.revision!==input.planRevision)return {state:'completed',output:{error:'TRAINING_CONFIGURATION_CHANGED'}}
 await trainingStep({...t,action:'invoke',args:{...args,action:'confirm',expectedRevision:plan.revision}})
 const preparedId=crypto.randomUUID()
 const prepare={taskId:preparedId,session,tool:'posttrain_training_prepare',args:{},expectedRevision:0}
 await trainingStep({...prepare,action:'save'})
 const response=await trainingStep({...prepare,action:'invoke'})
 return {state:'completed',output:{task:tasks.get(preparedId),planRevision:plan.revision,...response.output}}
}
if(name==='posttrain.console.bind'&&input.prepareRetirement){
 const {taskId,workspaceId:session,args,tool,operationId}=input
 if(tool!=='posttrain_cloud_prepare'||args.request.operation!=='model-release'||input.expectedRevision!==0)throw Error('BAD_REVIEW')
 const run={runId:crypto.randomUUID(),specDigest:'e'.repeat(64),phase:'prepared',kind:'cloud',operation:'model-release'}
 tasks.set(taskId,{id:taskId,session,tool,revision:7,args,run,canExecute:true,updatedAt:new Date().toISOString()})
 const ticketId=crypto.randomUUID()
 tickets.set(ticketId,{...input,session,tool:'posttrain_cloud_execute',expectedRevision:7,args:{runId:run.runId,specDigest:run.specDigest}})
 return {state:'completed',output:{preparedRevision:7,review:args.request,ticketId,operationId,service:'posttrain.ui.execute'}}
}
if(name==='posttrain.console.bind'&&input.prepareBenchmark){
 const {taskId,args,operationId}=input,ticketId=crypto.randomUUID(),runId=crypto.randomUUID(),specDigest='a'.repeat(64)
 window.freezeRun=runId
 tasks.set(taskId,{id:taskId,args,run:{runId,specDigest,phase:'prepared'}})
 tickets.set(ticketId,{...input,session:input.workspaceId,tool:'posttrain_cloud_execute',args:{runId,specDigest}})
 return {state:'completed',output:{ticketId,operationId,service:'posttrain.ui.execute'}}
}
if(name==='posttrain.console.bind'){const ticketId=crypto.randomUUID();tickets.set(ticketId,{...input,session:input.workspaceId});return {state:'completed',output:{ticketId,operationId:input.operationId,service:input.action==='invoke'&&formCatalog.some(tool=>tool.name===input.tool&&tool.approval)?'posttrain.ui.execute':'posttrain.ui.local'}}}
const t=tickets.get(input.ticketId);if(!t||!spaces.some(s=>s.id===t.session))throw Error('SCOPE_MISMATCH');
if(t.action==='invoke'&&(t.tool==='posttrain_training_submit'||t.tool==='posttrain_upload_execute'||(window.artifactTest||t.args.runId===window.freezeRun||t.args.runId===window.chatRun)&&t.tool==='posttrain_cloud_execute')){
 if(document.querySelector('dialog.pt-artifact-dialog')?.open)throw Error('ARTIFACT_MODAL_BLOCKS_NATIVE_APPROVAL')
 if(document.querySelector('dialog.pt-task-drawer')?.open)throw Error('PLUGIN_MODAL_BLOCKS_NATIVE_APPROVAL');
 if(!t.decision){t.decision={id:crypto.randomUUID()};window.nativeDecision=t.decision;const modal=document.createElement('div');modal.setAttribute('role','dialog');modal.setAttribute('aria-label','合成原生审批');modal.style.cssText='position:fixed;inset:20%;z-index:999999;background:Canvas;color:CanvasText;padding:24px';for(const label of ['允许一次','拒绝']){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{t.answer=label==='允许一次';window.nativeDecision=null;modal.remove()};modal.append(b)}document.body.append(modal);return {state:'approval-required',decision:t.decision};}
 if(t.answer===undefined)return {state:'approval-required',decision:t.decision};
 if(!t.answer)return {state:'refused'};
 if(window.holdSubmitDispatch){window.submitDispatchHeld=true;await new Promise(resolve=>window.releaseSubmitDispatch=resolve)}
 if(window.submitResponseUnknown)return {state:'unknown'};
 if(window.queueFull)return t.receipt={state:'completed',output:{result:{structured:{id:t.args.runId,phase:'rejected',lastError:'queue_full',errorEvidence:{code:'queue_full',details:{queueDepth:30,maxQueueDepth:30,retryAfterSeconds:25}}}}}};
 if(t.tool==='posttrain_upload_execute'){
  const task=tasks.get(t.taskId)
  if(task.run.runId!==t.args.runId||task.run.specDigest!==t.args.specDigest)throw Error('UPLOAD_CHANGED')
  task.run.phase='ready';task.canExecute=false
  if(window.verifyUpload){
   task.run.phase='verifying'
   window.pendingUpload={id:task.run.runId,kind:'upload',spec:task.args,phase:'verifying'}
   return t.receipt={state:'completed',output:{result:{structured:window.pendingUpload}}}
  }
  return t.receipt={state:'completed',output:{result:{structured:{id:task.run.runId,kind:'upload',phase:'ready',spec:task.args,dataset:{id:'dataset-eval',state:'ready',format:'benchmark-cases-v1'}}}}}
 }
 if(t.tool==='posttrain_cloud_execute'){
  const task=tasks.get(t.taskId),review=task.args.request
  if(t.args.specDigest!==task.run.specDigest||t.args.runId!==task.run.runId)throw Error('WRONG_ARTIFACT')
  if(review.operation==='chat'){
   task.run.phase='succeeded';task.canExecute=false
   return t.receipt={state:'completed',output:{result:{structured:{...t.args,operation:'chat',projectId:review.projectId,phase:'succeeded',observation:{reply:'合成回复',reasoning_content:'合成思考',replyTruncated:false}}}}}
  }
  if(review.operation==='model-release'){
   if(t.expectedRevision!==task.revision)throw Error('STALE_REVISION')
   if(window.rejectRetirement){
    task.run.phase='rejected';task.canExecute=false
    const receipt={...t.args,review,operation:review.operation,projectId:review.projectId,phase:'rejected',lastError:'not_found'}
    refs.cloud.push(receipt)
    return t.receipt={state:'completed',output:{result:{structured:receipt}}}
   }
   task.run.phase='retired';task.canExecute=false
   window.retiredVersions.push(review.modelVersionId)
   const receipt={...t.args,review,operation:review.operation,projectId:review.projectId,phase:'retired',remoteId:review.modelVersionId}
   refs.cloud.push(receipt)
   return t.receipt={state:'completed',output:{result:{structured:receipt}}}
  }
  if(review.operation==='freeze-benchmark'){
   task.run.phase='ready';task.canExecute=false
   return t.receipt={state:'completed',output:{result:{structured:{runId:t.args.runId,phase:window.rejectBenchmark?'rejected':'ready',remoteId:window.rejectBenchmark?null:'bmv_created',operation:review.operation,review}}}}
  }
  const receiptRef=crypto.randomUUID()
  window.currentArtifactReceipt=receiptRef
  return t.receipt={state:'completed',output:{result:{structured:{...t.args,review:window.mismatchArtifact?{...review,artifactId:"other.json"}:review,operation:review.operation,phase:'succeeded',observation:{receiptRef}}}}}
 }
 return acceptTraining(t);
}
const before=tasks.get(t.taskId);if((before?.revision??0)!==t.expectedRevision)return {state:'refused',code:'UI_REVISION_CONFLICT'};
if(t.action==='invoke'&&t.tool==='posttrain_project_read')throw Error('READ_DISPATCHED_AS_EFFECT');
if(t.action==='save'||t.tool==='posttrain_plan'||t.tool==='posttrain_training_prepare')return trainingStep(t)
if(t.action==='invoke'&&t.tool==='posttrain_execution_status'&&window.pendingUpload){
 if(window.pendingUpload.id!==t.args.runId)throw Error('WRONG_UPLOAD')
 if(window.verifyUpload){window.verifyUpload=false;return {state:'completed',output:{result:{structured:window.pendingUpload}}}}
 return {state:'completed',output:{result:{structured:{...window.pendingUpload,phase:'ready',dataset:{id:'dataset-eval',format:'benchmark-cases-v1',state:'ready'}}}}}
}
if(t.action==='invoke'&&t.tool==='posttrain_upload_prepare'){
 const runId=crypto.randomUUID(),digest='a'.repeat(64)
 tasks.set(t.taskId,{...before,run:{runId,phase:'prepared',specDigest:digest,kind:'upload'},canExecute:true})
 activeTaskId=t.taskId;nextRevision++
 return {state:'completed',output:{result:{structured:{id:runId,digest,phase:'prepared',kind:'upload',spec:{...t.args,conversion:{inputFormat:t.args.inputFormat}}}}}}
}
if(t.action==='invoke'&&t.tool==='posttrain_cloud_prepare'){
 if(window.holdCloudPrepare)await new Promise(resolve=>window.releaseCloudPrepare=resolve)
 const runId=crypto.randomUUID(),digest='e'.repeat(64),operation=t.args.request.operation;
 if(window.artifactTest&&operation==='model-release')throw Error('UNEXPECTED_SEPARATE_PREPARATION')
 if(window.artifactTest&&operation.startsWith('artifact-')){
  tasks.set(t.taskId,{id:t.taskId,session:t.session,tool:t.tool,revision:1,args:t.args,run:{runId,specDigest:digest,phase:'prepared',kind:'cloud'},canExecute:true,updatedAt:new Date().toISOString()})
  return {state:'completed',output:{result:{structured:{runId,specDigest:digest,phase:'prepared',operation,review:t.args.request}}}}
 }
 tasks.set(t.taskId,{...before,run:{runId,specDigest:digest,phase:'prepared',kind:'cloud'},canExecute:true,updatedAt:new Date().toISOString()});activeTaskId=t.taskId;nextRevision++;
 if(operation==='chat')window.chatRun=runId
 if(operation==='freeze-benchmark'){
  window.freezeRun=runId
  return {state:'completed',output:{result:{structured:{runId,specDigest:digest,operation,phase:'prepared',review:t.args.request}}}}
 }
 refs.cloud.push({runId,phase:'prepared',operation,projectId:t.args.request.projectId,name:operation,specDigest:digest});
 return {state:'completed',output:{result:{structured:{id:runId,digest,phase:'prepared',operation,review:t.args.request}}}};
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
window.queries.push({name,input,scope});
if(name==='posttrain.console.lookup'){
 if(!spaces.some(s=>s.id===input.workspaceId))throw Error('SCOPE_MISMATCH')
 if(input.query==='list_project_members'&&window.memberFailure)return {result:{isError:true,structured:{code:'PROJECT_READ_FORBIDDEN'}}}
 if(['read_training_form','read_deployment_form','read_evaluation_form'].includes(input.query)){
  const {projectId,sources}=input.args
  const parts=await Promise.all(sources.map(async query=>{
   const paged=['list_project_models','list_datasets','list_deployments','list_project_benchmarks'].includes(query)
   const args=query==='list_base_models'?{page:1,availability:input.query==='read_training_form'?'prepared':'deployable'}:paged?{projectId,page:1}:{projectId}
   try{
    const read=await readDirectory({args:{query,args}},input)
    if(read.state==='completed')return [query,{value:read.output.result.structured}]
   }catch{}
   return [query,{code:'QUERY_UNAVAILABLE'}]
  }))
  return {result:{structured:Object.fromEntries(parts)}}
 }
 const read=await readDirectory({args:{query:input.query,args:input.args}},input)
 if(read.state!=='completed')throw Error('READ_FAILED')
 return read.output
}
if(name==='posttrain.auth.receipt'){
 if(input.receiptRef!==window.currentArtifactReceipt||input.workspaceId!=='C')throw Error('BAD_RECEIPT')
 window.currentArtifactReceipt=null
 const {subtle}=crypto,enc=new TextEncoder(),base64=v=>btoa(String.fromCharCode(...new Uint8Array(v)))
 const pub=await subtle.importKey('spki',Uint8Array.from(atob(input.publicKey),c=>c.charCodeAt(0)),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt'])
 const secret=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12))
 const aes=await subtle.importKey('raw',secret,'AES-GCM',false,['encrypt'])
 const data=await subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(input.receiptRef)},aes,enc.encode('https://synthetic.myqcloud.com/config.json'))
 return {kind:'download',key:base64(await subtle.encrypt({name:'RSA-OAEP'},pub,secret)),data:base64(data),iv:base64(iv),expiresAt:Date.now()+(window.expiredArtifact?-1000:300000)}
}
if(name==='posttrain.assist.inbox')return {items:window.assistance.filter(r=>r.unread||r.launchPending)};if(name==='posttrain.assist.read')return {items:window.assistance};if(name==='posttrain.console.list')return {workspaces:spaces};if(name==='posttrain.console.catalog'){
 if(window.holdCatalog)await new Promise(resolve=>window.releaseCatalog=resolve)
 return {tools:formCatalog,queries:[]}
}
if(name==='posttrain.assist.recoverhandoff'){
 const ticket=tickets.get(input.ticketId)
 if(!ticket?.delayedAssistance||ticket.operationId!==input.operationId||ticket.session!==input.workspaceId)throw Error('UNEXPECTED_ASSISTANCE_RECOVERY')
 if(!window.acceptanceAvailable)return {state:'pending'}
 if(!window.assistance.includes(ticket.delayedAssistance))window.assistance.push(ticket.delayedAssistance)
 return {state:'accepted',assistance:ticket.delayedAssistance}
}
if(name==='posttrain.experiments.read'){
 if(window.holdExperiments)await new Promise(resolve=>window.releaseExperiments=resolve);
 if(input.experimentId)return {items:(window.experiments??[]).filter(r=>r.id===input.experimentId)};
 if(!input.baselineJobId){
  const summaries=(window.experiments??[]).map(({id,title,revision,updatedAt,rounds})=>({id,title,revision,updatedAt,roundCount:rounds.length}))
  if(!input.cursor&&window.pageExperiments&&summaries.length)return {items:[],nextCursor:summaries[0].id};
  return {items:summaries,nextCursor:null}
 }
 if(window.comparisonBlocked)return {comparable:false,reasons:['逐题结果不完整或 caseId 未完全对齐。'],baseline:{cloudJobId:input.baselineJobId},candidate:{cloudJobId:input.candidateJobId}};
 const rows=Array.from({length:128},(_,i)=>{
  const a=Number(i>=12&&i<33||i>=118),b=Number(i<33);
  return {caseId:'case-'+String(i+1).padStart(3,'0'),baseline:{score:a,observedModel:'baseline',finish_reason:'stop'},candidate:{score:b,observedModel:'candidate',finish_reason:'stop'},delta:b-a}
 }).filter(r=>(!input.caseSearch||r.caseId.includes(input.caseSearch))&&(!input.caseFilter||input.caseFilter==='all'||input.caseFilter===(r.delta>0?'improved':r.delta<0?'regressed':'unchanged')));
 const offset=input.offset??0;
 return {comparable:true,modelEvidence:{baseline:'11111111-1111-4111-8111-111111111111',candidate:'22222222-2222-4222-8222-222222222222'},reasons:[],caseCount:128,benchmarkVersionId:'bmv_existing',scorer:'choice',statistics:{binary:true,baseline:31/128,candidate:33/128,improved:12,regressed:10,unchanged:106,unscored:0,latency:{count:128,baseline:25600,candidate:23040},tokens:{count:123,baseline:9600,candidate:9400}},snapshotDigest:'a'.repeat(64),baseline:{cloudJobId:input.baselineJobId,summaryMetrics:{accuracy:31/128}},candidate:{cloudJobId:input.candidateJobId,summaryMetrics:{accuracy:33/128}},rows:rows.slice(offset,offset+100),offset,filteredCount:rows.length,nextOffset:rows.length>offset+100?offset+100:null}
}
 if(name==='posttrain.auth.status'&&window.holdLogin)await new Promise(resolve=>window.releaseLogin=resolve);
 if(name==='posttrain.auth.status'&&window.loginFailure)throw Error('SYNTHETIC_CONNECTION_LOST');
 if(name==='posttrain.auth.accounts')return {revision:crypto.randomUUID(),items:(window.historyRows||[]).map(row=>({...row,state:loggedIn?row.state:'verify'}))}
 if(name==='posttrain.auth.status')return {region:window.loginRoute,defaultWorkspaceId:window.resumeWorkspace, state:loggedIn?'authenticated':'logged-out',authenticated:loggedIn,subject:loggedIn?(window.alternateAccount?'b':'a').repeat(64):null,persistence:'memory',epoch:window.alternateAccount?'fixture-b':'fixture'};
if(name==='posttrain.auth.challenge')return {challengeId:crypto.randomUUID(),publicKey:${safe(loginPublicKey)}};
if(name==='posttrain.console.read'){if(window.pauseFirstSnapshot){window.pauseFirstSnapshot=false;await new Promise(resolve=>window.continueSnapshot=resolve)}window.selectedReadTask=input.taskId;const snapshot=makeSnapshot(input.workspaceId);snapshot.controls.lastProjectId=window.savedProjects?.[window.alternateAccount?"b":"a"];if(window.changePlanAfterValidation&&window.submitCheckValidated&&plan?.phase==='draft-ready'){plan.revision++;window.changePlanAfterValidation=false}if(input.runId)snapshot.controls.detail={runId:input.runId,kind:'training',phase:refs.training.find(r=>r.runId===input.runId)?.phase??'succeeded',result:refs.training.find(r=>r.runId===input.runId)?.phase==='succeeded'?{versionId:'${modelId}'}:null,projectId:'${projectId}',configuration:window.receiptTest?{projectId:'${projectId}',projectName:'示例训练项目',modelName:'示例模型',datasetName:'long-training-dataset-name-with-version-and-project-id.jsonl',recipeId:'sft-lora-v1',trainingObjective:'sft',updateMethod:'lora',goal:'提升客服回答一致性',successCriteria:'以真实评测结果核验',trainingOptions:{learning_rate:0,num_train_epochs:3,max_steps:50,lora_rank:8}}:{modelName:'示例模型',goal:'合成目标'}};if(window.contract1445&&input.runId==='abababab-abab-4bab-8bab-abababababab')snapshot.controls.detail={runId:input.runId,kind:'cloud',operation:'freeze-benchmark',phase:window.importReady?'ready':'downloading',projectId:'${projectId}',benchmarkImportId:'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd',observation:fixtureRead('read_benchmark_import',{importId:'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd'})};if(window.receiptTest&&snapshot.controls.detail)snapshot.controls.detail.result=window.receiptMissingResult?null:{versionId:'${modelId}',kind:'manifest-receipt',resourceReleased:false,platform:{model_version_id:'${modelId}'}};if(hold&&input.workspaceId==='C'){hold=false;window.held=true;await new Promise(resolve=>release=resolve)}return snapshot}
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
 window.refuseHistorical=()=>{
  const ref=refs.training.find(r=>r.name==='已完成的历史训练')
  ref.assistanceId=crypto.randomUUID()
  operations.set(ref.assistanceId,{state:'refused',code:'HANDOFF_TARGET_UNAVAILABLE'})
  nextRevision++
  return ref.assistanceId
 }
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
   const ref=refs.training.find(r=>r.assistanceId===input.taskRef)
   if(ref){delete ref.assistanceId;nextRevision++}
   operations.set(operationId,{state:'completed',sessionId:'ordinary-'+input.taskRef})
   return operations.get(operationId)
  }
 }
}
apply(ctx);if(!entry||entry.edge!=='right'||entry.id!=='posttrain-workbench')throw Error('RIGHT_PANEL_MISSING');if(!entry.when({data:{session:{id:'A'}}}))throw Error('SESSION_PANEL_HIDDEN');if(entry.when({}))throw Error('PANEL_VISIBLE_WITHOUT_SESSION');window.panelRegistered=()=>Boolean(entry);const root=createRoot(document.getElementById('root'));root.render(h(entry.component));window.openPage=(id,selection)=>{if(id!==consoleEntry.id)throw Error('UNKNOWN_PAGE');root.render(h(consoleEntry.component,{context:{selection}}))};window.openConsole=id=>window.openPage('posttrain-workbench',{workspaceId:id});window.openProgress=()=>root.render(h(entry.component));
window.addUrlBenchmark=()=>{refs.cloud.push({runId:'abababab-abab-4bab-8bab-abababababab',operation:'freeze-benchmark',phase:'downloading',projectId:'${projectId}',benchmarkImportId:'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd',name:'网址导入测试',specDigest:'a'.repeat(64)});nextRevision++};window.update=()=>{nextRevision++};window.holdNext=()=>{hold=true;window.held=false};window.switchSession=id=>{readiness=id?{status:'ready',sessionId:id,epoch:(readiness.epoch??0)+1}:{status:'no-session',epoch:(readiness.epoch??0)+1};for(const fn of subscribers)fn()};window.releaseOld=()=>release?.();window.dispose=()=>{root.unmount();for(const off of disposed)off?.()};
</script></body></html>`
const assets = new Map([
  ['/', ['text/html', pageHtml]],
  ['/react.js', ['text/javascript', react]],
  ['/ui.js', ['text/javascript', ui]],
  ['/plugin.js', ['text/javascript', client]],
  [
    '/host.js',
    ['text/javascript', `export const homeNavigation={open:(id,selection)=>window.openPage(id,selection)}`],
  ],
])
const server = createServer((request, response) => {
  const asset = assets.get(new URL(request.url, 'http://localhost').pathname)
  if (!asset) return response.writeHead(404).end()
  response.writeHead(200, {
    'Content-Type': asset[0],
    'Content-Security-Policy':
      "default-src 'none'; script-src 'self' 'nonce-fixture'; style-src 'nonce-fixture'; connect-src 'self'; img-src 'none'",
  })
  response.end(asset[1])
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
if (flags['serve-only']) {
  console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, output }))
  await new Promise(() => {})
}
async function historicalVersionChecks(page, theme, width) {
  await page.evaluate(() => {
    window.remoteHistoryMode = true
    window.holdTrainingResults = true
    window.failHistoricalResult = true
    window.openConsole('C')
  })
  await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
  assert.equal(
    await page.evaluate(() => window.trainingResultsHeld === true),
    false,
    'Training lists do not eagerly fetch every historical result',
  )
  await page.getByRole('button', { name: '读取输出版本', exact: true }).nth(0).click()
  await page.getByRole('button', { name: '读取输出版本', exact: true }).nth(1).click()
  await page.waitForFunction(() => window.trainingResultsHeld === true)
  await page.getByText('正在读取输出版本…', { exact: true }).nth(1).waitFor()
  assert.equal(
    await page.getByText('正在读取输出版本…', { exact: true }).count(),
    2,
    'Only the two explicitly requested historical jobs are read',
  )
  assert.equal(await page.locator('tr[data-training-output-id]').count(), 0)
  await page.evaluate(() => {
    window.holdTrainingResults = false
    for (const release of window.trainingResultReleases ?? []) release()
  })
  const first = page.locator('tr[data-training-output-id="' + modelId + '"]')
  await first.waitFor()
  await page.getByText('输出版本读取失败，可刷新重试', { exact: true }).waitFor()
  assert.equal(
    await page.locator('tr[data-training-output-id]').count(),
    1,
    'A failed result cannot replace the other job’s valid output',
  )
  await page.evaluate(() => (window.failHistoricalResult = false))
  await page.getByRole('button', { name: '刷新数据', exact: true }).click()
  await page.locator('tr[data-training-output-id="22222222-9999-4999-8999-999999999999"]').waitFor()
  await page.screenshot({
    animations: 'disabled',
    path: join(output, `${theme}-${width}-remote-training-output.png`),
  })
  await first.getByRole('button', { name: '查看详情', exact: true }).click()
  assert.equal(
    await page.evaluate(() => window.readStarts.filter((r) => r.name === 'list_training_artifacts').length),
    0,
    'Artifact directories are not eagerly read on entering completed training',
  )
  await page.getByText('训练产物', { exact: true }).click()
  await page.waitForFunction(() => window.readStarts.some((r) => r.name === 'list_training_artifacts'))
  await page.getByRole('button', { name: '返回列表', exact: true }).click()
  await page.getByLabel('搜索任务', { exact: true }).fill(modelId)
  assert.equal(await page.locator('tbody tr').count(), 1)
  assert.match(
    await first.innerText(),
    /dddddddd/,
    'The selected model version resolves back to its native training task',
  )
  await first.getByRole('button', { name: '部署此版本', exact: true }).click()
  assert.equal(await page.getByLabel('模型版本', { exact: true }).getAttribute('data-selected-id'), modelId)
  const evidence = page.getByRole('region', { name: '已选模型版本', exact: true })
  await evidence.getByText('dddddddd-dddd-4ddd-8ddd-dddddddddddd', { exact: true }).waitFor()
  await evidence.getByText('此版本已与平台训练任务的结果核对。', { exact: true }).waitFor()
  await page.getByLabel('模型版本', { exact: true }).click()
  const option = page.getByRole('option', { name: new RegExp(modelId) })
  assert.match(await option.innerText(), /来源任务.*dddddddd/)
  await page.screenshot({
    animations: 'disabled',
    path: join(output, `${theme}-${width}-remote-model-link.png`),
  })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '准备模型部署', exact: true }).click()
  await page.getByRole('button', { name: '查看请求详情', exact: true }).waitFor()
  assert.equal(
    await page.evaluate(
      () =>
        window.effectCalls
          .filter(
            (c) =>
              c.name === 'posttrain.console.bind' &&
              c.input.action === 'invoke' &&
              c.input.tool === 'posttrain_cloud_prepare',
          )
          .at(-1).input.args.request.modelVersionId,
    ),
    modelId,
  )
  assert.equal(
    await page.evaluate(
      () =>
        window.effectCalls.filter((c) =>
          ['posttrain_training_submit', 'posttrain_cloud_execute'].includes(c.input?.tool),
        ).length,
    ),
    0,
    'Linking and preparing do not submit a cloud task',
  )
}
async function selectTrainingModel(page, id, source = 'base') {
  await page.getByRole('combobox', { name: /^(基础模型|Base model)$/ }).click()
  await page
    .getByRole('tab', {
      name: source === 'base' ? /^(平台基础模型|Platform base models)$/ : /^(项目模型|Project models)$/,
    })
    .click()
  await page.getByRole('combobox', { name: /^(搜索模型版本|Search model versions)$/ }).fill(id)
  await page.getByRole('option', { name: new RegExp(id) }).click()
}
async function selectModelVersion(page, id) {
  await page.getByLabel('模型版本', { exact: true }).click()
  await page.getByRole('combobox', { name: '搜索模型版本', exact: true }).fill(id)
  await page.getByRole('option', { name: new RegExp(id) }).click()
}
async function trainingVersionChecks(page, theme, width) {
  await page.evaluate((stale) => window.completedTraining(stale), theme === 'dark')
  if (theme === 'dark') await page.getByRole('button', { name: '刷新数据', exact: true }).click()
  const nav = page.getByRole('navigation', { name: '后训练功能分区' })
  await nav.getByRole('button', { name: '我的训练', exact: true }).click()
  const row = page.locator('tr[data-training-output-id="' + modelId + '"]')
  await row.waitFor()
  assert.match(await row.innerText(), /输出版本.*22222222-2/)
  if (theme === 'dark') {
    await row.getByText('已完成', { exact: true }).waitFor()
    const filters = page.locator('.pt-task-segments')
    assert.equal(await filters.getByRole('button', { name: '进行中' }).locator('small').innerText(), '0')
    assert.equal(
      await filters.getByRole('button', { name: '已完成或就绪' }).locator('small').innerText(),
      '1',
    )
  }
  await row.getByText('输出版本', { exact: false }).click()
  await row.getByText(modelId, { exact: true }).waitFor()
  await page.getByLabel('搜索任务', { exact: true }).fill(modelId)
  assert.equal(
    await page.locator('tbody tr').count(),
    1,
    'The output version ID finds the corresponding training run',
  )
  await page.screenshot({
    animations: 'disabled',
    path: join(output, `${theme}-${width}-training-output-version.png`),
  })
  await row.getByRole('button', { name: '部署此版本', exact: true }).click()
  const picker = page.getByLabel('模型版本', { exact: true })
  assert.equal(await picker.getAttribute('data-selected-id'), modelId)
  await picker.click()
  const list = page.getByRole('listbox', { name: '可部署的模型版本', exact: true })
  const corresponding = list.getByRole('option', { name: new RegExp(modelId) })
  assert.match(
    await corresponding.innerText(),
    /22222222-2/,
    'The training row and deployment option show the same short ID',
  )
  await page.screenshot({
    animations: 'disabled',
    path: join(output, `${theme}-${width}-model-picker-expanded.png`),
  })
  const search = page.getByRole('combobox', { name: '搜索模型版本', exact: true })
  await search.fill('no-such-version')
  await page.getByText('没有匹配的版本，请换个名称或 ID。', { exact: true }).waitFor()
  assert.equal(
    await picker.getAttribute('data-selected-id'),
    modelId,
    'A missing search result cannot change the selected model',
  )
  await search.fill('22222222-9999-4999-8999-999999999999')
  await search.press('ArrowDown')
  await search.press('Enter')
  assert.equal(await picker.getAttribute('data-selected-id'), '22222222-9999-4999-8999-999999999999')
  await picker.click()
  await page.keyboard.press('Escape')
  assert.equal(
    await page.getByRole('dialog', { name: '部署模型服务', exact: true }).isVisible(),
    true,
    'Escape closes only the picker before the operation drawer',
  )
  await picker.click()
  await page.getByRole('button', { name: '清除选择', exact: true }).click()
  assert.equal(
    await picker.getAttribute('data-selected-id'),
    '',
    'Clearing selection must not silently choose another model',
  )
  await selectModelVersion(page, modelId)
  await page.evaluate(() => window.setLocale('en'))
  const englishPicker = page.getByRole('combobox', { name: 'Model version', exact: true })
  await englishPicker.click()
  await page.getByRole('combobox', { name: 'Search model versions', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await englishPicker.getAttribute('data-selected-id'), modelId)
  await page.evaluate(() => window.setLocale('zh-CN'))
  await page.getByRole('button', { name: '准备模型部署', exact: true }).click()
  await page.getByRole('button', { name: '查看请求详情', exact: true }).waitFor()
  assert.equal(
    await page.evaluate(
      () =>
        window.effectCalls
          .filter(
            (c) =>
              c.name === 'posttrain.console.bind' &&
              c.input.action === 'invoke' &&
              c.input.tool === 'posttrain_cloud_prepare',
          )
          .at(-1).input.args.request.modelVersionId,
    ),
    modelId,
  )
  await page.keyboard.press('Escape')
  await page.locator('dialog.pt-task-drawer').waitFor({ state: 'hidden' })
  assert.deepEqual(
    await page.locator('.pt-task-notice:visible').allTextContents(),
    [],
    'Prepared deployment stays in the drawer',
  )
  await page.getByLabel('搜索任务', { exact: true }).fill('')
}
async function expectAssembly(page, selector) {
  await page.waitForFunction(
    (selector) =>
      document
        .getAnimations()
        .some(
          (a) =>
            a.id === 'pt-assemble' &&
            a.effect.target.matches(selector) &&
            a.effect.getComputedTiming().endTime <= 1120,
        ),
    selector,
    { timeout: 4000 },
  )
}
async function navigationChecks(page) {
  const open = (selection) =>
    page.evaluate((value) => window.openPage('posttrain-workbench', value), selection)
  const heading = page.locator('.pt-task-detail h2')
  const nav = page.locator('.pt-task-nav [aria-current=page]')
  await page.evaluate(() => {
    window.holdAggregate = true
    window.resumeWorkspace = 'C'
  })
  const opens = () =>
    page.evaluate(() => window.effectCalls.filter((call) => call.name === 'posttrain.console.open').length)
  const beforeOpen = await opens()
  await open({ kind: 'training', projectId, taskId: deploymentId })
  await page.waitForFunction(() => typeof window.releaseAggregate === 'function')
  await page.evaluate(() => {
    window.holdAggregate = false
  })
  for (const [kind, label, prefix] of [
    ['training', '我的训练', 'a1111111'],
    ['deployment', '模型资产', 'b2222222'],
    ['evaluation', '模型评测', 'c3333333'],
  ]) {
    if (kind === 'evaluation')
      await page.evaluate(() => {
        window.holdCatalog = true
        window.observationState = 'completed'
      })
    await open({ kind, projectId, taskId: prefix + '-aaaa-4aaa-8aaa-000000000010' })
    await heading.filter({ hasText: prefix }).waitFor({ timeout: 8000 })
    if (kind === 'training') {
      await page.evaluate(() => {
        window.releaseAggregate()
        delete window.releaseAggregate
      })
      await page.waitForFunction(() =>
        window.readStarts.some(
          (x) => x.name === 'read_training_observations' && x.args.jobId?.startsWith('a1111111'),
        ),
      )
      assert.match(await heading.innerText(), /a1111111/)
      await expectAssembly(page, '.pt-task-detail .pt-task-card')
      const before = await page.evaluate(() => window.readStarts.length)
      await page.getByRole('button', { name: '刷新状态', exact: true }).click()
      await page.waitForFunction(
        (i) => window.readStarts.slice(i).some((r) => r.name === 'read_workload_observation'),
        before,
      )
      await heading.filter({ hasText: prefix }).waitFor()
      await page.locator('.pt-task-detail .pt-task-card').first().waitFor()
      assert.equal(
        await page
          .locator('.pt-task-detail')
          .evaluate((el) => el.getAnimations({ subtree: true }).some((a) => a.id === 'pt-assemble')),
        false,
        'Refreshing a direct link must not replay assembly',
      )
    }
    if (kind === 'deployment' || kind === 'evaluation') {
      await page.waitForFunction((type) => window.readStarts.some((r) => r.name === 'read_' + type), kind)
      const reads = await page.evaluate(
        (id) =>
          window.readStarts.filter(
            (r) => r.name === 'read_workload_observation' && r.args.workloadId?.startsWith(id),
          ),
        prefix,
      )
      assert.equal(reads.length, 1, 'Card validation and detail must share the same initial observation')
      const overview = page.locator('.pt-task-detail')
      if (kind === 'deployment') await overview.getByText('1 KiB', { exact: true }).first().waitFor()
      else await overview.locator('.ptx-summary').getByText('75%', { exact: true }).waitFor()
      const detailReads = await page.evaluate(
        ({ prefix, kind }) =>
          window.readStarts.filter(
            (r) =>
              r.name === 'read_' + kind && (r.args.deploymentId ?? r.args.cloudJobId)?.startsWith(prefix),
          ).length,
        { prefix, kind },
      )
      assert.equal(detailReads, 1, 'The initial overview must reuse the authorized card detail')
      const directories = await page.evaluate(
        (id) =>
          window.queries.filter(
            (q) =>
              q.name === 'posttrain.console.lookup' &&
              q.input.query === 'list_projects' &&
              q.input.target?.taskId?.startsWith(id),
          ).length,
        prefix,
      )
      assert.equal(directories, 1, 'Switching a warm card must reuse its authorized project lookup')
    }
    if (kind === 'evaluation') {
      // A late action catalog must not discard an in-flight read for the same card.
      await page.evaluate(() => {
        window.blockQueries = { read_evaluation_cases: true }
      })
      await page.getByRole('button', { name: '逐题结果', exact: true }).click()
      await page.waitForFunction(() => window.blockedReads?.some((r) => r.name === 'read_evaluation_cases'))
      await page.evaluate(() => {
        window.holdCatalog = false
        window.releaseCatalog()
      })
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      await page.evaluate(() => {
        window.blockQueries = {}
        for (const r of window.blockedReads.splice(0)) r.resolve()
      })
      const detail = page.locator('.pt-task-detail')
      await detail.locator('td.pt-task-answer, [role=alert]').first().waitFor()
      assert.equal(
        await detail.locator('td.pt-task-answer').count(),
        1,
        'Late catalog discarded a valid case response',
      )
      const aggregateReads = () =>
        page.evaluate(
          () =>
            window.readStarts.filter(
              (r) => r.name === 'read_workload_observation' && r.args.workloadId?.startsWith('c3333333'),
            ).length,
        )
      assert.equal(await aggregateReads(), 1, 'Switching to results repeated a terminal observation')
      await page.getByRole('button', { name: '概览', exact: true }).click()
      await page.evaluate(() => {
        window.blockQueries = { read_evaluation_cases: true }
      })
      await page.getByRole('button', { name: '逐题结果', exact: true }).click()
      await detail.locator('td.pt-task-answer').first().waitFor({ timeout: 2000 })
      assert.equal(
        await page.evaluate(() => window.blockedReads.length),
        0,
        'Revisiting the same page issued a redundant read',
      )
      await page.getByRole('button', { name: '刷新状态', exact: true }).click()
      await page.waitForFunction(() => window.blockedReads.some((r) => r.name === 'read_evaluation_cases'))
      await page.evaluate(() => {
        window.blockQueries = {}
        for (const r of window.blockedReads.splice(0)) r.resolve()
        delete window.observationState
      })
      await detail.locator('td.pt-task-answer').first().waitFor()
      await page.getByRole('button', { name: '概览', exact: true }).click()
      await page.evaluate(() => {
        window.blockQueries = { list_projects: true }
      })
      await page.getByRole('button', { name: '刷新状态', exact: true }).click()
      await page.waitForFunction(() => window.blockedReads?.some((r) => r.name === 'list_projects'))
      await page.locator('.pt-load-select[aria-busy=true]').first().waitFor({ timeout: 4000 })
      assert.equal(await heading.isVisible(), true, 'Linked task disappeared during access revalidation')
      assert.equal(
        await page.getByRole('button', { name: '刷新状态', exact: true }).isDisabled(),
        true,
        'Actions enabled during access revalidation',
      )
      await page.evaluate(() => {
        window.noProjectAccess = true
        window.blockQueries = {}
        for (const r of window.blockedReads.splice(0)) r.resolve()
      })
      await page.getByText('当前账号无法访问此项目', { exact: false }).waitFor()
      assert.equal(await heading.count(), 0, 'Revoked project retained old task')
      await page.evaluate(() => {
        window.noProjectAccess = false
      })
      await page.locator('.pt-task-notice').getByRole('button', { name: '重试', exact: true }).click()
      await heading.filter({ hasText: prefix }).waitFor()
    }
    assert.equal(await nav.innerText(), label)
    assert.equal(await page.getByLabel('所属项目', { exact: true }).inputValue(), projectId)
  }
  assert.equal(await opens(), beforeOpen, 'An existing authenticated space must not be opened again')
  await page.evaluate(() => {
    delete window.resumeWorkspace
  })
  await page.locator('.pt-task-back').click()
  await page.locator('.pt-task-heading h2').filter({ hasText: '评测任务' }).waitFor()
  await open({ kind: 'training', projectId: modelId, taskId: deploymentId })
  await page.getByText('当前账号无法访问此项目', { exact: false }).waitFor()
  assert.equal(await heading.count(), 0)
  await open({ kind: 'training', projectId, taskId: 'invalid' })
  await page.locator('select[aria-label="所属项目"]:enabled').waitFor()
  await page.getByText('任务入口无效', { exact: false }).waitFor()
  assert.equal(
    await page.getByLabel('所属项目', { exact: true }).inputValue(),
    '',
    'An invalid card must not silently restore a different project',
  )
  await page.evaluate(() => {
    window.failObservations = true
  })
  await open({ kind: 'training', projectId, taskId: modelId })
  const failure = page.locator('.pt-task-notice').filter({ hasText: '任务详情读取失败' })
  await failure.waitFor()
  await page.evaluate(() => {
    window.failObservations = false
  })
  await failure.getByRole('button', { name: '重试', exact: true }).click()
  await heading.filter({ hasText: modelId.slice(0, 8) }).waitFor()
  await page.evaluate(() => window.openConsole('C'))
  await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
}
async function computeChecks(page, theme, width) {
  if (width >= 1200) {
    // Direct-link checks assert that the entry animation plays. Restore the caller's
    // motion preference before checking the rest of the workbench.
    const reduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
    if (reduced) await page.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await navigationChecks(page)
    } finally {
      if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' })
    }
  }
  const panel = page.locator('.pt-compute-panel')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const field = (name) => panel.getByLabel(name, { exact: true })
  const capture = async (view) => {
    // Cards move outside their final grid cells, clipped inside the workspace.
    assert.ok(
      await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Assembly must fit the viewport',
    )
    await page.waitForFunction(() => !document.getAnimations().some((a) => a.id === 'pt-assemble'))
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (width >= 1200)
      await page.screenshot({
        animations: 'disabled',
        path: join(output, theme + '-' + width + '-compute-' + view + '.png'),
      })
  }
  await page
    .getByRole('navigation', { name: '后训练功能分区' })
    .getByRole('button', { name: '资源与任务', exact: true })
    .click()
  await panel.getByText('观测不完整', { exact: true }).waitFor()
  assert.match(await panel.innerText(), /采样已过期.*空闲卡数未确认/)
  assert.equal(await panel.locator('progress').count(), 0)
  assert.equal(await panel.locator('dd').first().innerText(), '0')
  await capture('pools')
  await page.evaluate(() => {
    window.failQueries = { list_resource_pools: true }
  })
  await page.getByRole('button', { name: '刷新数据', exact: true }).click()
  await panel.getByRole('alert').waitFor()
  assert.match(await panel.innerText(), /上次读取/)
  await page.evaluate(() => {
    window.failQueries = {}
  })
  await button('重试').click()
  await panel.getByRole('alert').waitFor({ state: 'detached', timeout: 4000 })
  await panel.locator('.rc-grid[aria-busy=false]').waitFor()
  assert.equal(await panel.getByRole('alert').count(), 0)
  await panel.getByRole('button', { name: /查看同站点任务/ }).click()
  await panel.getByText('统一任务 1', { exact: true }).waitFor()
  assert.equal(await field('任务类型').inputValue(), 'training')
  assert.equal(await panel.locator('.rc-chip').innerText(), 'synthetic')
  await button('查看跨站点排队任务').click()
  await page.waitForFunction(() =>
    window.readStarts.some(
      (r) =>
        r.name === 'list_workloads' &&
        r.args.status === 'queued' &&
        !r.args.site &&
        r.args.kind === 'training',
    ),
  )
  assert.equal(await field('任务状态').inputValue(), 'queued')
  await panel
    .getByText(/排队第 4 \/ 7 位.*前方 3 个任务.*预计等待 3–6 分钟.*已等待 42 秒/)
    .first()
    .waitFor()
  await capture('queue')
  await button('恢复站点筛选').click()
  assert.equal(await field('任务状态').inputValue(), '')
  assert.equal(await panel.locator('.rc-chip').innerText(), 'synthetic')
  await button('重置筛选').click()
  await button('算力资源池').click()
  await button('全部任务').click()
  await panel.getByText('统一任务 1', { exact: true }).waitFor()
  assert.equal(await panel.locator('tbody tr').count(), 10)
  assert.match(await panel.locator('.rc-metrics').innerText(), /23/)
  await capture('tasks')
  await button('下一页').click()
  await panel.getByText('统一任务 11', { exact: true }).waitFor()
  assert.equal(await panel.locator('tbody tr').count(), 10)
  await button('查看详情').first().click()
  await page.locator('.rc-snapshot > summary').click()
  await page.locator('.rc-snapshot').getByText('GPU-synthetic', { exact: true }).waitFor()
  const workloadId = await page.locator('.rc-snapshot dd').first().innerText()
  const diagnostics = page.getByText('技术诊断', { exact: true })
  if (await diagnostics.count()) await diagnostics.click()
  await page.getByRole('button', { name: '查看本任务故障事件', exact: true }).click({ timeout: 5000 })
  await page.waitForFunction(
    (id) => window.readStarts.some((r) => r.name === 'list_failure_events' && r.args.workloadId === id),
    workloadId,
    { timeout: 5000 },
  )
  await page.getByRole('button', { name: '返回列表', exact: true }).click()
  await panel.getByText('统一任务 11', { exact: true }).waitFor()
  await field('任务类型').selectOption('deployment')
  const serviceRow = panel.locator('tbody tr').first()
  await serviceRow.getByText('模型服务 · aaaaaaaa', { exact: true }).waitFor()
  await serviceRow.getByText('部署 · 统一任务 1', { exact: true }).waitFor()
  await panel.getByRole('button', { name: /站点与时间/ }).click()
  await field('创建时间从').fill('2026-01-02T00:00')
  await field('创建时间至').fill('2026-01-01T00:00')
  assert.equal(await button('应用筛选').isDisabled(), true)
  await field('创建时间至').fill('2026-01-03T00:00')
  await button('应用筛选').click()
  await serviceRow.getByText('部署 · 统一任务 1', { exact: true }).waitFor()
  const request = await page.evaluate(
    () => window.readStarts.filter((r) => r.name === 'list_workloads').at(-1).args,
  )
  assert.equal(request.kind, 'deployment')
  assert.ok(Date.parse(request.createdFrom) < Date.parse(request.createdTo))
  await field('任务状态').selectOption('queued')
  await page.waitForFunction(() =>
    window.readStarts.some(
      (r) => r.name === 'list_workloads' && r.args.status === 'queued' && r.args.offset === 0,
    ),
  )
  await button('规格与租约').click()
  await panel.getByText(/A100/).first().waitFor()
  await capture('catalog')
  await field('资源目录').selectOption('list_benchmark_resource_profiles')
  await panel.getByText('cpu-small', { exact: true }).waitFor()
  await panel.getByText('当前评测容量', { exact: true }).click()
  await page.waitForFunction(() => window.readStarts.some((r) => r.name === 'read_capacity'))
  await field('资源目录').selectOption('list_benchmark_leases')
  await panel.getByText('没有匹配的记录', { exact: true }).waitFor()
}
async function checkKeyAlignment(page) {
  const link = page.getByRole('link', { name: 'Get a key', exact: true })
  await link.waitFor()
  const aligned = await link.evaluate((el) => {
    const button = el.getBoundingClientRect()
    const row = el.parentElement.getBoundingClientRect()
    return (
      Math.abs(button.right - row.right) <= 1 &&
      Math.abs(button.top + button.bottom - row.top - row.bottom) <= 2
    )
  })
  assert.ok(aligned, 'Get a key should stay to the right of the sign-in instructions')
}

async function accountChecks(page, theme, width) {
  await page.evaluate(() => {
    window.multiProject = true
    window.openProgress()
  })
  await page.locator('.pt-task-center').waitFor({ state: 'detached' })
  await page.evaluate(() => window.openConsole('C'))
  const picker = page.getByRole('combobox', { name: '所属项目', exact: true })
  await picker.selectOption({ label: '只读示例项目' })
  await page.waitForFunction((id) => window.savedProjects?.a === id, modelId)
  await page.evaluate(() => window.openProgress())
  await picker.waitFor({ state: 'detached' })
  await page.evaluate(() => window.openConsole('C'))
  await page.waitForFunction((id) => document.querySelector('.pt-task-project select')?.value === id, modelId)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('切换账号').click()
  const dialog = page.getByRole('dialog', { name: '切换账号' })
  await dialog.waitFor()
  assert.ok(
    await button('确认切换').evaluate((el) => getComputedStyle(el).backgroundImage.includes('gradient')),
  )
  await page.screenshot({
    animations: 'disabled',
    path: join(output, theme + '-' + width + '-switch-account.png'),
  })
  await dialog.getByLabel('访问 Token', { exact: true }).fill('synthetic-browser-token')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await button('切换账号').click()
  const input = dialog.getByLabel('访问 Token', { exact: true })
  assert.equal(await input.inputValue(), '')
  await page.evaluate(() => (window.denySwitch = true))
  await input.fill('synthetic-browser-token')
  await button('确认切换').click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await input.inputValue(), '')
  await button('取消切换').click()
  await page.getByText('已登录 · aaaaaaaa', { exact: true }).waitFor()
  await page.evaluate(() => (window.denySwitch = false))
  await button('切换账号').click()
  await input.fill('synthetic-browser-token')
  await button('确认切换').click()
  await page.getByText('已登录 · bbbbbbbb', { exact: true }).waitFor()
  assert.equal(await dialog.count(), 0)
  await picker.locator('option').filter({ hasText: '只读示例项目' }).waitFor({ state: 'attached' })
  assert.equal(await picker.inputValue(), '', 'Do not restore the other account’s last project')
  assert.equal(
    await page.evaluate(() => JSON.stringify(window.effectCalls).includes('synthetic-browser-token')),
    false,
  )
  await page.evaluate(
    () =>
      (window.historyRows = [
        { id: 'b', maskedId: 'bbbbbbbb…bbbb', alias: 'Beta', lastUsedAt: Date.now(), state: 'current' },
        { id: 'a', maskedId: 'aaaaaaaa…aaaa', alias: 'Alpha', lastUsedAt: Date.now(), state: 'quick' },
        { id: 'c', maskedId: 'cccccccc…cccc', alias: 'Gamma', lastUsedAt: Date.now(), state: 'verify' },
        {
          id: 'd',
          region: 'intl',
          maskedId: 'dddddddd…dddd',
          alias: 'Delta',
          lastUsedAt: Date.now(),
          state: 'quick',
        },
      ]),
  )
  await button('切换账号').click()
  const row = (name) => page.getByRole('button', { name: new RegExp(name) })
  await row('Beta').waitFor()
  assert.equal(await row('Beta').isDisabled(), true)
  assert.equal(await row('Delta').count(), 1)
  await button('连接线路 · 中国').click()
  await page.getByRole('menuitemradio', { name: /国际/ }).click()
  await row('Delta').waitFor({ timeout: 3000 })
  assert.equal(await row('Alpha').count(), 1)
  await button('确认切换线路').click()
  await dialog.waitFor({ state: 'hidden', timeout: 3000 })
  const change = await page.evaluate(
    () => window.effectCalls.filter((c) => c.name === 'posttrain.auth.login').at(-1).input,
  )
  assert.equal(change.useCurrent, true)
  assert.equal(change.accountId, 'b')
  assert.equal(change.region, 'intl')
  assert.equal(change.sealed, undefined)
  await button('切换账号').click()
  await row('Delta').waitFor()
  await row('Delta').click()
  await button('连接线路 · 国际').click()
  await page.getByRole('menuitemradio', { name: /中国/ }).click()
  assert.equal(await row('Delta').getAttribute('aria-pressed'), 'true')
  await row('Gamma').click()
  await input.fill('synthetic-browser-token')
  await row('Alpha').click()
  assert.equal(await input.count(), 0)
  assert.equal(await page.evaluate(() => window.alternateAccount), true)
  await page.screenshot({
    animations: 'disabled',
    path: join(output, theme + '-' + width + '-quick-switch.png'),
  })
  await button('确认切换').click()
  await page.getByText('已登录 · aaaaaaaa', { exact: true }).waitFor()
  await page.waitForFunction((id) => document.querySelector('.pt-task-project select')?.value === id, modelId)
  const request = await page.evaluate(
    () => window.effectCalls.filter((c) => c.name === 'posttrain.auth.login').at(-1).input,
  )
  assert.equal(request.useCached, true)
  assert.equal(request.accountId, 'a')
  assert.equal(request.sealed, undefined)
  await button('退出登录').click()
  await page.getByRole('heading', { name: '登录后训练工作台' }).waitFor()
  await page.getByRole('link', { name: '前往开通 Key', exact: true }).waitFor()
  await page.screenshot({
    animations: 'disabled',
    path: join(output, `${theme}-${width}-history-login.png`),
  })
  if (width >= 1280) {
    const original = page.viewportSize()
    await page.setViewportSize({ width: 1224, height: 792 })
    await page.evaluate(() => window.setLocale('en'))
    await checkKeyAlignment(page)
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-1224-history-login-en.png`),
    })
    await page.evaluate(() => window.setLocale('zh-CN'))
    await page.setViewportSize(original)
  }
  await row('Alpha').click()
  assert.equal(await page.getByLabel('访问 Token', { exact: true }).inputValue(), '')
  assert.equal(await page.getByText('可快速切换').count(), 0)
  await page.evaluate(() => window.setLocale('en'))
  await page.getByText('Recent accounts', { exact: true }).waitFor()
  assert.doesNotMatch(await page.locator('.pt-login').innerText(), /[一-鿿]/)
  await page.screenshot({
    animations: 'disabled',
    path: join(output, theme + '-' + width + '-history-en.png'),
  })
  await page.evaluate(() => window.setLocale('zh-CN'))
  await button('管理').click()
  await button('改备注 Alpha').click()
  await page.getByLabel('本机备注（选填）').fill('Alpha 2')
  await button('保存备注').click()
  await button('移除 Alpha 2').click()
  await button('确认移除').click()
  await button('移除 Alpha 2').waitFor({ state: 'detached' })
  await button('完成').click()
  await button('使用其他账号').click()
  assert.equal(await page.getByRole('checkbox').isChecked(), false)
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0)
}

async function thinkingChecks(page) {
  await page.evaluate(() => {
    window.thinkingReview = true
    window.completedReview = true
    window.completedTraining()
    window.excludeCloudRefs = true
    window.update()
  })
  const click = async (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 6000 })
  const shown = async (value) => page.getByText(value, { exact: true }).first().waitFor({ timeout: 6000 })
  await click('模型评测')
  await click('新建评测')
  const service = page.getByLabel('模型服务', { exact: true })
  await service.selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  await page.getByLabel('评测题集', { exact: true }).selectOption('bmv_existing')
  await page.getByRole('dialog').getByText('更多设置', { exact: true }).click()
  const control = page.getByLabel('深度思考', { exact: true })
  await control.selectOption('true', { timeout: 6000 })
  const preserve = page.getByLabel('保留历史思考', { exact: true })
  await preserve.selectOption('true', { timeout: 6000 })
  const prepare = page.getByRole('button', { name: '准备评测请求', exact: true })
  assert.equal(await prepare.isDisabled(), true)
  await shown('题集的换行停止符会截断思考。请关闭深度思考，或重新冻结停止序列为空的题集。')
  await control.selectOption('false')
  assert.equal(await preserve.count(), 0)
  assert.equal(await prepare.isEnabled(), true)
  await service.selectOption('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
  await control.waitFor({ state: 'detached', timeout: 6000 })
  await service.selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
  await control.waitFor({ timeout: 6000 })
  assert.equal(await control.inputValue(), '')
  assert.equal(await preserve.inputValue({ timeout: 6000 }), '')
  await page.keyboard.press('Escape')
  await click('中文能力验证')
  await shown('合成评测截断提示')
  await click('逐题结果')
  await shown('评分文本为空')
  await click('我的训练')
  await click('已完成的历史训练')
  await shown('训练质量提示')
  await click('可视化训练')
  await click('训练任务')
  await click('已完成的历史训练')
  await shown('训练质量提示')
}

async function completionChecks(page, theme, width) {
  const nav = page.getByRole('navigation', { name: '后训练功能分区' })
  const savedCount = () =>
    page.evaluate(
      () =>
        window.effectCalls.filter(
          (call) => call.name === 'posttrain.console.bind' && call.input.action === 'save',
        ).length,
    )
  try {
    await trainingVersionChecks(page, theme, width)
    let beforeNewModules = await savedCount()

    await nav.getByRole('button', { name: '模型资产', exact: true }).click()
    await page.getByRole('button', { name: '部署模型', exact: true }).click()
    const versionSelect = page.getByLabel('模型版本', { exact: true })
    await selectModelVersion(page, '22222222-9999-4999-8999-999999999999')
    const selectedVersion = page.getByRole('region', { name: '已选模型版本', exact: true })
    await selectedVersion.getByText('22222222-9999-4999-8999-999999999999', { exact: true }).waitFor()
    assert.match(
      await selectedVersion.innerText(),
      /2026-12-08 \d{2}:\d{2}:\d{2}/,
      'Date order is unambiguous in either UI language',
    )
    assert.equal(
      await selectedVersion.getByText('此版本已与本工作台的成功训练记录核对。', { exact: true }).count(),
      0,
    )
    assert.equal(
      await selectedVersion
        .getByText('训练来源尚未核实；请按完整版本 ID 核对，不能仅凭名称判断。', { exact: true })
        .count(),
      1,
    )
    await versionSelect.click()
    const versionLabels = await page
      .getByRole('listbox', { name: '可部署的模型版本', exact: true })
      .getByRole('option')
      .allTextContents()
    await page.keyboard.press('Escape')
    assert.equal(new Set(versionLabels).size, versionLabels.length)
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-model-selection.png`),
    })
    assert.equal(
      await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      true,
      'Identity evidence wraps inside a narrow drawer',
    )
    await page.keyboard.press('Escape')

    const managementStart = await page.evaluate(() => {
      window.holdMembers = true
      return window.readStarts.length
    })

    await nav.getByRole('button', { name: '项目管理', exact: true }).click()
    await page.getByRole('heading', { name: '项目管理', exact: true }).waitFor()
    await page.waitForFunction(() => window.membersHeld === true)
    const management = page.getByRole('navigation', { name: '项目管理分区' })
    await management.getByRole('button', { name: '成员', exact: true }).waitFor()
    assert.deepEqual(await management.getByRole('button').allTextContents(), ['成员', '待处理邀请'])
    await page.getByText('正在加载成员…', { exact: true }).waitFor()
    await management.getByRole('button', { name: '待处理邀请' }).click()
    await page.getByText('协作项目', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('所属项目', { exact: true }).count(), 0)
    await page.screenshot({
      animations: 'disabled',
      path: join(output, theme + '-' + width + '-project-invitations.png'),
    })
    await page.evaluate(() => {
      window.holdMembers = false
      window.releaseMembers()
    })
    await page.waitForFunction(() => window.membersHeld === false)
    assert.equal(
      await page.getByText('a'.repeat(64), { exact: true }).count(),
      0,
      'A late members response cannot populate invitations',
    )
    assert.equal(await page.getByRole('button', { name: '接受邀请', exact: true }).isEnabled(), true)
    await management.getByRole('button', { name: '成员', exact: true }).click()
    await page.getByText('待接受', { exact: true }).waitFor()
    const selfTag = page.locator('.pm-list tbody').getByText('我', { exact: true })
    assert.equal(await selfTag.count(), 1, 'Exactly one member matches the current account')
    assert.equal(
      await page
        .getByRole('row')
        .filter({ has: page.getByText('我', { exact: true }) })
        .getByText('a'.repeat(64), { exact: true })
        .count(),
      1,
    )
    await page.locator('.pm-shell').scrollIntoViewIfNeeded()
    await page.screenshot({
      animations: 'disabled',
      path: join(output, theme + '-' + width + '-project-members.png'),
    })
    assert.equal(await page.getByRole('button', { name: '移除成员', exact: true }).count(), 1)
    await page.evaluate(() => window.setLocale('en'))
    await page.locator('.pm-list tbody').getByText('You', { exact: true }).waitFor()
    await page.evaluate(() => window.setLocale('zh-CN'))
    const searchMember = page.getByRole('searchbox', { name: '搜索当前列表' })
    await searchMember.fill('我')
    assert.equal(await page.locator('.pm-list tbody tr').count(), 1)
    assert.equal(await selfTag.count(), 1)
    await searchMember.fill('aaaa')
    await page.getByText('aaaaaaaaaa…aaaaaa', { exact: true }).click()
    await page.getByText('a'.repeat(64), { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '移除成员', exact: true }).count(), 0)
    await searchMember.fill('不存在')
    await page.getByRole('button', { name: '清除搜索' }).click()
    await page.getByRole('button', { name: '修改角色', exact: true }).click()
    await page.getByRole('dialog').getByText('b'.repeat(64), { exact: true }).waitFor()
    assert.equal(await page.getByRole('dialog').getByRole('textbox').count(), 0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '邀请成员', exact: true }).click()
    const prepareInvite = page.getByRole('button', { name: '准备邀请', exact: true })
    assert.equal(await prepareInvite.isDisabled(), true)
    await page.getByLabel('成员身份摘要', { exact: true }).fill('c'.repeat(64))
    await page.getByLabel('项目角色', { exact: true }).selectOption('viewer')
    assert.equal(await prepareInvite.isEnabled(), true)
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window.multiProject = true))
    await page.getByRole('button', { name: '刷新项目列表', exact: true }).click()
    const picker = page.getByRole('combobox', { name: '所属项目', exact: true })
    await picker.selectOption({ label: '只读示例项目' })
    await page.getByText('仅项目所有者和管理员可以管理成员。').waitFor()
    await page.getByText('待接受', { exact: true }).waitFor()
    assert.equal(
      await selfTag.count(),
      0,
      'Matching role and abbreviated digest do not identify the current account',
    )
    assert.equal(await page.getByRole('button', { name: /邀请成员|移除成员|修改角色/ }).count(), 0)
    await picker.selectOption('')
    await page.getByRole('button', { name: /示例训练项目/ }).click()
    await page.getByRole('button', { name: '邀请成员', exact: true }).waitFor()
    await page.evaluate(() => (window.multiProject = false))
    await page.getByRole('button', { name: '创建项目', exact: true }).click()
    await page.getByRole('heading', { name: '创建项目', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '准备创建请求' }).isDisabled(), true)
    await page.getByLabel('项目名称', { exact: true }).fill('合成新项目')
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-project-create.png`),
    })
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window.memberFailure = true))
    await page.locator('.pm-list').getByRole('button', { name: '刷新', exact: true }).click()
    await page.getByText(/当前账号无权查看/).waitFor()
    assert.equal(await page.getByRole('button', { name: '邀请成员', exact: true }).count(), 0)
    await page.evaluate(() => (window.memberFailure = false))
    await page.getByRole('alert').getByRole('button', { name: '重试' }).click()
    await selfTag.waitFor()
    assert.doesNotMatch(await page.locator('.pm-shell').innerText(), /项目凭据|撤销凭据/)
    await page.evaluate(() => window.setLocale('en'))
    await page.getByRole('button', { name: 'Project management', exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Project management', exact: true }).waitFor()
    assert.deepEqual(
      await page.evaluate(
        (start) =>
          window.readStarts
            .slice(start)
            .filter((r) =>
              [
                'read_capacity',
                'read_lease',
                'list_failure_events',
                'read_model_quota',
                'read_benchmark_generation_default',
                'list_project_tokens',
              ].includes(r.name),
            ),
        managementStart,
      ),
      [],
    )
    assert.doesNotMatch(
      (await page.locator('.pm-shell').innerText()).replace('示例训练项目', '').replace('只读示例项目', ''),
      /[一-龥]/u,
    )
    await page.evaluate(() => window.setLocale('zh-CN'))
    await page.evaluate(() => (window.experimentTest = true))
    await nav.getByRole('button', { name: '实验对比', exact: true }).click()
    await page.getByRole('heading', { name: '实验与同题对比', exact: true }).waitFor()
    const xp = page.locator('.xp')
    const button = (name) => xp.getByRole('button', { name, exact: true })
    const shot = (key) =>
      page.screenshot({
        animations: 'disabled',
        path: join(output, theme + '-' + width + '-' + key + '.png'),
      })
    await page.getByLabel('基线评测', { exact: true }).selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
    assert.equal(
      await page.getByLabel('候选评测', { exact: true }).locator('option[value^="bbbb"]').count(),
      0,
    )
    await page.getByLabel('候选评测', { exact: true }).selectOption('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
    await button('交换基线与候选').click()
    assert.match(await xp.getByLabel('基线评测', { exact: true }).inputValue(), /^cccc/)
    await button('重置').click()
    assert.ok(await button('读取同题对比').isDisabled())
    await button('选用最近两次').click()
    assert.match(await xp.getByLabel('基线评测', { exact: true }).inputValue(), /^bbbb/)
    await shot('experiments')
    await button('读取同题对比').click()
    await expectAssembly(page, '.xp-score')
    await xp.getByRole('heading', { name: /同题条件已核验/ }).waitFor()
    await shot('comparison')
    const exported = page.waitForEvent('download', { timeout: 5000 })
    await button('导出报告摘要').click()
    const download = await exported
    assert.match(download.suggestedFilename(), /^comparison-.*[.]json$/)
    const summary = JSON.parse(await readFile(await download.path(), 'utf8'))
    assert.equal(summary.statistics.regressed, 10)
    assert.equal(summary.rows, undefined)
    const caseRows = xp.locator('.xp-cases details')
    const pageSize = xp.getByLabel('每页条数', { exact: true })
    assert.equal(await caseRows.count(), 10)
    assert.ok(await button('上一页').isDisabled())
    await button('下一页').click()
    await xp
      .getByText(/case-011/)
      .first()
      .waitFor()
    assert.equal(await caseRows.count(), 10)
    await shot('comparison-cases')
    await button('复制 Agent 分析请求').click()
    assert.match(await xp.locator('textarea').inputValue(), /posttrain_experiment_read/)
    await button('第 13 页').click()
    await xp
      .getByText(/case-128/)
      .first()
      .waitFor()
    assert.equal(await caseRows.count(), 8)
    assert.ok(await button('下一页').isDisabled())
    const pageExport = page.waitForEvent('download', { timeout: 5000 })
    await button('导出当前页').click()
    const data = JSON.parse(await readFile(await (await pageExport).path(), 'utf8'))
    assert.equal(data.offset, 120)
    assert.equal(data.nextOffset, null)
    assert.equal(data.rows.length, 8)
    assert.equal(data.rows[0].caseId, 'case-121')
    assert.equal(data.caseCount, 128)
    await pageSize.selectOption('50')
    await xp
      .getByText(/case-101/)
      .first()
      .waitFor()
    assert.equal(await caseRows.count(), 28)
    await button('上一页').click()
    await xp
      .getByText(/case-051/)
      .first()
      .waitFor()
    assert.equal(await caseRows.count(), 50)
    await pageSize.selectOption('20')
    await xp
      .getByText(/case-041/)
      .first()
      .waitFor()
    await button('第 1 页').click()
    await xp
      .getByText(/case-001/)
      .first()
      .waitFor()
    assert.equal(await caseRows.count(), 20)
    await pageSize.selectOption('10')
    await button('退化').click()
    await xp.getByText('逐题对比 · 10', { exact: true }).waitFor()
    await xp.getByLabel('搜索用例 ID').fill('128')
    await button('搜索').click()
    await xp.getByText('逐题对比 · 1', { exact: true }).waitFor()
    await xp
      .getByText(/case-128/)
      .first()
      .click()
    await xp.getByText('候选证据', { exact: true }).waitFor()
    await button('实验管理').click()
    await xp.getByLabel('实验名称', { exact: true }).fill('中文选择题 · 微调验证')
    await button('添加轮次').click()
    await xp.getByLabel('训练任务', { exact: true }).selectOption('88888888-8888-4888-8888-888888888888')
    assert.equal(
      await xp.getByLabel('输入模型版本', { exact: true }).inputValue(),
      '11111111-1111-4111-8111-111111111111',
    )
    await button('使用快速对比中的两次评测').click()
    const modelChoices = await xp
      .locator('#xp-inputModelId option')
      .evaluateAll((options) => options.map((option) => option.value))
    assert.ok(modelChoices.includes(modelId))
    assert.equal(
      modelChoices.length,
      new Set(modelChoices).size,
      'Model versions appear once across catalogs',
    )
    await shot('round')
    await button('保存实验与轮次').click()
    await xp.getByText('实验已保存。').waitFor()
    await xp.getByLabel('接受决策说明').fill('检查退化样本后再迭代')
    await page.evaluate(() => {
      window.pageExperiments = true
    })
    await button('记录接受基线').click()
    await xp.getByText('接受决策已记录。').waitFor()
    await shot('manager')
    const experimentSelector = xp.getByLabel('选择实验', { exact: true })
    const savedId = await experimentSelector.inputValue()
    assert.ok(savedId)
    await button('新建实验').click()
    await button('加载更多').click()
    await experimentSelector.selectOption(savedId)
    await page.evaluate(() => {
      window.pageExperiments = false
    })
    await xp.getByText(/当前决策.*基线/).waitFor()
    assert.equal(await xp.getByLabel('接受决策说明').inputValue(), '检查退化样本后再迭代')
    await button('添加轮次').click()
    await xp.getByLabel('训练任务', { exact: true }).selectOption('88888888-8888-4888-8888-888888888888')
    await button('使用快速对比中的两次评测').click()
    await button('保存实验与轮次').click()
    await xp.getByText('已读轮次 · 得分变化').waitFor()
    await button('读取本轮对比').first().click()
    await xp.getByRole('heading', { name: /同题条件已核验/ }).waitFor()
    await button('实验管理').click()
    await xp.getByText('已读轮次 · 得分变化').waitFor()
    await button('编辑关联').first().click()
    await xp.getByLabel('配方（可选）', { exact: true }).fill('sft-lora-v1')
    await button('保存实验与轮次').click()
    await xp.getByText('实验已保存。').waitFor()
    const saved = await page.evaluate(() => window.experiments[0])
    assert.equal(saved.rounds.length, 2)
    assert.equal(await button('编辑关联').count(), 2, 'Rounds reusing the same jobs stay independent')
    assert.equal(saved.rounds[0].recipeId, 'sft-lora-v1')
    assert.notEqual(saved.rounds[1].recipeId, 'sft-lora-v1')
    assert.equal(saved.decisions.length, 1)
    await button('新建实验').click()
    assert.equal(await xp.getByLabel('接受决策说明').inputValue(), '')
    await button('快速对比').click()
    await page.evaluate(() => (window.comparisonBlocked = true))
    await button('读取同题对比').click()
    await xp.getByText('当前不能比较').waitFor()
    assert.equal(await xp.getByText('候选证据').count(), 0)
    await page.evaluate(() => (window.comparisonBlocked = false))
    await nav.getByRole('button', { name: '我的数据', exact: true }).click()
    await page.getByRole('button', { name: '上传训练数据', exact: true }).click()
    const uploadCheck = page.getByRole('button', { name: '检查并准备上传', exact: true })
    assert.equal(await uploadCheck.isDisabled(), true)
    await page.getByText('请先选择本地文件。', { exact: true }).waitFor()
    const fileInput = page.getByLabel('选择本地数据文件', { exact: true })
    await fileInput.setInputFiles({
      name: 'sample.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from('{}'),
    })
    assert.equal(await uploadCheck.isEnabled(), true)
    await uploadCheck.click()
    await page.getByRole('alert').filter({ hasText: 'instruction' }).first().waitFor()
    await fileInput.setInputFiles({
      name: 'bad.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from('{"instruction": }'),
    })
    await uploadCheck.click()
    await page.getByRole('alert').filter({ hasText: 'JSON 语法错误' }).first().waitFor()
    await fileInput.setInputFiles({
      name: 'sample.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from('{"instruction":"Q","output":"A"}'),
    })
    for (const [code, message] of [
      ['UI_LOCAL_STORAGE_FULL', '本地暂存空间已满'],
      ['INVALID_PARAMS', '本地文件分片被拒绝'],
      ['UNAVAILABLE', '本地文件传输中断，尚未上传平台'],
    ]) {
      await page.evaluate((value) => (window.ingestError = value), code)
      await uploadCheck.click()
      await page.getByRole('alert').filter({ hasText: message }).first().waitFor()
      assert.ok(!(await page.locator('body').innerText()).includes(code))
    }
    const repeated = Buffer.from('{"instruction":"Q","output":"A"}\n'.repeat(4000))
    await fileInput.setInputFiles({
      name: 'compressed.jsonl',
      mimeType: 'application/json',
      buffer: repeated,
    })
    await page.getByText('compressed.jsonl', { exact: true }).waitFor()
    await page.evaluate(() => (window.holdIngest = true))
    await uploadCheck.click()
    await page.waitForFunction(() => !!window.releaseIngest)
    const wire = await page.evaluate(
      () => window.effectCalls.findLast((call) => call.name === 'posttrain.console.ingest').input,
    )
    assert.equal(wire.size, repeated.length)
    assert.equal(wire.gzipSize, Buffer.from(wire.data, 'base64').length)
    assert.ok(wire.gzipSize < wire.size)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '上传训练数据', exact: true }).click()
    await page.evaluate(() => window.releaseIngest())
    await page.waitForFunction(() => !window.holdIngest)
    await page.getByText('请先选择本地文件。', { exact: true }).waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /UI_INPUT_INVALID|文件检查未完成/)
    assert.equal(
      await page.evaluate(() =>
        window.effectCalls.some(
          (c) => c.name === 'posttrain.console.bind' && c.input.tool === 'posttrain_upload_prepare',
        ),
      ),
      false,
    )
    await fileInput.setInputFiles({
      name: 'empty.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.alloc(0),
    })
    const sizeWarning = page.getByText('请选择不超过 4 MiB 的非空文件。', { exact: true })
    await sizeWarning.waitFor()
    assert.equal(await uploadCheck.isDisabled(), true)
    const localOnly = async () => {
      const dialog = page.getByRole('dialog')
      await dialog.getByText('JSON / JSONL · 最多 4 MiB', { exact: true }).waitFor()
      assert.doesNotMatch(await dialog.innerText(), /文件来源|工作区文件路径|512 MiB/)
    }
    await localOnly()
    const maxFile = Buffer.alloc(4 * 1024 * 1024, ' ')
    maxFile.write('{"instruction":"Q","output":"A"}')
    await fileInput.setInputFiles({
      name: 'too-large.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.concat([maxFile, Buffer.from(' ')]),
    })
    await sizeWarning.waitFor()
    assert.equal(await uploadCheck.isDisabled(), true)
    await fileInput.setInputFiles({ name: 'limit.jsonl', mimeType: 'application/json', buffer: maxFile })
    await sizeWarning.waitFor({ state: 'detached' })
    assert.equal(await uploadCheck.isEnabled(), true)
    assert.equal(
      await page.getByRole('dialog').isVisible(),
      true,
      'Editing a new file source cannot be closed by an older dialog close event',
    )
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-local-file.png`),
    })
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '创建评测题集', exact: true }).click()
    const sources = page.getByLabel('题集来源', { exact: true })
    assert.equal(await sources.inputValue(), 'file')
    assert.deepEqual(await sources.locator('option').allTextContents(), [
      '上传新文件',
      '已上传的云端数据',
      '平台公共题集',
      '从网址导入',
      '本地题库',
    ])
    await page.getByLabel('仅保存到本地题库', { exact: true }).click()
    assert.equal(await page.getByLabel('评分器', { exact: true }).count(), 0)
    const libraryButton = page.getByRole('button', { name: '保存到本地题库', exact: true })
    await libraryButton.waitFor()
    await localOnly()
    assert.equal(await page.getByLabel('数据格式', { exact: true }).count(), 0)
    await fileInput.setInputFiles({
      name: 'bad.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from('{"instruction":"Q","output":"A"}'),
    })
    const formatWarning = page.getByRole('dialog').getByRole('alert').filter({ hasText: '评测文件格式有误' })
    await formatWarning.waitFor()
    assert.ok(await libraryButton.isDisabled())
    assert.doesNotMatch(await page.getByRole('dialog').innerText(), /Alpaca|转换/)
    await sources.selectOption('local')
    await page.getByLabel('本地题集', { exact: true }).waitFor()
    await sources.selectOption('url')
    await page.getByLabel('题集文件网址', { exact: true }).fill('https://example.org/test.jsonl')
    await page.getByLabel('评分器', { exact: true }).selectOption('exact-text-v1')
    await page.getByText(/适合固定答案/).waitFor()
    await sources.selectOption('catalog')
    assert.equal(await page.getByLabel('评分器', { exact: true }).count(), 0)
    await page.getByLabel('平台题集', { exact: true }).selectOption('gsm8k-test')
    await page
      .getByRole('dialog')
      .getByText(/评分器.*数学答案评分/)
      .waitFor()
    await page.getByLabel('题集来源', { exact: true }).selectOption('dataset')
    await page.getByLabel('评测数据版本', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window.moduleReview = true))
    const clickButton = async (name) => page.getByRole('button', { name, exact: true }).click()
    await nav.getByRole('button', { name: '模型资产', exact: true }).click()
    await clickButton('从地址下载')
    const urlInput = page.getByLabel('模型仓库地址', { exact: true })
    await urlInput.fill('https://huggingface.co/group/model?token=fake')
    assert.equal(await page.getByRole('button', { name: '准备模型下载' }).isDisabled(), true)
    await urlInput.fill('https://huggingface.co/group/model')
    assert.equal(await page.getByRole('button', { name: '准备模型下载' }).isEnabled(), true)
    await page.keyboard.press('Escape')
    await clickButton('多轮测试服务')
    await clickButton('试聊')
    await page.getByLabel('试聊问题', { exact: true }).fill('保留这条输入')
    await page.getByRole('dialog').getByText('更多设置', { exact: true }).click()
    const limit = page.getByLabel('回答 Token 上限', { exact: true })
    const thinking = page.getByLabel('深度思考', { exact: true })
    assert.equal(await limit.inputValue(), '')
    assert.equal(await thinking.inputValue(), '')
    assert.match(await thinking.innerText(), /默认关闭/)
    const preserve = page.getByLabel('保留历史思考', { exact: true })
    assert.equal(await preserve.count(), 0)
    await thinking.selectOption('true')
    assert.equal(await preserve.inputValue({ timeout: 6000 }), '')
    await preserve.selectOption('false')
    await thinking.selectOption('false')
    assert.equal(await preserve.count(), 0)
    await thinking.selectOption('true')
    assert.equal(await preserve.inputValue(), '')
    await thinking.selectOption('false')
    await page.getByLabel('随机种子', { exact: true }).fill('0')
    await page.getByLabel('停止序列', { exact: true }).fill('END')
    await limit.fill('2048')
    const mode = page.getByLabel('对话方式', { exact: true })
    await mode.selectOption('messages')
    assert.equal(await page.getByLabel('消息内容 1', { exact: true }).inputValue(), '保留这条输入')
    await clickButton('添加消息')
    await page.getByLabel('消息内容 2', { exact: true }).fill('第二段消息')
    await mode.selectOption('prompt')
    assert.equal(await page.getByLabel('试聊问题', { exact: true }).inputValue(), '保留这条输入')
    await mode.selectOption('messages')
    assert.equal(await page.getByLabel('消息内容 2', { exact: true }).inputValue(), '第二段消息')
    assert.equal(await thinking.inputValue(), 'false')
    assert.equal(await limit.inputValue(), '2048')
    await thinking.selectOption('')
    await limit.fill('')
    assert.equal(await preserve.count(), 0)
    if (width >= 1280) {
      await mode.selectOption('prompt')
      await thinking.selectOption('true')
      await preserve.selectOption('true')
      assert.equal(await savedCount(), beforeNewModules, 'Navigation and chat editing never save a request')
      await clickButton('准备试聊请求')
      await clickButton('确认本次操作')
      await clickButton('允许一次')
      assert.equal(
        await savedCount(),
        beforeNewModules + 1,
        'Explicit chat preparation saves only that request',
      )
      beforeNewModules = await savedCount()
      await clickButton('继续试聊')
      assert.equal(await page.getByLabel('消息内容 1', { exact: true }).inputValue(), '保留这条输入')
      assert.equal(await page.getByLabel('消息内容 2', { exact: true }).inputValue(), '合成回复')
      const trace = page.getByLabel('助手思考内容 2', { exact: true })
      assert.equal(await trace.inputValue(), '合成思考')
      assert.equal(await page.getByLabel('消息内容 3', { exact: true }).inputValue(), '')
      await page.locator('label').filter({ hasText: '第 2 条消息' }).locator('select').selectOption('user')
      assert.equal(await trace.count(), 0)
    }
    await page.keyboard.press('Escape')
    await nav.getByRole('button', { name: '我的数据', exact: true }).click()
    await clickButton('训练数据')
    await page
      .getByRole('row')
      .filter({ hasText: '就绪训练样本' })
      .getByRole('button', { name: '发起训练' })
      .click()
    assert.equal(await page.locator('#pt-field-datasetId').inputValue(), modelId)
    await page.keyboard.press('Escape')
    await clickButton('需处理')
    await clickButton('待修正样本')
    await page.getByText(/平台未通过数据校验/).waitFor()
    await clickButton('返回列表')
    await page.locator('.pt-task-segments').getByRole('button', { name: '全部', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: '评测数据样本' }).count(), 0)
    await clickButton('评测题集')
    await page.getByText('评测数据 · 50 条', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '待修正样本' }).count(), 0)
    await page.getByRole('button', { name: '中文测试题集' }).waitFor()
    assert.equal(await page.getByRole('button', { name: '云端题集', exact: true }).count(), 0)
    await page.screenshot({ path: join(output, theme + '-data.png') })
    await page
      .getByRole('row')
      .filter({ hasText: '评测数据样本' })
      .getByRole('button', { name: '创建题集' })
      .click()
    const datasetSelect = page.getByLabel('评测数据版本', { exact: true })
    assert.equal(await datasetSelect.inputValue(), 'dataset-eval')
    assert.deepEqual(
      await datasetSelect.evaluate((el) => Array.from(el.options, (o) => o.value).filter(Boolean)),
      ['dataset-eval'],
    )
    await page.keyboard.press('Escape')
    await page
      .getByRole('row')
      .filter({ hasText: '中文测试题集' })
      .getByRole('button', { name: '发起评测' })
      .click()
    await page.getByLabel('评测题集', { exact: true }).waitFor()
    assert.equal(
      await page.getByLabel('评测题集', { exact: true }).inputValue(),
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    )
    await page
      .getByRole('dialog')
      .getByText(/评分器.*精确文本匹配/)
      .waitFor()
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window.moduleReview = false))
    assert.equal(
      await savedCount(),
      beforeNewModules,
      'New module navigation and source selection create no extra remote requests',
    )
    await page.evaluate(() => (window.moduleReview = true))
    await page
      .getByRole('row')
      .filter({ hasText: '评测数据样本' })
      .getByRole('button', { name: '创建题集' })
      .click()
    await page.getByLabel('题集名称', { exact: true }).fill('复用云端数据')
    await page.getByLabel('评分器', { exact: true }).selectOption('exact-text-v1')
    await page.getByRole('dialog').getByRole('button', { name: '创建评测题集', exact: true }).click()
    await clickButton('允许一次')
    await page.getByText('评测题集已创建。', { exact: true }).waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    await clickButton('创建评测题集')
    assert.equal(await page.getByLabel('数据格式', { exact: true }).count(), 0)
    const ingestCount = () =>
      page.evaluate(() => window.effectCalls.filter((c) => c.name === 'posttrain.console.ingest').length)
    const beforeInvalid = await ingestCount()
    const createButton = page.getByRole('dialog').getByRole('button', { name: '创建评测题集', exact: true })
    const scorer = page.getByLabel('评分器', { exact: true })
    await scorer.selectOption('exact-text-v1')
    const oneCase = { caseId: 'case-a', prompt: 'Q', answer: 'A' }
    for (const [name, content, issue] of [
      ['mixed.jsonl', JSON.stringify(oneCase) + '\n{"instruction":"Q","output":"A"}', /第 2 行/],
      ['duplicate.json', JSON.stringify([oneCase, oneCase]), /第 2 个数组项，caseId 重复/],
    ]) {
      await fileInput.setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) })
      await formatWarning.filter({ hasText: issue }).waitFor()
      assert.ok(await createButton.isDisabled())
      const feedback = await page.getByRole('dialog').innerText()
      assert.doesNotMatch(feedback, /Alpaca|转换/)
      assert.match(feedback, /"caseId":"q1".*"prompt".*"answer"/)
    }
    assert.equal(await ingestCount(), beforeInvalid)
    await page.screenshot({ animations: 'disabled', path: join(output, theme + '-invalid-cases.png') })
    await scorer.selectOption('')
    await fileInput.setInputFiles({
      name: 'sample.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from('{"caseId":"case-a","prompt":"Q","answer":"A"}'),
    })
    await page.getByText('更换文件', { exact: true }).waitFor()
    await formatWarning.waitFor({ state: 'hidden' })
    await page.getByText(/支持 UTF-8 JSON 数组/).waitFor()
    const nameInput = page.getByLabel('题集名称', { exact: true })
    assert.equal(await nameInput.inputValue(), 'sample')
    assert.ok(await createButton.isDisabled())
    await scorer.selectOption('exact-text-v1')
    await nameInput.fill('')
    assert.ok(await createButton.isDisabled())
    await nameInput.fill('自定义留出题集')
    await page.screenshot({ animations: 'disabled', path: join(output, theme + '-configured.png') })
    await page.getByRole('dialog').getByText('更多设置', { exact: true }).click()
    await page.getByLabel('最大输出 Token', { exact: true }).fill('256')
    await page.getByLabel('停止条件模式', { exact: true }).selectOption('custom')
    assert.ok(await createButton.isDisabled())
    await page.getByLabel('停止条件模式', { exact: true }).selectOption('none')
    await page.screenshot({ animations: 'disabled', path: join(output, theme + '-file.png') })
    const start = await page.evaluate(() => window.effectCalls.length)
    await createButton.click()
    if (theme === 'dark') {
      await clickButton('拒绝')
      await createButton.waitFor()
      assert.equal(await sources.inputValue(), 'file')
      assert.equal(await scorer.inputValue(), 'exact-text-v1')
      assert.equal(await nameInput.inputValue(), '自定义留出题集')
      await page.evaluate(() => (window.rejectBenchmark = true))
      await createButton.click()
    }
    await clickButton('允许一次')
    await page
      .getByText(theme === 'dark' ? '题集创建失败，请检查文件和评分规则后重试。' : '评测题集已创建。', {
        exact: true,
      })
      .waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    const calls = await page.evaluate(
      (start) =>
        window.effectCalls
          .slice(start)
          .filter((c) => c.name === 'posttrain.console.bind' && c.input.action === 'invoke')
          .map((c) => c.input),
      start,
    )
    assert.equal(calls.length, theme === 'dark' ? 2 : 1)
    for (const c of calls) {
      assert.equal(c.tool, 'posttrain_cloud_prepare')
      assert.equal(c.prepareBenchmark, true)
      assert.match(c.args.path, /^posttrain-file:/)
      assert.deepEqual(c.args.request, {
        projectId,
        operation: 'freeze-benchmark',
        name: '自定义留出题集',
        scorer: 'exact-text-v1',
        maxCompletionTokens: 256,
        stopSequences: [],
      })
    }
    await page.evaluate(() => (window.rejectBenchmark = false))
    await page.evaluate(() => (window.moduleReview = false))
  } catch (error) {
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `completion-failure-${theme}-${width}.png`),
    })
    console.log(
      JSON.stringify({
        stage: 'completion-failure',
        body: await page.locator('body').innerText(),
        labels: await page.locator('label').allTextContents(),
      }),
    )
    throw error
  }
}
let browser
try {
  browser = await chromium.launch({ headless: true })
  const artifactOnly = flags['artifact-only']
  if (artifactOnly)
    for (const [origin, outcome] of [
      ['model', 'retire'],
      ['model', 'decline-retirement'],
      ['model', 'reject-retirement'],
      ['training', 'resume'],
      ['model', 'resume'],
      ['training', 'approve'],
      ['model', 'blocked'],
      ['training', 'mismatch'],
      ['model', 'resume-mismatch'],
      ['model', 'approve'],
      ['training', 'reject'],
      ['model', 'expired'],
    ]) {
      const page = await browser.newPage({ viewport: { width: 1500, height: 960 }, acceptDownloads: true })
      const errors = [],
        downloads = []
      page.setDefaultTimeout(15000)
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('download', (file) => downloads.push(file))
      await page.route('https://synthetic.myqcloud.com/config.json', (route) =>
        route.fulfill({
          headers: { 'Content-Disposition': 'attachment; filename="config.json"' },
          body: '{"fixture":true}',
        }),
      )
      try {
        await page.goto(
          'http://127.0.0.1:' + server.address().port + '/?theme=' + (origin === 'model' ? 'dark' : 'light'),
        )
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate((expired) => {
          window.artifactTest = true
          window.expiredArtifact = expired
          window.remoteHistoryMode = true
          window.openConsole('C')
        }, outcome === 'expired')
        const button = (name) => page.getByRole('button', { name, exact: true })
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
        if (outcome === 'resume')
          await page.evaluate(() => {
            window.blockQueries = { list_training_artifacts: true }
          })
        if (origin === 'training') {
          await button('查看详情').first().click()
          await page.getByText('训练产物', { exact: true }).click()
        } else {
          await button('模型资产').click()
          await button('模型版本').click()
          if (['retire', 'decline-retirement', 'reject-retirement'].includes(outcome)) {
            const rows = page.getByRole('row').filter({ has: button('退役版本') })
            await rows.nth(1).waitFor()
            const target = rows.first()
            const version = (await target.innerText()).match(/[a-f0-9-]{36}/i)?.[0]
            assert.ok([modelId, '22222222-9999-4999-8999-999999999999'].includes(version))
            await page.evaluate((reject) => {
              window.rejectRetirement = reject
              window.retiredVersions = []
              if (!reject) window.blockQueries = { list_project_models: true }
            }, outcome === 'reject-retirement')
            // Simulate the desktop host's rounded viewport over a light backing.
            await page.evaluate(() => {
              const root = document.getElementById('root')
              const main = document.createElement('main')
              main.dataset.homePage = 'posttrain-workbench'
              const css = new CSSStyleSheet()
              css.replaceSync(
                'body{background:white} main[data-home-page]{border-radius:32px;overflow:hidden;height:100%} #root{border:0;width:100%}',
              )
              document.adoptedStyleSheets = [css, ...document.adoptedStyleSheets]
              root.replaceWith(main)
              main.append(root)
            })
            const filledCorners = () =>
              page.evaluate(() =>
                [1, innerWidth - 2].every((x) =>
                  [1, innerHeight - 2].every(
                    (y) => !!document.elementFromPoint(x, y)?.closest('.pt-console'),
                  ),
                ),
              )
            assert.equal(await filledCorners(), true, 'no exposed corners before review')
            if (outcome === 'decline-retirement')
              await target.getByRole('button', { name: '查看详情' }).click()
            await page.evaluate(() => {
              document.addEventListener(
                'click',
                () => {
                  window.retireStarted = performance.now()
                },
                { capture: true, once: true },
              )
            })
            await (outcome === 'decline-retirement' ? page : target)
              .getByRole('button', { name: '退役版本', exact: true })
              .click()
            const review = page.getByRole('dialog').filter({ hasText: '退役模型版本' })
            await button('允许一次').waitFor({ timeout: 3500 })
            const prepareMs = await page.evaluate(() => Math.round(performance.now() - window.retireStarted))
            assert.equal(await filledCorners(), true, 'no exposed corners during review')
            assert.equal(await review.count(), 0)
            assert.deepEqual(await page.evaluate(() => window.retiredVersions), [])
            assert.equal(
              await page.evaluate(
                () => window.blockedReads?.some((r) => r.name === 'list_project_models') ?? false,
              ),
              false,
            )
            assert.equal(
              await page.evaluate(() =>
                window.effectCalls.some(
                  (c) => c.input.action === 'save' && c.input.args?.request?.operation === 'model-release',
                ),
              ),
              false,
            )
            const approval = Date.now()
            await button(outcome === 'decline-retirement' ? '拒绝' : '允许一次').click()
            if (outcome === 'retire') {
              await rows.nth(1).waitFor({ state: 'hidden', timeout: 4000 })
              await rows.first().waitFor({ timeout: 2000 })
              assert.deepEqual(await page.evaluate(() => window.retiredVersions), [version])
            } else {
              if (outcome === 'reject-retirement') {
                await page.getByText(/未找到该模型版本/).waitFor({ timeout: 4000 })
                await button('全部').first().click()
                await rows.nth(1).waitFor()
                assert.equal(await page.getByText('请求被拒绝', { exact: true }).count(), 0)
                assert.equal(await rows.count(), 2)
              } else await button('允许一次').waitFor({ state: 'hidden' })
              assert.equal(await review.count(), 0)
              assert.deepEqual(await page.evaluate(() => window.retiredVersions), [])
            }
            assert.deepEqual(errors, [])
            results.push({ origin, outcome, prepareMs, receiptMs: Date.now() - approval })
            continue
          }
          await button('查看详情').first().click()
          await button('下载产物').click()
        }
        if (outcome === 'resume') {
          await page.waitForFunction(() =>
            window.blockedReads?.some((r) => r.name === 'list_training_artifacts'),
          )
          const directory = page.locator('.pt-artifacts[aria-busy=true]')
          await directory.screenshot({ animations: 'disabled', path: join(output, origin + '-waiting.png') })
          const geometry = await directory.evaluate((el) => ({
            region: el.clientWidth,
            skeleton: el.querySelector('.pt-load-files')?.getBoundingClientRect().width,
            bones: Array.from(el.querySelectorAll('.pt-bone')).filter(
              (b) => b.clientWidth > 12 && getComputedStyle(b, '::after').animationName !== 'none',
            ).length,
          }))
          assert.ok(
            geometry.skeleton > geometry.region * 0.9 && geometry.bones >= 6,
            JSON.stringify(geometry),
          )
          await directory.getByRole('status').filter({ hasText: '正在读取训练产物' }).waitFor()
          await page.evaluate(() => {
            window.blockQueries = {}
            for (const r of window.blockedReads) r.resolve()
          })
        }
        await button('下载 config.json').waitFor()
        assert.equal(await page.locator('.pt-artifacts .pt-bone').count(), 0)
        if (outcome === 'resume') {
          await page.evaluate(() => {
            window.blockQueries = { list_training_artifacts: true }
            window.blockedReads = []
          })
          await button('刷新产物').click()
          await page.waitForFunction(() => window.blockedReads.length > 0)
          await page.getByText('正在更新产物列表…', { exact: true }).waitFor()
          assert.ok(await button('下载 config.json').isVisible())
          assert.ok(await button('下载 config.json').isDisabled())
          assert.equal(await page.locator('.pt-artifacts .pt-bone').count(), 0)
          await page.evaluate(() => {
            window.blockQueries = {}
            for (const r of window.blockedReads) r.resolve()
          })
          await page.locator('.pt-artifacts[aria-busy=false]').waitFor()
        }
        await page
          .locator('.pt-artifacts')
          .screenshot({ animations: 'disabled', path: join(output, origin + '.png') })
        const mismatch = outcome.endsWith('mismatch')
        if (mismatch)
          await page.evaluate(() => {
            window.mismatchArtifact = true
          })
        if (outcome === 'blocked')
          await page.evaluate(() => {
            const click = HTMLAnchorElement.prototype.click
            HTMLAnchorElement.prototype.click = function () {
              if (this.hasAttribute('download')) throw Error('BLOCKED')
              return click.call(this)
            }
          })
        await button('下载 config.json').click()
        await button('允许一次').waitFor()
        assert.equal(await page.getByRole('dialog', { name: '下载模型产物' }).count(), 0)
        assert.equal(downloads.length, 0)
        const reads = () =>
          page.evaluate(() => window.queries.filter((r) => r.name === 'posttrain.auth.receipt').length)
        assert.equal(await reads(), 0)
        if (outcome.startsWith('resume')) {
          // Discard the whole workbench, keeping only the host's pending approval and task.
          await page.evaluate(() => window.openProgress())
          await page.getByLabel('所属项目', { exact: true }).waitFor({ state: 'detached' })
          await page.evaluate(() => window.openConsole('C'))
          await button('继续核对原审批').waitFor()
        }
        if (outcome === 'reject') {
          await button('拒绝').click()
          await page.getByRole('status').filter({ hasText: /拒绝/ }).waitFor()
          assert.equal(await reads(), 0)
          await button('下载 config.json').click()
          await button('允许一次').waitFor()
          await button('拒绝').click()
          await page.getByRole('status').filter({ hasText: /拒绝/ }).waitFor()
          assert.equal(await reads(), 0)
        } else {
          await button('允许一次').click()
          if (outcome === 'expired') await page.getByText(/无法获取下载链接/).waitFor()
          else if (mismatch) await page.getByText(/产物请求已变更/).waitFor()
          else {
            await page
              .getByText(outcome === 'blocked' ? '下载链接已就绪' : '已向浏览器发起下载', { exact: true })
              .waitFor()
            const fallback = page.getByRole('link', { name: '手动下载' })
            await fallback.waitFor()
            if (outcome === 'blocked') {
              assert.equal(downloads.length, 0)
              await fallback.click()
            }
            const file = downloads[0] ?? (await page.waitForEvent('download'))
            assert.equal(file.suggestedFilename(), 'config.json')
            assert.equal(await readFile(await file.path(), 'utf8'), '{"fixture":true}')
            await page.locator('.pt-download-state').getByRole('button', { name: '关闭' }).click()
            await fallback.waitFor({ state: 'detached' })
            await page.evaluate(() => window.openProgress())
            await page.getByLabel('所属项目', { exact: true }).waitFor({ state: 'detached' })
            await page.evaluate(() => window.openConsole('C'))
            await page.getByLabel('所属项目', { exact: true }).waitFor()
          }
          assert.equal(await reads(), mismatch ? 0 : 1)
        }
        assert.equal(downloads.length, ['approve', 'resume', 'blocked'].includes(outcome) ? 1 : 0)
        assert.equal(
          await page.evaluate(
            () => window.effectCalls.filter((c) => c.input?.tool === 'posttrain_cloud_execute').length,
          ),
          outcome === 'reject' ? 2 : 1,
        )
        assert.deepEqual(errors, [])
        results.push({ origin, outcome, downloads: downloads.length })
      } catch (error) {
        console.log(errors, (await page.locator('body').innerText()).slice(-650))
        throw error
      } finally {
        await page.close()
      }
    }
  const submissionOnly = flags['submission-only']
  const loadingOnly = flags['loading-only']
  const paginationOnly = flags['pagination-only']
  const modelPickerOnly = flags['model-picker-only']
  const selectStyleOnly = flags['select-style-only']
  const contractOnly = flags['contract-1445-only']
  const additiveOnly = flags['additive-only']
  const approvalOnly = flags['approval-only']
  const receiptOnly = flags['receipt-only']
  const recipeOnly = flags['recipe-only'],
    monitorOnly = flags['monitor-only']
  const reconnectOnly = flags['reconnect-only'],
    assistanceOnly = flags['assistance-only'],
    conversationOnly = flags['conversation-only'],
    computeOnly = flags['compute-only'],
    completionOnly = computeOnly || flags['completion-only'],
    historyOnly = flags['history-only']
  if (submissionOnly)
    for (const [theme, width, outcome] of submissionCases.filter(
      ([, , name]) => !submissionCase || name === submissionCase,
    )) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const readOnlyCase = ['read-unknown', 'untouched-close'].includes(outcome)
      await page.goto(
        `http://127.0.0.1:${server.address().port}/?theme=${theme}${readOnlyCase ? '&additive=matched' : ''}`,
      )
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate((outcome) => {
        if (outcome === 'new-intent') window.completedTraining()
        window.openConsole('C')
      }, outcome)
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      const expectQuietClose = async (release, label) => {
        const notices = page.locator('.pt-task-notice:visible')
        await page.locator('dialog.pt-task-drawer').waitFor({ state: 'hidden' })
        assert.deepEqual(await notices.allTextContents(), [], 'Closing the drawer should be silent')
        await page.evaluate(release)
        await page.getByRole('button', { name: label, exact: true }).and(page.locator(':enabled')).waitFor()
        assert.deepEqual(await notices.allTextContents(), [], 'Late preparation results stay off the list')
        assert.equal(await page.getByRole('dialog').count(), 0)
        assert.equal(
          await page.evaluate(() =>
            window.effectCalls.some((c) =>
              ['posttrain_training_submit', 'posttrain_cloud_execute'].includes(c.input?.tool),
            ),
          ),
          false,
        )
      }
      if (outcome === 'closed-deployment' || outcome === 'closed-evaluation') {
        const deploy = outcome === 'closed-deployment'
        const label = deploy ? '部署模型' : '新建评测'
        const click = (name) => page.getByRole('button', { name, exact: true }).click()
        await page.evaluate(() => {
          window.holdCloudPrepare = true
          window.evalCatalogTest = true
        })
        await click(deploy ? '模型资产' : '模型评测')
        await click(label)
        if (deploy) await selectModelVersion(page, modelId)
        else {
          await click('加载更多服务')
          await page
            .getByLabel('模型服务', { exact: true })
            .selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
          await page.getByLabel('评测题集', { exact: true }).selectOption('bmv_existing')
        }
        await click(deploy ? '准备模型部署' : '准备评测请求')
        await page.waitForFunction(() => !!window.releaseCloudPrepare)
        if (deploy) await click('关闭')
        else await page.keyboard.press('Escape')
        await expectQuietClose(() => window.releaseCloudPrepare(), label)
        assert.deepEqual(errors, [])
        results.push({ theme, width, outcome, errors: 0 })
        await page.close()
        continue
      }
      if (readOnlyCase)
        await page.evaluate((outcome) => {
          if (outcome === 'read-unknown') window.unknownRead = 'list_training_recipes'
          else window.blockQueries = { list_training_recipes: true }
        }, outcome)
      await page.getByRole('button', { name: '新建训练', exact: true }).click()
      if (readOnlyCase) {
        await page.getByRole('heading', { name: '用你的数据训练模型', exact: true }).waitFor()
        if (outcome === 'read-unknown') {
          await page.waitForFunction(() => window.unknownReadHeld === true)
          await page.evaluate(() => window.releaseUnknownRead())
          const recipes = page.getByLabel('训练配方', { exact: true })
          await recipes
            .getByRole('option', { name: '读取失败，请重试', exact: true })
            .waitFor({ state: 'attached' })
          assert.equal(await recipes.locator('option').count(), 1, 'Failed reads hide cached alternatives')
          assert.equal(await recipes.isDisabled(), true)
          await page.evaluate(() => (window.unknownRead = null))
          await page.getByRole('button', { name: '重试读取配方', exact: true }).click()
          await recipes.selectOption('sft-lora-v1')
        }
        await page.getByRole('button', { name: width === 390 ? '关闭操作面板' : '关闭', exact: true }).click()
        if (outcome === 'untouched-close')
          await page.evaluate(() => {
            window.blockQueries = {}
            for (const read of window.blockedReads ?? []) read.resolve()
          })
        assert.equal(await page.locator('dialog.pt-task-drawer').count(), 0)
        assert.equal(
          await page.getByText('正在核对原云任务是否已受理；请勿重复提交。', { exact: true }).count(),
          0,
          'Closing an untouched form must not report a cloud submission',
        )
        assert.equal(await page.getByRole('status', { name: '训练提交进度', exact: true }).count(), 0)
        assert.equal(
          await page.evaluate(
            () => window.queries.filter((q) => q.name === 'posttrain.assist.recoverhandoff').length,
          ),
          0,
          'Read-only options must not enter cloud acceptance or handoff recovery',
        )
        assert.equal(
          await page.evaluate(
            () =>
              window.effectCalls.filter(
                (c) => c.name === 'posttrain.console.bind' && c.input.tool !== 'posttrain_project_read',
              ).length,
          ),
          0,
          'Opening and closing creates no plan, preparation, approval or cloud submission',
        )
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-${outcome}-closed.png`),
          fullPage: true,
        })
        assert.deepEqual(errors, [])
        results.push({
          theme,
          width,
          outcome,
          noCloudSubmissionNotice: true,
          noWriteRecovery: true,
          noRequestSaved: true,
          errors: 0,
        })
        await page.close()
        continue
      }
      await selectTrainingModel(page, modelId)
      await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
      await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
      if (outcome === 'allowed') await page.getByLabel('思考策略', { exact: true }).selectOption('disabled')
      await page.getByLabel('业务目标', { exact: true }).fill('一次提交并清晰反馈')
      assert.equal(
        await page.getByRole('button', { name: '提交训练', exact: true }).isDisabled(),
        true,
        'Missing acceptance criteria block submission locally',
      )
      await page.getByLabel('验收条件', { exact: true }).fill('完成训练并登记版本')
      assert.equal(
        await page.getByRole('button', { name: '校验训练配置', exact: true }).count(),
        0,
        'The form offers only one submission action',
      )
      assert.equal(await page.getByRole('button', { name: '提交训练', exact: true }).count(), 1)
      await page.evaluate((outcome) => {
        window.submissionStart = window.effectCalls.length
        window.prevalidatedRefresh = outcome === 'prevalidated-refresh'
        window.refreshBindingOnCheck = ['binding-refresh', 'binding-changed'].includes(outcome)
        window.changeBindingIdentity = outcome === 'binding-changed'
        window.failSubmitCheck = outcome === 'check-failed'
        window.holdSubmitCheck = true
        window.holdSubmitPrepare = true
        window.validationBlocked = outcome === 'blocked'
        window.coldRecipe = outcome.startsWith('recipe-')
        window.validationUnavailable = ['query-unavailable', 'recipe-exhausted'].includes(outcome)
        window.swapPreparedConfig = outcome === 'changed'
        window.holdSubmitDispatch = outcome === 'slow-dispatch'
        window.submitResponseUnknown = outcome === 'unknown'
        window.queueFull = outcome === 'queue-full'
        window.changePlanAfterValidation = outcome === 'stale-plan'
      }, outcome)
      await page.getByRole('button', { name: '提交训练', exact: true }).dblclick()
      assert.equal(
        await page.getByRole('status', { name: '训练提交进度', exact: true }).evaluate((el) => {
          const r = el.getBoundingClientRect()
          return r.top >= 0 && r.bottom <= innerHeight
        }),
        true,
        'Submission progress stays in view independently of form scrolling',
      )
      await page.waitForFunction(() => window.submitCheckHeld === true)
      const progress = page.getByRole('status', { name: '训练提交进度', exact: true })
      assert.equal(await progress.getAttribute('aria-busy'), 'true')
      await progress.getByText('正在校验训练配置…', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('业务目标', { exact: true }).isDisabled(), true)
      assert.equal(
        await page.getByRole('button', { name: '正在校验训练配置…', exact: true }).isDisabled(),
        true,
      )
      assert.equal(await page.getByRole('button', { name: '确认配置并准备训练请求', exact: true }).count(), 0)
      if (width === 390) {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        assert.equal(
          await progress.locator('.pt-action-spinner').evaluate((el) => getComputedStyle(el).animationName),
          'none',
        )
        await page.evaluate(() => window.setLocale('en'))
        await page
          .getByRole('status', { name: 'Training submission progress', exact: true })
          .getByText('Validating training configuration…', { exact: true })
          .waitFor()
        assert.equal(
          await page
            .getByRole('button', { name: 'Validating training configuration…', exact: true })
            .isDisabled(),
          true,
        )
        await page.screenshot({
          path: join(output, `${theme}-${width}-${outcome}-english-reduced-motion.png`),
          fullPage: true,
        })
        await page.evaluate(() => window.setLocale('zh-CN'))
      }
      await page.screenshot({
        path: join(output, `${theme}-${width}-${outcome}-validating.png`),
        fullPage: true,
      })
      if (outcome.startsWith('recipe-'))
        await progress.getByText('平台正在检查训练环境，正在自动重试读取配方…', { exact: true }).waitFor()
      if (outcome === 'closed') {
        await page.getByRole('button', { name: '关闭', exact: true }).click()
        await expectQuietClose(() => window.releaseSubmitCheck(), '新建训练')
      }
      if (outcome === 'connection-recovered') {
        await page.evaluate(() => (window.loginFailure = true))
        await page
          .getByText('与后训练服务的连接暂时中断，正在自动重连。当前配置已保留，恢复前暂停提交。', {
            exact: true,
          })
          .waitFor()
        assert.equal(
          await progress.getAttribute('aria-busy'),
          'true',
          'A failed background login read must not terminate the approved user intent',
        )
      }
      if (outcome !== 'closed')
        await page.evaluate(() => {
          window.holdSubmitCheck = false
          window.releaseSubmitCheck()
        })
      if (outcome === 'connection-recovered') {
        assert.equal(
          await page.evaluate(() => window.submitPrepareHeld === true),
          false,
          'No new preparation dispatch while connection health is unavailable',
        )
        await page.evaluate(() => (window.loginFailure = false))
        await page
          .getByRole('dialog', { name: '用你的数据训练模型', exact: true })
          .getByRole('button', { name: '重试连接', exact: true })
          .click()
      }
      if (outcome === 'recipe-exhausted') {
        const retry = page.getByRole('button', { name: '重试提交', exact: true })
        await retry.waitFor()
        assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '一次提交并清晰反馈')
        assert.equal(await page.getByLabel('训练配方', { exact: true }).inputValue(), 'sft-lora-v1')
        assert.equal(
          await page.evaluate(() =>
            window.effectCalls.some((c) => c.input.tool === 'posttrain_training_submit'),
          ),
          false,
        )
        await page.evaluate(() => {
          window.validationUnavailable = false
          window.submissionStart = window.effectCalls.length
          window.coldRecipe = false
        })
        await retry.click()
      }
      if (
        ['blocked', 'query-unavailable', 'closed', 'stale-plan', 'binding-changed', 'check-failed'].includes(
          outcome,
        )
      ) {
        if (outcome === 'blocked') {
          await page.getByText('训练配置校验未通过', { exact: true }).waitFor()
          assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '一次提交并清晰反馈')
        } else if (outcome === 'query-unavailable') {
          await page.getByText('未能完成训练校验', { exact: true }).waitFor()
          await page.getByText('MCP_HTTP_ERROR', { exact: true }).waitFor()
          await page.getByText('HTTP 503', { exact: false }).waitFor()
          assert.equal(
            await page.getByText('数据集不属于当前项目/查询页，或尚未获准训练', { exact: true }).count(),
            0,
          )
          assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '一次提交并清晰反馈')
          assert.equal(await page.getByRole('button', { name: '提交训练', exact: true }).isEnabled(), true)
          await page.waitForFunction(() => document.querySelector('.pt-task-form')?.scrollTop === 0)
          assert.equal(
            await page.getByText('未能完成训练校验', { exact: true }).evaluate((el) => {
              const r = el.getBoundingClientRect()
              return r.top >= 0 && r.bottom <= innerHeight
            }),
            true,
            'Failure details must be brought into view without another click',
          )
          await page.screenshot({
            animations: 'disabled',
            path: join(output, `${theme}-${width}-${outcome}-diagnostic.png`),
            fullPage: true,
          })
          await page.evaluate(() => window.setLocale('en'))
          await page.getByText('Training validation could not be completed', { exact: true }).waitFor()
          await page.getByText('Read failed', { exact: true }).waitFor()
          await page.evaluate(() => window.setLocale('zh-CN'))
        } else if (outcome === 'stale-plan')
          await page.getByText('训练配置或请求状态已变化，请重新核对后提交。', { exact: true }).waitFor()
        else if (outcome === 'closed')
          assert.equal(await progress.count(), 0, 'Closed forms leave no submission steps on the main page')
        else {
          await page.waitForFunction(
            () => document.querySelector('.pt-submit-progress')?.getAttribute('aria-busy') === 'false',
          )
          assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '一次提交并清晰反馈')
          if (outcome === 'check-failed')
            await page.getByText('SYNTHETIC_VALIDATION_UNAVAILABLE', { exact: true }).waitFor()
        }
        if (outcome !== 'closed')
          assert.equal(
            await progress.getAttribute('aria-busy'),
            'false',
            'Every interrupted validation must finish its visible progress',
          )
        assert.equal(
          await page.evaluate(
            () =>
              window.effectCalls.filter(
                (c) =>
                  c.input.action === 'invoke' &&
                  ['posttrain_training_prepare', 'posttrain_training_submit'].includes(c.input.tool),
              ).length,
          ),
          0,
        )
      } else {
        await page.waitForFunction(() => window.submitPrepareHeld === true)
        assert.deepEqual(
          await page.evaluate(() =>
            window.effectCalls
              .slice(window.submissionStart)
              .filter(
                (c) =>
                  c.name === 'posttrain.console.training' ||
                  (c.name === 'posttrain.console.bind' &&
                    ['posttrain_plan', 'posttrain_training_prepare'].includes(c.input.tool)),
              )
              .map((c) => c.input.action),
          ),
          ['validate', 'prepare'],
          'Training preflight only needs one host effect per phase',
        )
        if (outcome === 'allowed')
          assert.deepEqual(
            await page.evaluate(() =>
              window.effectCalls
                .slice(window.submissionStart)
                .filter((c) => c.name === 'posttrain.console.training')
                .map((c) => c.input.args?.thinkingPolicy),
            ),
            ['disabled', 'disabled'],
          )
        await progress.getByText('正在准备训练请求…', { exact: true }).waitFor()
        assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '一次提交并清晰反馈')
        await page.screenshot({
          path: join(output, `${theme}-${width}-${outcome}-preparing.png`),
          fullPage: true,
        })
        if (outcome === 'closed-preparing') {
          await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
          await expectQuietClose(() => window.releaseSubmitPrepare(), '新建训练')
          assert.deepEqual(errors, [])
          results.push({ theme, width, outcome, errors: 0 })
          await page.close()
          continue
        }
        await page.evaluate(() => {
          window.holdSubmitPrepare = false
          window.releaseSubmitPrepare()
        })
        if (outcome === 'changed') {
          await page.getByText('训练配置或请求状态已变化，请重新核对后提交。', { exact: true }).waitFor()
          assert.equal(
            await page.evaluate(
              () => window.effectCalls.filter((c) => c.input.tool === 'posttrain_training_submit').length,
            ),
            0,
          )
        } else {
          const approval = page.getByRole('dialog', { name: '合成原生审批', exact: true })
          await approval.waitFor()
          assert.equal(
            await page.locator('dialog.pt-task-drawer[open]').count(),
            0,
            'The plugin drawer cannot cover native approval',
          )
          await approval
            .getByRole('button', { name: outcome === 'refused' ? '拒绝' : '允许一次', exact: true })
            .click()
          if (outcome === 'slow-dispatch') {
            await page.waitForFunction(() => window.submitDispatchHeld === true)
            assert.equal(
              await page.locator('dialog.pt-task-drawer[open]').count(),
              0,
              'The business drawer stays closed after approval without another confirmation',
            )
            await page.locator('.pt-task-submit-inline').waitFor({ state: 'visible' })
            assert.match(await page.locator('.pt-task-submit-inline').innerText(), /正在提交训练任务/)
            assert.equal(
              await page.locator('.pt-task-center .pt-submit-progress:visible').count(),
              0,
              'Waiting for cloud acceptance uses no main-page step card',
            )
            assert.equal(await page.evaluate(() => window.acceptedTrainingCount ?? 0), 0)
            assert.equal(
              await page.getByRole('button', { name: '继续核对原审批', exact: true }).count(),
              0,
              'Automatic submission shows no additional confirmation or recovery action',
            )
            await page.screenshot({
              path: join(output, `${theme}-${width}-${outcome}-waiting.png`),
              fullPage: true,
            })
            await page.evaluate(() => {
              window.holdSubmitDispatch = false
              window.releaseSubmitDispatch()
            })
          }
          if (outcome === 'refused') {
            await page.getByText('操作被拒绝；当前输入仍保留。', { exact: true }).waitFor()
            await page
              .getByRole('status', { name: '训练提交进度', exact: true })
              .getByText('已停止后续准备', { exact: true })
              .waitFor()
          } else if (outcome === 'queue-full') {
            await page.getByText('队列已满（30 / 30） · 请在 25 秒后重试', { exact: true }).first().waitFor()
            assert.equal(await page.getByText('提交结果待核对', { exact: true }).count(), 0)
            assert.equal(await page.evaluate(() => window.acceptedTrainingCount ?? 0), 0)
            await page.screenshot({ path: join(output, 'queue-full.png') })
          } else if (outcome === 'unknown') {
            await page.getByText('提交结果待核对', { exact: true }).waitFor()
            assert.equal(await page.getByRole('button', { name: '提交训练', exact: true }).count(), 0)
          } else {
            await page.getByText('平台已受理，请查看任务进度；受理不代表完成。', { exact: true }).waitFor()
            await page.waitForFunction(() => !document.querySelector('dialog.pt-task-drawer'))
            assert.equal(await progress.count(), 0, 'Success leaves no step card on the main page')
            assert.equal(await page.locator('.pt-task-center .pt-submit-progress').count(), 0)
            await page.screenshot({
              path: join(output, `${theme}-${width}-${outcome}-accepted-list.png`),
              fullPage: true,
            })
            if (outcome === 'new-intent')
              assert.notEqual(
                await page.evaluate(() => window.syntheticHostSnapshot().plan.id),
                'prior-plan',
                'A new submission starts its own intent instead of reusing the previous trained plan',
              )
          }
          assert.equal(
            await page.evaluate(
              () =>
                new Set(
                  window.effectCalls
                    .filter((c) => c.input.tool === 'posttrain_training_submit')
                    .map((c) => c.input.operationId),
                ).size,
            ),
            1,
            'Double clicks and native approval use one logical submission',
          )
        }
      }
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        outcome,
        oneSubmitClick: outcome !== 'recipe-exhausted',
        stageFeedback: true,
        nativeApprovalOnly: true,
        errors: 0,
      })
      await page.close()
    }
  if (paginationOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate(() => {
          window.paginationTest = true
          window.paginationCount = 33
          window.paginationMore = true
          window.openConsole('C')
        })
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
        const list = page.getByRole('region', { name: '任务与资产列表', exact: true }),
          rows = list.locator('tbody > tr')
        await list.getByRole('button', { name: '训练任务 01', exact: true }).waitFor()
        await page.screenshot({
          path: join(output, `${theme}-${width}-pagination-initial.png`),
          fullPage: true,
        })
        assert.equal(await rows.count(), 10, '33 loaded jobs must not produce 33 visible rows')
        const pager = page.getByRole('navigation', { name: '任务列表分页', exact: true })
        assert.equal(
          await list.getByRole('button', { name: '加载更多', exact: true }).count(),
          0,
          'Directory pagination has one next-page action',
        )
        assert.equal(await pager.getByRole('button', { name: '上一页', exact: true }).isDisabled(), true)
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 11', exact: true }).waitFor()
        await pager.getByRole('button', { name: '第 4 页', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 31', exact: true }).waitFor()
        assert.equal(await rows.count(), 3)
        assert.equal(
          await page.evaluate(() =>
            window.readStarts.some((r) => r.name === 'list_training_jobs' && r.args.page === 2),
          ),
          false,
          'Display pages do not prefetch cloud history',
        )
        await list.getByRole('button', { name: '训练任务 31', exact: true }).click()
        await page.getByRole('button', { name: '返回列表', exact: true }).click()
        await pager
          .getByRole('button', { name: '第 4 页', exact: true })
          .and(page.locator('[aria-current=page]'))
          .waitFor()
        await page.evaluate(() => {
          window.failTrainingNext = true
        })
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await page.getByText('下一页读取失败，请重试。', { exact: true }).waitFor()
        assert.equal(await rows.count(), 3, 'A failed cloud page preserves the current display page')
        await page.evaluate(() => {
          window.failTrainingNext = false
          window.holdTrainingNext = true
        })
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await page.waitForFunction(() => window.trainingNextHeld === true)
        await pager
          .getByRole('button', { name: '下一页', exact: true })
          .and(page.locator('[aria-busy=true]'))
          .waitFor()
        assert.equal(
          await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled(),
          true,
          'Pending clicks cannot dispatch duplicate pages',
        )
        assert.equal(await rows.count(), 3)
        await page.evaluate(() => {
          window.holdTrainingNext = false
          window.releaseTrainingNext()
        })
        await list.getByRole('button', { name: '训练任务 40', exact: true }).waitFor()
        assert.equal(
          await rows.count(),
          10,
          'New source records fill the current display page without expanding the table',
        )
        await pager
          .getByRole('button', { name: '第 4 页', exact: true })
          .and(page.locator('[aria-current=page]'))
          .waitFor()
        assert.equal(
          await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled(),
          true,
          'An exhausted source disables Next',
        )
        await page.getByLabel('每页条数', { exact: true }).selectOption('20')
        await list.getByRole('button', { name: '训练任务 01', exact: true }).waitFor()
        assert.equal(await rows.count(), 20)
        await page.getByLabel('每页条数', { exact: true }).selectOption('10')
        await pager.getByRole('button', { name: '第 3 页', exact: true }).click()
        await page.getByRole('searchbox', { name: '搜索任务', exact: true }).fill('训练任务 33')
        await list.getByRole('button', { name: '训练任务 33', exact: true }).waitFor()
        assert.equal(await rows.count(), 1)
        await pager
          .getByRole('button', { name: '第 1 页', exact: true })
          .and(page.locator('[aria-current=page]'))
          .waitFor()
        await page.getByRole('searchbox', { name: '搜索任务', exact: true }).fill('')
        await list.getByRole('button', { name: '训练任务 01', exact: true }).waitFor()
        await list.getByRole('button', { name: '进行中', exact: true }).click()
        assert.equal(await rows.count(), 10)
        await list.getByRole('button', { name: '全部', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 01', exact: true }).waitFor()
        await page.evaluate(() => {
          window.blockQueries = { read_training_observations: true, read_workload_observation: true }
        })
        await rows.filter({ hasText: '训练任务 03' }).getByRole('button', { name: '查看监控' }).click()
        await page.waitForFunction(() => window.blockedReads?.length === 2)
        await page.evaluate(() => {
          window.blockQueries = {}
          window.trainerStep = 40
          window.aggregateStep = 40
        })
        await page
          .locator('.pt-training-picker')
          .getByRole('button', { name: /训练任务 06/ })
          .click()
        const preview = page.locator('.pt-training-preview')
        await preview.getByText('40 / 80', { exact: true }).waitFor()
        await preview.locator('svg[role="img"]').waitFor()
        await page.evaluate(() => {
          window.trainerStep = 24
          window.aggregateStep = 24
          for (const read of window.blockedReads) read.resolve()
        })
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        )
        assert.match(await preview.innerText(), /训练任务 06/)
        assert.match(await preview.innerText(), /40 \/ 80/)
        await page.getByRole('button', { name: '列表视图', exact: true }).click()
        await page.locator('.pt-task-pagination').scrollIntoViewIfNeeded()
        await page.screenshot({
          path: join(output, `${theme}-${width}-pagination-ready.png`),
          fullPage: true,
        })
        const checkListHeight = async () => {
          const box = await page.locator('.pt-workbench.pt-console').evaluate((root) => {
            const footer = root.querySelector('.pt-task-pagination')
            const bounds = root.getBoundingClientRect()
            const card = footer.closest('.pt-task-list').getBoundingClientRect()
            const rect = footer.getBoundingClientRect()
            return {
              overflow: root.scrollHeight - root.clientHeight,
              visible: rect.top >= bounds.top && rect.bottom <= Math.min(bounds.bottom, card.bottom) + 1,
            }
          })
          assert.ok(
            box.overflow <= 1 && box.visible,
            'The directory and its pagination fit the workspace: ' + JSON.stringify(box),
          )
        }
        await checkListHeight()
        const scroll = page.locator('.pt-task-list > .pt-task-table-scroll')
        assert.ok(
          await scroll.evaluate((el) => el.clientHeight <= Math.min(560, innerHeight * 0.6) + 1),
          'Table height is bounded',
        )
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'Pager does not overflow the viewport',
        )
        await page.evaluate(() => window.setLocale('en'))
        await page.getByRole('navigation', { name: 'Task list pagination', exact: true }).waitFor()
        assert.equal(await page.getByLabel('Rows per page', { exact: true }).inputValue(), '10')
        await checkListHeight()
        await page.screenshot({
          path: join(output, `${theme}-${width}-pagination-english.png`),
          fullPage: true,
        })
        await page.evaluate(() => {
          window.setLocale('zh-CN')
          window.paginationCount = 30
          window.paginationMore = true
        })
        await page.getByRole('button', { name: '刷新数据', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 01', exact: true }).waitFor()
        await pager.getByRole('button', { name: '第 3 页', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 21', exact: true }).waitFor()
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 31', exact: true }).waitFor()
        await pager
          .getByRole('button', { name: '第 4 页', exact: true })
          .and(page.locator('[aria-current=page]'))
          .waitFor()
        assert.equal(await rows.count(), 7, 'Reading beyond a full display page advances to the new page')
        await pager.getByRole('button', { name: '上一页', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 21', exact: true }).waitFor()
        await pager.getByRole('button', { name: '下一页', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 31', exact: true }).waitFor()
        await page.evaluate(() => {
          window.paginationCount = 7
          window.paginationMore = false
        })
        await page.getByRole('button', { name: '刷新数据', exact: true }).click()
        await list.getByRole('button', { name: '训练任务 07', exact: true }).waitFor()
        await page.waitForFunction(() => document.querySelectorAll('.pt-task-list tbody > tr').length === 7)
        assert.equal(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled(), true)
        await page.evaluate(() => {
          window.paginationCount = 0
        })
        await page.getByRole('button', { name: '刷新数据', exact: true }).click()
        await list.getByRole('heading', { name: '还没有匹配的任务或资产', exact: true }).waitFor()
        assert.equal(await list.locator('.pt-task-empty svg').count(), 0, 'Empty lists show text only')
        await list.locator('.pt-task-empty').screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-empty-list.png`),
        })
        assert.equal(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled(), true)
        await page.evaluate(() => window.setLocale('en'))
        await page.locator('[data-area="data"]').click()
        await page.locator('.pt-task-list tbody .pt-task-name').first().waitFor()
        await page.setViewportSize({ width: width === 1280 ? 1248 : 390, height: width === 1280 ? 786 : 844 })
        await page.waitForFunction(() => !document.querySelector('.pt-assembling'))
        await checkListHeight()
        await page.evaluate(() => window.setLocale('zh-CN'))
        await page.locator('.pt-task-heading h2').filter({ hasText: '数据与题集' }).waitFor()
        await checkListHeight()
        assert.deepEqual(errors, [])
        results.push({
          theme,
          width,
          pagination33: true,
          scopedSearch: true,
          pageSize: true,
          sourceFailureRecovery: true,
          nextReadsMore: true,
          partialPageNoSkippedRows: true,
          fullPageAdvances: true,
          detailReturn: true,
          localized: true,
          empty: true,
          errors: 0,
        })
      } catch (error) {
        await page.screenshot({
          path: join(output, `${theme}-${width}-pagination-failure.png`),
          fullPage: true,
        })
        throw error
      } finally {
        await page.close()
      }
    }
  if (loadingOnly)
    for (const [theme, width] of flags['desktop-only']
      ? [
          ['light', 1512],
          ['dark', 1366],
        ]
      : [
          ['light', 1280],
          ['dark', 390],
        ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => {
        window.loadingTest = true
        window.openConsole('C')
      })
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).waitFor()
      const nav = page.getByRole('navigation', { name: '后训练功能分区' })
      // Verify the live DOM while reads resolve, including independent detail panels.
      const assembly = () =>
        page.locator('.pt-task-center').evaluate((root) =>
          root
            .getAnimations({ subtree: true })
            .filter((a) => a.id === 'pt-assemble')
            .map((a) => ({
              target: a.effect.target.className,
              duration: a.effect.getComputedTiming().endTime,
            })),
        )
      assert.deepEqual(await assembly(), [])
      for (const name of [
        '我的数据',
        '模型资产',
        '模型评测',
        '实验对比',
        '资源与任务',
        '项目管理',
        '我的训练',
      ]) {
        await nav.getByRole('button', { name, exact: true }).click()
        const parts = await assembly()
        assert.ok(
          parts.length >= 2 && parts.every((a) => a.duration <= 1120),
          name + ' should assemble independent parts',
        )
        if (name === '我的数据') {
          assert.ok(parts.some((a) => a.target.includes('pt-task-filters')))
          assert.ok(parts.some((a) => a.target.includes('pt-task-table-scroll')))
          await page.waitForFunction(() =>
            document.getAnimations().some((a) => a.id === 'pt-assemble' && a.currentTime >= 500),
          )
          await page.screenshot({ path: join(output, `${theme}-${width}-assembly.png`) })
          // Chromium applies emulation before dispatching the media query change event.
          await page.evaluate(() => {
            window.motionChanged = new Promise((resolve) =>
              matchMedia('(prefers-reduced-motion: reduce)').addEventListener(
                'change',
                (event) => resolve(event.matches),
                { once: true },
              ),
            )
          })
          await page.emulateMedia({ reducedMotion: 'reduce' })
          assert.equal(await page.evaluate(() => window.motionChanged), true)
          assert.deepEqual(await assembly(), [], 'Changing motion preferences cancels in-flight assembly')
          await page.emulateMedia({ reducedMotion: 'no-preference' })
        }
      }
      await page.waitForFunction(() => !document.getAnimations().some((a) => a.id === 'pt-assemble'))
      await nav.getByRole('button', { name: '我的训练', exact: true }).click()
      await page.getByRole('button', { name: '刷新数据', exact: true }).click()
      assert.deepEqual(await assembly(), [])
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await nav.getByRole('button', { name: '我的数据', exact: true }).click()
      assert.deepEqual(await assembly(), [])
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.evaluate(() => {
        window.blockQueries = { list_project_models: true }
        window.failQueries = { list_model_imports: true }
        window.readStarts = []
      })
      await nav.getByRole('button', { name: '模型资产', exact: true }).click()
      await page.getByRole('button', { name: '客服推理服务', exact: true }).waitFor({ timeout: 5000 })
      assert.ok(
        await page.evaluate(() => window.blockedReads.some((r) => r.name === 'list_project_models')),
        'A slow model directory is still pending while services already paint',
      )
      await page
        .locator('.pt-task-notice.is-warning')
        .filter({ hasText: '读取失败；已有数据保留。' })
        .waitFor()
      await page
        .getByRole('region', { name: '任务与资产列表', exact: true })
        .and(page.locator('[aria-busy=true]'))
        .waitFor({ timeout: 3000 })
      assert.equal(
        await page.locator('.pt-task-load-status [role=status]').filter({ hasText: '正在读取…' }).count(),
        0,
        'Background directory reads do not add visible notices',
      )
      assert.doesNotMatch(await page.locator('.pt-task-project').innerText(), /正在分块读取|正在刷新/)
      assert.equal(
        await page.evaluate(() => window.readStarts.filter((r) => r.name === 'read_training_result').length),
        0,
        'Model pages do not enrich unrelated training history',
      )
      await page.screenshot({
        path: join(output, `${theme}-${width}-partial-directories.png`),
        fullPage: true,
      })
      const warning = page
        .locator('.pt-task-notice.is-warning')
        .filter({ hasText: '读取失败；已有数据保留。' })
      const directoryTop = () =>
        page.locator('.pt-directory').evaluate((el) => el.getBoundingClientRect().top)
      const beforeDismiss = await directoryTop()
      await warning.getByRole('button', { name: '关闭提示' }).click()
      assert.equal(await warning.count(), 0)
      assert.equal(await directoryTop(), beforeDismiss)
      await page.evaluate(() => {
        window.blockQueries = { read_workload_observation: true }
        window.failQueries = {}
      })
      await page.getByRole('button', { name: '客服推理服务', exact: true }).click()
      await expectAssembly(page, '.pt-task-detail .ptx-pair .ptx-box')
      await page
        .locator('.pt-task-detail')
        .getByText('正在刷新，保留上次结果。', { exact: true })
        .waitFor({ timeout: 3000 })
      await page.waitForFunction(() => window.readStarts.some((r) => r.name === 'read_deployment'))
      await page
        .locator('.ptx-row')
        .filter({ hasText: '已传输' })
        .getByText('1 KiB', { exact: true })
        .waitFor({ timeout: 5000 })
      await page.evaluate(() => {
        window.blockQueries.read_deployment_metrics = true
      })
      await page.getByRole('button', { name: '资源监控', exact: true }).click()
      // Hold the metrics until after the overview transition would have finished.
      await page.waitForTimeout(1150)
      await page.getByRole('status').filter({ hasText: '正在读取监控采样…' }).waitFor({ timeout: 5000 })
      assert.equal(await page.getByText('暂无可用采样；缺测不按零值绘制。').count(), 0)
      await page.evaluate(() => {
        window.blockQueries.read_deployment_metrics = false
        for (const r of window.blockedReads) if (r.name === 'read_deployment_metrics') r.resolve()
      })
      await expectAssembly(page, '.pt-task-detail .ptx-dev')
      await page.locator('.ptx-dev svg').first().waitFor({ timeout: 5000 })
      assert.equal(await page.locator('.pt-load-chart').count(), 0)
      await page.getByRole('button', { name: '日志', exact: true }).click()
      await expectAssembly(page, '.pt-task-detail .ptx-box')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.getByRole('button', { name: '概览', exact: true }).click()
      await page.locator('.ptx-pair .ptx-box').first().waitFor()
      assert.deepEqual(await assembly(), [])
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.getByRole('button', { name: '返回列表', exact: true }).click()
      await page.evaluate(() => {
        window.blockQueries = { list_datasets: true, list_project_benchmarks: true }
      })
      await nav.getByRole('button', { name: '我的数据', exact: true }).click()
      await page.waitForFunction(() => window.blockedReads.some((r) => r.name === 'list_project_benchmarks'))
      await page.locator('.pt-task-subnav').getByRole('button', { name: '训练数据', exact: true }).click()
      await page.locator('.pt-load-row').first().waitFor({ timeout: 5000 })
      const list = page.getByRole('region', { name: '任务与资产列表' })
      assert.equal(await list.getAttribute('aria-busy'), 'true')
      await list.getByRole('columnheader', { name: '名称' }).waitFor()
      assert.equal(
        await list.locator('.pt-load-row').first().locator('td').count(),
        await list.getByRole('columnheader').count(),
      )
      const bone = list.locator('.pt-bone').first()
      await bone.waitFor()
      assert.notEqual(await bone.evaluate((el) => getComputedStyle(el, '::after').animationName), 'none')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      assert.equal(await bone.evaluate((el) => getComputedStyle(el, '::after').animationName), 'none')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      assert.equal(
        await page.locator('.pt-task-load-status [role=status]').count(),
        0,
        'First read is announced in the list, without a duplicate banner',
      )
      assert.match(await page.locator('.pt-task-initial-read').innerText(), /正在同步目录/)
      assert.equal(await page.locator('.pt-task-pagination').count(), 0)
      assert.equal(
        await page.locator('.pt-task-empty').count(),
        0,
        'A pending first read is not presented as an empty result',
      )
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-quiet-initial-read.png`),
        fullPage: true,
      })
      await page.locator('.pt-task-subnav').getByRole('button', { name: '全部数据', exact: true }).click()
      await page.evaluate(() => {
        window.blockQueries.list_project_benchmarks = false
        for (const read of window.blockedReads ?? [])
          if (read.name === 'list_project_benchmarks') read.resolve()
      })
      await page.getByRole('button', { name: '中文测试题集', exact: true }).waitFor({ timeout: 5000 })
      // Old requests finish after navigation: neither rows nor failure notices may leak into this section.
      await page.evaluate(() => {
        for (const read of window.blockedReads ?? [])
          if (read.name !== 'list_datasets') read.reject(Error('SYNTHETIC_STALE_FAILURE'))
      })
      await page.waitForTimeout(100)
      assert.equal(
        await page
          .locator('.pt-task-notice.is-warning')
          .filter({ hasText: '读取失败；已有数据保留。' })
          .count(),
        0,
      )
      await page.evaluate(() => {
        window.blockQueries = {}
        window.holdExperiments = true
        window.readStarts = []
      })
      await nav.getByRole('button', { name: '实验对比', exact: true }).click()
      await page.getByRole('button', { name: '实验管理', exact: true }).click()
      await page.waitForFunction(() => typeof window.releaseExperiments === 'function')
      await page
        .getByLabel('选择实验', { exact: true })
        .and(page.locator(':disabled'))
        .waitFor({ timeout: 5000 })
      await page
        .locator('.xp .pt-load-select[aria-busy=true] .pt-action-spinner')
        .first()
        .waitFor({ timeout: 5000 })
      await page.getByRole('button', { name: '快速对比', exact: true }).click()
      await page.getByLabel('基线评测', { exact: true }).selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
      assert.doesNotMatch(
        await page.locator('.pt-task-center').innerText(),
        /实验记录 · 正在读取|评测目录 · 正在读取/,
      )
      assert.equal(
        await page.evaluate(() => window.readStarts.filter((r) => r.name === 'list_evaluations').length),
        1,
        'Only the first page is fetched while local experiments are held: ' +
          JSON.stringify(await page.evaluate(() => window.readStarts)),
      )
      await page.getByRole('button', { name: '加载更多评测', exact: true }).click()
      await page.getByLabel('候选评测', { exact: true }).selectOption('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
      assert.equal(
        await page.evaluate(() => window.readStarts.filter((r) => r.name === 'list_evaluations').length),
        2,
        JSON.stringify(await page.evaluate(() => window.readStarts)),
      )
      await page.evaluate(() => {
        window.holdExperiments = false
        window.releaseExperiments?.()
        for (const read of window.blockedReads ?? []) read.resolve()
      })
      await page.screenshot({
        path: join(output, `${theme}-${width}-incremental-experiments.png`),
        fullPage: true,
      })
      await page.evaluate(() => {
        window.holdMembers = true
      })
      await nav.getByRole('button', { name: '项目管理', exact: true }).click()
      await page.waitForFunction(() => window.membersHeld === true)
      await page.locator('.pm-list[aria-busy=true]').waitFor()
      assert.doesNotMatch(await page.locator('.pt-task-center').innerText(), /正在读取…/)
      await page.evaluate(() => {
        window.holdMembers = false
        window.releaseMembers()
      })
      await page.locator('.pm-list[aria-busy=false]').waitFor()
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        assembly: true,
        partialDirectories: true,
        quietBackgroundReads: true,
        quietInitialRead: true,
        quietProjectReads: true,
        independentDeploymentPanels: true,
        noUnrelatedHistoryReads: true,
        incrementalExperiments: true,
        lateFailuresIgnored: true,
        errors: 0,
      })
      await page.close()
    }
  if (contractOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate(() => {
          window.contract1445 = true
          window.contractStep = 2
          window.evalCases = 0
          window.holdTrainer = true
          window.openConsole('C')
        })
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
        await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).click()
        await expectAssembly(page, '.pt-task-detail .pt-task-card')
        const loss = page
          .locator('.pt-task-chart')
          .filter({ has: page.getByRole('heading', { name: 'Loss 趋势', exact: true }) })
        await page.waitForFunction(() => document.querySelectorAll('.pt-task-detail svg circle').length > 0)
        for (const step of [3, 5]) {
          await page.evaluate((step) => (window.contractStep = step), step)
          await page.waitForFunction(
            (step) =>
              [...document.querySelectorAll('.ptx-summary b')].some(
                (e) => e.textContent.split(' / ')[0] === String(step),
              ),
            step,
          )
        }
        assert.match(await loss.innerText(), /已收到 3 个实际采样点/)
        await loss.scrollIntoViewIfNeeded()
        await page.screenshot({ path: join(output, `${theme}-${width}-native-loss.png`), fullPage: true })
        await page.getByRole('button', { name: '训练监控', exact: true }).click()
        await expectAssembly(page, '.pt-task-detail .pt-training-monitor .ptx-box')
        assert.match(
          await page.locator('.pt-training-monitor .ptx-summary').first().textContent(),
          /训练器采样数正在读取…/,
        )
        await page.getByRole('slider', { name: 'GPU 利用率', exact: true }).waitFor()
        await page.locator('.ptx-more:not([open]) > summary').filter({ hasText: 'GPU 采样状态' }).click()
        await page.getByText('训练容器 NVIDIA-SMI', { exact: true }).waitFor()
        await page.getByRole('button', { name: '返回列表', exact: true }).click()
        await page.evaluate(() => {
          window.holdTrainer = false
          window.releaseTrainer?.()
          window.holdAggregate = true
        })
        await page
          .getByRole('navigation', { name: '后训练功能分区' })
          .getByRole('button', { name: '模型评测', exact: true })
          .click()
        await page.getByRole('button', { name: '中文能力验证', exact: true }).click()
        await expectAssembly(page, '.pt-task-detail .ptx-summary')
        for (const count of [0, 2, 4]) {
          await page.evaluate((n) => (window.evalCases = n), count)
          await page.waitForFunction((n) => {
            const p = [...document.querySelectorAll('.ptx-summary>div')].find((e) =>
              e.textContent.includes('已完成题数'),
            )
            return p?.querySelector('b')?.textContent === String(n)
          }, count)
        }
        await page.getByText('当前为部分结果，不能作为最终评测结论。', { exact: true }).waitFor()
        await page.screenshot({
          path: join(output, `${theme}-${width}-evaluation-progress.png`),
          fullPage: true,
        })
        assert.equal(
          await page
            .locator('.pt-task-detail')
            .evaluate((el) => el.getAnimations({ subtree: true }).some((a) => a.id === 'pt-assemble')),
          false,
          'Polling must not restart assembly',
        )
        await page.getByRole('button', { name: '逐题结果', exact: true }).click()
        await expectAssembly(page, '.pt-task-detail .pt-task-card')
        await page.getByRole('button', { name: '返回列表', exact: true }).click()
        await page.evaluate(() => {
          window.holdAggregate = false
          window.releaseAggregate?.()
        })
        await page
          .getByRole('navigation', { name: '后训练功能分区' })
          .getByRole('button', { name: '我的数据', exact: true })
          .click()
        await page.getByRole('button', { name: '创建评测题集', exact: true }).click()
        await page.getByLabel('题集来源', { exact: true }).selectOption('url')
        await page
          .getByLabel('题集文件网址', { exact: true })
          .fill('https://github.com/example/data/blob/fixed/test.jsonl')
        await page.getByLabel('题集名称', { exact: true }).fill('网址合成题集')
        await page.getByLabel('网址数据格式', { exact: true }).selectOption('benchmark-cases-v1')
        await page.getByLabel('评分器', { exact: true }).selectOption('exact-text-v1')
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-url-import-form.png`),
          fullPage: true,
        })
        await page.getByRole('dialog').getByRole('button', { name: '创建评测题集', exact: true }).click()
        await page.getByRole('button', { name: '允许一次', exact: true }).click()
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        const request = await page.evaluate(
          () =>
            window.effectCalls
              .filter(
                (c) =>
                  c.name === 'posttrain.console.bind' &&
                  c.input.action === 'invoke' &&
                  c.input.tool === 'posttrain_cloud_prepare',
              )
              .at(-1).input.args.request,
        )
        assert.equal(request.sourceFormat, 'benchmark-cases-v1')
        assert.equal(request.sourceUrl, 'https://github.com/example/data/blob/fixed/test.jsonl')
        assert.equal(request.scorer, 'exact-text-v1')
        assert.equal(request.catalogId, undefined)
        await page.keyboard.press('Escape')
        await page.evaluate(() => window.addUrlBenchmark())
        await page.getByRole('button', { name: '网址导入测试', exact: true }).click()
        await page.getByText('平台正在下载、校验并冻结题集；尚未就绪。', { exact: true }).waitFor()
        await page.evaluate(() => (window.importReady = true))
        await page
          .getByText('题集已就绪，可用于评测；原文件归档状态单独显示。', { exact: true })
          .waitFor({ timeout: 12000 })
        await page.getByRole('button', { name: '重试题集归档', exact: true }).waitFor()
        await page.screenshot({
          path: join(output, `${theme}-${width}-url-import-ready.png`),
          fullPage: true,
        })
        await page.evaluate(() => window.setLocale('en'))
        await page.getByRole('heading', { name: 'Benchmark URL import', exact: true }).waitFor()
        assert.equal(
          await page
            .locator('.pt-task-center')
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
            .catch(() => page.locator('body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)),
          true,
        )
        assert.deepEqual(errors, [])
        results.push({
          theme,
          width,
          nativeLossWithBlockedTrainer: true,
          gpuSource: true,
          progressWithBlockedAggregate: true,
          urlPrepare: true,
          readyBeforeArchive: true,
          localized: true,
          errors: 0,
        })
      } catch (error) {
        await page.screenshot({
          path: join(output, `${theme}-${width}-contract-failure.png`),
          fullPage: true,
        })
        console.log(JSON.stringify({ errors, body: await page.locator('body').innerText() }))
        throw error
      } finally {
        await page.close()
      }
    }
  if (additiveOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&login=1&additive=legacy`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => window.openConsole('C'))
      await page.getByRole('heading', { name: '登录后训练工作台', exact: true }).waitFor()
      await page.getByLabel('访问 Token', { exact: true }).fill('synthetic-browser-token')
      await page.getByRole('button', { name: '登录工作台', exact: true }).click()
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '新建训练', exact: true }).click()
      assert.equal(await page.getByLabel('Agent 协助', { exact: true }).isEnabled(), false)
      await page
        .getByText('当前宿主或界面模式不支持 Agent 协助；请使用支持任务交接的版本。', { exact: true })
        .waitFor()
      assert.equal(
        await page.getByLabel('训练配方', { exact: true }).isEnabled(),
        true,
        'Manual training remains available',
      )
      await page.evaluate(() => window.setLocale('en'))
      await page
        .getByText(
          'Agent assistance is unavailable in this host or interface mode. Use a version that supports task handoffs.',
          { exact: true },
        )
        .waitFor()
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        manualWorkbench: true,
        noRawSdkRequired: true,
        assistanceUnavailableExplicit: true,
        localized: true,
        errors: 0,
      })
      await page.close()
    }
  if (additiveOnly) {
    const url = `http://127.0.0.1:${server.address().port}/?additive=matched`,
      errors = []
    let page
    async function openFresh(fixture) {
      page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
      page.on('pageerror', (e) => errors.push(e.message))
      if (fixture)
        await page.addInitScript((state) => {
          window.syntheticRecovery = state
        }, fixture)
      else await page.addInitScript(() => (window.holdLogin = true))
      await page.goto(url)
      await page.waitForFunction(() => !!window.openConsole)
      if (fixture) assert.equal(await page.evaluate(() => sessionStorage.length), 0)
      await page.evaluate(() => {
        if (!window.syntheticRecovery) window.completedTraining()
        window.openConsole('C')
      })
    }
    async function closeAndReopen() {
      const fixture = await page.evaluate(() => window.syntheticHostSnapshot())
      await page.close()
      await openFresh(fixture)
    }
    try {
      await openFresh()
      await page.getByText('正在加载工作台…', { exact: true }).waitFor()
      assert.equal(await page.locator('input[type=password]').count(), 0)
      await page.evaluate(() => {
        window.holdLogin = false
        window.releaseLogin()
      })
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '新建训练', exact: true }).click()
      await selectTrainingModel(page, modelId)
      await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
      await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
      await page.getByLabel('业务目标', { exact: true }).fill('恢复原操作并交接')
      await page.getByLabel('验收条件', { exact: true }).fill('完成训练并登记版本')
      await page.getByLabel('Agent 协助', { exact: true }).check()
      await page.getByRole('button', { name: '提交训练', exact: true }).click()
      await page.getByRole('dialog', { name: '合成原生审批', exact: true }).waitFor()
      const rejected = await page.evaluate(
        () => window.effectCalls.findLast((c) => c.input.tool === 'posttrain_training_submit').input,
      )
      await page.evaluate(() => window.openProgress())
      await page.getByRole('button', { name: '拒绝', exact: true }).click()
      await closeAndReopen()
      await page.waitForFunction((id) => window.approvalReads.includes(id), rejected.operationId)
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '新的训练请求', exact: true }).click()
      await page.getByRole('button', { name: '继续确认', exact: true }).click()
      assert.equal(
        await page.getByLabel('Agent 协助', { exact: true }).isChecked(),
        false,
        'The rejected request does not opt in a new operation',
      )
      await page.getByLabel('Agent 协助', { exact: true }).check()
      await page.getByRole('button', { name: '提交训练', exact: true }).click()
      await page.getByRole('dialog', { name: '合成原生审批', exact: true }).waitFor()
      const submissions = () =>
        page.evaluate(() => window.effectCalls.filter((c) => c.name === 'posttrain.ui.execute').length)
      const before = await submissions()
      await page.evaluate(() => window.openProgress())
      await page.getByRole('button', { name: '允许一次', exact: true }).click()
      const { taskId, ...original } = await page.evaluate(() => window.completeApprovedReceipt())
      assert.equal(
        taskId,
        rejected.taskId,
        'A fresh approved attempt can target the same frozen request after rejection',
      )
      assert.notEqual(original.operationId, rejected.operationId)
      await closeAndReopen()
      const recoveries = () =>
        page.evaluate(() =>
          window.queries.filter((q) => q.name === 'posttrain.assist.recoverhandoff').map((q) => q.input),
        )
      await page.waitForFunction(
        () => window.queries.filter((q) => q.name === 'posttrain.assist.recoverhandoff').length >= 2,
      )
      assert.equal(
        await page.evaluate(() => window.handoffStarts.length),
        0,
        'Pending cloud acceptance cannot start a native handoff',
      )
      await page.evaluate(() => {
        window.acceptanceAvailable = true
      })
      await page.getByText('任务已提交，Agent 会话已创建，可从 AGH 侧边栏进入。', { exact: true }).waitFor()
      assert.equal(
        await submissions(),
        before,
        'Recovering a completed original receipt never replays the cloud effect',
      )
      const observed = await page.evaluate(() => ({
        starts: window.handoffStarts,
        reference: window.assistance[0].id,
        rawCreates: window.chatCreates ?? [],
        inbox: window.queries.filter((q) => q.name === 'posttrain.assist.inbox'),
        reads: window.approvalReads,
      }))
      assert.deepEqual(
        observed.starts,
        [observed.reference, observed.reference],
        'Retry uses the exact same native handoff identity',
      )
      assert.deepEqual(observed.rawCreates, [])
      assert.deepEqual(observed.inbox, [])
      assert.ok(observed.reads.includes(original.operationId))
      const checked = await recoveries()
      assert.ok(checked.length >= 3)
      assert.deepEqual(
        checked,
        checked.map(() => original),
        'Only the original workspace and approved operation are queried',
      )
      const consoleReads = await page.evaluate(
        () => window.queries.filter((q) => q.name === 'posttrain.console.read').length,
      )
      await page.waitForFunction(
        (count) => window.queries.filter((q) => q.name === 'posttrain.console.read').length > count,
        consoleReads,
      )
      assert.deepEqual(await recoveries(), checked, 'Terminal work has no additional recovery polling')
      assert.equal(await page.getByText('操作被拒绝；当前输入仍保留。', { exact: true }).count(), 0)
      const unavailable = await page.evaluate(() => window.refuseHistorical())
      await page.getByRole('button', { name: '刷新数据', exact: true }).click()
      await page.getByRole('button', { name: '已完成的历史训练', exact: true }).click()
      const retry = page.getByRole('button', { name: '重试 Agent 协助', exact: true })
      await retry.click({ timeout: 6000 })
      await page.waitForFunction(() => window.handoffStarts.length === 4, undefined, { timeout: 6000 })
      const retried = await page.evaluate(() => ({
        starts: window.handoffStarts.slice(2),
        attempts: window.effectCalls
          .filter((c) => c.name === 'posttrain.assist.retry')
          .map((c) => c.input.assistanceId),
      }))
      assert.deepEqual(retried.attempts, [unavailable])
      assert.notEqual(retried.starts[0], unavailable)
      assert.equal(retried.starts[0], retried.starts[1])
      await page.locator('a[href*="ordinary-' + retried.starts[0] + '"]').waitFor({ timeout: 5000 })
      await retry.waitFor({ state: 'hidden', timeout: 5000 })
      assert.equal(await submissions(), before, 'Retrying assistance must never repeat cloud submission')
      assert.deepEqual(errors, [])
      results.push({
        manualHandoffRecovery: true,
        sameRunRetryAfterRejectedReload: true,
        additiveRecoveryFromFreshTab: true,
        delayedAcceptance: true,
        exactHandoffRetry: true,
        noRawSdk: true,
        errors: 0,
      })
    } finally {
      await page?.close()
    }
  }
  if (approvalOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 390],
    ])
      for (const outcome of [
        'allowed',
        'canvas-recovery',
        'refused',
        'receipt-outage',
        'receipt-outage-refused',
      ]) {
        const page = await browser.newPage({ viewport: { width, height: 1000 } }),
          errors = []
        page.on('pageerror', (e) => errors.push(e.message))
        try {
          await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&login=1`)
          await page.waitForFunction(() => !!window.openConsole)
          await page.evaluate(() => {
            window.useAdditiveUi()
            window.openConsole('C')
          })
          await page.getByRole('heading', { name: '登录后训练工作台', exact: true }).waitFor()
          await page.getByLabel('访问 Token', { exact: true }).fill('synthetic-browser-token')
          await page.getByRole('button', { name: '登录工作台', exact: true }).click()
          await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
          await page.getByRole('button', { name: '新建训练', exact: true }).click()
          await selectTrainingModel(page, modelId)
          await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
          await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
          await page.getByLabel('业务目标', { exact: true }).fill('测试目标')
          await page.getByLabel('验收条件', { exact: true }).fill('完成训练并登记版本')
          await page.getByRole('button', { name: '提交训练', exact: true }).click()
          const native = page.getByRole('dialog', { name: '合成原生审批', exact: true })
          await native.waitFor()
          await page.waitForFunction(() => window.approvalReads.length > 0)
          assert.equal(await page.locator('dialog.pt-task-drawer').evaluate((el) => el.open), false)
          assert.equal(await page.evaluate(() => window.acceptedTrainingCount ?? 0), 0)
          if (outcome === 'canvas-recovery') {
            await page.evaluate(() => window.openProgress())
            await page.getByLabel('所属项目', { exact: true }).waitFor({ state: 'detached' })
            await page.evaluate(() => window.openConsole('C'))
            await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
            const button = (name) => page.getByRole('button', { name, exact: true })
            await button('可视化训练').click()
            const resume = button('继续核对原审批')
            await resume.waitFor({ timeout: 6000 })
            const top = () => page.locator('.pt-vc').evaluate((el) => el.getBoundingClientRect().top)
            const before = await top()
            await button('关闭提示').click()
            assert.equal(await resume.count(), 0)
            assert.equal(await top(), before)
            await page.getByRole('button', { name: /^待核对/ }).click()
            await resume.click()
          }
          if (outcome.startsWith('receipt-outage')) {
            await page.evaluate(() => (window.failReceiptPoll = true))
            await page.getByRole('status').filter({ hasText: 'synthetic receipt outage' }).waitFor()
            assert.equal(
              await page.locator('dialog.pt-task-drawer').evaluate((el) => el.open),
              false,
              'A failed receipt read must not put the business dialog over the native approval',
            )
          }
          await page.screenshot({
            animations: 'disabled',
            path: join(output, `${theme}-${width}-${outcome}-approval.png`),
          })
          await native
            .getByRole('button', { name: outcome.endsWith('refused') ? '拒绝' : '允许一次', exact: true })
            .click()
          const expected = outcome.endsWith('refused')
            ? '操作被拒绝；当前输入仍保留。'
            : '平台已受理，请查看任务进度；受理不代表完成。'
          const feedback = page.getByText(expected, { exact: true })
          await feedback.waitFor()
          if (outcome === 'canvas-recovery') {
            await page.locator('.pt-task-detail .pt-vc').waitFor({ timeout: 6000 })
            assert.match(await page.locator('.pt-task-detail').innerText(), /新的训练请求/)
            assert.equal(await page.getByText('原操作已完成。').count(), 0)
          }
          if (!outcome.endsWith('refused')) {
            const dismiss = page.getByRole('button', { name: '关闭提示', exact: true })
            assert.equal(await dismiss.count(), 1, 'One dismissible submission notice')
            await page.screenshot({ path: join(output, theme + '-' + outcome + '-bubble.png') })
            await dismiss.click()
            await feedback.waitFor({ state: 'hidden' })
          }
          assert.equal(
            await page.evaluate(() => window.acceptedTrainingCount ?? 0),
            outcome.endsWith('refused') ? 0 : 1,
          )
          if (outcome.endsWith('refused'))
            assert.equal(await page.locator('dialog.pt-task-drawer').evaluate((el) => el.open), true)
          else if (['allowed', 'receipt-outage'].includes(outcome))
            assert.equal(
              await page.locator('dialog.pt-task-drawer[open]').count(),
              0,
              'Success returns to the list without another confirmation',
            )
          assert.deepEqual(errors, [])
          await page.screenshot({
            animations: 'disabled',
            path: join(output, `${theme}-${width}-${outcome}-settled.png`),
          })
          results.push({
            theme,
            width,
            outcome,
            restrictedSdk: true,
            approvalVisible: true,
            originalOperationOnly: true,
            nativeAuthorityPreserved: true,
            errors: 0,
          })
        } catch (error) {
          await page.screenshot({
            animations: 'disabled',
            path: join(output, `${theme}-${width}-${outcome}-failure.png`),
          })
          console.error(await page.locator('body').innerText())
          throw error
        } finally {
          await page.close()
        }
      }
  if (receiptOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['light', 390],
      ['dark', 1280],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => {
        window.receiptTest = true
        window.completedTraining()
        window.openConsole('C')
      })
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '已完成的历史训练', exact: true }).click()
      const receipt = page.locator('.pt-receipt')
      await receipt.locator(':scope > summary').click()
      await receipt.scrollIntoViewIfNeeded()
      assert.match(await receipt.innerText(), /训练配置|结果回执/)
      assert.match(await receipt.innerText(), /学习率\s*0/)
      assert.equal(await receipt.locator('dd dl').count(), 0)
      assert.equal(
        await receipt.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        true,
        'Receipt must fit the viewport',
      )
      const tech = receipt.locator(':scope > .pt-receipt-group')
      assert.equal(await tech.evaluate((el) => el.open), false)
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-receipt-zh.png`),
      })
      await tech.locator(':scope > summary').click()
      await tech.getByText('训练器摘要', { exact: true }).click()
      await tech.getByText('最近 Loss', { exact: true }).waitFor()
      assert.equal(await receipt.locator('dd dl').count(), 0)
      assert.equal(await receipt.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await receipt.getByRole('button', { name: '复制 输出模型版本', exact: true }).click()
      await receipt
        .getByRole('button', { name: '复制 输出模型版本', exact: true })
        .getByText('已复制', { exact: true })
        .waitFor()
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), modelId)
      await tech.locator(':scope > summary').click()
      await page.evaluate(() => window.setLocale('en'))
      await receipt.getByRole('heading', { name: 'Training configuration', exact: true }).waitFor()
      assert.match(await receipt.innerText(), /Result receipt/)
      await receipt.scrollIntoViewIfNeeded()
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-receipt-en.png`),
      })
      await page.evaluate(() => {
        window.receiptMissingResult = true
      })
      await page.getByRole('button', { name: 'Refresh status', exact: true }).click()
      await receipt.getByText('No result receipt has been provided yet', { exact: true }).waitFor()
      assert.deepEqual(errors, [])
      assert.equal(
        await page.evaluate(() => window.effectCalls.filter((e) => e.name === 'posttrain.ui.execute').length),
        0,
      )
      results.push({
        theme,
        width,
        receipt: true,
        localized: true,
        copy: true,
        partialReceipt: true,
        noCloudWrites: true,
        errors: 0,
      })
      await page.close()
    }
  if (selectStyleOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 1280],
      ['light', 390],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      async function checkNative(context) {
        const values = await page.locator('.pt-console select').evaluateAll((elements) =>
          elements
            .filter((el) => el.getBoundingClientRect().width && el.getBoundingClientRect().height)
            .map((el) => {
              const s = getComputedStyle(el)
              return {
                label: el.labels?.[0]?.textContent ?? el.getAttribute('aria-label'),
                radius: s.borderRadius,
                border: s.borderTopWidth,
                appearance: s.appearance,
                arrow: s.backgroundImage,
                height: parseFloat(s.minHeight),
                font: s.fontSize,
                paddingStart: s.paddingInlineStart,
                paddingEnd: s.paddingInlineEnd,
                scheme: s.colorScheme,
              }
            }),
        )
        assert.ok(values.length, context + ' renders native selectors')
        const customPicker = await page.evaluate(
          () => CSS.supports('appearance:base-select') && CSS.supports('selector(::picker(select))'),
        )
        for (const v of values) {
          assert.equal(v.radius, '8px', context + ': ' + v.label)
          assert.equal(v.border, '1px')
          assert.equal(v.appearance, customPicker ? 'base-select' : 'none')
          assert.match(v.arrow, /linear-gradient/)
          assert.ok(v.height >= 40)
          assert.equal(v.font, '12px')
          assert.equal(v.paddingStart, '14px')
          assert.equal(v.paddingEnd, '40px')
          assert.equal(v.scheme, theme)
        }
      }
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate(() => {
          window.pauseFirstSnapshot = true
          window.openConsole('C')
        })
        await page.waitForFunction(
          () => window.continueSnapshot && window.readStarts?.some((r) => r.name === 'list_projects'),
          null,
          { timeout: 4000 },
        )
        await page.evaluate(() => window.continueSnapshot())
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
        await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).waitFor()
        assert.equal(
          await page.evaluate(() => window.readStarts.filter((r) => r.name === 'list_projects').length),
          1,
        )
        await checkNative('Project and pagination')
        await page.evaluate(() => {
          window.moduleReview = true
        })
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-select-toolbar.png`),
          fullPage: true,
        })
        await page.getByRole('button', { name: '新建训练', exact: true }).click()
        const data = page.getByLabel('训练数据集', { exact: true }),
          recipe = page.getByLabel('训练配方', { exact: true }),
          model = page.getByRole('combobox', { name: '基础模型', exact: true })
        await data.selectOption(modelId)
        await recipe.selectOption('sft-lora-v1')
        await checkNative('Training form')
        assert.equal(await data.locator('option[value="dataset-eval"]').count(), 0)
        assert.match(
          await data.locator('option[value="dataset-invalid"]:disabled').innerText(),
          /数据尚未就绪/,
        )
        if (await data.evaluate((el) => getComputedStyle(el).appearance === 'base-select')) {
          await data.click()
          await data.and(page.locator(':open')).waitFor({ timeout: 3000 })
          const style = await data.evaluate((el) => {
            const panel = getComputedStyle(el, '::picker(select)'),
              selected = getComputedStyle(el.selectedOptions[0])
            const model = getComputedStyle(document.querySelector('.pt-model-picker-trigger'))
            return [
              panel.borderRadius,
              model.borderRadius,
              panel.backgroundColor,
              model.backgroundColor,
              selected.backgroundColor,
            ]
          })
          assert.equal(style[0], style[1])
          assert.equal(style[2], style[3])
          assert.notEqual(style[2], style[4])
          await page.waitForFunction(
            () => {
              const picker = document.querySelector('select:open')
              return picker && getComputedStyle(picker, '::picker(select)').opacity === '1'
            },
            null,
            { timeout: 2500 },
          )
          await page.screenshot({ path: join(output, theme + '-' + width + '-open-dataset.png') })
          await page.keyboard.press('Escape')
          assert.equal(await data.inputValue(), modelId)
          assert.ok(await recipe.isVisible())
        }
        await page.evaluate(() => {
          window.moduleReview = false
        })
        const base = await model.evaluate((el) => {
          const s = getComputedStyle(el)
          return {
            radius: s.borderRadius,
            border: s.borderTopWidth,
            height: s.minHeight,
            padding: s.paddingInlineStart,
          }
        })
        assert.deepEqual(base, { radius: '8px', border: '1px', height: '52px', padding: '14px' })
        assert.equal(await recipe.evaluate((el) => getComputedStyle(el).minHeight), '52px')
        await page.keyboard.press('Tab')
        await recipe.focus()
        assert.equal(await recipe.evaluate((el) => getComputedStyle(el).outlineWidth), '2px')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        assert.equal(await recipe.evaluate((el) => getComputedStyle(el).transitionDuration), '0s')
        await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'active' })
        assert.equal(await recipe.evaluate((el) => getComputedStyle(el).appearance), 'auto')
        assert.equal(await recipe.evaluate((el) => getComputedStyle(el).backgroundImage), 'none')
        await page.emulateMedia({ forcedColors: 'none' })
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-select-training.png`),
          fullPage: true,
        })
        const refreshStart = await page.evaluate(() => {
          window.blockQueries = { list_datasets: true }
          return window.readStarts.length
        })
        await page
          .locator('.pt-studio-field')
          .filter({ has: data })
          .locator('..')
          .getByRole('button', { name: '刷新选项', exact: true })
          .click()
        await data.and(page.locator(':disabled')).waitFor()
        assert.ok(
          await page.evaluate(
            (start) => window.readStarts.slice(start).some((r) => r.name === 'read_training_inputs'),
            refreshStart,
          ),
          'Manual dataset refresh must recheck training eligibility',
        )
        assert.equal(await data.evaluate((el) => getComputedStyle(el).cursor), 'not-allowed')
        assert.equal(await data.evaluate((el) => getComputedStyle(el).opacity), '1')
        const indicator = data.locator('..').locator('.pt-action-spinner')
        await indicator.waitFor()
        assert.equal(await data.inputValue(), modelId)
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-select-disabled.png`),
          fullPage: true,
        })
        await page.evaluate(() => {
          window.blockQueries = {}
          for (const r of window.blockedReads ?? []) r.resolve()
        })
        await data.and(page.locator(':enabled')).waitFor()
        assert.equal(await data.inputValue(), modelId)
        await indicator.waitFor({ state: 'detached' })
        await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
        await page.evaluate(() => {
          window.blockQueries = { list_datasets: true }
        })
        await page.getByRole('button', { name: '新建训练', exact: true }).click()
        await data.waitFor()
        assert.equal(
          await data.isEnabled(),
          true,
          'Reopening a fresh directory should not block on another read',
        )
        assert.equal(await data.inputValue(), modelId)
        await page.evaluate(() => {
          window.blockQueries = {}
        })
        await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
        const nav = page.getByRole('navigation', { name: '后训练功能分区' })
        await nav.getByRole('button', { name: '模型资产', exact: true }).click()
        await page.getByRole('button', { name: '部署模型', exact: true }).click()
        await page.getByText('更多设置', { exact: true }).click()
        await page.getByLabel('推理框架', { exact: true }).and(page.locator(':enabled')).waitFor()
        await checkNative('Deployment form')
        const formCalls = (query) =>
          page.evaluate(
            (q) =>
              window.queries
                .filter((call) => call.name === 'posttrain.console.lookup' && call.input.query === q)
                .map((call) => call.input.args),
            query,
          )
        const deploymentCalls = await formCalls('read_deployment_form')
        assert.equal(deploymentCalls.length, 1)
        assert.equal(deploymentCalls[0].projectId, projectId)
        assert.ok(deploymentCalls[0].sources.includes('list_base_models'))
        assert.ok(deploymentCalls[0].sources.includes('read_serving_profiles'))
        assert.equal((await formCalls('read_serving_profiles')).length, 0)
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-select-deployment.png`),
          fullPage: true,
        })
        const versions = page.locator('#pt-field-modelVersionId')
        await versions.and(page.locator('[aria-busy=false]')).waitFor()
        await page.evaluate(() => {
          window.blockQueries = { list_project_models: true }
          window.blockedReads = []
        })
        await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
        await page.waitForFunction(() => window.blockedReads.some((r) => r.name === 'list_project_models'))
        await page.getByRole('button', { name: '部署模型', exact: true }).click()
        await versions.click()
        await page
          .locator('.pt-model-picker-list [role=option]:not([aria-disabled=true])')
          .first()
          .waitFor({ timeout: 3000 })
        await page.evaluate(() => {
          window.blockQueries = {}
          window.failQueries = { list_project_models: true }
          for (const r of window.blockedReads) r.resolve()
        })
        await versions.and(page.locator(':disabled')).waitFor({ timeout: 3000 })
        await page.evaluate(() => {
          window.failQueries = {}
        })
        await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
        await nav.getByRole('button', { name: '模型评测', exact: true }).click()
        await page.getByRole('button', { name: '新建评测', exact: true }).click()
        await page.getByLabel('评测范围', { exact: true }).waitFor()
        await checkNative('Evaluation form')
        const evaluationCalls = await formCalls('read_evaluation_form')
        assert.equal(evaluationCalls.length, 1)
        assert.equal(evaluationCalls[0].projectId, projectId)
        assert.ok(evaluationCalls[0].sources.includes('list_project_benchmarks'))
        assert.ok(evaluationCalls[0].sources.includes('list_benchmark_resource_profiles'))
        assert.ok(!evaluationCalls[0].sources.includes('list_benchmark_leases'))
        assert.equal((await formCalls('list_benchmark_resource_profiles')).length, 0)
        assert.equal(
          await page.evaluate(() => window.readStarts.some((r) => r.name === 'list_benchmark_leases')),
          false,
        )
        await page.getByText('更多设置', { exact: true }).click()
        await page.waitForFunction(() => window.readStarts.some((r) => r.name === 'list_benchmark_leases'))
        await page.getByLabel('评测租约 ID', { exact: true }).and(page.locator(':enabled')).waitFor()
        await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
        await nav.getByRole('button', { name: '实验对比', exact: true }).click()
        await page.getByLabel('基线评测', { exact: true }).waitFor()
        await checkNative('Experiment comparison')
        await nav.getByRole('button', { name: '项目管理', exact: true }).click()
        await page.getByRole('button', { name: '邀请成员', exact: true }).click()
        await page.getByLabel('项目角色', { exact: true }).waitFor()
        await checkNative('Project management')
        await page.keyboard.press('Escape')
        await nav.getByRole('button', { name: '我的训练', exact: true }).click()
        await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).click()
        await page.getByRole('button', { name: '训练监控', exact: true }).click()
        await page.getByRole('combobox', { name: /训练轮次/ }).waitFor()
        await checkNative('Training monitor')
        await page.getByRole('button', { name: '返回列表', exact: true }).click()
        await nav.getByRole('button', { name: '模型资产', exact: true }).click()
        await page.getByRole('button', { name: '客服推理服务', exact: true }).click()
        await page.getByRole('button', { name: '资源监控', exact: true }).click()
        await page.getByRole('combobox', { name: /监控窗口/ }).waitFor()
        await checkNative('Deployment monitor')
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-select-monitor.png`),
          fullPage: true,
        })
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'Selects do not overflow the page',
        )
        assert.equal(
          await page.evaluate(
            () =>
              window.effectCalls.filter((c) =>
                ['posttrain_training_submit', 'posttrain_cloud_execute'].includes(c.input?.tool),
              ).length,
          ),
          0,
        )
        assert.deepEqual(errors, [])
        results.push({
          theme,
          width,
          consistentSelectors: true,
          formAndToolbarDensities: true,
          focus: true,
          reducedMotion: true,
          highContrast: true,
          disabledAndRecovery: true,
          monitorAndManagement: true,
          noCloudWrites: true,
          errors: 0,
        })
      } catch (error) {
        await page.screenshot({
          animations: 'disabled',
          path: join(output, `${theme}-${width}-select-failure.png`),
          fullPage: true,
        })
        throw error
      } finally {
        await page.close()
      }
    }
  if (modelPickerOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate(() => {
          window.completedTraining()
          window.blockQueries = {
            list_training_jobs: true,
            read_training_inputs: true,
            list_base_models: true,
            list_datasets: true,
            list_training_resources: true,
            list_project_models: true,
          }
          window.openConsole('C')
        })
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
        await page.waitForFunction(() => window.blockedReads?.some((r) => r.name === 'list_training_jobs'))
        await page.getByRole('button', { name: '新建训练', exact: true }).click()
        await page.waitForFunction(() => window.blockedReads?.length === 5)
        const reads = await page.evaluate(() =>
          window.queries.filter((q) => q.name === 'posttrain.console.lookup').map((q) => q.input),
        )
        assert.deepEqual(
          reads.filter((q) => q.query === 'read_training_form').map((q) => q.args),
          [
            {
              projectId,
              sources: [
                'list_training_recipes',
                'read_training_inputs',
                'list_base_models',
                'list_datasets',
                'list_training_resources',
              ],
            },
          ],
        )
        assert.ok(
          !reads.some((q) =>
            [
              'list_training_recipes',
              'read_training_inputs',
              'list_base_models',
              'list_datasets',
              'list_training_resources',
            ].includes(q.query),
          ),
        )
        assert.deepEqual(
          await page.evaluate(() => window.blockedReads.map((r) => r.name).sort()),
          [
            'list_base_models',
            'list_datasets',
            'list_training_jobs',
            'list_training_resources',
            'read_training_inputs',
          ],
          'All five directories share one query, independently of history. No speculative project read.',
        )
        await page.evaluate(() => {
          window.blockQueries = { list_project_models: true }
          for (const row of window.blockedReads.splice(0)) row.resolve()
        })
        await page
          .getByLabel('训练配方', { exact: true })
          .and(page.locator(':enabled'))
          .waitFor({ timeout: 4000 })
        const field = page.getByRole('combobox', { name: '基础模型', exact: true })
        assert.equal(
          await page.getByLabel('模型来源', { exact: true }).count(),
          0,
          'No separate model source dropdown remains',
        )
        await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
        await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
        await page.getByLabel('业务目标', { exact: true }).fill('只切换模型来源的视图')
        await field.click()
        const tabs = page.getByRole('tablist', { name: '模型分类', exact: true }),
          list = page.getByRole('listbox', { name: '可训练的模型', exact: true })
        assert.equal(await tabs.getByRole('tab').count(), 2)
        await tabs
          .getByRole('tab', { name: '平台基础模型', exact: true })
          .and(page.locator('[aria-selected=true]'))
          .waitFor()
        await list.getByRole('option', { name: new RegExp(modelId) }).click()
        assert.equal(await field.getAttribute('data-selected-id'), modelId)
        assert.equal(
          await page.evaluate(() => window.readStarts.some((r) => r.name === 'list_project_models')),
          false,
          'No project model request before choosing that tab',
        )
        const selectedLabel = await field.innerText()
        await field.click()
        await tabs.getByRole('tab', { name: '项目模型', exact: true }).click()
        await page.waitForFunction(() => window.blockedReads?.some((r) => r.name === 'list_project_models'))
        await list.and(page.locator('[aria-busy=true]')).waitFor()
        assert.equal(
          await page.evaluate(
            () => window.blockedReads.filter((r) => r.name === 'list_project_models').length,
          ),
          1,
        )
        assert.equal(
          await field.getAttribute('data-selected-id'),
          modelId,
          'Browsing a different source does not clear the selection',
        )
        assert.equal(
          await field.innerText(),
          selectedLabel,
          'Browsing sources does not rename the selected model even when an ID belongs to both catalogs',
        )
        await page.evaluate(() => {
          window.blockQueries = {}
          window.failQueries = { list_project_models: true }
          for (const r of window.blockedReads ?? []) r.resolve()
        })
        await page.getByText('资源读取失败，请重试。', { exact: true }).waitFor()
        assert.equal(
          await list.locator('[role=option]:not([aria-disabled=true])').count(),
          0,
          'Failed source reads cannot enable stale options',
        )
        await page.screenshot({
          path: join(output, `${theme}-${width}-model-picker-failed.png`),
          fullPage: true,
        })
        await tabs.getByRole('tab', { name: '平台基础模型', exact: true }).click()
        await list
          .getByRole('option', { name: new RegExp(modelId) })
          .and(page.locator('[aria-disabled=false]'))
          .waitFor()
        await tabs.getByRole('tab', { name: '项目模型', exact: true }).click()
        const refreshStart = await page.evaluate(() => {
          window.failQueries = {}
          window.quotaMode = 'empty'
          return window.readStarts.length
        })
        const picker = page.locator('.pt-training-model-picker')
        const refresh = picker.getByRole('button', { name: '刷新选项', exact: true })
        await refresh.click()
        await picker.getByText('当前分类暂无可训练模型。', { exact: true }).waitFor()
        assert.equal(await list.getByRole('option').count(), 0, 'New project hides shared bases')
        await page.evaluate(() => {
          window.quotaMode = 'paged'
        })
        await refresh.click()
        await picker.getByRole('button', { name: '加载更多选项', exact: true }).click()
        const projectOption = list.getByRole('option', { name: /66666666-6666-4666-8666-666666666666/ })
        await projectOption.and(page.locator('[aria-disabled=false]')).waitFor()
        assert.equal(await list.getByRole('option').count(), 1, 'Only the project import is shown')
        assert.equal(await list.getByRole('option', { name: new RegExp(modelId) }).count(), 0)
        assert.ok(
          await page.evaluate(
            (start) => window.readStarts.slice(start).some((r) => r.name === 'read_training_inputs'),
            refreshStart,
          ),
          'Manual model refresh must recheck training eligibility',
        )
        assert.equal(
          await list.getByRole('option', { name: /22222222-9999-4999-8999-999999999999/ }).count(),
          0,
          'Catalog membership alone is not training eligibility',
        )
        await page.screenshot({
          path: join(output, `${theme}-${width}-model-picker-project.png`),
          fullPage: true,
        })
        await projectOption.click()
        assert.equal(await field.getAttribute('data-selected-id'), '66666666-6666-4666-8666-666666666666')
        await field.click()
        await tabs.getByRole('tab', { name: '项目模型', exact: true }).press('ArrowLeft')
        await tabs
          .getByRole('tab', { name: '平台基础模型', exact: true })
          .and(page.locator('[aria-selected=true]'))
          .waitFor()
        assert.equal(
          await list.getByRole('option').count(),
          1,
          'Base tab does not include project-only outputs',
        )
        await page.screenshot({
          path: join(output, `${theme}-${width}-model-picker-base.png`),
          fullPage: true,
        })
        await tabs.getByRole('tab', { name: '平台基础模型', exact: true }).press('Escape')
        assert.equal(
          await field.getAttribute('data-selected-id'),
          '66666666-6666-4666-8666-666666666666',
          'Escape after browsing preserves the chosen model',
        )
        assert.equal(await page.getByLabel('训练数据集', { exact: true }).inputValue(), modelId)
        assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '只切换模型来源的视图')
        await field.click()
        await tabs.getByRole('tab', { name: '项目模型', exact: true }).click()
        const search = page.getByRole('combobox', { name: '搜索模型版本', exact: true })
        await search.fill('66666666-6666-4666-8666-666666666666')
        assert.equal(await list.getByRole('option').count(), 1)
        await search.press('Enter')
        assert.equal(await field.getAttribute('aria-expanded'), 'false')
        await page.evaluate(() => window.setLocale('en'))
        await page.getByRole('combobox', { name: 'Base model', exact: true }).click()
        await page.getByRole('tablist', { name: 'Model category', exact: true }).waitFor()
        await page.getByRole('tab', { name: 'Project models', exact: true }).click()
        await page.screenshot({ path: join(output, `${theme}-${width}-model-picker-en.png`), fullPage: true })
        assert.equal(
          await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          true,
        )
        assert.equal(
          await page.evaluate(
            () =>
              window.effectCalls.filter(
                (c) =>
                  c.input?.action === 'save' ||
                  ['posttrain_training_submit', 'posttrain_cloud_execute'].includes(c.input?.tool),
              ).length,
          ),
          0,
          'Selection never saves a draft or submits a cloud job',
        )
        assert.deepEqual(errors, [])
        results.push({
          theme,
          width,
          twoTabs: true,
          noSourceDropdown: true,
          sourceFailureRecovery: true,
          eligibility: true,
          fullModelId: true,
          preservesSelectionAndInputs: true,
          keyboard: true,
          localized: true,
          errors: 0,
        })
      } catch (error) {
        await page.screenshot({
          path: join(output, `${theme}-${width}-model-picker-failure.png`),
          fullPage: true,
        })
        throw error
      } finally {
        await page.close()
      }
    }
  const checkRecipeLocks = async (page) => {
    for (const [id, value] of [
      ['pt-training-recipe', 'grpo-lora-v1'],
      ['pt-recipe-trainingObjective', 'grpo'],
      ['pt-recipe-updateMethod', 'qlora'],
    ]) {
      const option = page.locator(`#${id} option[value="${value}"]`)
      assert.equal(await option.isDisabled(), true)
      assert.match(await option.textContent(), /🔒/)
      assert.equal(await option.getAttribute('title'), null)
    }
    assert.equal(await page.locator('#pt-recipe-trainingObjective option[value="sft"]').isEnabled(), true)
  }
  const checkTrainingResources = async (page) => {
    const section = page.getByRole('region', { name: '算力配置', exact: true })
    await section.getByRole('button', { name: '刷新资源', exact: true }).waitFor()
    assert.doesNotMatch(await section.innerText(), /卡时参考价|报价|待定价|CNY|GPU\/h/)
  }
  if (recipeOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['light', 390],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => {
        window.completedTraining()
        window.openConsole('C')
      })
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '新建训练', exact: true }).click()
      await page.getByLabel('训练配方', { exact: true }).and(page.locator(':enabled')).waitFor()
      await checkTrainingResources(page)
      await page.evaluate(() => {
        window.queuePreview = true
        window.autoEstimate = true
      })
      const picker = page.getByLabel('训练配方', { exact: true }),
        before = await page.evaluate(() => window.effectCalls.length)
      await picker.selectOption('sft-lora-v1')
      await checkRecipeLocks(page)
      const policy = page.getByLabel('思考策略', { exact: true })
      assert.equal(await policy.inputValue({ timeout: 5000 }), 'inherit')
      await policy.selectOption('last_turn_only')
      assert.equal(await policy.inputValue(), 'last_turn_only')
      await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
      await page.getByText(/当前排队 3 \/ 30.*前方 3 个任务.*预计等待 3–5 分钟/).waitFor()
      await page.getByLabel('参数更新方式', { exact: true }).selectOption('full')
      assert.match(await picker.locator('option:checked').textContent(), /自定义/)
      assert.equal(
        await page.getByLabel('训练数据集', { exact: true }).inputValue(),
        modelId,
        'Axis edits do not silently erase the dataset',
      )
      await page.getByLabel('参数更新方式', { exact: true }).selectOption('lora')
      assert.equal(await picker.inputValue(), 'sft-lora-v1')
      await page.getByLabel('训练目标', { exact: true }).selectOption('dpo')
      assert.match(await picker.locator('option:checked').textContent(), /自定义/)
      const mismatch = page
        .getByLabel('训练数据集', { exact: true })
        .locator('option[value="' + modelId + '"]')
      assert.equal(await mismatch.getAttribute('disabled'), '')
      assert.match(await mismatch.textContent(), /与当前训练配方不匹配/)
      assert.ok(
        (await page.getByLabel('训练数据集', { exact: true }).locator('option').count()) > 1,
        'Datasets remain visible with a reason when the objective changes',
      )
      await page.getByRole('button', { name: '重置为配方配置', exact: true }).click()
      assert.equal(await page.getByLabel('训练目标', { exact: true }).inputValue(), 'sft')
      assert.equal(await page.getByLabel('参数更新方式', { exact: true }).inputValue(), 'lora')
      assert.equal(await page.getByLabel('训练数据集', { exact: true }).inputValue(), modelId)
      await page.getByText('训练参数与其他要求', { exact: true }).click()
      const rate = page.getByLabel('学习率', { exact: true })
      assert.equal(await rate.inputValue(), '0.0002')
      await rate.fill('0.0003')
      assert.match(await picker.locator('option:checked').textContent(), /自定义（基于 sft-lora-v1）/)
      await rate.fill('0.0002')
      assert.equal(await picker.inputValue(), 'sft-lora-v1')
      await rate.fill('0.0004')
      await page.getByRole('button', { name: '重置为配方配置', exact: true }).click()
      assert.equal(await rate.inputValue(), '0.0002')
      await picker.selectOption('sft-full-v1')
      assert.equal(await rate.count(), 0, 'Switching recipe drops incompatible parameters')
      await picker.selectOption('sft-lora-v1')
      await rate.fill('0.0003')
      assert.equal(
        await page.evaluate(() => window.effectCalls.length),
        before,
        'Editing recipes never saves, publishes or starts a cloud task',
      )
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-recipe-custom.png`),
      })
      assert.equal(
        await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        true,
      )
      await page.evaluate(() => window.setLocale('en'))
      await page.getByRole('heading', { name: 'Train a model with your data', exact: true }).waitFor()
      assert.match(
        await page.getByLabel('Training recipe', { exact: true }).locator('option:checked').textContent(),
        /Custom \(based on sft-lora-v1\)/,
      )
      assert.equal(await page.getByLabel('Learning rate', { exact: true }).inputValue(), '0.0003')
      await page.evaluate(() => window.setLocale('zh-CN'))
      const nav = page.getByRole('navigation', { name: '后训练功能分区' })
      for (const [area, action, purpose] of [
        ['模型资产', '部署模型', 'deployment'],
        ['模型评测', '新建评测', 'evaluation'],
      ]) {
        await page.getByRole('button', { name: '关闭操作面板', exact: true }).click()
        await nav.getByRole('button', { name: area, exact: true }).click()
        await page.getByRole('button', { name: action, exact: true }).click()
        const forecast = page.getByText('pool-' + purpose + ' · 当前排队 2 / 20 · 预计等待 2–4 分钟')
        await forecast.waitFor()
        await page.getByRole('button', { name: '刷新排队预估' }).click()
        await forecast.waitFor()
      }
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        recipeDefaults: true,
        editableAxes: true,
        datasetVisibleWithReasons: true,
        customAndRestore: true,
        switchClearsOverrides: true,
        localized: true,
        noCloudWrites: true,
        errors: 0,
      })
      await page.close()
    }
  if (flags['canvas-only']) {
    for (const [theme, width, objective = 'sft'] of [
      ['light', 1440],
      ['dark', 1440],
      ['light', 390],
      ['dark', 980, 'dpo'],
      ['dark', 1536, 'dpo'],
      ['light', 1500, 'cpt'],
      ['dark', 1520, 'grpo'],
      ['light', 1512],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: width === 1512 ? 792 : 960 } })
      page.setDefaultTimeout(7500)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const click = (name) => page.getByRole('button', { name, exact: true }).click()
      const shot = (name) =>
        page.screenshot({
          animations: 'disabled',
          path: join(output, theme + '-' + width + '-canvas-' + name + '.png'),
        })
      try {
        await page.goto('http://127.0.0.1:' + server.address().port + '/?theme=' + theme)
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate((goal) => {
          window.completedTraining()
          window.tableMetrics = true
          window.autoEstimate = innerWidth === 1512 || innerWidth === 980 || innerWidth === 390
          window.noEvents = innerWidth === 1512
          window.canvasObjective = goal
          window.canvasRecipe = goal + '-lora-v1'
          window.openConsole('C')
        }, objective)
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
        await click('可视化训练')
        const canvas = page.locator('.pt-vc')
        await canvas.locator('.vc-node:enabled').first().waitFor()
        assert.equal(await canvas.locator('.vc-node').count(), 5)
        assert.doesNotMatch(await canvas.innerText(), /快速查看|直接完成|离线演示/)
        if (width === 1512)
          await page.evaluate(() => {
            document.body.style.paddingLeft = '260px'
          })
        const clipped = () =>
          canvas
            .locator('.vc-node strong, .vc-node small')
            .evaluateAll((els) =>
              els.filter((el) => el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent),
            )
        await shot('draft')
        assert.deepEqual(await clipped(), [], 'Node labels must not be vertically clipped')
        const checkDock = async (panel) => {
          await panel.waitFor()
          await canvas.evaluate(async (el) => {
            const parts = el.querySelectorAll(':scope > .vc-work, :scope > .vc-panel, :scope > dialog[open]')
            await Promise.all([...parts].flatMap((part) => part.getAnimations().map((a) => a.finished)))
          })
          assert.equal(
            await panel.evaluate((el) => el.matches(':modal')),
            false,
            'Canvas controls must stay non-modal',
          )
          assert.ok(
            await panel.evaluate((el) => {
              const host = el.closest('.pt-vc')
              if (!host) return false
              const outer = host.getBoundingClientRect(),
                box = el.getBoundingClientRect()
              const work = host.querySelector('.vc-work').getBoundingClientRect()
              return (
                box.top >= outer.top &&
                box.left >= outer.left &&
                box.right <= outer.right &&
                box.bottom <= outer.bottom &&
                (work.bottom <= box.top + 1 || work.right <= box.left + 1) &&
                el.scrollWidth <= el.clientWidth + 1
              )
            }),
            'Panel must fit inside the canvas and leave desktop nodes unobstructed',
          )
        }
        const node = async (i) => {
          await canvas.locator('.vc-node').nth(i).click()
          await checkDock(page.getByRole('dialog'))
        }
        await node(0)
        await selectTrainingModel(page, modelId)
        await click('应用到画布')
        await node(1)
        await page.getByRole('dialog').getByLabel('训练数据集', { exact: true }).selectOption(modelId)
        await click('应用到画布')
        await node(2)
        await page.getByRole('dialog').getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
        await checkRecipeLocks(page)
        const policy = page.getByLabel('思考策略', { exact: true })
        await policy.selectOption('preserve_all_turns', { timeout: 5000 })
        const automatic = await page.evaluate(() => window.autoEstimate)
        const checkEstimate = async () => {
          const dialog = page.getByRole('dialog')
          await dialog.getByText('GPU 卡数由平台自动分配，暂时无法预估步数。可直接提交训练。').waitFor()
          await dialog.getByText(/当前排队 3 \/ 30.*前方 3 个任务.*预计等待 3–5 分钟/).waitFor()
          const summary = dialog.getByText('预估依据', { exact: true })
          await summary.click()
          const details = dialog
            .locator('details')
            .filter({ has: page.locator('summary', { hasText: '预估依据' }) })
          const copy = await details.innerText()
          assert.match(copy, /48 条/)
          assert.match(copy, /单卡批量/)
          assert.match(copy, /梯度累积/)
          assert.match(copy, /未启用/)
          assert.doesNotMatch(copy, /gpu_count|dataset:|private|packing=|samples=/)
          assert.ok(await details.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
          await details.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        }
        if (automatic) await checkEstimate()
        else await page.getByText('预计总步数 37').waitFor()
        await page.waitForFunction(() =>
          window.readStarts.some(
            (r) => r.name === 'read_training_inputs' && r.args.recipeId === 'sft-lora-v1',
          ),
        )
        await shot('recipe')
        await click('应用到画布')
        await node(3)
        await page.getByLabel('GPU 卡型', { exact: true }).waitFor()
        await checkTrainingResources(page)
        await click('应用到画布')
        await click('开始训练')
        await checkDock(page.getByRole('dialog'))
        assert.equal(await policy.inputValue(), 'preserve_all_turns')
        await shot('confirm')
        if (width === 1512 || width === 390) {
          const dialog = canvas.getByRole('dialog')
          await dialog.getByLabel('业务目标', { exact: true }).fill('保留编辑')
          await node(1)
          await dialog.getByRole('heading', { name: '训练数据集', exact: true }).waitFor()
          await dialog.getByRole('button', { name: '确认训练', exact: true }).click()
          assert.equal(await dialog.getByLabel('业务目标', { exact: true }).inputValue(), '保留编辑')
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          await click('开始训练')
          await checkDock(dialog)
        }
        if (automatic) {
          await checkEstimate()
          await shot('estimate')
          const gpu = page.getByRole('dialog').getByLabel('GPU 卡数', { exact: true })
          await gpu.selectOption('2')
          await page.getByText('预计总步数 24').waitFor()
          await gpu.selectOption('')
          await page.getByText('GPU 卡数由平台自动分配，暂时无法预估步数。可直接提交训练。').waitFor()
        }
        assert.equal(
          await page.getByRole('dialog').getByLabel('训练数据集', { exact: true }).inputValue(),
          modelId,
        )
        assert.equal(
          await page.getByRole('dialog').getByLabel('训练配方', { exact: true }).inputValue(),
          'sft-lora-v1',
        )
        assert.ok(await page.getByRole('button', { name: '提交训练', exact: true }).isDisabled())
        await click('关闭')
        await click('训练任务')
        if (width === 1512 || width === 390)
          await page.evaluate(() => {
            window.queueTest = true
          })
        await click('中文客服 · ' + objective.toUpperCase())
        if (width === 1512 || width === 390) {
          const queued = canvas.locator('.vc-queue')
          await queued.waitFor()
          assert.match(
            await queued.innerText(),
            /排队第 4 \/ 7 位.*前方 3 个任务.*预计等待 3–6 分钟.*已等待 42 秒/,
          )
          assert.ok(await queued.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
          await shot('queued')
          await page.evaluate(() => {
            window.queueTest = false
          })
          await queued.waitFor({ state: 'detached' })
        }
        await canvas.locator('.vc-sphere').waitFor()
        await canvas.locator('[role=progressbar][aria-valuenow="30"]').waitFor()
        if (width === 1440) await page.waitForTimeout(2100)
        await shot('live')
        if (width === 1512) {
          for (const part of ['.vc-tools', '.vc-progress'])
            assert.ok(
              await canvas.locator(part).evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
              part + ' outside viewport',
            )
        }
        await click('训练监控')
        await canvas.locator('.pt-visual-loop').waitFor()
        await checkDock(canvas.locator('.vc-panel'))
        assert.equal(await page.getByRole('button', { name: '查看资源与任务', exact: true }).count(), 0)
        await canvas
          .locator('.vc-panel')
          .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
        assert.ok(
          await canvas.locator('.vc-panel').evaluate((el) => {
            const box = el.getBoundingClientRect(),
              outer = el.closest('.pt-vc').getBoundingClientRect()
            return (
              box.top > outer.top &&
              box.right < outer.right &&
              box.bottom < outer.bottom &&
              parseFloat(getComputedStyle(el).borderRadius) >= 14
            )
          }),
        )
        // The monitor resizes the canvas. ResizeObserver and React may commit on different frames.
        await canvas.locator('.vc-stage').evaluate(async (el) => {
          const deadline = performance.now() + 750
          let stableFrames = 0
          while (stableFrames < 2) {
            await new Promise((resolve) => requestAnimationFrame(resolve))
            const rect = el.getBoundingClientRect()
            const nodes = [...el.querySelectorAll('.vc-node')]
            const clipped = nodes.find((item) => {
              const bounds = item.getBoundingClientRect()
              return (
                bounds.left < rect.left ||
                bounds.right > rect.right ||
                bounds.top < rect.top ||
                bounds.bottom > rect.bottom
              )
            })
            if (!nodes.length || clipped) {
              if (performance.now() > deadline)
                throw Error('Clipped or missing node: ' + (clipped?.title ?? 'no nodes'))
              stableFrames = 0
            } else stableFrames++
          }
        })
        if (width === 1512) {
          await canvas.getByText('等待计算事件上报，图中仅展示配方流程。').waitFor()
          await canvas.locator('.pt-loop-summary').getByText('2.354', { exact: true }).waitFor()
          assert.equal(await canvas.locator('.pt-loop-node').count(), 11)
          assert.equal(
            await canvas.locator('.pt-loop-node[aria-current],.pt-loop-node[data-past="true"]').count(),
            0,
          )
          await page.evaluate(() => {
            window.noEvents = false
            window.batchedEvents = true
            window.replayed = []
            const observer = new MutationObserver(() => {
              const node = document.querySelector('.pt-loop-node[aria-current="step"]')
              if (!node?.title.includes('回放') || window.replayed.at(-1)?.id === node.dataset.phase) return
              const subtitle = document.querySelector('.vc-sphere code')
              window.replayed.push({
                time: performance.now(),
                moving: document.querySelectorAll('.pt-loop-route g[data-line="active"] .pt-loop-pulse')
                  .length,
                subtitle: subtitle.textContent,
                singleLine:
                  subtitle.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(subtitle).lineHeight)),
                id: node.dataset.phase,
                node: node.querySelector('b').textContent,
                engine: document.querySelector('.vc-sphere strong').textContent,
                step: document.querySelector('.pt-loop-summary span:nth-child(2) b').textContent,
              })
              if (window.replayed.length === 5) observer.disconnect()
            })
            observer.observe(document.querySelector('.pt-vc'), {
              subtree: true,
              attributes: true,
              attributeFilter: ['aria-current', 'title'],
            })
          })
          await page.waitForFunction(() => window.replayed.length === 5, null, { timeout: 20000 })
          const replayed = await page.evaluate(() => window.replayed)
          assert.deepEqual(
            replayed.map((r) => r.id),
            ['3', '4', '5', '6', '7'],
          )
          const gaps = replayed.slice(1).map((frame, i) => frame.time - replayed[i].time)
          assert.ok(
            gaps.every((gap) => gap >= 850),
            JSON.stringify(gaps),
          )
          assert.ok(replayed.slice(1).every((frame) => frame.moving === 1))
          for (const frame of replayed) {
            assert.equal(frame.node, frame.engine)
            assert.equal(frame.subtitle, '回放 · Step 23')
            assert.equal(frame.singleLine, true)
            assert.equal(frame.step, '24 / 80')
          }
          await canvas
            .locator('.pt-loop-node[data-phase="5"][aria-current="step"][title*="执行中"]')
            .waitFor()
          await canvas.locator('.pt-loop-node[data-phase="3"]').getByText('0.4 s').waitFor()
          assert.equal(await canvas.locator('.pt-loop-note').count(), 0)
        } else if (objective === 'grpo') {
          await canvas.locator('.pt-loop-node[aria-current="step"]').getByText('组内优势').waitFor()
          assert.equal(await canvas.locator('.pt-loop-node').count(), 12)
          await canvas.getByText('组内得分 · 4 / 4').click()
          assert.equal(await canvas.locator('.pt-visual-loop tbody tr').count(), 4)
          await canvas.getByText('组内得分 · 4 / 4').click()
        } else if (objective === 'cpt') {
          await canvas.locator('.pt-loop-node[aria-current="step"]').getByText('序列拼接').waitFor()
          assert.equal(await canvas.locator('.pt-loop-node').count(), 11)
        } else if (objective === 'dpo') {
          await canvas.locator('.pt-loop-node[aria-current="step"]').getByText('策略打分').waitFor()
          await canvas.locator('.pt-loop-node[aria-current="step"]').getByText('参考打分').waitFor()
          assert.equal(await canvas.locator('.pt-loop-node').count(), 11)
        } else {
          await canvas.locator('.pt-loop-node[data-phase="5"][aria-current="step"]').waitFor()
          await canvas.locator('.pt-loop-node[data-phase="3"]').getByText('0.4 s').waitFor()
        }
        if (width >= 1500) await page.waitForTimeout(2100)
        await shot('pipeline')
        if (width === 1440) {
          for (const palette of [theme === 'light' ? 'dark' : 'light', theme]) {
            await page.evaluate((value) => {
              document.documentElement.dataset.theme = value
              window.dispatchEvent(new Event('fixture-theme'))
            }, palette)
            await page
              .locator(
                '.pt-vc[data-palette="' + palette + '"] .pt-visual-loop[data-palette="' + palette + '"]',
              )
              .waitFor()
            await canvas.locator('[role=progressbar][aria-valuenow="30"]').waitFor()
          }
        }
        await canvas.locator('.vc-tabs').getByText('训练监控').click()
        await canvas.locator('.pt-training-monitor').waitFor()
        await page.waitForFunction(() =>
          window.readStarts.some((r) => r.name === 'read_training_series' && r.args.cursor === 'next'),
        )
        await page.waitForFunction(() =>
          document
            .querySelector('.pt-training-monitor table')
            ?.closest('.pt-training-monitor')
            ?.textContent.includes('1.9381'),
        )
        await shot('monitor')
        await canvas.locator('.vc-tabs').getByText('日志').click()
        await canvas.locator('.vc-panelhead button').click()
        await click('返回列表')
        if (width === 1440)
          await page.evaluate(() => {
            window.receiptTest = true
          })
        if (width === 1512)
          await page.evaluate(() => {
            window.lateHistory = 'pending'
          })
        await click('已完成的历史训练')
        if (width === 1440) {
          await click('训练记录')
          await canvas.getByText('3.5 MiB/s', { exact: true }).waitFor()
          await click('传输速度')
          await canvas.locator('.v2-strip button').first().click()
          await canvas.getByText('Loss 0', { exact: true }).waitFor()
          await shot('checkpoints')
          await click('计算图回放')
          await canvas.getByText('没有可核验的第 1 层计算图').waitFor()
          await page.evaluate(() => {
            window.v2Test = true
          })
          await canvas.locator('.v2-empty button').click()
          await canvas.locator('.v2-value strong').getByText('40 ms').waitFor()
          await shot('graph')
          await click('前馈网络')
          await canvas.locator('.v2-value strong').getByText('2 ms').waitFor()
          await click('跨步查询')
          await canvas.locator('.v2-trend button').last().click()
          await canvas.locator('.v2-value strong').getByText('4 ms').waitFor()
          await page.evaluate(() => {
            window.v2Test = false
          })
          await canvas.locator('.v2-nav button').first().click()
        }
        if (width === 1512) {
          await click('训练监控')
          await canvas
            .locator('.pt-loop-node[data-phase="10"]')
            .getByText('1.2 s')
            .waitFor({ timeout: 12000 })
          await canvas.locator('.pt-loop-node[data-phase="3"]').getByText('0.6 s').waitFor()
          await canvas.locator('.vc-panelhead button').click()
        }
        if (width === 1536) await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.evaluate(() => {
          window.structureUnavailable = innerWidth === 1500
          window.blockQueries = { read_model_structure: true }
          window.sparseBinding = innerWidth === 1440
        })
        await click('模型结构')
        await page.waitForFunction(() => window.blockedReads?.some((r) => r.name === 'read_model_structure'))
        const scene = canvas.locator('.ms-scene canvas')
        await scene.waitFor()
        assert.equal(await canvas.locator('.ms-panel').count(), 0)
        const center = async (locator) =>
          locator.evaluate((el) => {
            const box = el.getBoundingClientRect()
            return box.x + box.width / 2
          })
        const loadingX = await center(scene)
        assert.ok(Math.abs(loadingX - (await center(canvas.locator('.pt-ms')))) < 3)
        await page.waitForFunction(() => {
          const c = document.querySelector('.ms-scene canvas')
          return c.width > 0 && c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3] > 0
        })
        await shot('loading')
        await page.evaluate(() => {
          window.blockQueries = {}
          window.blockedReads.find((r) => r.name === 'read_model_structure').resolve()
        })
        if (width === 1500) {
          await canvas.getByText('暂无模型结构').waitFor()
          assert.equal(await scene.count(), 0)
          await page.evaluate(() => {
            window.structureUnavailable = false
          })
          await canvas.getByRole('button', { name: '重试', exact: true }).click()
        }
        await canvas.locator('.ms-panel').waitFor()
        await canvas.getByText('1,100,000,000', { exact: true }).waitFor()
        await canvas.getByText(/按需读取权重/).waitFor()
        assert.doesNotMatch(await canvas.locator('.ms-panel').innerText(), /0 \/ 1,100,000,000/)
        await canvas.locator('.pt-ms').evaluate((el) =>
          Promise.all(
            el
              .getAnimations({ subtree: true })
              .filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime))
              .map((a) => a.finished),
          ),
        )
        if (width >= 1440) assert.ok(loadingX - (await center(scene)) > 100)
        if (width === 1440) await canvas.getByText('Rank 13').waitFor()
        const labels = await canvas.locator('.ms-scene canvas').getAttribute('aria-label')
        assert.equal(labels.includes('LM Head'), width !== 980)
        assert.equal(labels.includes('Embedding'), width !== 980)
        await shot('architecture')
        if (width === 1440) await canvas.getByText('已定位 1 个模块').waitFor()
        assert.deepEqual(
          await canvas.locator('.ms-keys [data-bound="true"]').allTextContents(),
          width === 1440 ? ['02'] : [],
        )
        await canvas.locator('.ms-keys button').first().click()
        await canvas.getByText('平台未提供本层可核实的数据。').waitFor()
        assert.doesNotMatch(await canvas.locator('.pt-ms').innerText(), /v_proj|RMSNorm|SiLU|Wx|524,288/)
        await click('下一层')
        await canvas.locator('.ms-list').getByRole('button', { name: 'v_proj', exact: true }).waitFor()
        await canvas.getByText('256 × 2,048', { exact: true }).waitFor()
        await canvas
          .locator('.ms-row')
          .filter({ hasText: '元素数量' })
          .getByText('524,288', { exact: true })
          .waitFor()
        await canvas.locator(width === 980 || width === 1440 ? '.wi-map' : '.wi-uniform').waitFor()
        await canvas.locator('.wi-links').waitFor()
        if (width === 980) {
          assert.doesNotMatch(await canvas.locator('.pt-ms').innerText(), /基础权重|权重差异|训练前后差异/)
        } else {
          await click('基础权重')
          await canvas.locator('.wi-map').waitFor()
          await click('权重差异')
          await canvas.locator(width === 1440 ? '.wi-map' : '.wi-uniform').waitFor()
          await click('训练后权重')
          await canvas.locator('.wi-map').waitFor()
        }
        assert.equal(await canvas.getByText('按坐标核对原值').count(), width === 1512 ? 1 : 0)
        if (width === 1512) {
          await canvas.getByText('按坐标核对原值').click()
          await click('读取')
          await canvas.locator('.wi-values').getByText('0.375').first().waitFor()
        }
        assert.equal(
          await page.evaluate(() => window.readStarts.some((r) => r.name === 'read_weight_values')),
          width === 1512,
        )
        if (width === 1440) {
          await click('权重差异')
          const field = canvas.locator('.wi-map canvas').first()
          await field.focus()
          await field.press('Enter')
          await field.press('ArrowRight')
          await canvas.locator('.wi-readout').getByText('无数据').waitFor()
          await field.press('ArrowRight')
          assert.match(await canvas.locator('.wi-readout').innerText(), /64–95/)
          await field.press('Escape')
          assert.doesNotMatch(
            await canvas.locator('.wi-content').innerText(),
            /色块|柔和动效|暂停动效|播放动效/,
          )
        }
        if (width === 1440 || width === 1536) {
          const moving = await canvas.locator('.wi-fx').evaluate(async (el) => {
            const before = el.toDataURL()
            const start = performance.now()
            while (performance.now() - start < 150)
              await new Promise((resolve) => requestAnimationFrame(resolve))
            return el.toDataURL() !== before
          })
          assert.equal(moving, width === 1440)
          assert.ok(
            await canvas
              .locator('.wi-y span')
              .evaluateAll((ticks) => ticks.every((el) => el.getBoundingClientRect().height < 20)),
          )
        }
        await shot('projection')
        await click('查看产物')
        await canvas.locator('.vc-facts').waitFor()
        await checkDock(canvas.locator('.vc-panel'))
        if (width === 1512) {
          await canvas.getByRole('button', { name: '部署此模型版本' }).click()
          await checkDock(canvas.getByRole('dialog'))
          await shot('deploy')
          await canvas.getByRole('button', { name: '关闭操作面板' }).click()
          await canvas.locator('.vc-facts').waitFor()
        }
        await page.evaluate(() => {
          window.receiptTest = false
        })
        assert.deepEqual(errors, [])
        assert.equal(
          await page.evaluate(() =>
            window.effectCalls.some((c) => c.input?.tool === 'posttrain_training_submit'),
          ),
          false,
        )
        if (theme === 'light' && width === 1440) {
          await click('可视化训练')
          await click('开始训练')
          await page.getByLabel('业务目标', { exact: true }).fill('一次提交并清晰反馈')
          await page.getByLabel('验收条件', { exact: true }).fill('完成训练并登记版本')
          await click('提交训练')
          await click('允许一次')
          await page.waitForFunction(() => window.acceptedTrainingCount === 1)
          await page.locator('.pt-task-detail .pt-vc').waitFor()
          assert.equal(await page.evaluate(() => window.acceptedTrainingCount), 1)
          assert.deepEqual(errors, [])
        }
        results.push({ theme, width, canvas: true })
      } catch (e) {
        await shot('failure')
        console.error(errors, (await page.locator('body').innerText()).slice(-540))
        throw e
      } finally {
        await page.close()
      }
    }
  }
  if (monitorOnly)
    for (const [theme, width, lang, noStageHistory] of [
      ['light', 1280, 'zh-CN', false],
      ['dark', 390, 'en', true],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate((missing) => {
        window.observationState = 'completed'
        window.gpuMissing = true
        window.tableMetrics = true
        window.noStageHistory = missing
        window.openConsole('C')
      }, noStageHistory)
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      const trainingRow = page.getByRole('row').filter({ hasText: '中文客服 · SFT' })
      await trainingRow.getByText('30%', { exact: true }).waitFor()
      await trainingRow.getByText('0.7341', { exact: true }).waitFor()
      await page
        .getByRole('row')
        .filter({ hasText: '中文客服 · SFT' })
        .getByRole('button', { name: '查看监控' })
        .click()
      const preview = page.locator('.pt-training-preview')
      await preview.getByRole('heading', { name: '中文客服 · SFT' }).waitFor()
      await preview.locator('.pt-task-chart svg[role="img"]').waitFor()
      await page.evaluate((locale) => window.setLocale(locale), lang)
      assert.equal(await page.locator('.pt-task-nav button').count(), 8)
      assert.equal(await preview.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
      await page.getByRole('button', { name: lang === 'en' ? 'List view' : '列表视图', exact: true }).click()
      await page.evaluate(() => window.setLocale('zh-CN'))
      assert.equal(await preview.count(), 0)
      await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).click()
      await page.getByText('任务已结束，显示最后收到的真实采样。', { exact: true }).waitFor()
      const stageCard = page
        .locator('section.pt-task-card')
        .filter({ has: page.getByRole('heading', { name: '阶段进度', exact: true }) })
      const fallback = stageCard.getByText('任务已结束，可展开查看已完成阶段与归档历史。', { exact: true })
      if (noStageHistory) await fallback.waitFor()
      else {
        await stageCard.getByText('训练与导出 · 已完成', { exact: true }).waitFor()
        assert.equal(await fallback.count(), 0)
        await page.getByText('查看输入、导出与归档观测', { exact: true }).click()
        const history = page
          .getByRole('row')
          .filter({ has: page.getByRole('cell', { name: '训练与导出', exact: true }) })
        await history.getByRole('cell', { name: '已完成', exact: true }).waitFor()
      }
      await page.getByRole('button', { name: '训练监控', exact: true }).click()
      await page.getByText('GPU 采样尚未就绪', { exact: true }).waitFor()
      await page.getByText('任务已结束，正在限时补查迟到的 GPU 采样。', { exact: true }).waitFor()
      for (const chart of await page.locator('.pt-task-chart').all()) {
        const copy = await chart.innerText()
        if (!(await chart.locator('svg[role="img"]').count()))
          assert.doesNotMatch(copy, /显示最后收到的真实采样|持续观测中|等待训练采样/)
      }
      await page.evaluate(() => (window.gpuMissing = false))
      await page.getByRole('slider', { name: 'GPU 利用率', exact: true }).waitFor({ timeout: 22000 })
      const gpuSummary = page.locator('.ptx-more:not([open]) > summary').filter({ hasText: 'GPU 采样状态' })
      if (await gpuSummary.count()) await gpuSummary.click()
      try {
        await page
          .getByRole('heading', { name: 'GPU 0 · GPU 利用率 (%)', exact: true })
          .waitFor({ timeout: 22000 })
      } catch (error) {
        console.log(
          JSON.stringify({
            errors,
            body: await page.locator('body').innerText(),
            calls: await page.evaluate(() => window.effectCalls.slice(-8)),
          }),
        )
        throw error
      }
      await page.evaluate(() => (window.gpuMissing = true))
      await page.getByRole('button', { name: '刷新 GPU 监控', exact: true }).click()
      await page.getByText('当前采样窗口暂缺，显示上次取得的历史采样。', { exact: true }).waitFor()
      assert.equal(
        await page.getByRole('heading', { name: 'GPU 0 · GPU 利用率 (%)', exact: true }).count(),
        1,
      )
      if (lang === 'en') await page.evaluate(() => window.setLocale('en'))
      await page.screenshot({ path: join(output, `${theme}-${width}-terminal-gpu.png`), fullPage: true })
      assert.deepEqual(errors, [])
      results.push({ theme, width, lang, terminalGpuRecovery: true })
      await page.close()
    }
  if (reconnectOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['light', 390],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => window.openConsole('C'))
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '新建训练', exact: true }).click()
      await selectTrainingModel(page, modelId)
      await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
      await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
      await page.getByLabel('业务目标', { exact: true }).fill('断线期间保留这份配置')
      await page.getByLabel('验收条件', { exact: true }).fill('完成训练并登记版本')
      await page.evaluate(() => (window.loginFailure = true))
      const dialog = page.getByRole('dialog')
      await dialog
        .getByRole('status')
        .filter({ hasText: '连接暂时中断，正在自动重连。当前表单已保留。' })
        .waitFor()
      assert.equal(
        await page.locator('.pt-login').count(),
        0,
        'A failed status read never turns an authenticated workbench into a login page',
      )
      assert.equal(
        await page.getByLabel('基础模型', { exact: true }).getAttribute('data-selected-id'),
        modelId,
      )
      assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '断线期间保留这份配置')
      assert.equal(await dialog.getByRole('button', { name: '提交训练', exact: true }).isDisabled(), true)
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-reconnecting.png`),
      })
      await page.evaluate(() => (window.loginFailure = false))
      await dialog.getByRole('button', { name: '重试连接', exact: true }).click()
      await dialog
        .getByRole('status')
        .filter({ hasText: '连接暂时中断，正在自动重连。当前表单已保留。' })
        .waitFor({ state: 'hidden' })
      assert.equal(
        await page.getByLabel('基础模型', { exact: true }).getAttribute('data-selected-id'),
        modelId,
      )
      assert.equal(await page.getByLabel('业务目标', { exact: true }).inputValue(), '断线期间保留这份配置')
      assert.equal(await dialog.getByRole('button', { name: '提交训练', exact: true }).isEnabled(), true)
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        transientFailureDoesNotLogout: true,
        unsavedModelAndGoalPreserved: true,
        submissionPausedUntilRecovery: true,
        reconnectedWithoutToken: true,
        errors: 0,
      })
      await page.close()
    }
  if (assistanceOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['light', 390],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => {
        errors.push(e.message)
        console.log('BROWSER_ERROR ' + e.message)
      })
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => {
        window.completedTraining()
        window.openConsole('C')
      })
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      await page.getByRole('button', { name: '新建训练', exact: true }).click()
      await selectTrainingModel(page, modelId)
      await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
      await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
      await page.getByLabel('业务目标', { exact: true }).fill('人工与 Agent 协作验证')
      await page.getByLabel('验收条件', { exact: true }).fill('完成训练并登记版本')
      await page.evaluate(() => window.switchSession(undefined))
      const beforeOptIn = await page.evaluate(() => window.effectCalls.length)
      await page.getByLabel('Agent 协助', { exact: true }).click()
      assert.equal(await page.getByLabel('Agent 协助', { exact: true }).isChecked(), true)
      assert.equal(
        await page.evaluate(() => window.effectCalls.length),
        beforeOptIn,
        'Checkbox is only an opt-in; no chat or association is needed',
      )
      if (width !== 1280)
        await page.evaluate(() => {
          window.failCreation = true
        })
      await page.getByRole('button', { name: '提交训练', exact: true }).click()
      await page.getByRole('dialog', { name: '合成原生审批', exact: true }).waitFor()
      await page.getByRole('button', { name: '允许一次', exact: true }).click()
      await page.waitForFunction(() => window.chatCreates?.length >= 1)
      if (width === 1280) await page.waitForFunction(() => window.chatAttempts.length >= 1)
      assert.equal(await page.evaluate(() => window.chatSessions.size), 1)
      assert.equal(await page.evaluate(() => window.chatCreates[0].cwd), '/synthetic/Post-training')
      assert.equal(
        await page.evaluate(
          () =>
            window.effectCalls.find(
              (c) => c.name === 'posttrain.assist.launch' && c.input.stage === 'prepare',
            ).input.locale,
        ),
        'zh-CN',
      )
      assert.equal(await page.evaluate(() => window.projects.length), 1, 'The project is reused')
      assert.equal(
        await page.evaluate(() =>
          window.effectCalls.some((c) =>
            ['posttrain.console.link', 'posttrain.console.connect'].includes(c.name),
          ),
        ),
        false,
        'Standalone workbench is never attached to an existing chat',
      )
      assert.equal(
        new URL(page.url()).searchParams.has('session'),
        false,
        'Creating the task chat does not hijack the workbench',
      )
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '刷新数据', exact: true }).click()
      await page.waitForFunction(() => window.assistance[0].launchPending === false, {}, { timeout: 20000 })
      assert.equal(
        await page.evaluate(() => window.chatSessions.size),
        1,
        'Automatic retry reuses the reserved chat',
      )
      assert.equal(
        await page.evaluate(() => window.chatInputs.size),
        1,
        'Only one native startup command is queued',
      )
      const firstChat = await page.evaluate(() => [...window.chatTitles.entries()][0])
      assert.match(firstChat[1].title, /^训练 · /)
      await page.evaluate(() => {
        const first = window.assistance[0]
        window.assistance.push({
          ...first,
          id: crypto.randomUUID(),
          runId: crypto.randomUUID(),
          sessionId: null,
          launchSessionId: undefined,
          launchCwd: undefined,
          title: undefined,
          state: 'awaiting-session',
          launchPending: true,
        })
      })
      await page.waitForFunction(
        () => window.chatTitles.size === 2 && window.chatInputs.size === 2,
        {},
        { timeout: 20000 },
      )
      assert.equal(
        await page.evaluate((id) => window.chatTitles.get(id).title, firstChat[0]),
        firstChat[1].title,
        'A second task never erases the first chat title',
      )
      await page.evaluate(() => window.openConsole('C'))
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      assert.equal(
        await page.evaluate(() => [...window.chatTitles.values()].every((r) => !!r.title)),
        true,
        'Titles survive client view changes',
      )

      assert.equal(
        await page.evaluate(
          () =>
            window.effectCalls.filter(
              (c) =>
                c.name === 'posttrain.console.bind' &&
                c.input.tool === 'posttrain_training_submit' &&
                c.input.action === 'invoke',
            ).length,
        ),
        1,
      )
      assert.equal(await page.locator('.pt-assist-inbox,.pt-space-toolbar').count(), 0)
      await page.evaluate(() => {
        window.assistance[0].state = 'completed'
        window.assistance[0].unread = true
        window.update()
      })
      await page.getByRole('button', { name: '刷新数据', exact: true }).click()
      assert.equal(await page.getByRole('link', { name: '进入协作会话', exact: true }).count(), 0)
      assert.equal(await page.getByRole('button', { name: '关联当前会话', exact: true }).count(), 0)
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-standalone-agent.png`),
      })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await page.evaluate(() => window.setLocale('en'))
      await page.getByRole('heading', { name: 'Post-training workbench', exact: true }).waitFor()
      assert.equal(await page.getByRole('link', { name: 'Open collaboration', exact: true }).count(), 0)
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        noSelectedChatRequired: true,
        standaloneWorkbenchUnchanged: true,
        newTaskChat: true,
        automaticRetryReusesChat: true,
        oneCloudSubmission: true,
        noConversationControlsOrHistory: true,
        errors: 0,
      })
      await page.close()
    }

  if (conversationOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['light', 390],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.getByRole('button', { name: '打开独立工作台', exact: true }).click()
      await page.getByLabel('所属项目', { exact: true }).waitFor()
      const reads = () =>
        window.queries.filter((q) => q.name === 'posttrain.console.read').map((q) => q.input.workspaceId)
      await page.waitForFunction(() =>
        window.queries.some((q) => q.name === 'posttrain.console.read' && q.input.workspaceId === 'C'),
      )
      await page.evaluate(() => {
        window.assistance = [
          {
            id: 'old',
            workspaceId: 'C',
            state: 'completed',
            unread: true,
            launchPending: false,
            sessionId: 'A',
          },
        ]
        window.switchSession(null)
      })
      await page.getByRole('button', { name: '刷新数据', exact: true }).click()
      await page.evaluate(() => window.switchSession('B'))
      await page.getByRole('button', { name: '刷新数据', exact: true }).click()
      assert.equal(await page.locator('.pt-space-toolbar,.pt-assist-inbox').count(), 0)
      assert.equal(
        await page.evaluate(() =>
          window.effectCalls.some((c) =>
            ['posttrain.console.link', 'posttrain.console.connect'].includes(c.name),
          ),
        ),
        false,
      )
      assert.deepEqual(
        [...new Set(await page.evaluate(reads))],
        ['C'],
        'Session changes cannot change workbench scope',
      )
      await page.evaluate(() => window.setLocale('en'))
      await page.getByRole('heading', { name: 'Post-training workbench', exact: true }).waitFor()
      await page.screenshot({
        animations: 'disabled',
        path: join(output, `${theme}-${width}-independent-workbench.png`),
      })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        noConversationAssociation: true,
        stableIndependentScope: true,
        noConversationControlsOrHistory: true,
        localized: true,
        errors: 0,
      })
      await page.close()
    }

  if (historyOnly)
    for (const [theme, width] of [
      ['light', 1280],
      ['light', 390],
      ['dark', 390],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await historicalVersionChecks(page, theme, width)
      assert.deepEqual(errors, [])
      results.push({
        theme,
        width,
        remoteHistoryWithoutLocalRecords: true,
        partialFailureAndRetry: true,
        exactOutputDeployment: true,
        errors: 0,
      })
      await page.close()
    }
  if (completionOnly)
    for (const [theme, width] of flags['desktop-only']
      ? [
          ['light', 1512],
          ['dark', 1366],
        ]
      : [
          ['light', 1280],
          ['light', 390],
          ['dark', 390],
        ]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }),
        errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`)
      await page.waitForFunction(() => !!window.openConsole)
      await page.evaluate(() => window.openConsole('C'))
      await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      if (!computeOnly && width >= 1280) {
        await thinkingChecks(page)
        await page.reload()
        await page.waitForFunction(() => !!window.openConsole)
        await page.evaluate(() => window.openConsole('C'))
        await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
      }
      await (computeOnly ? computeChecks : completionChecks)(page, theme, width)
      if (!computeOnly) await accountChecks(page, theme, width)
      assert.deepEqual(errors, [])
      results.push({ theme, width, newCapabilities: true, errors: 0 })
      await page.close()
    }

  for (const [theme, width] of artifactOnly ||
  submissionOnly ||
  loadingOnly ||
  paginationOnly ||
  modelPickerOnly ||
  selectStyleOnly ||
  contractOnly ||
  additiveOnly ||
  approvalOnly ||
  receiptOnly ||
  recipeOnly ||
  monitorOnly ||
  flags['canvas-only'] ||
  reconnectOnly ||
  assistanceOnly ||
  completionOnly ||
  historyOnly ||
  conversationOnly
    ? []
    : [
        ['light', 1280],
        ['light', 480],
        ['dark', 300],
      ]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}/?login=1&theme=${theme}`)
    await page.getByText('请先前往后训练工作台，填写 Token 并登录。').waitFor()
    assert.equal(
      (await page.evaluate(() => window.queries)).some((q) => q.name === 'posttrain.workbench.read'),
      false,
    )
    await page.evaluate(() => window.openConsole('C'))
    await page.getByRole('heading', { name: '登录后训练工作台' }).waitFor()
    assert.equal(await page.locator('#posttrain-login-token').getAttribute('type'), 'password')
    const tide = page.locator('.pt-login-tide')
    assert.equal(await tide.isVisible(), width === 1280)
    const sampleTide = () =>
      tide.evaluate((canvas) => {
        const ctx = canvas.getContext('2d')
        return Array.from(ctx.getImageData(canvas.width * 0.43, 0, 1, canvas.height).data)
      })
    if (width === 1280) {
      await page.getByRole('heading', { name: '让模型能力，更进一步。', exact: true }).waitFor()
      const motion = await page.locator('.pt-login').evaluate((root) => {
        const animations = root.getAnimations({ subtree: true })
        const sample = (ms) => {
          for (const animation of animations) animation.currentTime = ms
          const offset = (selector) => new DOMMatrix(getComputedStyle(root.querySelector(selector)).transform)
          const card = offset('.pt-login-card')
          const details = offset('.pt-login-details')
          const letters = [...root.querySelectorAll('h1 .pt-login-glyph')].map(
            (letter) => +getComputedStyle(letter).opacity,
          )
          return { card: [card.e, card.f], details: [details.e, details.f], letters }
        }
        return [sample(1200), sample(2640)]
      })
      const [during, after] = motion
      assert.ok(during.card[0] > 0 && during.card[1] === 0)
      assert.ok(during.details[0] === 0 && during.details[1] > 0)
      assert.equal(during.letters[0], 1)
      assert.ok(during.letters.some((opacity) => opacity > 0 && opacity < 1))
      assert.equal(during.letters.at(-1), 0)
      assert.deepEqual(after.card, [0, 0])
      assert.deepEqual(after.details, [0, 0])
      assert.ok(after.letters.every((opacity) => opacity === 1))
      const lights = await page.locator('.pt-login').evaluate((root) => {
        const animations = root.getAnimations({ subtree: true })
        const sample = (ms) => {
          for (const animation of animations) animation.currentTime = ms
          const style = (selector) => getComputedStyle(root.querySelector(selector), '::after')
          return {
            lines: Array.from(
              root.querySelectorAll('.pt-login-line'),
              (line) => getComputedStyle(line, '::after').backgroundPosition,
            ),
            border: style('.pt-login-orbit').transform,
          }
        }
        return [sample(1200), sample(2640), sample(3620), sample(5400)]
      })
      const [entering, revealed, sweeping, settled] = lights
      assert.deepEqual(entering.lines, revealed.lines)
      assert.equal(sweeping.lines.length, 2)
      assert.ok(sweeping.lines.every((position, i) => position !== revealed.lines[i]))
      assert.notEqual(sweeping.border, settled.border)
      const lifted = await page.locator('.pt-login-features').evaluate((grid) => {
        const animations = grid.getAnimations({ subtree: true })
        const items = [...grid.querySelectorAll('.pt-login-feature')]
        return [2640, 3540, 5340, 7140, 8940, 10740].map((ms) => {
          for (const animation of animations) animation.currentTime = ms
          return items.flatMap((item, index) =>
            new DOMMatrix(getComputedStyle(item).transform).f < -1 ? [index] : [],
          )
        })
      })
      assert.deepEqual(lifted, [[], [0], [1], [2], [3], [0]], 'Features lift one at a time in reading order')
    }
    assert.equal(await page.locator('html').evaluate((e) => e.scrollWidth > e.clientWidth), false)
    assert.equal((await page.evaluate(() => window.effectCalls)).length, 0)
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('.pt-login-card')).opacity === '1',
    )
    const chineseTide = width === 1280 ? await sampleTide() : []
    await page.screenshot({ animations: 'disabled', path: join(output, `${theme}-${width}-login.png`) })
    const route = page.getByRole('button', { name: '连接线路 · 中国', exact: true })
    const loginToken = page.getByLabel('访问 Token', { exact: true })
    await loginToken.fill('keep-on-route-change')
    await route.click({ timeout: 3000 })
    const routes = page.getByRole('menu', { name: '连接线路' })
    assert.doesNotMatch(await routes.innerText(), /aicloud|https:/)
    await page.screenshot({ animations: 'disabled', path: join(output, theme + '-' + width + '-routes.png') })
    const choices = routes.getByRole('menuitemradio')
    assert.deepEqual(await choices.allTextContents(), ['中国加速节点 · 南京', '国际加速节点 · 新加坡'])
    const nodes = await choices
      .locator('small')
      .evaluateAll((items) => items.map((el) => el.getBoundingClientRect().left))
    assert.equal(nodes[0], nodes[1], 'Route node labels should align')
    await page.keyboard.press('Escape')
    assert.equal(await routes.isVisible(), false)
    await route.click()
    await choices.last().click()
    assert.equal(await loginToken.inputValue(), 'keep-on-route-change')
    await loginToken.fill('synthetic-browser-token')
    await page.getByLabel('显示 Token', { exact: true }).click()
    assert.equal(await page.locator('#posttrain-login-token').getAttribute('type'), 'text')
    const keyLink = page.getByRole('link', { name: '前往开通 Key', exact: true })
    const platform = 'https://platform.agnes-ai.cn/'
    assert.equal(await keyLink.getAttribute('href'), platform)
    assert.match(
      await page.locator('.pt-login-intro').innerText(),
      /注册账号后，在「开发者服务」中开通后训服务 Key。/,
    )
    await page.context().route(platform, (route) => route.fulfill({ contentType: 'text/html', body: 'OK' }))
    const [popup] = await Promise.all([page.waitForEvent('popup'), keyLink.click()])
    await popup.waitForLoadState()
    assert.equal(popup.url(), platform)
    assert.equal(await popup.evaluate(() => window.opener === null && !document.referrer), true)
    await popup.close()
    const beforeLanguage = await page.evaluate(() => window.effectCalls.length)
    assert.equal(beforeLanguage, 0)
    await page.evaluate(() => window.setLocale('en'))
    await page.getByRole('heading', { name: 'Sign in to your workbench', exact: true }).waitFor()
    await page
      .getByRole('button', { name: 'Connection route · International', exact: true })
      .waitFor({ timeout: 3000 })
    const englishKeyLink = page.getByRole('link', { name: 'Get a key', exact: true })
    if (width >= 480) await checkKeyAlignment(page)
    else await englishKeyLink.waitFor()
    assert.equal(await englishKeyLink.getAttribute('href'), 'https://platform.agnes-ai.com/')
    if (width === 1280) {
      await page.getByRole('heading', { name: 'Take your model one step further.', exact: true }).waitFor()
      // Tight tracking can put the arm of the final r outside its gradient paint box.
      const clipped = await page.locator('.pt-login-gradient .pt-login-glyph').evaluateAll((glyphs) => {
        const ctx = document.createElement('canvas').getContext('2d')
        const range = document.createRange()
        return glyphs.some((glyph) => {
          const style = getComputedStyle(glyph)
          if (glyph.textContent !== 'r' || style.backgroundClip !== 'text') return false
          ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
          range.selectNodeContents(glyph)
          const inkRight = range.getBoundingClientRect().left + ctx.measureText('r').actualBoundingBoxRight
          return inkRight > glyph.getBoundingClientRect().right + 0.5
        })
      })
      assert.equal(clipped, false, 'The gradient must cover both r glyphs in further.')
      const letters = await page.locator('h1 .pt-login-glyph').evaluateAll((glyphs) => {
        const animations = glyphs.flatMap((glyph) => glyph.getAnimations())
        for (const animation of animations) animation.currentTime = 1200
        return glyphs.map((glyph) => +getComputedStyle(glyph).opacity)
      })
      assert.equal(letters[0], 1)
      assert.equal(letters.at(-1), 0)
    }
    assert.equal(
      await page.getByLabel('Access Token', { exact: true }).inputValue(),
      'synthetic-browser-token',
    )
    assert.equal(await page.getByLabel('Hide Token', { exact: true }).getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('html').evaluate((e) => e.scrollWidth > e.clientWidth), false)
    assert.equal(
      await page.evaluate(() => window.effectCalls.length),
      beforeLanguage,
      'Changing language must not invoke services',
    )
    assert.doesNotMatch(await page.locator('.pt-login').innerText(), /[\u3400-\u9fff]/)
    await page.screenshot({ animations: 'disabled', path: join(output, `${theme}-${width}-login-en.png`) })
    if (width === 1280) {
      const englishTide = await sampleTide()
      assert.ok(chineseTide.some(Boolean) && englishTide.some(Boolean), 'Both locales show the wave')
      assert.notDeepEqual(englishTide, chineseTide, 'The wave moves behind the login page')
    }
    await page.evaluate(() => window.setLocale('zh-CN'))
    await page.getByRole('heading', { name: '登录后训练工作台', exact: true }).waitFor()
    assert.equal(await keyLink.getAttribute('href'), platform)
    assert.equal(await page.getByRole('checkbox').isChecked(), false)
    await page.getByRole('checkbox').check()
    assert.equal(await page.getByText('仅本次服务运行有效', { exact: true }).count(), 1)
    await page.getByRole('button', { name: '登录工作台', exact: true }).click()
    await page.getByRole('heading', { name: '后训练工作台', exact: true }).waitFor()
    const calls = await page.evaluate(() => window.effectCalls)
    const login = calls.find((c) => c.name === 'posttrain.auth.login')
    assert.equal(login.input.region, 'intl')
    assert.ok(login.input.sealed.data)
    assert.equal(login.input.quick, true)
    assert.equal(login.input.remember, undefined)
    assert.equal(JSON.stringify(calls).includes('synthetic-browser-token'), false)
    assert.equal(await page.evaluate(() => localStorage.length), 0)
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await page.getByRole('heading', { name: '登录后训练工作台' }).waitFor()
    assert.equal(await page.getByLabel('访问 Token', { exact: true }).inputValue(), '')
    assert.deepEqual(errors, [])
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await page.locator('.pt-login-card').evaluate((el) => getComputedStyle(el).animationName),
      'none',
    )
    assert.equal(
      await page
        .locator('.pt-login')
        .evaluate((root) =>
          root
            .getAnimations({ subtree: true })
            .some((animation) => animation.effect.getTiming().iterations === Infinity),
        ),
      false,
      'Reduced motion disables continuous login lighting',
    )
    if (width === 1280) {
      // Signing out mounts a new canvas. Wait for its first paint before comparing frames.
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.pt-login-tide')
        return canvas
          .getContext('2d')
          .getImageData(canvas.width * 0.43, 0, 1, canvas.height)
          .data.some(Boolean)
      })
      const still = await sampleTide()
      assert.ok(still.some(Boolean), 'Reduced motion keeps a static wave')
      await page.screenshot({ path: join(output, 'login-reduced-motion.png') })
      assert.deepEqual(await sampleTide(), still, 'Reduced motion stops the wave')
    }
    results.push({
      theme,
      width,
      login: 'passed',
      memoryOnly: true,
      reducedMotion: true,
      plaintextServiceInput: false,
    })
    await page.close()
  }
  for (const [theme, width] of flags['login-only'] ||
  artifactOnly ||
  submissionOnly ||
  loadingOnly ||
  paginationOnly ||
  modelPickerOnly ||
  selectStyleOnly ||
  contractOnly ||
  additiveOnly ||
  approvalOnly ||
  receiptOnly ||
  recipeOnly ||
  monitorOnly ||
  flags['canvas-only'] ||
  reconnectOnly ||
  assistanceOnly ||
  completionOnly ||
  historyOnly ||
  conversationOnly
    ? []
    : [
        ['light', 1280],
        ['dark', 1280],
        ['light', 390],
        ['dark', 390],
      ]) {
    const page = await browser.newPage({ viewport: { width, height: 740 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    const errors = [],
      external = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    page.on('request', (request) => {
      if (!request.url().startsWith(`http://127.0.0.1:${server.address().port}/`))
        external.push(request.url())
    })
    await page.addInitScript((theme) => {
      document.addEventListener('DOMContentLoaded', () => (document.documentElement.dataset.theme = theme))
    }, theme)
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    try {
      await page.locator('.pt-steps').waitFor({ timeout: 8000 })
    } catch (error) {
      console.log(JSON.stringify({ errors, body: await page.locator('body').innerText(), output }))
      await page.screenshot({ animations: 'disabled', path: join(output, 'failure.png') })
      throw error
    }
    assert.equal(await page.locator('iframe').count(), 0)
    assert.ok((await page.locator('[data-testid=posttrain-native-view]').boundingBox()).height > 600)
    assert.equal(await page.locator('.pt-step').count(), 4)
    assert.equal(await page.locator('html').evaluate((el) => el.scrollWidth > el.clientWidth), false)
    const summary = page.locator('[data-step-id=plan] summary')
    await summary.focus()
    await page.keyboard.press('Enter')
    assert.equal(await summary.evaluate((el) => el.parentElement.open), true)
    await page.screenshot({ path: join(output, `${theme}-${width}-workflow.png`) })
    await page.evaluate(() => window.update())
    await page.waitForFunction(() => document.querySelector('.pt-fields dd')?.textContent === '25')
    assert.equal(await summary.evaluate((el) => el.parentElement.open), true)
    assert.equal(await summary.evaluate((el) => el === document.activeElement), true)
    const scroll = page.locator('[data-testid=posttrain-native-view]')
    await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight))
    const before = await scroll.evaluate((el) => el.scrollTop)

    await page.evaluate(() => window.setLocale('en'))
    await page.getByText('Training plan', { exact: true }).waitFor()
    assert.equal(await summary.evaluate((el) => el.parentElement.open), true)
    assert.equal(await summary.evaluate((el) => el === document.activeElement), true)
    assert.equal(await scroll.evaluate((el) => el.scrollTop), before)
    assert.match(await page.locator('.pt-progress').innerText(), /24 \/ 80 steps/)
    assert.match(await page.locator('[data-step-id=plan] .pt-detail').innerText(), /示例模型 A/)
    await page.evaluate(() => window.setLocale('zh-CN'))
    await page.getByText('训练规划', { exact: true }).waitFor()

    await page.evaluate(() => window.update())
    await page.waitForTimeout(2200)
    assert.equal(await scroll.evaluate((el) => el.scrollTop), before)
    await page.screenshot({ path: join(output, `${theme}-${width}-metrics.png`) })
    await page.evaluate(() => window.holdNext())
    await page.waitForFunction(() => window.held)
    await page.evaluate(() => window.switchSession('B'))
    await page.waitForFunction(() => document.querySelector('.pt-state')?.textContent === 'B 会话训练中')
    await page.evaluate(() => window.releaseOld())
    await page.waitForTimeout(50)
    assert.equal(await page.locator('.pt-state').textContent(), 'B 会话训练中')
    assert.equal(await page.locator('[data-step-id=plan] details').evaluate((el) => el.open), false)
    await page.evaluate(() => {
      window.liveStage = 0
      window.switchSession(null)
      window.openConsole('C')
    })
    await page.getByRole('navigation', { name: '后训练功能分区' }).waitFor()
    const nav = page.getByRole('navigation', { name: '后训练功能分区' })
    assert.equal(await nav.getByRole('button').count(), 8)
    await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
    await computeChecks(page, theme, width)
    await nav.getByRole('button', { name: '我的训练', exact: true }).click()

    try {
      await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).waitFor()
    } catch (error) {
      console.log(
        JSON.stringify({
          errors,
          body: await page.locator('body').innerText(),
          calls: await page.evaluate(() => window.effectCalls.slice(-8)),
        }),
      )
      throw error
    }
    assert.equal(await page.locator('.pt-studio').count(), 0)
    assert.equal(
      await page.locator('.pt-console .pt-steps').count(),
      0,
      'Independent console has no workflow stepper',
    )
    await page.screenshot({ animations: 'disabled', path: join(output, `${theme}-${width}-task-list.png`) })
    await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).click()
    await page.getByText('等待调度', { exact: true }).waitFor()
    await page.locator('.pt-energy').scrollIntoViewIfNeeded()
    assert.equal(
      await page.evaluate(() => document.getAnimations().some((a) => a.id === 'pt-assemble')),
      false,
      'Reduced motion must skip detail assembly',
    )
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.waitForFunction(() => document.querySelector('.pt-energy')?.dataset.motion === 'static')
    assert.equal(await page.getByRole('progressbar').count(), 0, 'Pending has no measured percentage')
    const waitingFrame = await page.locator('.pt-energy canvas').evaluate((el) => el.toDataURL())
    await page.waitForTimeout(180)
    assert.equal(
      await page.locator('.pt-energy canvas').evaluate((el) => el.toDataURL()),
      waitingFrame,
      'Pending must not show a heartbeat',
    )
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-pending-live.png`),
    })
    await page.evaluate(() => {
      window.liveStage = 1
      window.holdLogs = true
    })
    await page.waitForFunction(() => document.querySelector('.pt-energy')?.dataset.motion === 'active')
    const firstFrame = await page.locator('.pt-energy canvas').evaluate((el) => el.toDataURL())
    await page.waitForTimeout(180)
    assert.notEqual(
      await page.locator('.pt-energy canvas').evaluate((el) => el.toDataURL()),
      firstFrame,
      'Running monitor trace must animate',
    )
    await page.locator('.pt-energy').screenshot({ path: join(output, `${theme}-${width}-heartbeat.png`) })
    await page.evaluate(() => (window.liveStage = 2))
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '4',
    )
    await page.locator('.ptx-summary').getByText('1.5', { exact: true }).waitFor()
    assert.equal(
      await page.evaluate(() => !!window.releaseLogs),
      true,
      'The primary Loss must render while logs are still pending',
    )
    await page.evaluate(() => {
      window.holdLogs = false
      window.releaseLogs?.()
      window.releaseLogs = null
    })
    await page.evaluate(() => (window.liveStage = 3))
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '6',
    )
    await page.locator('.ptx-summary').getByText('1.2', { exact: true }).waitFor()
    await page.getByText('已收到 3 个实际采样点', { exact: true }).waitFor()
    await page.evaluate(() => (window.liveStage = 4))
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '8',
    )
    await page.locator('.ptx-summary').getByText('0.8', { exact: true }).waitFor()
    await page.getByText('已收到 4 个实际采样点', { exact: true }).waitFor()
    await page.evaluate(() => (window.liveStage = 5))
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '10',
    )
    await page.getByText('已收到 5 个实际采样点', { exact: true }).waitFor()
    await page.evaluate(() => (window.liveStage = 6))
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '12',
    )
    await page.getByText('已收到 6 个实际采样点', { exact: true }).waitFor()
    await page.locator('.pt-task-chart').first().scrollIntoViewIfNeeded()
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-training-incremental.png`),
    })
    await page.evaluate(() => (window.liveStage = undefined))
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    await page.locator('.ptx-summary').getByText('0.7341', { exact: true }).waitFor()
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '30')
    // A permanently slow primary endpoint must not stop repeated updates from its sibling.
    await page.evaluate(() => {
      window.holdTrainer = true
      window.aggregateStep = 26
    })
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    await page.waitForFunction(() => !!window.releaseTrainer)
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '32.5',
    )
    await page.evaluate(() => (window.aggregateStep = 28))
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '35',
    )
    assert.equal(
      await page.evaluate(() => !!window.releaseTrainer),
      true,
      'Aggregate polling continues while Trainer is pending',
    )
    await page.evaluate(() => {
      window.holdTrainer = false
      window.releaseTrainer?.()
      window.releaseTrainer = null
      window.aggregateStep = undefined
      window.holdAggregate = true
      window.trainerStep = 32
    })
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    await page.waitForFunction(() => !!window.releaseAggregate)
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '40',
    )
    await page.locator('.ptx-summary').getByText('0.7341', { exact: true }).waitFor()
    await page.evaluate(() => {
      window.holdAggregate = false
      window.releaseAggregate?.()
      window.releaseAggregate = null
      window.trainerStep = undefined
    })
    await page.getByRole('button', { name: '返回列表', exact: true }).click()
    await page.getByRole('button', { name: '中文客服 · SFT', exact: true }).click()
    await page.waitForFunction(
      () => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '30',
    )
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction(() => document.querySelector('.pt-energy')?.dataset.motion === 'static')
    await page.locator('.pt-energy').scrollIntoViewIfNeeded()
    assert.equal(
      await page.evaluate(() => document.getAnimations().some((a) => a.id === 'pt-assemble')),
      false,
      'Reduced motion must skip detail assembly',
    )
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await page.waitForFunction(() => document.querySelector('.pt-energy')?.dataset.motion === 'active')
    } catch (error) {
      await page.screenshot({ animations: 'disabled', path: join(output, 'motion-failure.png') })
      console.log(
        JSON.stringify({
          output,
          stage: 'motion',
          motion: await page.locator('.pt-energy').evaluate((e) => ({
            html: e.outerHTML,
            box: e.getBoundingClientRect(),
            hidden: document.hidden,
            reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
            canvas: !!e.querySelector('canvas').getContext('2d'),
            parent: e.parentElement.innerText,
          })),
        }),
      )
      throw error
    }
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-training-observation.png`),
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    try {
      await page.waitForFunction(() => document.querySelector('.pt-energy')?.dataset.motion === 'static')
    } catch (error) {
      console.log(
        JSON.stringify({
          stage: 'stop-motion',
          reduced: await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
          body: await page.locator('.pt-energy').getAttribute('data-motion'),
        }),
      )
      throw error
    }
    const stillFrame = await page.locator('.pt-energy canvas').evaluate((el) => el.toDataURL())
    await page.waitForTimeout(180)
    assert.equal(
      await page.locator('.pt-energy canvas').evaluate((el) => el.toDataURL()),
      stillFrame,
      'Reduced-motion monitor must remain still',
    )
    await page.evaluate(() => (window.missingTotal = true))
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    assert.equal(
      await page.getByRole('progressbar').getAttribute('aria-valuenow'),
      '30',
      'A temporary missing sample retains the last measured progress',
    )
    await page.evaluate(() => (window.failObservations = true))
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    await page.getByText('最新观测暂不可用；保留上次数据，请重试。', { exact: true }).waitFor()
    assert.equal(await page.locator('.pt-energy').getAttribute('data-motion'), 'static')
    await page.evaluate(() => {
      window.missingTotal = false
      window.failObservations = false
      window.observationState = 'completed'
    })
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    await page.waitForFunction(
      () => document.querySelector('.pt-task-heading .pt-task-status')?.textContent === '已完成',
    )
    assert.equal(await page.locator('.pt-energy').getAttribute('data-motion'), 'static')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => {
      window.holdGpu = true
      window.observationState = 'running'
    })
    await page.getByRole('button', { name: '训练监控', exact: true }).click()
    const learningRate = page.getByRole('slider', { name: '学习率', exact: true })
    await learningRate.press('Home')
    const lossCurve = page.getByRole('slider', { name: 'Loss', exact: true })
    assert.equal(
      await lossCurve.getAttribute('aria-valuenow'),
      await learningRate.getAttribute('aria-valuemin'),
    )
    await page.locator('.ptx-more > summary').filter({ hasText: '训练器指标' }).click()
    await page.getByRole('heading', { name: '学习率采样', exact: true }).waitFor()
    await page.waitForFunction(() => !!window.releaseGpu)
    assert.ok(
      await page.getByRole('img', { name: '学习率采样', exact: true }).count(),
      'Trainer metrics render while GPU monitoring is pending',
    )
    await page.evaluate(() => {
      window.holdGpu = false
      window.releaseGpu?.()
      window.releaseGpu = null
    })
    await page.getByRole('slider', { name: 'GPU 功耗', exact: true }).waitFor()
    await page.locator('.ptx-more > summary').filter({ hasText: 'GPU 采样状态' }).click()
    await page.getByRole('heading', { name: 'GPU 0 · GPU 利用率 (%)', exact: true }).waitFor()
    await page.getByRole('heading', { name: 'GPU 0 · GPU 功耗 (W)', exact: true }).waitFor()
    await page.getByRole('heading', { name: '学习率采样', exact: true }).waitFor()
    await page.getByRole('heading', { name: '训练器评估 Loss', exact: true }).waitFor()
    assert.ok(
      await page.getByRole('img', { name: '学习率采样', exact: true }).locator('rect').count(),
      'Learning rates use discrete columns',
    )
    assert.equal(
      await page.getByRole('img', { name: '训练器评估 Loss', exact: true }).locator('polyline').count(),
      0,
      'Sparse evaluations use scatter points',
    )
    assert.equal(await page.locator('.pt-metric-gauge').count(), 1)
    await page.getByRole('img', { name: '显存占用时间图', exact: true }).waitFor()
    await page.getByRole('img', { name: '温度采样区间', exact: true }).waitFor()
    assert.ok(
      await page.getByRole('img', { name: 'GPU 0 · GPU 功耗 (W)', exact: true }).locator('polygon').count(),
      'Power uses an area chart',
    )
    await page.getByText('查看 Trainer 生效参数', { exact: true }).click()
    await page.getByText('单卡批量大小', { exact: true }).waitFor()
    await page.locator('.ptx-more > summary').filter({ hasText: '训练器指标' }).scrollIntoViewIfNeeded()
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-trainer-metrics.png`),
    })
    await page.getByRole('heading', { name: 'GPU 0 · GPU 利用率 (%)', exact: true }).scrollIntoViewIfNeeded()
    await page.waitForFunction(() => !!document.querySelector('.pt-gauge-particles'))
    await page.screenshot({ animations: 'disabled', path: join(output, `${theme}-${width}-gpu-metrics.png`) })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction(() => !document.querySelector('.pt-gauge-particles'))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.getByText('查看 GPU 原始采样', { exact: true }).click()
    await page.locator('.pt-gpu-device details table').waitFor()
    assert.equal(
      await page.locator('.pt-gpu-device details tbody tr').count(),
      12,
      'All six GPU metrics retain both raw samples',
    )
    assert.ok(await page.locator('.pt-task-chart svg').count())
    await page.getByRole('button', { name: '日志', exact: true }).click()
    const logSearch = page.getByRole('searchbox', { name: '搜索本页日志' })
    await page.locator('.ptx-log summary').first().waitFor()
    await logSearch.fill('training.progress')
    await page.locator('.ptx-log summary').first().click()
    await page.getByText('梯度范数', { exact: true }).waitFor()
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-structured-logs.png`),
    })
    await page.getByText('合成测试日志 · 24 / 80 步', { exact: true }).waitFor()
    await page.getByRole('button', { name: '返回列表', exact: true }).click()
    const savedCount = () =>
      page.evaluate(
        () =>
          window.effectCalls.filter((c) => c.name === 'posttrain.console.bind' && c.input.action === 'save')
            .length,
      )
    const beforeInputs = await savedCount()
    await page.getByRole('button', { name: '新建训练', exact: true }).click()
    await page.getByRole('dialog').waitFor()
    const primary = page.getByRole('button', { name: '提交训练', exact: true })
    await primary.waitFor()
    const footerVisible = () =>
      primary.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return box.top >= 0 && box.bottom <= innerHeight
      })
    assert.equal(await footerVisible(), true, 'Primary action is visible before scrolling the long form')
    assert.equal(await page.getByLabel('模型来源', { exact: true }).count(), 0)

    await selectTrainingModel(page, modelId)
    await page.getByLabel('训练数据集', { exact: true }).selectOption(modelId)
    await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
    await page.getByLabel('业务目标', { exact: true }).fill('页面内临时配置')
    await page.locator('.pt-task-form').evaluate((el) => (el.scrollTop = 0))
    assert.equal(await footerVisible(), true, 'Actions remain visible after the body returns to its top')

    await page.waitForTimeout(1000)
    assert.equal(await savedCount(), beforeInputs, 'Ordinary edits never persist or form a request')
    await page.evaluate(() => window.setLocale('en'))
    await page.getByRole('heading', { name: 'Train a model with your data', exact: true }).waitFor()
    assert.equal(await page.getByLabel('Business goal', { exact: true }).inputValue(), '页面内临时配置')
    await page.evaluate(() => window.setLocale('zh-CN'))
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-new-training.png`),
    })
    await page.keyboard.press('Escape')
    assert.equal(await page.getByRole('dialog').count(), 0)
    for (const [name, heading] of [
      ['我的数据', '数据与题集'],
      ['模型资产', '模型与服务'],
      ['模型评测', '评测任务'],
    ]) {
      await nav.getByRole('button', { name, exact: true }).click()
      await page.getByRole('heading', { name: heading, exact: true }).waitFor()
      await page.screenshot({ animations: 'disabled', path: join(output, `${theme}-${width}-${name}.png`) })
    }
    await page.evaluate(() => {
      window.evalCatalogTest = true
      window.excludeCloudRefs = true
      window.update()
    })
    await page.getByRole('button', { name: '新建评测', exact: true }).click()
    const evaluateButton = page.getByRole('button', { name: '准备评测请求', exact: true })
    await page.getByRole('button', { name: '加载更多服务', exact: true }).waitFor()
    assert.equal(
      await evaluateButton.isDisabled(),
      true,
      'Unavailable/unselected resources cannot prepare evaluation',
    )
    assert.equal(
      await page
        .getByLabel('模型服务', { exact: true })
        .locator('option[value="cccccccc-cccc-4ccc-8ccc-cccccccccccc"]')
        .isDisabled(),
      true,
    )
    const unavailable = page.getByRole('button', { name: '查看不可选服务（1）', exact: true })
    await unavailable.click()
    await page.getByRole('button', { name: '仅显示可选服务', exact: true }).click()
    await page.getByRole('button', { name: '加载更多服务', exact: true }).click()
    await page.getByLabel('模型服务', { exact: true }).selectOption('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
    await page.getByLabel('评测题集', { exact: true }).selectOption('bmv_existing')
    assert.equal(
      await page.getByLabel('评测题集', { exact: true }).locator('option[value="bmv_existing"]').count(),
      1,
      'Duplicate directory entries do not duplicate options',
    )
    assert.equal(
      await evaluateButton.isDisabled(),
      false,
      'Project resources are selectable with no local execution refs',
    )
    assert.equal(await savedCount(), beforeInputs, 'Selecting project resources performs no save or submit')
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-evaluation-project-assets.png`),
    })
    await page.evaluate(() => (window.failBenchmarkOptions = true))
    await page.getByRole('button', { name: '刷新评测题集', exact: true }).click()
    await page.getByText('资源读取失败，请重试。', { exact: true }).waitFor()
    assert.equal(
      await evaluateButton.isDisabled(),
      true,
      'A failed directory refresh cannot permit preparation',
    )
    assert.equal(
      await page.getByLabel('模型服务', { exact: true }).inputValue(),
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'Independent benchmark refresh preserves the selected service',
    )
    await page.evaluate(() => {
      window.failBenchmarkOptions = false
      window.emptyBenchmarkOptions = true
    })
    await page.getByRole('button', { name: '刷新评测题集', exact: true }).click()
    await page
      .getByRole('option', { name: '当前页没有已冻结的评测题集', exact: true })
      .waitFor({ state: 'attached' })
    assert.equal(
      await evaluateButton.isDisabled(),
      true,
      'A removed benchmark cannot survive as an authorized candidate',
    )
    await page.evaluate(() => (window.emptyBenchmarkOptions = false))
    await page.getByRole('button', { name: '刷新评测题集', exact: true }).click()
    await evaluateButton.waitFor()
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll('button')).find((b) => b.textContent === '准备评测请求')
          ?.disabled,
    )
    await page.evaluate(() => window.setLocale('en'))
    await page.getByRole('button', { name: 'Refresh model services', exact: true }).waitFor()
    assert.equal(
      await page.getByLabel('Model service', { exact: true }).inputValue(),
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    )
    await page.evaluate(() => window.setLocale('zh-CN'))
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      window.evalCatalogTest = false
      window.excludeCloudRefs = false
      window.update()
    })
    await page.getByRole('button', { name: '中文能力验证', exact: true }).click()
    await page.getByText('当前为部分结果，不能作为最终评测结论。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '逐题结果', exact: true }).click()
    await page.getByText('合成模型回答', { exact: true }).waitFor()
    await page.getByRole('button', { name: '下一页', exact: true }).click()
    await page.getByRole('button', { name: '第一页', exact: true }).waitFor()
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-evaluation-cases.png`),
    })
    await page.evaluate(() => {
      window.completedReview = true
    })
    await page.getByRole('button', { name: '概览', exact: true }).click()
    await page.locator('.ptx-summary').getByText('66.67%', { exact: true }).waitFor()
    await page.getByText('合成评测截断提示', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: /取消评测|调整并发/ }).count(), 0)
    await page.evaluate(() => {
      window.blockQueries = { read_evaluation: true, read_workload_observation: true }
    })
    await page.getByRole('button', { name: '刷新状态', exact: true }).click()
    await page.waitForFunction(() => window.blockedReads?.some((r) => r.name === 'read_evaluation'))
    assert.equal(
      await page.getByText('66.67%', { exact: true }).isVisible(),
      true,
      'Lost verified score while refreshing',
    )
    await page.evaluate(() => {
      window.blockQueries = {}
      for (const r of window.blockedReads.splice(0)) r.resolve()
    })
    await page.getByRole('button', { name: '查看未通过的题目', exact: true }).click()
    await page.getByText('fail-02', { exact: true }).waitFor()
    await page.getByText('评分文本为空', { exact: true }).waitFor()
    assert.equal(await page.getByText('pass-01', { exact: true }).count(), 0)
    await page.evaluate(() => {
      window.completedReview = false
    })
    await nav.getByRole('button', { name: '模型资产', exact: true }).click()
    await page.getByRole('button', { name: '客服推理服务', exact: true }).click()
    await page.getByRole('heading', { name: '运行配置', exact: true }).waitFor()
    await page.getByRole('button', { name: '资源监控', exact: true }).click()
    await page.getByRole('slider', { name: 'GPU 利用率', exact: true }).waitFor()
    assert.equal(
      await page.evaluate(
        () => window.readStarts.filter((r) => r.name === 'read_deployment_metrics').at(-1).args.metric.length,
      ),
      5,
    )
    await page.screenshot({ animations: 'disabled', path: join(output, `${theme}-${width}-deployment.png`) })
    await page.evaluate(() => {
      window.historicalReview = true
    })
    await page.getByRole('button', { name: '概览', exact: true }).click()
    await page.getByRole('heading', { name: '资源回收', exact: true }).waitFor({ timeout: 5000 })
    assert.equal(await page.getByRole('heading', { name: '服务接入', exact: true }).count(), 0)
    const previousReads = await page.evaluate(() => window.readStarts.length)
    await page.getByRole('button', { name: '资源监控', exact: true }).click()
    await page.waitForFunction(
      (i) => window.readStarts.slice(i).some((r) => r.name === 'read_deployment_metrics'),
      previousReads,
    )
    const range = await page.evaluate(
      () => window.readStarts.filter((r) => r.name === 'read_deployment_metrics').at(-1).args,
    )
    assert.equal(range.to, '2025-01-01T10:00:00.000Z')
    assert.equal(range.from, '2025-01-01T09:00:00.000Z')
    assert.equal(await savedCount(), beforeInputs, 'Navigation and inspection never save form input')
    assert.equal(await page.locator('html').evaluate((e) => e.scrollWidth > e.clientWidth), false)
    await page.reload()
    await page.evaluate(() => window.openConsole('C'))
    await page.getByRole('button', { name: '新建训练', exact: true }).waitFor()
    await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
    await page.getByRole('button', { name: '新建训练', exact: true }).click()
    await page.getByLabel('业务目标', { exact: true }).waitFor()
    assert.equal(
      await page.getByLabel('业务目标', { exact: true }).inputValue(),
      '',
      'Refresh resets ordinary input',
    )
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      window.completedTraining()
      window.openProgress()
    })
    await page.locator('.pt-state').waitFor()
    assert.equal(await page.getByRole('navigation', { name: '后训练功能分区' }).count(), 0)
    await page.evaluate(() => window.openConsole('C'))
    await page.getByLabel('所属项目', { exact: true }).selectOption(projectId)
    await page.getByRole('button', { name: '已完成的历史训练', exact: true }).click()
    await page.getByRole('button', { name: '部署此模型版本', exact: true }).waitFor()
    await page.getByRole('button', { name: '部署此模型版本', exact: true }).click()
    assert.equal(
      await page.getByLabel('模型版本', { exact: true }).getAttribute('data-selected-id'),
      modelId,
      'Training action selects the exact output, not a newer same-name version',
    )
    const selection = page.getByRole('region', { name: '已选模型版本', exact: true })
    await selection.getByText(modelId, { exact: true }).waitFor()
    await selection.getByText('已核实的训练数据集', { exact: true }).waitFor()
    await page.getByLabel('模型版本', { exact: true }).click()
    const labels = await page
      .getByRole('listbox', { name: '可部署的模型版本', exact: true })
      .getByRole('option')
      .allTextContents()
    await page.keyboard.press('Escape')
    assert.equal(labels.filter((label) => label.includes('示例中文模型')).length, 2)
    assert.equal(new Set(labels).size, labels.length, 'Identical names have distinct option labels')
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-model-identity.png`),
    })
    await selectModelVersion(page, '22222222-9999-4999-8999-999999999999')
    await selection.getByText('22222222-9999-4999-8999-999999999999', { exact: true }).waitFor()
    assert.equal(
      await selection.getByText('已核实的训练数据集', { exact: true }).count(),
      0,
      'Switching versions cannot retain the previous provenance',
    )
    await page.evaluate(() => window.setLocale('en'))
    await page.getByRole('region', { name: 'Selected model version', exact: true }).waitFor()
    await page.evaluate(() => window.setLocale('zh-CN'))
    await selectModelVersion(page, modelId)
    await page.getByRole('button', { name: '准备模型部署', exact: true }).click()
    await page.getByRole('button', { name: '查看请求详情', exact: true }).waitFor()
    assert.equal(
      await page.evaluate(
        () =>
          window.effectCalls
            .filter(
              (c) =>
                c.name === 'posttrain.console.bind' &&
                c.input.action === 'invoke' &&
                c.input.tool === 'posttrain_cloud_prepare',
            )
            .at(-1).input.args.request.modelVersionId,
      ),
      modelId,
      'Prepared deployment carries the exact selected immutable version',
    )
    await page.getByRole('button', { name: '查看请求详情', exact: true }).click()
    await page.getByRole('heading', { name: '模型服务', exact: true }).waitFor()
    assert.equal(
      await nav.getByRole('button', { name: '模型资产', exact: true }).getAttribute('aria-current'),
      'page',
      'Contextual deployment details switch to their owning area',
    )
    await nav.getByRole('button', { name: '我的训练', exact: true }).click()
    await page.getByRole('button', { name: '新建训练', exact: true }).click()
    await selectTrainingModel(page, '66666666-6666-4666-8666-666666666666', 'project')
    await page.getByLabel('训练数据集', { exact: true }).selectOption('77777777-7777-4777-8777-777777777777')
    await page.getByLabel('训练配方', { exact: true }).selectOption('sft-lora-v1')
    await page.getByLabel('业务目标', { exact: true }).fill('新的训练目标')
    await page.getByLabel('验收条件', { exact: true }).fill('新的验收条件')
    await page.evaluate(() => (window.validationBlocked = true))
    await page.getByRole('button', { name: '提交训练', exact: true }).click()
    await page.getByRole('heading', { name: '训练配置校验未通过', exact: true }).waitFor()
    await page.getByText('基础模型版本未就绪或不在当前查询页；请核对页码', { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '确认配置并准备训练请求', exact: true }).count(), 0)
    assert.equal(await page.getByText('本次操作已完成，请查看进度跟踪。', { exact: true }).count(), 0)
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-validation-blocked.png`),
    })
    await page.evaluate(() => window.setLocale('en'))
    await page.getByRole('heading', { name: 'Training validation did not pass', exact: true }).waitFor()
    assert.doesNotMatch(await page.locator('.pt-training-review').innerText(), /[\u3400-\u9fff]/)
    await page.evaluate(() => window.setLocale('zh-CN'))

    await page.evaluate(() => (window.validationBlocked = false))
    await page.getByLabel('业务目标', { exact: true }).fill('校验后修改的训练目标')
    await page.getByRole('heading', { name: '配置已修改，请重新校验', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '确认配置并准备训练请求', exact: true }).count(), 0)
    await page.getByRole('button', { name: '提交训练', exact: true }).click()
    await page.getByRole('dialog', { name: '合成原生审批', exact: true }).waitFor()
    assert.equal(
      await page.evaluate(() => window.acceptedTrainingCount ?? 0),
      0,
      'Automatic preparation cannot submit before native approval',
    )
    assert.equal(
      await page.locator('dialog.pt-task-drawer').evaluate((el) => el.open),
      false,
      'Plugin top layer yields before the Host approval opens',
    )
    await page.getByRole('button', { name: '拒绝', exact: true }).click()
    await page.getByRole('dialog', { name: '提交训练请求', exact: true }).waitFor()
    await page.getByText('操作被拒绝；当前输入仍保留。', { exact: true }).waitFor()
    await page.getByRole('button', { name: '查看请求详情', exact: true }).click()
    await page.getByRole('heading', { name: '新的训练请求', exact: true }).waitFor()
    await page.getByRole('button', { name: '继续确认', exact: true }).click()
    await page.getByRole('button', { name: '提交训练', exact: true }).click()
    await page.getByRole('dialog', { name: '合成原生审批', exact: true }).waitFor()
    await page.screenshot({
      animations: 'disabled',
      path: join(output, `${theme}-${width}-native-approval-visible.png`),
    })
    await page.getByRole('button', { name: '允许一次', exact: true }).click()
    await page.getByText('平台已受理，请查看任务进度；受理不代表完成。', { exact: true }).waitFor()
    await page.waitForFunction(() => !document.querySelector('dialog.pt-task-drawer'))
    assert.equal(await page.locator('.pt-task-center .pt-submit-progress').count(), 0)
    await completionChecks(page, theme, width)
    const queryCount = await page.evaluate(() => window.queries.length)
    await page.evaluate(() => window.dispose())
    await page.waitForTimeout(2200)
    assert.equal(await page.evaluate(() => window.queries.length), queryCount)
    assert.equal(await page.evaluate(() => window.panelRegistered()), false)
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
    results.push({
      theme,
      width,
      taskListAndDetails: true,
      projectEvaluationOptionsWithoutLocalRefs: true,
      evaluationOptionPagination: true,
      evaluationOptionFailureAndEmptyStates: true,
      metricSpecificCharts: true,
      allGpuSamples: true,
      metricParticlesRespectReducedMotion: true,
      independentGpuReads: true,
      pendingPollingWithoutHeartbeat: true,
      primaryMetricsDoNotWaitForLogs: true,
      automaticIncrementalStepsAndLoss: true,
      particlesRespectReducedMotion: true,
      noAutosave: true,
      refreshResetsInputs: true,
      sevenModules: true,
      projectAdministration: true,
      experimentWorkspace: true,
      localFileInput: true,
      threeBenchmarkSources: true,
      secondTrainingPreparedWithoutSubmit: true,
      crossAreaContextualRequestDetails: true,
      nativeApprovalNotOccluded: true,
      nativeRefusalRestoresForm: true,
      localePreservesInputs: true,
      rightProgressUnchanged: true,
      cleanupStoppedPolling: true,
      externalRequests: 0,
      errors: 0,
    })
    await page.close()
  }
  assert.ok(results.length, 'No browser scenarios executed')
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2))
  console.log(
    JSON.stringify({
      output,
      scenarios: selected.length ? selected : ['default'],
      cases: results.length,
      results,
    }),
  )
} finally {
  await browser?.close()
  await new Promise((resolve) => server.close(resolve))
}
