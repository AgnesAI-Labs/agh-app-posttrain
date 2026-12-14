import {computeQueries,computeQuery} from './compute.js'
import {diagnosticQueries,diagnosticQuery} from './diagnostics.js'
import {administrationQueries,administrationQuery} from './administration.js'
import { workloadQueries, workloadQuery } from './workloads.js'
import { CAPABILITIES, frameworkStatus, PUBLIC_API, type Provider } from '../providers.js'
import { IntegrationError, type GetJson } from '../adapters/public-api.js'
import { argumentsFor, object, page, pick, UUID } from '../contracts/queries.js'
import { artifactPage, jobObservation, trainingResult } from '../training/contracts.js'
import { cloudQueries, cloudQuery } from '../cloud/queries.js'
const uuid = { type: 'string', pattern: UUID.source }
const input = (properties = {}, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const tool = (name: string, description: string, inputSchema = input()) => ({
  name, description, inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
})
export function toolsFor(provider: Provider) {
  const common = [tool('capabilities', 'Read local framework capabilities. This does not check upstream API health.'),
    tool('check_connection', 'GET /v1/me to check the current credential and public API. No resource changes.')]
  return provider === 'research' ? [...common, ...computeQueries(), ...cloudQueries(), ...administrationQueries(), ...workloadQueries(), ...diagnosticQueries(),
    tool('list_projects', 'List projects and provider-reported roles for the current API identity.'),
    tool('list_base_models', 'List prepared base models by default; availability=deployable includes registered on-demand inference models. trainable=false or ready_at=null is not a ready training input. Preserve pagination.',
      input({ page: { type: 'integer', minimum: 1, maximum: 100000 }, availability: { type: 'string', enum: ['prepared', 'deployable'] } })),
    tool('list_datasets', 'List dataset versions in one project. ready does not imply research quality acceptance.',
      input({ projectId: uuid, page: { type: 'integer', minimum: 1, maximum: 100000 } }, ['projectId'])),
    tool('read_training_inputs', 'Read the project-visible fixed model/dataset ids. Does not submit training.', input({ projectId: uuid }, ['projectId'])),
    tool('list_project_models', 'List model versions registered in a project.', input({ projectId: uuid, page: { type: 'integer', minimum: 1, maximum: 100000 } }, ['projectId'])),
    tool('list_training_jobs', 'Read existing project training jobs. Listing does not create work.', input({ projectId: uuid, page: { type: 'integer', minimum: 1, maximum: 100000 } }, ['projectId'])),
    ...['read_training_job', 'read_training_observations', 'list_training_artifacts', 'read_training_result'].map(name => tool(name,
      'Read one project training job, observations, registered artifact metadata or result metadata. Signed URLs and model bytes are never returned.',
      input({ projectId: uuid, jobId: uuid, ...(name === 'read_training_observations' ? { round_id: uuid } : name === 'list_training_artifacts' ? { page: { type: 'integer', minimum: 1, maximum: 100000 } } : {}) }, ['projectId', 'jobId']))),
  ] : [...common,
    tool('read_capacity', 'Read eval_run pool capacity (GiB), not money or training-card availability.', input({ projectId: uuid }, ['projectId'])),
    tool('read_lease', 'Read one owned evaluation lease. Release requested and actually released differ.',
      input({ projectId: uuid, leaseId: uuid }, ['projectId', 'leaseId'])),
  ]
}
export async function invoke(provider: Provider, name: string, value: unknown, get: GetJson = async () => { throw new IntegrationError('MCP_CONNECTION_REQUIRED') }, signal?: AbortSignal) {
  if (!toolsFor(provider).some(tool => tool.name === name)) throw new IntegrationError('UNKNOWN_TOOL')
  if (provider==='research'&&computeQueries().some(t=>t.name===name))return computeQuery(name,value,get,signal)
  if (name === 'capabilities') {
    argumentsFor(value, [])
    return { ...frameworkStatus(), effectsEnabled: false, effectPolicy: 'controlled-public-mcp', controlledEffects: 'Use the plugin posttrain_training_prepare/submit and posttrain_upload_prepare/execute tools with native approval; this flag describes only this read facade; the platform MCP also has writes.', provider, contractVersion: PUBLIC_API.contractVersion, capabilities: CAPABILITIES }
  }
  if (name === 'check_connection') {
    argumentsFor(value, [])
    const data = object(await get('/v1/me', signal))
    if (typeof data.subject !== 'string' || !/^[a-f0-9]{64}$/.test(data.subject)) throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return { remoteHealth: 'reachable', subject: data.subject, observedAt: new Date().toISOString() }
  }
  if (name === 'list_projects') {
    argumentsFor(value, [])
    return page(await get('/v1/projects', signal), ['projectId', 'name', 'role'], false)
  }
  if (provider === 'research' && diagnosticQueries().some(query=>query.name===name))return diagnosticQuery(name,value,get,signal)
  if (provider === 'research' && workloadQueries().some(query => query.name === name)) return workloadQuery(name, value, get, signal)
  if(provider==='research'&&administrationQueries().some(t=>t.name===name))return administrationQuery(name,value,get,signal)
  if (provider === 'research' && cloudQueries().some(query => query.name === name)) return cloudQuery(name, value, get, signal)
  if (name === 'list_base_models') {
    const args = object(value ?? {})
    if (args.availability !== undefined && (typeof args.availability !== 'string' || !['prepared', 'deployable'].includes(args.availability))) throw new IntegrationError('INVALID_ARGUMENTS')
    const { availability, ...rest } = args; argumentsFor(rest, ['page'])
    return page(await get(`/v1/base-models?page=${args.page ?? 1}${availability ? `&availability=${availability}` : ''}`, signal), ['id', 'name', 'size', 'ready_at', 'revision', 'manifest_sha256', 'type', 'archive_state', 'trainable', 'availability'])
  }
  if (name === 'list_datasets') {
    const args = argumentsFor(value, ['projectId', 'page'])
    return page(await get(`/v1/projects/${args.projectId}/datasets?page=${args.page ?? 1}`, signal),
      ['id', 'name', 'samples', 'format', 'created_at', 'state', 'can_train'])
  }
  if (name === 'read_training_inputs') {
    const args = argumentsFor(value, ['projectId'])
    const data = object(await get(`/v1/projects/${args.projectId}/inputs`, signal))
    if (!Array.isArray(data.models) || !Array.isArray(data.datasets) || [...data.models, ...data.datasets].some(id => typeof id !== 'string' || !UUID.test(id)))
      throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return { models: data.models, datasets: data.datasets }
  }
  if (name === 'list_project_models') {
    const args = argumentsFor(value, ['projectId', 'page'])
    return page(await get(`/v1/projects/${args.projectId}/models?page=${args.page ?? 1}`, signal), ['id', 'name', 'size', 'ready_at'])
  }
  if (name === 'list_training_jobs') {
    const args = argumentsFor(value, ['projectId', 'page'])
    const data = object(await get(`/v1/projects/${args.projectId}/training-jobs?page=${args.page ?? 1}`, signal))
    if (!Array.isArray(data.items) || data.items.length > 500 || data.next_page !== null && (!Number.isInteger(data.next_page) || Number(data.next_page) < 1))
      throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
    return { items: data.items.map(jobObservation), next_page: data.next_page }
  }
  if (['read_training_job', 'read_training_observations', 'list_training_artifacts', 'read_training_result'].includes(name)) {
    const args = argumentsFor(value, ['projectId', 'jobId', ...(name === 'read_training_observations' && object(value).round_id !== undefined ? ['round_id'] : name === 'list_training_artifacts' ? ['page'] : [])])
    const suffix = name === 'read_training_job' ? '' : name === 'read_training_observations' ? `/observations${args.round_id ? `?round_id=${args.round_id}` : ''}` : name === 'list_training_artifacts' ? `/artifacts?page=${args.page ?? 1}` : '/results'
    const data = await get(`/v1/projects/${args.projectId}/training-jobs/${args.jobId}${suffix}`, signal)
    if(name==='list_training_artifacts')return artifactPage(data)
    if(name==='read_training_result'){const result=trainingResult(data);if('jobId' in result&&result.jobId!==args.jobId)throw Error('UPSTREAM_JOB_MISMATCH');return result}
    const observed=jobObservation(data);if(observed.id!==args.jobId)throw new IntegrationError('UPSTREAM_JOB_MISMATCH');return observed
  }
  if (name === 'read_capacity') {
    const args = argumentsFor(value, ['projectId'])
    const data = object(await get(`/v1/projects/${args.projectId}/benchmark/capacity`, signal))
    return { ...pick(data, ['provider', 'cpuTotal', 'memoryTotalGb', 'memoryFreeGb', 'gpuTotal', 'gpuNames',
      'observedAt', 'memoryUnit', 'capacitySource', 'gpuAvailability']),
      allocated: pick(data.allocated, ['cpu', 'memoryGb', 'gpu']),
      available: pick(data.available, ['cpu', 'memoryGb', 'gpu']), supportedPurpose: 'eval_run' }
  }
  const args = argumentsFor(value, ['projectId', 'leaseId'])
  return pick(await get(`/v1/projects/${args.projectId}/benchmark/leases/${args.leaseId}`, signal),
    ['leaseId', 'provider', 'purpose', 'profile', 'cpu', 'memoryGb', 'gpu', 'runId', 'status', 'grantedAt', 'expiresAt', 'releaseRequested', 'cloudJobId','resourceReleasedAt','releasedAt'])
}
