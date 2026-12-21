import { projectQuery } from '../api/query.js'
import { readClient } from '../api/client.js'
import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { Id } from '../cloud/contracts.js'
import { publicEvidence } from '../contracts/evidence.js'
import { benchmarkImport } from '../contracts/benchmark-import.js'
import { object } from '../contracts/queries.js'
import type { GetJson } from '../adapters/public-api.js'
const optionalInt = (max: number, min = 0) => Type.Optional(Type.Integer({ minimum: min, maximum: max }))
const fields = {
  read_workload_trace: {
    jobId: Type.Optional(Id),
    traceId: Type.Optional(Type.String({ pattern: '^(?!0{32}$)[a-f0-9]{32}$' })),
    offset: optionalInt(1000),
    limit: optionalInt(100, 1),
  },
  read_benchmark_import: { importId: Id },
  read_harness_data_job: { jobId: Id },
  check_benchmark_context: {
    benchmarkVersionId: Type.String({ pattern: '^[a-zA-Z0-9_-]{1,128}$' }),
    targetId: Type.String({ pattern: '^agh-[a-f0-9]{32}$' }),
    caseLimit: optionalInt(50000),
    offset: optionalInt(50000),
    limit: optionalInt(16, 1),
    maxCompletionTokens: optionalInt(262144, 1),
  },
}
export function diagnosticQueries() {
  return Object.entries(fields).map(([name, properties]) => ({
    name,
    description:
      'Read project-scoped diagnostic evidence only. Trace requires exactly one jobId or traceId selector. Context preview does not infer, alter frozen budgets or guarantee chat-template fit. Never follow returned URLs; query each referenced native ID through its typed tool.',
    inputSchema: Type.Object({ projectId: Id, ...properties }, { additionalProperties: false }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  }))
}
const pick = (data: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => data[k] !== undefined).map((k) => [k, publicEvidence(data[k])]))
export async function diagnosticQuery(name: string, input: unknown, get: GetJson, signal?: AbortSignal) {
  const dispatch = projectQuery(fields, name, input, signal)
  const a = object(input) as {
    projectId: string
    importId?: string
    jobId?: string
    traceId?: string
    limit?: number
    offset?: number
    benchmarkVersionId?: string
    targetId?: string
  }
  if (name === 'read_workload_trace' && [a.jobId, a.traceId].filter(Boolean).length !== 1)
    throw Error('ONE_TRACE_SELECTOR_REQUIRED')
  const client = readClient(get)
  const d = object(
    await dispatch({
      read_workload_trace: client.monitoring.trace,
      read_benchmark_import: client.benchmarks.importStatus,
      read_harness_data_job: client.datasets.job,
      check_benchmark_context: client.benchmarks.context,
    }),
  ) as Record<string, unknown> & {
    anchor?: Record<string, unknown>
    status: string
    nextOffset: number | null
    error?: Record<string, unknown>
  }
  if (d.projectId && d.projectId !== a.projectId) throw Error('UPSTREAM_PROJECT_MISMATCH')
  if (name === 'read_benchmark_import') return benchmarkImport(d, String(a.importId), a.projectId)
  if (name === 'read_harness_data_job') {
    if (d.job_id !== a.jobId) throw Error('UPSTREAM_JOB_MISMATCH')
    return {
      jobId: d.job_id,
      ...pick(d, [
        'job_type',
        'created_at',
        'state',
        'phase',
        'attempt',
        'observed_at',
        'poll_after_seconds',
        'progress',
      ]),
      ...(d.error
        ? { error: pick(d.error, ['code', 'message', 'errorNumber', 'causeErrorNumber', 'retryable']) }
        : {}),
    }
  }
  if (name === 'read_workload_trace') {
    if (d.traceId !== null && (typeof d.traceId !== 'string' || !/^(?!0{32}$)[a-f0-9]{32}$/.test(d.traceId)))
      throw Error('UPSTREAM_TRACE_INVALID')
    if (
      d.projectId !== a.projectId ||
      (a.traceId && d.traceId !== a.traceId) ||
      !Array.isArray(d.items) ||
      d.items.length > (a.limit ?? 25) ||
      (d.nextOffset !== null && (!Number.isSafeInteger(d.nextOffset) || d.nextOffset <= (a.offset ?? 0)))
    )
      throw Error('UPSTREAM_TRACE_INVALID')
    const entry = (r: Record<string, unknown>) => {
      if (
        !r ||
        !Value.Check(Id, r.jobId) ||
        ![
          'training',
          'deployment',
          'evaluation',
          'dataset-upload',
          'model-import',
          'benchmark-import',
        ].includes(String(r.kind)) ||
        (d.traceId && r.traceId !== d.traceId)
      )
        throw Error('UPSTREAM_TRACE_INVALID')
      return pick(r, ['kind', 'jobId', 'createdAt', 'traceId'])
    }
    if (a.jobId && d.anchor && d.anchor.jobId !== a.jobId) throw Error('UPSTREAM_JOB_MISMATCH')
    return {
      projectId: a.projectId,
      traceId: d.traceId,
      anchor: d.anchor ? entry(d.anchor) : null,
      items: d.items.map(entry),
      nextOffset: d.nextOffset,
    }
  }
  if (!['estimated', 'unavailable'].includes(d.status) || d.contextIncludesTemplate !== false)
    throw Error('UPSTREAM_CONTEXT_INVALID')
  if (
    d.benchmarkVersionId !== a.benchmarkVersionId ||
    d.targetId !== a.targetId ||
    !Array.isArray(d.items) ||
    d.items.length > (a.limit ?? 16) ||
    (d.nextOffset !== null && (!Number.isSafeInteger(d.nextOffset) || d.nextOffset <= (a.offset ?? 0)))
  )
    throw Error('UPSTREAM_CONTEXT_INVALID')
  return {
    ...pick(d, [
      'benchmarkVersionId',
      'snapshotDigest',
      'targetId',
      'modelVersionId',
      'contextLimit',
      'deploymentMaxCompletionTokens',
      'frozenCompletionTokens',
      'previewCompletionTokens',
      'budgetConflicts',
      'contextIncludesTemplate',
      'selectedCases',
      'offset',
      'nextOffset',
      'status',
      'reason',
      'tokenSource',
    ]),
    items: d.items.map((r: Record<string, unknown>) =>
      pick(r, [
        'caseId',
        'caseNumber',
        'promptTextTokens',
        'estimatedStatus',
        'maxCompletionTokensBeforeTemplate',
        'suggestion',
      ]),
    ),
  }
}
