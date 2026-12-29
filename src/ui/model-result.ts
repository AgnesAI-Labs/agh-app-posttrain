import { useLatestEvent } from './effect-scope.js'
import { Loading } from './loading.js'
import { createElement as h, useEffect, useState } from 'react'
import type { Row } from './visual-model.js'
import type { Copy } from './messages.js'
import type { PlatformWarning } from './view-data.js'
import { ModelThinking } from './thinking-summary.js'
import { Facts } from './facts.js'
export function PlatformNotices({
  warnings,
  t,
  training = false,
}: {
  warnings?: PlatformWarning[]
  t: Copy
  training?: boolean
}) {
  if (!warnings?.length) return null
  return h(
    'div',
    {
      role: 'status',
      className: 'pt-task-notice' + (warnings.some((w) => w.severity !== 'info') ? ' is-warning' : ''),
    },
    training ? h('strong', null, t('训练质量提示')) : null,
    ...warnings.map((w, i) =>
      h(
        'div',
        { key: i },
        w.message,
        training && w.code === 'legacy_model_thinking_data_sparse'
          ? h(
              'p',
              null,
              t(
                '思考样本偏少。建议补充含 reasoning_content 或 <think> 的样本。需要支持直答时，可混入 10%–20% 的直答样本。',
              ),
            )
          : null,
        w.metrics
          ? h(
              'small',
              null,
              ...[
                ['steps', '训练步数'],
                ['finalLoss', '最终 Loss'],
              ].map(([key, label]) =>
                w.metrics?.[key] != null ? ' · ' + t(label) + ' ' + w.metrics[key] : null,
              ),
            )
          : null,
      ),
    ),
  )
}
export function EvaluationDiagnostics({ value, t }: { value?: Row; t: Copy }) {
  if (!value) return null
  const counts = [
    ['thinkingStrippedCases', '已剥离思考'],
    ['incompleteThinkingCases', '思考未完成'],
    ['stopTruncatedThinkingCases', '停止符截断'],
    ['lengthLimitedCases', '长度受限'],
  ].filter(([k]) => Number.isSafeInteger(value[k]))
  if (!counts.length && !value.warnings?.length) return null
  return h(
    'section',
    { className: 'pt-task-card' },
    h('h3', null, t('思考与评分诊断')),
    counts.length ? h('p', null, counts.map(([k, label]) => t(label) + ' ' + value[k]).join(' · ')) : null,
    h(PlatformNotices, { warnings: value.warnings, t }),
  )
}
export function ModelResult({
  projectId,
  modelVersionId,
  warningsOnly = false,
  query,
  t,
}: {
  projectId: string
  modelVersionId: string
  warningsOnly?: boolean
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
  const notices = h(PlatformNotices, { warnings: value?.qualityWarnings, t, training: true })
  if (warningsOnly) return notices
  return h(
    'section',
    { className: 'pt-task-card' },
    h(ModelThinking, { key: projectId + modelVersionId, projectId, modelVersionId, query, t }),
    h('h3', null, t('模型训练结果')),
    notices,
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
