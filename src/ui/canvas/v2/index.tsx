import * as React from 'react'
import type { Graph } from '../../../queries/weights.js'
import type { ComputePage } from '../../../queries/visual-training.js'
import { matchingEvents, ms, mode, type Props, type Sample } from './data.js'
import { name } from './data.js'
import { Scene, color } from './scene.js'
import { useResult } from './read.js'
export { History } from './history.js'
export { default as v2Css } from './views.css'
type ReplayProps = Props & { version: string }
export function Replay({ job, t, version }: ReplayProps) {
  const [refresh, set] = React.useState(0)
  const request = useResult<Graph>(
    job,
    'read_structure_graph',
    { projectId: job.scope.projectId, modelVersionId: version, view: 'trained', layer_index: 0 },
    refresh,
  )
  const graph = request.value
  if (
    graph?.source !== 'checkpoint_header' ||
    graph.coverage !== 'complete' ||
    graph.view !== 'trained' ||
    graph.layer_index !== 0 ||
    graph.model_version_id !== version ||
    !graph.nodes.length
  )
    return (
      <div className="v2-empty" role="status">
        {request.loading
          ? t('正在读取计算图…', 'Loading graph…')
          : request.error
            ? t('读取计算图失败', 'Graph read failed')
            : t('没有可核验的第 1 层计算图', 'No verified graph for layer 1')}
        {!request.loading && (
          <button type="button" onClick={() => set(refresh + 1)}>
            {t('重试', 'Retry')}
          </button>
        )}
      </div>
    )
  return <Events job={job} t={t} graph={graph} />
}
type ChartProps = Props & { graph: Graph }
function Events({ job, t, graph }: ChartProps) {
  const [cursors, set] = React.useState<string[]>([])
  const [filter, filterBy] = React.useState<{ node_id?: string; trace_id?: string }>({})
  const [retry, again] = React.useState(0)
  const after = cursors.at(-1)
  const query = useResult<ComputePage>(
    job,
    'read_training_compute_events',
    { ...job.scope, graph_id: graph.graph_id, ...filter, ...(after ? { after } : {}) },
    retry,
  )
  const page = query.value
  const samples = React.useMemo(
    () =>
      page
        ? matchingEvents(graph, page).filter(
            (s) =>
              (!filter.node_id || s.active.has(filter.node_id)) &&
              (!filter.trace_id || filter.trace_id === s.trace_id),
          )
        : [],
    [graph, page, filter],
  )
  const next =
    page?.has_more && page.next_cursor && !cursors.includes(page.next_cursor) ? page.next_cursor : null
  const change = (f: typeof filter) => {
    set([])
    filterBy(f)
  }
  const paging = (
    <div className="v2-toggle">
      {filter.node_id || filter.trace_id ? (
        <button type="button" onClick={() => change({})}>
          {t('清除筛选', 'Clear')} · {filter.node_id || filter.trace_id}
        </button>
      ) : null}
      {after && (
        <button type="button" onClick={() => set(cursors.slice(0, -1))}>
          ‹ {t('上一页', 'Previous')}
        </button>
      )}
      {next && (
        <button type="button" onClick={() => set([...cursors, next])}>
          {t('下一页', 'Next')} ›
        </button>
      )}
    </div>
  )
  if (!samples.length)
    return (
      <div className="v2-empty" role="status">
        {query.loading
          ? t('正在读取训练事件…', 'Loading events…')
          : query.error
            ? t('事件不可用或游标已过期', 'Events unavailable or cursor expired')
            : t('当前页没有与计算图匹配的训练事件', 'No matching training events on this page')}
        {paging}
        {!query.loading && (
          <button
            type="button"
            onClick={() => {
              set([])
              again(retry + 1)
            }}
          >
            {t('重新读取', 'Reload')}
          </button>
        )}
      </div>
    )
  return (
    <Player
      key={query.key}
      graph={graph}
      samples={samples}
      t={t}
      paging={paging}
      filter={filter}
      change={change}
    />
  )
}
function Player({
  graph,
  samples,
  t,
  paging,
  filter,
  change,
}: {
  graph: Graph
  samples: Sample[]
  t: Props['t']
  paging: React.ReactNode
  filter: { node_id?: string; trace_id?: string }
  change: (f: { node_id?: string; trace_id?: string }) => void
}) {
  const [index, set] = React.useState(0),
    [pick, select] = React.useState(filter.node_id ?? ''),
    [tour, play] = React.useState(false)
  const sample = samples[index]
  const nodes = React.useMemo(() => new Map(graph.nodes.map((n) => [n.node_id, n])), [graph])
  const ranked = React.useMemo(
    () => [...sample.spans].sort((a, b) => b.duration_ms - a.duration_ms),
    [sample],
  )
  const selected = pick || ranked[0]?.node_id || [...sample.active][0]
  const node = nodes.get(selected)
  const current = ranked.filter((s) => s.node_id === selected)
  const order = React.useMemo(() => [...new Set(sample.spans.map((s) => s.node_id))], [sample])
  const choose = (id: string) => {
    play(false)
    select(id)
  }
  const show = (i: number) => {
    set(i)
    choose(filter.node_id ?? '')
  }
  React.useEffect(() => {
    if (!tour || order.length < 2) return
    const timer = setTimeout(() => select(order[(order.indexOf(selected) + 1) % order.length]), 2200)
    return () => clearTimeout(timer)
  }, [tour, order, selected])
  const trend = samples.flatMap((s, i) =>
    s.spans
      .filter(
        (a) =>
          a.node_id === selected &&
          a.direction === current[0]?.direction &&
          a.timing_mode === current[0]?.timing_mode,
      )
      .map((a) => ({ i, d: a.duration_ms })),
  )
  const max = Math.max(0, ...trend.map((v) => v.d))
  const phase =
    sample.phase === 'forward'
      ? t('前向传播', 'Forward')
      : sample.phase === 'backward'
        ? t('反向传播', 'Backward')
        : sample.phase
  return (
    <div className="v2-grid">
      <div className="v2-stage">
        <div className="v2-row">
          <h3>
            {t('第 1 层', 'Layer 1')} · {phase}
          </h3>
          <select
            aria-label={t('训练事件', 'Training event')}
            value={index}
            onChange={(e) => show(Number(e.target.value))}
          >
            {samples.map((s, i) => (
              <option key={s.seq} value={i}>
                {[
                  s.step != null ? 'Step ' + s.step : '',
                  s.micro_step != null ? 'μ ' + s.micro_step : '',
                  s.phase,
                  '#' + s.seq,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </option>
            ))}
          </select>
        </div>
        <div className="v2-row">
          <small>
            {[
              sample.duration_ms != null ? ms(sample.duration_ms) : '',
              mode(sample.timing_mode, t),
              sample.trace_id,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {paging}
        </div>
        <Scene graph={graph} selected={selected} sample={sample} choose={choose} t={t} />
        <small>
          {t(
            '第 1 层采样 · 点击算子查看详情，动画速度仅用于巡览',
            'Layer 1 sample · Select an operator. Animation speed is illustrative.',
          )}
        </small>
      </div>
      <aside className="v2-inspector">
        <small>{t('算子详情', 'Operator details')}</small>
        {node && (
          <>
            <h3>{name(node)}</h3>
            <small>
              {node.op_type} · {node.node_id}
            </small>
          </>
        )}
        {current.length ? (
          current.map((s) => (
            <div className="v2-value" key={s.node_id + s.direction + s.duration_ms}>
              <div className="v2-row">
                {s.direction === 'forward' ? t('前向耗时', 'Forward') : t('反向耗时', 'Backward')}
                <small>{mode(s.timing_mode, t)}</small>
              </div>
              <strong>{ms(s.duration_ms)}</strong>
              {sample.duration_ms != null &&
                sample.duration_ms > 0 &&
                sample.timing_mode === s.timing_mode &&
                s.duration_ms <= sample.duration_ms && (
                  <small>
                    {t('占本阶段', 'Phase share')} {((100 * s.duration_ms) / sample.duration_ms).toFixed(2)}%
                  </small>
                )}
            </div>
          ))
        ) : (
          <p>{t('该节点没有耗时记录', 'No duration for this node')}</p>
        )}
        <div className="v2-toggle">
          {!filter.node_id && (
            <button type="button" onClick={() => change({ node_id: selected })}>
              {t('跨步查询', 'Across steps')}
            </button>
          )}
          {sample.trace_id && !filter.trace_id && (
            <button type="button" onClick={() => change({ trace_id: sample.trace_id ?? undefined })}>
              {t('同一轨迹', 'Same trace')}
            </button>
          )}
        </div>
        {trend.length > 1 && (
          <>
            <small>
              {t('本页同方向耗时 · 按事件排序', 'Same direction · event order')} ·{' '}
              {mode(current[0]?.timing_mode, t)}
            </small>
            <div className="v2-trend">
              {trend.map(({ i, d }) => (
                <button
                  type="button"
                  key={samples[i].seq}
                  title={'#' + samples[i].seq + ' · ' + ms(d)}
                  aria-label={'#' + samples[i].seq + ' · ' + ms(d)}
                  style={{ height: Math.max(3, max ? (100 * d) / max : 0) + '%' }}
                  aria-pressed={index === i}
                  onClick={() => {
                    set(i)
                    choose(selected)
                  }}
                />
              ))}
            </div>
          </>
        )}
        {ranked.length > 0 && (
          <>
            <h4>{t('算子耗时排行', 'Operator time')} · ms</h4>
            {ranked.map((s) => {
              const n = nodes.get(s.node_id)
              return n ? (
                <button
                  type="button"
                  className="v2-bar"
                  key={s.node_id + s.direction + s.duration_ms}
                  aria-pressed={selected === s.node_id}
                  onClick={() => choose(s.node_id)}
                >
                  <span>{name(n)}</span>
                  <i>
                    <b
                      style={{
                        background: color(n),
                        width:
                          (ranked[0].duration_ms ? (100 * s.duration_ms) / ranked[0].duration_ms : 0) + '%',
                      }}
                    />
                  </i>
                  {s.duration_ms.toFixed(3)}
                </button>
              ) : null
            })}
          </>
        )}
      </aside>
      {order.length > 0 && (
        <div className="v2-strip">
          {order.length > 1 && (
            <button type="button" aria-pressed={tour} onClick={() => play(!tour)}>
              {tour ? t('暂停巡览', 'Pause') : t('自动巡览', 'Auto tour')}
            </button>
          )}
          {order.map((id) => {
            const n = nodes.get(id),
              span = sample.spans.find((s) => s.node_id === id)
            return n && span ? (
              <button type="button" key={id} aria-pressed={selected === id} onClick={() => choose(id)}>
                <b style={{ color: color(n) }}>{name(n)}</b>
                {ms(span.duration_ms)}
              </button>
            ) : null
          })}
        </div>
      )}
    </div>
  )
}
