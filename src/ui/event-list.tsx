import { Loading } from './loading.js'
import * as React from 'react'
import { Facts } from './facts.js'
import { TelemetryDetails } from './training-panels.js'
import { localTime } from './insights.js'
import type { Copy } from './messages.js'

import type { Row } from './view-data.js'
const names: Record<string, string> = {
  'deployment.accepted': '部署已受理',
  'deployment.assigned': '已分配资源',
  'deployment.ready': '服务已就绪',
  'deployment.stopped': '服务已停止',
  'deployment.expired': '服务已到期',
  'deployment.failed': '部署失败',
  training_workspace_capacity_verified: '工作空间检查',
  training_model_input_ready: '模型输入准备',
  training_archive_committed: '归档提交',
  model_registered: '模型登记',
}
export function EventList({
  extra,
  t,
  locale,
  offset,
  next,
  failed,
}: {
  extra?: Row
  t: Copy
  locale: string
  offset: number
  next: (n: number) => void
  failed: boolean
}) {
  const [search, setSearch] = React.useState(''),
    [level, setLevel] = React.useState(''),
    [reverse, setReverse] = React.useState(false)
  const [copy, setCopy] = React.useState('')
  const list = React.useRef<HTMLDivElement>(null)
  const logs: Row[] =
    typeof extra?.logs === 'string'
      ? extra.logs.split(/\r?\n/).map((message: string) => ({ message }))
      : (extra?.items ?? [])
  const levels = [...new Set(logs.map((e) => e.level).filter(Boolean))]
  const rows = logs
    .map((r, i) => {
      const raw = String(
          r.message ||
            r.event ||
            r.text ||
            r.code ||
            r.phase ||
            r.stage ||
            r.diagnostic?.message ||
            r.level ||
            '',
        ),
        label = Object.hasOwn(names, raw) ? t(names[raw]) : raw
      const timestamp = localTime(r.timestamp ?? r.at ?? r.time, locale)
      const text = [
        timestamp,
        r.level,
        label,
        raw !== label ? raw : null,
        r.event !== raw ? r.event : null,
        r.stage,
        r.phase,
        r.diagnostic?.message,
      ]
        .filter(Boolean)
        .join(' ')
      return { r, i, label, raw, timestamp, text }
    })
    .filter(
      ({ r, text }) =>
        (!level || r.level === level) && text.toLowerCase().includes(search.trim().toLowerCase()),
    )
  if (reverse) rows.reverse()
  const button = (label: string, fn: () => void) => (
    <button type="button" className="pt-task-btn" onClick={fn}>
      {t(label)}
    </button>
  )
  return (
    <section className="ptx-box">
      <div className="ptx-title">
        <h3>{t('任务日志')}</h3>
        {logs.length > 0 && (
          <span>
            {rows.length} / {logs.length}
          </span>
        )}
      </div>
      {!!logs.length && (
        <div className="ptx-tools">
          <input
            type="search"
            aria-label={t('搜索本页日志')}
            placeholder={t('搜索本页日志')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {(levels.length > 1 || level) && (
            <select aria-label={t('日志级别')} value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="">{t('全部级别')}</option>
              {levels.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          )}
          {button(reverse ? '原始顺序' : '倒序查看', () => {
            setReverse(!reverse)
            list.current?.scrollTo(0, 0)
          })}
          {button('跳至末行', () => list.current?.scrollTo(0, list.current.scrollHeight))}
        </div>
      )}
      {copy && <span role="status">{t(copy)}</span>}
      <div className="ptx-log" ref={list}>
        {rows.map(({ r, i, label, raw, timestamp, text }) => (
          <details key={[offset, i, r.timestamp ?? r.at, raw.slice(0, 35)].join('-')}>
            <summary>
              <time>{timestamp ?? '#' + (offset + i + 1)}</time>
              <b
                className={
                  /error|fatal/i.test(r.level ?? '')
                    ? 'ptx-error'
                    : /warn/i.test(r.level ?? '')
                      ? 'ptx-critical'
                      : ''
                }
              >
                {r.level}
              </b>
              <span>{label}</span>
            </summary>
            {label !== raw && <code>{raw}</code>}
            <TelemetryDetails details={r.details ?? {}} t={t} locale={locale} />
            <LogFields row={r} raw={raw} t={t} />
            {typeof navigator !== 'undefined' &&
              navigator.clipboard?.writeText &&
              button('复制此行', async () => {
                try {
                  await navigator.clipboard.writeText(text)
                  setCopy('已复制')
                } catch {
                  setCopy('复制失败，请手动选择文本。')
                }
              })}
          </details>
        ))}
      </div>
      {!extra && <Loading t={t} shape="log" label={t('正在读取任务日志…')} />}
      {!rows.length && extra && !extra.unavailable && (
        <p role="status">
          {t(
            logs.length
              ? '没有匹配的日志'
              : failed
                ? '未返回生命周期日志，请展开技术诊断查看故障事件。'
                : '暂无生命周期日志。',
          )}
        </p>
      )}
      {(offset > 0 || extra?.nextOffset != null) && (
        <div className="ptx-tools">
          {offset > 0 && button('第一页', () => next(0))}
          {extra?.nextOffset != null && button('下一页', () => next(extra.nextOffset ?? 0))}
        </div>
      )}
    </section>
  )
}

function LogFields({ row, raw, t }: { row: Row; raw: string; t: Copy }) {
  const entries = Object.entries(row).filter(
    ([key, value]) =>
      !['details', 'timestamp', 'time', 'at', 'level'].includes(key) && value != null && value !== raw,
  )
  return entries.length ? <Facts value={Object.fromEntries(entries)} t={t} /> : null
}
