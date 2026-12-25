import { apiClient } from '../api/client.js'
import { required } from '../contracts/required.js'
import { object } from '../contracts/queries.js'
import { validatePlacement } from '../contracts/placement.js'
import { uuid } from '../training/contracts.js'
import type { RequestApi } from '../training/http.js'
import type { CloudInput, CloudRecord } from './contracts.js'

type ResolveDependency = (
  scope: string,
  projectId: string,
  id: unknown,
  operation: string,
  phases?: string[],
) => CloudRecord
export const idValue = (value: unknown) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value))
    throw new Error('UPSTREAM_ID_INVALID')
  return value
}
export async function validateGeneration(
  api: RequestApi,
  input: CloudInput,
  scorer: string,
  signal: AbortSignal,
) {
  if (input.maxCompletionTokens === undefined && input.stopSequences === undefined) return
  const policy = object(
    await apiClient(api).benchmarks.defaults({ projectId: uuid(input.projectId), scorer }, signal),
  )
  if (
    input.maxCompletionTokens !== null &&
    input.maxCompletionTokens !== undefined &&
    (typeof policy.maxCompletionTokens !== 'number' ||
      !Number.isFinite(policy.maxCompletionTokens) ||
      policy.maxCompletionTokens < 1 ||
      Number(input.maxCompletionTokens) > policy.maxCompletionTokens)
  )
    throw Error('BENCHMARK_GENERATION_BUDGET_NOT_AVAILABLE')
  if (
    input.stopSequences !== undefined &&
    input.stopSequences !== null &&
    policy.customStopSequencesSupported !== true
  )
    throw Error('BENCHMARK_STOP_SEQUENCES_NOT_SUPPORTED')
}
export async function validateEvaluationSelection(api: RequestApi, input: CloudInput, signal: AbortSignal) {
  if (input.leaseRunId && input.leaseId) throw Error('ONE_LEASE_SOURCE_REQUIRED')
  if (input.resourceProfile) {
    const d = object(await apiClient(api).compute.profiles({ projectId: uuid(input.projectId) }, signal))
    const r = Array.isArray(d.items)
      ? d.items.map(object).find((r) => r.resourceProfile === input.resourceProfile)
      : undefined
    if (r?.supported !== true || r.available !== true) throw Error('EVALUATION_RESOURCE_UNAVAILABLE')
  }
  if (input.leaseId) {
    let offset = 0
    const seen = new Set<number>()
    for (let n = 0; n < 100; n++) {
      if (seen.has(offset)) throw Error('UPSTREAM_PAGE_INVALID')
      seen.add(offset)
      const d = object(
        await apiClient(api).compute.leases(
          { projectId: uuid(input.projectId), unboundOnly: true, offset, limit: 200 },
          signal,
        ),
      )
      if (!Array.isArray(d.items)) throw Error('UPSTREAM_CONTRACT_MISMATCH')
      const r = d.items.map(object).find((r) => r.leaseId === input.leaseId)
      if (r) {
        if (
          r.selectable !== true ||
          r.expired === true ||
          r.bound === true ||
          r.releaseRequested === true ||
          !r.expiresAt ||
          Date.parse(String(r.expiresAt)) <= Date.now() ||
          !Number.isFinite(Date.parse(String(r.expiresAt)))
        )
          throw Error('EVALUATION_LEASE_UNAVAILABLE')
        if (input.resourceProfile && r.profile !== input.resourceProfile)
          throw Error('EVALUATION_LEASE_PROFILE_MISMATCH')
        return r
      }
      if (d.nextOffset === null) break
      if (!Number.isSafeInteger(d.nextOffset) || Number(d.nextOffset) <= offset)
        throw Error('UPSTREAM_PAGE_INVALID')
      offset = Number(d.nextOffset)
    }
    throw Error('EVALUATION_LEASE_UNAVAILABLE')
  }
}
export async function validateServing(api: RequestApi, input: CloudInput, signal: AbortSignal) {
  const profiles = object(
    await apiClient(api).deployments.profiles({ projectId: uuid(input.projectId) }, signal),
  )
  if (!Array.isArray(profiles.items) || !profiles.items.length) throw Error('SERVING_PROFILES_UNAVAILABLE')
  if (input.gpuModel && input.preferredGpuModels) throw Error('GPU_MODEL_SELECTORS_CONFLICT')
  const countProfile: Record<string, string> = {
    '0': 'cpu-small',
    '1': 'gpu-1x',
    '2': 'gpu-2x',
    '4': 'gpu-4x',
    '8': 'gpu-8x',
  }
  if (
    input.gpuCount !== undefined &&
    input.resourceProfile &&
    input.resourceProfile !== 'auto' &&
    countProfile[String(input.gpuCount)] !== input.resourceProfile
  )
    throw Error('GPU_COUNT_PROFILE_CONFLICT')
  if (
    (input.resourceProfile === 'cpu-small' || input.gpuCount === 0) &&
    (input.gpuModel || input.preferredGpuModels)
  )
    throw Error('invalid_gpu_model')
  const candidates = profiles.items.map(object).filter(
    (profile) =>
      (!input.site || profile.site === input.site) &&
      (!input.framework || profile.framework === input.framework) &&
      (!input.resourceProfile ||
        input.resourceProfile === 'auto' ||
        profile.resourceProfile === input.resourceProfile) &&
      (!input.startupProfile || profile.startupProfile === input.startupProfile) &&
      (!input.ttlSec ||
        (typeof profile.maxTtlSec === 'number' && Number(input.ttlSec) <= profile.maxTtlSec)) &&
      (!input.maxCompletionTokens ||
        (typeof profile.maxCompletionTokens === 'number' &&
          Number(input.maxCompletionTokens) <= profile.maxCompletionTokens)) &&
      (!input.contextLength ||
        (profile.startupParameters &&
          typeof profile.startupParameters === 'object' &&
          (() => {
            const raw = object(profile.startupParameters).context_length
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
            const limits = object(raw)
            return (
              Number(input.contextLength) >= Number(limits.minimum) &&
              Number(input.contextLength) <= Number(limits.maximum)
            )
          })())),
  )
  if (input.gpuCount !== undefined || input.gpuModel || input.preferredGpuModels)
    validatePlacement(input as import('../contracts/placement.js').Placement, candidates, true)
  const compatible = candidates.find(
    (profile) =>
      (input.gpuCount === undefined || profile.gpuCount === input.gpuCount) &&
      (!input.gpuModel ||
        String(profile.gpuModel ?? '')
          .toLowerCase()
          .replace(/^nvidia\s+/, '') ===
          String(input.gpuModel)
            .toLowerCase()
            .replace(/^nvidia\s+/, '')) &&
      (!input.preferredGpuModels ||
        (input.preferredGpuModels as string[]).some(
          (v) =>
            String(profile.gpuModel ?? '')
              .toLowerCase()
              .replace(/^nvidia\s+/, '') === v.toLowerCase().replace(/^nvidia\s+/, ''),
        )),
  )
  if (!compatible) throw Error('SERVING_PROFILE_NOT_AVAILABLE')
  if (
    input.contextLength &&
    input.maxCompletionTokens &&
    Number(input.maxCompletionTokens) > Number(input.contextLength)
  )
    throw Error('DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED')
  return compatible
}
/** Resolve project-owned resources on the backend; UI directory membership is never authorization. */
export async function evaluationResources(
  api: RequestApi,
  ref: ResolveDependency,
  scope: string,
  input: CloudInput,
  signal: AbortSignal,
) {
  if ([input.deploymentRunId, input.deploymentId].filter(Boolean).length !== 1)
    throw Error('ONE_DEPLOYMENT_SOURCE_REQUIRED')
  if ([input.benchmarkRunId, input.benchmarkVersionId].filter(Boolean).length !== 1)
    throw Error('ONE_EVALUATION_BENCHMARK_SOURCE_REQUIRED')
  const projectId = uuid(input.projectId),
    client = apiClient(api)
  const deployment = input.deploymentRunId
    ? ref(scope, required(projectId, 'PROJECTID_REQUIRED'), input.deploymentRunId, 'deployment', ['ready'])
    : undefined
  const benchmark = input.benchmarkRunId
    ? ref(scope, required(projectId, 'PROJECTID_REQUIRED'), input.benchmarkRunId, 'freeze-benchmark')
    : undefined
  const deploymentId = uuid(deployment ? deployment.remoteId : input.deploymentId)
  const versionId = idValue(benchmark ? benchmark.remoteId : input.benchmarkVersionId)
  const deployed = object(await client.deployments.get({ projectId, deploymentId }, signal))
  if (deployed.deploymentId !== deploymentId || (deployed.projectId && deployed.projectId !== projectId))
    throw Error('DEPLOYMENT_IDENTITY_MISMATCH')
  if (
    String(deployed.state ?? deployed.status) !== 'ready' ||
    !deployed.targetId ||
    (deployed.expiresAt != null && !(Date.parse(String(deployed.expiresAt)) > Date.now()))
  )
    throw Error('DEPLOYMENT_NOT_READY')
  const targetId = idValue(deployed.targetId)
  const version = deployed.modelVersionId ?? deployed.model_version_id
  let modelVersionId = version == null ? undefined : uuid(version)
  if (deployment && modelVersionId && modelVersionId !== deployment.modelVersionId)
    throw Error('DEPLOYMENT_MODEL_MISMATCH')
  const frozen = object(
    await client.benchmarks.get({ projectId, benchmarkVersionId: idValue(versionId) }, signal),
  )
  if (
    (frozen.projectId && frozen.projectId !== projectId) ||
    (input.benchmarkVersionId && frozen.benchmarkVersionId !== input.benchmarkVersionId)
  )
    throw Error('BENCHMARK_IDENTITY_MISMATCH')
  if (
    !frozen.runnerSpec ||
    typeof frozen.runnerSpec !== 'object' ||
    Array.isArray(frozen.runnerSpec) ||
    typeof frozen.benchmarkVersionId !== 'string' ||
    typeof frozen.snapshotDigest !== 'string' ||
    !/^(?:sha256:)?[a-f0-9]{64}$/.test(frozen.snapshotDigest) ||
    (frozen.state && !['ready', 'succeeded'].includes(String(frozen.state)))
  )
    throw Error('BENCHMARK_TEMPLATE_NOT_READY')
  if (input.caseLimit && typeof frozen.caseCount === 'number' && Number(input.caseLimit) > frozen.caseCount)
    throw Error('BENCHMARK_CASE_LIMIT_EXCEEDED')
  const generation =
    frozen.generation && typeof frozen.generation === 'object' ? object(frozen.generation) : {}
  if (input.enableThinking !== undefined && deployed.thinkingControlSupported === false)
    throw Error('THINKING_UNSUPPORTED')
  if (
    input.enableThinking === true &&
    Array.isArray(generation.stopSequences) &&
    generation.stopSequences.includes('\n')
  )
    throw Error('thinking_stop_sequence_conflict')
  let budget = deployed.maxCompletionTokens
  // A ready service can omit its model version. Only use an authoritative
  // context check tied to this target AND frozen snapshot. Never infer from names.
  if (!modelVersionId || (typeof generation.maxCompletionTokens === 'number' && budget == null)) {
    const check = object(
      await client.benchmarks.context(
        {
          projectId,
          benchmarkVersionId: idValue(frozen.benchmarkVersionId),
          targetId,
          offset: 0,
          limit: 1,
          ...(input.caseLimit ? { caseLimit: Number(input.caseLimit) } : {}),
        },
        signal,
      ),
    )
    if (
      check.targetId !== targetId ||
      check.benchmarkVersionId !== frozen.benchmarkVersionId ||
      check.snapshotDigest !== frozen.snapshotDigest ||
      (check.projectId != null && check.projectId !== projectId)
    )
      throw Error('EVALUATION_CONTEXT_MISMATCH')
    if (!check.modelVersionId) throw Error('EVALUATION_MODEL_UNCONFIRMED')
    const verified = uuid(check.modelVersionId)
    if (modelVersionId && verified !== modelVersionId) throw Error('DEPLOYMENT_MODEL_MISMATCH')
    modelVersionId = verified
    budget ??= check.deploymentMaxCompletionTokens
    if (Array.isArray(check.budgetConflicts) && check.budgetConflicts.length)
      throw Error('BENCHMARK_BUDGET_EXCEEDS_TARGET')
  }
  if (deployment && modelVersionId !== deployment.modelVersionId) throw Error('DEPLOYMENT_MODEL_MISMATCH')
  if (
    typeof generation.maxCompletionTokens === 'number' &&
    (typeof budget !== 'number' || generation.maxCompletionTokens > budget)
  )
    throw Error('BENCHMARK_BUDGET_EXCEEDS_TARGET')
  return {
    deployed,
    frozen: {
      benchmarkVersionId: frozen.benchmarkVersionId,
      snapshotDigest: frozen.snapshotDigest,
      runnerSpec: object(frozen.runnerSpec),
    },
    deploymentId,
    modelVersionId,
  }
}
