// Generated from public OpenAPI 1.4.64 by scripts/generate-api-types.mjs. Format with Biome.

export type RequiredQuery = {
  checkProjectBenchmarkContext: 'targetId'
}

export type RequestBodies = {
  createProject: { name: string }
  inviteProjectMember: { subject: string; role: 'admin' | 'editor' | 'viewer' }
  updateProjectRole: { role: 'admin' | 'editor' | 'viewer' }
  answerProjectInvitation: { accept: boolean }
  createProjectDatasetUpload: {
    name: string
    size: number
    sha256: string
    format?:
      | 'alpaca-sft-v1'
      | 'alpaca-pretrain-v1'
      | 'alpaca-pairwise-v1'
      | 'reference-grpo-v1'
      | 'benchmark-cases-v1'
  }
  signProjectDatasetUploadParts: { parts: Array<number> }
  submitProjectTrainingJob: {
    dataset_version_id: string
    model_version_id?: string
    recipe_version_id?: string
    recipe_id?:
      | 'sft-lora-v1'
      | 'sft-qlora-v1'
      | 'sft-full-v1'
      | 'sft-freeze-v1'
      | 'cpt-lora-v1'
      | 'cpt-qlora-v1'
      | 'cpt-full-v1'
      | 'cpt-freeze-v1'
      | 'dpo-lora-v1'
      | 'dpo-qlora-v1'
      | 'dpo-full-v1'
      | 'dpo-freeze-v1'
      | 'grpo-lora-v1'
      | 'grpo-full-v1'
    site?: string
    preferred_site?: string
    gpu_model?: string
    preferred_gpu_models?: Array<string>
    gpu_count?: number
    thinkingPolicy?: 'inherit' | 'disabled' | 'last_turn_only' | 'preserve_all_turns'
    training_options?: {
      learning_rate?: number
      num_train_epochs?: number
      per_device_train_batch_size?: number
      max_steps?: number
      lora_rank?: number
    }
  }
  startProjectModelImport: { sourceRef: string }
  startProjectModelDownload: { url: string; revision?: string }
  acquireLeaseInProject: ResourceRequest
  submitEvaluationInProject: Submission
  scaleEvaluationInProject: { desiredShards: number }
  createProjectDeploymentChatCompletion: ProjectDeploymentChatRequest
  createProjectDeployment: ProjectServingDeploymentRequest
  updateProjectBenchmarkGenerationDefault: {
    maxCompletionTokens?: number | null
    stopSequences?: Array<string> | null
  }
  freezeProjectBenchmark: ProjectBenchmarkFreezeRequest
  estimateTrainingSteps: TrainingEstimateRequest
}

export type Responses = {
  read_training_compute_events: ComputeEventsResponse
  read_training_series: TrainerSeriesResponse
  read_model_structure: ModelStructureSnapshot
  listProjectTrainingResources: ProjectTrainingResourceCatalog
  listProjectResourcePools: ProjectResourcePoolCatalog
  listProjectWorkloads: ProjectWorkloadPage
  listProjectBenchmarkResourceProfiles: BenchmarkResourceProfileCatalog
  listProjectLeases: ProjectLeasePage
  readApiSubject: { subject: string }
  listPreparedPlatformBaseModels: ModelPage
  listProjects: {
    items: Array<{ projectId: string; name: string; role: 'owner' | 'admin' | 'editor' | 'viewer' }>
  }
  createProject: ProjectCreateResponse
  listProjectMembers: {
    items: Array<{ subject: string; role: 'owner' | 'admin' | 'editor' | 'viewer'; accepted: boolean }>
  }
  inviteProjectMember: { subject: string; role: 'owner' | 'admin' | 'editor' | 'viewer'; accepted: boolean }
  updateProjectRole: { subject: string; role: 'owner' | 'admin' | 'editor' | 'viewer'; accepted: boolean }
  removeProjectMember: { acknowledged: true }
  listProjectInvitations: {
    items: Array<{
      projectId: string
      name: string
      role: 'owner' | 'admin' | 'editor' | 'viewer'
      invitedBy: string
    }>
  }
  answerProjectInvitation:
    | { projectId: string; name: string; role: 'owner' | 'admin' | 'editor' | 'viewer' }
    | { acknowledged: true }
  readProjectTrainingInputs: { models: Array<string>; datasets: Array<string> }
  listProjectDatasets: DatasetPage
  publishProjectDataset: Dataset
  createProjectDatasetUpload: UploadSession
  readProjectDatasetUpload: UploadSession
  signProjectDatasetUploadParts: UploadParts
  finishProjectDatasetUpload: UploadStatus
  listProjectTrainingJobs: TrainingJobPage
  submitProjectTrainingJob: TrainingJob
  readProjectWorkloadObservation: WorkloadObservation
  readProjectTrainingJob: TrainingJob
  cancelProjectTrainingJob: TrainingJob
  readProjectTrainingObservations: TrainingObservation
  readProjectTrainingMetrics: {
    jobId: string
    roundId: string | null
    attemptId: string | null
    traceId: string | null
    status: 'ok' | 'partial' | 'unavailable'
    source?: 'dcgm_prometheus' | 'runner_nvml' | 'training_pod_nvidia_smi'
    quality?: 'fresh' | 'historical' | 'stale' | 'missing'
    reasonCodes: Array<string>
    stage?: Record<string, unknown>
    latestSampleAt?: string | null
    stepSeconds?: number
    devices: Array<{
      deviceRef: string
      gpuId?: string
      metrics: Record<string, Array<{ at?: string; value?: number }>>
      sampleCountByMetric: Record<string, number>
    }>
  }
  readProjectTrainingLogs: {
    jobId: string
    roundId: string | null
    attemptId: string | null
    traceId: string | null
    source: 'native_workflow_lifecycle'
    availabilityReason: string | null
    telemetry?: TrainingWorkflowTelemetry
    items: Array<{
      timestamp: string
      event: string
      level: 'info' | 'warning' | 'error'
      traceId: string | null
      phase?: string
      code?: string | null
      details?: WorkflowEventDetails
    }>
  }
  listProjectTrainingArtifacts: TrainingArtifactPage
  readProjectTrainingResult: TrainingResultIndex
  readProjectTrainingArtifact: ArtifactDownload
  listProjectModels: ModelPage
  getProjectModelQuota: ProjectModelQuota
  releaseProjectModelVersion: { modelVersionId: string; state: 'retired'; releasedAt: string }
  listProjectModelImportSources: { items: Array<ProjectModelImportSource> }
  listProjectModelImports: { items: Array<ProjectModelImport>; next_page: number | null }
  startProjectModelImport: ProjectModelImport
  startProjectModelDownload: ProjectModelImport
  readProjectModelImport: ProjectModelImport
  readCapacityInProject: Capacity
  acquireLeaseInProject: ResourceLease
  readLeaseInProject: ResourceLease & { releaseRequested?: boolean; cloudJobId?: string | null }
  releaseLeaseInProject: { acknowledged: true }
  submitEvaluationInProject: {
    cloudJobId: string
    generationPlan?: BenchmarkGenerationPlan
    resourceLease?: {
      leaseId: string
      allocatedShards: number
      maxShards: number
      resourceProfile: string
      expiresAt?: string
    }
  }
  listOrRecoverEvaluationsInProject:
    | JobStatus
    | { items: Array<JobSummary>; offset: number; nextOffset: number | null }
  readEvaluationInProject: JobStatus
  cancelEvaluationInProject: { acknowledged: true }
  scaleEvaluationInProject: {
    leaseId: string
    desiredShards: number
    activeShards: number
    maxShards: number
  }
  getBenchmarkObservationsInProject: Record<string, unknown>
  listEvaluationLifecycleLogsInProject: {
    cloudJobId: string
    items: Array<{
      shardId?: string
      ordinal?: number
      podUid?: string | null
      traceId?: string
      event?: string
      at?: string
      code?: string | null
      diagnostic?: EvalShardDiagnostic
    }>
    offset: number
    nextOffset: number | null
    source: 'managed_runner_lifecycle'
  }
  exportTrainingResultInProject: TrainingResult
  signArtifactInProject: { artifact_id?: string; download_url?: string; expires_at?: string }
  createProjectDeploymentChatCompletion: {
    id: string
    object?: string
    model?: string
    choices: Array<Record<string, unknown>>
    usage?: Record<string, unknown>
  }
  listProjectServingProfiles: { items: Array<ProjectServingProfile> }
  listProjectDeployments: { items: Array<ProjectServingDeployment>; next_page: number | null }
  createProjectDeployment: ProjectServingDeployment
  readProjectDeployment: ProjectServingDeployment
  releaseProjectDeployment: ProjectServingDeployment
  readProjectDeploymentMetrics: {
    deploymentId: string
    traceId: string | null
    from: string
    to: string
    stepSeconds: number
    aggregation: 'last'
    availabilityReason: string | null
    readinessProbe?: { observedAt: string; latencyMs: number; responseId: string; source: 'runner_http' }
    series: Array<{
      name: string
      unit: string
      source: 'dcgm'
      deviceRef: string | null
      gpuId?: string | null
      availability: 'available' | 'partial' | 'unavailable'
      lastObservedAt: string | null
      sampleCount: number
      samples: Array<{ at: string; value: number }>
    }>
  }
  readProjectDeploymentLogs: {
    deploymentId: string
    traceId: string | null
    source: 'deployment_lifecycle'
    lastError?: ServingStartupError
    weightPreparation?: DeploymentWeightPreparation
    nativeStages?: Array<{ phase: string; timestamp: string; traceId: string | null }>
    nextOffset: number | null
    containerLogs?: {
      source?: 'victorialogs' | 'k8s_live'
      datasourceId?: number | null
      podName?: string | null
      podPhase?: string | null
      containerName?: string
      previous?: boolean
      from?: string
      to?: string
      lines?: Array<string>
      entries?: Array<{ timestamp?: string; message?: string; podName?: string | null; level?: string }>
      nextCursor?: string | null
      hasMore?: boolean
      waitingReason?: string
      waitingMessage?: string
      unschedulableMessage?: string
      restartCount?: number
      lastTerminationReason?: string
      lastTerminationExitCode?: number
      lastTerminationMessage?: string
      initContainerIssue?: { container?: string; reason?: string; exitCode?: number; message?: string }
      availabilityReason?: string | null
      historyFallbackReason?: string | null
    }
    items: Array<
      {
        timestamp: string
        event: string
        level: 'info' | 'warning' | 'error'
        traceId: string | null
        phase?: string
        code?: string | null
        details?: WorkflowEventDetails
      } & {
        nativeInstanceId?: number | null
        diagnostic?: ServingStartupError
        schedulingBlocker?: DeploymentSchedulingBlocker
        requestId?: string
        requestTraceId?: string
      }
    >
  }
  listProjectBenchmarkCatalog: {
    items?: Array<{
      catalogId?: string
      name?: string
      state?: 'ready' | 'unavailable'
      reason?: string
      scorer?: ('exact-text-v1' | 'gsm8k-v1' | 'multiple-choice-v1') | null
      split?: string | null
      source?: string | null
      sourceRevision?: string | null
      license?: string | null
      taskFamily?: string | null
      language?: string | null
      caseCount?: number | null
      generationPolicy?: { defaultCompletionTokens: number | null; maxCompletionTokens: number }
    }>
    scorers?: Array<'exact-text-v1' | 'gsm8k-v1' | 'multiple-choice-v1'>
  }
  readProjectBenchmarkGenerationDefault: ProjectBenchmarkGenerationDefault
  updateProjectBenchmarkGenerationDefault: ProjectBenchmarkGenerationDefault
  listFrozenProjectBenchmarks: { items: Array<ProjectBenchmarkVersion>; next_page: number | null }
  freezeProjectBenchmark:
    | ProjectBenchmarkVersion
    | ProjectBenchmarkImport
    | ProjectBenchmarkVersion
    | ProjectBenchmarkImport
  readFrozenProjectBenchmark: ProjectBenchmarkVersion
  listProjectEvaluationCases: {
    items?: Array<{
      caseId: string
      responseText: string
      score: number
      verdict: 'pass' | 'fail' | 'error' | 'skipped'
      shardId?: string
      observedModel?: string
      finish_reason?: string
      latencyMs?: number
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      responseId?: string
      traceRef?: string
      traceSource?: 'runner_http'
    }>
    offset?: number
    nextOffset?: number | null
    cloudJobId?: string
    state?: string
    snapshotDigest?: string
    benchmarkVersionId?: string
    deploymentId?: string
  }
  listProjectTrainingRecipes: {
    items?: Array<{
      recipeId?:
        | 'sft-lora-v1'
        | 'sft-qlora-v1'
        | 'sft-full-v1'
        | 'sft-freeze-v1'
        | 'cpt-lora-v1'
        | 'cpt-qlora-v1'
        | 'cpt-full-v1'
        | 'cpt-freeze-v1'
        | 'dpo-lora-v1'
        | 'dpo-qlora-v1'
        | 'dpo-full-v1'
        | 'dpo-freeze-v1'
        | 'grpo-lora-v1'
        | 'grpo-full-v1'
      trainingObjective?: 'sft' | 'cpt' | 'dpo' | 'grpo'
      datasetFormat?: 'alpaca-sft-v1' | 'alpaca-pretrain-v1' | 'alpaca-pairwise-v1' | 'reference-grpo-v1'
      updateMethod?: 'lora' | 'qlora' | 'full' | 'freeze'
      runtimeDigest?: string | null
      optionsRuntimeDigest?: string
      options?: Record<string, unknown>
      available?: boolean
      status?: 'available' | 'unavailable'
      unavailableReason?: string | null
      unavailableMessage?: string | null
    }>
    unavailable?: Array<{
      recipeId:
        | 'sft-lora-v1'
        | 'sft-qlora-v1'
        | 'sft-full-v1'
        | 'sft-freeze-v1'
        | 'cpt-lora-v1'
        | 'cpt-qlora-v1'
        | 'cpt-full-v1'
        | 'cpt-freeze-v1'
        | 'dpo-lora-v1'
        | 'dpo-qlora-v1'
        | 'dpo-full-v1'
        | 'dpo-freeze-v1'
        | 'grpo-lora-v1'
        | 'grpo-full-v1'
      trainingObjective: 'sft' | 'cpt' | 'dpo' | 'grpo'
      updateMethod: 'lora' | 'qlora' | 'full' | 'freeze'
      datasetFormat: 'alpaca-sft-v1' | 'alpaca-pretrain-v1' | 'alpaca-pairwise-v1' | 'reference-grpo-v1'
      reason: 'recipe_runtime_unavailable' | 'recipe_disabled_by_policy'
      available?: boolean
      status?: 'unavailable'
      unavailableReason?: string
      unavailableMessage?: string | null
    }>
    recipes?: Array<{
      recipeId?:
        | 'sft-lora-v1'
        | 'sft-qlora-v1'
        | 'sft-full-v1'
        | 'sft-freeze-v1'
        | 'cpt-lora-v1'
        | 'cpt-qlora-v1'
        | 'cpt-full-v1'
        | 'cpt-freeze-v1'
        | 'dpo-lora-v1'
        | 'dpo-qlora-v1'
        | 'dpo-full-v1'
        | 'dpo-freeze-v1'
        | 'grpo-lora-v1'
        | 'grpo-full-v1'
      trainingObjective?: 'sft' | 'cpt' | 'dpo' | 'grpo'
      updateMethod?: 'lora' | 'qlora' | 'full' | 'freeze'
      datasetFormat?: 'alpaca-sft-v1' | 'alpaca-pretrain-v1' | 'alpaca-pairwise-v1' | 'reference-grpo-v1'
      available?: boolean
      status?: 'available' | 'unavailable'
      unavailableReason?: string | null
      unavailableMessage?: string | null
    }>
  }
  listProjectFailureEvents: {
    projectId: string
    items: Array<ProjectFailureEvent>
    nextCursor: number | null
  }
  readProjectWorkloadTrace: {
    projectId: string
    traceId: string | null
    anchor: WorkloadTraceEntry | null
    items: Array<WorkloadTraceEntry>
    nextOffset: number | null
    failureEventsPath: string | null
  }
  checkProjectBenchmarkContext: {
    benchmarkVersionId: string
    snapshotDigest: string
    targetId: string
    modelVersionId: string
    contextLimit: number | null
    deploymentMaxCompletionTokens: number
    frozenCompletionTokens: number | null
    targetDefaultCompletionTokens?: number
    previewCompletionTokens: number | null
    budgetConflicts: Array<'completion_exceeds_deployment_limit' | 'completion_consumes_context'>
    contextIncludesTemplate: false
    selectedCases: number
    offset: number
    nextOffset: number | null
    status: 'estimated' | 'unavailable'
    reason?:
      | 'snapshot_prompt_format_unavailable'
      | 'model_tokenizer_not_archived'
      | 'tokenizer_files_unavailable'
      | 'pinned_tokenizer_unavailable'
      | 'invalid_tokenizer'
    tokenSource?: 'pinned_model_tokenizer'
    items: Array<{
      caseId: string
      caseNumber: number
      promptTextTokens: number
      estimatedStatus:
        | 'prompt_text_exceeds_context'
        | 'completion_exceeds_text_budget'
        | 'within_text_budget'
        | 'context_unknown'
      maxCompletionTokensBeforeTemplate: number | null
      suggestion:
        | (
            | 'choose_larger_context_or_create_shorter_cases'
            | 'choose_larger_context_or_lower_completion_budget'
            | 'confirm_deployment_context'
            | null
          )
        | null
    }>
  }
  readProjectBenchmarkImport: ProjectBenchmarkImport
  retryProjectBenchmarkImportArchive: ProjectBenchmarkImport
  readProjectHarnessDataJob: {
    job_id: string
    job_type: string
    created_at: string
    state: string
    phase: string
    attempt: number
    observed_at: string
    poll_after_seconds: number | null
    progress: { unit: 'stages'; completed: number | null; total: number }
    result?: Record<string, unknown>
    error?: Record<string, unknown>
  }
  listProjectTokens: { items: Array<ProjectToken> }
  revokeProjectToken: { acknowledged: true }
  estimateTrainingSteps: TrainingEstimateResponse
}

type ComputeEventsResponse = {
  schema_version: 1
  job_id: string
  round_id?: string | null
  attempt_id?: string | null
  pipeline_version: 'sft-lora-v1' | 'cpt-lora-v1' | 'dpo-lora-v1' | 'grpo-lora-v1'
  coverage: 'full' | 'sampled' | 'aggregated' | 'unavailable'
  unavailable_reason?: string | null
  events: Array<ComputeEvent>
  next_cursor: string | null
  has_more: boolean
  observed_at: string
}

type TrainerSeriesResponse = {
  job_id: string
  round_id?: string | null
  attempt_id?: string | null
  kind: 'train' | 'evaluation'
  points: Array<TrainerSeriesPoint>
  total_count: number
  next_cursor: string | null
  has_more: boolean
  downsampled: boolean
  retention_window: string
}

type ModelStructureSnapshot = {
  model_version_id: string
  base_model_id?: string | null
  base_model_version_id?: string | null
  base_revision?: string | null
  training_job_id?: string | null
  start_checkpoint_id?: string | null
  base_digest?: string | null
  artifact_digest?: string | null
  structure_status: 'ready' | 'unavailable'
  unavailable_reason?: string | null
  training?: Record<string, unknown> | null
  artifact?: Record<string, unknown> | null
  thinking_contract?: {
    policy?: 'inherit' | 'disabled' | 'last_turn_only' | 'preserve_all_turns'
    enable_thinking_default?: boolean
    preserve_thinking_default?: boolean
    think_open_tag?: string
    think_close_tag?: string
    model_thinking_origin?: 'native' | 'injected'
    template_sha256?: string
  } | null
  capabilities?: {
    tensor_inventory?: boolean
    weight_diff?: boolean
    graph?: boolean
    tiles?: boolean
    values?: boolean
  }
  base_architecture?: {
    model_type?: string
    architectures?: Array<string>
    num_hidden_layers?: number
    hidden_size?: number
    intermediate_size?: number
    num_attention_heads?: number
    num_key_value_heads?: number
    vocab_size?: number | null
    rms_norm_eps?: number | null
    layer_templates?: Array<ModelStructureLayerTemplate>
  } | null
  adapter?: {
    method?: 'lora' | 'qlora' | 'full' | 'freeze' | 'none'
    merge_state?: 'separate' | 'merged'
    rank?: number | null
    alpha?: number | null
    scale?: number | null
    dropout?: number | null
    binding_source?: 'training_manifest' | 'adapter_file' | 'config_template' | 'unavailable'
    binding_coverage?: 'complete' | 'partial' | 'template_only' | 'unavailable'
    bound_module_count?: number | null
    trainable_layer_indices?: Array<number>
    frozen_layer_indices?: Array<number>
    trainable_module_rules?: Array<Record<string, unknown>>
    target_modules?: Array<string>
    bindings?: Array<ModelStructureAdapterBinding>
    trainable_params?: number
    total_params?: number
    trainable_ratio?: number
  } | null
}

type ProjectTrainingResourceCatalog = {
  defaultSite: string | null
  siteRestricted: boolean
  defaultGpuCount: number
  items: Array<{
    site: string
    engineType: 'kubernetes' | 'bare_metal'
    gpuCount: number
    gpuModel: string | null
    price: GpuCardPriceQuote
  }>
}

type ProjectResourcePoolCatalog = {
  projectId: string
  observedAt: string
  schedulingPolicy: { mode: string; preemptionEnabled: boolean }
  items: Array<ProjectResourcePool>
}

type ProjectWorkloadPage = {
  projectId: string
  summary: {
    total: number
    active: number
    queued: number
    running: number
    terminal: number
    failed: number
    byKind: { training: number; deployment: number; evaluation: number; optimization: number }
  }
  items: Array<ProjectWorkloadItem>
  offset: number
  nextOffset: number | null
}

type BenchmarkResourceProfileCatalog = {
  defaultProfile: 'cpu-small'
  leaseRequired: boolean
  billingBasis: 'reserved_per_shard_x_observed_wall_time'
  capacityState: 'available' | 'unavailable'
  capacityReason: string | null
  capacity: Capacity | null
  sites: Array<BenchmarkExecutionSite>
  items: Array<BenchmarkResourceProfile>
}

type ProjectLeasePage = {
  leaseRequired: boolean
  sites: Array<BenchmarkExecutionSite>
  items: Array<ProjectLeaseSummary>
  offset: number
  nextOffset: number | null
}

type ModelPage = {
  items: Array<{ id: string; name: string; size: number; ready_at: string | null }>
  next_page: number | null
}

type ProjectCreateResponse = {
  projectId: string
  name: string
  role: 'owner' | 'admin' | 'editor' | 'viewer'
} & { projectToken?: ProjectToken }

type DatasetPage = { items: Array<Dataset>; next_page: number | null }

type Dataset = {
  id: string
  name: string
  samples: number | null
  format: string
  created_at: string
  state?: string
  can_train?: boolean
}

type UploadSession = UploadStatus & {
  part_bytes: number
  part_count: number
  createdAt?: string
  traceId?: string
  validationStartedAt?: string
}

type UploadParts = {
  upload_id: string
  uploaded_parts: Array<number>
  links: Array<{ number: number; url: string; headers: Record<string, string> }>
  expires_in_seconds: number
}

type UploadStatus = {
  upload_id: string
  state: 'uploading' | 'verifying' | 'ready' | 'expired' | 'verify_unavailable' | 'invalid'
  name: string
  size: number
  format: string
  expires_at: number
  error: { code?: string; message?: string; causeErrorNumber?: number } | null
  dataset: Dataset | null
  training: { state: string; job_id: string | null; error: { code?: string; message?: string } | null } | null
}

type TrainingJobPage = { items: Array<TrainingJob>; next_page: number | null }

type TrainingJob = {
  id: string
  thinkingPolicy?: 'inherit' | 'disabled' | 'last_turn_only' | 'preserve_all_turns'
  state: string
  phase: string
  stages: Array<{ stage: string; phase: string; started_at?: string; finished_at?: string }>
  observed_at: string | null
  poll_after_seconds: number | null
  traceId?: string
  site?: string | null
  gpuModel?: string | null
  gpuCount?: number | null
  gpuIds?: Array<string>
  price?: GpuCardPriceQuote
  queue?: TrainingQueueObservation
  name?: string | null
  dataset_name?: string | null
  model_name?: string | null
  created_at?: string
  recipe?: TrainingRecipeSelection
  recipe_version_id?: string
  base_model_id?: string | null
  dataset_id?: string | null
  recipe_id?: string | null
  training_objective?: ('sft' | 'cpt' | 'dpo' | 'grpo') | null
  update_method?: ('lora' | 'qlora' | 'full' | 'freeze') | null
  group_size?: number | null
  compute_snapshot?: TrainingComputeSnapshot
  reproducible_config?: TrainingReproducibleConfig
  latest_checkpoint?: TrainingLatestCheckpoint
  output?: TrainingOutputStatus
  failure?: {
    code: 'training_workspace_insufficient_capacity'
    required_bytes: number
    free_bytes: number
    reserved_bytes: number
    reclaimed_bytes: number
    reclaim_unavailable: boolean
  }
}

type WorkloadObservation = {
  workloadId: string
  kind: 'training' | 'deployment' | 'evaluation' | 'dataset-upload' | 'model-import' | 'benchmark-import'
  relatedIds?: Record<string, string>
  state: string
  phase: string
  terminal: boolean
  pollAfterSeconds: number | null
  traceId: string | null
  observedAt: string | null
  lastSuccessfulObservationAt: string | null
  progress: WorkloadObservationProgress
  stageProgress?: WorkloadObservationProgress | null
  modelArchive?: DeploymentModelArchive
  schedulingBlocker?: DeploymentSchedulingBlocker
  stages: Array<{
    name: string
    state: string
    startedAt?: string | null
    finishedAt?: string | null
    observedAt?: string | null
    count?: number
  }>
  metrics: Array<{
    name: string
    value: number
    observedAt: string | null
    source: string
    unit?: string
    deviceRef?: string
    gpuId?: string
    step?: number
  }>
  site?: string | null
  gpuModel?: string | null
  gpuCount?: number | null
  gpuIds?: Array<string>
  price?: GpuCardPriceQuote
  lossSeries?: Array<{ step: number; value: number; observedAt: string; source: 'native_workflow_logs' }>
  gpuAvailabilityReason?: string | null
  queue?:
    | TrainingQueueObservation
    | {
        position: number
        scope: 'managed_worker_fifo'
        observedAt: string
        estimatedWaitSeconds: number | null
        estimateBasis?: 'active_lease_expiry'
        activeLeaseExpiresAt?: string
        requestExpiresAt: string
      }
  lastError?: ServingDeploymentError
  lastFailure?: ProjectFailureEvent
  reason: {
    errorNumber: number
    code: string
    category: 'failure' | 'waiting'
    observedAt: string | null
    causeCode?: string
    causeErrorNumber?: number
    stage: string
    message: string
    nextAction: string
    evidenceState: 'verified' | 'reported' | 'pending' | 'unavailable'
    retryable: boolean
    retryAction: 'poll' | 'resubmit' | 'retry_step' | 'none'
    failedStage?: string
    details?: Record<string, unknown>
    retryAfterSeconds?: number
    exitCode?: number
    upstreamHttpStatus?: number
    executorStage?: string
    errorType?: string
    attempts?: number
  } | null
}

type TrainingObservation = TrainingJob & {
  rounds: Array<{ round_id: string; ordinal: number; state: string }>
  round_id: string | null
  gpu: {
    state: string
    device_count?: number
    observed_at?: string
    source?: string
    site?: string
    gpuModel?: string
    gpuIds?: Array<string>
  }
  trainer_state: 'available' | 'unavailable'
  trainer_summary: TrainerSummary | null
  attempts: Array<{ attempt_id: string; state: string; trainer_summary: TrainerSummary | null }>
} & {
  telemetry?: TrainingWorkflowTelemetry
  progress?: {
    epoch_total?: number | null
    epoch?: number | null
    epoch_step?: number | null
    epoch_steps_total?: number | null
    global_step?: number | null
    total_steps?: number | null
    percent?: number | null
    step_seconds_p50?: number | null
    as_of?: string | null
    estimated_finish_at?: string | null
    unavailable_reason?: string | null
  }
  attempt_id?: string | null
  trainer_source?: string | null
  availabilityReason?: string | null
  devices?: Array<TrainingGpuDeviceReading>
  checkpoint_count?: number
  checkpoints_summary?: Array<TrainingJobCheckpointSummary>
  upload_summary?: TrainingJobUploadSummary
}

type TrainingWorkflowTelemetry = {
  status: 'available' | 'unavailable'
  reason: string | null
  source: 'native_workflow_logs' | null
  observed_at: string | null
  phases: Record<string, { timestamp: string; phase: string; event: string; details: WorkflowEventDetails }>
}

type WorkflowEventDetails = Record<string, number | string>

type TrainingArtifactPage = { items: Array<TrainingArtifact>; next_page: number | null }

type TrainingResultIndex = {
  version_id: string
  manifest_sha256: string
  manifest_version: string
  artifact_id: 'manifest.json'
}

type ArtifactDownload = { artifact_id: string; download_url: string; expires_at: string }

type ProjectModelQuota = {
  projectId: string
  limit: number
  used: number
  retained: number
  reserved: number
  available: number
  items: Array<{
    modelVersionId: string | null
    name: string | null
    trainingJobId: string | null
    reservationKind: 'training_output' | 'temporary_output' | 'model_import'
    retentionState: 'reserved' | 'retained'
    createdAt: string
  }>
  next_page: number | null
}

type ProjectModelImportSource = {
  sourceRef: string
  name: string
  repository: string
  revision: string
  license: string
  bytes: number
}

type ProjectModelImport = {
  importId: string
  state: 'queued' | 'running' | 'completed' | 'failed' | 'observation_failed'
  createdAt: string
  traceId?: string
  error?: string
  causeErrorNumber?: number
  statusUrl?: string
  progress?: { bytes?: number; total_bytes?: number; speed_bps?: number }
  model: {
    modelVersionId: string
    sourceRef: string
    name: string
    revision: string
    license: string | null
    provider?: 'huggingface' | 'modelscope'
    repository?: string
    requestedRevision?: string
    resolvedRevision?: string | null
    site?: string
    bytes?: number
    fileCount?: number
    manifestSha256?: string
    manifestVersion?: string
  }
}

type Capacity = {
  provider: string
  cpuTotal: number
  memoryTotalGb: number
  memoryFreeGb: number
  gpuTotal: number
  gpuNames: Array<string>
  allocated: Budget
  available: Budget
  observedAt: string
  capacitySource?: 'kubernetes_namespace_resource_quota'
  memoryUnit?: 'GiB'
  gpuAvailability?: 'unavailable' | 'unknown' | 'busy' | 'available'
  gpuSites?: Array<Record<string, unknown>>
}

type ResourceRequest = {
  purpose: 'eval_run' | 'env_deploy' | 'training'
  profile: 'cpu-small' | 'cpu-standard' | 'cpu-large' | 'gpu-1x'
  cpu?: number
  memoryGb?: number
  gpu?: number
  runId?: string
  ttlSec?: number
}

type ResourceLease = Budget & {
  leaseId: string
  provider: string
  purpose: 'eval_run'
  profile: string
  runId?: string
  status: 'active' | 'released'
  grantedAt: string
  expiresAt: string
}

type Submission = {
  idempotencyKey: string
  runId: string
  benchmarkVersionId: string
  snapshotDigest: string
  runnerSpec: Record<string, unknown>
  target: {
    targetId: string
    deploymentId?: string
    endpoint?: { protocol?: string; baseUrl?: string; modelName?: string }
  }
  comparisonTargetIds?: Array<string>
  caseLimit?: number
  resourceProfile?: string
  leaseId?: string
  enableThinking?: boolean
  preserveThinking?: boolean
}

type BenchmarkGenerationPlan = { mode: 'target'; maxCompletionTokens: number; targetIds: Array<string> }

type JobStatus = {
  cloudJobId: string
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
  completedCases: number
  totalCases: number
  granularity?: 'case_level' | 'summary_only'
  artifacts?: { caseSamples?: Array<CaseSample>; summaryMetrics?: Record<string, number> }
  caseResults?: Array<CaseSample>
  summaryMetrics?: Record<string, number>
  partialMetrics?: { completedCases: number; totalCases: number; summaryMetrics: Record<string, number> }
  message?: string
  errorMessage?: string
  diagnostic?: EvalShardDiagnostic
  cancellationRequested?: boolean
  resourceProfile?: string
  leaseId?: string
  site?: string
  executionMode?: 'kubernetes' | 'warm'
  shardMetrics?: Record<string, unknown>
  telemetryCoverage?: {
    sampleCount?: number
    finish_reason?: number
    latencyMs?: number
    observedModel?: number
    usage?: number
    responseId?: number
    traceRef?: number
  }
  generation?: BenchmarkGeneration
  generationPlan?: BenchmarkGenerationPlan
  enableThinking?: boolean
  preserveThinking?: boolean
  scorer?: string | null
  comparability?: EvalComparability
  lengthLimitedCases?: number
  thinkingDiagnostics?: {
    thinkingStrippedCases?: number
    incompleteThinkingCases?: number
    stopTruncatedThinkingCases?: number
    lengthLimitedCases?: number
    warnings?: Array<{ code?: string; severity?: 'info' | 'warning'; message?: string }>
  }
}

type JobSummary = {
  cloudJobId?: string
  runId?: string | null
  state?: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
  benchmarkVersionId?: string | null
  targetId?: string | null
  resourceProfile?: string | null
  leaseId?: string | null
  site?: string | null
  executionMode?: string | null
  updatedAt?: string
  snapshotDigest?: string | null
  scorer?: string | null
  comparability?: EvalComparability
}

type EvalShardDiagnostic = {
  causeCode?: string
  causeErrorNumber?: number
  evidenceState: 'verified' | 'reported' | 'pending' | 'unavailable'
  stage: string
  message: string
  nextAction: string
  exitCode?: number
  upstreamHttpStatus?: number
  executorStage?: string
  errorType?: string
  attempts?: number
}

type TrainingResult = {
  schema: 'agh-eval.training-result/v1'
  jobId: string
  status: 'succeeded'
  method: 'lora_sft' | 'qlora_sft' | 'full_sft' | 'freeze_sft'
  baseModel: Record<string, unknown>
  dataset: Record<string, unknown>
  metrics: Record<string, unknown>
  qualityWarnings?: Array<{
    code?: string
    severity?: 'info' | 'warning'
    message?: string
    metrics?: Record<string, unknown>
  }>
  comparability?: EvalComparability
  artifact: {
    type: 'peft_lora_adapter' | 'model_bundle'
    path: string
    weightDigest?: string
    weightVersionId?: string
    manifestSha256: string
    manifestVersionId: string
    manifestPath: string
    files?: Array<{ name: string; type: string; path: string; sha256: string; versionId: string }>
  }
  platform: Record<string, unknown>
  serving?: {
    targetId?: string
    accessScope?: 'managed_benchmark_runner'
    verifiedAt?: string
    deploymentId?: string
    protocol?: string
    modelName?: string
    baseUrl?: string
    credentialRef?: string
  }
  finishedAt: string
  metricsEvidence?: { source?: string | null; availabilityReason?: string | null }
  trainingRecipe?: TrainingRecipeSelection
}

type ProjectDeploymentChatRequest = {
  model?: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; reasoning_content?: string }>
  max_tokens?: number
  temperature?: number
  top_p?: number
  stop?: string | Array<string>
  seed?: number
  presence_penalty?: number
  frequency_penalty?: number
  stream?: false
  enable_thinking?: boolean
  preserve_thinking?: boolean
  chat_template_kwargs?: { enable_thinking?: boolean; preserve_thinking?: boolean }
}

type ProjectServingProfile = {
  startupProfile: string
  site: string
  resourceProfile: 'cpu-small' | 'gpu-1x' | 'gpu-2x' | 'gpu-4x' | 'gpu-8x'
  gpuCount?: 0 | 1 | 2 | 4 | 8
  gpuModel?: string | null
  price?: GpuCardPriceQuote
  allocationMode: 'per_gpu' | 'worker_exclusive' | 'per_gpu_public_base_only'
  framework?: ProjectServingFramework
  maxTtlSec: number
  maxCompletionTokens: number
  inferenceReadTimeoutSeconds?: number
  startupParameters: { context_length?: { minimum: number; maximum: number } }
}

type ProjectServingDeployment = {
  deploymentId: string
  runtimeMode?: 'managed_model' | 'custom_image'
  traceId?: string
  targetId: string
  modelVersionId: string | null
  allocationMode?: 'per_gpu' | 'worker_exclusive'
  maxCompletionTokens?: number
  modelOutputLimit?: number
  modelContextLimit?: number
  thinkingControlSupported?: boolean
  defaultThinkingEnabled?: boolean
  preserveThinkingSupported?: boolean
  defaultPreserveThinking?: boolean
  queue?: {
    position: number
    scope: 'managed_worker_fifo'
    observedAt: string
    estimatedWaitSeconds: number | null
    estimateBasis?: 'active_lease_expiry'
    activeLeaseExpiresAt?: string
    requestExpiresAt: string
  }
  inferenceReadTimeoutSeconds?: number
  statusUrl: string
  inferenceUrl?: string
  state: 'queued' | 'preparing' | 'starting' | 'ready' | 'failed' | 'deleting' | 'deleted' | 'expired'
  resourceProfile: 'auto' | 'cpu-small' | 'gpu-1x' | 'gpu-2x' | 'gpu-4x' | 'gpu-8x'
  gpuCount?: (0 | 1 | 2 | 4 | 8) | null
  site?: string | null
  gpuModel?: string | null
  gpuIds?: Array<string>
  price?: GpuCardPriceQuote
  servingProfile?: string | null
  framework?: ProjectServingFramework
  startupParameters?: ProjectServingStartupParameters
  lastFailure?: ProjectFailureEvent
  lastError?: ServingDeploymentError
  expiresAt: string
  modelReleaseId?: string | null
  nativeModelId?: number | null
  nativeInstanceId?: number | null
  reason?: string | null
  resourceReleasedAt?: string
  weightPreparation?: DeploymentWeightPreparation
  modelArchive?: DeploymentModelArchive
  schedulingBlocker?: DeploymentSchedulingBlocker
  endpoint?: {
    protocol?: 'openai_chat' | 'custom_http'
    modelName?: string
    baseUrl?: string
    healthPath?: string
    port?: number
  }
  accessScope?: 'managed_benchmark_runner' | 'public_ingress'
  verifiedAt?: string
}

type ProjectServingDeploymentRequest = {
  runtime_mode?: 'managed_model' | 'custom_image'
  model_version_id?: string
  custom_spec?: {
    name?: string
    image: string
    port: number
    command?: Array<string>
    args?: Array<string>
    shm_size_gb?: number
    health_path?: string
    env?: Record<string, string>
    secret_env?: Record<string, string>
    mounts?: Array<{
      type: 'host_path' | 'empty_dir'
      host_path?: string
      mount_path: string
      read_only?: boolean
      size_limit_gb?: number
    }>
  }
  resource_profile?: 'auto' | 'cpu-small' | 'gpu-1x' | 'gpu-2x' | 'gpu-4x' | 'gpu-8x'
  gpu_count?: 0 | 1 | 2 | 4 | 8
  gpu_model?: string
  preferred_gpu_models?: Array<string>
  ttl_sec?: number
  site?: string
  framework?: ProjectServingFramework
  startup_profile?: string
  startup_parameters?: ProjectServingStartupParameters
  max_completion_tokens?: number
}

type ServingStartupError = {
  code: 'native_serving_disk_pressure' | 'native_serving_startup_error' | 'native_serving_context_mismatch'
  observedAt: string
  stage: 'inference_startup'
  message: string
  nextAction: string
  evidenceState: 'verified'
  causeErrorNumber: 5307 | 5308 | 5309
  requestedContextLength?: number
  modelContextLimit?: number
  exitCode?: number
} | null

type DeploymentWeightPreparation = {
  state: string
  phase: string | null
  bytes: number | null
  totalBytes: number | null
  percent: number | null
  speedBps: number | null
  observedAt: string
  weightNetworkBytes?: number
  siteTransferBytes?: number
  hubDownloads?: number
}

type DeploymentSchedulingBlocker = {
  code:
    | 'serving_worker_unreachable'
    | 'serving_worker_health_read_failed'
    | 'serving_worker_not_ready'
    | 'serving_worker_binding_unavailable'
    | 'serving_worker_identity_mismatch'
    | 'serving_worker_workspace_unavailable'
    | 'gpu_model_mismatch'
  observedAt: string
  site: string
  servingProfile: string
  source: 'gpu_resource_qualification'
  nextCheckAt: string
}

type ProjectBenchmarkGenerationDefault = {
  scorer: 'exact-text-v1' | 'gsm8k-v1' | 'multiple-choice-v1'
  defaultCompletionTokens: number | null
  projectDefaultCompletionTokens: number | null
  profileDefaultCompletionTokens: number
  maxCompletionTokens: number
  defaultStopSequences?: BenchmarkStopSequences
  customStopSequencesSupported?: boolean
  targetDefaultSupported?: boolean
  defaultCompletionMode?: 'target' | 'fixed'
  projectDefaultStopSequences?: Array<string> | null
  profileDefaultStopSequences?: BenchmarkStopSequences
  defaultConflicts?: Array<string>
}

type ProjectBenchmarkVersion = {
  benchmarkVersionId: string
  snapshotDigest: string
  snapshotRef: { kind: 'cos'; sha256: string; versionId: string }
  runnerSpec: Record<string, unknown>
  imageDigest?: string
  createdAt?: string
  name?: string
  caseCount: number
  primaryMetric: string
  generationMode?: 'target'
  runnerMaxCompletionTokens?: number
  generation?: BenchmarkGeneration
  metricAggregation?: Record<string, unknown>
  scorer: 'exact-text-v1' | 'gsm8k-v1' | 'multiple-choice-v1'
  split?: 'validation' | 'test' | 'selection' | 'final'
  taskFamily?: string
  sourceProvenance?: Record<string, unknown>
  license?: string
  modelProtocols?: Array<'openai_chat'>
  subsetSelection?: 'first_n_in_frozen_order'
}

type ProjectBenchmarkFreezeRequest = {
  name: string
  catalogId?: string
  dataset_version_id?: string
  sourceBenchmarkVersionId?: string
  completionMode?: 'target' | 'fixed'
  sourceUrl?: string
  sourceFormat?: 'benchmark-cases-v1' | 'gsm8k-source-v1'
  sourceSha256?: string
  cases?: Array<ProjectBenchmarkCase>
  scorer?: 'exact-text-v1' | 'gsm8k-v1' | 'multiple-choice-v1'
  split?: 'validation' | 'test' | 'selection' | 'final'
  license?: string
  maxCompletionTokens?: number
  stopSequences?: BenchmarkStopSequences
}

type ProjectBenchmarkImport = {
  importId: string
  state: 'queued' | 'downloading' | 'ready' | 'failed'
  phase: 'queued' | 'downloading' | 'validating' | 'freezing' | 'ready' | 'failed'
  progress: { phase?: string; downloadedBytes?: number; totalBytes?: number | null; observedAt?: string }
  sourceHost: string
  sourceFormat: 'benchmark-cases-v1' | 'gsm8k-source-v1'
  createdAt: string
  updatedAt: string
  statusUrl: string
  traceId?: string
  benchmark?: ProjectBenchmarkVersion
  error?: {
    code?: string
    message?: string
    errorNumber?: number
    causeErrorNumber?: number
    retryable?: boolean
  }
  archive: {
    state: 'waiting_for_snapshot' | 'queued' | 'archiving' | 'retrying' | 'archived' | 'failed'
    observedAt?: string
    versionId?: string
    sha256?: string
    size?: number
    error?: {
      code?: string
      message?: string
      errorNumber?: number
      causeErrorNumber?: number
      retryable?: boolean
    }
  }
}

type ProjectFailureEvent = {
  eventId: number
  recordedAt: string
  observedAt: string
  step: string
  source: string
  historical?: boolean
  code: string
  causeCode?: string
  errorNumber?: number
  causeErrorNumber: number
  httpStatus?: number
  traceId?: string
  workloadId?: string
  requestId?: string
  nativeId?: string
  upstreamStatusCode?: number
  exitCode?: number
  executorStage?: string
  errorType?: string
  attempts?: number
}

type WorkloadTraceEntry = {
  kind: 'training' | 'deployment' | 'evaluation' | 'dataset-upload' | 'model-import' | 'benchmark-import'
  jobId: string
  createdAt: string | null
  traceId: string | null
  observationPath: string
}

type ProjectToken = {
  tokenId: string
  name: string
  token?: string
  scopes: Array<string>
  createdAt: string
  revokedAt: string | null
}

type TrainingEstimateRequest = {
  dataset_id?: string | null
  samples?: number | null
  recipe_id?: string
  gpu_count?: number | null
  per_device_train_batch_size?: number
  gradient_accumulation_steps?: number
  num_train_epochs?: number
  max_steps?: number | null
  packing?: boolean
  training_options?: Record<string, unknown>
}

type TrainingEstimateResponse = {
  estimated_total_steps: number | null
  steps_per_epoch?: number | null
  effective_global_batch_size?: number | null
  samples?: number | null
  gpu_count?: number | null
  recipe_id?: string
  assumptions: Array<string>
  unavailable_reason: string | null
}

type ComputeEvent = {
  seq: number
  span_id: string
  parent_span_id?: string | null
  branch_id?: string | null
  phase: string
  state: 'started' | 'completed' | 'skipped' | 'failed'
  at: string
  duration_ms?: number | null
  timing_mode?: ('measured' | 'estimated') | null
  trace_id?: string | null
  graph_id?: string | null
  graph_stage?: ('training' | 'exported') | null
  node_ids?: Array<string>
  operator_spans?: Array<ComputeEventOperatorSpan>
  step?: number | null
  micro_step?: number | null
  accumulation_done?: number | null
  accumulation_target?: number | null
  group_id?: string | null
  group_size?: number | null
  members?: Array<ComputeEventGroupMember>
}

type TrainerSeriesPoint = {
  step: number
  observed_at: string | null
  loss?: number | null
  learning_rate?: number | null
  eval_loss?: number | null
  metrics?: Record<string, unknown>
}

type ModelStructureLayerTemplate = { name: string; group: 'attention' | 'mlp'; shape: Array<number> }

type ModelStructureAdapterBinding = {
  module: string
  group: string
  shape?: Array<number>
  lora_a_shape?: Array<number>
  lora_b_shape?: Array<number>
  layer_indices?: Array<number>
  params_per_layer?: number
  total_module_params?: number
  was_trainable?: boolean
  attached_during_training?: boolean
}

type GpuCardPriceQuote = {
  site: string
  gpuModel: string
  currency: string
  perGpuHour: string
  gpuCount: number
  perHour: string
  updatedAt: string
} | null

type ProjectResourcePool = {
  poolId: string
  purpose: 'training' | 'deployment' | 'evaluation' | 'optimization'
  site: string
  engineType: 'kubernetes' | 'bare_metal' | 'gpustack' | 'paa_executor'
  status: 'available' | 'busy' | 'degraded' | 'observation_incomplete' | 'unavailable'
  healthStatus: 'healthy' | 'observed' | 'partial' | 'unhealthy' | 'unknown'
  freshness: 'fresh' | 'partial' | 'stale' | 'unknown'
  observedAt: string | null
  unavailableReason: string | null
  gpuModels: Array<string>
  supportedGpuCounts: Array<number>
  capacity: ProjectResourcePoolCapacity
  queue: ProjectResourcePoolQueue
  prices: Array<GpuCardPriceQuote>
}

type ProjectWorkloadItem = {
  workloadId: string
  kind: 'training' | 'deployment' | 'evaluation' | 'optimization'
  name: string | null
  state: string
  phase: string
  terminal: boolean
  createdAt: string
  observedAt: string | null
  traceId: string | null
  site: string | null
  gpuModel: string | null
  gpuCount: number | null
  gpuIds: Array<string>
  price: GpuCardPriceQuote
  resourceProfile: string | null
  progress: {
    unit: string
    completed: number | null
    total: number | null
    percent: number | null
    observedAt: string | null
  }
  queue: ProjectWorkloadQueueSummary
  reason: Record<string, unknown> | null
  observationPath: string
}

type BenchmarkExecutionSite = {
  site: string
  provider: string
  gpuSupported: boolean
  frameworks: Array<string>
}

type BenchmarkResourceProfile = {
  resourceProfile: 'cpu-small' | 'cpu-standard' | 'cpu-large' | 'gpu-1x'
  isDefault: boolean
  cpu: number
  memoryGb: number
  memoryUnit: 'GiB'
  gpu: number
  gpuModels: Array<string>
  supported: boolean
  available: boolean | null
  maxAllocatableShards: number | null
  unavailableReason: string | null
  price: GpuCardPriceQuote
}

type ProjectLeaseSummary = ResourceLease & {
  expired: boolean
  releaseRequested: boolean
  bound: boolean
  cloudJobId: string | null
  selectable: boolean
}

type TrainingQueueObservation = {
  scope: 'training_placement' | 'native_workflow_quota' | 'kubernetes_gpu_scheduler'
  state: 'waiting' | 'ended'
  reason:
    | 'compatible_resources_busy'
    | 'native_gpu_quota_exhausted'
    | 'native_gpu_capacity_unavailable'
    | 'native_host_memory_unavailable'
    | 'native_host_cpu_unavailable'
    | 'native_training_pod_unschedulable'
  firstObservedAt: string
  observedAt: string
  endedAt?: string
  waitSeconds: number
  position: number | null
  jobsAhead?: number | null
  jobsAheadObservedAt?: string | null
  estimatedWaitSeconds: number | null
  estimateRangeSeconds?: Array<number> | null
  estimateBasis?: string | null
  queueDepth?: number | null
  maxQueueDepth?: number | null
}

type TrainingRecipeSelection = {
  id?:
    | 'sft-lora-v1'
    | 'sft-qlora-v1'
    | 'sft-full-v1'
    | 'sft-freeze-v1'
    | 'cpt-lora-v1'
    | 'cpt-qlora-v1'
    | 'cpt-full-v1'
    | 'cpt-freeze-v1'
    | 'dpo-lora-v1'
    | 'dpo-qlora-v1'
    | 'dpo-full-v1'
    | 'dpo-freeze-v1'
    | 'grpo-lora-v1'
    | 'grpo-full-v1'
  options?: Record<string, unknown>
  runtime_sha256?: string
  runtime_contract?: 'sft-overrides' | 'cube-native-objective'
  site?: string
  digest?: string
  template_ref?: { id?: string; revision?: string }
}

type TrainingComputeSnapshot = {
  phase?: string | null
  global_step?: number | null
  total_steps?: number | null
  elapsed_seconds?: number | null
  updated_at?: string | null
  coverage?: 'full' | 'sampled' | 'aggregated' | 'unavailable'
  timing_mode?: ('measured' | 'estimated') | null
  current_phase?: string | null
  micro_step?: number | null
  accumulation_done?: number | null
  accumulation_target?: number | null
  active_spans?: Array<{
    span_id?: string
    parent_span_id?: string | null
    branch_id?: string | null
    phase?: string
    step?: number | null
    micro_step?: number | null
    started_at?: string | null
  }>
  phase_totals_ms?: Record<string, number>
  event_cursor?: string | null
}

type TrainingReproducibleConfig = {
  model_version_id?: string | null
  dataset_version_id?: string | null
  recipe_id?: string | null
  recipe_version_id?: string | null
  training_objective?: string | null
  update_method?: string | null
  requested_options?: Record<string, unknown>
  effective_options?: Record<string, unknown> | null
} | null

type TrainingLatestCheckpoint = {
  step?: number
  saved_at?: string | null
  artifact_path?: string | null
  status?: string
} | null

type TrainingOutputStatus = {
  model_version_id?: string | null
  structure_status?: 'ready' | 'pending' | 'unavailable'
}

type WorkloadObservationProgress = {
  unit: 'steps' | 'bytes' | 'cases'
  completed: number | null
  total: number | null
  percent: number | null
  observedAt: string | null
  phase?: string
}

type DeploymentModelArchive = {
  state: 'waiting_for_inference' | 'queued' | 'running' | 'failed' | 'observation_failed' | 'archived'
  transferId?: string
  attempt?: number
  phase?: ('validate_source' | 'upload_cos' | 'archived') | null
  bytes?: number | null
  totalBytes?: number | null
  percent?: number | null
  speedBps?: number | null
  observedAt?: string
}

type ServingDeploymentError = ServingStartupError | ServingQueueExpiryError

type TrainerSummary = {
  global_step: number
  epoch: number
  last_loss: number
  effective_options?: {
    learning_rate?: number
    num_train_epochs?: number
    per_device_train_batch_size?: number
    max_steps?: number
    lora_rank?: number
  }
  trend: Array<TrainerMetricPoint>
  evaluation?: Array<TrainerMetricPoint>
  log_updated_at?: string
  train_sample_count?: number
  eval_sample_count?: number
  history_available?: boolean
}

type TrainingGpuDeviceReading = {
  deviceRef: string
  gpuId?: string
  util_percent?: number | null
  fb_used_mib?: number | null
  fb_free_mib?: number | null
  fb_total_mib?: number | null
  temperature_c?: number | null
  power_w?: number | null
  observed_at?: string | null
}

type TrainingJobCheckpointSummary = {
  checkpoint_id: string
  step: number
  epoch?: number | null
  created_at?: string | null
  storage_status: string
  resumable: boolean
}

type TrainingJobUploadSummary = {
  status: 'pending' | 'uploading' | 'completed' | 'failed' | 'unavailable'
  total_bytes: number
  uploaded_bytes: number
  progress_pct: number
  avg_speed_mbps?: number | null
  started_at?: string | null
  completed_at?: string | null
  duration_seconds?: number | null
  point_count?: number
}

type TrainingArtifact = {
  artifact_id: string
  name: string
  type: 'checkpoint' | 'lora_adapter' | 'metrics' | 'model_weights' | 'model_metadata'
  backend_ref: string
  digest: ArtifactDigest
  download_ref?: string
  download_url?: string
  expires_at?: string
}

type Budget = { cpu: number; memoryGb: number; gpu: number }

type CaseSample = {
  caseId: string
  responseText: string
  scoredResponseText?: string
  thinkingStripped?: boolean
  thinkingIncomplete?: boolean
  thinkingTruncatedByStop?: boolean
  thinkingChars?: number
  reasoningChars?: number
  verdict: 'pass' | 'fail' | 'error' | 'skipped'
  score: number
  observedModel?: string
  reason?: string
  latencyMs?: number
  finish_reason?: string
  shardId?: string
  effectiveMaxCompletionTokens?: number
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  responseId?: string
  traceRef?: string
}

type BenchmarkGeneration = {
  maxCompletionTokens: number
  temperature: 0
  stopSequences: BenchmarkStopSequences
}

type EvalComparability = {
  benchmark_version_id?: string | null
  snapshot_digest?: string | null
  scorer?: string | null
  generation_plan?: Record<string, unknown> | null
  base_eval_job_id?: string | null
  target_eval_job_id?: string | null
  comparable: boolean
  incomparable_reasons: Array<string>
}

type ProjectServingFramework = 'sglang' | 'vllm'

type ProjectServingStartupParameters = { context_length?: number }

type BenchmarkStopSequences = Array<string>

type ProjectBenchmarkCase = { caseId: string; prompt: string; answer: string }

type ComputeEventOperatorSpan = {
  node_id: string
  op_type: string
  direction: 'forward' | 'backward'
  layer_sample: number
  duration_ms: number
  timing_mode: 'measured' | 'estimated'
}

type ComputeEventGroupMember = { index: number; reward?: number | null; advantage?: number | null }

type ProjectResourcePoolCapacity = {
  gpuTotal: number | null
  gpuAllocatable: number | null
  gpuAllocated: number | null
  gpuAvailable: number | null
  cpuTotal: number | null
  cpuAvailable: number | null
  memoryTotalGb: number | null
  memoryAvailableGb: number | null
}

type ProjectResourcePoolQueue = {
  queuedCount: number
  projectQueuedCount: number
  projectRunningCount: number
  maxQueueDepth?: number | null
  estimatedWaitSeconds?: number | null
  estimateRangeSeconds?: Array<number> | null
  estimateBasis?: string | null
}

type ProjectWorkloadQueueSummary = {
  state: string
  scope?: string | null
  position?: number | null
  jobsAhead?: number | null
  waitSeconds?: number | null
  estimatedWaitSeconds?: number | null
  estimateRangeSeconds?: Array<number> | null
  estimateBasis?: string | null
  queueDepth?: number | null
  maxQueueDepth?: number | null
  reason?: string | null
  observedAt?: string | null
} | null

type ServingQueueExpiryError = {
  code: 'deployment_expired'
  observedAt: string
  requestExpiresAt: string
  stage: 'inference_scheduling'
  message: string
  nextAction: string
  evidenceState: 'reported'
  causeErrorNumber: 5522
  causeCode?: string
  causeObservedAt?: string
}

type TrainerMetricPoint = { step: number; loss: number; learning_rate?: number }

type ArtifactDigest = { algorithm: 'sha256'; value: string }
