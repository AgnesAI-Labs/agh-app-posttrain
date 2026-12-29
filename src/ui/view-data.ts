// Shared optional fields of projected records consumed across workbench modules.
// Extension fields stay unknown until their owning view narrows them.
export type DraftTask = Row & { id: string; tool: string; revision: number }
export interface Row
  extends Record<string, unknown>,
    WorkspaceFields,
    TaskFields,
    CatalogFields,
    ModelFields,
    EvaluationFields,
    TransferFields,
    CapacityFields,
    ObservationFields {
  at?: string
  content?: string
  createdAt?: string
  created_at?: string
  dataKey?: string
  exhausted?: boolean
  finishedAt?: string
  platformObservedAt?: string
  pageKey?: string
  rangeEnd?: string
  firstPageSize?: number
  id?: string
  items?: Row[]
  key?: string
  kind?: string
  label?: string
  level?: string
  loading?: boolean
  nextCursor?: number
  nextOffset?: number | null
  next_page?: number
  note?: string
  observedAt?: string
  observed_at?: string
  offset?: number
  ordinal?: number
  phase?: string
  savedPhase?: string
  received?: number
  receivedAt?: string
  recordedAt?: string
  retrying?: boolean
  revision?: number
  rows?: Row[]
  search?: string
  shortId?: string
  source?: string
  startedAt?: string
  state?: string
  text?: string
  time?: string
  timestamp?: string
  title?: string
  total?: number
  ttlSec?: number
  type?: string
  unavailable?: boolean
  unavailableReason?: string
  updatedAt?: string
  value?: unknown
  workspace?: Row
}

interface WorkspaceFields {
  assistance?: Row
  assistanceId?: string
  assistancePending?: boolean
  auth?: Row
  authenticated?: boolean
  cwd?: string
  invitedBy?: string
  iv?: string
  lastProjectId?: string
  launchPending?: boolean
  launchProtocol?: string
  locale?: string
  projectId?: string
  projectName?: string
  projects?: Row[]
  role?: string
  sessionId?: string
  startCommandId?: string
  subject?: string
  workspaceId?: string
}

interface TaskFields {
  action?: string
  agentAssist?: boolean
  approval?: boolean
  approvalStatus?: string
  canExecute?: boolean
  category?: string
  categoryKey?: string
  cloud?: Row[]
  cloudJobId?: string
  code?: string
  controls?: Row
  diagnostic?: Row
  effective_options?: Row
  error?: string
  errorEvidence?: Row
  estimatedWaitSeconds?: number
  failure?: { code: string; status?: number; query: string }
  jobId?: string
  jobsAhead?: number
  lastError?: string
  operation?: string
  operationId?: string
  outcome?: string
  pending?: (Row & {
    taskId: string
    ticketId: string
    operationId: string
    handoff?: boolean
    needsReview?: boolean
  })[]
  plan?: Row & { revision: number }
  planRevision?: number
  position?: number
  queue?: Row | null
  queuePosition?: number
  queuedCount?: number
  queueDepth?: number
  maxQueueDepth?: number
  maxQueueWaitSeconds?: number
  estimateRangeSeconds?: number[]
  retryAfterSeconds?: number
  readinessProbe?: Row
  reason?: Row | string
  reasonCodes?: string[]
  reasons?: string[]
  receipt?: Row
  receiptRef?: string
  remoteId?: string
  requestTrace?: Row
  requiresApproval?: boolean
  retryAction?: string
  review?: Row
  run?: Row
  runId?: string
  schedulingBlocker?: Row
  scope?: string
  selectedTask?: DraftTask
  service?: string
  sourceJobId?: string
  specDigest?: string
  status?: string
  target?: Row
  targetId?: string
  task?: DraftTask
  taskId?: string
  tasks?: Row[]
  terminal?: boolean
  ticketId?: string
  tool?: string
  traceId?: string
  trainingJobId?: string
  waitSeconds?: number
  workloadId?: string
  workloadKind?: string
}

interface CatalogFields {
  anyOf?: Row[]
  args?: Row
  blockers?: string[]
  catalogId?: string
  catalogs?: (Row & { value?: Row })[]
  checks?: Row[]
  columns?: Row[]
  default?: number
  disabled?: boolean
  enum?: string[]
  fields?: Row[]
  input?: Row
  isError?: boolean
  lastResult?: Row | null
  missing?: string[]
  oneOf?: Row[]
  options?: Record<string, Row>
  output?: Row
  properties?: Record<string, Row>
  query?: string
  request?: Row
  required?: string[]
  result?: Row
  schema?: Row
  spec?: Row
  localSnapshot?: Row
  linkedObservation?: Row
  linkedDetail?: Row
  structured?: Row
  tools?: Row[]
}

interface ModelFields {
  baseModel?: Row
  configuration?: Row
  contextLength?: number
  conversion?: Row
  dataset?: Row
  datasetFormat?: string
  datasetId?: string
  datasetName?: string
  datasetRunId?: string
  datasetVersionId?: string
  dataset_name?: string
  dataset_version_id?: string
  datasets?: Row[]
  serviceName?: string
  stopHistory?: Row[]
  deploymentId?: string
  endpoint?: Row
  engineType?: string
  generation?: Row
  inputModelId?: string
  maxCompletionTokens?: number | null
  model?: Row
  modelId?: string
  modelName?: string
  modelVersionId?: string
  model_name?: string
  model_version_id?: string
  models?: string[] | Row[]
  name?: string
  outputModelId?: string
  outputState?: string
  prompt?: string
  protocol?: string
  readyTime?: number | null
  ready_at?: string | null
  recipeId?: string | null
  thinkingPolicy?: import('../contracts/thinking-policy.js').ThinkingPolicy
  recipeSourceId?: string | null
  recipe_id?: string
  refs?: { training?: Row[]; cloud?: Row[]; benchmarks?: Row[] }
  samples?: number | Row[]
  startupParameters?: { context_length?: { minimum: number; maximum: number } }
  stop?: string[]
  stopSequences?: string[] | null
  training?: Row
  trainingObjective?: string
  trainingOptions?: Record<string, unknown>
  trainingOutputs?: Row[]
  updateMethod?: string
  versionId?: string
}

export interface PlatformWarning {
  code: string
  message?: string
  severity?: string
  metrics?: Record<string, number>
}
interface EvaluationFields {
  thinkingControlSupported?: boolean
  defaultThinkingEnabled?: boolean
  preserveThinkingSupported?: boolean
  defaultPreserveThinking?: boolean
  preserveThinking?: boolean
  reasoning_content?: string
  reasoningTruncated?: boolean
  reply?: string
  enableThinking?: boolean
  qualityWarnings?: PlatformWarning[]
  warnings?: PlatformWarning[]
  thinkingDiagnostics?: Row
  caseResults?: Row[]
  caseResultsPartial?: boolean
  baselineJobId?: string
  benchmark?: Row
  benchmarkImportId?: string
  benchmarkName?: string
  benchmarkVersionId?: string
  benchmarks?: Row[]
  candidateJobId?: string
  caseCount?: number
  caseFilter?: string
  caseId?: string
  caseLimit?: number
  caseSearch?: string
  completedCases?: number
  decisions?: Row[]
  delta?: number
  evaluationObservedAt?: string
  evaluationOptions?: Record<string, string>
  evaluationState?: string
  responseText?: string
  scoredResponseText?: string
  thinkingIncomplete?: boolean
  thinkingStripped?: boolean
  thinkingChars?: number
  thinkingTruncatedByStop?: boolean
  roundIndex?: number
  score?: number
  scorer?: string
  scorers?: string[]
  summaryMetrics?: Record<string, number>
  totalCases?: number
  verdict?: string
}

interface TransferFields {
  archive?: Row
  artifactId?: string
  artifact_id?: string
  bytes?: number
  digest?: string
  download?: Row
  downloadedBytes?: number
  expires?: number
  expiresAt?: string
  file?: string
  fileId?: string
  format?: string
  importId?: string
  inputFormat?: string
  trainingFormat?: string
  path?: string
  requestExpiresAt?: string
  size?: number
  sourceRef?: string
  sourceUrl?: string
  speedBps?: number
  totalBytes?: number
  transferredBytes?: number
  url?: string
}

interface CapacityFields {
  allocatedShards?: number
  billingBasis?: string
  capacity?: Row
  capacityReason?: string
  capacityState?: string
  cloudPhase?: string
  cpu?: number
  cpuAvailable?: number
  cpuTotal?: number
  defaultGpuCount?: number
  defaultProfile?: string
  defaultSite?: string
  desiredShards?: number
  freshness?: string
  gpu?: number | Row
  gpuAllocatable?: number
  gpuAllocated?: number
  gpuAvailable?: number
  gpuCount?: number
  gpuIds?: string[]
  gpuModels?: string[]
  gpuTotal?: number
  grantedAt?: string
  healthStatus?: string
  leaseId?: string
  maxAllocatableShards?: number
  maxShards?: number
  memoryAvailableGb?: number
  memoryTotalGb?: number
  memoryUnit?: string
  poolId?: string
  preferredGpuModels?: string[]
  price?: Row
  prices?: Row[]
  profile?: string
  provider?: string
  purpose?: string
  releasedAt?: string
  resourceProfile?: string
  resourceReleasedAt?: string
  scaleInfo?: Row
  schedulingPolicy?: { mode?: string; preemptionEnabled?: boolean }
  shards?: Row
  site?: string
  supportedGpuCounts?: number[]
  usage?: Row
}

interface ObservationFields {
  aggregate?: Row
  attempt_id?: string | null
  attempts?: Row[]
  byKind?: Record<string, number>
  completed?: number
  detail?: Row
  details?: Row
  deviceRef?: string
  devices?: Row[]
  evaluation?: Row[]
  event?: string
  global_step?: number
  learning_rate?: number
  log_updated_at?: string
  loss?: number
  observation?: Row
  partialMetrics?: Row
  percent?: number | null
  phases?: Record<string, Row>
  platform?: Row
  delivery?: Row
  progress?: Row
  quality?: string
  retained?: boolean
  round?: string
  round_id?: string | null
  rounds?: Row[]
  sampleCountByMetric?: Record<string, number>
  samples_retained?: boolean
  series?: Row[]
  stage?: string
  stageProgress?: Row
  stages?: Row[]
  step?: number
  stepSeconds?: number
  summary?: Record<string, unknown> & { byKind?: Record<string, number> }
  telemetry?: Row
  total_steps?: number
  trainer_summary?: Row
  trend?: Row[]
  unit?: string
  weightPreparation?: Row
}

export function unwrap(value: unknown): Row {
  const response = value as Row
  return response?.output ?? response
}
export function serviceReply(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('UI_RECEIPT_UNAVAILABLE')
  return value as Row
}
