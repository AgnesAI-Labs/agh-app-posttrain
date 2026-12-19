import { useLatestEvent } from './effect-scope.js'
import { Loading } from './loading.js'
import { createElement as h, useEffect, useState } from 'react'
import type { Row } from './visual-model.js'
import type { Copy } from './messages.js'
import { Facts } from './facts.js'
export function ModelResult({
  projectId,
  modelVersionId,
  query,
  t,
}: {
  projectId: string
  modelVersionId: string
  query: (name: string, args: Row) => Promise<Row>
  t: Copy
}) {
  const [value, setValue] = useState<Row>(),
    [error, setError] = useState('')
  const read = useLatestEvent(query)
  useEffect(() => {
    setValue(undefined)
    setError('')
    let live = true
    read('read_model_training_result', { projectId, modelVersionId })
      .then((r) => {
        if (live) setValue(r)
      })
      .catch(() => {
        if (live) setError('该版本的训练结果暂不可用；基础模型可能没有训练回执。')
      })
    return () => {
      live = false
    }
  }, [projectId, modelVersionId, read])
  return h(
    'section',
    { className: 'pt-task-card' },
    h('h3', null, t('模型训练结果')),
    value
      ? h(
          'div',
          null,
          h(
            'dl',
            null,
            ...[
              ['训练任务 ID', value.jobId],
              ['训练方法', value.method],
              ['基础模型', value.baseModel?.name ?? value.baseModel?.id],
              ['训练数据集', value.dataset?.name ?? value.platform?.dataset_version_id],
              [
                '训练步数',
                (value.metrics as Row | undefined)?.steps ?? (value.metrics as Row | undefined)?.global_step,
              ],
              [
                '最终 Loss',
                (value.metrics as Row | undefined)?.finalLoss ??
                  (value.metrics as Row | undefined)?.final_loss,
              ],
              ['完成时间', value.finishedAt],
              ['模型版本', value.versionId ?? modelVersionId],
            ]
              .filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
              .map(([label, v]) =>
                h('div', { key: String(label) }, h('dt', null, t(String(label))), h('dd', null, String(v))),
              ),
          ),
          h('details', null, h('summary', null, t('完整训练回执')), h(Facts, { value, t })),
        )
      : error
        ? h('p', { role: 'status' }, t(error))
        : h(Loading, { t, shape: 'detail' }),
  )
}
