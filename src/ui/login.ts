import { useCopy } from './locale.js'
import { PosttrainBrandIcon } from './brand-icon.js'
import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon, type IconName } from '@agnes/web-ui'
import type { ClientContext } from '@agnes/web-client'
import {createLoginMonitor,type LoginStatus} from './login-state.js'
export type {LoginStatus} from './login-state.js'
const monitors=new WeakMap<ClientContext,ReturnType<typeof createLoginMonitor>>()
export function useLogin(ctx:ClientContext){
 let monitor=monitors.get(ctx)
 if(!monitor){monitor=createLoginMonitor(()=>ctx.profile.services.query('posttrain.auth.status',{}));monitors.set(ctx,monitor)}
 const snapshot=useSyncExternalStore(monitor.subscribe,monitor.getSnapshot)
 return {...snapshot,refresh:monitor.refresh}
}
export function ConnectionNotice({ctx,refresh}:{ctx:ClientContext;refresh():void}){
 const t=useCopy(ctx)
 return h('div',{className:'pt-connection-notice',role:'status'},h('span',null,t('与后训练服务的连接暂时中断，正在自动重连。当前配置已保留，恢复前暂停提交。')),h('button',{type:'button',className:'pt-task-btn',onClick:refresh},t('重试连接')))
}
const base64=(data:ArrayBuffer|Uint8Array)=>btoa(String.fromCharCode(...new Uint8Array(data instanceof Uint8Array?data.buffer:data)))
export async function sealToken(token:string,challenge:{challengeId:string;publicKey:string}) {
  const publicKey=await crypto.subtle.importKey('spki',Uint8Array.from(atob(challenge.publicKey),c=>c.charCodeAt(0)),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt'])
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt'])
  const raw=await crypto.subtle.exportKey('raw',key),iv=crypto.getRandomValues(new Uint8Array(12))
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(challenge.challengeId)},key,new TextEncoder().encode(token))
  const wrapped=await crypto.subtle.encrypt({name:'RSA-OAEP'},publicKey,raw)
  return {challengeId:challenge.challengeId,key:base64(wrapped),iv:base64(iv),data:base64(data)}
}
export async function loginEffect(ctx:ClientContext,name:string,input:Record<string,any>){
  const id=crypto.randomUUID();let result:any=await ctx.profile.services.effect(name,input,{operationId:id})
  // Only read the native receipt while pending. Never resubmit the login or its one-use challenge.
  while(result?.state==='running'){await new Promise(resolve=>setTimeout(resolve,250));result=await ctx.profile.services.readOperation(name,id)}
  if(result?.state!=='completed')throw Error('LOGIN_UNAVAILABLE')
  return result.output
}
const reasons:Record<string,string>={LOGIN_ACCOUNT_MISMATCH:'此工作空间已绑定另一个平台账户，请使用同一账户的 Token。',LOGIN_FORM_EXPIRED:'登录请求已过期，请重试。',LOGIN_TOKEN_INVALID:'Token 格式不正确，请重新填写。'}
const features: {icon:IconName;title:string;detail:string}[]=[
  {icon:'file',title:'数据准备',detail:'训练数据与评测题集'},
  {icon:'bot',title:'模型训练',detail:'从配置到实时进度'},
  {icon:'monitor',title:'推理部署',detail:'让模型成为可用服务'},
  {icon:'activity',title:'模型评测',detail:'用结果衡量每次改进'},
]
export function LoginPage({ctx,status,refresh,failed}:{ctx:ClientContext;status?:LoginStatus;refresh:()=>void;failed:boolean}) {
  const t=useCopy(ctx)
  const [token,setToken]=useState(''),[visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const live=useRef(true),stage=useRef<HTMLElement>(null)
  useEffect(()=>{
    live.current=true;let visible=true
    const update=()=>stage.current?.setAttribute('data-paused',document.hidden||!visible?'true':'false')
    const observer=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(([entry])=>{visible=!!entry?.isIntersecting;update()})
    if(stage.current)observer?.observe(stage.current)
    document.addEventListener('visibilitychange',update);update()
    return()=>{live.current=false;observer?.disconnect();document.removeEventListener('visibilitychange',update)}
  },[])
  async function submit(event:any){event.preventDefault();if(busy||!token.trim())return;setBusy(true);setError('')
    let plain=token.trim();setToken('');setVisible(false)
    try{const challenge=await ctx.profile.services.query('posttrain.auth.challenge',{}) as any
      const sealed=await sealToken(plain,challenge);plain=''
      const result=await loginEffect(ctx,'posttrain.auth.login',{sealed})
      if(!result?.authenticated)throw Error(result?.code??'LOGIN_VERIFICATION_FAILED')
      if(live.current)refresh()
    }catch(e){if(live.current)setError(reasons[(e as Error).message]??'登录未完成，请检查 Token 和网络后重试。')}
    finally{plain='';if(live.current)setBusy(false)}
  }
  const disabled=busy||!status||failed
  return h('main',{className:'pt-login',ref:stage,lang:ctx.locale.getSnapshot()},
    h('header',{className:'pt-login-brand'},h('div',null,h('span',{className:'pt-login-logo'},h(PosttrainBrandIcon,{size:20})),h('span',null,'AGH',h('span',{className:'pt-login-brand-divider'}),h('span',{className:'pt-login-brand-name'},t('后训练工作台')))),h('span',{className:'pt-login-access'},h(Icon,{name:'shield-check',size:16}),'TOKEN ACCESS')),
    h('div',{className:'pt-login-layout'},
      h('section',{className:'pt-login-story','aria-label':t('工作台能力')},
        h('div',{className:'pt-login-badge'},h(Icon,{name:'sparkles',size:16}),t('为模型的下一步而准备')),
        h('h1',null,t('让模型能力，'),h('br'),h('span',{className:'pt-login-gradient'},t('更进一步。'))),
        h('p',{className:'pt-login-story-copy'},t('从数据准备到模型交付，'),h('br'),t('把每一次尝试，变成可见的进步。')),
        h('div',{className:'pt-login-features'},...features.map((feature,i)=>h('div',{key:feature.title,className:'pt-login-feature',style:{'--pt-order':i} as any},h('span',null,h(Icon,{name:feature.icon,size:20})),h('div',null,h('strong',null,t(feature.title)),h('p',null,t(feature.detail)))))),
        h('p',{className:'pt-login-story-note'},t('按需开始，独立完成每一项任务。'))),
      h('section',{className:'pt-login-card','aria-labelledby':'pt-login-title'},
        h('div',{className:'pt-login-card-icon'},h(Icon,{name:'key-round',size:20})),
        h('p',{className:'pt-login-eyebrow'},'YOUR NEXT CHAPTER'),
        h('h2',{id:'pt-login-title'},t(failed&&!status?'正在连接后训练服务':'登录后训练工作台')),h('p',{className:'pt-login-intro'},t(failed&&!status?'AGH 与插件服务的连接暂不可用，正在自动重试，无需反复输入 Token。':'使用你的 AGH Token 连接工作空间。')),
        failed?h('p',{className:'pt-login-error',role:'alert'},t('暂时无法连接插件服务。'),h('button',{type:'button',onClick:refresh},t('重试'))):null,
        failed&&!status?null:h('form',{className:'pt-login-form',onSubmit:submit},h('label',{htmlFor:'posttrain-login-token'},t('访问 Token')),
          h('div',{className:'pt-login-token'},h(Icon,{name:'lock-keyhole',size:18}),h('input',{id:'posttrain-login-token',type:visible?'text':'password',value:token,autoComplete:'off',autoCapitalize:'none',spellCheck:false,maxLength:16384,placeholder:t('填写你的 AGH Token'),disabled,onChange:(e:any)=>setToken(e.target.value)}),
            h('button',{type:'button','aria-label':visible?t('隐藏 Token'):t('显示 Token'),title:visible?t('隐藏 Token'):t('显示 Token'),'aria-pressed':visible,disabled,onClick:()=>setVisible(v=>!v)},h(Icon,{name:visible?'eye-off':'eye',size:18}))),
          error?h('p',{className:'pt-login-error',role:'alert'},t(error)):status?.message?h('p',{className:'pt-login-notice',role:'status'},t(status.message)):null,
          h('button',{type:'submit',className:'pt-login-submit',disabled:disabled||!token.trim()},h('span',null,busy?t('正在验证连接…'):t('登录工作台')),h(Icon,{name:busy?'loader-circle':'arrow-right',size:18,className:busy?'pt-login-spinner':undefined}))),
        h('div',{className:'pt-login-privacy'},h(Icon,{name:'shield-check',size:18}),h('div',null,h('strong',null,t('仅本次服务运行有效')),h('p',null,t('Token 仅保存在服务内存中，重启后需重新登录。')))),
        h('p',{className:'pt-login-footnote'},t('登录后即可上传数据、训练、部署和评测。'),h('br'),t('训练与评测仍需单独确认。')))),
    h('footer',{className:'pt-login-footer'},h('span',null,'AGNES HARNESS'),h('span',null,t('让每次迭代，都有迹可循。'))))
}
export function Logout({ctx,refresh}:{ctx:ClientContext;refresh:()=>void}){
  const t=useCopy(ctx)
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  return h('div',{className:'pt-login-account'},error?h('span',{role:'alert'},t(error)):null,h('span',null,t('已登录')),h('button',{type:'button',disabled:busy,onClick:async()=>{setBusy(true);try{const result=await loginEffect(ctx,'posttrain.auth.logout',{});if(result?.code)setError(reasons[result.code]??'退出未完成');refresh()}catch{setError('退出未完成，请重试。')}finally{setBusy(false)}}},busy?t('正在退出…'):t('退出登录')))
}
