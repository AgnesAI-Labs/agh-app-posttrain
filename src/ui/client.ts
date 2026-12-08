import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { homeNavigation, type ClientContext } from '@agnes/web-client'
import { followWorkbench, followConsole, type Snapshot } from './follow.js'
import consoleCss from './console.css'
import { VisualPanel } from './visual.js'
import { renderers } from './renderer.js'

/** The native panel owns these DOM controls; preserve reader state across new backend snapshots. */
export function mountNativeWorkbench(mount: HTMLElement, view: NonNullable<Snapshot['view']>, api: { readTheme(): 'light' | 'dark'; readLocale(): 'en' | 'zh-CN' }) {
  let dispose: (() => void) | undefined
  const update = (next: NonNullable<Snapshot['view']>) => {
    const scroll = mount.scrollTop
    const opened = new Set([...mount.querySelectorAll<HTMLDetailsElement>('details[open][data-key]')].map(el => el.dataset.key))
    const focused = mount.contains(mount.ownerDocument.activeElement) ? mount.ownerDocument.activeElement?.closest<HTMLElement>('details[data-key]')?.dataset.key : undefined
    dispose?.()
    dispose = renderers['@agh/posttrain-plugin/workbench@1'](mount, next, api)
    for (const details of mount.querySelectorAll<HTMLDetailsElement>('details[data-key]')) {
      if (opened.has(details.dataset.key)) details.open = true
      if (focused === details.dataset.key) details.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true })
    }
    mount.scrollTop = scroll
  }
  update(view)
  return { update, dispose() { dispose?.(); dispose = undefined } }
}

function View({ view, theme, locale }: { view: NonNullable<Snapshot['view']>; theme: 'light' | 'dark'; locale: 'en' | 'zh-CN' }) {
  const mount = useRef<HTMLDivElement>(null), controller = useRef<ReturnType<typeof mountNativeWorkbench>>()
  useEffect(() => {
    if (!mount.current) return
    controller.current = mountNativeWorkbench(mount.current, view, { readTheme: () => theme, readLocale: () => locale })
    return () => { controller.current?.dispose(); controller.current = undefined }
    // Snapshot updates use update() below rather than recreating the panel.
  }, [theme, locale])
  useEffect(() => { controller.current?.update(view) }, [view])
  return h('div', { ref: mount, className: 'pt-native-view', style: { overflow: 'auto', minHeight: 0, height: '100%', flex: 1 }, 'data-testid': 'posttrain-native-view' })
}

export function WorkbenchPanel({ ctx }: { ctx: ClientContext }) {
  const readiness = useSyncExternalStore(ctx.session.readiness.subscribe, ctx.session.readiness.getSnapshot)
  const binding = useSyncExternalStore(ctx.availability.subscribe, ctx.availability.getSnapshot)
  const theme = useSyncExternalStore(ctx.theme.subscribe, ctx.theme.getSnapshot)
  const language = useSyncExternalStore(ctx.locale.subscribe, ctx.locale.getSnapshot)
  const locale = language === 'zh-CN' ? 'zh-CN' : 'en', zh = locale === 'zh-CN'
  const selectedTask=useRef<string>(), followerRef=useRef<ReturnType<typeof followWorkbench>>()
  const [result, setResult] = useState<{ readiness: typeof readiness; binding: typeof binding; value: Snapshot | null; failed: boolean }>()
  useEffect(() => {
    const follower = followWorkbench({session:ctx.session,availability:ctx.availability,profile:ctx.profile,selectedTaskId:()=>selectedTask.current}, value => setResult(previous => {
      const same = previous?.readiness === readiness && previous.binding === binding
      if (!value) return { readiness, binding, value: same ? previous.value : null, failed: true }
      if (same && !previous.failed && previous.value?.revision === value.revision && previous.value.state === value.state) return previous
      return { readiness, binding, value, failed: false }
    }))
    followerRef.current=follower
    return () => {follower.stop();followerRef.current=undefined}
  }, [ctx, readiness, binding])
  if (binding?.availability !== 'active') return null
  const current = result?.readiness === readiness && result.binding === binding ? result : undefined
  let text: string | undefined
  if (readiness.status === 'no-session') text = zh ? '打开会话后可查看后训练进度。' : 'Open a conversation to view progress.'
  else if (readiness.status !== 'ready') text = zh ? '正在等待会话连接…' : 'Waiting for the conversation…'
  else if (!current) text = zh ? '正在读取执行记录…' : 'Reading workflow records…'
  else if (current.value?.state === 'empty') text = zh ? '在对话中开始后训练任务后，这里会显示执行进度。' : 'Start a post-training task in the conversation to see its progress.'
  else if (current.value?.state !== 'ready' || !current.value.view) text = zh ? '暂未获取到执行记录，将自动重试。' : 'Records are temporarily unavailable. Retrying automatically.'
  const view = !text && current?.value?.view
  function openConsole(){homeNavigation.open('posttrain-workbench')}
  return h('section',{'aria-label':zh?'后训练进度':'Post-training progress',style:{display:'flex',flexDirection:'column',height:'100%',minHeight:0}},
    h('div',{style:{display:'flex',justifyContent:'flex-end',padding:'8px 12px'}},h('button',{type:'button',className:'pt-console-open',onClick:()=>void openConsole()},zh?'在控制台打开':'Open in console')),
    text?h('p',{role:'status'},text):null,
    current?.failed&&view?h('p',{role:'status'},zh?'最新状态暂未读取，正在重试。':'Showing the last received state while retrying.'):null,
    view?h(View,{key:`${readiness.sessionId}:${readiness.epoch}`,view,theme,locale}):null)
}

export function ConsolePage({ctx}:{ctx:ClientContext;selection?:unknown}){
  const binding=useSyncExternalStore(ctx.availability.subscribe,ctx.availability.getSnapshot)
  const theme=useSyncExternalStore(ctx.theme.subscribe,ctx.theme.getSnapshot),language=useSyncExternalStore(ctx.locale.subscribe,ctx.locale.getSnapshot)
  const [spaceId,setSpaceId]=useState(''),[message,setMessage]=useState(''),[attempt,setAttempt]=useState(0),[received,setReceived]=useState<{id:string;binding:typeof binding;value:Snapshot|null}>()
  const selected=useRef<string>(),follower=useRef<ReturnType<typeof followConsole>>(),operation=useRef(crypto.randomUUID())
  const snapshot=received?.id===spaceId&&received.binding===binding?received.value:undefined
  useEffect(()=>{let live=true;setMessage('')
    const open=async()=>{
      try{let result:any=await ctx.profile.services.effect('posttrain.console.open',{}, {operationId:operation.current})
        while(live&&result?.state==='running'){await new Promise(resolve=>setTimeout(resolve,250));result=await ctx.profile.services.readOperation('posttrain.console.open',operation.current)}
        if(!live)return
        if(result?.state!=='completed'||!result.output?.workspace?.id)throw Error('CONSOLE_OPEN_UNAVAILABLE')
        setSpaceId(result.output.workspace.id)
      }catch{if(live)setMessage('工作台暂时无法连接，请重试。已有数据仍保留。')}
    }
    if(binding?.availability==='active')void open()
    return()=>{live=false}
  },[ctx,binding,attempt])
  useEffect(()=>{selected.current=undefined;setReceived(undefined)
    if(!spaceId)return
    const watch=followConsole({availability:ctx.availability,profile:ctx.profile},spaceId,()=>selected.current,value=>setReceived({id:spaceId,binding,value}));follower.current=watch
    return()=>{watch.stop();follower.current=undefined}
  },[ctx,binding,spaceId])
  if(binding?.availability!=='active')return null
  return h('section',{className:'pt-console','data-theme':theme,'aria-label':'后训练工作台'},
    h('header',{className:'pt-console-heading'},h('p',{className:'pt-console-breadcrumb'},'开发与训练 / 独立工作台'),h('div',null,h('div',null,h('h1',null,'后训练工作台'),h('p',null,'从数据准备到模型交付，在一个工作台完成。')),h('span',{className:'pt-console-live'},'独立工作空间'))),
    message?h('div',{className:'pt-console-status',role:'status'},h('strong',null,message),h('button',{type:'button',onClick:()=>{operation.current=crypto.randomUUID();setAttempt(n=>n+1)}},'重新连接')):!spaceId||!snapshot?h('div',{className:'pt-console-status',role:'status'},snapshot===null?'正在重新读取工作台数据…':'正在加载工作台…'):h('div',{className:'pt-console-content'},
      h(VisualPanel,{key:spaceId,ctx,workspaceId:spaceId,state:snapshot.controls,onSelect:(id:string)=>{selected.current=id;follower.current?.refresh()},refresh:()=>follower.current?.refresh()}),
      snapshot.view?h('details',{className:'pt-console-progress'},h('summary',null,'查看完整执行进度'),h('div',{style:{height:560}},h(View,{view:snapshot.view,theme,locale:language==='zh-CN'?'zh-CN':'en'}))):null))
}

export function apply(ctx: ClientContext) {
  ctx.effect(()=>{const sheet=new CSSStyleSheet();sheet.replaceSync(consoleCss);document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];return()=>{document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet)}})
  ctx.effect(() => ctx.locale.register('@agh/posttrain-plugin', { en: { 'posttrain.workbench.title': 'Post-training', 'posttrain.console.title':'Post-training workbench' }, 'zh-CN': { 'posttrain.workbench.title': '后训练', 'posttrain.console.title':'后训练工作台' } }))
  ctx.homeEntries.register({id:'posttrain-workbench',placement:'primary',icon:'route',titleKey:'posttrain.console.title',order:100,component:({context})=>h(ConsolePage,{ctx,selection:context.selection})})
  ctx.workbenchPanels.register({
    id: 'posttrain-workbench', edge: 'right', icon: 'route', titleKey: 'posttrain.workbench.title', order: -30,
    visibility: 'contextual', when: context => Boolean((context.data as { session?: { id?: string } } | undefined)?.session?.id),
    component: () => h(WorkbenchPanel, { ctx }),
  })
}
