import { comparisonResult, type Comparison, type HistoryEntry } from './results.js'
import { serviceReply } from '../view-data.js'
import { useLatestEvent } from '../effect-scope.js'
import { Loading } from '../loading.js'
import * as React from 'react'
import {
  DirectoryActions,
  PairPicker,
  emptyPair,
  evaluationLabels,
  short,
  stamp,
  useDirectory,
  type Row,
  type Pair,
} from './catalog.js'
import { caseBatchOffset, casePageSizes } from '../../contracts/comparison.js'
import { Manager } from './manager.js'
import { Report } from './report.js'
import { useDetailAssembly } from '../module-stage.js'

export function ExperimentPanel({
  ctx,
  workspaceId,
  projectId,
  query,
  open,
  t,
  refs,
  generation,
}: {
  ctx: import('@agnes/web-client').ClientContext
  workspaceId: string
  projectId: string
  query: Parameters<typeof useDirectory>[1]
  open: (flow: string, initial?: Row) => void
  t: import('../messages.js').Copy
  refs: NonNullable<Row['refs']>
  generation: number
}) {
  const [tab, view] = React.useState('quick'),
    [pair, select] = React.useState(emptyPair)
  const [report, set] = React.useState<Comparison>(),
    [history, remember] = React.useState<Record<string, HistoryEntry>>({})
  const [busy, wait] = React.useState(false),
    [error, fail] = React.useState(false)
  const [pageSize, setPageSize] = React.useState(casePageSizes[0])
  const [filter, apply] = React.useState({ focusCases: false, caseFilter: 'all', caseSearch: '', offset: 0 })
  const [editing, enable] = React.useState(false)
  const seq = React.useRef(0),
    top = React.useRef<HTMLDivElement>(null)
  const dir = useDirectory(projectId, query, generation, editing)
  const items = evaluationLabels(dir, refs, projectId, t)
  React.useEffect(
    () => () => {
      seq.current++
    },
    [],
  )
  function go(key: string) {
    if (tab === key) return
    seq.current++
    wait(false)
    fail(false)
    if (key === 'manage') enable(true)
    view(key)
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView({ block: 'start' })
  }
  function change(next: Pair) {
    select(next)
    set(undefined)
    fail(false)
    seq.current++
    wait(false)
  }
  async function compare(next: Pair, caseFilter = 'all', caseSearch = '', offset = 0, focusCases = false) {
    if (
      !projectId ||
      !next.baselineJobId ||
      !next.candidateJobId ||
      next.baselineJobId === next.candidateJobId
    )
      return
    const params = { caseFilter, caseSearch, offset }
    change(next)
    go('report')
    apply({ ...params, focusCases })
    wait(true)
    const id = ++seq.current
    const key = next.baselineJobId + '/' + next.candidateJobId
    remember((old) => {
      const copy = { ...old }
      delete copy[key]
      return copy
    })
    try {
      const deadline = Date.now() + 900000
      while (seq.current === id) {
        if (Date.now() >= deadline) throw Error('COMPARISON_TIMEOUT')
        const res = serviceReply(
          await ctx.profile.services.query('posttrain.experiments.read', {
            workspaceId,
            projectId,
            ...next,
            ...params,
            offset: caseBatchOffset(offset),
          }),
        )
        if (seq.current !== id) return
        const data = comparisonResult(res.output ?? res)
        set(data)
        if (data.state !== 'collecting') {
          if (data.comparable)
            remember((prev) => ({
              ...prev,
              [key]: {
                modelEvidence: data.modelEvidence,
                statistics: data.statistics,
                benchmarkVersionId: data.benchmarkVersionId,
                snapshotDigest: data.snapshotDigest,
                caseSetDigest: data.caseSetDigest,
                caseCount: data.caseCount,
              },
            }))
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
    } catch {
      if (id === seq.current) fail(true)
    } finally {
      if (id === seq.current) wait(false)
    }
  }
  function readCases(kind: string, search: string, offset: number) {
    if (
      report?.comparable &&
      filter.caseFilter === kind &&
      filter.caseSearch === search &&
      caseBatchOffset(offset) === report.offset
    ) {
      apply({ ...filter, offset, focusCases: true })
      return
    }
    void compare(pair, kind, search, offset, true)
  }
  const refreshPair = useLatestEvent(compare)
  const version = React.useRef(generation)
  React.useEffect(() => {
    if (version.current === generation) return
    version.current = generation
    remember({})
    if (tab === 'report') void refreshPair(pair, filter.caseFilter, filter.caseSearch, filter.offset)
    else set(undefined)
  }, [generation, tab, pair, filter.caseFilter, filter.caseSearch, filter.offset, refreshPair])
  const groups = new Map<string, Row[]>()
  for (const job of items)
    if (job.state === 'completed' && job.benchmarkVersionId) {
      const list = groups.get(job.benchmarkVersionId) ?? []
      list.push(job)
      groups.set(job.benchmarkVersionId, list)
    }
  const ready = [...groups.values()]
    .filter((j) => j.length > 1)
    .map((list) => list.sort((a, b) => String(b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')))
  const catalog = dir.catalogs.list_evaluations
  const [reset, resetSearch] = React.useState(0)
  const [more, expand] = React.useState(false)
  const reportRoot = useDetailAssembly<HTMLDivElement>(
    tab === 'report' ? JSON.stringify([tab, pair.baselineJobId, pair.candidateJobId]) : tab,
    tab === 'report' && !busy && !!report && report.state !== 'collecting',
  )
  return (
    <div className="xp" ref={top}>
      <div className="xp-line">
        <h2>{t('实验与同题对比')}</h2>
        <button
          type="button"
          className="pt-task-btn"
          disabled={!projectId}
          onClick={() => open('evaluation')}
        >
          {t('单独发起评测')}
        </button>
      </div>
      <div className="xp-tabs">
        {Object.entries({ quick: '快速对比', manage: '实验管理', report: '对比报告' }).map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={tab === key}
            disabled={key === 'report' && (!pair.baselineJobId || !pair.candidateJobId)}
            onClick={() => (key === 'report' && !busy && !report ? compare(pair) : go(key))}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {tab === 'quick' && (
        <div className="xp-stack">
          <section className="xp-card">
            <PairPicker
              pending={!catalog || (catalog.loading && !items.length)}
              key={reset}
              value={pair}
              change={change}
              items={items}
              t={t}
            />
            <DirectoryActions dir={dir} t={t} />
            <div className="xp-line xp-foot">
              <small>{t('同一题集版本、相同范围，逐题核验后展示差异。')}</small>
              <div className="xp-actions">
                <button
                  type="button"
                  className="pt-task-link"
                  onClick={() => {
                    change(emptyPair)
                    resetSearch(reset + 1)
                  }}
                >
                  {t('重置')}
                </button>
                <button
                  type="button"
                  className="pt-task-btn is-primary"
                  disabled={
                    !pair.baselineJobId || !pair.candidateJobId || pair.baselineJobId === pair.candidateJobId
                  }
                  onClick={() => compare(pair)}
                >
                  {t('读取同题对比')}
                </button>
              </div>
            </div>
          </section>
          <section className="xp-card">
            <div className="xp-line">
              <strong>
                {t('可选题集')} · {ready.length}
              </strong>
              <small>{t('按同一版本分组，默认选取最近两次评测')}</small>
            </div>
            {!ready.length && (!catalog || catalog.loading) && (
              <Loading t={t} shape="list" label={t('正在获取评测…')} />
            )}
            {!ready.length && catalog && !catalog.loading && (
              <p role="status">
                {t(
                  catalog.failed
                    ? '评测目录不可用，请重试。'
                    : '已加载的题集中暂无两次已完成的评测。请加载更多或用同一题集再评测一次。',
                )}
              </p>
            )}
            {ready.slice(0, more ? ready.length : 5).map(([b, a, ...rest]) => (
              <div className="xp-line xp-row" key={b.benchmarkVersionId}>
                <div>
                  <strong>{b.title}</strong>
                  <small>
                    {short(b.benchmarkVersionId)} · {rest.length + 2} {t('次评测')}
                  </small>
                </div>
                <small>
                  {stamp(a.updatedAt) || short(a.cloudJobId)} → {stamp(b.updatedAt) || short(b.cloudJobId)}
                </small>
                <button
                  type="button"
                  className="pt-task-btn"
                  onClick={() => {
                    change({ baselineJobId: a.cloudJobId ?? '', candidateJobId: b.cloudJobId ?? '' })
                    top.current?.scrollIntoView({ block: 'nearest' })
                  }}
                >
                  {t('选用最近两次')}
                </button>
              </div>
            ))}
            {ready.length > 5 && (
              <button type="button" className="pt-task-link" onClick={() => expand(!more)}>
                {t(more ? '收起' : '显示全部')}
              </button>
            )}
          </section>
        </div>
      )}
      {editing && (
        <div hidden={tab !== 'manage'}>
          <Manager
            {...{
              ctx,
              workspaceId,
              projectId,
              t,
              items,
              dir,
              refs,
              generation,
              compare,
              history,
              pair,
              query,
            }}
          />
        </div>
      )}
      {tab === 'report' && (
        <div ref={reportRoot} className="xp-stack">
          <div className="xp-line">
            <button type="button" className="pt-task-link" onClick={() => go('quick')}>
              ← {t('重新选择')}
            </button>
            <button type="button" className="pt-task-link" onClick={() => go('manage')}>
              {t('管理实验轮次')} →
            </button>
          </div>
          <div className="xp-columns">
            {[pair.baselineJobId, pair.candidateJobId].map((id, i) => (
              <div className="xp-id" key={i === 0 ? 'baseline' : 'candidate'} title={id}>
                <b>{i ? 'B' : 'A'}</b>
                {items.find((r) => r.cloudJobId === id)?.text ?? id}
              </div>
            ))}
          </div>
          {busy && (
            <div className="xp-card">
              <Loading t={t} shape={report ? 'inline' : 'detail'} label={t('正在核验逐题结果…')} />
              {report?.state === 'collecting' && (
                <p>
                  A {report.receivedBaseline}/{report.totalCases} · B {report.receivedCandidate}/
                  {report.totalCases}
                </p>
              )}
            </div>
          )}
          {!busy && (!report || report.state === 'collecting') && (
            <div className="xp-card">
              <p role="status">
                {t(error ? '对比读取失败，请检查任务与连接后重试。' : '请选择两次评测或继续读取。')}
              </p>
              <button
                type="button"
                className="pt-task-btn"
                disabled={!pair.baselineJobId || !pair.candidateJobId}
                onClick={() => compare(pair, filter.caseFilter, filter.caseSearch, filter.offset)}
              >
                {t('重新读取')}
              </button>
            </div>
          )}
          {!busy && report && report.state !== 'collecting' && (
            <Report
              {...{ report, filter, t, pair, projectId }}
              read={readCases}
              pageSize={pageSize}
              onSize={(size) => {
                setPageSize(size)
                readCases(filter.caseFilter, filter.caseSearch, filter.offset - (filter.offset % size))
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
