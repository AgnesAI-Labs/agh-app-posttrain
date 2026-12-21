import { createElement as h } from 'react'
import { ModelPicker, type ModelGroup } from './model-picker.js'
import { assetOptions, cached, type Row } from './visual-model.js'
import type { Copy } from './messages.js'

export function TrainingModelPicker({
  state,
  args,
  busy,
  onChange,
  onOptions,
  t,
}: {
  state: Row
  args: Row
  busy: boolean
  onChange(value?: string): void
  onOptions?(query: string, append?: boolean, ensure?: boolean): void
  t: Copy
}) {
  const base = (state.catalogs ?? []).find(
    (c: Row) => c.query === 'list_base_models' && c.args?.availability === 'prepared',
  )?.value
  const sources = [
    { id: 'base' as const, label: '平台基础模型', query: 'list_base_models', catalog: base },
    {
      id: 'project' as const,
      label: '项目模型',
      query: 'list_project_models',
      catalog: cached(state, 'list_project_models', args.projectId),
    },
  ]
  const groups: ModelGroup[] = sources.map((source) => {
    const status = state.evaluationOptions?.[source.query],
      inputs = state.evaluationOptions?.read_training_inputs
    return {
      id: source.id,
      label: source.label,
      options: assetOptions('modelId', state, args, t, source.id)
        .filter((o): o is Row & { value: string } => typeof o.value === 'string')
        .map((option) => {
          const model = source.catalog?.items?.find((row: Row) => row.id === option.value) ?? {},
            ready = Date.parse(model.ready_at ?? '')
          return {
            ...option,
            model: {
              ...model,
              id: option.value,
              name: model.name ?? option.label,
              source: source.id === 'base' ? '平台基础模型' : '项目模型版本',
              shortId: String(option.value).slice(0, 8),
              readyTime: Number.isFinite(ready) ? ready : null,
            },
          }
        }),
      loading: status === 'loading' || inputs === 'loading',
      unavailable: status === 'unavailable' || inputs === 'unavailable',
      hasMore: source.catalog?.next_page != null,
      onVisit: () => {
        if (source.id === 'project' && status !== 'loading') onOptions?.(source.query, false, true)
      },
      onRefresh: () => {
        onOptions?.('read_training_inputs', false, inputs === 'ready')
        onOptions?.(source.query)
      },
      onMore: () => onOptions?.(source.query, true),
    }
  })
  return h(
    'div',
    { className: 'pt-studio-field pt-training-model-picker' },
    h('label', { htmlFor: 'pt-field-modelId' }, t('基础模型')),
    h(ModelPicker, {
      id: 'pt-field-modelId',
      value: args.modelId,
      groups,
      initialGroup:
        args.modelId && !base?.items?.some((row: Row) => row.id === args.modelId) ? 'project' : 'base',
      disabled: busy,
      onChange,
      t,
      placeholder: '选择基础模型',
      emptyLabel: '当前分类暂无可训练模型。',
      listLabel: '可训练的模型',
    }),
  )
}
