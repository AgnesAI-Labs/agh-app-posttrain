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
    const queries = source.id === 'project' ? [source.query, 'read_model_quota'] : [source.query]
    const statuses = [...queries, 'read_training_inputs'].map((q) => state.evaluationOptions?.[q])
    const more = queries.filter((q) => {
      const page = q === source.query ? source.catalog : cached(state, q, args.projectId)
      return page?.next_page != null
    })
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
      loading: statuses.includes('loading'),
      unavailable: statuses.includes('unavailable'),
      hasMore: more.length > 0,
      onVisit: () => {
        if (source.id === 'project')
          for (const q of queries) if (state.evaluationOptions?.[q] !== 'loading') onOptions?.(q, false, true)
      },
      onRefresh: () => {
        onOptions?.('read_training_inputs')
        for (const q of queries) onOptions?.(q)
      },
      onMore: () => {
        for (const q of more) onOptions?.(q, true)
      },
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
