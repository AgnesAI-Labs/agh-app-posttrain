import { priceQuote, placementEvidence } from '../contracts/placement-evidence.js'
import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { Id } from '../cloud/contracts.js'
import { object } from '../contracts/queries.js'
import { safeObject } from '../training/contracts.js'
import { publicEvidence } from '../contracts/evidence.js'
import { redact } from './failures.js'
import type { GetJson } from '../adapters/public-api.js'
const choice = (a: string[]) => Type.Optional(Type.Union(a.map((v) => Type.Literal(v))))
const offset = Type.Optional(Type.Integer({ minimum: 0, maximum: 100000 })),
  limit = Type.Optional(Type.Integer({ minimum: 1, maximum: 200 }))
const fields = {
  list_training_resources: {},
  list_resource_pools: { purpose: choice(['training', 'deployment', 'evaluation']) },
  list_workloads: {
    kind: choice(['training', 'deployment', 'evaluation']),
    status: choice(['active', 'queued', 'running', 'terminal', 'failed']),
    site: Type.Optional(Type.String({ maxLength: 64 })),
    createdFrom: Type.Optional(Type.String({ maxLength: 40 })),
    createdTo: Type.Optional(Type.String({ maxLength: 40 })),
    offset,
    limit,
  },
  list_benchmark_resource_profiles: {},
  list_benchmark_leases: {
    status: choice(['active', 'released']),
    unboundOnly: Type.Optional(Type.Boolean()),
    offset,
    limit,
  },
}
export function computeQueries() {
  return Object.entries(fields).map(([name, properties]) => ({
    name,
    description:
      'Read authorized compute catalogs and unified task pages. Preserve unknown capacity and prices as null, telemetry freshness, supported card counts, reasons and server pagination. Does not allocate, reserve, retry or submit.',
    inputSchema: Type.Object({ projectId: Id, ...properties }, { additionalProperties: false }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  }))
}
const pick = (v: unknown, keys: string[]) =>
  Object.fromEntries(
    Object.entries(safeObject(v ?? {}, keys)).map(([k, v]) => [k, typeof v === 'string' ? redact(v) : v]),
  )
const strings = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((v) => typeof v === 'string')
        .slice(0, 128)
        .map((v) => redact(v).slice(0, 256))
    : []
export async function computeQuery(name: string, input: unknown, get: GetJson, signal?: AbortSignal) {
  const tool = computeQueries().find((t) => t.name === name)
  if (!tool || !Value.Check(tool.inputSchema, input)) throw Error('INVALID_ARGUMENTS')
  const a = input as Record<string, unknown> & {
      projectId: string
      offset?: number
      limit?: number
      createdFrom?: string
      createdTo?: string
    },
    params = new URLSearchParams()
  for (const k of Object.keys(a)) if (k !== 'projectId') params.set(k, String(a[k]))
  for (const k of ['createdFrom', 'createdTo'])
    if (a[k] && !Number.isFinite(Date.parse(String(a[k])))) throw Error('INVALID_ARGUMENTS')
  if (a.createdFrom && a.createdTo && Date.parse(a.createdFrom) >= Date.parse(a.createdTo))
    throw Error('INVALID_ARGUMENTS')
  const suffix = {
    list_training_resources: 'training-resources',
    list_resource_pools: 'resource-pools',
    list_workloads: 'workloads',
    list_benchmark_resource_profiles: 'benchmark/resource-profiles',
    list_benchmark_leases: 'benchmark/leases',
  }[name as keyof typeof fields]
  const d = object(
    await get(`/v1/projects/${a.projectId}/${suffix}${params.size ? '?' + params : ''}`, signal),
  )
  if (d.projectId !== undefined && d.projectId !== a.projectId) throw Error('UPSTREAM_PROJECT_MISMATCH')
  if (!Array.isArray(d.items) || d.items.length > 1000) throw Error('UPSTREAM_CONTRACT_MISMATCH')
  if (
    ['list_workloads', 'list_benchmark_leases'].includes(name) &&
    (d.items.length > (a.limit ?? 50) ||
      (d.nextOffset !== null &&
        (!Number.isSafeInteger(d.nextOffset) || Number(d.nextOffset) <= (a.offset ?? 0))))
  )
    throw Error('UPSTREAM_PAGE_INVALID')
  const result: Record<string, unknown> = {
    ...pick(d, [
      'projectId',
      'observedAt',
      'defaultSite',
      'siteRestricted',
      'defaultGpuCount',
      'defaultProfile',
      'leaseRequired',
      'billingBasis',
      'capacityState',
      'capacityReason',
      'offset',
      'nextOffset',
    ]),
    items: d.items.map((raw) => {
      const r = object(raw)
      if (name === 'list_training_resources')
        return { ...pick(r, ['site', 'engineType', 'gpuCount', 'gpuModel']), price: priceQuote(r.price) }
      if (name === 'list_resource_pools')
        return {
          ...pick(r, [
            'poolId',
            'purpose',
            'site',
            'engineType',
            'status',
            'healthStatus',
            'freshness',
            'observedAt',
            'unavailableReason',
          ]),
          gpuModels: strings(r.gpuModels),
          supportedGpuCounts: Array.isArray(r.supportedGpuCounts)
            ? r.supportedGpuCounts.filter(Number.isSafeInteger).slice(0, 65)
            : [],
          capacity: pick(r.capacity, [
            'gpuTotal',
            'gpuAllocatable',
            'gpuAllocated',
            'gpuAvailable',
            'cpuTotal',
            'cpuAvailable',
            'memoryTotalGb',
            'memoryAvailableGb',
          ]),
          queue: pick(r.queue, ['queuedCount', 'projectQueuedCount', 'projectRunningCount']),
          prices: Array.isArray(r.prices) ? r.prices.slice(0, 128).map(priceQuote) : [],
        }
      if (name === 'list_benchmark_resource_profiles')
        return {
          ...pick(r, [
            'resourceProfile',
            'isDefault',
            'cpu',
            'memoryGb',
            'memoryUnit',
            'gpu',
            'supported',
            'available',
            'maxAllocatableShards',
            'unavailableReason',
          ]),
          gpuModels: strings(r.gpuModels),
          price: priceQuote(r.price),
        }
      if (name === 'list_benchmark_leases')
        return pick(r, [
          'leaseId',
          'runId',
          'profile',
          'state',
          'status',
          'expiresAt',
          'expired',
          'releaseRequested',
          'bound',
          'cloudJobId',
          'selectable',
          'cpu',
          'memoryGb',
          'gpu',
        ])
      if (
        typeof r.workloadId !== 'string' ||
        !['training', 'deployment', 'evaluation'].includes(String(r.kind))
      )
        throw Error('UPSTREAM_JOB_MISMATCH')
      return {
        ...pick(r, [
          'workloadId',
          'benchmarkName',
          'modelVersionId',
          'kind',
          'name',
          'state',
          'phase',
          'terminal',
          'createdAt',
          'finishedAt',
          'resourceReleasedAt',
          'releasedAt',
          'benchmarkVersionId',
          'observedAt',
          'traceId',
          'resourceProfile',
        ]),
        ...placementEvidence(r),
        progress: pick(r.progress, ['unit', 'completed', 'total', 'percent', 'observedAt']),
        queue:
          r.queue == null
            ? null
            : pick(r.queue, [
                'state',
                'scope',
                'position',
                'jobsAhead',
                'waitSeconds',
                'estimatedWaitSeconds',
                'reason',
                'observedAt',
              ]),
        reason: publicEvidence(r.reason),
      }
    }),
  }
  if (d.summary) {
    const s = object(d.summary)
    result.summary = {
      ...pick(s, ['total', 'active', 'queued', 'running', 'terminal', 'failed']),
      byKind: pick(s.byKind, ['training', 'deployment', 'evaluation']),
    }
  }
  if (d.capacity) result.capacity = publicEvidence(d.capacity)
  if (d.schedulingPolicy) result.schedulingPolicy = pick(d.schedulingPolicy, ['mode', 'preemptionEnabled'])
  return result
}
