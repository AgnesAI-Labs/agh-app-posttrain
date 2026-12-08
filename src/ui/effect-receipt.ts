import type {ClientContext} from '@agnes/web-client'

type Request={service:string;input:Record<string,unknown>;operationId:string}
type Options={valid():boolean;onWait(state:string):void;delay?():Promise<void>}

/** Reading an operation does not consume an approval. Wait for the native decision to end before
 * retrying the exact effect; repeated effects while pending would reopen the Host review dialog. */
export async function waitEffectReceipt(ctx:Pick<ClientContext,'agnes'|'profile'>,request:Request,receipt:any,options:Options){
 const resumed=new Set<string>()
 while(options.valid()&&['approval-required','running'].includes(receipt?.state)){
  options.onWait(receipt.state)
  await (options.delay?.()??new Promise<void>(resolve=>setTimeout(resolve,1000)))
  if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
  if(receipt.state==='running'){
   receipt=await ctx.profile.services.readOperation(request.service,request.operationId)
   continue
  }
  const decisionId=receipt.decision?.id
  if(typeof decisionId!=='string'||!decisionId||resumed.has(decisionId))throw Error('UI_APPROVAL_STATE_UNAVAILABLE')
  let decisions:any
  try{decisions=(await ctx.agnes.call<{decisions:unknown[]}>('_agnes/v1/profile.decisions.list',{})).decisions}catch{throw Error('UI_APPROVAL_STATE_UNAVAILABLE')}
  if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
  if(!Array.isArray(decisions))throw Error('UI_APPROVAL_STATE_UNAVAILABLE')
  if(decisions.some((decision:any)=>decision?.handle?.id===decisionId))continue
  // The native list is bounded at 1000. Absence in a potentially truncated list proves nothing.
  if(decisions.length>=1000)throw Error('UI_APPROVAL_STATE_UNAVAILABLE')
  resumed.add(decisionId)
  // Absence is only a wake-up hint. The Host still validates the actual answer, revision and authority.
  receipt=await ctx.profile.services.effect(request.service,request.input,{operationId:request.operationId})
 }
 if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
 return receipt
}
