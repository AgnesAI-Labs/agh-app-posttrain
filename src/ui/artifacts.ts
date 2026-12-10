import {createElement as h,useEffect,useState} from 'react'
import {Facts} from './facts.js'
export function Artifacts({projectId,jobId,phase,query,onAction,t}:any){
 const [value,setValue]=useState<any>(),[error,setError]=useState('')
 async function read(page=1){try{const r=await query('list_training_artifacts',{projectId,jobId,page});setValue(r);setError('')}catch{setError('产物目录读取失败，请重试。')}}
 useEffect(()=>{let live=true;if(['succeeded','completed'].includes(phase)&&jobId)query('list_training_artifacts',{projectId,jobId,page:1}).then((r:any)=>{if(live)setValue(r)}).catch(()=>{if(live)setError('产物目录读取失败，请重试。')});return()=>{live=false}},[projectId,jobId,phase])
 return !['succeeded','completed'].includes(phase)?null:h('section',{className:'pt-task-card'},h('h3',null,t('训练产物')),h('button',{type:'button',className:'pt-task-btn',onClick:()=>void read()},t('刷新产物')),error?h('p',{role:'alert'},t(error)):null,...(value?.items??[]).map((r:any,i:number)=>h('article',{key:r.artifactId??r.id??i},h(Facts,{value:r,t}),h('button',{type:'button',className:'pt-task-btn',onClick:()=>onAction('artifact-download',{request:{operation:'artifact-download',projectId,jobId,artifactId:r.artifactId??r.artifact_id??r.id}})},t('下载产物')))),value?.next_page?h('button',{type:'button',className:'pt-task-btn',onClick:()=>void read(value.next_page)},t('下一页')):null)
}
