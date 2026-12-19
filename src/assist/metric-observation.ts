import { invoke } from '../queries/project.js'
import { appendMetrics } from '../metric-replies.js'
import type { RequestApi } from '../training/http.js'
import type { TaskTarget } from './monitor.js'

type Row = Record<string, unknown> & {
  state?: string
  metricSummaries?: Parameters<typeof appendMetrics>[1]
  replyCharts?: Parameters<typeof appendMetrics>[2]
}

// Supplemental telemetry cannot change task state or block the terminal receipt.
// Use the same scoped, read-only projections as explicit MCP queries.
export async function enrichMetrics(api: RequestApi, target: TaskTarget, result: Row, signal: AbortSignal) {
  const { projectId, kind, taskId } = target
  if (
    kind === 'evaluation' ||
    ['pending', 'queued', 'accepted', 'waiting_resources', 'scheduling'].includes(result.state ?? '')
  )
    return
  const budget = AbortSignal.any([signal, AbortSignal.timeout(4000)])
  // A transport may resolve late or ignore abort. Keep the status path bounded.
  const expired = new Promise<undefined>((resolve) => {
    if (budget.aborted) resolve(undefined)
    else budget.addEventListener('abort', () => resolve(undefined), { once: true })
  })
  async function query(name: string, args: Row): Promise<Row | undefined> {
    try {
      const response = invoke(
        'research',
        name,
        { projectId, ...args },
        async (path) => {
          const raw = (await api(path, { signal: budget })) as Row
          if (raw.projectId !== undefined && raw.projectId !== projectId) throw Error('UPSTREAM_JOB_MISMATCH')
          return raw
        },
        budget,
      )
      const data = await Promise.race([response, expired])
      budget.throwIfAborted()
      return data as Row
    } catch {
      signal.throwIfAborted()
      return undefined
    }
  }
  const append = (data?: Row) => {
    if (!data?.metricSummaries) return
    const hasLoss = result.metricSummaries?.some((s: { metric: string }) => s.metric === 'Loss')
    const keep = (s: { metric: string }) => !hasLoss || s.metric !== 'Loss'
    appendMetrics(result, data.metricSummaries.filter(keep), data.replyCharts?.filter(keep) ?? [])
  }
  if (kind === 'deployment') {
    append(
      await query('read_deployment_metrics', {
        deploymentId: taskId,
        metric: ['gpu.utilization', 'gpu.memory.used'],
      }),
    )
    return
  }
  const [trainer, gpu] = await Promise.all([
    query('read_training_observations', { jobId: taskId }),
    query('read_training_gpu_metrics', { jobId: taskId }),
  ])
  append(trainer)
  if (trainer?.round_id && gpu?.roundId !== trainer.round_id) return
  if (trainer?.attempt_id && gpu?.attemptId !== trainer.attempt_id) return
  append(gpu)
}
