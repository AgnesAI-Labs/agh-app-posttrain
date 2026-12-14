import {createElement as h,useEffect,useRef,useState} from 'react'
import {Facts} from './facts.js'
export function Artifacts({projectId,jobId,phase,query,onAction,t}:any){
 const [value,setValue]=useState<any>(),[error,setError]=useState(''),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false)
 const epoch=useRef(0),readRef=useRef(query);readRef.current=query
 async function read(page=1){const id=++epoch.current;setBusy(true);try{const r=await readRef.current('list_training_artifacts',{projectId,jobId,page});if(id===epoch.current){setValue(r);setError('')}}catch{if(id===epoch.current)setError('产物目录读取失败，请重试。')}finally{if(id===epoch.current)setBusy(false)}}
 useEffect(()=>{setValue(undefined);setError('');setBusy(false);if(expanded&&['succeeded','completed'].includes(phase)&&jobId)void read();return()=>{epoch.current++}},[projectId,jobId,phase,expanded])
 return !['succeeded','completed'].includes(phase)?null:h('details',{className:'pt-task-card',open:expanded,onToggle:(event:any)=>setExpanded(event.currentTarget.open)},h('summary',null,t('训练产物')),expanded?h('div',null,h('button',{type:'button',className:'pt-task-btn',disabled:busy,onClick:()=>void read()},t('刷新产物')),busy?h('p',{role:'status'},t('正在读取…')):null,error?h('p',{role:'alert'},t(error)):null,...(value?.items??[]).map((r:any,i:number)=>h('article',{key:r.artifactId??r.id??i},h(Facts,{value:r,t}),h('button',{type:'button',className:'pt-task-btn',onClick:()=>onAction('artifact-download',{request:{operation:'artifact-download',projectId,jobId,artifactId:r.artifactId??r.artifact_id??r.id}})},t('下载产物')))),value?.next_page?h('button',{type:'button',className:'pt-task-btn',disabled:busy,onClick:()=>void read(value.next_page)},t('下一页')):null):null)
}
