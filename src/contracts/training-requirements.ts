/** Explicit aliases for platform defaults; never infer away a card or budget constraint. */
export function trainingRequirementError(request: { budget: string; resourcePreference: string; method: string }, recipeId?: string | null) {
  if (request.budget.trim()) return 'HARD_BUDGET_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT' as const
  const normalize = (value: string) => value.normalize('NFKC').trim().toLowerCase().replace(/[\s_-]/g, '')
  const resource = normalize(request.resourcePreference)
  if (!['', '平台默认', '平台默认训练卡', '平台默认资源', '平台默认训练资源', 'default', 'platformdefault'].includes(resource))
    return 'CARD_SELECTION_NOT_SUPPORTED_REMOVE_CONSTRAINT_OR_WAIT' as const
  const method = normalize(request.method).replace(/\((?:具体)?配方由平台决定\)$/, '')
  const wanted = ['qlora', 'qlorasft'].includes(method) ? 'sft-qlora-v1' : ['full', 'fullsft', '全参微调'].includes(method) ? 'sft-full-v1' : ['freeze', 'freezesft', '冻结微调'].includes(method) ? 'sft-freeze-v1' : ['lora', 'lorasft'].includes(method) ? 'sft-lora-v1' : undefined
  if (wanted && recipeId !== wanted) return 'TRAINING_RECIPE_REQUIRED' as const
  if (!['', 'sft', 'lora', 'lorasft', 'qlora', 'qlorasft', 'full', 'fullsft', 'freeze', 'freezesft', '全参微调', '冻结微调', '监督微调', 'sft指令微调', 'sft监督微调', '平台默认', '平台默认配方'].includes(method))
    return 'TRAINING_METHOD_NOT_SUPPORTED' as const
  return null
}
