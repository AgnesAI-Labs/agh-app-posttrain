import { PendingSelect } from './loading.js'
import { scorerLabel } from './data-workflow.js'
import { modelShortId } from './model-identity.js'
import { ModelPicker, isModelOption } from './model-picker.js'
import { createElement as h, useState, useEffect } from 'react'
import { localizedModel, assetOptions, type Row } from './visual-model.js'
const fieldChoices: Record<string, string[][]> = {
  role: [
    ['admin', '管理员'],
    ['editor', '编辑者'],
    ['viewer', '查看者'],
  ],
  purpose: [
    ['training', '训练数据'],
    ['evaluation', '评测数据'],
  ],
}
const selectionKeys = new Set([
  'profile',
  'leaseId',
  'catalogId',
  'datasetVersionId',
  'site',
  'framework',
  'startupProfile',
  'resourceProfile',
  'projectId',
  'modelId',
  'modelVersionId',
  'datasetId',
  'recipeId',
  'trainingObjective',
  'updateMethod',
  'sourceRef',
  'localBenchmarkRunId',
  'scorer',
  'deploymentId',
  'benchmarkVersionId',
  'deploymentRunId',
  'benchmarkRunId',
  'leaseRunId',
])
export function Field({
  name,
  value,
  schema = {},
  state,
  args,
  onChange,
  disabled = false,
  loading = false,
  t,
  emptyLabel,
  defaultLabel,
  modelSource = 'all',
  required = false,
  labelOverride,
}: {
  name: string
  value?: unknown
  schema?: Row
  state: Row
  args: Row
  onChange: (value: unknown) => void
  disabled?: boolean
  loading?: boolean
  t: import('./messages.js').Copy
  emptyLabel?: string
  defaultLabel?: string
  modelSource?: 'base' | 'project' | 'all'
  required?: boolean
  labelOverride?: string
}) {
  const { labels } = localizedModel(t)
  const [jsonText, setJsonText] = useState(name === 'messages' && value ? JSON.stringify(value, null, 2) : '')
  useEffect(() => {
    if (name === 'messages') setJsonText(value ? JSON.stringify(value, null, 2) : '')
  }, [name, value])
  const [showDisabled, setShowDisabled] = useState(false)
  const freeEvaluationProfile = false
  const options = assetOptions(name, state, args, t, modelSource),
    choices = options.length
      ? options
      : (['site', 'framework', 'startupProfile', 'resourceProfile'].includes(name)
          ? []
          : (fieldChoices[name] ??
            schema.enum?.map((v: unknown) => [v, v]) ??
            (schema.anyOf ?? [])
              .filter((v: Row) => v.const !== undefined)
              .map((v: Row) => [v.const, v.const]))
        ).map((o: string[]) =>
          Array.isArray(o) ? { value: o[0], label: name === 'scorer' ? scorerLabel(o[0], t) : t(o[1]) } : o,
        )
  const actual = schema.anyOf?.find((s: Row) => s.type !== 'null') ?? schema,
    id = `pt-field-${name}`,
    multi = [
      'goal',
      'successCriteria',
      'constraints',
      'prompt',
      'stopSequences',
      'stop',
      'messages',
    ].includes(name)
  let control: React.ReactNode
  if (name === 'modelVersionId' && args.request?.operation === 'deployment')
    control = h(ModelPicker, {
      id,
      value: typeof value === 'string' ? value : undefined,
      selectedShortId:
        typeof value === 'string' && value ? modelShortId(value, state, args.request?.projectId) : undefined,
      options: options.filter(isModelOption),
      disabled,
      loading,
      onChange,
      t,
      emptyLabel,
    })
  else if (actual.type === 'boolean')
    control = h('input', {
      id,
      type: 'checkbox',
      checked: !!value,
      disabled,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked),
    })
  else if (!freeEvaluationProfile && (selectionKeys.has(name) || choices.length)) {
    control = h(
      'select',
      {
        id,
        value: value ?? '',
        disabled,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value || undefined),
      },
      h(
        'option',
        { value: '' },
        loading
          ? t('正在读取项目资源…')
          : name === 'deploymentId' && options.length && options.every((o) => o.disabled)
            ? t('当前页没有可选服务')
            : options.length || choices.length
              ? (defaultLabel ?? t('请选择'))
              : name === 'projectId'
                ? t('请先刷新项目')
                : t(emptyLabel ?? '暂无可选项，请刷新或先准备资产'),
      ),
      ...(value && !choices.some((o: Row) => String(o.value) === String(value))
        ? [h('option', { key: 'saved', value }, t('已选 · {value}', { value: String(value).slice(0, 12) }))]
        : []),
      ...choices.map((o: Row) =>
        h(
          'option',
          {
            key: String(o.value),
            value: o.value,
            disabled: o.disabled,
            hidden: name === 'deploymentId' && o.disabled && !showDisabled && o.value !== value,
          },
          o.label,
        ),
      ),
    )
  } else {
    const number =
      actual.type === 'number' ||
      actual.type === 'integer' ||
      ['expectedCases', 'ttlSec', 'contextLength', 'maxCompletionTokens', 'maxTokens'].includes(name)
    control = h(multi ? 'textarea' : 'input', {
      id,
      required,
      type: number ? 'number' : name === 'sourceUrl' ? 'url' : 'text',
      rows: multi ? 2 : undefined,
      min: actual.minimum,
      max: actual.maximum,
      maxLength: name === 'stop' ? undefined : actual.maxLength,
      step: actual.type === 'integer' ? 1 : 'any',
      value:
        name === 'messages'
          ? jsonText
          : name === 'stop' && Array.isArray(value)
            ? value.map((s) => (s === '\n' ? '\\n' : s)).join('\n')
            : Array.isArray(value)
              ? value.join('\n')
              : (value ?? ''),
      disabled,
      placeholder:
        name === 'path'
          ? t('输入当前工作区内的文件路径')
          : ['url', 'sourceUrl'].includes(name)
            ? 'https://…'
            : name === 'benchmarkId'
              ? t('选择文件后自动生成')
              : name === 'maxTokens'
                ? t('留空使用服务可用上限')
                : undefined,
      'data-field': `args.${name}`,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        if (name === 'messages') {
          setJsonText(e.target.value)
          if (!e.target.value) {
            e.target.setCustomValidity('')
            onChange(undefined)
            return
          }
          try {
            onChange(JSON.parse(e.target.value))
          } catch {
            e.target.setCustomValidity(t('请输入有效的消息 JSON 数组。'))
            return
          }
          e.target.setCustomValidity('')
          return
        }
        onChange(
          !e.target.value
            ? undefined
            : name === 'stop'
              ? e.target.value.split('\n').map((s) => (s === '\\n' ? '\n' : s))
              : name === 'stopSequences'
                ? e.target.value.split('\n').filter(Boolean)
                : number
                  ? Number(e.target.value)
                  : e.target.value,
        )
      },
    })
  }
  return h(
    'div',
    { className: 'pt-studio-field' },
    h('label', { htmlFor: id }, labelOverride ?? labels[name] ?? name),
    control.type === 'select' ? h(PendingSelect, { pending: loading }, control) : control,
    name === 'deploymentId' && options.some((o) => o.disabled)
      ? h(
          'button',
          {
            type: 'button',
            className: 'pt-task-link',
            'aria-pressed': showDisabled,
            onClick: () => setShowDisabled(!showDisabled),
          },
          showDisabled
            ? t('仅显示可选服务')
            : t('查看不可选服务（{count}）', { count: options.filter((o) => o.disabled).length }),
        )
      : null,
    name === 'stop' ? h('small', null, t('每行一个，最多 4 个。用 \\n 表示换行符。')) : null,
    freeEvaluationProfile
      ? h('small', null, t('可选，仅填写平台已确认的评测规格；留空时使用所选租约规格或由平台选择。'))
      : null,
  )
}
