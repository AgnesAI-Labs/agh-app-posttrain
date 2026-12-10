import {consoleActor} from '../operations/console.js'
import { randomUUID, createHash } from 'node:crypto'
import type { ServiceContext, ServiceDef, OwnedStore } from '@agnes/extension-api'
import type { ToolDef } from '@agnes/plugin-runtime'
import { Value } from '@sinclair/typebox/value'
import { toolsFor } from '../queries/project.js'
import { invokeOperation, type OperationContext } from '../operations/context.js'
import { saveDraft, getTask, hashValue } from '../operations/workspace.js'
import { requireConsole } from '../operations/console.js'
import { keyFor } from '../planning/state.js'
import { putFile, fileBytes, deleteFile } from '../operations/files.js'
export type UiRuntime = { assist?:import('../assist/coordinator.js').AssistCoordinator; uiStore: OwnedStore; training?: {get(scope:string,id:string):any}; cloud?:{get(scope:string,id:string):any} }
type Ticket = { agentAssist?:boolean; id: string; operationId: string; actor: string; scope: string; session?: ServiceContext['session']; workspaceId?: string; tool: string; args: Record<string, any>; taskId: string; expectedRevision: number; action: 'save' | 'invoke'; expiresAt: number; state: 'bound' | 'running' | 'done' | 'unknown'; result?: any }
export const actorKey = (c: ServiceContext) => hashValue([c.actor.id, c.actor.org])
const id = { type: 'string', pattern: '^[a-f0-9-]{36}$' }
const jsonObject = { type: 'object', maxProperties: 32, additionalProperties: true }
const outputSchema = { type: 'object' }
const policy = (approved: boolean) => ({ isDestructive: approved, isOpenWorld: approved, replay: 'idempotent' as const, requiresApproval: approved ? 'always' as const : 'never' as const, approvalScopes: [] })
const ticketKey = (value: string) => `ui-ticket:${value}`
const ingestKey = (scope: string, fileId: string) => `ui-ingest:${hashValue(scope)}:${fileId}`
function session(c: ServiceContext) {
  if (!c.session || c.session.lane !== 'main' || c.source !== 'client-web' || c.actor.role === 'agent') throw Error('UI_SESSION_REQUIRED')
  return c.session
}
function domain(c:ServiceContext,input:any){
  if(input.workspaceId){const row=requireConsole(c,input.workspaceId);return {scope:row.scope,session:undefined,workspaceId:row.id}}
  const bound=session(c);return {scope:keyFor({store:c.store,session:bound}),session:bound}
}
function ticket(store: OwnedStore, value: string, c: ServiceContext) {
  const t = store.get(ticketKey(value)) as Ticket | undefined
  if (!t || t.actor !== actorKey(c) || t.expiresAt < Date.now()) throw Error('UI_TICKET_EXPIRED_OR_DENIED')
  if(t.workspaceId&&requireConsole(c,t.workspaceId).scope!==t.scope)throw Error('CONSOLE_ACCESS_DENIED')
  return t
}
function prune(store:OwnedStore){
  let cursor:string|undefined;const expired:{key:string,value:any}[]=[]
  do{const page=store.scan({prefix:'ui-',limit:128,...(cursor?{cursor}:{})});for(const row of page.rows){const v=row.value as any;if(v&&typeof v==='object'&&v.expiresAt<Date.now()&&!['running','unknown'].includes(v.state))expired.push({key:row.key,value:v})}cursor=page.nextCursor}while(cursor)
  store.transaction(()=>{for(const {key,value:v} of expired){if(key.startsWith('ui-ingest:'))for(let n=0;n<v.parts;n++)store.delete(`${key}:${n}`);if(key.startsWith('ui-file-owner:'))deleteFile(store,v.scope,v.path);store.delete(key)}})
}
const clean=(value:any)=>JSON.parse(JSON.stringify(value))
const supported = (t: ToolDef) => !['posttrain_framework_status','posttrain_task_route','posttrain_mcp_setup_plan','posttrain_workbench'].includes(t.name)
export function uiServices(getRuntime: () => Promise<UiRuntime>, tools: ToolDef[], contextFor: (ticket: Ticket, c: ServiceContext) => OperationContext) {
  const lookup = (name: string) => { const t = tools.find(t => t.name === name && supported(t)); if (!t) throw Error('UI_ACTION_UNAVAILABLE'); return t }
  const local: ServiceDef = {
    name: 'posttrain.ui.local', scope: 'profile', kind: 'effect', effectPolicy: policy(false),
    inputSchema: { type: 'object', required: ['ticketId'], properties: { ticketId: id }, additionalProperties: false }, outputSchema, timeoutMs: 30000, maxResultBytes: 1048576,
    async handler(input, c) { try{return await dispatch((input as any).ticketId, c, false)}catch(error){const message=error instanceof Error?error.message:'';if(/^[A-Z][A-Z0-9_]{1,100}$/.test(message))return {isError:true,error:message};throw error} },
  }
  const execute: ServiceDef = {
    name: 'posttrain.ui.execute', scope: 'profile', kind: 'effect', effectPolicy: policy(true), inputSchema: local.inputSchema, outputSchema, timeoutMs: 30000, maxResultBytes: 1048576,
    async prepare(input, c) {
      const runtime = await getRuntime(), t = ticket(runtime.uiStore, (input as any).ticketId, c), tool = lookup(t.tool)
      if (t.action !== 'invoke' || tool.meta.requiresApproval !== 'always') throw Error('UI_EFFECT_REFUSED')
      const state = validateDraft(t, c)
      let frozen: any
      if(t.args.runId){
        const record=t.tool.startsWith('posttrain_cloud_')?runtime.cloud?.get(t.scope,t.args.runId):t.tool.startsWith('posttrain_training_')||t.tool.startsWith('posttrain_upload_')?runtime.training?.get(t.scope,t.args.runId):undefined
        if(record){if(record.digest!==t.args.specDigest)throw Error('UI_SPEC_CHANGED');frozen=record.spec??{...record.input,cases:record.input?.cases?`固定 ${record.input.cases.length} 条用例`:undefined}}
        else if(t.tool==='posttrain_eval_import'){const record=c.store?.get(`eval-benchmark:${t.scope}:${t.args.runId}`) as any;if(!record||record.digest!==t.args.specDigest)throw Error('UI_SPEC_CHANGED');frozen={name:record.name,caseCount:record.caseCount,sourceSha256:record.sourceSha256,snapshotDigest:record.snapshotDigest}}
      }
      return clean({ input, resourceRevision: state, presentation: { title: '后训练操作确认', task: t.tool, arguments: t.args,agentAssist:t.agentAssist===true, frozenRequest:frozen??null, taskId: t.taskId, note: '仅执行本次固定请求；不自动继续训练、部署或评测。' } })
    },
    async handler(input, c) {
      if (!c.admission?.approval || c.admission.prepared.resourceRevision !== validateDraft(ticket((await getRuntime()).uiStore, (input as any).ticketId, c), c)) throw Error('NATIVE_APPROVAL_OR_REVISION_REQUIRED')
      return dispatch((input as any).ticketId, c, true)
    },
  }
  function validateDraft(t: Ticket, c: ServiceContext) {
    if (!c.store) throw Error('UI_STORE_REQUIRED')
    const current = getTask(c.store, t.scope, t.taskId)
    if ((current?.revision ?? 0) !== t.expectedRevision) throw Error('UI_REVISION_CONFLICT')
    return hashValue([t.taskId, t.expectedRevision, current?.args ?? null, t.tool, t.args,t.agentAssist??false, c.store.get(t.scope)])
  }
  async function dispatch(ticketId: string, c: ServiceContext, approved: boolean): Promise<any> {
    const runtime = await getRuntime(), t = ticket(runtime.uiStore, ticketId, c), tool = lookup(t.tool)
    if (!c.admission || c.admission.operationId !== t.operationId) throw Error('UI_NATIVE_ADMISSION_REQUIRED')
    if (t.state === 'done') return t.result
    if (t.state !== 'bound') throw Error('UI_OUTCOME_UNKNOWN_RECONCILE_ORIGINAL_RECORD')
    if (t.action === 'invoke' && (tool.meta.requiresApproval === 'always') !== approved || t.action === 'save' && approved) throw Error('UI_EFFECT_REFUSED')
    validateDraft(t, c)
    const operation = contextFor(t, c)
    // UI-picked bytes stay in the authenticated actor and operation scope. Never redirect them across chat/workbench scopes.
    const localPath=t.args.path??t.args.request?.path
    if (typeof localPath === 'string' && localPath.startsWith('posttrain-file://')) {
      const sharedOwnerKey=`ui-shared-file-owner:${hashValue([t.scope,localPath])}`
      const shared=fileBytes(operation.store!,t.scope,localPath)
      if(!shared||operation.store!.get(sharedOwnerKey)!==t.actor){
        const bytes = fileBytes(runtime.uiStore, t.scope, localPath)
        const owner = runtime.uiStore.get(`ui-file-owner:${hashValue([t.scope,localPath])}`)
        if (!bytes || (typeof owner==='string'?owner:(owner as any)?.actor) !== t.actor) throw Error('UI_FILE_NOT_READY')
        putFile(operation.store!, t.scope, localPath, bytes, false);operation.store!.set(sharedOwnerKey,t.actor)
      }
    }
    if(t.agentAssist&&['posttrain_training_submit','posttrain_cloud_execute'].includes(t.tool)){
      const record=t.tool==='posttrain_training_submit'?runtime.training?.get(t.scope,t.args.runId):runtime.cloud?.get(t.scope,t.args.runId)
      const kind=t.tool==='posttrain_training_submit'?'training':record?.input?.operation
      if(['training','deployment','evaluation'].includes(kind))runtime.assist?.prepareRequest({owner:consoleActor(c),scope:t.scope,workspaceId:t.workspaceId!,taskId:t.taskId,runId:t.args.runId,kind})
    }
    if(t.agentAssist&&runtime.assist)operation.onAccepted=()=>{
      const record=t.tool==='posttrain_training_submit'?runtime.training?.get(t.scope,t.args.runId):t.tool==='posttrain_cloud_execute'?runtime.cloud?.get(t.scope,t.args.runId):undefined
      if(record?.remoteId){try{runtime.assist!.request({owner:consoleActor(c),scope:t.scope,workspaceId:t.workspaceId!,taskId:t.taskId,runId:t.args.runId,kind:t.tool==='posttrain_training_submit'?'training':record.input.operation})}catch{/* The durable intent recovers assistance; never turn accepted cloud work into a failed submission. */}}
    }
    t.state = 'running'; runtime.uiStore.set(ticketKey(t.id), clean(t))
    try {
      const result = t.action === 'save' ? { task: saveDraft(operation, { taskId: t.taskId, expectedRevision: t.expectedRevision, tool: t.tool, args: t.args }), planRevision:(operation.store!.get(t.scope) as any)?.revision??null }
        : await invokeOperation(tool, t.args, operation)
      c.signal.throwIfAborted()
      let assistance:any
      if(t.agentAssist&&t.action==='invoke'&&!('isError' in result&&result.isError)){
        try{const record=t.tool==='posttrain_training_submit'?runtime.training?.get(t.scope,t.args.runId):t.tool==='posttrain_cloud_execute'?runtime.cloud?.get(t.scope,t.args.runId):undefined
          if(record&&record.remoteId&&(t.tool==='posttrain_training_submit'||['deployment','evaluation'].includes(record.input?.operation))){
            if(!runtime.assist)throw Error('ASSIST_UNAVAILABLE')
            assistance=runtime.assist.request({owner:consoleActor(c),scope:t.scope,workspaceId:t.workspaceId!,taskId:t.taskId,runId:t.args.runId,kind:t.tool==='posttrain_training_submit'?'training':record.input.operation})
          }
        }catch{assistance={state:'connection-failed',error:'ASSIST_UNAVAILABLE'}}
      }
      // Receipts store only compact identities, not report contents or dataset bytes.
      t.result = { completed: true, ...(t.action === 'save' ? result : { result,...(assistance?{assistance}:{}) }) }
      t.state = 'done'
      if (Buffer.byteLength(JSON.stringify(t)) <= 60000) runtime.uiStore.set(ticketKey(t.id), clean(t))
      else { t.result = { completed: true, readLatestState: true }; runtime.uiStore.set(ticketKey(t.id), clean(t)) }
      return t.action === 'save' ? result : { result,...(assistance?{assistance}:{}) }
    } catch (error) { t.state = 'unknown'; runtime.uiStore.set(ticketKey(t.id), clean(t)); throw error }
  }
  const definitions = [
    { name: 'posttrain.ui.catalog', scope: 'session', kind: 'query', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, outputSchema, timeoutMs: 3000, maxResultBytes: 262144,
      async handler(_input, c) { session(c); return JSON.parse(JSON.stringify({ queries: [...toolsFor('research'),...toolsFor('ops')], tools: tools.filter(supported).map(t => ({ name: t.name, schema: t.parameters, approval: t.meta.requiresApproval === 'always' })) })) },
    },
    { name: 'posttrain.ui.bind', scope: 'session', kind: 'effect', effectPolicy: policy(false),
      inputSchema: { type: 'object', required: ['operationId','taskId','expectedRevision','tool','args','action'], properties: { operationId: id, taskId: id, expectedRevision: { type: 'integer', minimum: 0 }, tool: { type: 'string', maxLength: 128 }, args: jsonObject, workspaceFile:{type:'boolean'},agentAssist:{type:'boolean'},action: { enum: ['save','invoke'] } }, additionalProperties: false }, outputSchema, timeoutMs: 10000, maxResultBytes: 4096,
      async handler(raw, c) {
        const input = clean(raw) as any, bound = domain(c,input), tool = lookup(input.tool), runtime = await getRuntime();prune(runtime.uiStore)
        if (Buffer.byteLength(JSON.stringify(input.args)) > 40000 || input.action === 'invoke' && !Value.Check(tool.parameters, input.args)) throw Error('UI_INPUT_INVALID')
        if (input.action === 'save') {
          const loosen=(s:any):any=>{if(!s||typeof s!=='object')return s;if(Array.isArray(s))return s.map(loosen);const copy={...s};delete copy.required;for(const key of Object.keys(copy))if(copy[key]&&typeof copy[key]==='object')copy[key]=loosen(copy[key]);return copy};if(!Value.Check(loosen(tool.parameters),input.args))throw Error('UI_DRAFT_INVALID')
        }
        const fileArgs=input.args
        if(input.action==='invoke'&&['posttrain_upload_prepare','posttrain_eval_prepare'].includes(tool.name)&&typeof fileArgs.path==='string'&&!fileArgs.path.startsWith('posttrain-file://')){
          if(!bound.session&&!input.workspaceFile)throw Error('CONSOLE_PICK_FILE_REQUIRED')
          const files=c.sessionFiles??c.fs, stat=await files.stat(fileArgs.path)
          if(stat.kind!=='file'||stat.size<1||stat.size>512*1024*1024)throw Error('UI_FILE_TOO_LARGE')
          // Larger workspace files stay on the Host filesystem and are hashed/read in bounded chunks by the upload owner.
          if(stat.size<=2097152){
          const bytes=await files.read(fileArgs.path,{offset:0,limit:stat.size+1});if(bytes.length!==stat.size)throw Error('UI_FILE_CHANGED')
          const name=fileArgs.path.replace(/\\/g,'/').split('/').at(-1)!, path=`posttrain-file://${randomUUID()}/${name}`
          const scope=bound.scope;putFile(runtime.uiStore,scope,path,bytes,false);runtime.uiStore.set(`ui-file-owner:${hashValue([scope,path])}`,{actor:actorKey(c),scope,path,expiresAt:Date.now()+1800000});fileArgs.path=path
          }
        }
        const t: Ticket = { id: randomUUID(), operationId: input.operationId, taskId: input.taskId, expectedRevision: input.expectedRevision, tool: tool.name, args: input.args, action: input.action,
          session: bound.session, workspaceId:bound.workspaceId, scope:bound.scope, actor: actorKey(c),agentAssist:input.agentAssist===true, expiresAt: Date.now() + 15 * 60_000, state: 'bound' }
        runtime.uiStore.set(ticketKey(t.id), clean(t))
        return { ticketId: t.id, operationId: t.operationId, service: input.action === 'invoke' && tool.meta.requiresApproval === 'always' ? execute.name : local.name }
      },
    },
    { name: 'posttrain.ui.ingest', scope: 'session', kind: 'effect', effectPolicy: policy(false),
      inputSchema: { type: 'object', required: ['fileId','name','size','sha256','offset','data'], properties: { fileId: id, name: { type: 'string', minLength: 1, maxLength: 180 }, size: { type: 'integer', minimum: 1, maximum: 2097152 }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, offset: { type: 'integer', minimum: 0 }, data: { type: 'string', maxLength: 350000 } }, additionalProperties: false }, outputSchema, timeoutMs: 10000, maxResultBytes: 4096,
      async handler(raw, c) {
        const input = raw as any, bound = domain(c,input), scope = bound.scope, runtime = await getRuntime(), store = runtime.uiStore;prune(store)
        if(input.name.includes('/')||input.name.includes(String.fromCharCode(92))||[...input.name].some((c:any)=>c.charCodeAt(0)<32))throw Error('UI_FILE_NAME_INVALID')
        const bytes = Buffer.from(input.data, 'base64')
        if (bytes.toString('base64') !== input.data || bytes.length < 1 || bytes.length > 256 * 1024 || input.offset + bytes.length > input.size) throw Error('UI_CHUNK_INVALID')
        const key = ingestKey(scope, input.fileId), previous = store.get(key) as any
        if (previous && (previous.actor !== actorKey(c) || previous.name !== input.name || previous.size !== input.size || previous.sha256 !== input.sha256)) throw Error('UI_FILE_CHANGED')
        if(!previous){let reserved=0,count=0,cursor:string|undefined;do{const page=store.scan({prefix:'ui-ingest:',limit:128,...(cursor?{cursor}:{})});for(const row of page.rows){const value=row.value as any;if(value&&typeof value==='object'&&'size' in value){reserved+=value.size;count++}}cursor=page.nextCursor}while(cursor);if(count>=8||reserved+input.size>4*1024*1024)throw Error('UI_LOCAL_STORAGE_FULL')}
        const meta = previous ?? { actor: actorKey(c), name: input.name, size: input.size, sha256: input.sha256, received: 0, parts: 0, expiresAt: Date.now() + 1800000 }
        if (meta.expiresAt < Date.now() || input.offset !== meta.received) throw Error('UI_FILE_OFFSET_CONFLICT')
        // Split below OwnedStore's 64 KiB value limit; no unbounded in-memory collection of files.
        store.transaction(() => {
          for (let offset = 0; offset < bytes.length; offset += 24000) store.set(`${key}:${meta.parts++}`, bytes.subarray(offset, offset + 24000).toString('base64'))
          meta.received += bytes.length; store.set(key, meta)
        })
        const path = `posttrain-file://${input.fileId}/${input.name}`
        if (meta.received === meta.size) {
          const full = Buffer.concat(Array.from({length:meta.parts}, (_, n) => Buffer.from(String(store.get(`${key}:${n}`)), 'base64')))
          if (createHash('sha256').update(full).digest('hex') !== meta.sha256) throw Error('UI_FILE_DIGEST_MISMATCH')
          putFile(store, scope, path, full, false); store.set(`ui-file-owner:${hashValue([scope,path])}`, {actor:meta.actor,scope,path,expiresAt:Date.now()+1800000})
          store.transaction(() => { for (let n=0;n<meta.parts;n++) store.delete(`${key}:${n}`); meta.parts=0; meta.ready=true; store.set(key,meta) })
        }
        return { path: meta.ready ? path : null, received: meta.received, total: meta.size, localOnly: true }
      },
    }, local, execute,
  ] as ServiceDef[]
  const standalone=definitions.filter(s=>['posttrain.ui.catalog','posttrain.ui.bind','posttrain.ui.ingest'].includes(s.name)).map(service=>({
    ...service,name:service.name.replace('posttrain.ui.','posttrain.console.'),scope:'profile' as const,
    inputSchema:service.kind==='query'?service.inputSchema:{...service.inputSchema,required:[...(service.inputSchema as any).required,'workspaceId'],properties:{...(service.inputSchema as any).properties,workspaceId:id}},
    async handler(input:any,c:ServiceContext){
      if(service.kind==='query'){if(c.source!=='client-web'||c.actor.role==='agent')throw Error('CONSOLE_ACCESS_DENIED');return clean({queries:[...toolsFor('research'),...toolsFor('ops')],tools:tools.filter(supported).map(t=>({name:t.name,schema:t.parameters,approval:t.meta.requiresApproval==='always'}))})}
      if(!c.admission)throw Error('CONSOLE_ADMISSION_REQUIRED')
      return service.handler(input,c)
    }
  })) as ServiceDef[]
  return [...definitions,...standalone].map(service=>{
    if(!service.name.endsWith('.bind')&&!service.name.endsWith('.ingest'))return service
    const handler=service.handler
    return {...service,async handler(input:any,c:ServiceContext){try{return await handler(input,c)}catch(error){const message=error instanceof Error?error.message:'';if(/^[A-Z][A-Z0-9_]{1,100}$/.test(message))return {error:message};throw error}}}
  })
}
export function pendingUi(store:OwnedStore,scope:string,c:ServiceContext){const result:any[]=[];let cursor:string|undefined;do{const page=store.scan({prefix:'ui-ticket:',limit:128,...(cursor?{cursor}:{})});for(const row of page.rows){const t=row.value as unknown as Ticket;if(t.scope===scope&&t.actor===actorKey(c)&&t.action==='invoke'&&['bound','running','unknown'].includes(t.state)&&t.expiresAt>Date.now())result.push({ticketId:t.id,operationId:t.operationId,taskId:t.taskId,tool:t.tool,state:t.state,expiresAt:t.expiresAt})}cursor=page.nextCursor}while(cursor);return result.slice(-16)}

