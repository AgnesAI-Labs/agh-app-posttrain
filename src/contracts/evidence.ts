import { queueRejection, queueFacts } from './queue.js'
/** Public diagnostic facts only. Secret values and payloads never enter durable receipts. */
const keys = new Set(
  `failedStage executorStage errorType attempts gpuModel gpuIds price perGpuHour perHour currency gpuId historical schedulingBlocker nextCheckAt causeObservedAt context_length modelContextLimit inferenceReadTimeoutSeconds servingProfile startupParameters modelReleaseId nativeModelId nativeInstanceId accessScope gpuCount weightNetworkBytes siteTransferBytes hubDownloads percent speedBps totalBytes telemetryCoverage sampleCount cancellationRequested lengthLimitedCases errorMessage id modelId datasetId revision invitedBy accepted pending acknowledged cancellation type versionId manifestVersionId weightVersionId files algorithm value artifact_id digest artifact baseModel dataset metrics serving jobId method caseId score verdict responseText traceRef traceSource requestTrace requestId traceId cloudJobId deploymentId projectId workloadId kind state status phase terminal observedAt createdAt updatedAt startedAt finishedAt lastSuccessfulObservationAt pollAfterSeconds resourceReleasedAt releasedAt expiresAt reason reasonCodes code errorNumber causeCode causeErrorNumber category stage message nextAction evidenceState retryable retryAction retryAfterSeconds exitCode upstreamHttpStatus shards shardId shardIndex ordinal podUid podName nativeJobId nativeShardId nativeId namespace cluster executionMode provider site region allocatedShards desiredShards activeShards completedShards failedShards count total completed failed succeeded queued running durationSeconds resourceSeconds cpuSeconds gpuSeconds memoryGbSeconds resourceTime cpu memoryGb gpu deviceRef resourceProfile progress counts diagnostics diagnostic lastError attempt attemptId attempt_id round_id timestamp at event level bytes total_bytes speed_bps duration_seconds global_step loss epoch source unit modelVersionId model_version_id benchmarkVersionId snapshotDigest targetId runId caseLimit caseCount maxCompletionTokens temperature top_p topP stopSequences scorer runnerSpecDigest receiptRef receiptExpiresAt secretAvailable tokenId name scopes revokedAt subjects members subject role invitedAt invitation accepted blockers modelVersionId usage prompt_tokens completion_tokens total_tokens responseId finish_reason model weightDigest manifestSha256 manifestVersion artifactId size sha256 contentType filename format artifact_ref observedModel totalCases completedCases allocated started finished ready shardsTotal totalShards workerId executionId elapsedSeconds activeSeconds resources worker sourceRevision license split taskFamily language generation readinessProbe latencyMs aggregation availability availabilityReason queue position estimatedWaitSeconds requestExpiresAt estimateBasis activeLeaseExpiresAt resourceLease budget schema schemaVersion`.split(
    /\s+/,
  ),
)
const redact = (s: string) =>
  s
    .replace(/https?:\/\/[^\s"<>]+/gi, '[url redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(
      /((?:token|api[_-]?key|password|secret|authorization|q-signature)\s*[=:]\s*)[^\s,;]+/gi,
      '$1[redacted]',
    )
export function publicEvidence(value: Record<string, unknown>): Record<string, unknown>
export function publicEvidence(value: unknown, depth?: number): unknown
export function publicEvidence(value: unknown, depth = 0): unknown {
  if (depth > 10) return null
  if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
    return value
  if (typeof value === 'string') return redact(value).slice(0, 4096)
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => publicEvidence(v, depth + 1))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([k]) =>
            keys.has(k) || (k === 'details' && (value as Record<string, unknown>).code === 'queue_full'),
        )
        .slice(0, 100)
        .map(([k, v]) => [
          k,
          k === 'details' ? queueRejection(v) : k === 'queue' ? queueFacts(v) : publicEvidence(v, depth + 1),
        ]),
    )
  return null
}
type PollState = {
  reason?: { retryAction?: string; retryAfterSeconds?: number }
  aggregate?: PollState
  pollAfterSeconds?: number
  poll_after_seconds?: number
  state?: string
  status?: string
  resourceReleasedAt?: string
  releasedAt?: string
}
export function pollDelay(raw: unknown, fallback = 3) {
  const value = raw as PollState
  const r = value?.reason ?? value?.aggregate?.reason,
    delay =
      r?.retryAction === 'poll'
        ? r.retryAfterSeconds
        : (value?.pollAfterSeconds ?? value?.aggregate?.pollAfterSeconds ?? value?.poll_after_seconds)
  return Math.max(1, Math.min(3600, Number(delay) || fallback)) * 1000
}
export const pendingEvidence = (raw: unknown) => {
  const value = raw as PollState
  return value?.reason?.retryAction === 'poll' || value?.aggregate?.reason?.retryAction === 'poll'
}
export const releaseConfirmed = (raw: unknown) => {
  const value = raw as PollState
  return (
    String(value?.state ?? value?.status) === 'released' ||
    (['deleted', 'expired'].includes(String(value?.state ?? value?.status)) &&
      Number.isFinite(Date.parse(value?.resourceReleasedAt ?? value?.releasedAt ?? '')))
  )
}
/** Metric maps have dynamic names, but only numeric values and declared non-secret metadata survive. */
export function metricEvidence(value: unknown, depth = 0): unknown {
  if (depth > 8) return null
  if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
    return value
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => metricEvidence(v, depth + 1))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([k, v]) =>
            /^[a-zA-Z0-9_.:-]{1,128}$/.test(k) &&
            !['token', 'secret', 'password', 'authorization', 'credential'].includes(k.toLowerCase()) &&
            (typeof v !== 'string' ||
              ['state', 'source', 'phase', 'unit', 'deviceRef', 'shardId', 'site'].includes(k)),
        )
        .slice(0, 256)
        .map(([k, v]) => [k, typeof v === 'string' ? publicEvidence(v) : metricEvidence(v, depth + 1)]),
    )
  return null
}
