import { apiClient, prepare } from '../api/client.js'
import type { CloudInput, CloudRecord } from './contracts.js'
import { placementBody } from '../contracts/placement.js'
import { object } from '../contracts/queries.js'
import { uuid } from '../training/contracts.js'
import type { RequestApi } from '../training/http.js'
import { evaluationResources, idValue, validateEvaluationSelection, validateServing } from './preflight.js'

export async function deploymentRequest(
  api: RequestApi,
  input: Extract<CloudInput, { operation: 'deployment' }>,
  modelVersionId: string,
  signal: AbortSignal,
): Promise<CloudRecord['request']> {
  const projectId = uuid(input.projectId)
  if (!input.trainingRunId) {
    const client = apiClient(api)
    const find = async (ready: boolean) => {
      let page = Number(input.modelPage ?? 1)
      const seen = new Set<number>()
      for (let n = 0; n < 100; n++) {
        if (seen.has(page)) throw Error('PAGINATION_INVALID')
        seen.add(page)
        const rows = object(
          await (ready
            ? client.models.list({ projectId, page }, signal)
            : client.models.base({ page, availability: 'deployable' }, signal)),
        )
        if (
          Array.isArray(rows.items) &&
          rows.items.some(
            (r: { id?: string; ready_at?: string }) => r.id === modelVersionId && (!ready || r.ready_at),
          )
        )
          return true
        if (rows.next_page === null || rows.next_page === undefined) return false
        page = Number(rows.next_page)
      }
      throw Error('CATALOG_READ_BUDGET_EXCEEDED')
    }
    if (!(await find(true)) && !(await find(false))) throw Error('MODEL_NOT_READY')
  }
  const compatible = await validateServing(api, input, signal)
  return prepare(
    'createProjectDeployment',
    { projectId },
    {
      ...placementBody(input),
      model_version_id: modelVersionId,
      resource_profile: input.resourceProfile ?? 'auto',
      ttl_sec: input.ttlSec ?? Math.min(1800, Number(compatible.maxTtlSec ?? 1800)),
      ...(input.site ? { site: input.site } : {}),
      ...(input.framework ? { framework: input.framework } : {}),
      ...(input.startupProfile ? { startup_profile: input.startupProfile } : {}),
      ...(input.contextLength ? { startup_parameters: { context_length: input.contextLength } } : {}),
      ...(input.maxCompletionTokens ? { max_completion_tokens: input.maxCompletionTokens } : {}),
    },
  )
}
export async function evaluationRequest(
  api: RequestApi,
  ref: Parameters<typeof evaluationResources>[1],
  scope: string,
  input: Extract<CloudInput, { operation: 'evaluation' }>,
  id: string,
  signal: AbortSignal,
) {
  const projectId = uuid(input.projectId)
  const nativeLease =
    input.leaseId || input.resourceProfile ? await validateEvaluationSelection(api, input, signal) : undefined
  const {
    deployed,
    frozen,
    deploymentId,
    modelVersionId: evaluatedModel,
  } = await evaluationResources(api, ref, scope, input, signal)
  const lease = input.leaseRunId
    ? ref(scope, uuid(input.projectId), input.leaseRunId, 'lease-acquire', ['active'])
    : undefined
  if (lease && input.resourceProfile && lease.request.body?.profile !== input.resourceProfile)
    throw new Error('EVALUATION_LEASE_PROFILE_MISMATCH')
  const request = prepare(
    'submitEvaluationInProject',
    { projectId },
    {
      runId: idValue(lease?.request.body?.runId ?? nativeLease?.runId ?? id),
      idempotencyKey: id,
      benchmarkVersionId: frozen.benchmarkVersionId,
      snapshotDigest: frozen.snapshotDigest,
      runnerSpec: frozen.runnerSpec,
      target: { targetId: idValue(deployed.targetId), deploymentId },
      ...((input.resourceProfile ?? lease?.request.body?.profile)
        ? { resourceProfile: String(input.resourceProfile ?? lease?.request.body?.profile) }
        : {}),
      ...(input.preserveThinking !== undefined ? { preserveThinking: input.preserveThinking } : {}),
      ...(input.enableThinking !== undefined ? { enableThinking: input.enableThinking } : {}),
      ...(Number(input.caseLimit) > 0 ? { caseLimit: input.caseLimit } : {}),
      ...(lease ? { leaseId: idValue(lease.remoteId) } : input.leaseId ? { leaseId: input.leaseId } : {}),
    },
  )
  return { request, modelVersionId: evaluatedModel }
}
