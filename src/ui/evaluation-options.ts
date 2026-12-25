import { cached, assetOptions, referenceField, type Row } from './visual-model.js'
import { localTime } from './insights.js'
import { sourceQuery } from './directory-sources.js'
import type { Copy } from './messages.js'
export function evaluationOptions(
  workflow: string,
  payload: Row,
  state: Row,
  args: Row,
  t: Copy,
  locale: Parameters<typeof localTime>[1],
) {
  const serviceField = referenceField(payload, 'deploymentId', 'deploymentRunId'),
    evaluationFields =
      workflow === 'evaluation'
        ? [serviceField, referenceField(payload, 'benchmarkVersionId', 'benchmarkRunId')]
        : []
  const scale =
    workflow === 'evaluation-scale' &&
    payload.cloudJobId &&
    state.scaleInfo?.jobId === payload.cloudJobId &&
    state.scaleInfo?.projectId === payload.projectId
      ? state.scaleInfo
      : undefined
  const profilePage =
    workflow === 'evaluation'
      ? cached(state, 'list_benchmark_resource_profiles', payload.projectId)
      : undefined
  const preferred =
    profilePage?.defaultProfile ?? profilePage?.items?.find((r: Row) => r.isDefault)?.resourceProfile
  const selectedProfile = profilePage?.items?.find(
    (r: Row) => r.resourceProfile === (payload.resourceProfile ?? preferred),
  )
  const capacityReason = selectedProfile?.unavailableReason ?? profilePage?.capacityReason
  const serviceId =
    payload.deploymentId ??
    (payload.deploymentRunId
      ? state.refs?.cloud?.find(
          (r: Row) => r.projectId === payload.projectId && r.runId === payload.deploymentRunId,
        )?.remoteId
      : undefined)
  const service = serviceId
    ? cached(state, 'list_deployments', payload.projectId)?.items?.find(
        (r: Row) => r.deploymentId === serviceId,
      )
    : undefined
  const expires = localTime(service?.expiresAt, locale)
  const noService =
    workflow === 'evaluation' &&
    serviceField === 'deploymentId' &&
    state.evaluationOptions?.list_deployments === 'ready' &&
    !assetOptions(serviceField, state, args, t).some((o) => !o.disabled)
  const evaluationBlocked =
    workflow === 'evaluation' &&
    evaluationFields.some((name: string) => {
      const query = sourceQuery(name)
      return (
        (query && state.evaluationOptions?.[query] !== 'ready') ||
        !assetOptions(name, state, args, t).some((o) => o.value === payload[name] && !o.disabled)
      )
    })

  return {
    scale,
    profilePage,
    preferred,
    selectedProfile,
    capacityReason,
    expires,
    noService,
    evaluationBlocked,
    serviceId,
    service,
    serviceField,
    evaluationFields,
  }
}
