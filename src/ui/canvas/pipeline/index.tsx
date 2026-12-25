import * as React from 'react'
import { graph } from './graph.js'
import { type Frame, type Input, playback, queueReplay, replayDelay } from './route.js'
export { default as pipelineCss } from './pipeline.css'

function useReplay({ trace, objective, running, done, delivering }: Input) {
  const [frames, setFrames] = React.useState<Frame[]>([])
  const stream = trace?.stream
  const enabled = running && !done && !delivering && !!stream && trace?.coverage !== 'unavailable'
  const scope = React.useMemo(
    () => (enabled ? { stream, objective } : undefined),
    [enabled, stream, objective],
  )
  React.useLayoutEffect(() => {
    setFrames([])
    if (!scope) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const clear = () => setFrames([])
    document.addEventListener('visibilitychange', clear)
    media.addEventListener('change', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      media.removeEventListener('change', clear)
    }
  }, [scope])
  React.useLayoutEffect(() => {
    if (
      !enabled ||
      !trace ||
      document.hidden ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    if ([...trace.states.values()].includes('failed')) {
      setFrames([])
      return
    }
    setFrames((previous) =>
      queueReplay(objective, previous, trace.replay).filter(
        (frame) =>
          trace.states.get(frame.phase) !== 'skipped' &&
          (!frame.parallel || trace.states.get(frame.parallel) !== 'skipped'),
      ),
    )
  }, [enabled, objective, trace])
  const first = frames[0]
  React.useEffect(() => {
    if (!first || !enabled) return
    const timer = setTimeout(
      () => setFrames((current) => (current[0] === first ? current.slice(1) : current)),
      replayDelay(first),
    )
    return () => clearTimeout(timer)
  }, [first, enabled])
  return enabled ? frames : []
}

export function usePipeline(props: Input) {
  const phase = playback(props, useReplay(props))
  const { index, book } = phase
  const entry = book[index]
  const color = entry[props.dark ? 2 : 3]
  const parallel = props.objective === 'dpo' && phase.active.has(3) && phase.active.has(11)
  const englishLabel = parallel
    ? 'PARALLEL SCORING'
    : phase.detail
      ? entry[1].toUpperCase()
      : props.delivering
        ? 'PUBLISHING'
        : 'TRAINING'
  const label = parallel
    ? props.english
      ? 'Parallel scoring'
      : '并行打分'
    : !phase.detail
      ? props.delivering
        ? props.english
          ? 'Publishing'
          : '模型发布'
        : props.english
          ? 'Training'
          : '模型训练'
      : props.english
        ? entry[1]
        : entry[0]
  const subtitle = parallel
    ? 'πθ  ∥  πref'
    : !phase.detail
      ? 'Step ' + (props.step ?? '—')
      : index === 0 && props.samples != null
        ? `${entry[4]} · ${props.samples}`
        : entry[4]
  return {
    members: props.trace?.members,
    index,
    label,
    subtitle: phase.replay
      ? (props.english ? 'Replay' : '回放') +
        (phase.replay.step != null ? ' · Step ' + phase.replay.step : '')
      : subtitle,
    color,
    englishLabel,
    panel: <Pipeline data={props} phase={phase} color={color} />,
  }
}

function Pipeline({
  data,
  phase,
  color,
}: {
  data: Input
  phase: ReturnType<typeof playback>
  color: string
}) {
  const { dark, english, objective, method, running, done, epoch, step, total, accumulation, samples } = data
  const { book, times } = phase
  const { nodes, links, height } = graph(objective)
  const prefix = React.useId().replaceAll(':', '')
  const name = (id: number) => book[id][english ? 1 : 0]
  const line = (cn: string, en: string) => (english ? en : cn)
  const update =
    method === 'lora'
      ? 'LoRA'
      : method === 'qlora'
        ? 'QLoRA'
        : method === 'full'
          ? line('全量', 'Full')
          : method === 'freeze'
            ? line('冻结', 'Freeze')
            : ''
  const fact = phase.target
    ? [line('梯度累积', 'Accumulation'), (phase.accumulated ?? '—') + ' / ' + phase.target]
    : accumulation != null || samples == null
      ? [line('梯度累积', 'Accumulation'), accumulation]
      : [line('样本数', 'Samples'), samples]
  const active = running && !done && !data.delivering
  const current = active ? [...phase.active].sort((a, b) => a - b).join(',') : ''
  const [motion, setMotion] = React.useState({ current, previous: '', objective, stream: data.trace?.stream })
  if (motion.current !== current || motion.objective !== objective || motion.stream !== data.trace?.stream) {
    const continuous = motion.objective === objective && motion.stream === data.trace?.stream
    setMotion({ current, previous: continuous ? motion.current : '', objective, stream: data.trace?.stream })
  }
  const previous = new Set(motion.previous ? motion.previous.split(',').map(Number) : [])
  const arrivals = new Set(
    links.filter(([from, to]) => previous.has(from) && phase.active.has(to)).map(([, to]) => to),
  )
  return (
    <section
      aria-label={line('计算环节', 'Computation pipeline')}
      className="pt-visual-loop"
      data-palette={dark ? 'dark' : 'light'}
      style={{ '--loop-tone': color } as React.CSSProperties}
    >
      <div className="pt-loop-summary">
        <span>
          Epoch<b>{epoch == null ? '—' : Number(epoch.toFixed(3))}</b>
        </span>
        <span>
          Step
          <b>
            {step ?? '—'}
            {total != null ? ` / ${total}` : ''}
          </b>
        </span>
        <span>
          {fact[0]}
          <b>{fact[1] ?? '—'}</b>
        </span>
      </div>
      {nodes.length > 0 && (
        <div data-observed={phase.available}>
          <div className="pt-loop-heading">
            <span>
              {[objective.toUpperCase(), update].filter(Boolean).join(' · ') || line('计算环节', 'Pipeline')}
            </span>
            <span>{phase.available ? line('累计耗时', 'Elapsed') : line('流程参考', 'Reference')}</span>
          </div>
          <div className="pt-loop-route">
            <svg viewBox="0 0 420 340" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                {['default', 'branch', 'active'].map((t) => (
                  <marker
                    key={t}
                    id={prefix + t}
                    data-line={t}
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="8"
                    markerHeight="8"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M1 1L9 5L1 9" fill="none" stroke="currentColor" strokeWidth="2" />
                  </marker>
                ))}
              </defs>
              {links.map(([from, to, d]) => {
                const selected = active && previous.has(from) && phase.active.has(to)
                const returning = from === 7 && (to === 3 || to === 11)

                const kind = selected
                  ? 'active'
                  : returning || (from === 7 && to === 8)
                    ? 'branch'
                    : 'default'
                return (
                  <g key={d} data-line={kind}>
                    <path d={d} markerEnd={`url(#${prefix}${kind})`} />
                    {selected && (
                      <>
                        <path d={d} pathLength="1" className="pt-loop-trail" />
                        <path d={d} pathLength="1" className="pt-loop-pulse" />
                      </>
                    )}
                  </g>
                )
              })}
            </svg>
            {nodes.map(({ id, x, y, width }) => {
              const current = active && phase.active.has(id)
              const passed = !current && phase.states.get(id) === 'completed'
              const title = name(id)
              const state = current
                ? phase.replay
                  ? line('回放', 'Replay')
                  : line('执行中', 'Running')
                : passed
                  ? line('已完成', 'Done')
                  : phase.states.get(id) === 'failed'
                    ? line('失败', 'Failed')
                    : phase.states.get(id) === 'skipped'
                      ? line('已跳过', 'Skipped')
                      : '—'
              const hint =
                phase.estimated.has(id) && times[id] != null
                  ? line('估算', 'Estimated')
                  : phase.measured.has(id) && times[id] != null
                    ? line('CUDA 实测', 'CUDA measured')
                    : ''
              return (
                <div
                  key={`${x}-${y}`}
                  className="pt-loop-node"
                  data-phase={id}
                  data-past={passed}
                  data-arriving={current && arrivals.has(id)}
                  aria-current={current ? 'step' : undefined}
                  style={{
                    left: `${x / 4.2}%`,
                    top: `${y / 3.4}%`,
                    width: `${width / 4.2}%`,
                    height: `${height / 3.4}%`,
                  }}
                  title={`${title} · ${state} ${hint}`}
                >
                  <b>{title}</b>
                  {hint && <small className="v2-timing">{hint}</small>}
                  <span>
                    {times[id] != null
                      ? times[id] < 0.1
                        ? Math.round(times[id] * 1000) + ' ms'
                        : `${times[id].toFixed(1)} s`
                      : state}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {nodes.length > 0 && !phase.available && (
        <p className="pt-loop-note">
          {data.pending
            ? line(
                '等待计算事件上报，图中仅展示配方流程。',
                'Waiting for computation events. Showing the recipe only.',
              )
            : phase.coverage === 'unavailable'
              ? line(
                  '本次训练未提供计算事件，图中仅展示配方流程。',
                  'No computation events are available. Showing the recipe only.',
                )
              : line(
                  '暂无计算事件，图中仅展示配方流程。',
                  'No computation events yet. Showing the recipe only.',
                )}
        </p>
      )}
      {(!nodes.length || phase.available) && (
        <div className="pt-loop-caption">
          <strong>
            {done
              ? line('训练已完成', 'Training complete')
              : data.delivering
                ? line('模型发布', 'Publishing')
                : phase.detail
                  ? (phase.replay ? line('回放 · ', 'Replay · ') : '') +
                    [...phase.active].map(name).join(' · ')
                  : (data.stage ?? line('计算环节未上报', 'No active span'))}
          </strong>
          {phase.micro != null && <span>Micro step {phase.micro}</span>}
          {phase.coverage === 'sampled'
            ? line('采样', 'Sampled')
            : phase.coverage === 'aggregated'
              ? line('聚合', 'Aggregated')
              : null}
        </div>
      )}
      {phase.available && objective === 'grpo' && !!data.trace?.members?.length && (
        <details>
          <summary>
            {line('组内得分', 'Group scores')} · {data.trace.members.length}
            {data.trace.groupSize != null ? ' / ' + data.trace.groupSize : null}
          </summary>
          <table>
            <thead>
              <tr>
                <th>{line('成员', 'Member')}</th>
                <th>{line('奖励', 'Reward')}</th>
                <th>{line('优势', 'Advantage')}</th>
              </tr>
            </thead>
            <tbody>
              {data.trace.members.map((m) => (
                <tr key={m.index}>
                  <td>{m.index + 1}</td>
                  <td>{m.reward ?? '—'}</td>
                  <td>{m.advantage ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  )
}
