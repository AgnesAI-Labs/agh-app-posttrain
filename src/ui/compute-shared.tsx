import { required } from '../contracts/required.js'
import { useLatestEvent, useReadScope } from './effect-scope.js'
import { Loading } from './loading.js'
import * as React from 'react'
import { statusLabel, type Row } from './visual-model.js'
import type { Copy } from './messages.js'

export type Context = {
  projectId: string
  query(name: string, args: Row): Promise<Row>
  t: Copy
  generation: number
  auto: boolean
}
export const kinds: Record<string, string> = { training: '训练', deployment: '部署', evaluation: '评测' }
export const numeric = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
export const time = (v?: string) =>
  v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString() : undefined
export const labels: Record<string, string> = {
  available: '可用',
  busy: '繁忙',
  degraded: '服务降级',
  observation_incomplete: '观测不完整',
  unavailable: '不可用',
  partial: '部分观测',
  stale: '采样已过期',
  fresh: '最新采样',
  unknown: '待核对',
  healthy: '正常',
  terminal: '已结束',
  active: '使用中',
}
export function Badge({ value = '', t }: { value?: string; t: Copy }) {
  if (!value) return null
  const tone = ['available', 'running', 'succeeded', 'completed', 'ready', 'active', 'healthy'].includes(
    value,
  )
    ? 'good'
    : ['failed', 'unavailable', 'rejected'].includes(value)
      ? 'bad'
      : ['queued', 'busy', 'degraded', 'observation_incomplete', 'pending'].includes(value)
        ? 'warn'
        : 'neutral'
  return <span className={'rc-badge ' + tone}>{t(labels[value] ?? statusLabel(value))}</span>
}
export function Info({ items, t }: { items: [string, React.ReactNode][]; t: Copy }) {
  const present = items.filter(([, v]) => v !== '' && v != null && v !== false)
  return present.length ? (
    <dl className="rc-info">
      {present.map(([k, v]) => (
        <div key={k}>
          <dt>{t(k)}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  ) : null
}
export function Select({
  label,
  value,
  options,
  onChange,
  t,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (v: string) => void
  t: Copy
}) {
  return (
    <select aria-label={t(label)} value={value} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(options).map(([k, v]) => (
        <option key={k} value={k}>
          {t(v)}
        </option>
      ))}
    </select>
  )
}
export function quote(p: Row | undefined | null, t: Copy) {
  if (!p) return ''
  const valid = (v: unknown) => numeric(v) || (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v))
  const parts = [
    ['perGpuHour', '每卡每小时'],
    ['perHour', '每小时合计'],
  ].filter(([key]) => valid(p[key]))
  return parts
    .map(
      ([key, label]) =>
        t(label) +
        ' ' +
        (Number(p[key]) === 0 ? t('待定价') : [p[key], p.currency].filter(Boolean).join(' ')),
    )
    .join(' · ')
}

// Only retain a previous result for an identical query. Pause background reads on hidden pages.
export function usePage({ projectId, query, generation, auto }: Context, name: string, args: Row) {
  const scope = JSON.stringify({ projectId, ...args })
  const reader = useLatestEvent(query)
  const key = JSON.stringify([name, scope])
  const [result, setResult] = React.useState<{
    key: string
    page?: Row
    error?: boolean
    busy?: boolean
    manual?: boolean
  }>()
  const [retry, refresh] = React.useReducer((n) => n + 1, 0)
  const request = useReadScope(JSON.stringify([scope, name, generation, retry]))
  React.useEffect(() => {
    let live = true,
      timer: ReturnType<typeof setTimeout>
    const update = (values: Partial<NonNullable<typeof result>>) => {
      if (live && request.active) setResult((old) => ({ ...(old?.key === key ? old : { key }), ...values }))
    }
    const load = async (manual = false) => {
      update({ busy: true, manual, error: false })
      try {
        const page = await reader(name, JSON.parse(scope))
        update({ page, busy: false })
      } catch {
        update({ busy: false, error: true })
      } finally {
        if (live && request.active && auto) timer = setTimeout(check, 30000)
      }
    }
    function check() {
      if (!live || !request.active) return
      if (document.hidden) timer = setTimeout(check, 30000)
      else void load()
    }
    void load(true)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [scope, name, request, auto, key, reader])
  const current = result?.key === key ? result : undefined
  return {
    manual: current?.manual,
    page: current?.page,
    error: current?.error,
    busy: current?.busy ?? !current,
    refresh,
  }
}
export function Feedback({
  state,
  t,
  shape = 'list',
}: {
  shape?: 'cards' | 'list'
  state: ReturnType<typeof usePage>
  t: Copy
}) {
  if (state.error)
    return (
      <div className="pt-task-notice is-warning" role="alert">
        {t(state.page ? '更新失败，当前显示上次读取的结果。' : '读取失败，请重试。')}{' '}
        <button type="button" className="pt-task-link" onClick={state.refresh}>
          {t('重试')}
        </button>
      </div>
    )
  if (!state.page) return <Loading t={t} shape={shape} />
  if (state.busy && state.manual) return <Loading t={t} />
  if (state.page.items?.length === 0)
    return (
      <p className="rc-empty" role="status">
        {t('没有匹配的记录')}
      </p>
    )
  return null
}
export function usePaging() {
  const [offsets, set] = React.useState([0]),
    [limit, size] = React.useState(10)
  const offset = required(offsets.at(-1), 'EMPTY_SEQUENCE')
  return {
    args: { offset, limit },
    reset: () => set([0]),
    footer: (state: ReturnType<typeof usePage>, t: Copy) => {
      const next = state.page?.nextOffset
      if (!offset && !state.page?.items?.length) return null
      return (
        <footer className="pt-task-pagination">
          <span>{t('第 {page} 页', { page: offsets.length })}</span>
          <Select
            label="每页条数"
            t={t}
            value={String(limit)}
            onChange={(v) => {
              size(Number(v))
              set([0])
            }}
            options={Object.fromEntries([10, 20, 50].map((n) => [n, t('每页 {n} 条', { n })]))}
          />
          <button
            type="button"
            className="pt-task-btn"
            disabled={state.busy || !offset}
            onClick={() => set(offsets.slice(0, -1))}
          >
            {t('上一页')}
          </button>
          <button
            type="button"
            className="pt-task-btn"
            disabled={
              state.busy || next == null || !Number.isSafeInteger(next) || next <= offset || next > 100000
            }
            onClick={() => next != null && set([...offsets, next])}
          >
            {t('下一页')}
          </button>
        </footer>
      )
    },
  }
}
