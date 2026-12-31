import type { Region } from '../region.js'
import { datasetThinking } from '../contracts/thinking-metadata.js'
import { readClient } from '../api/client.js'
import { trainingReport } from './training-report.js'
import { addTrainerMetrics } from '../metric-replies.js'
import { computeQueries, computeQuery } from './compute.js'
import { diagnosticQueries, diagnosticQuery } from './diagnostics.js'
import { administrationQueries, administrationQuery } from './administration.js'
import { workloadQueries, workloadQuery } from './workloads.js'
import { CAPABILITIES, frameworkStatus, PUBLIC_API, type Provider } from '../providers.js'
import { IntegrationError, type GetJson } from '../adapters/public-api.js'
import { argumentsFor, object, page, pick, UUID } from '../contracts/queries.js'
import { artifactPage, jobObservation, trainingResult } from '../training/contracts.js'
import { cloudQueries, cloudQuery } from '../cloud/queries.js'
const recipePattern = /^[a-zA-Z0-9_.@/-]{1,128}$/
const uuid = { type: 'string', pattern: UUID.source }
const input = (properties = {}, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const tool = (
  name: string,
  description: string,
  inputSchema: ReturnType<typeof input> & { oneOf?: { required: string[] }[] } = input(),
) => ({
  name,
  description,
  inputSchema,
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
})
const groups = [
  { definitions: computeQueries(), run: computeQuery },
  { definitions: diagnosticQueries(), run: diagnosticQuery },
  { definitions: workloadQueries(), run: workloadQuery },
  { definitions: administrationQueries(), run: administrationQuery },
  { definitions: cloudQueries(), run: cloudQuery },
]
const routes = new Map(
  groups.flatMap(({ definitions, run }) => definitions.map((d) => [d.name, run] as const)),
)
function definitionsFor(provider: Provider) {
  const common = [
    tool('capabilities', 'Read local framework capabilities. This does not check upstream API health.'),
    tool(
      'check_connection',
      'GET /v1/me to check the current credential and public API. No resource changes.',
    ),
  ]
  return provider === 'research'
    ? [
        ...common,
        ...groups.flatMap((group) => group.definitions.map((definition) => definition)),
        tool('list_projects', 'List projects and provider-reported roles for the current API identity.'),
        tool(
          'list_base_models',
          'List prepared base models by default; availability=deployable includes registered on-demand inference models. trainable=false or ready_at=null is not a ready training input. Preserve pagination.',
          input({
            page: { type: 'integer', minimum: 1, maximum: 100000 },
            availability: { type: 'string', enum: ['prepared', 'deployable'] },
          }),
        ),
        tool(
          'list_datasets',
          'List dataset versions in one project. ready does not imply research quality acceptance.',
          input({ projectId: uuid, page: { type: 'integer', minimum: 1, maximum: 100000 } }, ['projectId']),
        ),
        tool(
          'read_training_inputs',
          'Read visible model and dataset IDs, optionally restricted to a training recipe.',
          input({ projectId: uuid, recipeId: { type: 'string', pattern: recipePattern.source } }, [
            'projectId',
          ]),
        ),
        tool(
          'list_project_models',
          'List model versions registered in a project.',
          input({ projectId: uuid, page: { type: 'integer', minimum: 1, maximum: 100000 } }, ['projectId']),
        ),
        tool(
          'read_training_report',
          'One read-only training report. Supply jobId and either projectId or the exact projectName.',
          {
            ...input(
              { jobId: uuid, projectId: uuid, projectName: { type: 'string', minLength: 1, maxLength: 256 } },
              ['jobId'],
            ),
            oneOf: [{ required: ['projectId'] }, { required: ['projectName'] }],
          },
        ),
        tool(
          'list_training_jobs',
          'Read existing project training jobs. Listing does not create work.',
          input({ projectId: uuid, page: { type: 'integer', minimum: 1, maximum: 100000 } }, ['projectId']),
        ),
        ...[
          'read_training_job',
          'read_training_observations',
          'list_training_artifacts',
          'read_training_result',
        ].map((name) =>
          tool(
            name,
            'Read one project training job, observations, registered artifact metadata or result metadata. Signed URLs and model bytes are never returned.',
            input(
              {
                projectId: uuid,
                jobId: uuid,
                ...(name === 'read_training_observations'
                  ? { round_id: uuid }
                  : name === 'list_training_artifacts'
                    ? { page: { type: 'integer', minimum: 1, maximum: 100000 } }
                    : {}),
              },
              ['projectId', 'jobId'],
            ),
          ),
        ),
      ]
    : [
        ...common,
        tool(
          'read_capacity',
          'Read eval_run pool capacity (GiB), not money or training-card availability.',
          input({ projectId: uuid }, ['projectId']),
        ),
        tool(
          'read_lease',
          'Read one owned evaluation lease. Release requested and actually released differ.',
          input({ projectId: uuid, leaseId: uuid }, ['projectId', 'leaseId']),
        ),
      ]
}
const definitions = { research: definitionsFor('research'), ops: definitionsFor('ops') }
export const toolsFor = (provider: Provider) => definitions[provider]
const allowed = {
  research: new Set(definitions.research.map((tool) => tool.name)),
  ops: new Set(definitions.ops.map((tool) => tool.name)),
}
export async function invoke(
  provider: Provider,
  name: string,
  value: unknown,
  get: GetJson = async () => {
    throw new IntegrationError('MCP_CONNECTION_REQUIRED')
  },
  signal?: AbortSignal,
  region?: Region,
) {
  if (!allowed[provider].has(name)) throw new IntegrationError('UNKNOWN_TOOL')
  if (name === 'read_training_report') {
    const bound = signal ?? new AbortController().signal
    return trainingReport(
      (query, args): Promise<unknown> => invoke('research', query, args, get, bound, region),
      object(value),
      bound,
    )
  }
  const handler = routes.get(name)
  if (handler) return handler(name, value, get, signal, region)
  if (name === 'capabilities') {
    argumentsFor(value, [])
    return {
      ...frameworkStatus(),
      effectsEnabled: false,
      effectPolicy: 'controlled-public-mcp',
      controlledEffects:
        'Use the plugin posttrain_training_prepare/submit and posttrain_upload_prepare/execute tools with native approval; this flag describes only this read facade; the platform MCP also has writes.',
      provider,
      contractVersion: PUBLIC_API.contractVersion,
      capabilities: CAPABILITIES,
    }
  }
  const client = readClient(get)
  if (name === 'check_connection') {
    argumentsFor(value, [])
    const data = object(await client.identity({}, signal))
    if (typeof data.subject !== 'string' || !/^[a-f0-9]{64}$/.test(data.subject))
      throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return { remoteHealth: 'reachable', subject: data.subject, observedAt: new Date().toISOString() }
  }
  if (name === 'list_projects') {
    argumentsFor(value, [])
    return page(await client.projects.list({}, signal), ['projectId', 'name', 'role'], false)
  }
  if (name === 'list_base_models') {
    const args = object(value ?? {})
    if (
      args.availability !== undefined &&
      (typeof args.availability !== 'string' || !['prepared', 'deployable'].includes(args.availability))
    )
      throw new IntegrationError('INVALID_ARGUMENTS')
    const { availability, ...rest } = args
    argumentsFor(rest, ['page'])
    return page(await client.models.base({ page: Number(args.page ?? 1), availability }, signal), [
      'id',
      'name',
      'size',
      'ready_at',
      'revision',
      'manifest_sha256',
      'type',
      'archive_state',
      'trainable',
      'availability',
    ])
  }
  if (name === 'list_datasets') {
    const args = argumentsFor(value, ['projectId', 'page'])
    return page(
      await client.datasets.list({ projectId: args.projectId, page: args.page ?? 1 }, signal),
      ['id', 'name', 'samples', 'format', 'created_at', 'state', 'can_train'],
      true,
      datasetThinking,
    )
  }
  if (name === 'read_training_inputs') {
    const { recipeId, ...rest } = object(value)
    const args = argumentsFor(rest, ['projectId'])
    if (recipeId !== undefined && (typeof recipeId !== 'string' || !recipePattern.test(recipeId)))
      throw new IntegrationError('INVALID_ARGUMENTS')
    const data = object(
      await client.training.inputs({ projectId: args.projectId, recipe_id: recipeId }, signal),
    )
    if (
      !Array.isArray(data.models) ||
      !Array.isArray(data.datasets) ||
      [...data.models, ...data.datasets].some((id) => typeof id !== 'string' || !UUID.test(id))
    )
      throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return { models: data.models, datasets: data.datasets }
  }
  if (name === 'list_project_models') {
    const args = argumentsFor(value, ['projectId', 'page'])
    return page(await client.models.list({ projectId: args.projectId, page: args.page ?? 1 }, signal), [
      'id',
      'name',
      'size',
      'ready_at',
    ])
  }
  if (name === 'list_training_jobs') {
    const args = argumentsFor(value, ['projectId', 'page'])
    const data = object(
      await client.training.list({ projectId: args.projectId, page: args.page ?? 1 }, signal),
    )
    if (
      !Array.isArray(data.items) ||
      data.items.length > 500 ||
      (data.next_page !== null && (!Number.isInteger(data.next_page) || Number(data.next_page) < 1))
    )
      throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return { items: data.items.map(jobObservation), next_page: data.next_page }
  }
  if (
    [
      'read_training_job',
      'read_training_observations',
      'list_training_artifacts',
      'read_training_result',
    ].includes(name)
  ) {
    const args = argumentsFor(value, [
      'projectId',
      'jobId',
      ...(name === 'read_training_observations' && object(value).round_id !== undefined
        ? ['round_id']
        : name === 'list_training_artifacts'
          ? ['page']
          : []),
    ])
    const job = { projectId: args.projectId, jobId: args.jobId }
    const data = await (name === 'read_training_job'
      ? client.training.get(job, signal)
      : name === 'read_training_observations'
        ? client.training.observations({ ...job, round_id: args.round_id }, signal)
        : name === 'list_training_artifacts'
          ? client.training.artifacts({ ...job, page: args.page ?? 1 }, signal)
          : client.training.results(job, signal))
    if (name === 'list_training_artifacts') return artifactPage(data)
    if (name === 'read_training_result') {
      const result = trainingResult(data)
      if ('jobId' in result && result.jobId !== args.jobId) throw Error('UPSTREAM_JOB_MISMATCH')
      return result
    }
    const observed = jobObservation(data)
    if (observed.id !== args.jobId) throw new IntegrationError('UPSTREAM_JOB_MISMATCH')
    if (!args.round_id || observed.round_id === args.round_id)
      addTrainerMetrics(observed, observed, String(args.projectId))
    return observed
  }
  if (name === 'read_capacity') {
    const args = argumentsFor(value, ['projectId'])
    const data = object(await client.compute.capacity({ projectId: args.projectId }, signal))
    return {
      ...pick(data, [
        'provider',
        'cpuTotal',
        'memoryTotalGb',
        'memoryFreeGb',
        'gpuTotal',
        'gpuNames',
        'observedAt',
        'memoryUnit',
        'capacitySource',
        'gpuAvailability',
      ]),
      allocated: pick(data.allocated, ['cpu', 'memoryGb', 'gpu']),
      available: pick(data.available, ['cpu', 'memoryGb', 'gpu']),
      supportedPurpose: 'eval_run',
    }
  }
  const args = argumentsFor(value, ['projectId', 'leaseId'])
  return pick(await client.compute.lease({ projectId: args.projectId, leaseId: args.leaseId }, signal), [
    'leaseId',
    'provider',
    'purpose',
    'profile',
    'cpu',
    'memoryGb',
    'gpu',
    'runId',
    'status',
    'grantedAt',
    'expiresAt',
    'releaseRequested',
    'cloudJobId',
    'resourceReleasedAt',
    'releasedAt',
  ])
}
