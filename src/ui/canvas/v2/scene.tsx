import * as React from 'react'
import { layout, name, ms, type Node, type Sample } from './data.js'
import type { Graph } from '../../../queries/weights.js'
import type { Text } from '../structure/inspection.js'
const seq = (length: number) => Array.from({ length }, (_, i) => i)
export function color(n: Node) {
  if (n.op_type.includes('attention')) return 'var(--vc-4)'
  if (n.op_type.includes('norm')) return 'var(--vc-0)'
  if (/v_proj|gate_proj|silu/i.test((n.module_path ?? '') + n.op_type)) return 'var(--vc-1)'
  if (n.module_path?.includes('down_proj')) return 'var(--vc-2)'
  return 'var(--vc-3)'
}
function Glyph({ node: n }: { node: Node }) {
  if (n.op_type.includes('attention'))
    return (
      <g>
        <circle r="45" fill="currentColor" opacity=".16" />
        <g className="v2-orb">
          {seq(42).map((i) => (
            <ellipse
              key={i}
              transform={'rotate(' + (i * 360) / 42 + ')'}
              cx="11"
              rx="32"
              ry={13 + 5 * Math.sin(i * 0.4)}
              fill="none"
              stroke="currentColor"
              opacity=".81"
            />
          ))}
        </g>
        <circle r="4" fill="currentColor" />
      </g>
    )
  if (n.op_type.includes('norm'))
    return (
      <g>
        {seq(6).map((i) => (
          <ellipse
            key={i}
            cy={i * 7 - 18}
            rx="32"
            ry="11"
            stroke="currentColor"
            fill="currentColor"
            fillOpacity=".09"
          />
        ))}
      </g>
    )
  if (n.op_type === 'silu')
    return (
      <g>
        <circle r="31" stroke="currentColor" fill="currentColor" fillOpacity=".12" />
        <path d="M-25 10Q-6 18 20 -20" stroke="currentColor" strokeWidth="3" fill="none" />
      </g>
    )
  return (
    <g transform="skewY(-21)">
      {seq(4).map((i) => (
        <g key={i} transform={'translate(' + (10 - i * 7) + ' ' + (i * 2 - 3) + ')'}>
          <rect x="-17" y="-20" width="34" height="40" rx="3" fill="var(--vc-base)" stroke="currentColor" />
          <rect x="-17" y="-20" width="34" height="40" rx="3" fill="currentColor" opacity=".22" />
          {i === 3 &&
            seq(6).map((k) => (
              <path
                key={k}
                d={'M-17 ' + (k * 6 - 15) + 'h34M' + (k * 5 - 12.5) + ' -20v40'}
                stroke="currentColor"
                strokeWidth=".7"
                opacity=".6"
              />
            ))}
        </g>
      ))}
    </g>
  )
}
type Props = { graph: Graph; sample: Sample; selected: string; choose: (id: string) => void; t: Text }
export function Scene({ graph, sample, selected, choose, t }: Props) {
  const cols = React.useMemo(() => layout(graph), [graph])
  const cut = cols.findIndex((col) => col.some((n) => n.op_type.includes('attention')))
  const split =
    cut >= 0 ? cols.findIndex((col, i) => i > cut && col.some((n) => n.op_type.includes('norm'))) : -1
  const second = split > 0 && cols.slice(split).some((col) => col.some((n) => n.node_id === selected))
  const visible = split < 0 ? cols : second ? cols.slice(split) : cols.slice(0, split)
  const height = Math.max(420, ...visible.map((col) => col.length * 142))
  const width = Math.max(890, visible.length * 138)
  const positions = new Map(
    visible.flatMap((col, i) =>
      col.map(
        (n, j) =>
          [
            n.node_id,
            { n, x: ((i + 0.5) * width) / visible.length, y: ((j + 0.5) * height) / col.length - 16 },
          ] as const,
      ),
    ),
  )
  if (!cols.length) return <p>{t('无法排列平台返回的计算图', 'Graph layout unavailable')}</p>
  return (
    <>
      {split > 0 && (
        <div className="v2-toggle">
          {[cols.slice(0, split), cols.slice(split)].map((group, i) => {
            const nodes = group.flat(),
              target = nodes.find((n) => sample.spans.some((s) => s.node_id === n.node_id)) ?? nodes[0]
            return (
              <button
                type="button"
                key={target.node_id}
                aria-pressed={second === !!i}
                onClick={() => choose(target.node_id)}
              >
                {i ? t('前馈网络', 'Feed-forward') : t('自注意力', 'Self-attention')}
              </button>
            )
          })}
        </div>
      )}
      <div className="v2-svg">
        <svg
          viewBox={'0 0 ' + width + ' ' + height}
          style={{ minWidth: Math.min(width, visible.length * 103) }}
          aria-label={t('实测计算图', 'Observed graph')}
        >
          {graph.edges.map((e) => {
            const a = positions.get(e.from_node),
              b = positions.get(e.to_node)
            if (!a || !b) return null
            const mid = (a.x + b.x) / 2,
              live = sample.active.has(e.from_node) && sample.active.has(e.to_node)
            const reverse = sample.spans.some((s) => s.direction === 'backward')
            const route = (d: number) =>
              'M' +
              (a.x + 32) +
              ' ' +
              a.y +
              ' C' +
              mid +
              ' ' +
              (a.y + d) +
              ' ' +
              mid +
              ' ' +
              (b.y + d) +
              ' ' +
              (b.x - 32) +
              ' ' +
              b.y
            return (
              <g key={JSON.stringify(e)} fill="none" stroke={color(a.n)} opacity={live ? 0.94 : 0.33}>
                {seq(5).map((k) => (
                  <path key={k} d={route((k - 2) * 4)} opacity=".35" />
                ))}
                {live && (
                  <path
                    d={route(0)}
                    className="v2-flow"
                    strokeWidth="2.5"
                    style={{ animationDirection: reverse ? 'reverse' : 'normal' }}
                  />
                )}
              </g>
            )
          })}
          {[...positions.values()].map(({ x, y, n }) => {
            const active = selected === n.node_id
            const spans = sample.spans.filter((s) => s.node_id === n.node_id)
            return (
              // biome-ignore lint/a11y/useSemanticElements: SVG groups need explicit keyboard and button semantics.
              <g
                key={n.node_id}
                className="v2-node"
                transform={'translate(' + x + ' ' + y + ')'}
                style={{ color: color(n) }}
                role="button"
                tabIndex={0}
                aria-label={name(n)}
                aria-pressed={active}
                onClick={() => choose(n.node_id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose(n.node_id)
                  }
                }}
              >
                <title>{n.module_path || n.node_id}</title>
                <circle r="50" fill="currentColor" opacity={active ? 0.17 : 0.035} />
                {active && <circle r="52" stroke="currentColor" strokeDasharray="12 4 2 4" fill="none" />}
                <g opacity={sample.active.has(n.node_id) ? 1 : 0.56}>
                  <Glyph node={n} />
                </g>
                <text y="67" textAnchor="middle" fill="var(--vc-ink)" fontSize="15" fontWeight="600">
                  {name(n).length > 15 ? name(n).slice(0, 14) + '…' : name(n)}
                </text>
                {spans.length === 1 && (
                  <text y="85" textAnchor="middle" fontSize="14" fill="currentColor">
                    {ms(spans[0].duration_ms)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
    </>
  )
}
