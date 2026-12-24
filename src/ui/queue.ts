import type { Row } from './view-data.js'
import type { Copy } from './messages.js'

const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const join = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ')

function duration(seconds: number, t: Copy) {
  if (seconds < 60) return t('{s} 秒', { s: seconds })
  return [
    t('{m} 分钟', { m: Math.floor(seconds / 60) }),
    seconds % 60 ? t('{s} 秒', { s: seconds % 60 }) : '',
  ]
    .filter(Boolean)
    .join(' ')
}
export function waitEstimate(q: Row, t: Copy) {
  const range = q.estimateRangeSeconds
  if (Array.isArray(range) && range.length === 2 && range.every(count) && range[0] <= range[1]) {
    const [lo, hi] = range
    const minutes = hi >= 60
    const low = minutes ? Math.ceil(lo / 60) : lo,
      high = minutes ? Math.ceil(hi / 60) : hi
    return t(minutes ? '预计等待 {range} 分钟' : '预计等待 {range} 秒', {
      range: low === high ? String(low) : low + '–' + high,
    })
  }
  return count(q.estimatedWaitSeconds) ? t('预计等待') + ' ' + duration(q.estimatedWaitSeconds, t) : ''
}
export function capacityText(q: Row, t: Copy) {
  const depth = q.queueDepth ?? q.queuedCount
  if (!count(depth)) return ''
  const limit = q.maxQueueDepth
  const value = count(limit) ? depth + ' / ' + limit : String(depth)
  return t(count(limit) && depth >= limit ? '队列已满（{value}）' : '当前排队 {value}', { value })
}
export function forecastText(q: Row, t: Copy) {
  return join([
    capacityText(q, t),
    count(q.jobsAhead) && t('前方 {n} 个任务', { n: q.jobsAhead }),
    waitEstimate(q, t),
  ])
}
export function isWaiting(state?: string) {
  return ['queued', 'pending', 'waiting_resources', 'waiting_for_resources', 'waiting'].includes(state ?? '')
}
export function activeQueue(row: Row) {
  const aggregate = row.aggregate
  if (row.terminal || aggregate?.terminal || !isWaiting(row.state ?? aggregate?.state ?? row.phase)) return
  if (row.queue === null || aggregate?.queue === null) return
  const q = aggregate?.queue ?? row.queue
  if (!q || q.position === null) return
  return q
}
export function queueText(row: Row, t: Copy) {
  const q = activeQueue(row)
  if (!q) return ''
  const pos = q.position ?? q.queuePosition
  const first = q.jobsAhead === 0
  const rank =
    count(pos) && pos > 0
      ? t('排队第 {n} 位', {
          n: count(q.queueDepth) && q.queueDepth >= pos ? pos + ' / ' + q.queueDepth : pos,
        })
      : ''
  return join([
    first ? t('已到队首，等待调度') : rank,
    count(q.jobsAhead) && !first && t('前方 {n} 个任务', { n: q.jobsAhead }),
    first && count(q.estimatedWaitSeconds)
      ? t('预计 {s} 秒后启动', { s: q.estimatedWaitSeconds })
      : waitEstimate(q, t),
    count(q.waitSeconds) && t('已等待 {time}', { time: duration(q.waitSeconds, t) }),
  ])
}
export function queueFull(row: Row | null | undefined, t: Copy) {
  if (!row || row.phase === 'unknown') return ''
  const reason = row.observation?.reason ?? row.reason
  const evidence = row.errorEvidence ?? (typeof reason === 'object' ? reason : undefined)
  if (![row.lastError, row.code, evidence?.code].includes('queue_full')) return ''
  const d = evidence?.details ?? row.details
  return join([
    count(d?.queueDepth) && count(d?.maxQueueDepth)
      ? t('队列已满（{value}）', { value: d.queueDepth + ' / ' + d.maxQueueDepth })
      : t('队列已满'),
    count(d?.retryAfterSeconds) ? t('请在 {s} 秒后重试', { s: d.retryAfterSeconds }) : t('请稍后重试'),
  ])
}
