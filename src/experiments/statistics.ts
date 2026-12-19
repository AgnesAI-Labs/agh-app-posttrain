import { required } from '../contracts/required.js'
import { comparisonBatchSize } from '../contracts/comparison.js'
import { digest } from '../training/contracts.js'
import type { CaseEvidence } from './cases.js'
// Statistics describe the entire aligned set. Filtering only affects the page of evidence.
export type CaseQuery = { caseFilter?: string; caseSearch?: string }
export function comparisonPage(
  ac: ReadonlyMap<string, CaseEvidence>,
  bc: ReadonlyMap<string, CaseEvidence>,
  offset: number,
  query: CaseQuery,
) {
  const stats = { improved: 0, regressed: 0, unchanged: 0, unscored: 0 }
  const latency = { count: 0, baseline: 0, candidate: 0 },
    tokens = { count: 0, baseline: 0, candidate: 0 }
  function pair(metric: typeof latency, a: number | undefined, b: number | undefined) {
    if (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= 0) {
      metric.count++
      metric.baseline += a
      metric.candidate += b
    }
  }
  const total = (usage?: CaseEvidence['usage']) => {
    if (!usage) return NaN
    if (usage.total_tokens != null) return usage.total_tokens
    const { prompt_tokens: prompt, completion_tokens: completion } = usage
    return prompt !== undefined &&
      completion !== undefined &&
      [prompt, completion].every((n) => Number.isSafeInteger(n) && n >= 0)
      ? prompt + completion
      : NaN
  }
  const term = query.caseSearch?.trim().toLowerCase()
  let left = 0,
    right = 0,
    binary = true
  const ids: string[] = []
  for (const [id, a] of ac) {
    const b = required(bc.get(id), 'MISSING_RECORD')
    const { score: x } = a,
      { score: y } = b
    const scored = x !== undefined && y !== undefined && Number.isFinite(x) && Number.isFinite(y)
    const change = !scored ? 'unscored' : x < y ? 'improved' : x > y ? 'regressed' : 'unchanged'
    stats[change]++
    if (scored) {
      left += x
      right += y
    }
    if (!scored || ![0, 1].includes(x) || ![0, 1].includes(y)) binary = false
    pair(latency, a.latencyMs, b.latencyMs)
    pair(tokens, total(a.usage), total(b.usage))
    if (query.caseFilter && query.caseFilter !== 'all' && change !== query.caseFilter) continue
    if (!term || a.caseId.toLowerCase().includes(term)) ids.push(id)
  }
  const mean = (sum: number) => (ac.size && !stats.unscored ? sum / ac.size : null)
  const size = comparisonBatchSize,
    rows = ids
      .sort()
      .slice(offset, offset + size)
      .map((caseId) => {
        const baseline = required(ac.get(caseId), 'MISSING_RECORD'),
          candidate = required(bc.get(caseId), 'MISSING_RECORD')
        const delta =
          baseline.score !== undefined &&
          candidate.score !== undefined &&
          Number.isFinite(baseline.score) &&
          Number.isFinite(candidate.score)
            ? candidate.score - baseline.score
            : null
        return { caseId: baseline.caseId, baseline, candidate, delta }
      })
  return {
    caseSetDigest: digest([...ac.keys()].sort()),
    statistics: { ...stats, binary, baseline: mean(left), candidate: mean(right), latency, tokens },
    caseCount: ac.size,
    filteredCount: ids.length,
    rows,
    offset,
    nextOffset: offset + size < ids.length ? offset + size : null,
  }
}
