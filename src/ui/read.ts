import type { ServiceDef } from '@agnes/extension-api'
import { readWorkbench, type WorkbenchFacts } from '../workbench.js'
import { keyFor,read as readPlan } from '../planning/state.js'
import { evalRecords } from '../eval-benchmark.js'
import type { RunRecord } from '../training/contracts.js'
import { requireConsole } from '../operations/console.js'
import { pendingUi } from './actions.js'
import type { OwnedStore } from '@agnes/extension-api'
import { workspaceState, hashValue } from '../operations/workspace.js'
import type { CloudRecord } from '../cloud/contracts.js'

/** Profile-owned store, restricted to an authenticated session read requested by the native client. */
export function workbenchReadService(getRuntime: () => Promise<{ uiStore?:OwnedStore; training: { list(scope: string): RunRecord[] }; cloud: { list(scope: string): CloudRecord[] } }>, standalone=false): ServiceDef {
  return {
    name: standalone?'posttrain.console.read':'posttrain.workbench.read', scope: 'profile', kind: 'query',
    inputSchema: { type: 'object', required: [standalone?'workspaceId':'sessionId'], properties: { workspaceId:{type:'string',maxLength:128},sessionId: { type: 'string', minLength: 1, maxLength: 128 }, taskId: {type:'string',maxLength:128} }, additionalProperties: false },
    outputSchema: { type: 'object', required: ['state', 'revision', 'view'], additionalProperties: false,
      properties: { state: { enum: ['ready', 'empty', 'unavailable'] }, revision: { type: 'string' }, view: { type: ['object', 'null'] }, controls: {type:'object'} } },
    timeoutMs: 5000, maxResultBytes: 196608,
    async handler(input, context) {
      if (!context.store) throw Error('WORKBENCH_READ_UNAVAILABLE')
      const sessionId = (input as { sessionId: string }).sessionId, taskId=(input as {taskId?:string}).taskId
      const workspace=standalone?requireConsole(context,(input as any).workspaceId):undefined
      if(!standalone){if(!context.sessionAccess)throw Error('WORKBENCH_READ_UNAVAILABLE');await context.sessionAccess.requireRead(sessionId)}
      context.signal.throwIfAborted()
      const stateContext = { store: context.store, ...(workspace?{operationScope:workspace.scope}:{session:{key:sessionId,lane:'main'}}),workbenchTaskId:taskId }
      let pending:any[]=[]
      const facts: WorkbenchFacts = { benchmarks: evalRecords(stateContext) }
      try {
        const runtime = await getRuntime(), scope = keyFor(stateContext)
        if(runtime.uiStore)pending=pendingUi(runtime.uiStore,scope,context)
        facts.executions = runtime.training.list(scope); facts.cloud = runtime.cloud.list(scope)
      } catch { context.signal.throwIfAborted() }
      context.signal.throwIfAborted()
      const controls = workspaceState(stateContext),plan=readPlan(stateContext)
      const planSummary=plan?{revision:plan.revision,phase:plan.phase,args:{action:'update',...plan.request,projectId:plan.projectId,modelId:plan.modelId,datasetId:plan.datasetId,...(plan.recipeId?{recipeId:plan.recipeId}:{}),trainingOptions:plan.trainingOptions??{}},blockers:plan.blockers.slice(0,8),projects:plan.projects.slice(0,40),models:plan.models.slice(0,40),datasets:plan.datasets.slice(0,40)}:null
      const catalogs: any[] = []; let cursor: string | undefined
      do { const page=context.store.scan({prefix:`ui-catalog:${hashValue(keyFor(stateContext))}:`,limit:128,...(cursor?{cursor}:{})}); catalogs.push(...page.rows.map(r=>r.value));cursor=page.nextCursor } while(cursor)
      const result=readWorkbench(stateContext, facts)
      const refs={training:(facts.executions??[]).map(r=>({runId:r.id,phase:r.phase,kind:r.kind,specDigest:r.digest,name:r.kind==='training'?r.spec.modelName:r.spec.name,projectId:r.spec.projectId,platformDefaults:r.kind==='training'?!Object.keys(r.spec.trainingOptions??{}).length:true})).slice(-64),cloud:(facts.cloud??[]).map(r=>({runId:r.id,phase:r.phase,operation:r.input.operation,projectId:r.input.projectId,modelVersionId:r.modelVersionId,name:r.input.name??r.input.operation,specDigest:r.digest,completedCases:r.observation?.completedCases,totalCases:r.observation?.totalCases})).slice(-64),benchmarks:(facts.benchmarks??[]).map(r=>({runId:r.id,phase:r.phase,name:r.name,caseCount:r.caseCount,specDigest:r.digest})).slice(-64)}
      for(const task of [...controls.tasks,...(controls.selectedTask?[controls.selectedTask]:[])]){if(task.run){const current=[...refs.training,...refs.cloud,...refs.benchmarks].find(ref=>ref.runId===task.run?.runId);if(current)task.run={...task.run,phase:current.phase}}}
      const available:any[]=[];let budget=Math.max(0,185000-Buffer.byteLength(JSON.stringify({...result,controls:{...controls,plan:planSummary,refs,pending}}))); for(const entry of catalogs.sort((a,b)=>String(b.observedAt).localeCompare(String(a.observedAt)))){const size=Buffer.byteLength(JSON.stringify(entry));if(size<=budget){available.push(entry);budget-=size}if(available.length>=10)break}
      return JSON.parse(JSON.stringify({...result,revision:hashValue([result.revision,controls.revision,controls.selectedTask?.id,refs,available,pending]),controls:{...controls,plan:planSummary,catalogs:available,refs,pending,...(workspace?{workspaceId:workspace.id}:{})}}))
    },
  }
}
