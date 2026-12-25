import { projectQuery } from '../api/query.js'
import { readClient } from '../api/client.js'
import { addDeploymentGpu } from '../metric-replies.js'
import { Type } from '@sinclair/typebox'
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
      (
        [
          'training',
          'deployment',
          'evaluation',
          'dataset-upload',
          'model-import',
          'benchmark-import',
        ] as const
      ).map((v) => Type.Literal(v)),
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
            ? redact(value).slice(0, ['responseText', 'scoredResponseText'].includes(key) ? 16000 : 2048)
            : safeObject({ value }, ['value']).value,
        ]
      }),
  )
}
const caseFields = [
  'caseId',
  'responseText',
  'scoredResponseText',
  'thinkingChars',
  'thinkingStripped',
  'thinkingIncomplete',
  'thinkingTruncatedByStop',
  'score',
  'verdict',
  'finish_reason',
]
function identity(data: Record<string, unknown>, key: string, expected: unknown) {
  if (data[key] !== expected) throw Error('UPSTREAM_JOB_MISMATCH')
}
function page(data: Record<string, unknown>, args: { offset?: number }) {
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
  const dispatch = projectQuery(fields, name, input, signal)
  const args = object(input) as Record<string, unknown> & {
    projectId: string
    offset?: number
    from?: string
    to?: string
  }
  for (const key of ['from', 'to'])
    if (args[key] !== undefined && !Number.isFinite(Date.parse(String(args[key]))))
      throw Error('INVALID_ARGUMENTS')
  if (
    args.from &&
    args.to &&
    (Date.parse(args.to) <= Date.parse(args.from) || Date.parse(args.to) - Date.parse(args.from) > 86400000)
  )
    throw Error('INVALID_ARGUMENTS')
  const { evaluations, deployments } = readClient(get)
  const raw = await dispatch({
    read_workload_observation: ({ projectId, kind, workloadId }) =>
      workloadObservation(
        (path, init) => get(path, init?.signal),
        projectId,
        kind,
        workloadId,
        signal ?? new AbortController().signal,
      ),
    list_evaluations: evaluations.list,
    read_evaluation: evaluations.get,
    read_evaluation_cases: evaluations.cases,
    read_evaluation_logs: evaluations.logs,
    read_evaluation_observations: evaluations.observations,
    read_deployment_logs: deployments.logs,
    read_deployment_metrics: deployments.metrics,
  })
  if (name === 'read_workload_observation') return raw
  const data = object(raw)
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
  if (name === 'read_evaluation' && Array.isArray(data.caseResults)) {
    const caseResults = []
    let remaining = 64000
    for (const row of data.caseResults.slice(0, 200)) {
      if (typeof row?.caseId !== 'string' || !row.caseId) continue
      const item = scalars(row, caseFields)
      remaining -= Buffer.byteLength(JSON.stringify(item))
      if (remaining < 0) break
      caseResults.push(item)
    }
    return {
      ...projection(data),
      caseResults,
      caseResultsPartial: caseResults.length < data.caseResults.length,
    }
  }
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
                ...caseFields,
                'reason',
                'shardId',
                'observedModel',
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
