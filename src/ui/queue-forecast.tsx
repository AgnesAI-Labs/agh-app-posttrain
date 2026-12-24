import * as React from 'react'
import type { Row } from './view-data.js'
import type { Copy } from './messages.js'
import { useLatestEvent } from './effect-scope.js'
import { forecastText } from './queue.js'

export type QueueProps = { value: Row; read: (name: string, args: Row) => Promise<Row>; t: Copy }
export function PoolForecast({ purpose, value, read, t }: QueueProps & { purpose: string }) {
  const { projectId, site, gpuModel, gpuCount } = value
  const query = useLatestEvent(read)
  const [refresh, reload] = React.useReducer((i: number) => i + 1, 0)
  const key = JSON.stringify([purpose, projectId, refresh])
  const [result, set] = React.useState<{ key: string; items: Row[] }>()
  React.useEffect(() => {
    if (!projectId) return
    let current = true
    query('list_resource_pools', { projectId, purpose })
      .then((r) => {
        if (current) set({ key, items: r.items ?? [] })
      })
      .catch(() => {
        if (current) set({ key, items: [] })
      })
    return () => {
      current = false
    }
  }, [key, query, projectId, purpose])
  if (!projectId || result?.key !== key) return null
  const pools = result.items.filter(
    (p) =>
      p.purpose === purpose &&
      p.queue &&
      (!site || p.site === site) &&
      (!gpuModel || !p.gpuModels?.length || p.gpuModels.includes(String(gpuModel))) &&
      (gpuCount == null || !p.supportedGpuCounts?.length || p.supportedGpuCounts.includes(gpuCount)) &&
      (!p.freshness || p.freshness === 'fresh') &&
      p.status !== 'observation_incomplete' &&
      forecastText(p.queue, t),
  )
  if (!pools.length) return null
  const lines = pools.map((p) => (
    <div key={p.poolId}>
      {[p.site, p.poolId].filter(Boolean).join(' / ')} · {forecastText(p.queue ?? {}, t)}
    </div>
  ))
  return (
    <div className="pt-observation-note">
      {lines.length > 1 ? (
        <details>
          <summary>
            {t('资源池排队预估')} · {lines.length}
          </summary>
          {lines}
        </details>
      ) : (
        lines
      )}
      <button type="button" className="pt-task-link" onClick={() => reload()}>
        {t('刷新排队预估')}
      </button>
    </div>
  )
}
