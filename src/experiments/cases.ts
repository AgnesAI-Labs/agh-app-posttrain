import { apiClient } from '../api/client.js'
import { required } from '../contracts/required.js'
import { publicEvidence } from '../contracts/evidence.js'
import { digest } from '../training/contracts.js'
import type { RequestApi } from '../training/http.js'
// Alignment uses raw IDs internally. Reserve a namespace so a literal ID cannot impersonate an alias.
function displayId(id: string) {
  return publicEvidence(id) === id && !id.startsWith('masked-') ? id : 'masked-' + digest(id)
}
export type CaseEvidence = {
  caseId: string
  score?: number
  latencyMs?: number
  usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number }
}
type CaseMap = Map<string, CaseEvidence>
type ComparisonIdentity = {
  project: string
  baselineId: string
  candidateId: string
  benchmarkVersionId: string
  snapshotDigest: string
  totalCases: number
}
export type CaseCollector = (
  context: ComparisonIdentity,
) => Promise<{ baseline: CaseMap; candidate: CaseMap; complete: boolean }>

// Both the resumable reader and a single-shot comparison use the same identity, paging and redaction checks.
async function appendPage(
  api: RequestApi,
  project: string,
  job: string,
  signal: AbortSignal,
  found: Map<string, CaseEvidence>,
  offset: number,
): Promise<number | null> {
  const page = (await apiClient(api).evaluations.cases(
    { projectId: project, cloudJobId: job, offset, limit: 200 },
    signal,
  )) as { cloudJobId: string; items: Record<string, unknown>[]; nextOffset: number | null }
  signal.throwIfAborted()
  if (page.cloudJobId !== job || !Array.isArray(page.items)) throw Error('UPSTREAM_JOB_MISMATCH')
  for (const r of page.items) {
    if (typeof r?.caseId !== 'string' || !r.caseId.trim() || found.has(r.caseId))
      throw Error('EVALUATION_CASE_ID_INVALID')
    found.set(r.caseId, {
      ...publicEvidence({
        score: r.score,
        verdict: r.verdict,
        observedModel: r.observedModel,
        finish_reason: r.finish_reason,
        latencyMs: r.latencyMs,
        usage: r.usage,
        responseId: r.responseId,
        traceId: r.traceRef,
      }),
      caseId: displayId(r.caseId),
    })
  }
  if (found.size > 50000) throw Error('BENCHMARK_CASE_LIMIT_EXCEEDED')
  if (page.nextOffset === null) return null
  if (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset) throw Error('PAGINATION_INVALID')
  return page.nextOffset
}
export async function cases(api: RequestApi, project: string, job: string, signal: AbortSignal) {
  const found = new Map<string, CaseEvidence>()
  let offset = 0
  for (let n = 0; n < 251; n++) {
    signal.throwIfAborted()

    const next = await appendPage(api, project, job, signal, found, offset)
    if (next === null) return found
    offset = next
  }
  throw Error('CATALOG_READ_BUDGET_EXCEEDED')
}

// Keep the cache per access instance. Account epoch, workspace and the pair identify one in-flight comparison.
export function createCaseCollector() {
  const pending = new Map<
    string,
    {
      at: number
      started: number
      pages: { aOffset: number; bOffset: number }
      empty: { aOffset: number; bOffset: number }
      signature: string
      baseline: Map<string, CaseEvidence>
      candidate: Map<string, CaseEvidence>
      aOffset: number | null
      bOffset: number | null
      busy?: boolean
    }
  >()
  const collect =
    (scope: string, epoch: string, api: RequestApi, signal: AbortSignal): CaseCollector =>
    async (context) => {
      for (const [k, v] of pending) if (v.at < Date.now() - 300000) pending.delete(k)
      const id = digest([scope, epoch, context.project, context.baselineId, context.candidateId]),
        signature = digest(context)
      const previous = pending.get(id)
      if (!previous || previous.signature !== signature) {
        pending.delete(id)
        const oldest = pending.keys().next()
        if (pending.size >= 4 && !oldest.done) pending.delete(oldest.value)
        pending.set(id, {
          at: Date.now(),
          started: Date.now(),
          pages: { aOffset: 0, bOffset: 0 },
          empty: { aOffset: 0, bOffset: 0 },
          signature,
          baseline: new Map(),
          candidate: new Map(),
          aOffset: 0,
          bOffset: 0,
        })
      }
      const row = required(pending.get(id), 'MISSING_RECORD')
      // A late failure must not evict a replacement with a new snapshot.
      const discard = () => {
        if (pending.get(id) === row) pending.delete(id)
      }
      row.at = Date.now()
      if (row.busy) return { baseline: row.baseline, candidate: row.candidate, complete: false }
      row.busy = true
      const read = async (job: string, map: Map<string, CaseEvidence>, offsetKey: 'aOffset' | 'bOffset') => {
        const deadline = Date.now() + 10000
        for (let count = 0; count < 12 && Date.now() < deadline; count++) {
          signal.throwIfAborted()
          const offset = row[offsetKey]
          if (offset === null) break
          // Budgets span batches. A rising cursor alone is not evidence of progress.
          if (++row.pages[offsetKey] > 1024 || Date.now() - row.started > 900000)
            throw Error('CATALOG_READ_BUDGET_EXCEEDED')
          const countBefore = map.size
          row[offsetKey] = await appendPage(api, context.project, job, signal, map, offset)
          row.empty[offsetKey] = map.size === countBefore ? row.empty[offsetKey] + 1 : 0
          if (row[offsetKey] !== null && row.empty[offsetKey] >= 3) throw Error('PAGINATION_STALLED')
        }
      }
      try {
        await Promise.all([
          read(context.baselineId, row.baseline, 'aOffset'),
          read(context.candidateId, row.candidate, 'bOffset'),
        ])
        const complete = row.aOffset === null && row.bOffset === null
        if (
          complete &&
          (row.baseline.size !== context.totalCases || row.candidate.size !== context.totalCases)
        )
          discard()
        return { baseline: row.baseline, candidate: row.candidate, complete }
      } catch (error) {
        discard()
        throw error
      } finally {
        row.busy = false
      }
    }
  return collect
}
