import type { OperationContext as ToolContext } from '../operations/context.js'
import type { UiSurface } from '@agnes/protocol'
import { labels, states, type CloudRecord } from './contracts.js'
import { publishWorkbench } from '../workbench.js'
import { details, rows } from '../presentation.js'

export function cloudSurface(record: CloudRecord, id: string, revision: number): UiSurface {
  const operation = record.input.operation
  const data = record.observation ?? {}
  const state = states[record.phase] ?? record.phase
  const selected = [
    record.input.site ? `站点：${record.input.site}` : '',
    record.input.framework ? `框架：${record.input.framework}` : '',
    record.input.resourceProfile ? `资源规格：${record.input.resourceProfile}` : '',
    operation === 'deployment' ? `服务保留时间：${record.input.ttlSec ?? 1800} 秒` : '',
    operation === 'freeze-benchmark' && record.input.maxCompletionTokens
      ? `评测输出上限：${record.input.maxCompletionTokens} Token`
      : '',
    operation === 'freeze-benchmark' && record.input.stopSequences !== undefined
      ? `停止条件：${JSON.stringify(record.input.stopSequences)}${(record.input.stopSequences as string[]).length ? '' : '（仅模型 EOS）'}`
      : '',
    record.file ? `文件：${record.file.name}` : '',
  ]
    .filter(Boolean)
    .join('\n')
  const stages: {
    id: string
    label: string
    status: string
    state: string
    description?: string
    checkedAt?: string
    details?: string
  }[] = [
    {
      id: 'prepare',
      label: `准备${labels[operation]}`,
      status: 'completed',
      state: 'done',
      checkedAt: record.createdAt,
      ...(selected ? { details: selected } : {}),
    },
  ]
  if (record.phase !== 'prepared')
    stages.push({
      id: 'execution',
      label: labels[operation],
      status: [
        'succeeded',
        'completed',
        'ready',
        'deleted',
        'expired',
        'active',
        'released',
        'retired',
      ].includes(record.phase)
        ? 'completed'
        : ['failed', 'rejected'].includes(record.phase)
          ? 'failed'
          : record.phase === 'unknown'
            ? 'unknown'
            : 'running',
      state: [
        'succeeded',
        'completed',
        'ready',
        'deleted',
        'expired',
        'active',
        'released',
        'retired',
      ].includes(record.phase)
        ? 'done'
        : ['failed', 'rejected'].includes(record.phase)
          ? 'error'
          : 'active',
      description: state,
      ...(record.observedAt ? { checkedAt: record.observedAt } : {}),
    })
  if (record.lastError)
    stages.push({
      id: 'refresh',
      label: '更新任务信息',
      status: 'failed',
      state: 'error',
      description: '本次更新未完成，可继续核对原任务',
    })
  if (record.cancellation)
    stages.push({
      id: 'cancel',
      label: '取消任务',
      status: record.cancellation === 'confirmed' ? 'completed' : 'running',
      state: record.cancellation === 'confirmed' ? 'done' : 'active',
      description: {
        dispatching: '正在发送取消请求',
        requested: '取消请求已受理',
        unknown: '取消结果待核对',
        confirmed: '任务已取消',
      }[record.cancellation],
    })
  if (data.gpu && typeof data.gpu === 'object' && (data.gpu as { state?: string }).state === 'released')
    stages.push({
      id: 'resources',
      label: '释放训练资源',
      status: 'completed',
      state: 'done',
      description: '平台已观测到显卡释放',
    })
  const components: UiSurface['components'] = [
    { id: 'state', kind: 'status', dataKey: 'state' },
    { id: 'steps', kind: 'steps', dataKey: 'steps' },
  ]
  const view: UiSurface['data'] = { state, steps: stages }
  const byteProgress = ['model-import', 'model-download'].includes(operation)
    ? data.progress
    : operation === 'deployment'
      ? data.weightPreparation
      : undefined
  if (byteProgress && typeof byteProgress === 'object') {
    const progress = byteProgress as Record<string, unknown>,
      total = progress.totalBytes ?? progress.total_bytes
    if (typeof progress.bytes === 'number' && typeof total === 'number' && total > 0) {
      view.bytes = {
        value: Math.min(progress.bytes, total),
        total,
        label: `${progress.bytes} / ${total} 字节`,
      }
      components.push({ id: 'bytes', kind: 'progress', dataKey: 'bytes' })
    }
  }
  if (operation === 'planned-training' && data.progress && typeof data.progress === 'object') {
    const progress = data.progress as Record<string, unknown>
    const fields: [string, string][] = []
    for (const [key, label] of [
      ['global_step', '训练步数'],
      ['total_steps', '总步数'],
      ['epoch', 'Epoch'],
      ['epoch_total', '总 Epoch'],
      ['as_of', '数据更新时间'],
      ['estimated_finish_at', '预计完成时间'],
    ])
      if (typeof progress[key] === 'number' || typeof progress[key] === 'string') fields.push([key, label])
    if (fields.length) {
      view.progressDetails = JSON.parse(JSON.stringify(progress))
      components.push(details('progress-details', '训练进度', 'progressDetails', fields))
    }
    if (
      typeof progress.global_step === 'number' &&
      typeof progress.total_steps === 'number' &&
      progress.total_steps > 0 &&
      progress.global_step >= 0
    ) {
      view.progress = {
        value: Math.min(progress.global_step, progress.total_steps),
        total: progress.total_steps,
        label: `${progress.global_step} / ${progress.total_steps} 步`,
      }
      components.push({ id: 'progress', kind: 'progress', dataKey: 'progress' })
    }
  }
  if (Array.isArray(data.series))
    for (const raw of data.series.slice(0, 5)) {
      const series = raw as { name: string; points: { step: number; value: number }[] }
      if (!series.points?.length) continue
      const key = `metric${components.length}`
      view[key] = series.points.slice(-200).map((point) => ({ step: String(point.step), value: point.value }))
      components.push({
        id: key,
        kind: 'chart',
        title:
          (
            {
              'train/loss': 'Loss 趋势',
              'train/lr': '学习率',
              'train/grad_norm': '梯度范数',
              'eval/loss': '验证 Loss',
            } as Record<string, string>
          )[series.name] ?? '训练指标',
        dataKey: key,
        chartType: 'line',
        categoryKey: 'step',
        series: [{ key: 'value', label: series.name }],
      })
    }
  if (
    operation === 'evaluation' &&
    typeof data.completedCases === 'number' &&
    typeof data.totalCases === 'number' &&
    data.totalCases > 0
  ) {
    view.progress = {
      value: Math.min(data.completedCases, data.totalCases),
      total: data.totalCases,
      label: `${data.completedCases} / ${data.totalCases} 题`,
    }
    components.push({ id: 'progress', kind: 'progress', dataKey: 'progress' })
  }
  if (data.summaryMetrics && typeof data.summaryMetrics === 'object') {
    const summary = data.summaryMetrics as Record<string, unknown>
    const fields = Object.keys(summary).map(
      (key) =>
        [
          key,
          (
            {
              accuracy: '准确率',
              score: '得分',
              passed: '通过题数',
              failed: '未通过题数',
              caseCount: '题目数',
            } as Record<string, string>
          )[key] ?? key,
        ] as [string, string],
    )
    if (fields.length) {
      view.summary = JSON.parse(JSON.stringify(summary))
      components.push(details('summary', '评测结果', 'summary', fields))
    }
  }
  if (operation === 'deployment' && record.phase === 'ready' && typeof data.inferenceUrl === 'string') {
    view.endpoint = {
      address: data.inferenceUrl,
      model: (data.endpoint as { modelName?: string } | undefined)?.modelName ?? '',
    }
    components.push(
      details('endpoint', '模型服务', 'endpoint', [
        ['address', '访问地址'],
        ['model', '模型名称'],
      ]),
    )
  }
  if (operation === 'prepare-data' && data.counts && typeof data.counts === 'object') {
    view.counts = JSON.parse(
      JSON.stringify(
        Object.entries(data.counts).map(([key, value]) => ({
          id: key,
          label:
            (
              { accepted: '通过', rejected: '未通过', total: '总样本', valid: '有效样本' } as Record<
                string,
                string
              >
            )[key] ?? key,
          value,
        })),
      ),
    )
    components.push(
      rows('counts', '数据检查结果', 'counts', [
        ['label', '项目'],
        ['value', '数量', 'number'],
      ]),
    )
  }
  return {
    id,
    revision,
    title: labels[operation],
    summary: state,
    placement: { inline: false, workbench: true, preferred: 'workbench' },
    actions: [],
    components,
    data: view,
  }
}
export async function showCloud(context: ToolContext, record: CloudRecord) {
  return publishWorkbench(context, { cloud: [record] })
}
