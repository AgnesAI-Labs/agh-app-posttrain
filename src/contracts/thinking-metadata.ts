import { isThinkingPolicy, type ThinkingPolicy } from './thinking-policy.js'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
export type ThinkingStats = { total_samples?: number; thinking_samples?: number; thinking_ratio?: number }
export function thinkingStats(raw: unknown) {
  const data = record(raw)
  const stats: ThinkingStats = {}
  for (const key of ['total_samples', 'thinking_samples'] as const) {
    const n = data[key]
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) stats[key] = n
  }
  if (
    stats.thinking_samples != null &&
    stats.total_samples != null &&
    stats.thinking_samples > stats.total_samples
  )
    return
  const ratio = data.thinking_ratio
  if (typeof ratio === 'number' && ratio >= 0 && ratio <= 1) stats.thinking_ratio = ratio
  return Object.keys(stats).length ? stats : undefined
}
export function datasetThinking(data: Record<string, unknown>) {
  const stats = thinkingStats(data.thinking_stats)
  return stats ? { thinking_stats: stats } : {}
}
export type ThinkingContract = {
  policy?: ThinkingPolicy
  model_thinking_origin?: 'native' | 'injected'
  enable_thinking_default?: boolean
  preserve_thinking_default?: boolean
  think_open_tag?: string
  think_close_tag?: string
  template_sha256?: string
}
export function structureThinking(raw: unknown) {
  const snapshot = record(raw)
  const data = record(snapshot.thinking_contract)
  const contract: ThinkingContract = {}
  if (isThinkingPolicy(data.policy)) contract.policy = data.policy
  if (data.model_thinking_origin === 'native' || data.model_thinking_origin === 'injected')
    contract.model_thinking_origin = data.model_thinking_origin
  for (const key of ['enable_thinking_default', 'preserve_thinking_default'] as const) {
    const value = data[key]
    if (typeof value === 'boolean') contract[key] = value
  }
  for (const key of ['think_open_tag', 'think_close_tag'] as const) {
    const value = data[key]
    if (typeof value === 'string' && value.trim() && value.length <= 128) contract[key] = value
  }
  if (typeof data.template_sha256 === 'string' && /^[a-f0-9]{64}$/i.test(data.template_sha256))
    contract.template_sha256 = data.template_sha256
  const stats = thinkingStats(snapshot.thinking_data_stats)
  return {
    ...(Object.keys(contract).length ? { thinking_contract: contract } : {}),
    ...(stats ? { thinking_data_stats: stats } : {}),
  }
}
