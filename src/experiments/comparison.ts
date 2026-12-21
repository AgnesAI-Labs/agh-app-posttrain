import type { Responses } from '../api/wire.js'
import { apiClient, type PosttrainClient } from '../api/client.js'
import { publicEvidence } from '../contracts/evidence.js'
import { digest, uuid } from '../training/contracts.js'
import type { RequestApi } from '../training/http.js'
import { cases, type CaseCollector } from './cases.js'
import { comparisonPage, type CaseQuery } from './statistics.js'
type Evaluation = Responses['readEvaluationInProject'] & { snapshotDigest?: string }
const metrics = (value: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([k, v]) => /^[a-zA-Z][a-zA-Z0-9_.-]{0,127}$/.test(k) && typeof v === 'number' && Number.isFinite(v),
    ),
  )
async function metadata(client: PosttrainClient, project: string, jobId: string, signal: AbortSignal) {
  let offset = 0
  const seen = new Set<number>()
  for (let n = 0; n < 500; n++) {
    if (seen.has(offset)) throw Error('PAGINATION_INVALID')
    seen.add(offset)
    const page = await client.evaluations.list({ projectId: project, offset, limit: 200 }, signal)
    if (!('items' in page)) throw Error('EVALUATION_IDENTITY_NOT_FOUND')
    const row = page.items?.find((r) => r.cloudJobId === jobId)
    if (row) return row
    if (page.nextOffset === null || page.nextOffset === undefined) break
    offset = Number(page.nextOffset)
  }
  throw Error('EVALUATION_IDENTITY_NOT_FOUND')
}
export async function compareEvaluations(
  api: RequestApi,
  project: string,
  baselineId: string,
  candidateId: string,
  signal: AbortSignal,
  cloud: import('../cloud/contracts.js').CloudRecord[] = [],
  offset = 0,
  collector?: CaseCollector,
  query: CaseQuery = {},
) {
  uuid(project)
  uuid(baselineId)
  uuid(candidateId)
  if (baselineId === candidateId) throw Error('DISTINCT_EVALUATIONS_REQUIRED')
  const client = apiClient(api)
  const ownA = cloud.find(
      (r) =>
        r.input?.projectId === project && r.input.operation === 'evaluation' && r.remoteId === baselineId,
    ),
    ownB = cloud.find(
      (r) =>
        r.input?.projectId === project && r.input.operation === 'evaluation' && r.remoteId === candidateId,
    )
  const [first, second, am, bm] = await Promise.all([
    client.evaluations.get({ projectId: project, cloudJobId: baselineId }, signal),
    client.evaluations.get({ projectId: project, cloudJobId: candidateId }, signal),
    ownA
      ? Promise.resolve({
          benchmarkVersionId: ownA.request.body?.benchmarkVersionId,
          targetId: (ownA.request.body?.target as { targetId?: string })?.targetId,
        })
      : metadata(client, project, baselineId, signal),
    ownB
      ? Promise.resolve({
          benchmarkVersionId: ownB.request.body?.benchmarkVersionId,
          targetId: (ownB.request.body?.target as { targetId?: string })?.targetId,
        })
      : metadata(client, project, candidateId, signal),
  ])
  const a: Evaluation = first,
    b: Evaluation = second
  if (a.cloudJobId !== baselineId || b.cloudJobId !== candidateId) throw Error('UPSTREAM_JOB_MISMATCH')
  const reasons: string[] = []
  if (a.state !== 'completed' || b.state !== 'completed')
    reasons.push('两次评测均须完成；部分结果不能判定胜负。')
  if (!am.benchmarkVersionId || am.benchmarkVersionId !== bm.benchmarkVersionId)
    reasons.push('基线与候选未使用同一冻结题集。')
  if (
    !Number.isSafeInteger(a.totalCases) ||
    a.totalCases <= 0 ||
    a.totalCases !== b.totalCases ||
    a.completedCases !== a.totalCases ||
    b.completedCases !== b.totalCases
  )
    reasons.push('评测范围不同或尚未取得完整结果。')
  const ar = ownA,
    br = ownB
  const normalize = (value: unknown) =>
    typeof value === 'string' ? value.replace(/^sha256:(?=[a-f0-9]{64}$)/, '') : value
  if (
    ar &&
    br &&
    digest([
      ar.request.body?.runnerSpec,
      normalize(ar.request.body?.snapshotDigest),
      Number(ar.request.body?.caseLimit) > 0 ? ar.request.body?.caseLimit : null,
    ]) !==
      digest([
        br.request.body?.runnerSpec,
        normalize(br.request.body?.snapshotDigest),
        Number(br.request.body?.caseLimit) > 0 ? br.request.body?.caseLimit : null,
      ])
  )
    reasons.push('固定的 Runner、摘要或题目范围不同。')
  if (a.snapshotDigest && b.snapshotDigest && normalize(a.snapshotDigest) !== normalize(b.snapshotDigest))
    reasons.push('两次评测的题集摘要不一致。')
  const summary = {
    modelEvidence: { baseline: ownA?.modelVersionId ?? null, candidate: ownB?.modelVersionId ?? null },
    baseline: {
      cloudJobId: baselineId,
      ...publicEvidence(a),
      summaryMetrics: metrics(a.summaryMetrics ?? a.artifacts?.summaryMetrics ?? {}),
    },
    candidate: {
      cloudJobId: candidateId,
      ...publicEvidence(b),
      summaryMetrics: metrics(b.summaryMetrics ?? b.artifacts?.summaryMetrics ?? {}),
    },
  }
  if (reasons.length) return { comparable: false, reasons, ...summary, rows: [], offset, nextOffset: null }
  if (typeof am.benchmarkVersionId !== 'string') throw Error('BENCHMARK_TEMPLATE_NOT_READY')
  const frozen = await client.benchmarks.get(
    { projectId: project, benchmarkVersionId: am.benchmarkVersionId },
    signal,
  )
  if (frozen.benchmarkVersionId !== am.benchmarkVersionId || !frozen.snapshotDigest || !frozen.runnerSpec)
    throw Error('BENCHMARK_TEMPLATE_NOT_READY')
  if (
    [
      a.snapshotDigest,
      b.snapshotDigest,
      ar?.request?.body?.snapshotDigest,
      br?.request?.body?.snapshotDigest,
    ].some((d) => d && normalize(d) !== normalize(frozen.snapshotDigest))
  )
    return {
      comparable: false,
      reasons: ['评测记录与冻结题集的摘要不一致。'],
      ...summary,
      rows: [],
      offset,
      nextOffset: null,
    }
  const collected = collector
    ? await collector({
        project,
        baselineId,
        candidateId,
        benchmarkVersionId: frozen.benchmarkVersionId,
        snapshotDigest: frozen.snapshotDigest,
        totalCases: a.totalCases,
      })
    : null
  if (collected && !collected.complete)
    return {
      state: 'collecting',
      comparable: false,
      reasons: ['正在分页读取完整逐题结果。'],
      ...summary,
      receivedBaseline: collected.baseline.size,
      receivedCandidate: collected.candidate.size,
      totalCases: a.totalCases,
      rows: [],
      offset,
      nextOffset: null,
    }
  const [ac, bc] = collected
    ? [collected.baseline, collected.candidate]
    : await Promise.all([cases(api, project, baselineId, signal), cases(api, project, candidateId, signal)])
  if (
    ac.size !== a.totalCases ||
    bc.size !== b.totalCases ||
    ac.size !== bc.size ||
    [...ac.keys()].some((k) => !bc.has(k))
  )
    return {
      comparable: false,
      reasons: ['逐题结果不完整或 caseId 未完全对齐。'],
      ...summary,
      rows: [],
      offset,
      nextOffset: null,
    }
  return {
    comparable: true,
    reasons: [],
    ...summary,
    benchmarkVersionId: frozen.benchmarkVersionId,
    snapshotDigest: frozen.snapshotDigest,
    generation: publicEvidence(frozen.generation),
    scorer: frozen.scorer ?? frozen.runnerSpec.scorer,
    ...comparisonPage(ac, bc, offset, query),
  }
}
