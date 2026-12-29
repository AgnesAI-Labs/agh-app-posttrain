export const thinkingPolicies = ['inherit', 'disabled', 'last_turn_only', 'preserve_all_turns'] as const
export type ThinkingPolicy = (typeof thinkingPolicies)[number]
export function isThinkingPolicy(value: unknown): value is ThinkingPolicy {
  return thinkingPolicies.some((policy) => policy === value)
}
export const thinkingPolicyLabels: Record<ThinkingPolicy, string> = {
  inherit: '继承基座模型',
  disabled: '关闭思考（直答模式）',
  last_turn_only: '仅保留当前轮思考',
  preserve_all_turns: '保留所有轮次的思考',
}
export function isCptRecipe(recipeId?: string | null, objective?: unknown) {
  return recipeId === 'cpt-lora-v1' || recipeId === 'cpt-freeze-v1' || objective === 'cpt'
}
export function incompatiblePolicy(policy: unknown, recipeId?: string | null, objective?: unknown) {
  return policy !== undefined && policy !== 'inherit' && isCptRecipe(recipeId, objective)
}
