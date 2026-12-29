import { isThinkingPolicy, thinkingPolicyLabels } from '../contracts/thinking-policy.js'
import { createElement as h, useState } from 'react'
import { statusLabel } from './visual-model.js'
import type { Copy } from './messages.js'
import type { Row } from './view-data.js'
const labels: Record<string, string> = {
  gpuIds: '物理 GPU 标识',
  gpuModel: 'GPU 卡型',
  gpuCount: 'GPU 卡数',
  preferredGpuModels: '优先卡型',
  price: '卡时参考报价',
  perGpuHour: '单卡每小时',
  perHour: '合计每小时',
  currency: '币种',
  failedStage: '失败阶段',
  executorStage: '执行器阶段',
  errorType: '异常类型',
  projectId: '项目 ID',
  projectName: '所属项目',
  modelId: '基础模型 ID',
  modelName: '基础模型',
  datasetId: '训练数据集 ID',
  datasetName: '训练数据集',
  goal: '业务目标',
  successCriteria: '验收条件',
  recipeId: '训练配方',
  thinkingPolicy: '思考策略',
  trainingObjective: '训练目标',
  updateMethod: '参数更新方式',
  trainingOptions: '训练参数',
  effective_options: '实际生效参数',
  learning_rate: '学习率',
  num_train_epochs: '训练 Epoch 配置',
  per_device_train_batch_size: '单卡批量大小',
  max_steps: '最大训练步数',
  lora_rank: 'LoRA Rank',
  versionId: '输出模型版本',
  model_version_id: '输出模型版本',
  modelVersionId: '模型版本',
  inputModelId: '输入模型版本',
  outputModelId: '输出模型版本',
  platform: '平台回执',
  kind: '回执类型',
  manifestSha256: 'Manifest SHA-256',
  manifestVersion: 'Manifest 版本',
  id: '任务 ID',
  runId: '本地任务 ID',
  remoteId: '云任务 ID',
  round_id: '轮次 ID',
  attempt_id: '尝试 ID',
  rounds: '轮次记录',
  attempts: '尝试记录',
  state: '状态',
  status: '状态',
  phase: '阶段',
  stage: '阶段名称',
  stages: '执行阶段',
  aggregate: '聚合观测',
  observed_at: '观测时间',
  observedAt: '观测时间',
  receivedAt: '读取时间',
  createdAt: '创建时间',
  updatedAt: '更新时间',
  startedAt: '开始时间',
  finishedAt: '结束时间',
  poll_after_seconds: '建议轮询间隔（秒）',
  pollAfterSeconds: '建议轮询间隔（秒）',
  trainer_source: '训练器数据来源',
  trainer_state: '训练器观测状态',
  trainer_summary: '训练器摘要',
  telemetry: '采集事件',
  phases: '阶段事件',
  progress: '训练进度',
  global_step: '训练步数',
  total_steps: '总步数',
  completed: '已完成',
  total: '总量',
  percent: '进度百分比',
  unit: '单位',
  last_loss: '最近 Loss',
  loss: 'Loss',
  epoch: '当前 Epoch',
  trend: '训练采样',
  evaluation: '验证采样',
  step: '采样步数',
  log_updated_at: '训练日志更新时间',
  as_of: '进度采样时间',
  availabilityReason: '可用性说明',
  unavailable_reason: '不可用原因',
  reason: '原因',
  reasonCodes: '原因代码',
  source: '数据来源',
  quality: '采样质量',
  gpu: 'GPU 观测',
  devices: '设备采样',
  metrics: '指标',
  resourceClosure: '资源收尾',
  artifactsState: '产物状态',
  artifacts: '产物记录',
  resourceReleasedAt: '资源释放时间',
  resourceReleased: '资源已释放',
  releaseRequested: '已请求释放',
  terminal: '任务已结束',
  samples_retained: '保留历史采样',
  message: '说明',
  code: '错误码',
  traceId: 'Trace ID',
  requestId: '请求 ID',
  details: '事件详情',
  count: '计数',
  timestamp: '事件时间',
  duration_seconds: '耗时（秒）',
  timestamp_ms: '时间戳（毫秒）',
  requestTrace: '请求追踪',
  shards: '分片',
  diagnostics: '诊断',
  resourceTime: '资源时间',
  platformDefaults: '平台默认配置',
}
const values: Record<string, string> = {
  cpu_prepare: '准备模型和数据',
  gpu_train_export: '训练与导出',
  cpu_publish_register: '发布与登记',
  available: '可用',
  unavailable: '不可用',
  missing: '缺测',
  stale: '采样过期',
  fresh: '最新采样',
  partial: '部分数据',
  ok: '正常',
  succeeded: '已完成',
  Succeeded: '已完成',
  Running: '进行中',
  Pending: '等待中',
  'platform-managed-unconfirmed': '平台托管，回收待确认',
  'release-observed': '资源释放已确认',
  'not-requested': '未请求释放',
}
const stateKeys = new Set([
  'state',
  'status',
  'phase',
  'stage',
  'trainer_state',
  'quality',
  'artifactsState',
  'resourceClosure',
])
const hidden = new Set(['receiptRef', 'secretAvailable'])
function title(key: string, t: Copy) {
  return t(labels[key] ?? key)
}
function text(key: string, value: unknown, t: Copy, locale: string) {
  if (value === null || value === undefined || value === '') return t('未提供')
  if (typeof value === 'boolean') return t(value ? '是' : '否')
  if (
    typeof value === 'string' &&
    /(?:_at|At)$/.test(key) &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(Date.parse(value))
  )
    return new Date(value).toLocaleString(locale)
  if (key === 'thinkingPolicy' && isThinkingPolicy(value)) return t(thinkingPolicyLabels[value])
  if (typeof value === 'string' && key === 'trainingObjective')
    return t(
      (
        {
          sft: '监督微调（SFT）',
          cpt: '持续预训练（CPT）',
          dpo: '直接偏好优化（DPO）',
          grpo: '群组相对策略优化（GRPO）',
        } as Record<string, string>
      )[value] ?? value,
    )
  if (typeof value === 'string' && key === 'updateMethod')
    return ({ lora: 'LoRA', qlora: 'QLoRA', full: t('全参数训练') } as Record<string, string>)[value] ?? value
  if (typeof value === 'string' && key === 'kind' && value === 'manifest-receipt')
    return t('模型版本清单回执')
  if (typeof value === 'string' && stateKeys.has(key)) return t(values[value] ?? statusLabel(value))
  return String(value)
}
function ReceiptValue({ name, value, t, locale }: { name: string; value: unknown; t: Copy; locale: string }) {
  const [copied, setCopied] = useState(false),
    [failed, setFailed] = useState(false)
  const copyable = typeof value === 'string' && /(?:^id$|Id$|_id$|Sha256$|Digest$)/.test(name)
  const shown = text(name, value, t, locale)
  return h(
    'div',
    { className: 'pt-receipt-value' },
    h(copyable ? 'code' : 'span', null, shown),
    copyable
      ? h(
          'button',
          {
            type: 'button',
            className: 'pt-receipt-copy',
            'aria-label': t('复制 {field}', { field: title(name, t) }),
            onClick: async () => {
              try {
                await navigator.clipboard.writeText(value)
                setCopied(true)
                setFailed(false)
              } catch {
                setFailed(true)
              }
            },
          },
          t(copied ? '已复制' : '复制'),
        )
      : null,
    failed ? h('span', { role: 'status' }, t('复制失败，请选择文本复制。')) : null,
  )
}
function Group({
  name,
  value,
  t,
  locale,
  expanded = false,
}: {
  name: string
  value: unknown
  t: Copy
  locale: string
  expanded?: boolean
}) {
  const [open, setOpen] = useState(expanded)
  return h(
    'details',
    {
      className: 'pt-receipt-group',
      open,
      onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => setOpen(e.currentTarget.open),
    },
    h(
      'summary',
      null,
      title(name, t),
      Array.isArray(value)
        ? h('span', { className: 'pt-receipt-count' }, t('{count} 条记录', { count: value.length }))
        : null,
    ),
    open ? h(ReceiptObject, { value, t, locale }) : null,
  )
}
function ReceiptObject({
  value,
  t,
  locale,
}: {
  value: unknown
  t: Copy
  locale: string
}): React.ReactElement {
  if (!value || typeof value !== 'object')
    return h('p', { className: 'pt-observation-note' }, text('', value, t, locale))
  if (Array.isArray(value))
    return value.length
      ? h(
          'ol',
          { className: 'pt-receipt-list' },
          ...value.map((item, i) =>
            h(
              'li',
              { key: i },
              typeof item === 'object' && item !== null
                ? h(Group, { name: t('记录 {count}', { count: i + 1 }), value: item, t, locale })
                : h(ReceiptValue, { name: '', value: item, t, locale }),
            ),
          ),
        )
      : h('p', { className: 'pt-observation-note' }, t('暂无记录'))
  const priority = [
    'projectName',
    'modelName',
    'datasetName',
    'recipeId',
    'thinkingPolicy',
    'trainingObjective',
    'updateMethod',
    'goal',
    'successCriteria',
  ]
  const entries = Object.entries(value)
      .sort(
        ([a], [b]) =>
          (priority.includes(a) ? priority.indexOf(a) : priority.length) -
          (priority.includes(b) ? priority.indexOf(b) : priority.length),
      )
      .filter(([key, v]) => v !== undefined && !hidden.has(key)),
    scalars = entries.filter(([, v]) => v === null || typeof v !== 'object'),
    groups = entries.filter(([, v]) => v !== null && typeof v === 'object')
  return entries.length
    ? h(
        'div',
        null,
        scalars.length
          ? h(
              'dl',
              { className: 'pt-receipt-facts' },
              ...scalars.map(([name, v]) =>
                h(
                  'div',
                  { key: name },
                  h('dt', null, title(name, t)),
                  h('dd', null, h(ReceiptValue, { name, value: v, t, locale })),
                ),
              ),
            )
          : null,
        ...groups.map(([name, v]) =>
          h(Group, { key: name, name, value: v, t, locale, expanded: name === 'trainingOptions' }),
        ),
      )
    : h('p', { className: 'pt-observation-note' }, t('暂无记录'))
}
/** Presentation of the existing, sanitized read projection; never fetches or changes task facts. */
export function TrainingReceipt({
  configuration,
  result,
  observation,
  t,
  locale,
}: {
  configuration?: Row
  result?: Row | null
  observation?: Row
  t: Copy
  locale: string
}) {
  return h(
    'details',
    { className: 'pt-receipt' },
    h('summary', null, t('完整配置与结果回执')),
    h('p', { className: 'pt-observation-note' }, t('配置与结果分组展示；观测和技术明细可按需展开。')),
    h(
      'div',
      { className: 'pt-receipt-grid' },
      h(
        'section',
        { 'aria-label': t('训练配置') },
        h('h3', null, t('训练配置')),
        h(ReceiptObject, { value: configuration, t, locale }),
        observation?.trainer_summary?.effective_options
          ? h(Group, {
              name: 'effective_options',
              value: observation.trainer_summary.effective_options,
              t,
              locale,
              expanded: true,
            })
          : null,
      ),
      h(
        'section',
        { 'aria-label': t('结果回执') },
        h('h3', null, t('结果回执')),
        result
          ? h(ReceiptObject, { value: result, t, locale })
          : h('p', { className: 'pt-observation-note' }, t('尚未提供结果回执')),
      ),
    ),
    h(Group, { name: '观测与技术明细', value: observation ?? {}, t, locale }),
  )
}
