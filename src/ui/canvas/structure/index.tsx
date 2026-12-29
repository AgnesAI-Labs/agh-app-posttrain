import * as React from 'react'
import { ThinkingSummary } from '../../thinking-summary.js'
import { copy } from '../../messages.js'
import { Layer } from './block.js'
import { failure, useInspection, sameVersion, canCompare } from './inspection.js'
import type { Analysis } from '../../../queries/weights.js'
import { LoadingOrbit, Orbit } from './orbit.js'
import { useReadScope, useLatestEvent } from '../../effect-scope.js'
import { type Profile, decoder, fmt, layerNo } from './profile.js'
export { default as structureCss } from './structure.css'
type Props = {
  frozen: boolean
  model: string
  read: import('../data.js').Job['readQuery']
  projectId?: string
  version: string
  dark: boolean
  english: boolean
  onClose: () => void
  onProduct: () => void
  onEvaluate: () => void
}
export function Structure(props: Props) {
  const { english, read, projectId, version } = props
  const query = useLatestEvent(read)
  const [retry, refresh] = React.useState(0)
  const [data, set] = React.useState<{ value?: Profile }>()
  const scope = useReadScope(JSON.stringify([version, projectId, props.frozen, retry]))
  React.useEffect(() => {
    set(undefined)
    query('read_model_structure', { projectId, modelVersionId: version })
      .then((result) => {
        if (scope.active)
          set({
            value:
              result.model_version_id === version
                ? decoder(
                    result as import('../../../queries/visual-training.js').StructureSnapshot,
                    props.frozen,
                  )
                : undefined,
          })
      })
      .catch(() => {
        if (scope.active) set({})
      })
  }, [projectId, version, query, scope, props.frozen])
  if (data?.value)
    return <Explorer key={scope.key} {...props} m={data.value} retry={() => refresh((i) => i + 1)} />
  return (
    <section className="pt-ms" data-dark={props.dark}>
      <div className="ms-nav">
        <h2 role="status">
          {data
            ? english
              ? 'Structure unavailable'
              : '暂无模型结构'
            : english
              ? 'Loading structure…'
              : '正在读取模型结构…'}
        </h2>
        {data && (
          <button type="button" onClick={() => refresh((i) => i + 1)}>
            {english ? 'Retry' : '重试'}
          </button>
        )}
      </div>
      {!data && (
        <div className="ms-body ms-loading" aria-hidden="true">
          <div className="ms-scene">
            <LoadingOrbit dark={props.dark} />
          </div>
        </div>
      )}
    </section>
  )
}
function Explorer({
  model,
  m,
  read,
  projectId,
  version,
  retry,
  dark,
  english: en,
  onClose,
  onProduct,
  onEvaluate,
}: Props & { m: Profile; retry: () => void }) {
  const [layer, setLayer] = React.useState(Math.ceil(m.layers / 2))
  const [detail, setDetail] = React.useState(false)
  const hover = React.useRef(0),
    animate = React.useRef(true)
  const scene = React.useRef<HTMLDivElement>(null),
    exit = React.useRef<HTMLButtonElement>(null),
    panel = React.useRef<HTMLElement>(null)
  const t = (zh: string, eng: string) => (en ? eng : zh)
  const name = (n: number) => (en ? `Layer ${layerNo(n)}` : `第 ${layerNo(n)} 层`)
  const step = (d: number) => setLayer((n) => Math.min(m.layers, Math.max(1, n + d)))
  const back = () => {
    if (detail) setDetail(false)
    else onClose()
  }
  const ctx = { m, t, read, projectId, version, retry }
  const enabled = !!(m.caps?.tensor_inventory || m.caps?.weight_diff)
  const request = useInspection<Analysis>(ctx, 'read_weight_analysis', enabled ? {} : null)
  const analysis =
    request.value && sameVersion(m, request.value) && ['partial', 'ready'].includes(request.value.status)
      ? request.value
      : undefined
  const inspect = !!(m.caps?.graph || (m.caps?.tensor_inventory && analysis?.analysis_id))
  const drill = (n: number) => {
    hover.current = 0
    animate.current = false
    setLayer(n)
    if (inspect) setDetail(true)
  }
  React.useLayoutEffect(() => {
    if (scene.current) scene.current.scrollTop = 0
    if (panel.current) panel.current.scrollTop = 0
    if (detail) exit.current?.focus({ preventScroll: true })
    else scene.current?.querySelector('canvas')?.focus({ preventScroll: true })
  }, [detail])
  const methodName =
    m.method === 'freeze'
      ? t('冻结微调', 'Freeze tuning')
      : m.method === 'qlora'
        ? 'QLoRA'
        : m.adapter
          ? 'LoRA'
          : m.method === 'full'
            ? t('全量微调', 'Full')
            : m.method || ''
  const { training, artifact } = m.snapshot
  const reason = request.error ?? (request.value && !analysis ? 'unavailable' : undefined)
  const stats =
    analysis?.layers?.filter(
      (row) =>
        row.stats?.relative_delta_l2 != null &&
        row.comparison_status === 'compared' &&
        row.layer_index < m.layers,
    ) ?? []
  const bindings = [...(m.details.get(layer)?.entries() ?? [])]
  const complete =
    m.meta?.binding_source === 'training_manifest' &&
    m.meta.binding_coverage === 'complete' &&
    m.meta.bound_module_count === m.boundCount
  const summary = m.adapter
    ? [
        m.targets.length ? t('目标类型 ', 'Targets ') + m.targets.join(' · ') : '',
        m.meta?.alpha != null ? 'α ' + m.meta.alpha : '',
        m.meta?.merge_state === 'merged'
          ? t('已合并', 'Merged')
          : m.meta?.merge_state === 'separate'
            ? t('独立适配器', 'Separate adapter')
            : '',
      ]
        .filter(Boolean)
        .join(' / ')
    : ''
  return (
    <section
      className="pt-ms"
      data-dark={dark}
      aria-label={t('模型结构', 'Model structure')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          back()
        }
      }}
    >
      <div className="ms-nav">
        {detail && (
          <button type="button" ref={exit} onClick={back}>
            ‹ {t('模型全景', 'Overview')}
          </button>
        )}
        <h2>{detail ? name(layer) : t('模型结构', 'Model structure')}</h2>
        <div>
          <button type="button" onClick={onProduct}>
            {t('查看产物', 'Output')}
          </button>
          <button type="button" className="ms-primary" onClick={onEvaluate}>
            {t('查看评测', 'Evaluation')}
          </button>
        </div>
      </div>
      <div ref={scene} className="ms-body ms-ready">
        {detail ? (
          <Layer
            key={layer}
            layer={layer}
            ctx={ctx}
            analysis={analysis}
            prev={() => step(-1)}
            next={() => step(1)}
          />
        ) : (
          <>
            <div className="ms-scene">
              <Orbit
                model={m}
                modules={analysis?.other_modules}
                dark={dark}
                english={en}
                layer={layer}
                trained={true}
                drill={drill}
                hover={hover}
                step={step}
                animate={animate.current}
              />
            </div>
            <aside ref={panel} className="ms-panel" aria-label={t('结构详情', 'Structure details')}>
              <small>{[m.type, methodName].filter(Boolean).join(' / ')}</small>
              <h3>{model}</h3>
              <div className="ms-spec">
                <div>
                  {t('网络层数', 'Layers')}
                  <b>{m.layers}</b>
                </div>
                <div>
                  {t('隐藏维度', 'Hidden size')}
                  <b>{fmt(m.width)}</b>
                </div>
                <div>
                  {t('注意力头', 'Heads')}
                  <b>{m.heads ?? '—'}</b>
                </div>
              </div>
              <ThinkingSummary snapshot={m.snapshot} t={(source) => copy(en ? 'en' : 'zh-CN', source)} />
              {m.adapter && m.rank != null && (
                <div className="ms-row">
                  <strong>{methodName}</strong>
                  <b>Rank {m.rank}</b>
                </div>
              )}
              {m.boundCount > 0 && (
                <p>{t('已定位 ' + m.boundCount + ' 个模块', m.boundCount + ' modules located')}</p>
              )}
              {summary && <p>{summary}</p>}
              {m.adapter && m.meta?.binding_coverage && (
                <p>
                  {complete
                    ? t('训练清单 · 完整绑定', 'Training manifest · complete')
                    : m.meta.binding_coverage === 'template_only'
                      ? t('仅配置模板', 'Template only')
                      : t('绑定覆盖未确认完整', 'Full coverage not verified')}
                </p>
              )}
              {m.method === 'freeze' && (m.trainableLayers.size > 0 || m.frozenLayers.size > 0) && (
                <div className="ms-box">
                  <div className="ms-row">
                    {t('解冻层 / 冻结层', 'Trainable / frozen')}
                    <b>
                      {m.meta?.trainable_layer_indices ? m.trainableLayers.size : '—'} /{' '}
                      {m.meta?.frozen_layer_indices ? m.frozenLayers.size : '—'}
                    </b>
                  </div>
                  <div className="ms-row">
                    {name(layer)}
                    <b>
                      {m.trainableLayers.has(layer)
                        ? t('解冻训练', 'Trainable')
                        : m.frozenLayers.has(layer)
                          ? t('冻结', 'Frozen')
                          : '—'}
                    </b>
                  </div>
                </div>
              )}
              {bindings.length > 0 && (
                <details className="wi-summary" open={bindings.length === 1}>
                  <summary>
                    {name(layer)} · {methodName} × {bindings.length}
                  </summary>
                  {bindings.map(([key, b]) => (
                    <div className="ms-box" key={key}>
                      <strong>{key}</strong>
                      {b.lora_a_shape && (
                        <div className="ms-row">
                          A<b>{b.lora_a_shape.join(' × ')}</b>
                        </div>
                      )}
                      {b.lora_b_shape && (
                        <div className="ms-row">
                          B<b>{b.lora_b_shape.join(' × ')}</b>
                        </div>
                      )}
                      {b.params_per_layer != null && (
                        <div className="ms-row">
                          {t('本层模块参数', 'Parameters in layer')}
                          <b>{fmt(b.params_per_layer)}</b>
                        </div>
                      )}
                      {b.was_trainable != null && (
                        <div className="ms-row">
                          {t('原始权重', 'Original weights')}
                          <b>{b.was_trainable ? t('可训练', 'Trainable') : t('冻结', 'Frozen')}</b>
                        </div>
                      )}
                    </div>
                  ))}
                </details>
              )}
              {training?.trainable_ratio != null && (
                <div className="ms-row">
                  {t('训练期可训练比例', 'Trainable during training')}
                  <b>{fmt(training.trainable_ratio * 100)}%</b>
                </div>
              )}
              {artifact?.trainable_params != null && (
                <div className="ms-row">
                  {t('导出后可训练参数', 'Trainable after export')}
                  <b>{fmt(artifact.trainable_params)}</b>
                </div>
              )}
              {training?.trainable_params != null && (
                <div className="ms-box">
                  <div className="ms-row">
                    {t('训练期可训练参数 / 总参数', 'Trainable / total at training')}
                    <b>
                      {fmt(training.trainable_params)} / {fmt(training.total_params)}
                    </b>
                  </div>
                </div>
              )}
              {artifact?.total_params != null && (
                <div className="ms-row">
                  {t('导出参数量', 'Exported parameters')}
                  <b>{fmt(artifact.total_params)}</b>
                </div>
              )}
              {request.loading && <p role="status">{t('读取权重索引…', 'Loading tensor index…')}</p>}
              {reason && (
                <p role="status">
                  {failure(reason, t)}
                  <button type="button" onClick={retry}>
                    {t('重试', 'Retry')}
                  </button>
                </p>
              )}
              {analysis?.comparison_mode === 'single_version' && (
                <p>{t('仅有产物权重，无法对比起始版本。', 'Only output weights are available.')}</p>
              )}
              {analysis?.reason_code === 'on_demand_layer_inspection' && (
                <p>{t('选择层号，按需读取权重。', 'Select a layer to load weights.')}</p>
              )}
              {analysis?.comparison_mode === 'effective_adapter' && (
                <p>{t('对比包含适配器的有效权重。', 'Comparing effective adapter weights.')}</p>
              )}
              <div className="ms-row">
                <b>{t('网络层', 'Layers')}</b>
                {inspect ? t('选择层号查看内部', 'Select to explore') : ''}
              </div>
              <div className="ms-keys">
                {Array.from({ length: m.layers }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={name(n)}
                    aria-current={layer === n}
                    data-bound={m.byLayer.has(n)}
                    data-freeze={
                      m.trainableLayers.has(n) ? 'train' : m.frozenLayers.has(n) ? 'frozen' : undefined
                    }
                    title={m.byLayer.has(n) ? t('已定位适配器模块', 'Adapter binding reported') : undefined}
                    onPointerEnter={() => {
                      hover.current = n
                    }}
                    onPointerLeave={() => {
                      hover.current = 0
                    }}
                    onClick={() =>
                      m.meta?.bindings?.some((b) => b.layer_indices?.length) || m.method === 'freeze'
                        ? setLayer(n)
                        : drill(n)
                    }
                  >
                    {layerNo(n)}
                  </button>
                ))}
              </div>
              {inspect && (
                <button className="ms-primary" type="button" onClick={() => drill(layer)}>
                  {t('展开', 'Open ')}
                  {name(layer)} ›
                </button>
              )}
              {canCompare(m, analysis) && stats.length > 0 && (
                <details className="wi-summary">
                  <summary>{t('各层相对差异', 'Relative change by layer')} · L2</summary>
                  {stats.map((r) => (
                    <div className="ms-row" key={r.layer_index}>
                      <span>{name(r.layer_index + 1)}</span>
                      <b>{fmt(r.stats?.relative_delta_l2)}</b>
                    </div>
                  ))}
                </details>
              )}
            </aside>
          </>
        )}
      </div>
    </section>
  )
}
