type Measure = { count: number; baseline: number; candidate: number }
type Statistics = {
  baseline: number | null
  candidate: number | null
  binary: boolean
  unscored: number
  improved: number
  regressed: number
  unchanged: number
  tokens: Measure
  latency: Measure
}
type CaseRow = {
  caseId: string
  baseline: { score: number | null }
  candidate: { score: number | null }
  delta: number | null
}
type Job = { cloudJobId: string; summaryMetrics?: Record<string, number> }
type Pair = { baseline: Job; candidate: Job }
type Collecting = {
  state: 'collecting'
  comparable: false
  receivedBaseline: number
  receivedCandidate: number
  totalCases: number
}
type Blocked = Pair & {
  state?: undefined
  comparable: false
  reasons: string[]
  statistics?: undefined
  rows?: never
}
export type HistoryEntry = {
  statistics: Statistics
  modelEvidence?: { baseline: string | null; candidate: string | null }
  benchmarkVersionId: string
  snapshotDigest: string
  caseSetDigest?: string
  caseCount: number
}
type Complete = Pair &
  HistoryEntry & {
    state?: undefined
    comparable: true
    scorer?: unknown
    filteredCount: number
    offset: number
    rows: CaseRow[]
  }
export type ReportData = Complete | Blocked
export type Comparison = ReportData | Collecting
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const measure = (v: unknown) =>
  record(v) && count(v.count) && Number.isFinite(v.baseline) && Number.isFinite(v.candidate)
const numeric = (v: unknown) => v === null || Number.isFinite(v)
const job = (v: unknown) =>
  record(v) &&
  typeof v.cloudJobId === 'string' &&
  (v.summaryMetrics === undefined ||
    (record(v.summaryMetrics) && Object.values(v.summaryMetrics).every(Number.isFinite)))
const nullableId = (v: unknown) => v === null || typeof v === 'string'
function valid(v: unknown): v is Comparison {
  if (!record(v)) return false
  if (v.state === 'collecting')
    return (
      v.comparable === false && count(v.receivedBaseline) && count(v.receivedCandidate) && count(v.totalCases)
    )
  if (v.state !== undefined || !job(v.baseline) || !job(v.candidate)) return false
  if (v.comparable === false) return Array.isArray(v.reasons) && v.reasons.every((r) => typeof r === 'string')
  const s = v.statistics,
    m = v.modelEvidence
  if (
    v.comparable !== true ||
    !record(s) ||
    typeof s.binary !== 'boolean' ||
    !measure(s.tokens) ||
    !measure(s.latency)
  )
    return false
  if (
    ![s.improved, s.regressed, s.unchanged, s.unscored, v.filteredCount, v.caseCount, v.offset].every(count)
  )
    return false
  if (
    s.unscored === 0
      ? !Number.isFinite(s.baseline) || !Number.isFinite(s.candidate)
      : s.baseline !== null || s.candidate !== null
  )
    return false
  if (m !== undefined && (!record(m) || !nullableId(m.baseline) || !nullableId(m.candidate))) return false
  return (
    typeof v.benchmarkVersionId === 'string' &&
    typeof v.snapshotDigest === 'string' &&
    (v.caseSetDigest === undefined || typeof v.caseSetDigest === 'string') &&
    Array.isArray(v.rows) &&
    v.rows.every(
      (r) =>
        record(r) &&
        typeof r.caseId === 'string' &&
        record(r.baseline) &&
        record(r.candidate) &&
        numeric(r.baseline.score) &&
        numeric(r.candidate.score) &&
        numeric(r.delta),
    )
  )
}
export function comparisonResult(value: unknown) {
  if (!valid(value)) throw Error('INVALID_COMPARISON')
  return value
}
