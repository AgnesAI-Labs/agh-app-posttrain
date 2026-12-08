import { object } from '../contracts/queries.js'
import { projection } from '../cloud/contracts.js'
import type { RequestApi } from './http.js'
export async function workloadObservation(api: RequestApi, project: string, kind: 'training' | 'deployment' | 'evaluation', id: string, signal: AbortSignal) {
  const raw = object(await api(`/v1/projects/${project}/workload-observations/${kind}/${id}`, { signal }))
  if (raw.workloadId !== id || raw.kind !== kind || typeof raw.state !== 'string' || typeof raw.terminal !== 'boolean') throw new Error('UPSTREAM_JOB_MISMATCH')
  const value = projection(raw)
  value.workloadId = id; value.kind = kind
  if (Array.isArray(raw.metrics)) value.metrics = raw.metrics.slice(0, 32).map(item => {
    const metric = object(item)
    if (typeof metric.name !== 'string' || metric.name.length > 128 || typeof metric.value !== 'number' || !Number.isFinite(metric.value)) throw new Error('UPSTREAM_METRICS_INVALID')
    return { name: metric.name, value: metric.value, observedAt: typeof metric.observedAt === 'string' ? metric.observedAt.slice(0,128) : null, source: typeof metric.source === 'string' ? metric.source.slice(0,128) : '', ...(typeof metric.step === 'number' ? { step: metric.step } : {}) }
  })
  if (Array.isArray(raw.stages)) value.stages = raw.stages.slice(0,32).map(item => {
    const stage = object(item); return { stage: String(stage.name ?? '').slice(0,128), phase: String(stage.state ?? '').slice(0,64) }
  })
  return value
}
