type WorkloadArgs = Record<string, unknown> & {
  projectId: string
  kind: Parameters<typeof workloadObservation>[2]
  workloadId: string
  metric?: string[]
  offset?: number
  limit?: number
  to: string
  from: string
}
import { addDeploymentGpu } from '../metric-replies.js'
import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { object } from '../contracts/queries.js'
import { Id, projection } from '../cloud/contracts.js'
import { safeObject } from '../training/contracts.js'
import type { GetJson } from '../adapters/public-api.js'
import { workloadObservation } from '../training/observations.js'
import { diagnosticEvidence, redact } from './failures.js'

const offset = Type.Optional(Type.Integer({ minimum: 0, maximum: 100000 }))
const limit = Type.Optional(Type.Integer({ minimum: 1, maximum: 200 }))
const instant = Type.Optional(Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}T.*Z$' }))
const fields = {
  read_workload_observation: {
    kind: Type.Union(
      ['training', 'deployment', 'evaluation', 'dataset-upload', 'model-import', 'benchmark-import'].map(
        (v) => Type.Literal(v),
      ),
    ),
    workloadId: Id,
  },
  list_evaluations: {
    offset,
    limit,
    state: Type.Optional(
      Type.Union(['queued', 'running', 'completed', 'failed', 'cancelled'].map((v) => Type.Literal(v))),
    ),
  },
  read_evaluation: { cloudJobId: Id },
  read_evaluation_cases: { cloudJobId: Id, offset, limit },
  read_evaluation_logs: { cloudJobId: Id, offset, limit },
  read_evaluation_observations: { cloudJobId: Id },
  read_deployment_logs: { deploymentId: Id, offset, limit },
  read_deployment_metrics: {
    deploymentId: Id,
    from: instant,
    to: instant,
    stepSeconds: Type.Optional(Type.Integer({ minimum: 45, maximum: 3600 })),
    metric: Type.Optional(
      Type.Array(
        Type.Union(
          ['gpu.utilization', 'gpu.memory.used', 'gpu.temperature', 'gpu.memory.free', 'gpu.power'].map((v) =>
            Type.Literal(v),
          ),
        ),
        { maxItems: 5 },
      ),
    ),
  },
}
export function workloadQueries() {
  return Object.entries(fields).map(([name, properties]) => ({
    name,
    description:
      'Read project-scoped workload evidence from the public MCP. Does not submit, retry, scale or cancel work. Keep original states, missing samples and pagination; partial metrics are not a complete evaluation.',
    inputSchema: Type.Object({ projectId: Id, ...properties }, { additionalProperties: false }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  }))
}
const scalars = (value: unknown, keys: string[]) => {
  const data = object(value)
  return Object.fromEntries(
    keys
      .filter((k) => k in data)
      .map((key) => {
        const value = data[key]
        return [
          key,
          typeof value === 'string'
            ? redact(value).slice(0, key === 'responseText' ? 16000 : 2048)
            : safeObject({ value }, ['value']).value,
        ]
      }),
  )
}
function identity(data: Record<string, unknown>, key: string, expected: unknown) {
  if (data[key] !== expected) throw Error('UPSTREAM_JOB_MISMATCH')
}
function page(data: Record<string, unknown>, args: WorkloadArgs) {
  if (
    !Array.isArray(data.items) ||
    data.items.length > 200 ||
    (data.nextOffset !== null &&
      (!Number.isSafeInteger(data.nextOffset) || Number(data.nextOffset) <= (args.offset ?? 0)))
  )
    throw Error('UPSTREAM_PAGE_INVALID')
  return { offset: args.offset ?? 0, nextOffset: data.nextOffset }
}
export async function workloadQuery(name: string, input: unknown, get: GetJson, signal?: AbortSignal) {
  const tool = workloadQueries().find((t) => t.name === name)
  if (!tool || !Value.Check(tool.inputSchema, input)) throw Error('INVALID_ARGUMENTS')
  const args = object(input) as WorkloadArgs,
    base = `/v1/projects/${args.projectId}`,
    query = new URLSearchParams()
  for (const key of ['offset', 'limit', 'state', 'from', 'to', 'stepSeconds'])
    if (args[key] !== undefined) query.set(key, String(args[key]))
  for (const metric of args.metric ?? []) query.append('metric', metric)
  for (const key of ['from', 'to'])
    if (args[key] !== undefined && !Number.isFinite(Date.parse(String(args[key]))))
      throw Error('INVALID_ARGUMENTS')
  if (
    args.from &&
    args.to &&
    (Date.parse(args.to) <= Date.parse(args.from) || Date.parse(args.to) - Date.parse(args.from) > 86400000)
  )
    throw Error('INVALID_ARGUMENTS')
  if (name === 'read_workload_observation')
    return workloadObservation(
      (path, init) => get(path, init?.signal),
      args.projectId,
      args.kind,
      args.workloadId,
      signal ?? new AbortController().signal,
    )
  const evalPath = `${base}/benchmark/v1/eval-jobs`,
    deploymentPath = `${base}/deployments/${args.deploymentId}`
  const paths: Record<string, string> = {
    list_evaluations: evalPath,
    read_evaluation: `${evalPath}/${args.cloudJobId}`,
    read_evaluation_cases: `${evalPath}/${args.cloudJobId}/cases`,
    read_evaluation_logs: `${evalPath}/${args.cloudJobId}/logs`,
    read_evaluation_observations: `${evalPath}/${args.cloudJobId}/observations`,
    read_deployment_logs: `${deploymentPath}/logs`,
    read_deployment_metrics: `${deploymentPath}/metrics`,
  }
  const data = object(await get(paths[name] + (query.size ? '?' + query : ''), signal))
  if (name === 'list_evaluations')
    return {
      ...page(data, args),
      items: (data.items as unknown[]).map((row) =>
        scalars(row, [
          'cloudJobId',
          'runId',
          'state',
          'benchmarkVersionId',
          'targetId',
          'site',
          'executionMode',
          'updatedAt',
          'finishedAt',
          'modelVersionId',
          'benchmarkName',
          'completedCases',
          'totalCases',
          'score',
        ]),
      ),
    }
  const key = args.cloudJobId ? 'cloudJobId' : 'deploymentId'
  identity(data, key, args[key])
  if (name === 'read_evaluation' || name === 'read_evaluation_observations') return projection(data)
  if (name === 'read_deployment_metrics') {
    if (!Array.isArray(data.series) || data.series.length > 128) throw Error('UPSTREAM_METRICS_INVALID')
    const result = {
      ...scalars(data, [
        'deploymentId',
        'traceId',
        'from',
        'to',
        'stepSeconds',
        'aggregation',
        'availabilityReason',
      ]),
      readinessProbe: data.readinessProbe
        ? scalars(data.readinessProbe, ['observedAt', 'latencyMs', 'responseId', 'source'])
        : null,
      series: data.series.map((raw) => {
        const row = object(raw)
        if (!Array.isArray(row.samples) || row.samples.length > 2000) throw Error('UPSTREAM_METRICS_INVALID')
        return {
          ...scalars(row, [
            'name',
            'unit',
            'source',
            'deviceRef',
            'availability',
            'lastObservedAt',
            'sampleCount',
          ]),
          samples: row.samples.map((raw) => {
            const point = object(raw)
            if (
              typeof point.at !== 'string' ||
              !Number.isFinite(Date.parse(point.at)) ||
              typeof point.value !== 'number' ||
              !Number.isFinite(point.value)
            )
              throw Error('UPSTREAM_METRICS_INVALID')
            return { at: point.at, value: point.value }
          }),
        }
      }),
    }
    addDeploymentGpu(result, result, args.projectId)
    return result
  }
  const result = {
    ...scalars(data, [
      key,
      'traceId',
      'state',
      'snapshotDigest',
      'benchmarkVersionId',
      'deploymentId',
      'source',
    ]),
    ...page(data, args),
    items: (data.items as unknown[]).map((raw) => {
      const row = object(raw),
        item: Record<string, unknown> = scalars(
          row,
          name === 'read_evaluation_cases'
            ? [
                'caseId',
                'responseText',
                'reason',
                'score',
                'verdict',
                'shardId',
                'observedModel',
                'finish_reason',
                'latencyMs',
                'responseId',
                'traceRef',
                'traceSource',
              ]
            : [
                'timestamp',
                'at',
                'event',
                'level',
                'phase',
                'stage',
                'code',
                'traceId',
                'requestId',
                'podUid',
                'shardId',
                'ordinal',
                'message',
                'text',
              ],
        )
      if (row.usage) item.usage = scalars(row.usage, ['prompt_tokens', 'completion_tokens', 'total_tokens'])
      if (row.schedulingBlocker)
        item.schedulingBlocker = scalars(row.schedulingBlocker, [
          'code',
          'observedAt',
          'site',
          'servingProfile',
          'source',
          'nextCheckAt',
        ])
      if (row.diagnostic)
        item.diagnostic = diagnosticEvidence(
          scalars(row.diagnostic, [
            'code',
            'errorNumber',
            'retryable',
            'retryAction',
            'retryAfterSeconds',
            'causeCode',
            'causeErrorNumber',
            'stage',
            'message',
            'nextAction',
            'evidenceState',
            'exitCode',
            'upstreamHttpStatus',
            'failedStage',
            'executorStage',
            'errorType',
            'attempts',
          ]),
        )
      if (row.details)
        item.details = scalars(row.details, [
          'bytes',
          'total_bytes',
          'speed_bps',
          'duration_seconds',
          'global_step',
          'loss',
          'epoch',
          'source',
          'unit',
        ])
      return item
    }),
  }
  if (name === 'read_deployment_logs') Object.assign(result, projection(data), { items: result.items })
  return result
}
