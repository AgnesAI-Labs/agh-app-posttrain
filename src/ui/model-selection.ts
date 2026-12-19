import { Loading } from './loading.js'
import { createElement as h } from 'react'
import { deploymentModels, modelReadyTime } from './model-identity.js'
import type { Row } from './visual-model.js'
import type { Copy } from './messages.js'

export function ModelSelection({
  state,
  projectId,
  modelVersionId,
  t,
  loading,
}: {
  state: Row
  loading?: boolean
  projectId?: string
  modelVersionId?: string
  t: Copy
}) {
  if (!modelVersionId)
    return h(
      'p',
      { className: 'pt-observation-note' },
      t('按就绪时间从新到旧排列；版本 ID 用于区分同名模型。也可从已完成的训练详情直接部署。'),
    )
  if (loading) return h(Loading, { t, shape: 'detail', label: t('正在核对模型版本和训练来源…') })
  const model = deploymentModels(state, projectId).find((r) => r.id === modelVersionId),
    training = model?.training
  const facts = [
    ['完整版本 ID', modelVersionId],
    ...(model
      ? [
          ['模型名称', model.name ?? model.id],
          ['版本来源', t(model.source)],
          ['就绪时间', modelReadyTime(model, t)],
        ]
      : []),
    ...(training
      ? [
          ['训练任务 ID', training.remoteId ?? training.runId],
          ['训练数据集', training.datasetName ?? training.datasetId ?? '—'],
        ]
      : []),
  ]
  return h(
    'section',
    { className: 'pt-model-selection', 'aria-label': t('已选模型版本') },
    h('h3', null, t('已选模型版本')),
    model ? null : h('p', { role: 'status' }, t('当前目录尚未找到此版本，请刷新选项核对。')),
    h(
      'dl',
      null,
      ...facts.map(([label, value]) =>
        h('div', { key: label }, h('dt', null, t(label ?? '')), h('dd', null, value)),
      ),
    ),
    h(
      'p',
      null,
      t(
        training
          ? training.origin === 'platform'
            ? '此版本已与平台训练任务的结果核对。'
            : '此版本已与本工作台的成功训练记录核对。'
          : '训练来源尚未核实；请按完整版本 ID 核对，不能仅凭名称判断。',
      ),
    ),
  )
}
