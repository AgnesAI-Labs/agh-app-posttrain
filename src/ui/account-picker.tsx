import { Loading, Spinner } from './loading.js'
import * as React from 'react'
import { Icon } from '@agnes/web-ui'
import type { ClientContext } from '@agnes/web-client'
import type { LoginStatus } from './login-state.js'
import type { sealToken, loginEffect } from './login.js'
import { useCopy } from './locale.js'

import { RegionPicker } from './region-picker.js'
import type { Region } from '../region.js'
type Row = {
  region?: Region
  id: string
  maskedId: string
  alias: string
  lastUsedAt: number
  state: 'current' | 'quick' | 'verify'
}
type History = { revision: string; items: Row[] }
type Props = {
  ctx: ClientContext
  status?: LoginStatus
  failed: boolean
  cancel?: () => void
  accept: (result: LoginStatus) => void
  seal: typeof sealToken
  effect: typeof loginEffect
}
const messages: Record<string, string> = {
  LOGIN_FORM_EXPIRED: '登录请求已过期，请重试。',
  LOGIN_TOKEN_INVALID: 'Token 格式不正确，请重新填写。',
  ACCOUNT_TOKEN_EXPIRED: 'Token 无效或已过期，请重新填写。',
  ACCOUNT_MISMATCH: '此 Token 与所选账号不匹配，请检查 Token 或选择使用其他账号。',
  ACCOUNT_HISTORY_CHANGED: '账号列表已更新，请重新选择。',
  ACCOUNT_CURRENT: '账号列表已更新，请重新选择。',
  ACCOUNT_ALIAS_INVALID: '请检查备注，最多 24 个字符，勿填凭据。',
  LOGIN_BUSY: '正在处理其他登录操作，请稍后重试。',
}
const badge = { current: '当前账号', quick: '可快速切换', verify: '需验证' }

export function AccountPicker({ ctx, status, failed, cancel, accept, seal, effect }: Props) {
  const t = useCopy(ctx)
  const [history, setHistory] = React.useState<History>()
  const [loading, setLoading] = React.useState(true)
  const [selected, setSelected] = React.useState('')
  const [manage, setManage] = React.useState(false)
  const [action, setAction] = React.useState<'rename' | 'remove'>()
  const [token, setToken] = React.useState('')
  const [visible, setVisible] = React.useState(false)
  const [alias, setAlias] = React.useState('')
  const [quick, setQuick] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const live = React.useRef(false)
  const input = React.useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = React.useState<Region>()
  const region = chosen ?? (status?.authenticated ? status.region : history?.items[0]?.region) ?? 'cn'
  const rows = history?.items ?? []
  const active = rows.find((r) => r.state === 'current')
  const changeRoute =
    !manage && !selected && status?.authenticated && region !== (status.region ?? 'cn') && active
  const target = rows.find((r) => r.id === selected)
  const cached = target?.state === 'quick'
  const manual = !manage && !loading && (!rows.length || selected === 'other' || (target && !cached))
  const canSubmit = changeRoute || cached || (manual && token.trim())
  const disabled = busy || loading || !status || failed
  const label = (row: Row) => row.alias || t('账号') + ' ' + row.maskedId.slice(0, 8)
  const date = new Intl.DateTimeFormat(ctx.locale.getSnapshot(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  function select(id = '', mode?: 'rename' | 'remove') {
    setSelected(id)
    setAction(mode)
    setToken('')
    setVisible(false)
    setQuick(false)
    setError('')
    setAlias(mode === 'rename' ? (rows.find((r) => r.id === id)?.alias ?? '') : '')
  }
  const request = React.useRef(0)
  const load = React.useCallback(
    async (keep = '') => {
      const id = ++request.current
      setLoading(true)
      try {
        const next = (await ctx.profile.services.query('posttrain.auth.accounts', {})) as History
        if (!next?.revision || !Array.isArray(next.items)) throw Error()
        if (!live.current || request.current !== id) return
        setHistory(next)
        if (!next.items.length) setManage(false)
        setSelected(next.items.some((r) => r.id === keep && r.state !== 'current') ? keep : '')
      } catch {
        if (live.current && request.current === id) {
          setHistory(undefined)
          setManage(false)
          setSelected('')
        }
      } finally {
        if (live.current && request.current === id) setLoading(false)
      }
    },
    [ctx],
  )
  React.useEffect(() => {
    live.current = true
    void load()
    return () => {
      live.current = false
      request.current++
    }
  }, [load])
  React.useEffect(() => {
    if (manual && selected) input.current?.focus()
  }, [selected, manual])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (disabled || (manage ? !action || !target : !canSubmit)) return
    let plain = token.trim()
    setToken('')
    setVisible(false)
    setBusy(true)
    setError('')
    try {
      const choice = {
        ...(history ? { revision: history.revision } : {}),
        ...(target ? { accountId: target.id } : {}),
      }
      if (manage) {
        const result = await effect(ctx, 'posttrain.auth.history', {
          ...choice,
          action,
          ...(action === 'rename' ? { alias } : {}),
        })
        if (!result?.updated) throw Error(result?.code)
        if (live.current) {
          select()
          await load()
        }
        return
      }
      let payload: Record<string, unknown>
      if (changeRoute) payload = { ...choice, accountId: changeRoute.id, useCurrent: true }
      else if (cached) payload = { ...choice, useCached: true }
      else {
        if (!target && alias.trim() && alias.trim().includes(plain)) {
          setAlias('')
          throw Error('ACCOUNT_ALIAS_INVALID')
        }
        const challenge = (await ctx.profile.services.query('posttrain.auth.challenge', {
          region,
        })) as Parameters<typeof seal>[1]
        const sealed = await seal(plain, challenge)
        plain = ''
        payload = history
          ? { ...choice, sealed, quick, ...(!target && alias.trim() ? { alias: alias.trim() } : {}) }
          : { sealed }
      }
      if (!live.current) return
      const result = await effect(ctx, 'posttrain.auth.login', { ...payload, region })
      if (!result?.authenticated) throw Error(result?.code)
      if (live.current) {
        accept(result)
        if (changeRoute) cancel?.()
      }
    } catch (e) {
      if (!live.current) return
      const code = (e as Error).message
      if (
        [
          'ACCOUNT_HISTORY_CHANGED',
          'ACCOUNT_CURRENT',
          'ACCOUNT_TOKEN_EXPIRED',
          'LOGIN_FORM_EXPIRED',
        ].includes(code) ||
        (cached && code === 'ACCOUNT_MISMATCH')
      ) {
        select()
        await load(code === 'ACCOUNT_TOKEN_EXPIRED' || code === 'ACCOUNT_MISMATCH' ? selected : '')
      }
      if (live.current)
        setError(
          messages[code] ??
            (manage ? '无法更新历史账号，请重试。' : '登录未完成，请检查 Token 和网络后重试。'),
        )
    } finally {
      plain = ''
      if (live.current) setBusy(false)
    }
  }
  const aliasInput = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    if (manage && action === 'rename') aliasInput.current?.focus()
  }, [manage, action])
  const picker = (
    <RegionPicker
      t={t}
      value={region}
      disabled={disabled}
      onChange={(next) => {
        setVisible(false)
        setError('')
        setChosen(next)
      }}
    />
  )
  const aliasField = (
    <label className="pt-history-alias">
      {t('本机备注（选填）')}
      <input
        type="text"
        value={alias}
        maxLength={24}
        autoComplete="off"
        ref={aliasInput}
        placeholder={t('最多 24 个字符，勿填凭据')}
        disabled={disabled}
        onChange={(e) => setAlias(e.target.value)}
      />
    </label>
  )
  return (
    <form className="pt-login-form pt-history" onSubmit={submit} autoComplete="off">
      {loading && <Loading t={t} shape="options" rows={2} label={t('正在读取历史账号…')} />}
      {!history && !loading && (
        <p role="status">
          {t('历史账号暂不可用，可直接使用 Token 登录。')}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              select()
              void load()
            }}
          >
            {t('重试')}
          </button>
        </p>
      )}
      {!!rows.length && (
        <>
          <div className="pt-history-head">
            <strong>{t('历史账号')}</strong>
            {!manage && picker}
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                select()
                setManage(!manage)
              }}
            >
              {t(manage ? '完成' : '管理')}
            </button>
          </div>
          <div className="pt-history-rows">
            {rows.map((row) => {
              const current = row.state === 'current'
              const body = (
                <>
                  <span className="pt-history-avatar">
                    <Icon name="user" size={16} />
                  </span>
                  <span className="pt-history-copy">
                    <strong title={label(row)}>{label(row)}</strong>
                    <small>
                      {row.maskedId} · <time title={t('上次登录')}>{date.format(row.lastUsedAt)}</time>
                    </small>
                  </span>
                </>
              )
              return manage ? (
                <div className="pt-history-row" key={row.id}>
                  {body}
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={t('改备注') + ' ' + label(row)}
                    onClick={() => select(row.id, 'rename')}
                  >
                    {t('改备注')}
                  </button>
                  {current ? (
                    <small>{t('当前账号')}</small>
                  ) : (
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t('移除') + ' ' + label(row)}
                      onClick={() => select(row.id, 'remove')}
                    >
                      {t('移除')}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  key={row.id}
                  type="button"
                  className="pt-history-row"
                  aria-pressed={row.id === selected}
                  disabled={disabled || (current && region === (status?.region ?? 'cn'))}
                  onClick={() => select(current ? '' : row.id)}
                >
                  {body}
                  <span className={'pt-history-state ' + row.state}>{t(badge[row.state])}</span>
                </button>
              )
            })}
          </div>
          {!manage && (
            <button
              type="button"
              className="pt-history-other"
              disabled={disabled}
              aria-pressed={selected === 'other'}
              onClick={() => select('other')}
            >
              <Icon name="plus" size={16} />
              {t('使用其他账号')}
            </button>
          )}
        </>
      )}
      {manage && target && action && (
        <div className="pt-history-edit">
          <strong>
            {label(target)} · {target.maskedId}
          </strong>
          {action === 'rename' ? (
            aliasField
          ) : (
            <p>{t('移除本机记录和临时凭据？项目数据和云端任务将保留。')}</p>
          )}
          <div>
            <button type="button" disabled={disabled} onClick={() => select()}>
              {t('取消')}
            </button>
            <button type="submit" disabled={disabled}>
              {t(action === 'rename' ? '保存备注' : '确认移除')}
            </button>
          </div>
        </div>
      )}
      {manual && (
        <>
          <div className="pt-token-label">
            <label htmlFor="posttrain-login-token">{t('访问 Token')}</label>
            {!rows.length && picker}
          </div>
          <div className="pt-login-token">
            <Icon name="lock-keyhole" size={18} />
            <input
              ref={input}
              id="posttrain-login-token"
              type={visible ? 'text' : 'password'}
              value={token}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={16384}
              placeholder={t('填写你的 AGH Token')}
              disabled={disabled}
              onChange={(e) => setToken(e.target.value)}
            />
            <button
              type="button"
              aria-label={t(visible ? '隐藏 Token' : '显示 Token')}
              aria-pressed={visible}
              disabled={disabled}
              onClick={() => setVisible(!visible)}
            >
              <Icon name={visible ? 'eye-off' : 'eye'} size={18} />
            </button>
          </div>
          {history && !target && aliasField}
          {history && (
            <label className="pt-history-opt">
              <input
                type="checkbox"
                checked={quick}
                disabled={disabled}
                onChange={(e) => setQuick(e.target.checked)}
              />
              {t('本次服务运行期间允许快速切换')}
            </label>
          )}
        </>
      )}
      {changeRoute && <p>{t('仅切换请求线路，当前账号、项目和任务保持不变。')}</p>}
      {cached && !manage && <p>{t('确认后将使用临时凭据重新验证此账号。')}</p>}
      {history && !manage && (
        <p>
          {t(
            cancel
              ? '插件在本机保留最近 10 个账号。退出登录或重启服务会清除所有临时 Token。'
              : '插件在本机保留最近 10 个账号，可在「管理」中移除。',
          )}
        </p>
      )}
      {error ? (
        <p className="pt-login-error" role="alert">
          {t(error)}
        </p>
      ) : (
        status?.message && (
          <p role="status" className="pt-login-notice">
            {t(status.message)}
          </p>
        )
      )}
      {!manage && (
        <button type="submit" className="pt-login-submit" disabled={disabled || !canSubmit}>
          <span>
            {t(busy ? '正在验证连接…' : changeRoute ? '确认切换线路' : cancel ? '确认切换' : '登录工作台')}
          </span>
          {busy ? <Spinner /> : <Icon name="arrow-right" size={18} />}
        </button>
      )}
      {cancel && (
        <button type="button" className="pt-switch-cancel" disabled={busy} onClick={cancel}>
          {t('取消切换')}
        </button>
      )}
    </form>
  )
}
