import {createElement as h,useEffect,useRef,useState} from 'react'
import {Icon} from '@agnes/web-ui'
import {modelReadyTime} from './model-identity.js'
import type {Row} from './visual-model.js'
import type {Copy} from './messages.js'

/** Presentation only: selection always returns the original immutable catalog ID. */
export function ModelPicker({id,value,selectedShortId,options,disabled,onChange,t,emptyLabel}:{id:string;value?:string;selectedShortId?:string;options:Row[];disabled:boolean;onChange(value?:string):void;t:Copy;emptyLabel?:string}){
 const [open,setOpen]=useState(false),[search,setSearch]=useState(''),[active,setActive]=useState(0)
 const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null)
 const selected=options.find(o=>o.value===value),matches=options.filter(o=>`${o.model.name??''} ${o.value} ${o.model.training?.datasetName??''} ${o.model.training?.remoteId??''} ${t(o.model.source)}`.toLowerCase().includes(search.trim().toLowerCase())),available=matches.filter(o=>!o.disabled),listId=id+'-options'
 const close=(focus=false)=>{setOpen(false);if(focus)trigger.current?.focus()}
 const choose=(option:Row)=>{if(disabled||option.disabled)return;onChange(option.value);close(true)}
 useEffect(()=>{if(open){input.current?.focus();const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))close()};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside)}},[open])
 useEffect(()=>{setActive(0)},[search])
 useEffect(()=>{close()},[value,disabled])
 useEffect(()=>{if(open&&available[active])document.getElementById(listId+'-'+available[active].value)?.scrollIntoView({block:'nearest'})},[active,open,search])
 const meta=(option:Row)=>h('span',{className:'pt-model-picker-meta'},h('code',null,option.model.shortId),h('span',null,modelReadyTime(option.model,t)),h('span',{className:'pt-model-origin'},t(option.model.source)),option.model.training?.remoteId?h('span',null,t('来源任务 · {id}',{id:option.model.training.remoteId.slice(0,8)})):null)
 const show=()=>{setSearch('');setActive(0);setOpen(true)}
 return h('div',{className:'pt-model-picker',ref:root,onBlur:(e:any)=>{if(!e.currentTarget.contains(e.relatedTarget))close()},onKeyDown:(e:any)=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close(true)}}},
  h('button',{id,ref:trigger,type:'button',role:'combobox','aria-haspopup':'listbox','aria-expanded':open,'aria-controls':open?listId:undefined,'data-selected-id':value??'',disabled,className:'pt-model-picker-trigger',onClick:()=>open?close():show(),onKeyDown:(e:any)=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();show()}}},h('span',null,h('strong',null,selected?.model.name??(value?t('已选 · {value}',{value:selectedShortId??value}):t(options.length?'选择要部署的模型版本':emptyLabel??'暂无可选项，请刷新或先准备资产'))),selected?meta(selected):null),h(Icon,{name:'chevron-down',size:16})),
  open?h('div',{className:'pt-model-picker-panel'},h('div',{className:'pt-model-picker-search'},h(Icon,{name:'search',size:16}),h('input',{ref:input,type:'search',role:'combobox','aria-label':t('搜索模型版本'),'aria-expanded':true,'aria-controls':listId,'aria-autocomplete':'list','aria-activedescendant':available[active]?listId+'-'+available[active].value:undefined,placeholder:t('搜索名称、版本 ID 或训练数据'),value:search,onChange:(e:any)=>setSearch(e.target.value),onKeyDown:(e:any)=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();setActive(index=>(index+(e.key==='ArrowDown'?1:-1)+available.length)%Math.max(1,available.length))}else if(e.key==='Enter'){e.preventDefault();if(available[active])choose(available[active])}}})),
   h('div',{className:'pt-model-picker-count',role:'status'},t('找到 {count} 个版本',{count:matches.length}),value?h('button',{type:'button',className:'pt-task-link',onClick:()=>{onChange(undefined);close(true)}},t('清除选择')):null),
   h('div',{id:listId,role:'listbox','aria-label':t('可部署的模型版本'),className:'pt-model-picker-list'},...matches.map(option=>h('button',{key:option.value,id:listId+'-'+option.value,type:'button',role:'option',tabIndex:-1,'aria-label':`${option.model.name??''} · ${option.value}`,'aria-selected':option.value===value,'aria-disabled':!!option.disabled,'data-model-id':option.value,className:'pt-model-picker-option'+(available[active]?.value===option.value?' is-active':''),onMouseMove:()=>{const index=available.indexOf(option);if(index>=0)setActive(index)},onClick:()=>choose(option)},h('span',null,h('strong',null,option.model.name??option.value),meta(option)),option.value===value?h(Icon,{name:'check',size:16}):null))),matches.length?null:h('p',{className:'pt-model-picker-empty',role:'status'},t('没有匹配的版本，请换个名称或 ID。'))):null)
}
