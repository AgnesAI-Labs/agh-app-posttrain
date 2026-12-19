import type { ServiceContext, ServiceDef } from '@agnes/extension-api'
import type { ToolDef } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import { isRequestError } from '../training/http.js'
import { LOGIN_REQUIRED, type LoginSession, type Session } from './session.js'
type Runtime = () => Promise<{ auth: LoginSession }>
function scoped<C extends Pick<ServiceContext,'store'|'signal'>>(context:C, session:Session) {
  return {...context, store:context.store && session.scoped(context.store),
    signal:AbortSignal.any([context.signal,session.controller.signal])}
}
const epochSchema = {type:'string',pattern:'^[a-f0-9-]{36}$'}
const fencedInput = (schema: any,tool=false) => ({...schema,properties:{...schema.properties,loginEpoch:tool?Type.String({pattern:epochSchema.pattern}):epochSchema},required:[...(schema.required??[]),'loginEpoch']})
const unbind = (input:any,epoch:string) => {
  if(input?.loginEpoch!==epoch)throw Error('POSTTRAIN_LOGIN_CHANGED')
  const {loginEpoch:_epoch,...args}=input
  return args
}
/** Login epochs are freshness fences, never authority. Host admission and real login remain mandatory. */
export function loginTool<T extends ToolDef>(tool: T, runtime: Runtime): T {
  const outward=tool.meta?.requiresApproval==='always'
  return {...tool,
    ...(outward?{parameters:fencedInput(tool.parameters,true),description:tool.description+' Read posttrain_framework_status.login.epoch immediately before requesting approval and include it as loginEpoch. A previous login cannot authorize this request.'}:{}),
    async execute(input: any, c: any) {
      const rt=await runtime(),auth=rt.auth
      try { return await auth.request(s=>{return tool.execute(outward?unbind(input,s.epoch):input,scoped(c,s))}) }
      catch (error) {
        c.signal.throwIfAborted()
        if (!isRequestError(error)) throw error
        if (error.code === 'POSTTRAIN_LOGIN_REQUIRED' && !auth.status().authenticated) {
          return { isError: true, structured: { code: error.code, instruction: LOGIN_REQUIRED }, content: [{ type: 'text', text: LOGIN_REQUIRED }] }
        }
        // Report bounded read errors to the conversation without forwarding upstream bodies.
        if (tool.name !== 'posttrain_project_read') throw error
        const code = error.code === 'POSTTRAIN_LOGIN_REQUIRED' ? 'MCP_QUERY_FAILED' : error.code
        const failure = { code, ...(error.status === undefined ? {} : { status: error.status }),
          login: { authenticated: auth.status().authenticated } }
        return { isError: true, structured: failure, content: [{ type: 'text', text: JSON.stringify(failure) }] }
      }
    },
  } as T
}
export function loginService(service: ServiceDef, runtime: Runtime): ServiceDef {
  const profileEffect=service.kind==='effect'&&service.scope==='profile'
  const sessionEffect=service.kind==='effect'&&service.scope==='session'
  return {...service,
    // Session effects have journal admission but no ProfileService prepared context.
    // Their immutable native input therefore carries the observed login epoch instead.
    ...(sessionEffect?{inputSchema:fencedInput(service.inputSchema)}:{}),
    ...(profileEffect?{async prepare(input: any,c: any) {
      const auth=(await runtime()).auth
      return auth.request(async s=>{
        const prepared=service.prepare?await service.prepare(input,scoped(c,s)):{input,presentation:{title:'后训练工作台操作'},resourceRevision:undefined}
        return {...prepared,resourceRevision:JSON.stringify([s.epoch,prepared.resourceRevision??null])}
      })
    }}:{}),
    async handler(input,c) {
      const auth=(await runtime()).auth
      return auth.request(async s=>{
        if(profileEffect) {
          let binding:any
          try{binding=JSON.parse(c.admission!.prepared.resourceRevision!)}catch{throw Error('POSTTRAIN_LOGIN_CHANGED')}
          if(binding[0]!==s.epoch)throw Error('POSTTRAIN_LOGIN_CHANGED')
          c={...c,admission:{...c.admission!,prepared:{...c.admission!.prepared,resourceRevision:binding[1]??undefined}}}
        }
        return service.handler(sessionEffect?unbind(input,s.epoch):input,scoped(c,s))
      })
    },
  }
}
