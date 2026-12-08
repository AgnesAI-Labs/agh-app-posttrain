import { createHash, randomUUID } from 'node:crypto'
import type { OwnedStore, ServiceContext, ServiceDef } from '@agnes/extension-api'
import { workspaceTasks } from './workspace.js'
import { bindingKey, keyFor } from '../planning/state.js'

/** These are plugin domain workspaces, not Host sessions or filesystem workspaces. */
export type ConsoleWorkspace = { id: string; scope: string; owner: string; title: string; createdAt: string; sourceSessionId?: string }
export const consoleActor = (c: Pick<ServiceContext,'actor'>) => createHash('sha256').update(JSON.stringify([c.actor.id,c.actor.org])).digest('hex')
const prefix = 'console-space:'
export function requireConsole(c: ServiceContext, workspaceId: string): ConsoleWorkspace {
  if (c.source !== 'client-web' || c.actor.role === 'agent' || !c.store) throw Error('CONSOLE_ACCESS_DENIED')
  const row=c.store.get(prefix+workspaceId) as ConsoleWorkspace|undefined
  if (!row || row.owner!==consoleActor(c)) throw Error('CONSOLE_ACCESS_DENIED')
  return row
}
export function consoleSpaces(c: ServiceContext): ConsoleWorkspace[] {
  if(c.source!=='client-web'||c.actor.role==='agent'||!c.store)throw Error('CONSOLE_ACCESS_DENIED')
  const rows:ConsoleWorkspace[]=[];let cursor:string|undefined
  do {const page=c.store.scan({prefix,limit:128,...(cursor?{cursor}:{})});for(const row of page.rows){const value=row.value as ConsoleWorkspace;if(value.owner===consoleActor(c))rows.push(value)}cursor=page.nextCursor}while(cursor)
  return rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,64)
}
function register(c:ServiceContext,scope:string,title:string,sourceSessionId?:string){
  const all=consoleSpaces(c), existing=all.find(row=>row.scope===scope)
  if(existing)return existing
  if(all.length>=64)throw Error('CONSOLE_WORKSPACE_LIMIT')
  const row:ConsoleWorkspace={id:randomUUID(),scope,owner:consoleActor(c),title,createdAt:new Date().toISOString(),...(sourceSessionId?{sourceSessionId}:{})}
  c.store!.set(prefix+row.id,row);return row
}
const hasLocalRecords=(store:OwnedStore,scope:string)=>!!store.get(scope)||!!store.get(`console-scope-used:${scope}`)||workspaceTasks({store,operationScope:scope}).length>0
const outputSchema={type:'object'}, policy={isDestructive:false,isOpenWorld:false,replay:'idempotent' as const,requiresApproval:'never' as const,approvalScopes:[]}
export function consoleServices(hasRecords:(scope:string,store:OwnedStore)=>Promise<boolean>,getRuntime:()=>Promise<{uiStore:OwnedStore}>):ServiceDef[]{
  return [
    {name:'posttrain.console.list',scope:'profile',kind:'query',inputSchema:{type:'object',properties:{},additionalProperties:false},outputSchema,timeoutMs:5000,maxResultBytes:65536,
      async handler(_input,c){return {workspaces:consoleSpaces(c)}}},
    {name:'posttrain.console.open',scope:'profile',kind:'effect',effectPolicy:policy,inputSchema:{type:'object',properties:{},additionalProperties:false},outputSchema,timeoutMs:5000,maxResultBytes:4096,
      async handler(_input,c){
        if(!c.admission)throw Error('CONSOLE_ADMISSION_REQUIRED')
        consoleSpaces(c) // Enforce the authenticated actor before reading the default pointer.
        const workspace=c.store!.transaction(()=>{
          const key=`console-default:${consoleActor(c)}`,saved=c.store!.get(key)
          const bound=new Set<string>();let cursor:string|undefined
          do{const page=c.store!.scan({prefix:'console-binding:',limit:128,...(cursor?{cursor}:{})});for(const row of page.rows)bound.add(String((row.value as any).scope));cursor=page.nextCursor}while(cursor)
          const spaces=consoleSpaces(c).filter(row=>!row.sourceSessionId&&!bound.has(row.scope))
          const row=spaces.find(row=>row.id===saved)??spaces[0]??register(c,`plan:console:${randomUUID()}`,'后训练工作台')
          c.store!.set(key,row.id);return row
        })
        return {workspace}
      }},
    {name:'posttrain.console.create',scope:'profile',kind:'effect',effectPolicy:policy,inputSchema:{type:'object',required:['title'],properties:{title:{type:'string',minLength:1,maxLength:80}},additionalProperties:false},outputSchema,timeoutMs:5000,maxResultBytes:4096,
      async handler(input,c){if(!c.admission)throw Error('CONSOLE_ADMISSION_REQUIRED');const title=String((input as any).title).trim();if(!title)throw Error('CONSOLE_TITLE_REQUIRED');return {workspace:register(c,`plan:console:${randomUUID()}`,title)}}},
    // Session effects carry authenticated session identity but no profile store. Bind an opaque ticket first.
    {name:'posttrain.console.link',scope:'session',kind:'effect',effectPolicy:policy,inputSchema:{type:'object',properties:{workspaceId:{type:'string',pattern:'^[a-f0-9-]{36}$'}},additionalProperties:false},outputSchema,timeoutMs:10000,maxResultBytes:4096,
      async handler(input,c){
        if(!c.session||c.session.lane!=='main'||c.source!=='client-web'||c.actor.role==='agent')throw Error('UI_SESSION_REQUIRED')
        const ticket={id:randomUUID(),operationId:randomUUID(),actor:consoleActor(c),session:{key:c.session.key,lane:c.session.lane},workspaceId:(input as any).workspaceId??null,expiresAt:Date.now()+900000}
        const store=(await getRuntime()).uiStore;let cursor:string|undefined
        do{const page=store.scan({prefix:'console-link:',limit:128,...(cursor?{cursor}:{})});for(const row of page.rows)if((row.value as any).expiresAt<Date.now())store.delete(row.key);cursor=page.nextCursor}while(cursor)
        store.set(`console-link:${ticket.id}`,ticket)
        return {ticketId:ticket.id,operationId:ticket.operationId,service:'posttrain.console.connect'}
      }},
    {name:'posttrain.console.connect',scope:'profile',kind:'effect',effectPolicy:policy,inputSchema:{type:'object',required:['ticketId'],properties:{ticketId:{type:'string',pattern:'^[a-f0-9-]{36}$'}},additionalProperties:false},outputSchema,timeoutMs:10000,maxResultBytes:4096,
      async handler(input,c){
        const t=(await getRuntime()).uiStore.get(`console-link:${(input as any).ticketId}`) as any
        if(!t||t.actor!==consoleActor(c)||t.expiresAt<Date.now()||c.source!=='client-web'||c.actor.role==='agent'||!c.store||c.admission?.operationId!==t.operationId)throw Error('CONSOLE_LINK_DENIED')
        const current=keyFor({store:c.store,session:t.session})
        const requested=t.workspaceId?requireConsole(c,t.workspaceId):undefined
        if(requested&&requested.scope!==current&&(hasLocalRecords(c.store,current)||await hasRecords(current,c.store)))throw Error('CONSOLE_SESSION_HAS_RECORDS')
        const workspace=c.store.transaction(()=>{
          if(keyFor({store:c.store,session:t.session})!==current)throw Error('CONSOLE_ASSOCIATION_CHANGED')
          if(requested&&requested.scope!==current&&hasLocalRecords(c.store!,current))throw Error('CONSOLE_SESSION_HAS_RECORDS')
          const workspace=requested??register(c,current,'会话任务 · '+t.session.key.slice(0,8),t.session.key)
          c.store!.set(bindingKey(t.session.key,t.session.lane),{workspaceId:workspace.id,scope:workspace.scope})
          return workspace
        })
        return {workspace}
      }},
  ]
}
