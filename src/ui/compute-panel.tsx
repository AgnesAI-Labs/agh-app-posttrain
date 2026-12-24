import { activeQueue, queueText } from './queue.js'
import * as React from 'react'
import { Facts } from './facts.js'
import { deploymentTitle, remoteRows, workloadPrice } from './task-center-model.js'
import { statusLabel, type Row } from './visual-model.js'
import type { Copy } from './messages.js'
import {
  Badge,
  Info,
  Select,
  Feedback,
  kinds,
  numeric,
  time,
  quote,
  usePage,
  usePaging,
  type Context,
} from './compute-shared.js'
import { Catalog, Pools } from './compute-pools.js'

const states = {
  active: '活跃任务',
  queued: '排队中',
  running: '运行中',
  terminal: '已结束',
  failed: '执行失败',
}
const sources: Record<string, string> = {
  training: 'list_training_jobs',
  deployment: 'list_deployments',
  evaluation: 'list_evaluations',
}
const empty = { site: '', from: '', to: '' }
type Filters = typeof empty
type Props = Omit<Context, 'auto'> & {
  evaluationName: (r: Row) => string
  detail: (r: Row, back: () => void) => React.ReactNode
}
function description(raw: unknown) {
  const v = raw as { message?: string; code?: string }
  return typeof v === 'string' ? v : [v?.message, v?.code].filter((a) => typeof a === 'string').join(' · ')
}
function wait(v?: number) {
  return numeric(v) ? v + ' s' : null
}
function allocation(r: Row) {
  return [r.site, r.resourceProfile, r.gpuModel, numeric(r.gpuCount) ? r.gpuCount + ' GPU' : null]
    .filter(Boolean)
    .join(' · ')
}
function progress(r: Row, t: Copy) {
  const queue = queueText(r, t)
  if (queue) return queue
  const p = r.progress ?? {}
  const unit = p.unit === 'steps' ? t('步') : p.unit === 'cases' ? t('题') : p.unit
  return [
    numeric(p.completed)
      ? [p.completed + (numeric(p.total) ? ' / ' + p.total : ''), unit].filter(Boolean).join(' ')
      : null,
    numeric(p.percent) ? p.percent + '%' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
export function WorkloadSnapshot({ row: r, t, aggregate }: { row: Row; t: Copy; aggregate: Row }) {
  const [show, toggle] = React.useState(false)
  const q = activeQueue(r) ?? {}
  return (
    <details className="rc-snapshot">
      <summary>
        {t('任务列表快照')} ·{' '}
        {[allocation(r), time(r.observedAt) ?? r.workloadId].filter(Boolean).join(' · ')}
      </summary>
      <Info
        t={t}
        items={[
          ['任务 ID', r.workloadId],
          ['任务类型', t(kinds[r.workloadKind ?? ''])],
          ['创建时间', time(r.createdAt)],
          ['观测时间', time(r.observedAt)],
          ['GPU ID', r.gpuIds?.join(' · ')],
          ['平台报价', quote(workloadPrice(r), t)],
          ['报价时间', time(workloadPrice(r)?.updatedAt)],
          ['排队状态', q.state && t(statusLabel(q.state))],
          ['排队范围', q.scope],
          ['排队位置', q.position ?? q.queuePosition],
          ['资源池排队', q.queueDepth],
          ['队列上限', q.maxQueueDepth],
          ['最长排队时间', wait(q.maxQueueWaitSeconds)],
          ['前方任务数', q.jobsAhead],
          ['已等待', wait(q.waitSeconds)],
          ['预计等待', wait(q.estimatedWaitSeconds)],
          ['排队原因', description(q.reason)],
          ['队列观测时间', time(q.observedAt)],
          ['原因', description(r.reason)],
          ['Trace ID', r.traceId],
        ]}
      />
      {Object.keys(aggregate).length > 0 && (
        <details onToggle={(e) => toggle(e.currentTarget.open)}>
          <summary>{t('平台观测详情')}</summary>
          {show && <Facts value={aggregate} t={t} />}
        </details>
      )}
    </details>
  )
}

function Range({ value, apply, t }: { value: Filters; apply: (v: Filters) => void; t: Copy }) {
  const [draft, set] = React.useState(value)
  const invalid = draft.from && draft.to && Date.parse(draft.from) >= Date.parse(draft.to)
  return (
    <form
      className="rc-range"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalid) apply({ ...draft, site: draft.site.trim() })
      }}
    >
      <label>
        {t('站点')}
        <input maxLength={64} value={draft.site} onChange={(e) => set({ ...draft, site: e.target.value })} />
      </label>
      <label>
        {t('创建时间从')}
        <input
          type="datetime-local"
          value={draft.from}
          onChange={(e) => set({ ...draft, from: e.target.value })}
        />
      </label>
      <label>
        {t('创建时间至')}
        <input
          type="datetime-local"
          value={draft.to}
          onChange={(e) => set({ ...draft, to: e.target.value })}
        />
      </label>
      <button type="submit" disabled={!!invalid} className="pt-task-btn is-primary">
        {t('应用筛选')}
      </button>
      {invalid && <span role="alert">{t('开始时间必须早于结束时间。')}</span>}
    </form>
  )
}
function TaskList({
  ctx,
  kind,
  status,
  filters,
  change,
  inspect,
  paging,
  focusId,
}: {
  ctx: Context & Pick<Props, 'evaluationName'>
  kind: string
  status: string
  filters: Filters
  change: (k: string, s: string, f: Filters) => void
  inspect: (r: Row) => void
  paging: ReturnType<typeof usePaging>
  focusId?: string
}) {
  const { t } = ctx,
    [expand, toggle] = React.useState(false),
    [previous, remember] = React.useState<{ kind: string; status: string; filters: Filters }>()
  const state = usePage(ctx, 'list_workloads', {
    ...paging.args,
    ...(kind ? { kind } : {}),
    ...(status ? { status } : {}),
    ...(filters.site ? { site: filters.site } : {}),
    ...(filters.from ? { createdFrom: new Date(filters.from).toISOString() } : {}),
    ...(filters.to ? { createdTo: new Date(filters.to).toISOString() } : {}),
  })
  const page = state.page,
    items: Row[] = page?.items ?? [],
    summary = page?.summary
  const chips = [
    filters.site,
    time(filters.from) && t('创建时间从') + ' ' + time(filters.from),
    time(filters.to) && t('创建时间至') + ' ' + time(filters.to),
  ].filter(Boolean)
  const metrics = Object.entries({ total: '任务总数', ...states }).filter(([k]) => numeric(summary?.[k]))
  const hasResources = items.some((r) => allocation(r) || quote(workloadPrice(r), t) || r.gpuIds?.length)
  const hasTime = items.some((r) => time(r.createdAt))
  const focus = React.useRef<HTMLButtonElement>(null),
    restored = React.useRef(false)
  React.useEffect(() => {
    if (page && focus.current && !restored.current) {
      focus.current.focus()
      restored.current = true
    }
  }, [page])
  return (
    <>
      <div className="rc-bar">
        <Select
          label="任务类型"
          t={t}
          value={kind}
          options={{ '': '全部类型', ...kinds }}
          onChange={(v) => change(v, status, filters)}
        />
        <Select
          label="任务状态"
          t={t}
          value={status}
          options={{ '': '全部状态', ...states }}
          onChange={(v) => change(kind, v, filters)}
        />
        <button type="button" className="pt-task-btn" aria-expanded={expand} onClick={() => toggle(!expand)}>
          {t('站点与时间')} {expand ? '−' : '+'}
        </button>
        {chips.length > 0 && <span className="rc-chip">{chips.join(' · ')}</span>}
        {(kind || status || !!chips.length || expand) && (
          <button
            type="button"
            className="pt-task-link"
            onClick={() => {
              remember(undefined)
              change('', '', empty)
              toggle(false)
            }}
          >
            {t('重置筛选')}
          </button>
        )}
        {summary && (
          <section className="rc-metrics" aria-label={t('平台统计')}>
            {metrics.map(([k, label]) => (
              <span key={k}>
                {t(label)} <b>{numeric(summary[k]) && summary[k]}</b>
              </span>
            ))}
            {Object.entries(kinds).map(([k, label]) =>
              numeric(summary.byKind?.[k]) ? (
                <span key={k}>
                  {t(label)} <b>{summary.byKind[k]}</b>
                </span>
              ) : null,
            )}
            {time(page?.observedAt) && (
              <small>
                {t('观测时间')} {time(page?.observedAt)}
              </small>
            )}
          </section>
        )}
      </div>
      {expand && (
        <Range
          value={filters}
          apply={(v) => {
            change(kind, status, v)
            toggle(false)
          }}
          t={t}
        />
      )}
      {filters.site && (
        <div className="pt-observation-note">
          {t('站点筛选只显示已关联该站点的任务。尚未分配站点的任务可能只出现在跨站点列表中。')}
          <button
            type="button"
            className="pt-task-link"
            onClick={() => {
              remember({ kind, status, filters })
              change(kind, 'queued', { ...filters, site: '' })
            }}
          >
            {t('查看跨站点排队任务')}
          </button>
        </div>
      )}
      {previous && !filters.site && (
        <button
          type="button"
          className="pt-task-link"
          onClick={() => {
            change(previous.kind, previous.status, previous.filters)
            remember(undefined)
          }}
        >
          {t('恢复站点筛选')}
        </button>
      )}
      <Feedback state={state} t={t} />
      {(!!items.length || paging.args.offset > 0) && (
        <div className="pt-task-list" aria-busy={state.busy}>
          {!!items.length && (
            <section
              className="pt-task-table-scroll"
              aria-label={t('全部任务')}
              key={JSON.stringify([kind, status, filters, paging.args])}
            >
              <table>
                <thead>
                  <tr>
                    <th>{t('任务')}</th>
                    <th>{t('状态与进度')}</th>
                    {hasResources && <th>{t('站点与资源')}</th>}
                    {hasTime && <th>{t('创建时间')}</th>}
                    <th>{t('操作')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={(r.kind ?? '') + (r.workloadId ?? '')}>
                      <td>
                        <b>
                          {r.kind === 'evaluation'
                            ? ctx.evaluationName(r)
                            : r.kind === 'deployment'
                              ? deploymentTitle(r, t)
                              : r.name || r.workloadId}
                        </b>
                        <small title={r.workloadId}>
                          {t(kinds[r.kind ?? ''])}
                          {r.kind === 'deployment' && r.name && r.name !== r.workloadId
                            ? ' · ' + r.name
                            : r.name && r.kind !== 'evaluation' && r.kind !== 'deployment'
                              ? ' · ' + r.workloadId?.slice(0, 8)
                              : ''}
                        </small>
                      </td>
                      <td>
                        <Badge value={r.state} t={t} />
                        {r.phase && r.phase !== r.state && <span> · {t(statusLabel(r.phase))}</span>}
                        <small>{progress(r, t)}</small>
                        <small className="rc-reason">
                          {description(activeQueue(r)?.reason) || description(r.reason)}
                        </small>
                      </td>
                      {hasResources && (
                        <td>
                          {allocation(r)}
                          <small>{quote(workloadPrice(r), t)}</small>
                          {!!r.gpuIds?.length && (
                            <details>
                              <summary>GPU ID</summary>
                              {r.gpuIds.join(' · ')}
                            </details>
                          )}
                        </td>
                      )}
                      {hasTime && <td>{time(r.createdAt)}</td>}
                      <td>
                        <button
                          type="button"
                          ref={focusId === (r.kind ?? '') + (r.workloadId ?? '') ? focus : null}
                          className="pt-task-link"
                          onClick={() => inspect(r)}
                        >
                          {t('查看详情')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {paging.footer(state, t)}
        </div>
      )}
    </>
  )
}
export function ComputePanel(props: Props) {
  const { projectId, t, detail } = props,
    [view, setView] = React.useState('pools'),
    [auto, toggle] = React.useState(false)
  const [purpose, setPurpose] = React.useState(''),
    [source, setSource] = React.useState('list_training_resources')
  const [kind, setKind] = React.useState(''),
    [status, setStatus] = React.useState(''),
    [filters, setFilters] = React.useState(empty)
  const [selected, select] = React.useState<Row>(),
    focusId = React.useRef<string | undefined>(undefined),
    root = React.useRef<HTMLElement>(null)
  const ctx = { ...props, auto },
    paging = usePaging()
  function change(k: string, s: string, f: Filters) {
    setKind(k)
    setStatus(s)
    setFilters(f)
    paging.reset()
    focusId.current = undefined
  }
  function inspect(r: Row) {
    const row = remoteRows(
      sources[r.kind ?? ''],
      { items: [{ ...r, id: r.workloadId, workloadKind: r.kind, name: r.name || r.workloadId }] },
      projectId,
    )[0]
    if (row) {
      focusId.current = (r.kind ?? '') + (r.workloadId ?? '')
      select(row)
    }
  }
  React.useEffect(() => {
    if (selected) root.current?.querySelector<HTMLButtonElement>('.pt-task-back')?.focus()
  }, [selected])
  if (!projectId) return <p className="pt-task-notice">{t('请先选择项目')}</p>
  if (selected) return <section ref={root}>{detail(selected, () => select(undefined))}</section>
  return (
    <section className="pt-compute-panel">
      <header className="rc-head">
        <h2>{t('资源与任务')}</h2>
        <div className="rc-nav">
          {Object.entries({ pools: '算力资源池', tasks: '全部任务', catalog: '规格与租约' }).map(
            ([v, label]) => (
              <button key={v} type="button" aria-pressed={v === view} onClick={() => setView(v)}>
                {t(label)}
              </button>
            ),
          )}
        </div>

        <label>
          <input type="checkbox" checked={auto} onChange={(e) => toggle(e.target.checked)} />
          {t('每 30 秒刷新')}
        </label>
      </header>
      {view === 'pools' ? (
        <Pools
          ctx={ctx}
          purpose={purpose}
          setPurpose={setPurpose}
          onTasks={(r) => {
            change(kinds[r.purpose ?? ''] ? (r.purpose ?? '') : '', '', { ...empty, site: r.site ?? '' })
            setView('tasks')
          }}
        />
      ) : view === 'tasks' ? (
        <TaskList
          ctx={ctx}
          {...{ kind, status, filters, change, inspect, paging }}
          focusId={focusId.current}
        />
      ) : (
        <Catalog key={source} ctx={ctx} source={source} setSource={setSource} />
      )}
    </section>
  )
}
