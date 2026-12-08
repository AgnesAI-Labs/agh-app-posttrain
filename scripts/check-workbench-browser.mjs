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
const react = (await build({ absWorkingDir: aghRoot, stdin: { contents: 'export {default,Children,Component,PureComponent,Fragment,StrictMode,Suspense,cloneElement,createContext,createElement,createFactory,createRef,forwardRef,isValidElement,lazy,memo,startTransition,useCallback,useContext,useDebugValue,useDeferredValue,useEffect,useId,useImperativeHandle,useInsertionEffect,useLayoutEffect,useMemo,useReducer,useRef,useState,useSyncExternalStore,useTransition,version} from "react"; export { createRoot } from "react-dom/client"; export {jsx,jsxs} from "react/jsx-runtime"', resolveDir: aghRoot + '/packages/web-client' }, bundle: true, platform: 'browser', format: 'esm', write: false })).outputFiles[0].text
const ui = (await build({absWorkingDir:aghRoot,stdin:{contents:'export {Icon} from "@agnes/web-ui"',resolveDir:aghRoot+'/packages/web-client'},bundle:true,platform:'browser',format:'esm',external:['react'],banner:{js:"import * as fixtureReact from 'react';const require=name=>{if(name==='react')return fixtureReact.default??fixtureReact;if(name==='react/jsx-runtime')return fixtureReact;throw Error('Unexpected fixture external '+name)};"},write:false})).outputFiles[0].text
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
const fixtureCatalogs=[{query:'list_projects',args:{},value:{items:[{projectId,name:'示例训练项目'}]}},{query:'list_project_models',args:{projectId},value:{items:[{id:modelId,name:'示例中文模型',ready_at:'2026-12-07'}]}},{query:'list_base_models',args:{},value:{items:[{id:modelId,name:'示例基础模型',ready_at:'2026-12-07',trainable:true}]}},{query:'list_datasets',args:{projectId},value:{items:[{id:modelId,name:'示例训练集',samples:50,state:'ready',can_train:true}]}}]
const fixtureRefs={cloud:[{runId:deploymentId,operation:'deployment',phase:'ready',projectId,name:'中文模型服务',specDigest:'a'.repeat(64)},{runId:benchmarkId,operation:'freeze-benchmark',phase:'ready',projectId,name:'中文留出题集 · 950 题',specDigest:'b'.repeat(64)}],benchmarks:[{runId:benchmarkId,name:'本地中文留出题集',phase:'ready',caseCount:950,specDigest:'b'.repeat(64)}],training:[]}
formCatalog.push({name:'posttrain_training_prepare',schema:{type:'object',properties:{}},approval:false},{name:'posttrain_cloud_prepare',schema:{type:'object',properties:{request:{anyOf:[{type:'object',properties:{operation:{const:'deployment'},projectId:{type:'string'},modelVersionId:{type:'string'},resourceProfile:{type:'string'}}},{type:'object',properties:{operation:{const:'evaluation'},projectId:{type:'string'},deploymentRunId:{type:'string'},benchmarkRunId:{type:'string'},caseLimit:{type:'integer'},resourceProfile:{type:'string'}}}]}},required:['request']},approval:false},{name:'posttrain_cloud_execute',schema:{type:'object',properties:{runId:{type:'string'},specDigest:{type:'string'}}},approval:true})
const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><style nonce="fixture">main{display:flex;min-width:0}html,body,#root{margin:0;height:100%;font:14px system-ui}html[data-theme=dark]{--agnes-bg-page:#13161e;--agnes-bg-surface:#1d222d;--agnes-bg-subtle:#242a36;--agnes-text-primary:#e8ecf4;--agnes-text-secondary:#a1acc0;--agnes-line-primary:#343e4e;--agnes-brand-primary:#a09cff;--agnes-brand-on-primary:#151322;--agnes-brand-emphasis-soft:#292742}#root{height:100vh;max-width:100%;border:1px solid #ddd;box-sizing:border-box}</style><script nonce="fixture" type="importmap">{"imports":{"react":"/react.js","react/jsx-runtime":"/react.js","@agnes/web-client":"/host.js","@agnes/web-ui":"/ui.js"}}</script></head><body><div id="root"></div><script type="module" nonce="fixture">
import {createElement as h,createRoot} from 'react'; import {apply} from '/plugin.js';
document.documentElement.dataset.theme=new URL(location.href).searchParams.get('theme')==='dark'?'dark':'light';
let readiness={status:'ready',sessionId:'A',epoch:1};const binding={availability:'active',lifetime:'profile'};const subscribers=new Set();let nextRevision=1;let hold=false;let release;let entry;const disposed=[];
const initial=${safe(projection)};window.queries=[];window.held=false;const tasks=new Map(),tickets=new Map();let activeTaskId=null;window.effectCalls=[];const formCatalog=${safe(formCatalog)};
const makeSnapshot=id=>{const view=structuredClone(initial);view.data.state=id==='B'?'B 会话训练中':'A 会话训练中';view.data.flow[0].details=id==='B'?'模型：示例模型 B':'模型：示例模型 A';view.data.metrics.step=nextRevision===1?24:25;const list=[...tasks.values()].filter(t=>t.session===id);return {state:'ready',revision:id+'-'+nextRevision+'-'+(window.selectedReadTask??'active'),view,controls:{revision:id+'-'+nextRevision+'-'+(window.selectedReadTask??'active'),activeTaskId,tasks:list.map(({args,...task})=>({...task,operation:args.request?.operation??null})),selectedTask:list.find(t=>t.id===window.selectedReadTask)||list.find(t=>t.id===activeTaskId)||null,catalogs:${safe(fixtureCatalogs)},refs:${safe(fixtureRefs)}}}};
window.externalEdit=goal=>{const task=tasks.get(activeTaskId);if(!task)throw Error('No shared draft');task.args.goal=goal;task.revision++;task.source='visual';nextRevision++};
let consoleEntry;const spaces=[{id:'C',title:'独立控制台任务'},{id:'D',title:'另一份任务'}];
const ctx={agnes:{services:{call:async()=>{throw Error('SESSION_QUERY_NOT_ALLOWED_IN_CONSOLE')},effect:async(name,input)=>{window.effectCalls.push({name,input,session:true});if(name==='posttrain.console.link'){const ticketId=crypto.randomUUID(),operationId=crypto.randomUUID();tickets.set(ticketId,{connect:input.workspaceId||'C'});return {output:{ticketId,operationId,service:'posttrain.console.connect'}}};throw Error('UNEXPECTED_SESSION_EFFECT')}}},session:{readiness:{getSnapshot:()=>readiness,subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)}}},availability:{getSnapshot:()=>binding,subscribe:()=>()=>{}},theme:{getSnapshot:()=>document.documentElement.dataset.theme||'light',subscribe:()=>()=>{}},locale:{getSnapshot:()=>'zh-CN',subscribe:()=>()=>{},register:()=>()=>{}},effect:fn=>disposed.push(fn()),homeEntries:{register:value=>{consoleEntry=value;disposed.push(()=>consoleEntry=undefined);return()=>consoleEntry=undefined}},workbenchPanels:{register:value=>{entry=value;disposed.push(()=>{entry=undefined});return()=>{entry=undefined}}},profile:{services:{effect:async(name,input)=>{
window.effectCalls.push({name,input});
if(name==='posttrain.console.open')return {state:'completed',output:{workspace:spaces[0]}};
if(name==='posttrain.console.connect')return {state:'completed',output:{workspace:spaces.find(s=>s.id===tickets.get(input.ticketId)?.connect)}};
if(name==='posttrain.console.create'){const workspace={id:crypto.randomUUID(),title:input.title};spaces.push(workspace);return {state:'completed',output:{workspace}}}
if(name==='posttrain.console.ingest')return {state:'completed',output:{received:input.offset+atob(input.data).length,total:input.size,path:input.offset+atob(input.data).length===input.size?'posttrain-file://'+input.fileId+'/'+input.name:null}};
if(name==='posttrain.console.bind'){const ticketId=crypto.randomUUID();tickets.set(ticketId,{...input,session:input.workspaceId});return {state:'completed',output:{ticketId,operationId:input.operationId,service:'posttrain.ui.local'}}}
const t=tickets.get(input.ticketId);if(!t||!spaces.some(s=>s.id===t.session))throw Error('SCOPE_MISMATCH');const before=tasks.get(t.taskId);if((before?.revision??0)!==t.expectedRevision)return {state:'refused',code:'UI_REVISION_CONFLICT'};
if(t.action==='save'){const task={id:t.taskId,revision:t.expectedRevision+1,tool:t.tool,args:structuredClone(t.args),title:t.tool==='posttrain_eval_prepare'?'评测题集':'训练草案',source:'visual',session:t.session};tasks.set(task.id,task);activeTaskId=task.id;nextRevision++;return {state:'completed',output:{task}}}return {state:'completed',output:{result:{structured:{phase:'prepared'}}}}
},readOperation:async()=>{throw Error('UNEXPECTED_RECEIPT_POLL')},query:async(name,input,scope)=>{
window.queries.push({name,input,scope});if(name==='posttrain.console.list')return {workspaces:spaces};if(name==='posttrain.console.catalog')return {tools:formCatalog,queries:[]};
if(name==='posttrain.console.read'){window.selectedReadTask=input.taskId;const snapshot=makeSnapshot(input.workspaceId);if(hold&&input.workspaceId==='C'){hold=false;window.held=true;await new Promise(resolve=>release=resolve)}return snapshot}
if(name!=='posttrain.workbench.read'||scope.sessionReads[0]!==input.sessionId)throw Error('UNEXPECTED_QUERY');window.selectedReadTask=input.taskId;const snapshot=makeSnapshot(input.sessionId);if(hold&&input.sessionId==='A'){hold=false;window.held=true;await new Promise(resolve=>release=resolve)}return snapshot
}}}};
for(const key of ['session','availability','profile']){const value=ctx[key];Object.defineProperty(ctx,key,{get:()=>value,enumerable:false})}
apply(ctx);if(!entry||entry.edge!=='right'||entry.id!=='posttrain-workbench')throw Error('RIGHT_PANEL_MISSING');if(!entry.when({data:{session:{id:'A'}}}))throw Error('SESSION_PANEL_HIDDEN');if(entry.when({}))throw Error('PANEL_VISIBLE_WITHOUT_SESSION');window.panelRegistered=()=>Boolean(entry);const root=createRoot(document.getElementById('root'));root.render(h(entry.component));window.openPage=(id,selection)=>{if(id!==consoleEntry.id)throw Error('UNKNOWN_PAGE');root.render(h(consoleEntry.component,{context:{selection}}))};window.openConsole=id=>window.openPage('posttrain-workbench',{workspaceId:id});window.openProgress=()=>root.render(h(entry.component));
window.update=()=>{nextRevision++};window.holdNext=()=>{hold=true;window.held=false};window.switchSession=id=>{readiness=id?{status:'ready',sessionId:id,epoch:(readiness.epoch??0)+1}:{status:'no-session',epoch:(readiness.epoch??0)+1};for(const fn of subscribers)fn()};window.releaseOld=()=>release?.();window.dispose=()=>{root.unmount();for(const off of disposed)off?.()};
</script></body></html>`
const assets = new Map([['/', ['text/html', pageHtml]], ['/react.js', ['text/javascript', react]],['/ui.js',['text/javascript',ui]], ['/plugin.js', ['text/javascript', client]],['/host.js',['text/javascript',`export const homeNavigation={open:(id,selection)=>window.openPage(id,selection)}`]]])
const server = createServer((request, response) => { const asset = assets.get(new URL(request.url,'http://localhost').pathname); if (!asset) return response.writeHead(404).end(); response.writeHead(200, { 'Content-Type': asset[0], 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'nonce-fixture'; style-src 'nonce-fixture'; connect-src 'self'; img-src 'none'" }); response.end(asset[1]) })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
if(process.argv.includes('--serve-only')){console.log(JSON.stringify({url:`http://127.0.0.1:${server.address().port}/`,output}));await new Promise(()=>{})}
let browser
try {
  browser = await chromium.launch({ headless: true })
  const results = []
  for (const [theme, width] of [['light', 1280], ['light', 480], ['dark', 300]]) {
    const page = await browser.newPage({ viewport: { width, height: 740 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    const errors = [], external = []
    page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('request', request => { if (!request.url().startsWith(`http://127.0.0.1:${server.address().port}/`)) external.push(request.url()) })
    await page.addInitScript(theme => { document.addEventListener('DOMContentLoaded',()=>document.documentElement.dataset.theme=theme) }, theme)
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    try { await page.locator('.pt-steps').waitFor({timeout:8000}) } catch (error) { console.log(JSON.stringify({errors,body:await page.locator('body').innerText(),output})); await page.screenshot({path:join(output,'failure.png')}); throw error }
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
    await page.evaluate(()=>window.update()); await page.waitForTimeout(2200)
    assert.equal(await scroll.evaluate(el=>el.scrollTop), before)
    await page.screenshot({ path: join(output, `${theme}-${width}-metrics.png`) })
    await page.evaluate(()=>window.holdNext()); await page.waitForFunction(()=>window.held)
    await page.evaluate(()=>window.switchSession('B'))
    await page.waitForFunction(()=>document.querySelector('.pt-state')?.textContent==='B 会话训练中')
    await page.evaluate(()=>window.releaseOld()); await page.waitForTimeout(50)
    assert.equal(await page.locator('.pt-state').textContent(), 'B 会话训练中')
    assert.equal(await page.locator('[data-step-id=plan] details').evaluate(el=>el.open), false)
    await page.evaluate(()=>{window.switchSession(null);window.openConsole('C')})
    await page.getByRole('navigation',{name:'后训练功能分区'}).waitFor()
    assert.equal(await page.getByLabel('操作功能',{exact:true}).count(),0,'No raw tool picker')
    assert.equal(await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button').count(),4)
    assert.equal(await page.getByLabel('资源要求',{exact:true}).isVisible(),false,'Advanced settings stay collapsed')
    await page.screenshot({path:join(output,`${theme}-${width}-visual-training.png`)})
    const goal = page.getByLabel('训练目标',{exact:true})
    await goal.fill('UI 编辑的训练目标')
    await page.waitForFunction(()=>[...window.effectCalls].some(c=>c.name==='posttrain.console.bind'&&c.input.action==='save'&&c.input.args.goal==='UI 编辑的训练目标'))
    assert.equal(await page.getByText('草稿已保存',{exact:true}).count(),0)
    assert.equal(await page.getByText('已保存的草稿',{exact:true}).count(),0)
    await page.evaluate(()=>window.switchSession('B'))
    assert.equal(await page.getByRole('tab',{name:'可视化操作',exact:true}).count(),0)
    assert.equal(await page.getByLabel('当前任务',{exact:true}).count(),0)
    assert.equal(await page.getByRole('button',{name:'关联当前会话',exact:true}).count(),0)
    assert.ok((await page.locator('.pt-studio').boundingBox()).width>width-100,'The Host flex main must not collapse content')
    assert.equal(await goal.inputValue(), 'UI 编辑的训练目标')
    await page.evaluate(()=>window.externalEdit('另一页面更新的训练目标'))
    await page.waitForFunction(()=>document.querySelector('[data-field="args.goal"]')?.value==='另一页面更新的训练目标')
    await goal.fill('保留尚未保存的输入')
    await page.evaluate(()=>window.externalEdit('另一页面并发新值'))
    await page.getByRole('alert').waitFor()
    assert.equal(await goal.inputValue(), '保留尚未保存的输入')
    await page.getByRole('button',{name:'使用最新草稿',exact:true}).click()
    assert.equal(await goal.inputValue(), '另一页面并发新值')
    await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:/我的数据/}).click()
    await page.getByRole('heading',{name:'导入评测题集',exact:true}).waitFor()
    assert.equal(await page.getByLabel('题集标识',{exact:true}).isVisible(),false,'Technical identity stays in advanced settings')
    await page.getByLabel('选择本地数据文件',{exact:true}).setInputFiles({name:'heldout.jsonl',mimeType:'application/jsonl',buffer:Buffer.from('在隔离浏览器中选择的合成数据')})
    await page.waitForFunction(()=>[...window.effectCalls].some(c=>c.name==='posttrain.console.bind'&&c.input.action==='save'&&c.input.tool==='posttrain_eval_prepare'&&c.input.args.path))
    assert.equal(await page.getByLabel('题集名称',{exact:true}).inputValue(),'heldout')
    const selectedBenchmark=await page.evaluate(()=>[...window.effectCalls].filter(c=>c.name==='posttrain.console.bind'&&c.input.action==='save'&&c.input.tool==='posttrain_eval_prepare').at(-1).input.args)
    assert.equal(selectedBenchmark.inputFormat,'alpaca-sft-v1');assert.match(selectedBenchmark.path,/posttrain-file:/)
    await page.screenshot({path:join(output,`${theme}-${width}-visual-benchmarks.png`)})
    await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:/我的训练/}).click()
    try{await page.waitForFunction(()=>document.querySelector('[data-field="args.goal"]')?.value==='另一页面并发新值')}catch(error){console.log(JSON.stringify({stage:'restore-training',body:await page.locator('.pt-studio').innerText(),effects:await page.evaluate(()=>window.effectCalls.filter(c=>c.name==='posttrain.console.bind').map(c=>c.input))}));await page.screenshot({path:join(output,'restore-failure.png')});throw error}
    await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:/模型资产/}).click()
    await page.getByLabel('所属项目',{exact:true}).selectOption(projectId)
    await page.getByLabel('模型版本',{exact:true}).selectOption(modelId)
    assert.equal(await page.getByLabel('上下文长度',{exact:true}).isVisible(),false)
    await page.screenshot({path:join(output,`${theme}-${width}-visual-models.png`)})
    await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:/模型评测/}).click()
    await page.getByLabel('模型服务',{exact:true}).selectOption(deploymentId)
    await page.getByLabel('评测题集',{exact:true}).selectOption(benchmarkId)
    await page.getByLabel('评测范围',{exact:true}).selectOption('sample')
    await page.waitForFunction(()=>window.effectCalls.some(c=>c.name==='posttrain.console.bind'&&c.input.action==='save'&&c.input.args.request?.operation==='evaluation'&&c.input.args.request?.caseLimit===10))
    assert.equal(await page.getByLabel('评测资源（可选）',{exact:true}).isVisible(),false)
    await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:/模型资产/}).click()
    await page.waitForFunction(()=>document.getElementById('pt-field-modelVersionId')?.value==='22222222-2222-4222-8222-222222222222')
    await page.getByRole('navigation',{name:'后训练功能分区'}).getByRole('button',{name:/模型评测/}).click()
    await page.waitForFunction(()=>document.getElementById('pt-field-deploymentRunId')?.value==='33333333-3333-4333-8333-333333333333')
    assert.equal(await page.getByLabel('评测范围',{exact:true}).inputValue(),'sample')
    await page.screenshot({path:join(output,`${theme}-${width}-visual-evaluation.png`)})
    assert.equal(await page.evaluate(()=>window.effectCalls.some(c=>c.name==='posttrain.console.bind'&&c.input.action==='invoke'&&c.input.tool==='posttrain_cloud_execute')),false,'UI selection never submits an evaluation')
    await page.evaluate(()=>window.openProgress());await page.locator('.pt-state').waitFor()
    assert.equal(await page.getByRole('navigation',{name:'后训练功能分区'}).count(),0,'The right panel only tracks progress')
    assert.equal(await page.locator('html').evaluate(el=>el.scrollWidth>el.clientWidth),false)
    const queryCount = await page.evaluate(()=>window.queries.length)
    await page.evaluate(()=>window.dispose()); await page.waitForTimeout(2200)
    assert.equal(await page.evaluate(()=>window.queries.length), queryCount)
    assert.equal(await page.evaluate(()=>window.panelRegistered()), false)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    results.push({ theme, width, sidebarEntries: 1, rightPanels: 1, panelRemovedOnDispose: true, independentConsole:true,rightProgressOnly:true,consoleSessionIndependent:true,stableIndependentConsole:true, taskSections:4, noToolPicker:true, advancedCollapsed:true, localFileSelection:true, modelAndEvalDraftsRetained:true, noTaskSubmission:true, uiToProgressSync:true, conversationToFormSync:true, conflictPreservesInput:true, iframe: false, fullHeight: true, detailAndFocusPreserved: true, scrollPreserved: true, crossSessionLateResponseDiscarded: true, cleanupStoppedPolling: true, externalRequests: 0, errors: 0 })
    await page.close()
  }
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify({ output, results }))
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)) }
