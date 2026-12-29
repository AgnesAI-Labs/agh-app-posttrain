import type { OperationContext as ToolContext } from '../operations/context.js'
import type { UiSurface } from '@agnes/protocol'
import type { RunRecord, TrainingRecord, UploadRecord } from './contracts.js'
import { publishWorkbench } from '../workbench.js'
import { brief, bytes, details, displayState } from '../presentation.js'

type Entry = { id: string; label: string; status: string; description: string }
function trainingSteps(record: TrainingRecord): Entry[] {
  const entries: Entry[] = [
    {
      id: 'prepared',
      label: '准备训练',
      status: 'completed',
      description: `${record.spec.modelName} · ${record.spec.datasetName}`,
    },
  ]
  if (record.remoteId)
    entries.push({ id: 'accepted', label: '提交训练', status: 'completed', description: '平台已受理' })
  else if (record.phase !== 'prepared')
    entries.push({
      id: 'submit',
      label: '提交训练',
      status: record.phase === 'submitting' ? 'running' : record.phase === 'unknown' ? 'unknown' : 'failed',
      description: displayState(record.phase),
    })
  if (record.observation) {
    const stages = record.observation.stages as { stage: string; phase: string }[] | undefined
    if (stages?.length)
      for (const [index, stage] of stages.entries())
        entries.push({
          id: `stage-${index}-${stage.stage}`,
          label:
            (
              {
                cpu_prepare: '准备模型和数据',
                gpu_train_export: '训练与导出模型',
                cpu_publish_register: '登记训练模型',
              } as Record<string, string>
            )[stage.stage] ?? '平台训练',
          status: ['succeeded', 'completed', 'done'].includes(stage.phase)
            ? 'completed'
            : stage.phase === 'failed'
              ? 'failed'
              : ['cancelled', 'canceled'].includes(stage.phase)
                ? 'cancelled'
                : ['queued', 'pending'].includes(stage.phase)
                  ? 'queued'
                  : 'running',
          description: displayState(stage.phase),
        })
    else
      entries.push({
        id: 'train',
        label: '平台训练',
        status:
          record.phase === 'succeeded'
            ? 'completed'
            : record.phase === 'failed'
              ? 'failed'
              : ['cancelled', 'canceled'].includes(record.phase)
                ? 'cancelled'
                : 'running',
        description: displayState(record.phase),
      })
  }
  if (record.cancellation !== 'none')
    entries.push({
      id: 'cancel',
      label: '取消训练',
      status:
        record.cancellation === 'confirmed'
          ? 'completed'
          : record.cancellation === 'unknown'
            ? 'unknown'
            : record.cancellation === 'requested'
              ? 'completed'
              : 'running',
      description: {
        dispatching: '正在发送取消请求',
        requested: '取消请求已受理',
        unknown: '取消结果待确认',
        confirmed: '训练已取消',
      }[record.cancellation],
    })
  if (record.result)
    entries.push({ id: 'result', label: '读取训练结果', status: 'completed', description: '已取得结果回执' })
  if (record.artifactsState === 'ready' || record.artifacts.length)
    entries.push({
      id: 'artifacts',
      label: '获取训练产物',
      status: 'completed',
      description: `${record.artifacts.length} 份产物`,
    })
  if (record.observation?.gpu && (record.observation.gpu as { state?: string }).state === 'released')
    entries.push({
      id: 'resources',
      label: '释放训练资源',
      status: 'completed',
      description: '平台已观测到显卡释放',
    })
  if (record.artifactsState === 'unavailable')
    entries.push({
      id: 'artifact-read',
      label: '获取训练产物',
      status: 'failed',
      description: '本次读取未完成',
    })
  else if (
    record.lastError &&
    !['unknown', 'rejected'].includes(record.phase) &&
    record.cancellation !== 'unknown'
  )
    entries.push({ id: 'refresh', label: '更新任务信息', status: 'failed', description: '本次更新未完成' })
  return entries
}
function uploadSteps(record: UploadRecord): Entry[] {
  const entries: Entry[] = [
    {
      id: 'prepared',
      label: '检查上传文件',
      status: 'completed',
      description: `${record.spec.name} · ${bytes(record.spec.size)}`,
    },
  ]
  if (record.spec.conversion)
    entries.push({
      id: 'conversion',
      label: record.spec.conversion.inputFormat === 'alpaca-sft-v1' ? '转换评测用例' : '检查评测用例',
      status: 'completed',
      description: `${record.spec.conversion.samples} 条用例`,
    })
  if (record.strategy)
    entries.push({
      id: 'upload',
      label: record.spec.format ? '上传评测数据' : '上传训练数据',
      status:
        record.phase === 'unknown'
          ? 'unknown'
          : record.transferredBytes === record.spec.size
            ? 'completed'
            : record.phase === 'paused'
              ? 'paused'
              : 'running',
      description:
        record.phase === 'unknown'
          ? '上传结果待确认'
          : `${bytes(record.transferredBytes)} / ${bytes(record.spec.size)}`,
    })
  if (record.dataset || ['verifying', 'invalid', 'expired', 'verify_unavailable'].includes(record.phase))
    entries.push({
      id: 'verify',
      label: '平台校验',
      status: record.phase === 'ready' ? 'completed' : record.phase === 'verifying' ? 'running' : 'failed',
      description: displayState(record.phase),
    })
  return entries
}
export function executionSurface(record: RunRecord, id: string, revision: number): UiSurface {
  const components: UiSurface['components'] = [
    { id: 'state', kind: 'status', dataKey: 'state' },
    { id: 'stages', kind: 'steps', dataKey: 'stages' },
  ]
  const stages = (record.kind === 'training' ? trainingSteps(record) : uploadSteps(record)).map((entry) => ({
    ...entry,
    state:
      entry.status === 'completed' || entry.status === 'cancelled'
        ? 'done'
        : entry.status === 'failed'
          ? 'error'
          : 'active',
    ...(entry.id === 'prepared'
      ? {
          checkedAt: record.createdAt,
          details:
            record.kind === 'training'
              ? `项目：${record.spec.projectName}\n模型：${record.spec.modelName}\n训练数据：${record.spec.datasetName}\n目标：${record.spec.goal}\n算力：${JSON.stringify({ site: record.spec.site, gpuModel: record.spec.gpuModel, gpuCount: record.spec.gpuCount, preferredGpuModels: record.spec.preferredGpuModels })}${record.spec.recipeId ? `\n训练配方：${record.spec.recipeId}` : ''}${record.spec.thinkingPolicy ? `\n思考策略：${record.spec.thinkingPolicy}` : ''}${Object.keys(record.spec.trainingOptions ?? {}).length ? `\n训练参数：${JSON.stringify(record.spec.trainingOptions)}` : ''}`
              : `文件：${record.spec.name}\n大小：${bytes(record.spec.size)}`,
        }
      : {}),
    ...(entry.id === 'train' && record.kind === 'training' && record.observedAt
      ? { checkedAt: record.observedAt }
      : {}),
    ...(entry.id === 'artifacts' && record.kind === 'training'
      ? {
          details: record.artifacts
            .slice(0, 20)
            .map((item) => String(item.name))
            .join('\n'),
        }
      : {}),
  }))
  const data: UiSurface['data'] = { state: displayState(record.phase), stages }
  if (record.kind === 'training') {
    const trainer = record.observation?.trainer_summary as {
      global_step?: number
      epoch?: number
      last_loss?: number
      trend?: { step: number; loss: number }[]
    } | null
    const fields: [string, string][] = []
    const metrics: Record<string, number> = {}
    for (const [key, label, value] of [
      ['step', '训练步数', trainer?.global_step],
      ['epoch', 'Epoch', trainer?.epoch],
      ['loss', 'Loss', trainer?.last_loss],
    ] as const) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        fields.push([key, label])
        metrics[key] = value
      }
    }
    if (fields.length) {
      data.metrics = metrics
      components.push(details('metrics', '训练指标', 'metrics', fields))
    }
    if (trainer?.trend?.length) {
      data.loss = trainer.trend.map((point) => ({ step: String(point.step), loss: point.loss }))
      components.push({
        id: 'loss',
        kind: 'chart',
        title: 'Loss 趋势',
        dataKey: 'loss',
        chartType: 'line',
        categoryKey: 'step',
        series: [{ key: 'loss', label: 'Loss' }],
      })
    }
    const progress = record.observation?.progress as {
      global_step?: number
      total_steps?: number
      estimated_finish_at?: string
      as_of?: string
    } | null
    if (
      progress &&
      typeof progress.global_step === 'number' &&
      typeof progress.total_steps === 'number' &&
      progress.total_steps > 0
    ) {
      data.progress = {
        value: Math.min(progress.global_step, progress.total_steps),
        total: progress.total_steps,
        label: `${progress.global_step} / ${progress.total_steps} 步`,
      }
      components.push({ id: 'progress', kind: 'progress', dataKey: 'progress' })
    }
  } else if (record.strategy && record.phase !== 'prepared') {
    data.bytes = {
      label: `已上传 ${bytes(record.transferredBytes)} / ${bytes(record.spec.size)}`,
      value: record.transferredBytes,
      total: record.spec.size,
    }
    components.push({ id: 'bytes', kind: 'progress', dataKey: 'bytes' })
  }
  const asset = record.kind === 'training' ? record.spec.modelName : record.spec.name
  return {
    id,
    revision,
    title: record.kind === 'training' ? '模型训练' : record.spec.format ? '评测数据上传' : '训练数据上传',
    summary: brief(`${displayState(record.phase)} · ${asset}`, 240),
    placement: { inline: false, workbench: true, preferred: 'workbench' },
    actions: [],
    components,
    data,
  }
}

export async function showExecution(context: ToolContext, record: RunRecord) {
  return publishWorkbench(context, { executions: [record] })
}
