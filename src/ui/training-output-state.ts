import {useEffect,useRef,useState} from 'react'
import {collectTrainingOutputs,type OutputCache} from './training-result-link.js'
import type {Row} from './visual-model.js'

export function useTrainingOutputs(workspaceId:string,projectId:string,rows:Row[],read:(name:string,args:Row)=>Promise<Row>,refresh:number){
 const scope=JSON.stringify([workspaceId,projectId]),source=useRef(read);source.current=read
 const cache=useRef<{scope:string;values:OutputCache;refresh:number}>({scope,values:new Map(),refresh})
 if(cache.current.scope!==scope)cache.current={scope,values:new Map(),refresh}
 const [snapshot,setSnapshot]=useState<{scope:string;rows:Row[]}>({scope,rows:[]}),[retry,setRetry]=useState(0)
 const jobs=JSON.stringify(rows.filter(r=>r.kind==='training'&&['succeeded','completed'].includes(r.phase)&&r.remoteId&&!r.outputModelId).map(r=>[r.remoteId,r.phase,r.name,r.datasetName]))
 useEffect(()=>{
  if(!projectId||!rows.length)return
  let live=true,timer:ReturnType<typeof setTimeout>|undefined
  const current=cache.current,valid=()=>live&&cache.current===current
  if(current.refresh!==refresh){for(const entry of current.values.values())entry.retryAt=0;current.refresh=refresh}
  const qualified=rows.filter(r=>r.kind==='training'&&['succeeded','completed'].includes(r.phase)&&r.remoteId&&!r.outputModelId)
  setSnapshot(previous=>({scope,rows:[...(previous.scope===scope?previous.rows:[]),...qualified.filter(r=>!(previous.scope===scope?previous.rows:[]).some(p=>p.remoteId===r.remoteId)).map(r=>({...r,origin:'platform',outputState:'loading'}))]}))
  void collectTrainingOutputs(qualified,projectId,(name,args)=>source.current(name,args),current.values,valid,row=>{
   setSnapshot(previous=>({scope,rows:[row,...(previous.scope===scope?previous.rows:[]).filter(r=>r.remoteId!==row.remoteId)]}))
  }).finally(()=>{if(valid()&&qualified.some(r=>!current.values.get(r.remoteId)?.output))timer=setTimeout(()=>setRetry(n=>n+1),30000)})
  return()=>{live=false;clearTimeout(timer)}
 },[scope,jobs,refresh,retry])
 return snapshot.scope===scope?snapshot.rows:[]
}
