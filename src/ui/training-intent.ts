import type { Row } from './view-data.js'
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value
/** Refuse an unexpectedly prepared draft before asking the Host to authorize its frozen request. */
export function assertPreparedTraining(result: Row, input: Row, planId: string) {
  if (
    result.kind !== 'training' ||
    result.phase !== 'prepared' ||
    !result.id ||
    !result.digest ||
    !result.spec ||
    !planId
  )
    throw Error('TRAINING_PREPARATION_NOT_CONFIRMED')
  const spec = result.spec
  if (
    spec.planId !== planId ||
    spec.thinkingPolicy !== input.thinkingPolicy ||
    ['projectId', 'modelId', 'datasetId'].some(
      (key) => String(spec[key]).toLowerCase() !== String(input[key]).toLowerCase(),
    ) ||
    [
      'site',
      'gpuModel',
      'gpuCount',
      'preferredGpuModels',
      'recipeId',
      'trainingObjective',
      'updateMethod',
    ].some((key) => JSON.stringify(spec[key]) !== JSON.stringify(input[key])) ||
    ['goal', 'successCriteria'].some(
      (key) => String(spec[key] ?? '').trim() !== String(input[key] ?? '').trim(),
    ) ||
    JSON.stringify(canonical(spec.trainingOptions ?? {})) !==
      JSON.stringify(canonical(input.trainingOptions ?? {}))
  )
    throw Error('TRAINING_CONFIGURATION_CHANGED')
}
/** A fresh revision is usable only when it still represents the exact clicked business configuration. */
export function assertTrainingDraft(
  plan: { id?: string; revision?: number; args?: Record<string, unknown> },
  input: Record<string, unknown>,
) {
  const args = plan.args
  if (!plan.id || !Number.isSafeInteger(plan.revision) || !args) throw Error('TRAINING_CONFIGURATION_CHANGED')
  if (
    args.thinkingPolicy !== input.thinkingPolicy ||
    ['projectId', 'modelId', 'datasetId'].some(
      (key) => String(args[key] ?? '').toLowerCase() !== String(input[key] ?? '').toLowerCase(),
    ) ||
    [
      'site',
      'gpuModel',
      'gpuCount',
      'preferredGpuModels',
      'recipeId',
      'recipeSourceId',
      'trainingObjective',
      'updateMethod',
      'method',
      'goal',
      'successCriteria',
      'resourcePreference',
      'budget',
      'constraints',
    ].some(
      (key) => input[key] !== undefined && String(args[key] ?? '').trim() !== String(input[key] ?? '').trim(),
    ) ||
    JSON.stringify(canonical(args.trainingOptions ?? {})) !==
      JSON.stringify(canonical(input.trainingOptions ?? {}))
  )
    throw Error('TRAINING_CONFIGURATION_CHANGED')
}
