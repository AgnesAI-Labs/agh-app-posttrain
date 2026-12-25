import type { ComputePage } from '../../../queries/visual-training.js'
import type { Graph } from '../../../queries/weights.js'
import type { Job } from '../data.js'
import type { Text } from '../structure/inspection.js'
export type Props = { job: Job; t: Text }
export type Event = ComputePage['events'][number]
export type Span = NonNullable<Event['operator_spans']>[number]
export type Node = Graph['nodes'][number]
export function matchingEvents(graph: Graph, page: ComputePage) {
  if (
    graph.source !== 'checkpoint_header' ||
    graph.coverage !== 'complete' ||
    graph.layer_index !== 0 ||
    graph.view !== 'trained' ||
    page.coverage === 'unavailable'
  )
    return []
  const ids = new Set(graph.nodes.map((n) => n.node_id))
  return page.events.flatMap((e) => {
    if (
      e.state !== 'completed' ||
      e.graph_id !== graph.graph_id ||
      e.graph_stage !== 'training' ||
      !e.node_ids?.length
    )
      return []
    const active = new Set(e.node_ids.filter((id) => ids.has(id)))
    const spans = e.operator_spans?.filter(
      (s) => s.layer_sample === graph.layer_index && active.has(s.node_id),
    )
    return active.size ? [{ ...e, active, spans: spans ?? [] }] : []
  })
}
export type Sample = ReturnType<typeof matchingEvents>[number]
export function name(n: Node) {
  const tail = n.module_path
    ?.split('.')
    .filter((v) => v !== 'weight')
    .at(-1)
  if (n.op_type === 'scaled_dot_product_attention') return 'Attention'
  if (n.op_type === 'rms_norm') return 'RMSNorm'
  if (n.op_type === 'silu') return 'SiLU'
  return tail || n.node_id
}
// Layout follows reported dependencies only. Never splice a placeholder edge over a missing node.
export function layout(graph: Graph) {
  const inputs = new Map(graph.nodes.map((n) => [n.node_id, new Set<string>()]))
  for (const e of graph.edges) inputs.get(e.to_node)?.add(e.from_node)
  const cols: Node[][] = []
  while (inputs.size) {
    const next = graph.nodes.filter((n) => inputs.get(n.node_id)?.size === 0)
    if (!next.length) return []
    cols.push(next)
    for (const n of next) {
      inputs.delete(n.node_id)
      for (const remaining of inputs.values()) remaining.delete(n.node_id)
    }
  }
  return cols
}
export const ms = (n: number) =>
  Number(n.toFixed(3)).toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' ms'
export const mode = (value: string | null | undefined, t: Text) =>
  value === 'measured' ? t('CUDA 实测', 'CUDA measured') : value === 'estimated' ? t('估算', 'Estimated') : ''
