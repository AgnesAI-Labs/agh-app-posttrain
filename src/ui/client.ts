import { serviceReply, type Row } from './view-data.js'
import { useReadScope } from './effect-scope.js'
import { Loading } from './loading.js'
import loadingCss from './loading.css'
import { sameBinding } from './binding.js'
import { followAssistanceLaunches } from './assist.js'
import { useCopy } from './locale.js'
import { catalog } from './messages.js'
import { createElement as h, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { PosttrainBrandIcon, brandIconCss } from './brand-icon.js'
import { homeNavigation, type ClientContext } from '@agnes/web-client'
import { followWorkbench, followConsole, type Snapshot } from './follow.js'
import consoleCss from './console.css'
import { drawTide } from './login-tide.js'
import workspaceCss from './workspace.css'
import selectCss from './select.css'
import { LoginPage, Logout, useLogin, ConnectionNotice } from './login.js'
import { parseTaskTarget, type TaskTarget } from '../task-target.js'
import { TaskCenter } from './task-center.js'
import { renderers } from './renderer.js'

/** The native panel owns these DOM controls; preserve reader state across new backend snapshots. */
export function mountNativeWorkbench(
  mount: HTMLElement,
  view: NonNullable<Snapshot['view']>,
  api: { readTheme(): 'light' | 'dark'; readLocale(): 'en' | 'zh-CN' },
) {
  let dispose: (() => void) | undefined
  const update = (next: NonNullable<Snapshot['view']>) => {
    const scroll = mount.scrollTop
    const opened = new Set(
      [...mount.querySelectorAll<HTMLDetailsElement>('details[open][data-key]')].map((el) => el.dataset.key),
    )
    const focused = mount.contains(mount.ownerDocument.activeElement)
      ? mount.ownerDocument.activeElement?.closest<HTMLElement>('details[data-key]')?.dataset.key
      : undefined
    dispose?.()
    dispose = renderers['@agh/posttrain-plugin/workbench@1'](mount, next, api)
    for (const details of mount.querySelectorAll<HTMLDetailsElement>('details[data-key]')) {
      if (opened.has(details.dataset.key)) details.open = true
      if (focused === details.dataset.key)
        details.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true })
    }
    mount.scrollTop = scroll
  }
  update(view)
  return {
    update,
    dispose() {
      dispose?.()
      dispose = undefined
    },
  }
}

function View({
  view,
  theme,
  locale,
}: {
  view: NonNullable<Snapshot['view']>
  theme: 'light' | 'dark'
  locale: 'en' | 'zh-CN'
}) {
  const display = useRef({ theme, locale })
  const initialView = useRef(view)
  const mount = useRef<HTMLDivElement>(null),
    controller = useRef<ReturnType<typeof mountNativeWorkbench>>()
  useEffect(() => {
    if (!mount.current) return
    controller.current = mountNativeWorkbench(mount.current, initialView.current, {
      readTheme: () => display.current.theme,
      readLocale: () => display.current.locale,
    })
    return () => {
      controller.current?.dispose()
      controller.current = undefined
    }
    // Snapshot updates use update() below rather than recreating the panel.
  }, [])
  useEffect(() => {
    display.current = { theme, locale }
    controller.current?.update(view)
  }, [view, theme, locale])
  return h('div', {
    ref: mount,
    className: 'pt-native-view',
    style: { overflow: 'auto', minHeight: 0, height: '100%', flex: 1 },
    'data-testid': 'posttrain-native-view',
  })
}

function ProgressContent({ ctx }: { ctx: ClientContext }) {
  const t = useCopy(ctx)
  const readiness = useSyncExternalStore(ctx.session.readiness.subscribe, ctx.session.readiness.getSnapshot)
  const binding = useBinding(ctx)
  const theme = useSyncExternalStore(ctx.theme.subscribe, ctx.theme.getSnapshot)
  const language = useSyncExternalStore(ctx.locale.subscribe, ctx.locale.getSnapshot)
  const locale = language === 'zh-CN' ? 'zh-CN' : 'en',
    zh = locale === 'zh-CN'
  const selectedTask = useRef<string>(),
    followerRef = useRef<ReturnType<typeof followWorkbench>>()
  const [result, setResult] = useState<{
    readiness: typeof readiness
    binding: typeof binding
    value: Snapshot | null
    failed: boolean
  }>()
  useEffect(() => {
    const follower = followWorkbench(
      {
        session: ctx.session,
        availability: ctx.availability,
        profile: ctx.profile,
        selectedTaskId: () => selectedTask.current,
      },
      (value) =>
        setResult((previous) => {
          const same = previous?.readiness === readiness && previous.binding === binding
          if (!value) return { readiness, binding, value: same ? previous.value : null, failed: true }
          if (
            same &&
            !previous.failed &&
            previous.value?.revision === value.revision &&
            previous.value.state === value.state
          )
            return previous
          return { readiness, binding, value, failed: false }
        }),
    )
    followerRef.current = follower
    return () => {
      follower.stop()
      followerRef.current = undefined
    }
  }, [ctx, readiness, binding])
  if (binding?.availability !== 'active') return null
  const current = result?.readiness === readiness && result.binding === binding ? result : undefined
  let text: string | undefined
  if (readiness.status === 'no-session')
    text = zh ? t('打开会话后可查看后训练进度。') : 'Open a conversation to view progress.'
  else if (readiness.status !== 'ready') text = zh ? t('正在等待会话连接…') : 'Waiting for the conversation…'
  else if (!current) text = zh ? t('正在读取执行记录…') : 'Reading workflow records…'
  else if (current.value?.state === 'empty')
    text = zh
      ? t('在对话中开始后训练任务后，这里会显示执行进度。')
      : 'Start a post-training task in the conversation to see its progress.'
  else if (current.value?.state !== 'ready' || !current.value.view)
    text = zh
      ? t('暂未获取到执行记录，将自动重试。')
      : 'Records are temporarily unavailable. Retrying automatically.'
  const view = !text && current?.value?.view
  function openConsole() {
    homeNavigation.open('posttrain-workbench')
  }
  return h(
    'section',
    {
      'aria-label': zh ? t('后训练进度') : 'Post-training progress',
      style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 },
    },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'flex-end', padding: '8px 12px' } },
      h(
        'button',
        { type: 'button', className: 'pt-console-open', onClick: () => void openConsole() },
        zh ? t('打开独立工作台') : 'Open workbench',
      ),
    ),
    text
      ? !current && readiness.status === 'ready'
        ? h(Loading, { t, label: text })
        : h('p', { role: 'status' }, text)
      : null,
    current?.failed && view
      ? h(
          'p',
          { role: 'status' },
          zh ? t('最新状态暂未读取，正在重试。') : 'Showing the last received state while retrying.',
        )
      : null,
    view ? h(View, { key: `${readiness.sessionId}:${readiness.epoch}`, view, theme, locale }) : null,
  )
}

function ConsoleContent({
  ctx,
  loginEpoch,
  defaultWorkspaceId,
  target,
}: {
  ctx: ClientContext
  target?: TaskTarget | null
  loginEpoch: string
  defaultWorkspaceId?: string
}) {
  const t = useCopy(ctx)
  const binding = useBinding(ctx)
  const theme = useSyncExternalStore(ctx.theme.subscribe, ctx.theme.getSnapshot),
    language = useSyncExternalStore(ctx.locale.subscribe, ctx.locale.getSnapshot)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const [spaceId, setSpaceId] = useState(''),
    [message, setMessage] = useState(''),
    [attempt, setAttempt] = useState(0),
    [received, setReceived] = useState<{
      id: string
      binding: typeof binding
      target: typeof target
      value: Snapshot | null
    }>()
  const selected = useRef<string>(),
    follower = useRef<ReturnType<typeof followConsole>>(),
    operation = useRef(crypto.randomUUID())
  const snapshot =
    received?.id === spaceId && received.binding === binding && received.target === target
      ? received.value
      : undefined
  // Start project lookup alongside the first workspace snapshot. Never share a
  // result with another login, activation, destination or later refresh.
  const initialProjects = useMemo(() => {
    if (
      !spaceId ||
      !loginEpoch ||
      target === null ||
      target?.kind === 'training' ||
      binding?.availability !== 'active'
    )
      return
    let value: Promise<Row | undefined> | undefined
    return {
      start(valid: () => boolean) {
        const load = async () => {
          const result = serviceReply(
            await ctx.profile.services.query('posttrain.console.lookup', {
              workspaceId: spaceId,
              loginEpoch,
              query: 'list_projects',
              args: {},
              ...(target ? { target } : {}),
              sentAtMs: Date.now(),
            }),
          ).result
          if (valid() && !result?.isError) return result?.structured
        }
        value = load().catch(() => undefined)
      },
      take() {
        const current = value
        value = undefined
        return current
      },
    }
  }, [ctx, spaceId, loginEpoch, target, binding])
  useEffect(() => {
    let live = true
    initialProjects?.start(
      () => live && mounted.current && sameBinding(binding, ctx.availability.getSnapshot()),
    )
    return () => {
      live = false
    }
  }, [initialProjects, ctx, binding])
  // Use only this login's initial hint. Reconnects and explicit retries resolve the workspace again.
  const initialSpace = useRef({ id: defaultWorkspaceId, binding })
  const opening = useReadScope(JSON.stringify([loginEpoch, attempt]))
  useEffect(() => {
    const operationId = operation.current
    let live = true
    setMessage('')
    setSpaceId('')
    const valid = () => live && opening.active && mounted.current
    const open = async () => {
      try {
        let result = serviceReply(
          await ctx.profile.services.effect('posttrain.console.open', {}, { operationId }),
        )
        while (valid() && result?.state === 'running') {
          await new Promise((resolve) => setTimeout(resolve, 250))
          if (!valid()) return
          result = serviceReply(
            await ctx.profile.services.readOperation('posttrain.console.open', operationId),
          )
        }
        if (!valid()) return
        if (result?.state !== 'completed' || !result.output?.workspace?.id)
          throw Error('CONSOLE_OPEN_UNAVAILABLE')
        setSpaceId(result.output.workspace.id)
      } catch {
        if (valid()) setMessage('工作台暂时无法连接，请重试。已有数据仍保留。')
      }
    }
    if (binding?.availability === 'active') {
      const initial = initialSpace.current
      if (initial.id && initial.binding === binding && !attempt) setSpaceId(initial.id)
      else void open()
    }
    return () => {
      live = false
    }
  }, [ctx, binding, opening, attempt])
  useEffect(() => {
    selected.current = undefined
    setReceived(undefined)
    if (!spaceId) return
    const watch = followConsole(
      {
        availability: ctx.availability,
        profile: ctx.profile,
        target: initialProjects ? (target ?? undefined) : undefined,
      },
      spaceId,
      () => selected.current,
      (value) => setReceived({ id: spaceId, binding, target, value }),
      (value) =>
        target && initialProjects && value && !selected.current && !value.controls?.pending?.length
          ? 12000
          : 2000,
    )
    follower.current = watch
    return () => {
      watch.stop()
      follower.current = undefined
    }
  }, [ctx, binding, spaceId, initialProjects, target])
  if (binding?.availability !== 'active') return null
  const heading = (projectControls?: React.ReactNode) =>
    h(
      'header',
      { className: 'pt-console-heading' },
      h(HeadingTide),
      h(
        'div',
        { className: 'pt-console-heading-inner' },
        h(
          'div',
          { className: 'pt-console-heading-title' },
          h('span', { className: 'pt-console-mark' }, h(PosttrainBrandIcon, { size: 24 })),
          h(
            'div',
            null,
            h('p', { className: 'pt-console-breadcrumb' }, 'AGH / POST-TRAINING'),
            h('h1', null, t('后训练工作台')),
          ),
        ),
        projectControls,
        h(Logout, { ctx }),
      ),
    )
  return h(
    'section',
    {
      className: 'pt-console pt-workbench',
      'data-theme': theme,
      lang: language,
      'aria-label': t('后训练工作台'),
    },
    message || !spaceId || !snapshot ? heading() : null,
    message
      ? h(
          'div',
          { className: 'pt-console-status', role: 'status' },
          h('strong', null, t(message)),
          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                operation.current = crypto.randomUUID()
                setAttempt((n) => n + 1)
              },
            },
            t('重新连接'),
          ),
        )
      : !spaceId || !snapshot
        ? h(Loading, {
            t,
            shape: 'brand',
            label: t(snapshot === null ? '正在重新读取工作台数据…' : '正在加载工作台…'),
          })
        : h(
            'div',
            { className: 'pt-console-content' },
            h(TaskCenter, {
              heading,
              key: JSON.stringify([spaceId, target]),
              target,
              initialDirectory: initialProjects?.take,
              ctx,
              workspaceId: spaceId,
              state: snapshot.controls,
              onSelect: (id: string) => {
                selected.current = id
                follower.current?.refresh()
              },
              refresh: () => follower.current?.refresh(),
            }),
          ),
  )
}

// Paint the shared wave once. An idle workbench needs no canvas render loop.
function HeadingTide() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (canvas && context) drawTide(context, canvas.width, canvas.height, 0)
  }, [])
  return h('canvas', { ref, width: 2200, height: 640, className: 'pt-heading-tide', 'aria-hidden': true })
}

export function ConsolePage({ ctx, selection }: { ctx: ClientContext; selection?: unknown }) {
  const target = useMemo(
    () =>
      selection && typeof selection === 'object' && ('taskId' in selection || 'kind' in selection)
        ? (parseTaskTarget(selection) ?? null)
        : undefined,
    [selection],
  )
  const login = useLogin(ctx),
    theme = useSyncExternalStore(ctx.theme.subscribe, ctx.theme.getSnapshot)
  const t = useCopy(ctx)
  if (!login.status || login.status.state === 'switching')
    return h(
      'section',
      { className: 'pt-console', 'data-theme': theme },
      login.failed
        ? h(ConnectionNotice, { ctx, refresh: login.refresh })
        : h(Loading, { t, shape: 'brand', label: t('正在加载工作台…') }),
    )
  return login.status.authenticated
    ? h(
        'div',
        { className: 'pt-console-shell' },
        login.failed ? h(ConnectionNotice, { ctx, refresh: login.refresh }) : null,
        h(ConsoleContent, {
          key: login.status.epoch,
          ctx,
          target,
          loginEpoch: login.status.epoch ?? '',
          defaultWorkspaceId: login.status.defaultWorkspaceId,
        }),
      )
    : h('section', { className: 'pt-console', 'data-theme': theme }, h(LoginPage, { ctx, ...login }))
}
export function WorkbenchPanel({ ctx }: { ctx: ClientContext }) {
  const t = useCopy(ctx)
  const login = useLogin(ctx)
  if (login.status?.authenticated)
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
      login.failed ? h(ConnectionNotice, { ctx, refresh: login.refresh }) : null,
      h(ProgressContent, { key: login.status.epoch, ctx }),
    )
  if (login.failed) return h(ConnectionNotice, { ctx, refresh: login.refresh })
  if (!login.status) return h(Loading, { t, label: t('正在加载工作台…') })
  return h(
    'section',
    { 'aria-label': t('后训练进度'), className: 'pt-login-required' },
    h('p', { role: 'status' }, t('请先前往后训练工作台，填写 Token 并登录。')),
    h('button', { type: 'button', onClick: () => homeNavigation.open('posttrain-workbench') }, t('前往登录')),
  )
}

export function apply(ctx: ClientContext) {
  ctx.effect(() => followAssistanceLaunches(ctx))
  ctx.effect(() => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(
      consoleCss + '\n' + selectCss + '\n' + brandIconCss + '\n' + loadingCss + '\n' + workspaceCss,
    )
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
    }
  })
  ctx.effect(() =>
    ctx.locale.register('@agh/posttrain-plugin', {
      en: {
        ...catalog.en,
        'posttrain.workbench.title': 'Post-training',
        'posttrain.console.title': 'Post-training workbench',
      },
      'zh-CN': {
        ...catalog['zh-CN'],
        'posttrain.workbench.title': '后训练',
        'posttrain.console.title': '后训练工作台',
      },
    }),
  )
  ctx.homeEntries.register({
    id: 'posttrain-workbench',
    placement: 'primary',
    icon: 'route',
    titleKey: 'posttrain.console.title',
    order: 100,
    component: ({ context }: { context?: { selection?: unknown } } = {}) =>
      h(ConsolePage, { ctx, selection: context?.selection }),
  })
  ctx.workbenchPanels.register({
    id: 'posttrain-workbench',
    edge: 'right',
    icon: 'route',
    titleKey: 'posttrain.workbench.title',
    order: -30,
    visibility: 'contextual',
    when: (context) => Boolean((context.data as { session?: { id?: string } } | undefined)?.session?.id),
    component: () => h(WorkbenchPanel, { ctx }),
  })
}

/** Roster refreshes with identical authority must not reset forms or pending submissions. */
function useBinding(ctx: ClientContext) {
  const last = useRef(ctx.availability.getSnapshot())
  return useSyncExternalStore(ctx.availability.subscribe, () => {
    const next = ctx.availability.getSnapshot()
    if (!sameBinding(last.current, next)) last.current = next
    return last.current
  })
}
