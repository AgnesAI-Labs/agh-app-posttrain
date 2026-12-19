import type { ReportData } from './results.js'
import * as React from 'react'
import type { Copy } from '../messages.js'
import { casePageSizes } from '../../contracts/comparison.js'
import { Facts } from '../facts.js'
import { short, type Pair } from './catalog.js'
const labels: Record<string, string> = {
  improved: '改善',
  regressed: '退化',
  unchanged: '持平',
  unscored: '缺分',
}
const number = (x: number) =>
  Number.isFinite(x) ? x.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—'
const signed = (x: number) => (x > 0 ? '+' : '') + number(x)
export function score(s: { binary: boolean }, v: number | null) {
  return v !== null && Number.isFinite(v)
    ? (s.binary ? (v * 100).toFixed(2) : number(v)) + (s.binary ? '%' : '')
    : '—'
}
function share(data: object, pair: Pair, projectId: string) {
  const url = URL.createObjectURL(
    new Blob(
      [JSON.stringify({ projectId, ...pair, exportedAt: new Date().toISOString(), ...data }, null, 2)],
      {
        type: 'application/json',
      },
    ),
  )
  const a = document.createElement('a')
  a.download = 'comparison-' + short(pair.baselineJobId) + '-' + short(pair.candidateJobId) + '.json'
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function Evidence({ report, t }: { report: ReportData; t: Copy }) {
  const { baseline, candidate, rows, statistics, ...meta } = report
  return (
    <details className="xp-card">
      <summary>{t('核验详情与平台指标')}</summary>
      <Facts value={meta} t={t} />
      <div className="xp-columns">
        {[baseline, candidate].map((row, i) => (
          <div key={i === 0 ? 'baseline' : 'candidate'}>
            <strong>{t(i ? '候选评测' : '基线评测')}</strong>
            <Facts value={row} t={t} />
          </div>
        ))}
      </div>
    </details>
  )
}
export function Report({
  report,
  filter,
  t,
  read,
  pageSize,
  onSize,
  pair,
  projectId,
}: {
  report: ReportData
  filter: { caseFilter: string; caseSearch: string; offset: number; focusCases?: boolean }
  t: Copy
  pair: Pair
  projectId: string
  pageSize: number
  onSize: (size: number) => void
  read: (kind: string, search: string, offset: number) => void
}) {
  const caseTable = React.useRef<HTMLElement>(null)
  React.useEffect(() => {
    if (filter.focusCases) caseTable.current?.scrollIntoView({ block: 'start' })
  }, [filter])
  const [search, edit] = React.useState(filter.caseSearch)
  const [prompt, show] = React.useState('')
  const [copied, mark] = React.useState(false)
  async function copy() {
    const text = t(
      '请只读分析项目 {project} 的两次评测，基线 {a}，候选 {b}。请用 posttrain_experiment_read 核验同题条件，分析分数变化、退化题、延迟和 Token，标明证据不足之处，不执行写操作。',
      { project: projectId, a: pair.baselineJobId, b: pair.candidateJobId },
    )
    show(text)
    try {
      await navigator.clipboard.writeText(text)
      mark(true)
    } catch {
      mark(false)
    }
  }
  if (!report.comparable)
    return (
      <section className="xp-stack">
        <div className="xp-card">
          <h3>{t('当前不能比较')}</h3>
          {report.reasons?.map((r: string) => (
            <p key={r}>{t(r)}</p>
          ))}
          <button type="button" className="pt-task-btn" onClick={() => read('all', '', 0)}>
            {t('重新读取')}
          </button>
        </div>
        <Evidence {...{ report, t }} />
      </section>
    )
  const {
    statistics: s,
    caseCount: n,
    filteredCount: count,
    baseline,
    candidate: compared,
    rows: cases,
    offset: startOffset,
  } = report
  const offset = filter.offset
  const start = offset - startOffset
  const rows = cases.slice(start, start + pageSize)
  const index = offset / pageSize + 1
  const pages = Math.max(1, Math.ceil(count / pageSize))
  const first = Math.max(1, Math.min(index - 1, pages - 2))
  const numbers = [...new Set([1, first, first + 1, first + 2, pages])].filter((n) => n <= pages)
  const go = (page: number) => read(filter.caseFilter, filter.caseSearch, (page - 1) * pageSize)
  function exportPage() {
    const nextOffset = index < pages ? offset + pageSize : null
    share({ ...report, rows, offset, nextOffset, pageSize, filter }, pair, projectId)
  }
  const delta = s.candidate === null || s.baseline === null ? NaN : s.candidate - s.baseline
  const base = baseline.summaryMetrics ?? {},
    candidate = compared.summaryMetrics ?? {}
  const platformMetrics = [...new Set([...Object.keys(base), ...Object.keys(candidate)])]
  const metrics = [
    ['平均耗时 (ms)', s.latency],
    ['Token 总量', s.tokens],
  ] as const
  const summary = {
    ...report,
    rows: undefined,
    offset: undefined,
    nextOffset: undefined,
    filteredCount: undefined,
  }
  return (
    <div className="xp-stack">
      <section className="xp-card xp-score">
        <div className="xp-line">
          <h3>
            {t('同题条件已核验')} · {n} {t('题')}
          </h3>
          <small>
            {[typeof report.scorer === 'string' ? report.scorer : '', short(report.benchmarkVersionId)]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        <div className="xp-metrics">
          {['baseline', 'candidate', 'change'].map((key, i) => (
            <div key={key}>
              <small>
                {[t('基线'), t('候选'), t('候选相对基线')][i]} ·{' '}
                {t(i === 2 && s.binary ? '百分点' : s.binary ? '得分率' : '平均分')}
              </small>
              <strong
                className={i === 2 ? (delta > 0 ? 'xp-improved' : delta < 0 ? 'xp-regressed' : '') : ''}
              >
                {i === 2
                  ? s.unscored
                    ? '—'
                    : s.binary
                      ? (delta > 0 ? '+' : '') + (delta * 100).toFixed(2)
                      : signed(delta)
                  : score(s, s[key as 'baseline' | 'candidate'])}
              </strong>
            </div>
          ))}
        </div>
        <div className="xp-bar" aria-hidden="true">
          {(Object.keys(labels) as ('improved' | 'regressed' | 'unchanged')[]).map((k) => (
            <span key={k} className={'xp-' + k} style={{ width: (s[k] / n) * 100 + '%' }} />
          ))}
        </div>
        <div className="xp-line">
          <div className="xp-actions xp-legend">
            {Object.entries(labels).map(([k, label]) => (
              <span className={'xp-' + k} key={k}>
                {t(label)} <strong>{s[k as 'improved' | 'regressed' | 'unchanged']}</strong>
              </span>
            ))}
          </div>
          {s.unscored > 0 && <p>{t('存在缺失分数，暂不汇总均分或记录接受决策。')}</p>}
          {s.regressed > 0 && (
            <button type="button" className="pt-task-link" onClick={() => read('regressed', '', 0)}>
              {t('查看全部退化题')} →
            </button>
          )}
        </div>
      </section>
      <section className="xp-card">
        <strong>{t('运行成本与效率')}</strong>
        {metrics.map(([label, m], i) => {
          const d = i ? 1 : m.count
          return (
            <div className="xp-line xp-row" key={label}>
              <span>{t(label)}</span>
              {m.count ? (
                <span>
                  A {number(m.baseline / d)} → B {number(m.candidate / d)}　(
                  {signed((m.candidate - m.baseline) / d)})
                </span>
              ) : (
                <small>{t('无成对记录')}</small>
              )}
              <small>
                {t('有效题数')} {m.count} / {n}
              </small>
            </div>
          )
        })}
      </section>
      {platformMetrics.length > 0 && (
        <details className="xp-card">
          <summary>
            {t('平台指标')} · {platformMetrics.length}
          </summary>
          <div className="xp-case">
            <small>{t('指标')}</small>
            <small>{t('基线')}</small>
            <small>{t('候选')}</small>
            <small>{t('差值')}</small>
          </div>
          {platformMetrics.map((k) => (
            <div className="xp-case xp-row" key={k}>
              <span>{k}</span>
              <span>{number(base[k])}</span>
              <span>{number(candidate[k])}</span>
              <span>
                {Number.isFinite(base[k]) && Number.isFinite(candidate[k])
                  ? signed(candidate[k] - base[k])
                  : '—'}
              </span>
            </div>
          ))}
        </details>
      )}
      <Evidence {...{ report, t }} />
      <div className="xp-actions">
        <button type="button" className="pt-task-btn" onClick={() => share(summary, pair, projectId)}>
          {t('导出报告摘要')}
        </button>
        <button type="button" className="pt-task-btn" onClick={copy}>
          {t('复制 Agent 分析请求')}
        </button>
      </div>
      {prompt && (
        <div role="status">
          {t(copied ? '已复制，请粘贴到会话中分析。' : '复制失败，请选择文本复制。')}
          <textarea readOnly value={prompt} />
        </div>
      )}
      <section ref={caseTable} className="xp-card xp-cases">
        <div className="xp-line">
          <strong>
            {t('逐题对比')} · {count}
          </strong>
          <button type="button" className="pt-task-btn" disabled={!rows.length} onClick={exportPage}>
            {t('导出当前页')}
          </button>
        </div>
        <div className="xp-line">
          <div className="xp-tabs">
            {Object.entries({ all: '全部', ...labels }).map(([k, v]) => (
              <button
                type="button"
                key={k}
                aria-pressed={k === filter.caseFilter}
                onClick={() => read(k, search.trim(), 0)}
              >
                {t(v)}
              </button>
            ))}
          </div>
          <form
            className="xp-actions"
            onSubmit={(e) => {
              e.preventDefault()
              read(filter.caseFilter, search.trim(), 0)
            }}
          >
            <input
              type="search"
              aria-label={t('搜索用例 ID')}
              placeholder={t('搜索用例 ID')}
              maxLength={160}
              value={search}
              onChange={(e) => edit(e.target.value)}
            />
            <button type="submit" className="pt-task-btn">
              {t('搜索')}
            </button>
          </form>
        </div>
        <div className="xp-case">
          <small>{t('用例')}</small>
          <small>{t('基线得分')}</small>
          <small>{t('候选得分')}</small>
          <small>{t('差值')}</small>
        </div>
        {rows.map((r) => (
          <details name="comparison-case" key={r.caseId}>
            <summary>
              <span className="xp-case">
                <span>›　{r.caseId}</span>
                <span>{number(r.baseline.score ?? NaN)}</span>
                <span>{number(r.candidate.score ?? NaN)}</span>
                <strong
                  className={(r.delta ?? 0) > 0 ? 'xp-improved' : (r.delta ?? 0) < 0 ? 'xp-regressed' : ''}
                >
                  {r.delta === null ? '—' : signed(r.delta)}
                </strong>
              </span>
            </summary>
            <div className="xp-columns">
              {[r.baseline, r.candidate].map((side, i) => (
                <div key={i === 0 ? 'baseline' : 'candidate'}>
                  <strong>{t(i ? '候选证据' : '基线证据')}</strong>
                  <Facts value={side} t={t} />
                </div>
              ))}
            </div>
          </details>
        ))}
        {!count && <p>{t('没有匹配的用例。')}</p>}
        {count > 0 && (
          <div className="xp-line xp-foot">
            <small aria-live="polite">
              {offset + 1}–{offset + rows.length} / {count} {t('题')}
            </small>
            <div className="pt-task-page-controls">
              <label>
                {t('每页')}
                <select
                  aria-label={t('每页条数')}
                  value={pageSize}
                  onChange={(e) => onSize(Number(e.target.value))}
                >
                  {casePageSizes.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
              {pages > 1 && (
                <nav aria-label={t('逐题对比分页')}>
                  <button
                    type="button"
                    className="pt-task-btn"
                    disabled={index === 1}
                    onClick={() => go(index - 1)}
                  >
                    {t('上一页')}
                  </button>
                  {numbers.map((page, i) => (
                    <React.Fragment key={page}>
                      {page - numbers[i - 1] > 1 && <span aria-hidden="true">…</span>}
                      <button
                        type="button"
                        className="pt-task-btn"
                        aria-label={t('第 {page} 页', { page })}
                        aria-current={page === index ? 'page' : undefined}
                        onClick={() => go(page)}
                      >
                        {page}
                      </button>
                    </React.Fragment>
                  ))}
                  <button
                    type="button"
                    className="pt-task-btn"
                    disabled={index === pages}
                    onClick={() => go(index + 1)}
                  >
                    {t('下一页')}
                  </button>
                </nav>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
