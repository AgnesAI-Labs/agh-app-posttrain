import * as React from 'react'
import type { Analysis, Graph, Tensor, TensorPage } from '../../../queries/weights.js'
import { fmt } from './profile.js'
import { type Context, type Text, useInspection, sameVersion, failure, canCompare } from './inspection.js'
import { Matrix } from './matrix.js'

const dims = (shape: number[]) => shape.map((n) => n.toLocaleString('en-US')).join(' × ')
function label(item: Tensor) {
  const path = item.module_path ?? item.tensor_id
  const last = path.split('.').at(-1) ?? path
  return item.role && item.role !== 'weight' ? last + ' · ' + item.role : last
}
function Inventory({ item, t, diff }: { item: Tensor; t: Text; diff: boolean }) {
  const s = diff && item.comparison_status === 'compared' ? item.stats : null
  const adapter = ['adapter_file', 'training_manifest'].includes(item.adapter?.binding_source ?? '')
    ? item.adapter
    : undefined
  const coverage = item.coverage
  const facts = [
    [t('权重形状', 'Shape'), dims(item.shape)],
    [t('元素数量', 'Elements'), fmt(item.numel)],
    [t('数据类型', 'Data type'), item.dtype],
    [
      t('训练时可训练', 'Trainable during training'),
      item.was_trainable == null ? null : item.was_trainable ? t('是', 'Yes') : t('否', 'No'),
    ],
    [
      t('训练时挂载适配器', 'Adapter attached'),
      adapter?.attached_during_training == null
        ? null
        : adapter.attached_during_training
          ? t('是', 'Yes')
          : t('否', 'No'),
    ],
    [
      t('导出状态', 'Export'),
      adapter?.merge_state === 'merged'
        ? t('已合并', 'Merged')
        : adapter?.merge_state === 'separate'
          ? t('独立适配器', 'Separate adapter')
          : null,
    ],
    ['Rank', adapter?.rank],
    ['α', adapter?.alpha],
    [t('缩放', 'Scale'), adapter?.scale],
    ['LoRA A', adapter?.lora_a_shape && dims(adapter.lora_a_shape)],
    ['LoRA B', adapter?.lora_b_shape && dims(adapter.lora_b_shape)],
  ]
  return (
    <>
      <code>{item.module_path ?? item.tensor_id}</code>
      <p>{t('来源 · 权重文件头', 'Source · checkpoint header')}</p>
      {facts.map(
        ([key, value]) =>
          value != null &&
          value !== '—' && (
            <div className="ms-row" key={key}>
              {key}
              <b>{value}</b>
            </div>
          ),
      )}
      {s && (
        <div className="ms-box">
          <strong>{t('训练前后差异', 'Weight changes')}</strong>
          {coverage?.compared_elements != null && (
            <p>
              {t('已比较', 'Compared')} {fmt(coverage.compared_elements)} / {fmt(coverage.total_elements)}{' '}
              {coverage.scope === 'sample' ? t('采样', 'Sampled') : ''}
            </p>
          )}
          {[
            [t('变化元素', 'Changed'), s.changed_count],
            ['ε', s.epsilon],
            ['L2', s.delta_l2],
            [t('相对 L2', 'Relative L2'), s.relative_delta_l2],
            [t('平均绝对差', 'Mean absolute change'), s.mean_abs_delta],
            [t('最大绝对差', 'Max absolute change'), s.max_abs_delta],
          ].map(
            ([key, v]) =>
              typeof v === 'number' && (
                <div className="ms-row" key={key}>
                  {key}
                  <b>{fmt(v)}</b>
                </div>
              ),
          )}
        </div>
      )}
    </>
  )
}

// Only follow links returned by the platform. No synthetic model-specific topology.
function Connections({
  graph,
  t,
  active,
  items,
  select,
}: {
  graph: Graph
  t: Text
  active?: Tensor
  items: Tensor[]
  select: (id: string) => void
}) {
  const nodes = new Map(graph.nodes.map((n) => [n.node_id, n]))
  return (
    <section className="wi-links">
      <h3>{t('模块连接', 'Module connections')}</h3>
      <p>{t('平台按权重文件头解析 · 静态结构', 'Static structure from checkpoint metadata')}</p>
      {graph.nodes.map((n) => {
        const matches = items.filter((i) => n.tensor_ids?.includes(i.tensor_id))
        const incoming = graph.edges
          .filter((e) => e.to_node === n.node_id)
          .map((e) => nodes.get(e.from_node)?.op_type)
        return (
          <div className="wi-edge" key={n.node_id} data-active={!!active && matches.includes(active)}>
            <span>
              {incoming.length ? incoming.join(' + ') + ' → ' : ''}
              <b>{n.op_type}</b>
            </span>
            {matches.length ? (
              matches.map((i) => (
                <button type="button" key={i.tensor_id} onClick={() => select(i.tensor_id)}>
                  {label(i)}
                </button>
              ))
            ) : (
              <code>{n.module_path || n.node_id}</code>
            )}
          </div>
        )
      })}
    </section>
  )
}
type Props = { ctx: Context; analysis?: Analysis; layer: number; prev: () => void; next: () => void }
export function Layer({ ctx, analysis, layer, prev, next }: Props) {
  const { t, m, retry } = ctx
  const caps = m.caps
  const [selected, select] = React.useState('')
  const [cursor, setCursor] = React.useState<string>()
  const [pages, append] = React.useState<Tensor[]>([])
  const [base, setBase] = React.useState(false)
  const layer_index = layer - 1
  const aid = analysis?.analysis_id
  const page = useInspection<TensorPage>(
    ctx,
    'read_weight_tensors',
    aid && caps?.tensor_inventory ? { analysis_id: aid, layer_index, cursor } : null,
  )
  const graph = useInspection<Graph>(
    ctx,
    'read_structure_graph',
    caps?.graph ? { layer_index, view: base ? 'base' : 'trained' } : null,
  )
  const g = graph.value
  const trusted =
    g &&
    g.layer_index === layer_index &&
    g.source === 'checkpoint_header' &&
    g.coverage === 'complete' &&
    g.nodes.length &&
    sameVersion(m, g)
      ? g
      : undefined
  const items = [...pages, ...(page.value?.items ?? [])].filter(
    (i) => i.shape_source === 'checkpoint_header' && i.layer_index === layer_index,
  )
  const item = items.find((i) => i.tensor_id === selected) ?? items[0]
  const diff = canCompare(m, analysis)
  const more = page.value?.next_cursor
  const loading = page.loading || graph.loading
  const error = page.error || graph.error
  return (
    <>
      <div className="ms-scene wi-layer">
        <div className="wi-content">
          {item && aid && <Matrix key={item.tensor_id} ctx={ctx} item={item} aid={aid} diff={diff} />}
          {trusted && (
            <>
              {diff && (
                <div className="wi-switch">
                  {[false, true].map((v) => (
                    <button
                      type="button"
                      key={String(v)}
                      aria-pressed={v === base}
                      onClick={() => setBase(v)}
                    >
                      {v ? t('基础模型连接', 'Base connections') : t('训练后连接', 'Trained connections')}
                    </button>
                  ))}
                </div>
              )}
              <Connections graph={trusted} t={t} active={item} items={items} select={select} />
            </>
          )}
          {base && !trusted && (
            <button type="button" onClick={() => setBase(false)}>
              {t('返回训练后模型', 'Trained model')}
            </button>
          )}
          {loading && <p role="status">{t('正在读取本层数据…', 'Loading layer…')}</p>}
          {error && (
            <p role="status">
              {failure(error, t)}{' '}
              <button type="button" onClick={retry}>
                {t('重新读取', 'Reload')}
              </button>
            </p>
          )}
          {!loading && !error && !item && !trusted && (
            <p role="status">{t('平台未提供本层可核实的数据。', 'No verified data for this layer.')}</p>
          )}
        </div>
        <div className="ms-tools">
          <button
            type="button"
            aria-label={t('上一层', 'Previous layer')}
            disabled={layer === 1}
            onClick={prev}
          >
            ‹
          </button>
          <b>
            {layer} / {m.layers}
          </b>
          <button
            type="button"
            aria-label={t('下一层', 'Next layer')}
            disabled={layer === m.layers}
            onClick={next}
          >
            ›
          </button>
        </div>
      </div>
      <aside className="ms-panel" aria-label={t('张量详情', 'Tensor details')}>
        <small>
          {t('层索引', 'Layer index')} · {layer_index}
        </small>
        <h3>{t('权重张量', 'Weight tensors')}</h3>
        <div className="ms-list">
          {items.map((i) => (
            <button
              type="button"
              aria-pressed={i === item}
              title={i.module_path ?? i.tensor_id}
              key={i.tensor_id}
              onClick={() => select(i.tensor_id)}
            >
              {label(i)}
            </button>
          ))}
          {more && more !== cursor && (
            <button
              type="button"
              onClick={() => {
                append(items)
                setCursor(more)
              }}
            >
              {t('加载更多', 'More')}
            </button>
          )}
        </div>
        {item ? (
          <Inventory item={item} t={t} diff={diff} />
        ) : (
          <p>
            {loading
              ? t('读取中…', 'Loading…')
              : t('未获取到已核实的张量。', 'No verified tensors available.')}
          </p>
        )}
      </aside>
    </>
  )
}
