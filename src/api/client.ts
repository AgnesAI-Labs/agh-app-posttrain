import { publicRoute } from '../adapters/public-route.js'
import { mcpRoutes } from '../adapters/mcp-routes.js'
import type { GetJson } from '../adapters/public-api.js'
import { RequestError, type RequestApi } from '../training/http.js'
import { estimateRoute } from './estimate-route.js'
import { tokenRoutes } from './token-routes.js'
import type { RequiredQuery, RequestBodies, Responses } from './wire.js'

const routes = [...mcpRoutes, ...tokenRoutes, estimateRoute]
type Route = (typeof routes)[number]
export type Operation = Route['operation']
type Endpoint<K extends Operation> = Extract<Route, { operation: K }>
type Segment<P extends string> = P extends `${string}{${infer Key}}${infer Tail}`
  ? Key | Segment<Tail>
  : never
type QueryType = { integer: number; boolean: boolean; string: string; array: readonly string[] }
type Query<Q> = { [P in keyof Q]?: QueryType[Q[P] & keyof QueryType] }
export type Params<K extends Operation> = { [P in Segment<Endpoint<K>['path']>]: string } & Query<
  Endpoint<K>['query']
> &
  (K extends keyof RequiredQuery
    ? Required<Pick<Query<Endpoint<K>['query']>, RequiredQuery[K] & keyof Endpoint<K>['query']>>
    : unknown)
type Get = Extract<Route, { method: 'GET' }>['operation']
type Signed = 'readProjectTrainingArtifact' | 'signArtifactInProject'
type Read = Exclude<Get, Signed>
type Write = Exclude<Operation, Get | 'estimateTrainingSteps'>
export type ApprovedOperation = Write | Signed
// Additive OpenAPI 1.4.61–62 fields on top of the generated 1.4.59 contracts.
type ChatOperation = 'createProjectDeploymentChatCompletion'
type Payload<K extends keyof RequestBodies> = K extends ChatOperation
  ? RequestBodies[K] & {
      enable_thinking?: boolean
      stop?: string | string[]
      seed?: number
      presence_penalty?: number
      frequency_penalty?: number
    }
  : K extends 'submitEvaluationInProject'
    ? RequestBodies[K] & { enableThinking?: boolean }
    : RequestBodies[K]
type Body<K extends Operation> = K extends keyof RequestBodies ? [body: Payload<K>] : []
// The project recipe catalog can also advertise custom recipe IDs validated by TrainingEngine.
type Submission = Omit<RequestBodies['submitProjectTrainingJob'], 'recipe_id'> & { recipe_id?: string }
type Options<K extends Write> = { signal: AbortSignal } & (K extends keyof RequestBodies
  ? { body: K extends 'submitProjectTrainingJob' ? Submission : Payload<K> }
  : K extends 'publishProjectDataset'
    ? { form: FormData }
    : unknown) &
  (Endpoint<K>['key'] extends true ? { key: string } : unknown)
const byName = new Map<string, Route>(routes.map((r) => [r.operation, r]))
function endpoint(id: Operation) {
  const route = byName.get(id)
  if (!route) throw new RequestError('INVALID_ROUTE', 'rejected')
  return route
}

export function pathFor<K extends Operation>(id: K, params: NoInfer<Params<K>>): string {
  const route = endpoint(id)
  const values: Record<string, unknown> = params
  const path = route.path.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key]
    if (
      typeof value !== 'string' ||
      !/^[a-zA-Z0-9_.-]+$/.test(value) ||
      value === '.' ||
      value.includes('..')
    )
      throw new RequestError('INVALID_ROUTE', 'rejected')
    return value
  })
  const query = new URLSearchParams()
  for (const [key, kind] of Object.entries(route.query)) {
    const value = values[key]
    if (value === undefined) continue
    if (kind === 'array') {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
        throw new RequestError('INVALID_ARGUMENTS', 'rejected')
      for (const v of value) query.append(key, v)
    } else {
      if (kind === 'integer' ? !Number.isSafeInteger(value) || Number(value) < 0 : typeof value !== kind)
        throw new RequestError('INVALID_ARGUMENTS', 'rejected')
      query.set(key, String(value))
    }
  }
  return query.size ? path + '?' + query : path
}

// Keep the persisted approval payload byte-compatible. Never store a client, credential or signal.
export function prepare<K extends Write | Signed>(
  id: K,
  params: NoInfer<Params<K>>,
  ...payload: NoInfer<Body<K>>
) {
  const { method } = endpoint(id)
  return { path: pathFor(id, params), method, ...(payload.length ? { body: payload[0] } : {}) }
}

// Wire types describe the published contract. Domain decoders still validate consumed fields and redact.
const mismatch: Partial<Record<Operation, string>> = {
  readProjectWorkloadObservation: 'UPSTREAM_JOB_MISMATCH',
  readProjectDeployment: 'DEPLOYMENT_IDENTITY_MISMATCH',
  readFrozenProjectBenchmark: 'BENCHMARK_IDENTITY_MISMATCH',
  listProjectFailureEvents: 'UPSTREAM_CONTRACT_MISMATCH',
}
function response<K extends Operation>(id: K, input: unknown, projectId?: string): Responses[K] {
  const outcome = endpoint(id).method === 'GET' ? 'rejected' : 'unknown'
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new RequestError('UPSTREAM_CONTRACT_MISMATCH', outcome)
  const data = input as Record<string, unknown>
  if (projectId) {
    function check(row: Record<string, unknown>) {
      for (const key of ['projectId', 'project_id']) {
        const value = row[key]
        if (value != null && (typeof value !== 'string' || value.toLowerCase() !== projectId?.toLowerCase()))
          throw new RequestError(mismatch[id] ?? 'UPSTREAM_PROJECT_MISMATCH', outcome)
      }
    }
    check(data)
    if (Array.isArray(data.items))
      for (const item of data.items) if (item && typeof item === 'object') check(item)
  }
  return input as Responses[K]
}

function projectOf(params: object) {
  return 'projectId' in params && typeof params.projectId === 'string' ? params.projectId : undefined
}

export function readClient(get: GetJson) {
  function read<K extends Read>(id: K) {
    return async (params: Params<K>, signal?: AbortSignal) => {
      const projectId = projectOf(params)
      const data = await get(pathFor(id, params), signal)
      return response(id, data, projectId)
    }
  }
  return {
    identity: read('readApiSubject'),
    projects: {
      list: read('listProjects'),
      members: read('listProjectMembers'),
      invitations: read('listProjectInvitations'),
      tokens: read('listProjectTokens'),
    },
    datasets: {
      list: read('listProjectDatasets'),
      upload: read('readProjectDatasetUpload'),
      job: read('readProjectHarnessDataJob'),
    },
    models: {
      structure: read('read_model_structure'),
      list: read('listProjectModels'),
      base: read('listPreparedPlatformBaseModels'),
      quota: read('getProjectModelQuota'),
      sources: read('listProjectModelImportSources'),
      imports: read('listProjectModelImports'),
      importStatus: read('readProjectModelImport'),
      trainingResult: read('exportTrainingResultInProject'),
    },
    training: {
      events: read('read_training_compute_events'),
      series: read('read_training_series'),
      list: read('listProjectTrainingJobs'),
      get: read('readProjectTrainingJob'),
      inputs: read('readProjectTrainingInputs'),
      recipes: read('listProjectTrainingRecipes'),
      observations: read('readProjectTrainingObservations'),
      metrics: read('readProjectTrainingMetrics'),
      logs: read('readProjectTrainingLogs'),
      artifacts: read('listProjectTrainingArtifacts'),
      results: read('readProjectTrainingResult'),
    },
    deployments: {
      list: read('listProjectDeployments'),
      get: read('readProjectDeployment'),
      profiles: read('listProjectServingProfiles'),
      metrics: read('readProjectDeploymentMetrics'),
      logs: read('readProjectDeploymentLogs'),
    },
    evaluations: {
      list: read('listOrRecoverEvaluationsInProject'),
      get: read('readEvaluationInProject'),
      observations: read('getBenchmarkObservationsInProject'),
      cases: read('listProjectEvaluationCases'),
      logs: read('listEvaluationLifecycleLogsInProject'),
    },
    benchmarks: {
      list: read('listFrozenProjectBenchmarks'),
      get: read('readFrozenProjectBenchmark'),
      catalog: read('listProjectBenchmarkCatalog'),
      defaults: read('readProjectBenchmarkGenerationDefault'),
      context: read('checkProjectBenchmarkContext'),
      importStatus: read('readProjectBenchmarkImport'),
    },
    compute: {
      resources: read('listProjectTrainingResources'),
      pools: read('listProjectResourcePools'),
      workloads: read('listProjectWorkloads'),
      profiles: read('listProjectBenchmarkResourceProfiles'),
      capacity: read('readCapacityInProject'),
      leases: read('listProjectLeases'),
      lease: read('readLeaseInProject'),
    },
    monitoring: {
      workload: read('readProjectWorkloadObservation'),
      failures: read('listProjectFailureEvents'),
      trace: read('readProjectWorkloadTrace'),
    },
  }
}

export function apiClient(api: RequestApi) {
  const reads = readClient((path, signal) => api(path, { signal }))
  function write<K extends Write>(id: K) {
    return async (params: Params<K>, options: Options<K>) => {
      const route = endpoint(id)
      const projectId = projectOf(params)
      const data = await api(pathFor(id, params), { ...options, method: route.method })
      return response(id, data, projectId)
    }
  }
  return {
    ...reads,
    // Durable approvals cross process and version boundaries. Check the frozen route before replay.
    async replay(
      expected: ApprovedOperation,
      projectId: string | undefined,
      request: { path: string; method: Route['method']; body?: unknown },
      key: string,
      signal: AbortSignal,
    ) {
      const { path, method, body } = request
      const init = { method, body, key, signal }
      if (expected === 'revokeProjectToken') {
        const tokenId = path.split('/').at(-1)
        if (
          !projectId ||
          !tokenId ||
          method !== endpoint(expected).method ||
          body !== undefined ||
          path !== pathFor(expected, { projectId, tokenId })
        )
          throw new RequestError('CLOUD_SPEC_CHANGED', 'rejected')
      } else {
        const { route, args } = publicRoute(path, init)
        if (
          route.operation !== expected ||
          (args.path as { projectId?: string } | undefined)?.projectId !== projectId ||
          args.query
        )
          throw new RequestError('CLOUD_SPEC_CHANGED', 'rejected')
      }
      return response(expected, await api(path, init), projectId)
    },
    submitTraining: write('submitProjectTrainingJob'),
    cancelTraining: write('cancelProjectTrainingJob'),
    cancelEvaluation: write('cancelEvaluationInProject'),
    publishDataset: write('publishProjectDataset'),
    startUpload: write('createProjectDatasetUpload'),
    signParts: write('signProjectDatasetUploadParts'),
    finishUpload: write('finishProjectDatasetUpload'),
    async artifact(params: Params<'readProjectTrainingArtifact'>, signal: AbortSignal) {
      const id = 'readProjectTrainingArtifact'
      const { projectId } = params
      return response(id, await api(pathFor(id, params), { signal }), projectId)
    },
  }
}
export type PosttrainClient = ReturnType<typeof apiClient>
