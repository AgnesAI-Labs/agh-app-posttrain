import { forecastText } from './queue.js'
import * as React from 'react'
import type { Row } from './view-data.js'
import { useLatestEvent } from './effect-scope.js'
import type { Responses } from '../api/wire.js'
import { PoolForecast } from './queue-forecast.js'
type Estimate = Responses['estimateTrainingSteps'] & {
  queue_forecast?: {
    queue_depth?: number
    max_queue_depth?: number
    jobs_ahead?: number
    estimated_wait_seconds?: number
    estimate_range_seconds?: number[]
  }
}
// Prefer structured values. Older responses put batch settings and sample counts in free-form notes.
function estimateFacts(estimate: Estimate, t: (cn: string, en: string) => string) {
  const fields = new Map<string, string>()
  for (const note of estimate.assumptions ?? []) {
    for (const [, key, value] of note.matchAll(
      /(?:^|[\s,(])([a-z_]+)\s*=\s*(unknown|false|true|\d+(?:\.\d+)?)(?=$|[\s,)])/g,
    )) {
      fields.set(key, value)
    }
  }
  const positive = (key: string) => {
    const n = Number(fields.get(key))
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  const samples = estimate.samples ?? positive('samples')
  const gpus = estimate.gpu_count ?? positive('gpu_count')
  const unknownGpu =
    !gpus &&
    (estimate.unavailable_reason === 'gpu_count_unknown' ||
      fields.get('gpu_count') === 'unknown' ||
      estimate.assumptions?.some((s) => /\bgpu_count_unknown\b/.test(s)))
  const packing = fields.get('packing')
  const facts: [string, string | number][] = []
  if (samples) facts.push([t('训练样本', 'Samples'), t(samples + ' 条', String(samples))])
  if (gpus || unknownGpu) facts.push([t('GPU 卡数', 'GPUs'), gpus ?? t('待分配', 'Pending')])
  const batch = positive('per_device_train_batch_size')
  const accumulation = positive('gradient_accumulation_steps')
  const epochs = positive('num_train_epochs')
  const limit = positive('max_steps')
  if (batch) facts.push([t('单卡批量', 'Batch per GPU'), batch])
  if (accumulation) facts.push([t('梯度累积步数', 'Gradient accumulation steps'), accumulation])
  if (epochs) facts.push([t('训练轮数', 'Epochs'), epochs])
  if (limit) facts.push([t('最大步数', 'Max steps'), limit])
  if (packing === 'true' || packing === 'false')
    facts.push([
      t('样本拼接', 'Packing'),
      packing === 'true' ? t('已启用', 'Enabled') : t('未启用', 'Disabled'),
    ])
  return { facts, unknownGpu }
}
export function TrainingEstimate({
  value,
  defaults,
  read,
  english,
  t: translate,
}: {
  t: import('./messages.js').Copy
  value: Row
  defaults: Row
  read: (name: string, args: Row) => Promise<Row>
  english: boolean
}) {
  const query = useLatestEvent(read)
  const { datasetId, recipeId, projectId, gpuCount } = value
  const options: Row = { ...defaults, ...value.trainingOptions }
  const training_options = Object.fromEntries(
    [
      'num_train_epochs',
      'max_steps',
      'per_device_train_batch_size',
      'gradient_accumulation_steps',
      'packing',
    ].flatMap((k) => {
      const v = options[k]
      return (k === 'packing' ? typeof v === 'boolean' : typeof v === 'number' && Number.isFinite(v) && v > 0)
        ? [[k, v]]
        : []
    }),
  )
  const key =
    datasetId && recipeId && projectId
      ? JSON.stringify({
          projectId,
          dataset_id: datasetId,
          recipe_id: recipeId,
          gpu_count: gpuCount || undefined,
          training_options,
        })
      : undefined
  const [revision, refresh] = React.useReducer((n: number) => n + 1, 0)
  const [data, set] = React.useState<{ key: string; revision: number; estimate?: Estimate }>()
  React.useEffect(() => {
    if (!key) return
    let live = true
    const timer = setTimeout(() => {
      query('estimate_training_steps', JSON.parse(key))
        .then((value) => {
          if (live) set({ key, revision, estimate: value as Estimate })
        })
        .catch(() => {
          if (live) set({ key, revision })
        })
    }, 350)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key, query, revision])
  if (!key) return null
  const current = data?.key === key && revision === data.revision
  const estimate = current ? data.estimate : undefined
  const t = (cn: string, en: string) => (english ? en : cn)
  const info = estimate && estimateFacts(estimate, t)
  const q = estimate?.queue_forecast
  const forecast =
    q &&
    forecastText(
      {
        queueDepth: q.queue_depth,
        maxQueueDepth: q.max_queue_depth,
        jobsAhead: q.jobs_ahead,
        estimatedWaitSeconds: q.estimated_wait_seconds,
        estimateRangeSeconds: q.estimate_range_seconds,
      },
      translate,
    )
  return (
    <div className="pt-observation-note pt-step-estimate">
      <div role="status">
        {!current ? (
          t('正在预估训练步数…', 'Estimating steps…')
        ) : estimate?.estimated_total_steps == null ? (
          info?.unknownGpu && !gpuCount ? (
            t(
              'GPU 卡数由平台自动分配，暂时无法预估步数。可直接提交训练。',
              'The platform will assign GPUs automatically. Step estimates are pending. You can still submit training.',
            )
          ) : (
            t('暂无法预估训练步数', 'Step estimate unavailable')
          )
        ) : (
          <>
            <b>
              {t('预计总步数', 'Estimated steps')} {estimate.estimated_total_steps}
            </b>
            {estimate.steps_per_epoch != null &&
              ' · ' + t('每轮', 'Steps per epoch') + ' ' + estimate.steps_per_epoch}
            {estimate.effective_global_batch_size != null &&
              ' · ' + t('全局批量', 'Global batch') + ' ' + estimate.effective_global_batch_size}
          </>
        )}
      </div>
      {forecast ? (
        <div role="status">
          {forecast}{' '}
          <button type="button" className="pt-task-link" onClick={refresh}>
            {translate('刷新排队预估')}
          </button>
        </div>
      ) : current ? (
        <PoolForecast purpose="training" read={read} value={value} t={translate} />
      ) : null}
      {!!info?.facts.length && (
        <details>
          <summary>{t('预估依据', 'Assumptions')}</summary>
          <dl>
            {info.facts.map(([label, detail]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{detail}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  )
}
