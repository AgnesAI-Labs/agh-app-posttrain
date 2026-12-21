import { addTrainingGpu } from '../metric-replies.js'
import { placementEvidence } from '../contracts/placement-evidence.js'
import { recipeOptionBounds } from '../contracts/training-options.js'
import { Value } from '@sinclair/typebox/value'
import { Type, type TProperties } from '@sinclair/typebox'
import { object } from '../contracts/queries.js'
import { IntegrationError, type GetJson } from '../adapters/public-api.js'
import { Id, projection } from './contracts.js'
import { trainingLogs, trainingGpu } from '../queries/telemetry.js'
import { failureEvents } from '../queries/failures.js'
import { safeObject, trainingResult } from '../training/contracts.js'

const identifier = Type.String({ pattern: '^[a-zA-Z0-9_-]{1,128}$' })
const tools = {
  read_model_quota: { page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) },
  list_model_import_sources: {},
  list_model_imports: { page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) },
  read_model_import: { importId: Id },
  list_failure_events: {
    traceId: Type.Optional(Type.String({ pattern: '^[a-f0-9]{32}$' })),
    workloadId: Type.Optional(Id),
    cursor: Type.Optional(Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  },
  read_benchmark_generation_default: {
    scorer: Type.Union(
      ['exact-text-v1', 'gsm8k-v1', 'multiple-choice-v1'].map((value) => Type.Literal(value)),
    ),
  },
  list_training_recipes: {},
  read_serving_profiles: {},
  list_deployments: { page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) },
  list_benchmark_catalog: {},
  list_project_benchmarks: { page: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) },
  read_deployment: { deploymentId: Id },
  read_training_logs: { jobId: Id, round_id: Type.Optional(Id) },
  read_training_gpu_metrics: { jobId: Id, round_id: Type.Optional(Id), attempt_id: Type.Optional(Id) },
  read_project_benchmark: { benchmarkId: identifier },
  read_model_training_result: { modelVersionId: Id },
}
export function cloudQueries() {
  return Object.entries(tools).map(([name, fields]) => ({
    name,
    description:
      name === 'list_failure_events'
        ? 'Read retained project failure evidence newest first. Optional traceId/workloadId filters may combine; cursor is the returned nextCursor, limit 1..200. Each event still requires its original operation read scope. Empty results do not prove no historical failures. Never auto-resubmit based on an event.'
        : name === 'read_benchmark_generation_default'
          ? 'Read actual project scorer generation budget and custom-stop support before overriding them. No mutation.'
          : `Read ${name.replaceAll('_', ' ')} from the fixed project API. Read-only; an empty catalog is not available capacity or deployment readiness.`,
    inputSchema: Type.Object({ projectId: Id, ...(fields as TProperties) }, { additionalProperties: false }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  }))
}
const listFields: Record<string, string[]> = {
  list_training_recipes: [
    'recipeId',
    'trainingObjective',
    'updateMethod',
    'datasetFormat',
    'runtimeDigest',
    'optionsRuntimeDigest',
  ],
  read_serving_profiles: [
    'site',
    'startupProfile',
    'framework',
    'resourceProfile',
    'maxTtlSec',
    'contextLengthMin',
    'contextLengthMax',
    'gpuCount',
    'maxCompletionTokens',
    'inferenceReadTimeoutSeconds',
    'allocationMode',
  ],
  list_model_import_sources: ['sourceRef', 'name', 'repository', 'revision', 'license', 'bytes'],
  list_model_imports: ['importId', 'state', 'createdAt', 'traceId', 'error'],
  list_deployments: [
    'deploymentId',
    'model_version_id',
    'modelVersionId',
    'name',
    'state',
    'status',
    'targetId',
    'finishedAt',
    'releasedAt',
    'resourceReleasedAt',
    'observedAt',
    'expiresAt',
  ],
  list_benchmark_catalog: [
    'catalogId',
    'name',
    'sourceRevision',
    'license',
    'split',
    'taskFamily',
    'language',
    'scorer',
    'caseCount',
    'state',
  ],
  list_project_benchmarks: [
    'benchmarkId',
    'name',
    'benchmarkVersionId',
    'snapshotDigest',
    'state',
    'caseCount',
    'scorer',
    'createdAt',
  ],
}

export async function cloudQuery(name: string, input: unknown, get: GetJson, signal?: AbortSignal) {
  if (!(name in tools)) throw new IntegrationError('UNKNOWN_TOOL')
  const args = object(input)
  const fields = { projectId: Id, ...tools[name as keyof typeof tools] }
  if (!Value.Check(Type.Object(fields, { additionalProperties: false }), input))
    throw new IntegrationError('INVALID_ARGUMENTS')
  const projectId = String(args.projectId).toLowerCase()
  const base = `/v1/projects/${projectId}`
  const paths: Record<string, string> = {
    list_failure_events: `${base}/failure-events${(() => {
      const query = new URLSearchParams()
      for (const key of ['traceId', 'workloadId', 'cursor', 'limit'])
        if (args[key] !== undefined) query.set(key, String(args[key]))
      return query.size ? '?' + query : ''
    })()}`,
    read_benchmark_generation_default: `${base}/benchmark/generation-defaults/${args.scorer}`,
    read_model_quota: `${base}/model-quota?page=${args.page ?? 1}`,
    list_model_import_sources: `${base}/model-import-sources`,
    list_model_imports: `${base}/model-imports?page=${args.page ?? 1}`,
    read_model_import: `${base}/model-imports/${args.importId}`,
    list_training_recipes: `${base}/training-recipes`,
    read_serving_profiles: `${base}/serving-profiles`,
    list_deployments: `${base}/deployments?page=${args.page ?? 1}`,
    list_benchmark_catalog: `${base}/benchmark/catalog`,
    list_project_benchmarks: `${base}/benchmark/benchmarks?page=${args.page ?? 1}`,
    read_deployment: `${base}/deployments/${args.deploymentId}`,
    read_training_logs: `${base}/training-jobs/${args.jobId}/logs${args.round_id ? `?round_id=${args.round_id}` : ''}`,
    read_training_gpu_metrics: `${base}/training-jobs/${args.jobId}/metrics${(() => {
      const query = new URLSearchParams()
      for (const key of ['round_id', 'attempt_id']) if (args[key]) query.set(key, String(args[key]))
      return query.size ? '?' + query : ''
    })()}`,
    read_project_benchmark: `${base}/benchmark/benchmarks/${args.benchmarkId}`,
    read_model_training_result: `${base}/benchmark/v1/model-versions/${args.modelVersionId}/training-result`,
  }
  const data = object(await get(paths[name], signal))
  if (name === 'list_failure_events') return failureEvents(data, projectId)
  if (name === 'read_benchmark_generation_default') return generationPolicy(data)
  if (name in listFields) {
    if (!Array.isArray(data.items) || data.items.length > 500) throw new Error('UPSTREAM_CONTRACT_MISMATCH')
    return {
      items: data.items.map((raw) => {
        const row = object(raw)
        const result: Record<string, unknown> = {
          ...safeObject(row, listFields[name]),
          ...placementEvidence(row),
        }
        if (name === 'list_training_recipes' && row.options && typeof row.options === 'object') {
          const options = object(row.options)
          const keys = Object.keys(options).filter(
            (key) =>
              /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) &&
              !/token|api.?key|secret|password|credential|url|command|script/i.test(key),
          )
          result.options = Object.fromEntries(
            keys
              .slice(0, 32)
              .map((key) => [
                key,
                options[key] && typeof options[key] === 'object'
                  ? recipeOptionBounds(options[key])
                  : options[key],
              ]),
          )
        }
        if (name === 'list_benchmark_catalog' && row.generationPolicy)
          result.generationPolicy = generationPolicy(row.generationPolicy)
        if (
          name === 'read_serving_profiles' &&
          row.startupParameters &&
          typeof row.startupParameters === 'object'
        ) {
          const startup = object(row.startupParameters)
          if (startup.context_length && typeof startup.context_length === 'object')
            result.startupParameters = {
              context_length: safeObject(startup.context_length, ['minimum', 'maximum', 'default']),
            }
        }
        if (name === 'read_serving_profiles' && row.context_length && typeof row.context_length === 'object')
          result.context_length = safeObject(row.context_length, [
            'min',
            'max',
            'minimum',
            'maximum',
            'default',
          ])
        return result
      }),
      ...(name === 'list_benchmark_catalog'
        ? {
            scorers: Array.isArray(data.scorers)
              ? data.scorers
                  .filter(
                    (item): item is string =>
                      typeof item === 'string' && /^[a-zA-Z0-9_.@/-]{1,128}$/.test(item),
                  )
                  .slice(0, 64)
              : [],
          }
        : {}),
      ...(data.next_page === null || (Number.isSafeInteger(data.next_page) && Number(data.next_page) > 0)
        ? { next_page: data.next_page }
        : {}),
    }
  }
  if (name === 'read_model_training_result') return trainingResult(data)
  if (name === 'read_training_logs') return trainingLogs(data, args)
  if (name === 'read_training_gpu_metrics') {
    const gpu = trainingGpu(data, args)
    if (
      data.jobId === args.jobId &&
      (!args.round_id || args.round_id === data.roundId) &&
      (!args.attempt_id || args.attempt_id === data.attemptId)
    )
      addTrainingGpu(gpu, gpu, projectId)
    return gpu
  }
  if (name === 'read_model_quota')
    return {
      ...safeObject(data, ['projectId', 'limit', 'used', 'retained', 'reserved', 'available', 'next_page']),
      items: Array.isArray(data.items)
        ? data.items
            .slice(0, 100)
            .map((row) =>
              safeObject(row, [
                'modelVersionId',
                'name',
                'trainingJobId',
                'reservationKind',
                'retentionState',
                'createdAt',
              ]),
            )
        : [],
    }
  const result = projection(data)
  return result
}

function generationPolicy(value: unknown) {
  const data = object(value),
    result: Record<string, unknown> = safeObject(data, [
      'scorer',
      'defaultCompletionTokens',
      'projectDefaultCompletionTokens',
      'profileDefaultCompletionTokens',
      'maxCompletionTokens',
      'customStopSequencesSupported',
    ])
  if (
    Array.isArray(data.defaultStopSequences) &&
    data.defaultStopSequences.length <= 4 &&
    data.defaultStopSequences.every((value) => typeof value === 'string' && value.length <= 64)
  )
    result.defaultStopSequences = data.defaultStopSequences
  return result
}
