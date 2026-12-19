export type TrainingIntent = {
  budget: string
  resourcePreference: string
  method: string
  trainingObjective?: string
  updateMethod?: string
}
const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, '')
/** Legacy natural-language hints remain constraints, never a source of recipe identifiers. */
export function trainingAxes(request: Pick<TrainingIntent, 'method' | 'trainingObjective' | 'updateMethod'>) {
  const method = normalize(request.method).replace(/\((?:具体)?配方由平台决定\)$/, '')
  const updateMethod = ['lora', 'lorasft'].includes(method)
    ? 'lora'
    : ['qlora', 'qlorasft'].includes(method)
      ? 'qlora'
      : ['full', 'fullsft', '全参微调'].includes(method)
        ? 'full'
        : ['freeze', 'freezesft', '冻结微调'].includes(method)
          ? 'freeze'
          : undefined
  const trainingObjective =
    updateMethod || ['sft', '监督微调', 'sft指令微调', 'sft监督微调'].includes(method) ? 'sft' : undefined
  return {
    trainingObjective: request.trainingObjective || trainingObjective,
    updateMethod: request.updateMethod || updateMethod,
  }
}
/** Project catalogs own recipe availability and axes; preserve card/budget refusal and legacy default plans. */
export function trainingRequirementError(request: TrainingIntent, recipeId?: string | null) {
  if (request.budget.trim()) return 'HARD_BUDGET_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT' as const
  if (
    ![
      '',
      '平台默认',
      '平台默认训练卡',
      '平台默认资源',
      '平台默认训练资源',
      'default',
      'platformdefault',
    ].includes(normalize(request.resourcePreference))
  )
    return 'CARD_SELECTION_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT' as const
  const axes = trainingAxes(request),
    legacy = trainingAxes({ method: request.method })
  if (
    (legacy.trainingObjective &&
      request.trainingObjective &&
      legacy.trainingObjective !== request.trainingObjective) ||
    (legacy.updateMethod && request.updateMethod && legacy.updateMethod !== request.updateMethod)
  )
    return 'TRAINING_RECIPE_AXES_MISMATCH' as const
  if ((axes.updateMethod || request.trainingObjective) && !recipeId)
    return 'TRAINING_RECIPE_REQUIRED' as const
  const method = normalize(request.method).replace(/\((?:具体)?配方由平台决定\)$/, '')
  if (
    ![
      '',
      'sft',
      'lora',
      'lorasft',
      'qlora',
      'qlorasft',
      'full',
      'fullsft',
      'freeze',
      'freezesft',
      '全参微调',
      '冻结微调',
      '监督微调',
      'sft指令微调',
      'sft监督微调',
      '平台默认',
      '平台默认配方',
    ].includes(method)
  )
    return 'TRAINING_METHOD_NOT_SUPPORTED' as const
  return null
}
export function recipeMatchesAxes(
  recipe: Record<string, unknown>,
  axes: { trainingObjective?: string; updateMethod?: string },
) {
  return (
    (!axes.trainingObjective || recipe.trainingObjective === axes.trainingObjective) &&
    (!axes.updateMethod || recipe.updateMethod === axes.updateMethod)
  )
}
