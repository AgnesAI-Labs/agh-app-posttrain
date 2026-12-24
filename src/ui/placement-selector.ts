import { PendingSelect } from './loading.js'
import { createElement as h } from 'react'
import { cached, type Row } from './visual-model.js'
import type { Copy } from './messages.js'
export function Price({ price, t }: { price?: Row | null; t: Copy }) {
  return h(
    'span',
    null,
    !price
      ? t('暂无报价')
      : Number(price.perHour) === 0
        ? t('待定价') + ' · ' + price.currency + ' ' + price.perHour + '/h'
        : `${price.currency} ${price.perHour}/h · ${price.perGpuHour}/GPU/h`,
  )
}
function DeploymentPrice({ rows, value, t }: { rows: Row[]; value: Row; t: Copy }) {
  const filtered = rows.filter(
    (r) =>
      (!value.site || r.site === value.site) &&
      (!value.gpuModel || r.gpuModel === value.gpuModel) &&
      (value.gpuCount === undefined || r.gpuCount === value.gpuCount) &&
      (!value.resourceProfile ||
        value.resourceProfile === 'auto' ||
        r.resourceProfile === value.resourceProfile),
  )
  return h(
    'span',
    null,
    t('卡时参考价'),
    ' · ',
    h(Price, { price: filtered.length === 1 ? filtered[0].price : null, t }),
  )
}
export function PlacementSelector({
  state,
  value,
  mode,
  busy,
  onChange,
  onRefresh,
  t,
}: {
  state: Row
  value: Row
  mode: 'training' | 'deployment'
  busy: boolean
  onChange(v: Row): void
  onRefresh(): void
  t: Copy
}) {
  const query = mode === 'training' ? 'list_training_resources' : 'read_serving_profiles',
    catalog = cached(state, query, value.projectId),
    rows: Row[] = catalog?.items ?? [],
    status = state.evaluationOptions?.[query]
  const unique = (key: string) => [
    ...new Set(
      rows
        .filter(
          (r) =>
            (key === 'site' || !value.site || r.site === value.site) &&
            (key === 'gpuModel' || !value.gpuModel || r.gpuModel === value.gpuModel) &&
            (key === 'gpuCount' || value.gpuCount === undefined || r.gpuCount === value.gpuCount),
        )
        .map((r) => r[key])
        .filter((v) => v !== null && v !== undefined),
    ),
  ]
  const change = (key: string, v: unknown) => {
    const next = { ...value }
    if (v === undefined) delete next[key]
    else next[key] = v
    if (key === 'site') {
      delete next.gpuModel
      delete next.gpuCount
      delete next.preferredGpuModels
    }
    if (key === 'gpuModel') {
      delete next.preferredGpuModels
      if (v && next.gpuCount === 0) delete next.gpuCount
    }
    if (key === 'gpuCount' && v === 0) {
      delete next.gpuModel
      delete next.preferredGpuModels
    }
    if (mode === 'deployment' && key === 'gpuCount') {
      next.resourceProfile =
        (
          { '0': 'cpu-small', '1': 'gpu-1x', '2': 'gpu-2x', '4': 'gpu-4x', '8': 'gpu-8x' } as Record<
            string,
            string
          >
        )[String(v)] ?? 'auto'
    }
    onChange(next)
  }
  const select = (key: string, label: string) =>
    h(
      'div',
      { className: 'pt-studio-field', key },
      h('label', { htmlFor: `pt-compute-${mode}-${key}` }, t(label)),
      h(
        PendingSelect,
        { pending: status === 'loading' },
        h(
          'select',
          {
            id: `pt-compute-${mode}-${key}`,
            value: value[key] ?? '',
            disabled: busy || status === 'loading',
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
              change(
                key,
                e.target.value === ''
                  ? undefined
                  : key === 'gpuCount'
                    ? Number(e.target.value)
                    : e.target.value,
              ),
          },
          h('option', { value: '' }, t(status === 'loading' ? '正在读取项目资源…' : '平台自动选择')),
          ...unique(key).map((v) =>
            h('option', { key: String(v), value: String(v) }, key === 'gpuCount' ? `${v} GPU` : String(v)),
          ),
        ),
      ),
    )
  return h(
    'section',
    { className: 'pt-task-form-section', 'aria-label': t('算力配置') },
    h('h3', null, t('算力配置')),
    h(
      'div',
      { className: 'pt-task-form-grid' },
      select('site', '机房'),
      select('gpuModel', 'GPU 卡型'),
      select('gpuCount', 'GPU 卡数'),
    ),
    status === 'unavailable' ? h('p', { role: 'alert' }, t('资源读取失败，请重试。')) : null,
    h(
      'div',
      { className: 'pt-task-actions' },
      mode === 'deployment' ? h(DeploymentPrice, { rows, value, t }) : null,
      h(
        'button',
        {
          type: 'button',
          className: 'pt-task-link',
          disabled: busy || status === 'loading',
          onClick: onRefresh,
        },
        t('刷新资源'),
      ),
    ),
    h(
      'p',
      { className: 'pt-observation-note' },
      mode === 'training'
        ? t('仅列出项目授权的资源组合。自动分配以平台实际受理为准。')
        : t('仅列出项目授权的资源组合。报价不是结算金额；自动分配以平台实际受理为准。'),
    ),
    h(
      'details',
      null,
      h('summary', null, t('优先卡型（可选）')),
      h(
        'label',
        null,
        t('优先卡型列表（每行一项）'),
        h('textarea', {
          rows: 2,
          value: value.preferredGpuModels?.join('\n') ?? '',
          disabled: busy || !!value.gpuModel,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
            const next = { ...value }
            if (e.target.value.trim())
              next.preferredGpuModels = e.target.value
                .split('\n')
                .map((v: string) => v.trim())
                .filter(Boolean)
            else delete next.preferredGpuModels
            onChange(next)
          },
        }),
      ),
    ),
  )
}
