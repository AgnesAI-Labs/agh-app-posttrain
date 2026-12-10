import type {ClientContext} from '@agnes/web-client'

type Request={service:string;input:Record<string,unknown>;operationId:string}
export type ApprovalChanges={take(decisionId:string):boolean;dispose():void}
type Options={valid():boolean;onWait(state:string):void;delay?():Promise<void>;approvalChanges?:ApprovalChanges}

/** The existing workbench broadcast is a wake-up hint, never proof of an answer or approval.
 * Subscribe before the initiating effect so a fast answer cannot race its returned receipt. */
export function observeApprovalChanges(target:EventTarget|undefined=typeof window==='undefined'?undefined:window):ApprovalChanges{
 let live=true
 const changed=new Set<string>()
 const receive=(event:Event)=>{
  const id=(event as CustomEvent<{decisionId?:unknown}>).detail?.decisionId
  if(!live||typeof id!=='string'||!id||id.length>512)return
  changed.delete(id);changed.add(id)
  if(changed.size>32)changed.delete(changed.values().next().value!)
 }
 target?.addEventListener('agnes:decisions-changed',receive)
 return {
  take(id){const found=live&&changed.has(id);changed.delete(id);return found},
  dispose(){if(!live)return;live=false;changed.clear();target?.removeEventListener('agnes:decisions-changed',receive)},
 }
}

/** Poll only the originating operation's scoped receipt. A matching settlement hint may reconcile
 * the exact original effect; the Host still checks the immutable request and native decision.
 * No hint, raw management SDK, new operation id, or unknown outcome can authorize a replay. */
export async function waitEffectReceipt(ctx:Pick<ClientContext,'profile'>,request:Request,receipt:any,options:Options){
 const changes=options.approvalChanges??observeApprovalChanges()
 let decisionId:string|undefined
 const checkDecision=(value:any)=>{
  const id=value.decision?.id
  if(typeof id!=='string'||!id||id.length>512||(decisionId!==undefined&&decisionId!==id))throw Error('UI_APPROVAL_STATE_UNAVAILABLE')
  decisionId=id
 }
 try{
  while(options.valid()&&['approval-required','running'].includes(receipt?.state)){
   if(receipt.state==='approval-required')checkDecision(receipt)
   options.onWait(receipt.state)
   await (options.delay?.()??new Promise<void>(resolve=>setTimeout(resolve,1000)))
   if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
   receipt=await ctx.profile.services.readOperation(request.service,request.operationId)
   if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
   if(receipt.state!=='approval-required')continue
   checkDecision(receipt)
   if(changes.take(decisionId!)){
    receipt=await ctx.profile.services.effect(request.service,request.input,{operationId:request.operationId})
    if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
   }
  }
  if(!options.valid())throw Error('CONSOLE_WORKSPACE_CHANGED')
  return receipt
 }finally{changes.dispose()}
}
