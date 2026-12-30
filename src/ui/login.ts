import { serviceReply } from './view-data.js'
import { Spinner } from './loading.js'
import { AccountPicker } from './account-picker.js'
import { createLoginTide } from './login-tide.js'
import { useCopy } from './locale.js'
import { PosttrainBrandIcon } from './brand-icon.js'
import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon, type IconName } from '@agnes/web-ui'
import type { ClientContext } from '@agnes/web-client'
import { createLoginMonitor, type LoginStatus } from './login-state.js'
export type { LoginStatus } from './login-state.js'
const monitors = new WeakMap<ClientContext, ReturnType<typeof createLoginMonitor>>()
export function useLogin(ctx: ClientContext) {
  let monitor = monitors.get(ctx)
  if (!monitor) {
    monitor = createLoginMonitor(() => ctx.profile.services.query('posttrain.auth.status', {}))
    monitors.set(ctx, monitor)
  }
  const snapshot = useSyncExternalStore(monitor.subscribe, monitor.getSnapshot)
  return { ...snapshot, refresh: monitor.refresh }
}
export function ConnectionNotice({ ctx, refresh }: { ctx: ClientContext; refresh(): void }) {
  const t = useCopy(ctx)
  return h(
    'div',
    { className: 'pt-connection-notice', role: 'status' },
    h('span', null, t('与后训练服务的连接暂时中断，正在自动重连。当前配置已保留，恢复前暂停提交。')),
    h('button', { type: 'button', className: 'pt-task-btn', onClick: refresh }, t('重试连接')),
  )
}
const base64 = (data: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(data instanceof Uint8Array ? data.buffer : data)))
export async function sealToken(token: string, challenge: { challengeId: string; publicKey: string }) {
  const publicKey = await crypto.subtle.importKey(
    'spki',
    Uint8Array.from(atob(challenge.publicKey), (c) => c.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  )
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
  const raw = await crypto.subtle.exportKey('raw', key),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(challenge.challengeId) },
    key,
    new TextEncoder().encode(token),
  )
  const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, raw)
  return { challengeId: challenge.challengeId, key: base64(wrapped), iv: base64(iv), data: base64(data) }
}
export async function loginEffect(ctx: ClientContext, name: string, input: Record<string, unknown>) {
  const id = crypto.randomUUID()
  let result = serviceReply(await ctx.profile.services.effect(name, input, { operationId: id }))
  // Only read the native receipt while pending. Never resubmit the login or its one-use challenge.
  while (result?.state === 'running') {
    await new Promise((resolve) => setTimeout(resolve, 250))
    result = serviceReply(await ctx.profile.services.readOperation(name, id))
  }
  if (result?.state !== 'completed') throw Error('LOGIN_UNAVAILABLE')
  if (!result.output) throw Error('LOGIN_UNAVAILABLE')
  return result.output as LoginStatus & { code?: string; updated?: boolean }
}
const reasons: Record<string, string> = {
  LOGIN_FORM_EXPIRED: '登录请求已过期，请重试。',
  LOGIN_TOKEN_INVALID: 'Token 格式不正确，请重新填写。',
}
const features: { icon: IconName; title: string; detail: string }[] = [
  { icon: 'file', title: '数据准备', detail: '训练数据与评测题集' },
  { icon: 'bot', title: '模型训练', detail: '从配置到实时进度' },
  { icon: 'monitor', title: '推理部署', detail: '让模型成为可用服务' },
  { icon: 'activity', title: '模型评测', detail: '用结果衡量每次改进' },
]
type LoginProps = { ctx: ClientContext; status?: LoginStatus; refresh: () => void; failed: boolean }
function TokenForm({ ctx, status, failed, cancel }: LoginProps & { cancel?: () => void }) {
  return h(AccountPicker, {
    key: status?.epoch ?? 'signin',
    ctx,
    status,
    failed,
    cancel,
    seal: sealToken,
    effect: loginEffect,
    accept: (result: LoginStatus) => monitors.get(ctx)?.accept(result),
  })
}

function SwitchAccount({ ctx, close }: { ctx: ClientContext; close(): void }) {
  const t = useCopy(ctx),
    login = useLogin(ctx),
    dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])
  return h(
    'dialog',
    {
      ref: dialog,
      className: 'pt-switch',
      'aria-labelledby': 'pt-switch-title',
      onCancel: (event: React.SyntheticEvent<HTMLDialogElement>) => {
        event.preventDefault()
        if (!dialog.current?.querySelector('button.pt-switch-cancel:disabled')) close()
      },
    },
    h(
      'div',
      { className: 'pt-login' },
      h('h2', { id: 'pt-switch-title' }, t('切换账号')),
      h(
        'p',
        null,
        t(
          '请先保存表单。验证通过后，此配置下的工作台和会话将一起切换账号。原账号的云端任务继续运行，本地跟踪暂停。',
        ),
      ),
      h(TokenForm, { ctx, ...login, cancel: close }),
    ),
  )
}

function headlineLine(text: string, gradient = false) {
  const letters = Array.from(text)
  return h(
    'span',
    {
      key: text,
      className: gradient ? 'pt-login-line pt-login-gradient' : 'pt-login-line',
      'data-text': text,
      'aria-hidden': true,
    },
    ...letters.map((letter, i) => {
      const progress = i / Math.max(1, letters.length - 1)
      return h(
        'span',
        {
          key: progress,
          className: 'pt-login-glyph',
          style: { '--pt-progress': progress } as React.CSSProperties,
        },
        letter,
      )
    }),
  )
}

export function LoginPage({ ctx, status, refresh, failed }: LoginProps) {
  const t = useCopy(ctx)
  const locale = ctx.locale.getSnapshot()
  const firstLine = t('让模型能力，')
  const secondLine = t('更进一步。')
  const stage = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const tide = canvas.current ? createLoginTide(canvas.current) : undefined
    let visible = true
    const update = () => {
      const paused = document.hidden || !visible
      stage.current?.setAttribute('data-paused', String(paused))
      tide?.setPaused(paused)
    }
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(([entry]) => {
            visible = !!entry?.isIntersecting
            update()
          })
    if (stage.current) observer?.observe(stage.current)
    document.addEventListener('visibilitychange', update)
    update()
    return () => {
      tide?.dispose()
      observer?.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return h(
    'main',
    { className: 'pt-login', ref: stage, lang: locale },
    h('canvas', { className: 'pt-login-tide', ref: canvas, 'aria-hidden': true }),
    h(
      'header',
      { className: 'pt-login-brand' },
      h(
        'div',
        null,
        h('span', { className: 'pt-login-logo' }, h(PosttrainBrandIcon, { size: 20 })),
        h(
          'span',
          null,
          'AGH',
          h('span', { className: 'pt-login-brand-divider' }),
          h('span', { className: 'pt-login-brand-name' }, t('后训练工作台')),
        ),
      ),
      h(
        'span',
        { className: 'pt-login-access' },
        h(Icon, { name: 'shield-check', size: 16 }),
        'TOKEN ACCESS',
      ),
    ),
    h(
      'div',
      { className: 'pt-login-layout' },
      h(
        'section',
        { className: 'pt-login-story', 'aria-label': t('工作台能力') },
        h(
          'div',
          { className: 'pt-login-badge' },
          h(Icon, { name: 'sparkles', size: 16 }),
          t('为模型的下一步而准备'),
        ),
        h(
          'h1',
          { 'aria-label': [firstLine, secondLine].join(locale === 'zh-CN' ? '' : ' ') },
          headlineLine(firstLine),
          h('br'),
          headlineLine(secondLine, true),
        ),
        h(
          'div',
          { className: 'pt-login-window' },
          h(
            'div',
            { className: 'pt-login-details' },
            h(
              'p',
              { className: 'pt-login-story-copy' },
              t('从数据准备到模型交付，'),
              h('br'),
              t('把每一次尝试，变成可见的进步。'),
            ),
            h(
              'div',
              { className: 'pt-login-features' },
              ...features.map((feature) =>
                h(
                  'div',
                  { key: feature.title, className: 'pt-login-feature' },
                  h('span', null, h(Icon, { name: feature.icon, size: 20 })),
                  h('div', null, h('strong', null, t(feature.title)), h('p', null, t(feature.detail))),
                ),
              ),
            ),
            h('p', { className: 'pt-login-story-note' }, t('按需开始，独立完成每一项任务。')),
          ),
        ),
      ),
      h(
        'section',
        {
          className: 'pt-login-card',
          'aria-labelledby': 'pt-login-title',
          onFocus: (event: React.FocusEvent<HTMLElement>) => {
            if (event.target.matches(':focus-visible'))
              for (const animation of event.currentTarget.getAnimations()) animation.finish()
          },
        },
        h('span', { className: 'pt-login-orbit', 'aria-hidden': true }),
        h('div', { className: 'pt-login-card-icon' }, h(Icon, { name: 'key-round', size: 20 })),
        h('p', { className: 'pt-login-eyebrow' }, 'YOUR NEXT CHAPTER'),
        h('h2', { id: 'pt-login-title' }, t(failed && !status ? '正在连接后训练服务' : '登录后训练工作台')),
        h(
          'p',
          { className: 'pt-login-intro' },
          failed && !status
            ? t('AGH 与插件服务的连接暂不可用，正在自动重试，无需反复输入 Token。')
            : h(
                'span',
                { className: 'pt-login-key-row' },
                h('span', null, t('使用你的 AGH Token 连接工作空间。')),
                h(
                  'a',
                  {
                    className: 'pt-login-key-link',
                    href:
                      locale === 'en' ? 'https://platform.agnes-ai.com/' : 'https://platform.agnes-ai.cn/',
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    title: t('在新标签页打开 Agnes 平台'),
                  },
                  t('前往开通 Key'),
                  h(Icon, { name: 'external-link', size: 16 }),
                ),
              ),
          failed && !status ? null : t('注册账号后，在「开发者服务」中开通后训服务 Key。'),
        ),
        failed
          ? h(
              'p',
              { className: 'pt-login-error', role: 'alert' },
              t('暂时无法连接插件服务。'),
              h('button', { type: 'button', onClick: refresh }, t('重试')),
            )
          : null,
        failed && !status ? null : h(TokenForm, { ctx, status, refresh, failed }),
        h(
          'div',
          { className: 'pt-login-privacy' },
          h(Icon, { name: 'shield-check', size: 18 }),
          h(
            'div',
            null,
            h('strong', null, t('仅本次服务运行有效')),
            h('p', null, t('Token 仅保存在服务内存中。退出登录或重启服务会清除所有临时 Token。')),
          ),
        ),
        h(
          'p',
          { className: 'pt-login-footnote' },
          t('登录后即可上传数据、训练、部署和评测。'),
          h('br'),
          t('训练与评测仍需单独确认。'),
        ),
      ),
    ),
    h(
      'footer',
      { className: 'pt-login-footer' },
      h('span', null, 'AGNES HARNESS'),
      h('span', null, t('让每次迭代，都有迹可循。')),
    ),
  )
}
export function Logout({ ctx }: { ctx: ClientContext }) {
  const t = useCopy(ctx)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [switching, setSwitching] = useState(false)
  const { status, failed } = useLogin(ctx)
  const subject = status?.subject
  return h(
    'div',
    { className: 'pt-login-account' },
    switching ? h(SwitchAccount, { ctx, close: () => setSwitching(false) }) : null,
    error || status?.message ? h('span', { role: 'alert' }, t(error || status?.message || '')) : null,
    h('span', null, t('已登录'), subject ? ' · ' + subject.slice(0, 8) : ''),
    h(
      'button',
      { type: 'button', disabled: busy || failed, onClick: () => setSwitching(true) },
      t('切换账号'),
    ),
    h(
      'button',
      {
        type: 'button',
        disabled: busy,
        onClick: async () => {
          setBusy(true)
          try {
            const result = await loginEffect(ctx, 'posttrain.auth.logout', { epoch: status?.epoch })
            if (result?.code) setError(reasons[result.code] ?? '退出未完成')
            else monitors.get(ctx)?.accept(result)
          } catch {
            setError('退出未完成，请重试。')
          } finally {
            setBusy(false)
          }
        },
      },
      busy ? h(Spinner) : null,
      busy ? t('正在退出…') : t('退出登录'),
    ),
  )
}
