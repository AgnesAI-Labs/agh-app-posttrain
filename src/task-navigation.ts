import { createHash } from 'node:crypto'
import type { BoundWakes } from '@agnes/extension-api'
import { trainingTerminal, type RunRecord } from './training/contracts.js'
import { done, type CloudRecord } from './cloud/contracts.js'
import { parseTaskTarget, type TaskTarget } from './task-target.js'
import { assistLocale, taskSummary, type AssistLocale } from './assist/locale.js'

const outcomes = new Map([
  ['succeeded', ['已成功', 'Succeeded']],
  ['completed', ['已完成', 'Completed']],
  ['ready', ['已就绪', 'Ready']],
  ['failed', ['已失败', 'Failed']],
  ['cancelled', ['已取消', 'Cancelled']],
  ['canceled', ['已取消', 'Cancelled']],
  ['deleted', ['已删除', 'Deleted']],
  ['expired', ['已过期', 'Expired']],
  ['released', ['已释放', 'Released']],
  ['retired', ['已下线', 'Retired']],
])

type Observation = Record<string, unknown> | null
type WakeInput = Parameters<BoundWakes['enqueue']>[0]

export function customCardsSupported(version?: string) {
  // The manifest admits 5.x. Treat missing, malformed and prerelease versions conservatively.
  const match = /^5\.(0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\+[\w.-]+)?$/.exec(version ?? '')
  return !!match && Number(match[1]) >= 32
}

type Facts = Record<string, unknown>
type Summary = { detail?: string; secondary?: string; progress?: number }
const obj = (v: unknown): Facts => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Facts) : {})
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0
const metric = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const display = (v: number) => String(Number(v.toPrecision(5)))
const pair = (a: unknown, b: unknown): b is number => count(a) && count(b) && b > 0 && a <= b
const rows = (v: unknown): Facts[] => (Array.isArray(v) ? v.map(obj) : [])
function percentage(completed: unknown, total: unknown, reported: unknown) {
  if (count(completed) && count(total) && !pair(completed, total)) return
  if (metric(reported) && reported >= 0 && reported <= 100) {
    if (
      !count(completed) ||
      !pair(completed, total) ||
      Math.abs((completed / total) * 100 - reported) < 0.011
    )
      return Math.min(reported < 100 ? 99.99 : 100, Number(reported.toFixed(2)))
  }
  if (count(completed) && pair(completed, total))
    return Math.min(completed < total ? 99.99 : 100, Number(((completed / total) * 100).toFixed(2)))
}

const stages = new Map([
  ['preparing_model', ['准备模型', 'Preparing model']],
  ['checking_data', ['检查数据', 'Checking data']],
  ['waiting_resources', ['等待资源', 'Waiting for resources']],
  ['training', ['训练中', 'Training']],
  ['delivering', ['交付模型', 'Delivering model']],
  ['queued', ['排队中', 'Queued']],
  ['starting', ['启动中', 'Starting']],
  ['preparing', ['准备中', 'Preparing']],
  ['verify_cache', ['校验缓存', 'Checking cache']],
  ['verified', ['校验完成', 'Verified']],
  ['deleting', ['停止服务中', 'Stopping service']],
  ['ready', ['服务已就绪', 'Service ready']],
])

// Keep only display facts. The iframe never receives the full observation or any endpoint.
function detailFor(kind: TaskTarget['kind'], data: Observation, zh: boolean, finished: boolean): Summary {
  if (!data) return {}
  // The cloud executor keeps the verified workload under aggregate. Training
  // jobs already merge it with attempt-scoped telemetry in mergeTrainingObservation.
  const aggregate = obj(data.aggregate)
  if (kind !== 'training' && aggregate.kind === kind) data = { ...data, ...aggregate }
  const p = obj(data.progress),
    parts: string[] = []
  const rawPhase = data.phase ?? data.state
  const phase = typeof rawPhase === 'string' ? rawPhase : ''
  const stage =
    !finished && (phase !== 'ready' || kind === 'deployment') ? stages.get(phase)?.[zh ? 0 : 1] : undefined
  let secondary: string | undefined, progress: number | undefined
  const metrics = rows(data.metrics)
  if (kind === 'training') {
    const trainer = obj(data.trainer_summary)
    const steps = p.unit === 'steps'
    const step = (steps ? p.completed : undefined) ?? p.global_step ?? trainer.global_step
    const total = (steps ? p.total : undefined) ?? p.total_steps ?? trainer.total_steps
    if (count(step))
      parts.push(
        pair(step, total)
          ? `${step} / ${total}${zh ? ' 步' : ' steps'}`
          : zh
            ? `第 ${step} 步`
            : `Step ${step}`,
      )
    progress = percentage(step, total, steps || (!p.unit && count(p.global_step)) ? p.percent : undefined)
    const summary = obj(rows(data.metricSummaries).find((m) => m.metric === 'Loss')?.latest)
    const point = metric(summary.value)
      ? summary
      : rows(data.lossSeries)
          .filter((m) => count(m.step) && metric(m.value))
          .reduce<Facts>((last, m) => (Number(m.step) > Number(last.step ?? -1) ? m : last), {})
    const fallback = metrics.find((m) => m.name === 'train/loss' && metric(m.value))
    const loss = metric(point.value) ? point.value : (trainer.last_loss ?? fallback?.value)
    const lossStep = metric(point.value)
      ? point.step
      : metric(trainer.last_loss)
        ? trainer.global_step
        : fallback?.step
    if (metric(loss))
      parts.push('Loss ' + display(loss) + (count(lossStep) && lossStep !== step ? ' @' + lossStep : ''))
    secondary = progress !== undefined ? (zh ? '训练步数' : 'Steps') : stage
  } else if (kind === 'evaluation') {
    const scores = obj(data.summaryMetrics),
      cases = p.unit === 'cases'
    const completed = (cases ? p.completed : undefined) ?? data.completedCases
    const total = (cases ? p.total : undefined) ?? data.totalCases
    const unit = zh ? ' 题' : ' cases'
    if (count(completed))
      parts.push((pair(completed, total) ? `${completed} / ${total}` : String(completed)) + unit)
    progress = percentage(completed, total, cases ? p.percent : undefined)
    const exact = metrics.find((m) => m.name === 'exact_match')?.value ?? scores.exact_match
    if (metric(exact) && exact >= 0 && exact <= 1)
      parts.push((zh ? '完全匹配率 ' : 'Exact match ') + Number((exact * 100).toFixed(2)) + '%')
    else if (metric(scores.score)) parts.push((zh ? '得分 ' : 'Score ') + display(scores.score))
    if (!count(completed) && count(scores.caseCount)) parts.push(scores.caseCount + unit)
    secondary = progress !== undefined ? (zh ? '评测进度' : 'Cases') : stage
  } else {
    const model =
      typeof data.gpuModel === 'string' && /^[a-zA-Z0-9][-a-zA-Z0-9 ._+()]{0,47}$/.test(data.gpuModel)
        ? data.gpuModel
        : undefined
    if (count(data.gpuCount) && data.gpuCount > 0)
      parts.push(
        model ? `${model} × ${data.gpuCount}` : zh ? `${data.gpuCount} 张 GPU` : `GPU × ${data.gpuCount}`,
      )
    else if (model && data.gpuCount !== 0) parts.push(model)
    const latency = metrics.find((m) => m.name === 'inference.readiness.latency' && m.unit === 'ms')?.value
    // Bytes measure weight transfer only. A ready service can still be a live workload.
    if (!finished && p.unit === 'bytes' && ['preparing', 'verify_cache', 'verified'].includes(phase))
      progress = percentage(p.completed, p.total, p.percent)
    if (progress !== undefined) secondary = zh ? '权重传输' : 'Weight transfer'
    else if (metric(latency) && latency >= 0 && (data.state === 'ready' || phase === 'ready' || !phase))
      secondary = (zh ? '就绪探测 ' : 'Readiness probe ') + display(latency) + ' ms'
    else secondary = stage
  }
  if (!parts.length && secondary === stage && stage) {
    parts.push(stage)
    secondary = undefined
  }
  return {
    ...(parts.length ? { detail: parts.join(' · ') } : {}),
    ...(secondary ? { secondary } : {}),
    ...(progress !== undefined ? { progress } : {}),
  }
}

/** The same lifecycle edge can arrive through a tool and a bound wake.
 * AGH deduplicates by surface ID within the originating conversation. */
export function taskCard(
  value: unknown,
  event: 'accepted' | 'tracking' | 'finished',
  state?: string,
  locale: AssistLocale = 'en',
  observation: Observation = null,
) {
  const target = parseTaskTarget(value)
  if (!target) return
  const zh = locale === 'zh-CN',
    finished = event === 'finished'
  const key = createHash('sha256').update(JSON.stringify(target)).digest('hex').slice(0, 32)
  const status = finished
    ? (outcomes.get(state ?? '')?.[zh ? 0 : 1] ?? (zh ? '已结束' : 'Ended'))
    : event === 'tracking'
      ? zh
        ? '跟踪中'
        : 'Tracking'
      : zh
        ? '已受理'
        : 'Accepted'
  const tone = !finished
    ? 'active'
    : state === 'failed'
      ? 'failure'
      : ['succeeded', 'completed', 'ready'].includes(state ?? '')
        ? 'success'
        : 'neutral'
  // Do not project measurements from an unrelated upstream response.
  const matches = [obj(observation), obj(observation?.aggregate)].every(
    (data) =>
      (data.projectId == null || data.projectId === target.projectId) &&
      (data.workloadId == null || data.workloadId === target.taskId) &&
      (target.kind !== 'training' ||
        [data.id, data.jobId].every((id) => id == null || id === target.taskId)) &&
      (target.kind !== 'deployment' || data.deploymentId == null || data.deploymentId === target.taskId) &&
      (target.kind !== 'evaluation' || data.cloudJobId == null || data.cloudJobId === target.taskId) &&
      (data.kind == null || data.kind === target.kind),
  )
  const summary = detailFor(target.kind, matches ? observation : null, zh, finished)
  const project = target.projectId.slice(0, 8)
  const surface = {
    id: 'pt-' + key + (finished ? '-finished' : '-started'),
    revision: 1 as const,
    title: taskSummary(target.kind, target.taskId, locale),
    placement: { inline: true, workbench: false, preferred: 'inline' } as const,
    actions: [],
  }
  const navigation = {
    label: zh ? '查看任务详情' : 'View task details',
    pageId: 'posttrain-workbench',
    selection: target,
  }
  return (custom: boolean) => ({
    navigation,
    surface: custom
      ? {
          ...surface,
          components: [
            {
              id: 'task',
              kind: zh
                ? ('@agh/posttrain-plugin/task-card-zh@1' as const)
                : ('@agh/posttrain-plugin/task-card-en@1' as const),
              dataKey: 'summary',
              fallback: zh ? '请打开工作台查看任务详情。' : 'Open the workbench for task details.',
              actionIds: [],
            },
          ],
          data: { summary: { kind: target.kind, status, tone, project, locale, ...summary } },
        }
      : {
          ...surface,
          components: [
            {
              id: 'task',
              kind: 'detail-card' as const,
              dataKey: 'summary',
              statusKey: 'status',
              fields: [{ key: 'project', label: zh ? '项目' : 'Project' }],
            },
          ],
          data: { summary: { status, project } },
        },
  })
}

export function runCard(record: RunRecord | CloudRecord, allowStart: boolean) {
  if (!record.remoteId || ['prepared', 'submitting', 'rejected', 'unknown'].includes(record.phase)) return
  if ('kind' in record && record.kind !== 'training') return
  const kind = 'input' in record ? record.input.operation : record.kind
  const projectId = 'input' in record ? record.input.projectId : record.spec.projectId
  const target = { kind, projectId, taskId: record.remoteId }
  const terminal = kind === 'training' ? trainingTerminal.has(record.phase) : done(record.phase)
  const locale = assistLocale(record.locale)
  if (terminal) return taskCard(target, 'finished', record.phase, locale, record.observation)
  if (allowStart) return taskCard(target, 'accepted', undefined, locale, record.observation)
}

type Card = ReturnType<typeof taskCard>
export const toolCard = (card: Card, custom: boolean) =>
  card ? { details: { navigationCard: card(custom) } } : {}

export async function enqueueCard(wakes: BoundWakes, card: Card, input: Omit<WakeInput, 'navigationCard'>) {
  if (!card) return wakes.enqueue(input)
  if (wakes.supportsCustomNavigationCard === true) {
    try {
      return await wakes.enqueue({ ...input, navigationCard: card(true) })
    } catch (error) {
      // A pinned session can predate this component. Only this rejection leaves the key unused.
      const rpc = error as { code?: number; data?: { code?: string } } | null
      if (rpc?.code !== -32602 || rpc.data?.code !== 'UNDECLARED_CUSTOM_COMPONENT') throw error
    }
  } else if (wakes.supportsNavigationCard !== true) return wakes.enqueue(input)
  return wakes.enqueue({ ...input, navigationCard: card(false) })
}
