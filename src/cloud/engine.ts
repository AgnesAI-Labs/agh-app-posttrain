import type { Region } from '../region.js'
import { fileBytes, releasePickedFile } from '../operations/files.js'
import { sampleCheck } from '../contracts/file-check.js'
import { chatReply, normalizeChat, checkThinking } from './thinking.js'
import { apiClient, type PosttrainClient, type ApprovedOperation, prepare, pathFor } from '../api/client.js'
import { required } from '../contracts/required.js'
import { assistLocale, type AssistLocale } from '../assist/locale.js'
import { runCard, enqueueCard } from '../task-navigation.js'
import { validRepository } from '../contracts/model-url.js'
import { deploymentRequest, evaluationRequest } from './job-requests.js'
import { validateBenchmarkSource } from './benchmark-source.js'
import { benchmarkImport, archivePending } from '../contracts/benchmark-import.js'
import { managementRequest, administration, immediate } from './management.js'
import { publicEvidence } from '../contracts/evidence.js'
import { pollDelay, releaseConfirmed } from '../contracts/evidence.js'
import { readSnapshot, registerSnapshot, validateSnapshot, type Snapshot } from '../benchmarks/library.js'
import { workloadObservation } from '../training/observations.js'
import { randomUUID } from 'node:crypto'
import { Value } from '@sinclair/typebox/value'
import type { OwnedStore, BoundWakes } from '@agnes/extension-api'
import { object } from '../contracts/queries.js'
import { digest, now, uuid } from '../training/contracts.js'
import type { TrainingEngine } from '../training/engine.js'
import { isRequestError, type RequestApi } from '../training/http.js'
import {
  CloudInput,
  cleanError,
  done,
  labels,
  projection,
  isRetiredCloudOperation,
  type CloudRecord,
} from './contracts.js'

import {
  idValue,
  validateGeneration,
  validateEvaluationSelection,
  validateServing,
  evaluationResources,
} from './preflight.js'
const approvedOperations = {
  'project-create': 'createProject',
  'member-invite': 'inviteProjectMember',
  'member-role': 'updateProjectRole',
  'member-remove': 'removeProjectMember',
  'invitation-answer': 'answerProjectInvitation',
  'token-revoke': 'revokeProjectToken',
  'artifact-download': 'readProjectTrainingArtifact',
  'artifact-sign': 'signArtifactInProject',
  'evaluation-scale': 'scaleEvaluationInProject',
  'evaluation-cancel': 'cancelEvaluationInProject',
  'training-cancel': 'cancelProjectTrainingJob',
  'model-import': 'startProjectModelImport',
  'model-download': 'startProjectModelDownload',
  'model-release': 'releaseProjectModelVersion',
  'lease-acquire': 'acquireLeaseInProject',
  'lease-release': 'releaseLeaseInProject',
  'benchmark-default': 'updateProjectBenchmarkGenerationDefault',
  'benchmark-archive-retry': 'retryProjectBenchmarkImportArchive',
  'freeze-benchmark': 'freezeProjectBenchmark',
  deployment: 'createProjectDeployment',
  'stop-deployment': 'releaseProjectDeployment',
  chat: 'createProjectDeploymentChatCompletion',
  evaluation: 'submitEvaluationInProject',
} as const satisfies Record<CloudInput['operation'], ApprovedOperation>
function freezeScorer(value: string) {
  if (value === 'exact-text-v1' || value === 'gsm8k-v1' || value === 'multiple-choice-v1') return value
  throw Error('BENCHMARK_SCORER_NOT_AVAILABLE')
}
function benchmarkCases(store: OwnedStore, scope: string, path: string) {
  const bytes = required(fileBytes(store, scope, path), 'UI_FILE_NOT_READY')
  const cases: { caseId: string; prompt: string; answer: string }[] = []
  const check = sampleCheck(false, (item) => cases.push(item))
  check.feed(bytes)
  if (check.finish() > 50000) throw Error('BENCHMARK_CASE_LIMIT_EXCEEDED')
  return cases
}
export class CloudEngine {
  private active = new Set<string>()
  private controller = new AbortController()
  private timer: ReturnType<typeof setTimeout> | undefined
  private pending = new Set<Promise<unknown>>()
  private cycle: Promise<void> | undefined
  private stopped = false
  readonly signal: AbortSignal
  readonly client: PosttrainClient
  readonly api: RequestApi
  constructor(
    readonly store: OwnedStore,
    api: RequestApi,
    readonly training: TrainingEngine,
    signal: AbortSignal,
    private assertCurrent: () => void = () => {},
    private wakes?: BoundWakes,
    private validateRequest?: (
      path: string,
      init: CloudRecord['request'] & { key: string },
    ) => Promise<unknown>,
    private canObserve: () => boolean = () => true,
    private captureReceipt: (
      scope: string,
      operation: string,
      raw: Record<string, unknown>,
    ) => Record<string, unknown> = (_scope, _operation, raw) => publicEvidence(raw),
    private readonly region: () => Region = () => 'cn',
  ) {
    this.signal = AbortSignal.any([signal, this.controller.signal])
    this.api = (path, init = {}) =>
      api(path, { ...init, signal: AbortSignal.any([this.signal, ...(init.signal ? [init.signal] : [])]) })
    this.client = apiClient(this.api)
  }
  list(scope?: string) {
    // A scan must not load frozen question bodies. Only a targeted read can require a snapshot.
    const records: CloudRecord[] = []
    let cursor: string | undefined
    do {
      const page = this.store.scan({ prefix: 'cloud:', limit: 128, ...(cursor ? { cursor } : {}) })
      for (const row of page.rows) {
        const record = row.value as unknown as CloudRecord
        if (!scope || record.scope === scope) records.push(record)
      }
      cursor = page.nextCursor
    } while (cursor)
    return records
  }
  get(scope: string, id: string) {
    const row = (this.store.get(`cloud:${id}`) ?? this.store.get(`ui-benchmark:${id}`)) as unknown as
      | CloudRecord
      | undefined
    if (!row || row.scope !== scope) throw new Error('CLOUD_EXECUTION_NOT_FOUND')
    return this.materialize(row)
  }
  private materialize(row: CloudRecord): CloudRecord {
    const record = structuredClone(row)
    if (record.localBenchmarkSnapshotDigest) {
      if (
        record.input.operation !== 'freeze-benchmark' ||
        !record.input.localBenchmarkRunId ||
        !record.request.body
      )
        throw Error('CLOUD_SPEC_CHANGED')
      const snapshot = readSnapshot(this.store, record.scope, record.localBenchmarkSnapshotDigest)
      if (snapshot.snapshotDigest !== record.localBenchmarkSnapshotDigest) throw Error('CLOUD_SPEC_CHANGED')
      record.request.body.cases = snapshot.cases.map((row) => ({
        caseId: row.caseId,
        prompt: row.input.prompt,
        answer: row.reference.expected,
      }))
    }
    return record
  }
  save(record: CloudRecord) {
    this.assertCurrent()
    this.signal.throwIfAborted()
    this.store.transaction(() => {
      const prior = this.store.get(`cloud:${record.id}`) as unknown as CloudRecord | undefined
      if (prior && prior.revision !== record.revision) throw new Error('CLOUD_REVISION_CONFLICT')
      const stopping = record.input.operation === 'stop-deployment'
      if (prior && (stopping || record.input.operation === 'deployment')) {
        if (
          ['deleted', 'expired', 'stopped'].includes(prior.phase) ||
          (prior.phase === 'deleting' && !['deleted', 'expired', 'stopped'].includes(record.phase))
        )
          record.phase = prior.phase
      }
      // Keep the originating service in sync in the same transaction. Never infer release from a DELETE acknowledgement.
      if (
        stopping &&
        record.remoteId &&
        prior?.phase !== record.phase &&
        ['deleting', 'deleted', 'expired', 'stopped'].includes(record.phase)
      ) {
        for (const service of this.list(record.scope)) {
          if (
            service.input.operation !== 'deployment' ||
            service.input.projectId !== record.input.projectId ||
            service.remoteId !== record.remoteId ||
            ['deleted', 'expired', 'stopped'].includes(service.phase)
          )
            continue
          this.store.set(
            'cloud:' + service.id,
            JSON.parse(
              JSON.stringify({
                ...service,
                revision: service.revision + 1,
                updatedAt: now(),
                phase: record.phase,
              }),
            ),
          )
        }
      }
      record.revision++
      record.updatedAt = now()
      const persisted = JSON.parse(JSON.stringify(record)) as CloudRecord
      // The frozen body is reconstructed only from this owned immutable snapshot; digest still covers ALL cases.
      if (record.localBenchmarkSnapshotDigest && persisted.request.body) persisted.request.body.cases = null
      if (record.benchmarkFile && persisted.request.body) {
        // Only a pending approval needs the picked file. Never persist the questions in a receipt.
        persisted.request.body.cases = null
        const key = 'ui-benchmark:' + record.id
        if (record.phase === 'prepared') {
          this.store.set(
            key,
            JSON.parse(JSON.stringify({ ...persisted, expiresAt: Date.now() + 15 * 60_000 })),
          )
          return
        }
        this.store.delete(key)
        if (record.remoteId || ['failed', 'rejected'].includes(record.phase)) {
          if (!prior?.remoteId) releasePickedFile(this.store, record.scope, record.benchmarkFile.path)
          if (!record.remoteId) {
            this.store.delete('cloud:' + record.id)
            return
          }
        }
      }
      this.store.set(`cloud:${record.id}`, JSON.parse(JSON.stringify(persisted)))
    })
  }
  async exclusive<T>(id: string, task: () => Promise<T>): Promise<T> {
    if (this.active.has(id)) throw new Error('CLOUD_EXECUTION_BUSY')
    this.assertCurrent()
    this.signal.throwIfAborted()
    this.active.add(id)
    const work = task()
    this.pending.add(work)
    try {
      return await work
    } finally {
      this.active.delete(id)
      this.pending.delete(work)
    }
  }
  private ref(
    scope: string,
    projectId: string,
    id: unknown,
    operation: string,
    phases = ['succeeded', 'ready'],
  ) {
    const row = this.get(scope, uuid(id))
    if (row.input.projectId !== projectId || row.input.operation !== operation || !phases.includes(row.phase))
      throw new Error('CLOUD_DEPENDENCY_NOT_READY')
    return row
  }
  // One console directory per login-owned engine, only for preparing a review.
  // Execution always calls membership() again against the platform.
  private directory?: { scope: string; expires: number; roles: Map<string, string> }
  rememberDirectory(scope: string, value: unknown) {
    const items = (value as { items?: unknown })?.items
    const roles = new Map<string, string>()
    if (Array.isArray(items))
      for (const item of items)
        if (typeof item?.projectId === 'string' && ['admin', 'owner'].includes(item.role))
          roles.set(item.projectId, item.role)
    this.directory = { scope, roles, expires: Date.now() + 60_000 }
  }
  async membership(projectId: string, signal: AbortSignal, readOnly = false) {
    const page = object(await this.client.projects.list({}, signal))
    const member = Array.isArray(page.items)
      ? page.items
          .map(object)
          .find(
            (row) =>
              row.projectId === projectId &&
              ['owner', 'admin', 'editor', ...(readOnly ? ['viewer'] : [])].includes(String(row.role)),
          )
      : undefined
    if (!member || member.role !== this.directory?.roles.get(projectId))
      this.directory?.roles.delete(projectId)
    if (!member) throw new Error('PROJECT_EDIT_PERMISSION_REQUIRED')
    return String(member.role)
  }
  private async modelFromTraining(scope: string, id: unknown, projectId: string, signal: AbortSignal) {
    const record = this.training.get(scope, uuid(id))
    if (
      record.kind !== 'training' ||
      record.spec.projectId !== projectId ||
      record.phase !== 'succeeded' ||
      !record.remoteId
    )
      throw new Error('TRAINED_MODEL_NOT_READY')
    const nativeId = record.remoteId
    const result = object(await this.client.training.results({ projectId, jobId: nativeId }, signal))
    if (result.jobId && result.jobId !== nativeId) throw new Error('UPSTREAM_JOB_MISMATCH')
    const platform = result.platform ? object(result.platform) : {}
    return uuid(result.version_id ?? platform.model_version_id)
  }
  async prepare(
    scope: string,
    input: CloudInput,
    signal: AbortSignal,
    wakeBinding: string | null,
    newAttempt = false,
    benchmarkSource?: { scope: string; runId: string; snapshot: Snapshot } | { pickedFile: string },
    locale?: AssistLocale,
    consoleReview = false,
  ) {
    const localSource = benchmarkSource && 'snapshot' in benchmarkSource ? benchmarkSource : undefined
    const benchmarkPath =
      benchmarkSource && 'pickedFile' in benchmarkSource ? benchmarkSource.pickedFile : undefined
    if (isRetiredCloudOperation(input?.operation)) throw new Error('CLOUD_OPERATION_RETIRED')
    if (!Value.Check(CloudInput, input)) throw new Error('CLOUD_INPUT_INVALID')
    if (input.operation === 'chat') input = normalizeChat(input)
    const projectId = input.operation === 'project-create' ? undefined : uuid(input.projectId)
    const recentRole =
      consoleReview &&
      input.operation === 'model-release' &&
      projectId &&
      this.directory?.scope === scope &&
      this.directory.expires > Date.now()
        ? this.directory.roles.get(projectId)
        : undefined
    const role = ['project-create', 'invitation-answer'].includes(input.operation)
      ? 'personal'
      : (recentRole ??
        (await this.membership(
          required(projectId, 'PROJECTID_REQUIRED'),
          signal,
          ['artifact-download', 'artifact-sign'].includes(input.operation),
        )))
    if (administration.has(input.operation) && !['owner', 'admin'].includes(role))
      throw Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
    if (input.operation === 'invitation-answer') {
      const pending = object(await this.client.projects.invitations({}, signal))
      if (
        !Array.isArray(pending.items) ||
        !pending.items.some((r: { projectId?: string }) => r.projectId === projectId)
      )
        throw Error('PROJECT_INVITATION_NOT_FOUND')
    }
    if (
      ['model-release', 'benchmark-default'].includes(input.operation) &&
      !['owner', 'admin'].includes(role)
    )
      throw new Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
    const original = { ...input, ...(projectId ? { projectId } : {}) } as CloudInput
    if (
      benchmarkPath &&
      (input.operation !== 'freeze-benchmark' || !benchmarkPath.startsWith('posttrain-file://'))
    )
      throw Error('INVALID_ARGUMENTS')
    const fingerprint = digest({ input: original, benchmarkPath })
    const prior = this.list(scope)
      .filter((row) => row.intentDigest === fingerprint)
      .sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0))
      .at(-1)
    // Reopening a dismissed approval for the exact same target reuses its frozen
    // request. Execution still needs a fresh native decision.
    if (
      prior?.phase === 'prepared' &&
      ['artifact-sign', 'artifact-download', 'model-release'].includes(input.operation)
    )
      return prior
    if (prior && !newAttempt) return this.materialize(prior)
    if (
      prior &&
      newAttempt &&
      (!prior.remoteId || ['unknown', 'prepared', 'submitting'].includes(prior.phase)) &&
      ![
        'failed',
        'deleted',
        'expired',
        'cancelled',
        'canceled',
        'succeeded',
        'completed',
        'released',
        'retired',
        'rejected',
      ].includes(prior.phase)
    )
      throw new Error('ORIGINAL_OPERATION_MUST_BE_RESOLVED')
    const id = randomUUID()
    let benchmarkFile: CloudRecord['benchmarkFile']
    let localBenchmarkSnapshotDigest: string | undefined
    let request: CloudRecord['request']
    let serviceName: string | undefined
    let modelVersionId: string | undefined
    const managed = managementRequest(input)
    if (managed) request = managed
    else {
      if (!projectId) throw Error('PROJECTID_REQUIRED')
      switch (input.operation) {
        case 'model-import':
        case 'model-download': {
          if (input.operation === 'model-download' && !validRepository(String(input.url)))
            throw Error('MODEL_REPOSITORY_URL_INVALID')
          const quota = object(await this.client.models.quota({ projectId }, signal))
          if (typeof quota.available !== 'number' || quota.available < 1)
            throw new Error('MODEL_QUOTA_UNAVAILABLE')
          request =
            input.operation === 'model-import'
              ? prepare('startProjectModelImport', { projectId }, { sourceRef: input.sourceRef })
              : prepare(
                  'startProjectModelDownload',
                  { projectId },
                  { url: input.url, ...(input.revision ? { revision: input.revision } : {}) },
                )
          break
        }
        case 'model-release':
          request = prepare('releaseProjectModelVersion', {
            projectId,
            modelVersionId: uuid(input.modelVersionId),
          })
          break
        case 'lease-acquire':
          request = prepare(
            'acquireLeaseInProject',
            { projectId },
            {
              purpose: 'eval_run',
              profile: input.profile,
              runId: id,
              ttlSec: input.ttlSec ?? 3600,
              ...Object.fromEntries(
                ['cpu', 'memoryGb', 'gpu'].filter((k) => input[k] !== undefined).map((k) => [k, input[k]]),
              ),
            },
          )
          break
        case 'lease-release': {
          if ([input.leaseRunId, input.leaseId].filter(Boolean).length !== 1)
            throw Error('ONE_LEASE_SOURCE_REQUIRED')
          const lease = input.leaseRunId
            ? this.ref(scope, required(projectId, 'PROJECTID_REQUIRED'), input.leaseRunId, 'lease-acquire', [
                'active',
              ])
            : undefined
          const leaseId = uuid(lease?.remoteId ?? input.leaseId),
            current = object(await this.client.compute.lease({ projectId, leaseId }, signal))
          if (current.leaseId !== leaseId) throw Error('UPSTREAM_JOB_MISMATCH')
          request = prepare('releaseLeaseInProject', { projectId, leaseId })
          break
        }
        case 'benchmark-default':
          if (input.maxCompletionTokens === undefined && input.stopSequences === undefined)
            throw Error('BENCHMARK_GENERATION_SETTING_REQUIRED')
          await validateGeneration(this.api, input, String(input.scorer), signal)
          request = prepare(
            'updateProjectBenchmarkGenerationDefault',
            { projectId, scorer: input.scorer },
            {
              ...(input.maxCompletionTokens !== undefined
                ? { maxCompletionTokens: input.maxCompletionTokens }
                : {}),
              ...(input.stopSequences !== undefined ? { stopSequences: input.stopSequences } : {}),
            },
          )
          break
        case 'benchmark-archive-retry': {
          const current = benchmarkImport(
            object(
              await this.client.benchmarks.importStatus({ projectId, importId: input.importId }, signal),
            ),
            String(input.importId),
            projectId,
          )
          if (current.archive.state !== 'failed') throw Error('BENCHMARK_ARCHIVE_RETRY_NOT_AVAILABLE')
          request = prepare('retryProjectBenchmarkImportArchive', { projectId, importId: input.importId })
          break
        }
        case 'freeze-benchmark': {
          if (
            [
              input.catalogId,
              input.datasetVersionId,
              input.datasetRunId,
              benchmarkPath,
              input.cases,
              input.localBenchmarkRunId,
              input.sourceUrl,
            ].filter(Boolean).length !== 1
          )
            throw new Error('ONE_BENCHMARK_SOURCE_REQUIRED')
          if (!input.sourceUrl && (input.sourceFormat !== undefined || input.sourceSha256 !== undefined))
            throw Error('BENCHMARK_SOURCE_URL_REQUIRED')
          if (input.sourceUrl) validateBenchmarkSource(input.sourceUrl)
          let source: Record<string, unknown>
          const catalog = object(await this.client.benchmarks.catalog({ projectId }, signal))
          const scorers = Array.isArray(catalog.scorers)
            ? catalog.scorers
                .filter(
                  (item): item is string =>
                    typeof item === 'string' && /^[a-zA-Z0-9_.@/-]{1,128}$/.test(item),
                )
                .slice(0, 64)
            : []
          const selected = Array.isArray(catalog.items)
            ? catalog.items.map(object).find((row) => row.catalogId === input.catalogId)
            : undefined
          if (input.catalogId) {
            if (input.scorer && selected?.scorer && input.scorer !== selected.scorer)
              throw new Error('BENCHMARK_CATALOG_SCORER_FIXED')
            if (!selected || (selected.state && selected.state !== 'ready'))
              throw new Error('BENCHMARK_CATALOG_NOT_AVAILABLE')
            source = { catalogId: input.catalogId }
          } else if (input.sourceUrl) {
            source = {
              sourceUrl: input.sourceUrl,
              ...(input.sourceFormat ? { sourceFormat: input.sourceFormat } : {}),
              ...(input.sourceSha256 ? { sourceSha256: input.sourceSha256 } : {}),
            }
          } else if (benchmarkPath) {
            const cases = benchmarkCases(this.store, scope, benchmarkPath)
            benchmarkFile = { path: benchmarkPath, caseCount: cases.length }
            source = { cases }
          } else if (input.localBenchmarkRunId) {
            if (
              !localSource ||
              localSource.scope !== scope ||
              localSource.runId !== input.localBenchmarkRunId
            )
              throw Error('LOCAL_BENCHMARK_NOT_READY')
            const local = validateSnapshot(localSource.snapshot)
            localBenchmarkSnapshotDigest = local.snapshotDigest
            const cases = local.cases.map((row) => ({
              caseId: row.caseId,
              prompt: row.input.prompt,
              answer: row.reference.expected,
            }))
            if (cases.length > 1000 || Buffer.byteLength(JSON.stringify(cases)) > 2 * 1024 * 1024)
              throw Error('LOCAL_BENCHMARK_CLOUD_LIMIT_EXCEEDED')
            source = { cases }
          } else if (input.cases) {
            if (Buffer.byteLength(JSON.stringify(input.cases)) > 2 * 1024 * 1024)
              throw new Error('BENCHMARK_SNAPSHOT_TOO_LARGE')
            source = { cases: input.cases }
          } else if (input.datasetVersionId) {
            let page = 1,
              selected: Record<string, unknown> | undefined
            const visited = new Set<number>()
            for (let n = 0; n < 100; n++) {
              if (visited.has(page)) throw Error('PAGINATION_INVALID')
              visited.add(page)
              const catalog = object(await this.client.datasets.list({ projectId, page }, signal))
              selected = (catalog.items as Record<string, unknown>[])?.find(
                (r) => r.id === input.datasetVersionId,
              )
              if (selected || !catalog.next_page) break
              page = Number(catalog.next_page)
            }
            if (selected?.state !== 'ready' || selected.format !== 'benchmark-cases-v1')
              throw Error('EVALUATION_DATASET_NOT_READY')
            source = { dataset_version_id: uuid(input.datasetVersionId) }
          } else {
            const upload = this.training.get(scope, uuid(input.datasetRunId))
            if (
              upload.kind !== 'upload' ||
              upload.phase !== 'ready' ||
              upload.spec.projectId !== projectId ||
              !upload.dataset
            )
              throw new Error('BENCHMARK_DATASET_NOT_READY')
            if (upload.dataset.format !== 'benchmark-cases-v1')
              throw Error('BENCHMARK_DATASET_FORMAT_REQUIRED')
            source = { dataset_version_id: uuid(upload.dataset.id) }
          }
          const scorer = input.scorer ?? (input.catalogId ? selected?.scorer : undefined)
          if (typeof scorer !== 'string' || !scorers.includes(scorer))
            throw Object.assign(
              new Error(scorer ? 'BENCHMARK_SCORER_NOT_AVAILABLE' : 'BENCHMARK_SCORER_REQUIRED'),
              { allowedScorers: scorers },
            )
          await validateGeneration(this.api, input, scorer, signal)
          request = prepare(
            'freezeProjectBenchmark',
            { projectId },
            {
              name: input.name,
              ...source,
              ...(!input.catalogId
                ? {
                    scorer: freezeScorer(scorer),
                    ...(input.split ? { split: input.split } : {}),
                    ...(input.license ? { license: input.license } : {}),
                  }
                : {}),
              ...(input.maxCompletionTokens ? { maxCompletionTokens: input.maxCompletionTokens } : {}),
              ...(input.stopSequences !== undefined ? { stopSequences: input.stopSequences } : {}),
            },
          )
          break
        }
        case 'deployment': {
          if (Boolean(input.trainingRunId) === Boolean(input.modelVersionId))
            throw new Error('ONE_MODEL_SOURCE_REQUIRED')
          modelVersionId = input.trainingRunId
            ? await this.modelFromTraining(
                scope,
                input.trainingRunId,
                required(projectId, 'PROJECTID_REQUIRED'),
                signal,
              )
            : uuid(input.modelVersionId)
          request = await deploymentRequest(this.api, input, modelVersionId, signal)
          break
        }
        case 'evaluation': {
          const evaluation = await evaluationRequest(this.api, this.ref.bind(this), scope, input, id, signal)
          modelVersionId = evaluation.modelVersionId
          request = evaluation.request
          break
        }
        case 'stop-deployment':
        case 'chat': {
          if ([input.deploymentRunId, input.deploymentId].filter(Boolean).length !== 1)
            throw Error('ONE_DEPLOYMENT_SOURCE_REQUIRED')
          const deployment = input.deploymentRunId
            ? this.ref(
                scope,
                required(projectId, 'PROJECTID_REQUIRED'),
                input.deploymentRunId,
                'deployment',
                input.operation === 'chat'
                  ? ['ready']
                  : [
                      'pending',
                      'accepted',
                      'queued',
                      'allocating',
                      'running',
                      'ready',
                      'starting',
                      'preparing',
                      'failed',
                    ],
              )
            : undefined
          const remote = uuid(deployment?.remoteId ?? input.deploymentId),
            deploymentKey = { projectId, deploymentId: remote }
          const live = object(await this.client.deployments.get(deploymentKey, signal))
          if (live.deploymentId !== remote || (live.projectId && live.projectId !== projectId))
            throw Error('DEPLOYMENT_IDENTITY_MISMATCH')
          if (
            input.operation === 'stop-deployment' &&
            typeof live.name === 'string' &&
            /^[^\p{Cc}\p{Cf}]{1,128}$/u.test(live.name)
          )
            serviceName = live.name
          const liveVersion = live.modelVersionId ?? live.model_version_id
          if (!deployment?.modelVersionId && !liveVersion) throw Error('DEPLOYMENT_MODEL_UNCONFIRMED')
          modelVersionId = deployment?.modelVersionId ?? uuid(liveVersion)
          if (input.operation === 'chat') {
            const current = live
            if (current.expiresAt != null && !(Date.parse(String(current.expiresAt)) > Date.now()))
              throw Error('DEPLOYMENT_NOT_READY')
            if (
              input.maxTokens !== undefined &&
              current.maxCompletionTokens != null &&
              input.maxTokens > Number(current.maxCompletionTokens)
            )
              throw Error('DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED')
            checkThinking(input, current)
            if (Boolean(input.prompt) === Boolean(input.messages)) throw Error('ONE_CHAT_SOURCE_REQUIRED')
            if (String(current.state ?? current.status) !== 'ready') throw new Error('DEPLOYMENT_NOT_READY')
            if (
              (current.modelVersionId ?? current.model_version_id) &&
              (current.modelVersionId ?? current.model_version_id) !== modelVersionId
            )
              throw new Error('DEPLOYMENT_MODEL_MISMATCH')
          }
          request =
            input.operation === 'stop-deployment'
              ? prepare('releaseProjectDeployment', deploymentKey)
              : prepare('createProjectDeploymentChatCompletion', deploymentKey, {
                  messages: input.messages ?? [
                    { role: 'user', content: required(input.prompt, 'ONE_CHAT_SOURCE_REQUIRED') },
                  ],
                  ...(input.maxTokens !== undefined ? { max_tokens: input.maxTokens } : {}),
                  ...(input.disableThinking || input.enableThinking !== undefined
                    ? { enable_thinking: input.enableThinking ?? false }
                    : {}),
                  ...(input.preserveThinking !== undefined
                    ? { preserve_thinking: input.preserveThinking }
                    : {}),
                  ...(input.stop !== undefined ? { stop: input.stop } : {}),
                  ...(input.seed !== undefined ? { seed: input.seed } : {}),
                  ...(input.presencePenalty !== undefined ? { presence_penalty: input.presencePenalty } : {}),
                  ...(input.frequencyPenalty !== undefined
                    ? { frequency_penalty: input.frequencyPenalty }
                    : {}),
                  stream: false,
                  ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
                  ...(input.topP !== undefined ? { top_p: input.topP } : {}),
                })
          break
        }
        default:
          throw new Error('CLOUD_OPERATION_INVALID')
      }
    }
    if (input.operation !== 'token-revoke')
      await this.validateRequest?.(request.path, { ...request, key: id })
    const record: CloudRecord = {
      id,
      scope,
      revision: 0,
      benchmarkFile,
      digest: digest({
        input: original,
        request,
        modelVersionId,
        benchmarkFile,
        ...(serviceName ? { serviceName } : {}),
      }),
      ...(serviceName ? { serviceName } : {}),
      intentDigest: fingerprint,
      attempt: (prior?.attempt ?? 0) + 1,
      input: original,
      request,
      phase: 'prepared',
      createdAt: now(),
      updatedAt: now(),
      observedAt: null,
      lastError: null,
      remoteId: null,
      observationPath: input.operation === 'stop-deployment' ? request.path : null,
      observation: null,
      ...(locale ? { locale } : {}),
      wakeBinding,
      notification: 'none',
      ...(localBenchmarkSnapshotDigest ? { localBenchmarkSnapshotDigest } : {}),
      ...(modelVersionId ? { modelVersionId } : {}),
    }
    return this.store.transaction(() => {
      const latest = this.list(scope)
        .filter((row) => row.intentDigest === fingerprint)
        .sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0))
        .at(-1)
      if (latest && latest.id !== prior?.id) return this.materialize(latest)
      if (localBenchmarkSnapshotDigest && localSource)
        registerSnapshot(this.store, scope, localSource.snapshot)
      this.save(record)
      return record
    })
  }
  async execute(
    scope: string,
    id: string,
    expectedDigest: string,
    signal: AbortSignal,
    reconcile = false,
    beforeCloudDispatch?: () => void,
  ) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (isRetiredCloudOperation(record.input.operation)) throw new Error('CLOUD_OPERATION_RETIRED')
      const operation = record.input.operation
      if (!Object.hasOwn(approvedOperations, operation)) throw Error('CLOUD_OPERATION_INVALID')
      const expected = approvedOperations[operation as keyof typeof approvedOperations]
      const projectId = operation === 'project-create' ? undefined : uuid(record.input.projectId)
      const wasUnknown = record.phase === 'unknown'
      if (record.digest !== expectedDigest) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.benchmarkFile) {
        if (operation !== 'freeze-benchmark' || !record.request.body) throw Error('CLOUD_SPEC_CHANGED')
        if (record.remoteId) return record
        record.request.body.cases = benchmarkCases(this.store, scope, record.benchmarkFile.path)
      }
      if (
        record.digest !==
        digest({
          input: record.input,
          request: record.request,
          modelVersionId: record.modelVersionId,
          benchmarkFile: record.benchmarkFile,
          file: record.file,
          ...(record.serviceName ? { serviceName: record.serviceName } : {}),
        })
      )
        throw new Error('CLOUD_SPEC_CHANGED')
      if (record.remoteId || done(record.phase)) return record
      if (!['prepared', 'unknown', 'rejected'].includes(record.phase)) throw new Error('CLOUD_STATE_REFUSED')
      if (
        record.phase === 'unknown' &&
        (!reconcile ||
          [
            'chat',
            'artifact-download',
            'artifact-sign',
            'member-invite',
            'member-role',
            'member-remove',
            'invitation-answer',
            'evaluation-scale',
            'evaluation-cancel',
            'training-cancel',
            'token-revoke',
          ].includes(record.input.operation))
      )
        throw new Error('CLOUD_RECONCILIATION_REQUIRED')
      const role = ['project-create', 'invitation-answer'].includes(record.input.operation)
        ? 'personal'
        : await this.membership(
            uuid(record.input.projectId),
            signal,
            ['artifact-download', 'artifact-sign'].includes(record.input.operation),
          )
      if (administration.has(record.input.operation) && !['owner', 'admin'].includes(role))
        throw Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
      if (
        ['model-release', 'benchmark-default'].includes(record.input.operation) &&
        !['owner', 'admin'].includes(role)
      )
        throw new Error('PROJECT_ADMIN_PERMISSION_REQUIRED')
      // Recheck current policy, but never replace any frozen body or idempotency key.
      if (record.input.operation === 'evaluation' && !wasUnknown) {
        const current = await evaluationResources(this.api, this.ref.bind(this), scope, record.input, signal),
          body = required(record.request.body, 'RECORD_REQUEST_BODY_REQUIRED')
        if (
          current.modelVersionId !== record.modelVersionId ||
          current.deploymentId !== object(body.target).deploymentId ||
          current.deployed.targetId !== object(body.target).targetId ||
          current.frozen.benchmarkVersionId !== body.benchmarkVersionId ||
          current.frozen.snapshotDigest !== body.snapshotDigest ||
          digest(current.frozen.runnerSpec) !== digest(body.runnerSpec)
        )
          throw Error('EVALUATION_RESOURCES_CHANGED')
      }
      if (
        record.input.operation === 'evaluation' &&
        !wasUnknown &&
        (record.input.leaseId || record.input.resourceProfile)
      )
        await validateEvaluationSelection(this.api, record.input, signal)
      if (record.input.operation === 'deployment') await validateServing(this.api, record.input, signal)
      if (record.input.operation === 'benchmark-default')
        await validateGeneration(this.api, record.input, String(record.input.scorer), signal)
      if (
        record.input.operation === 'freeze-benchmark' &&
        (record.input.maxCompletionTokens !== undefined || record.input.stopSequences !== undefined)
      ) {
        let scorer: unknown = record.input.scorer
        if (record.input.catalogId) {
          const catalog = object(
            await this.client.benchmarks.catalog({ projectId: uuid(record.input.projectId) }, signal),
          )
          const selected = Array.isArray(catalog.items)
            ? catalog.items.map(object).find((row) => row.catalogId === record.input.catalogId)
            : undefined
          if (!selected || (scorer && scorer !== selected.scorer))
            throw Error('BENCHMARK_CATALOG_NOT_AVAILABLE')
          scorer = selected.scorer
        }
        if (typeof scorer !== 'string') throw Error('BENCHMARK_SCORER_REQUIRED')
        await validateGeneration(this.api, record.input, scorer, signal)
      }
      if (wasUnknown && record.input.operation === 'benchmark-archive-retry') {
        const raw = object(
          await this.client.benchmarks.importStatus(
            { projectId: uuid(record.input.projectId), importId: record.input.importId },
            signal,
          ),
        )
        this.receipt(record, raw)
        record.observation = benchmarkImport(raw, String(record.input.importId), record.input.projectId)
        record.observedAt = now()
        record.lastError = null
        this.save(record)
        return record
      }
      record.phase = 'submitting'
      record.lastError = null
      this.save(record)
      let dispatched = false
      try {
        this.assertCurrent()
        signal.throwIfAborted()
        beforeCloudDispatch?.()
        dispatched = true
        const raw = object(await this.client.replay(expected, projectId, record.request, record.id, signal))
        if (['evaluation-cancel', 'training-cancel'].includes(record.input.operation)) {
          record.remoteId = uuid(
            record.input.operation === 'evaluation-cancel' ? record.input.cloudJobId : record.input.jobId,
          )
          record.observationPath =
            record.input.operation === 'evaluation-cancel'
              ? pathFor('readEvaluationInProject', {
                  projectId: uuid(record.input.projectId),
                  cloudJobId: record.remoteId,
                })
              : pathFor('readProjectTrainingJob', {
                  projectId: uuid(record.input.projectId),
                  jobId: record.remoteId,
                })
          record.observation = { acknowledged: true, cancellation: 'requested' }
          record.cancellation = 'requested'
          record.phase = 'cancelling'
          record.observedAt = now()
          this.save(record)
          return record
        }
        if (immediate.has(record.input.operation)) {
          record.observation = this.captureReceipt(scope, record.input.operation, raw)
          record.phase = 'succeeded'
          record.observedAt = now()
          this.save(record)
          return record
        }
        if (record.input.operation === 'chat') {
          const choices = Array.isArray(raw.choices) ? raw.choices : []
          const choice = choices[0] ? object(choices[0]) : {}
          const message = choices[0] ? object(choice.message) : {}
          record.observation = {
            ...chatReply(message, choice.finish_reason),
            ...projection(raw, this.region()),
            usage: publicEvidence(raw.usage),
            responseId: raw.id ?? null,
            model: raw.model ?? null,
            finish_reason: choice.finish_reason ?? null,
            ...(raw.effectiveMaxTokens !== undefined ? { effectiveMaxTokens: raw.effectiveMaxTokens } : {}),
            requestTrace: publicEvidence(raw.requestTrace),
          }
          record.phase = 'succeeded'
          this.save(record)
          return record
        }
        this.receipt(record, raw)
        this.save(record)
        try {
          record.observation = record.benchmarkImportId
            ? benchmarkImport(raw, record.benchmarkImportId, record.input.projectId)
            : projection(raw, this.region())
        } catch {
          record.lastError = 'UPSTREAM_PROJECTION_UNAVAILABLE'
        }
        this.save(record)
      } catch (error) {
        record.phase = record.remoteId
          ? record.phase
          : wasUnknown || (dispatched && (!isRequestError(error) || error.outcome === 'unknown'))
            ? 'unknown'
            : 'rejected'
        record.lastError = cleanError(error)
        if (isRequestError(error) && error.evidence)
          record.observation = { ...(record.observation ?? {}), reason: error.evidence }
        this.save(record)
      }
      return record
    })
  }
  private receipt(record: CloudRecord, raw: Record<string, unknown>) {
    const projectId = uuid(record.input.projectId)
    switch (record.input.operation) {
      case 'model-import':
      case 'model-download':
        record.remoteId = uuid(raw.importId)
        record.observationPath = pathFor('readProjectModelImport', { projectId, importId: record.remoteId })
        break
      case 'lease-acquire':
        record.remoteId = uuid(raw.leaseId)
        record.observationPath = pathFor('readLeaseInProject', { projectId, leaseId: record.remoteId })
        break
      case 'lease-release':
        record.remoteId = required(record.request.path.split('/').at(-1), 'EMPTY_SEQUENCE')
        record.observationPath = record.request.path
        record.phase = 'releasing'
        return
      case 'model-release':
        if (raw.state !== 'retired' || uuid(raw.modelVersionId) !== uuid(record.input.modelVersionId))
          throw Error('UPSTREAM_MODEL_RELEASE_MISMATCH')
        record.remoteId = uuid(raw.modelVersionId)
        record.phase = 'retired'
        return
      case 'benchmark-default':
        record.remoteId = String(record.input.scorer)
        record.observationPath = record.request.path
        record.phase = 'ready'
        return
      case 'deployment':
        record.remoteId = idValue(raw.deploymentId ?? raw.id)
        record.observationPath = pathFor('readProjectDeployment', {
          projectId,
          deploymentId: record.remoteId,
        })
        break
      case 'benchmark-archive-retry': {
        const value = benchmarkImport(raw, String(record.input.importId), record.input.projectId)
        record.benchmarkImportId = value.importId
        record.remoteId = value.importId
        record.observationPath = pathFor('readProjectBenchmarkImport', {
          projectId,
          importId: value.importId,
        })
        record.phase = ['archived', 'failed'].includes(value.archive.state ?? '')
          ? value.archive.state === 'archived'
            ? 'succeeded'
            : 'failed'
          : 'running'
        return
      }
      case 'freeze-benchmark':
        if (record.input.sourceUrl && (raw.importId || record.benchmarkImportId)) {
          const value = benchmarkImport(raw, record.benchmarkImportId, record.input.projectId)
          const prior = record.observation?.benchmark as Record<string, unknown> | undefined
          if (
            prior &&
            (value.state !== 'ready' ||
              prior.benchmarkVersionId !== value.benchmark?.benchmarkVersionId ||
              prior.snapshotDigest !== value.benchmark?.snapshotDigest)
          )
            throw Error('BENCHMARK_IMPORT_VERSION_CHANGED')
          record.benchmarkImportId = value.importId
          record.remoteId =
            value.state === 'ready'
              ? required(value.benchmark, 'BENCHMARK_TEMPLATE_NOT_READY').benchmarkVersionId
              : value.importId
          record.observationPath = pathFor('readProjectBenchmarkImport', {
            projectId,
            importId: value.importId,
          })
          record.phase = value.state
          return
        }
        record.remoteId = idValue(raw.benchmarkId ?? raw.benchmarkVersionId ?? raw.id)
        record.observationPath = pathFor('readFrozenProjectBenchmark', {
          projectId,
          benchmarkVersionId: record.remoteId,
        })
        break
      case 'evaluation':
        record.remoteId = idValue(raw.cloudJobId ?? raw.id)
        record.observationPath = pathFor('readEvaluationInProject', {
          projectId,
          cloudJobId: record.remoteId,
        })
        break
      case 'stop-deployment':
        record.remoteId = required(record.request.path.split('/').at(-1), 'EMPTY_SEQUENCE')
        record.observationPath = record.request.path
        record.phase = 'deleting'
        return
      default:
        throw new Error('CLOUD_OPERATION_INVALID')
    }
    record.phase = String(
      raw.state ?? raw.status ?? (record.input.operation === 'freeze-benchmark' ? 'ready' : 'accepted'),
    )
  }
  private readObservation(record: CloudRecord, signal: AbortSignal) {
    // Reconstruct from project and remote identity. Never execute a stored URL.
    const projectId = uuid(record.input.projectId)
    const id = required(
      record.input.operation === 'stop-deployment' ? record.request.path.split('/').at(-1) : record.remoteId,
      'MISSING_REMOTE_ID',
    )
    switch (record.input.operation) {
      case 'training-cancel':
        return this.client.training.get({ projectId, jobId: id }, signal)
      case 'evaluation':
      case 'evaluation-cancel':
        return this.client.evaluations.get({ projectId, cloudJobId: id }, signal)
      case 'deployment':
      case 'stop-deployment':
        return this.client.deployments.get({ projectId, deploymentId: id }, signal)
      case 'model-import':
      case 'model-download':
        return this.client.models.importStatus({ projectId, importId: id }, signal)
      case 'lease-acquire':
      case 'lease-release':
        return this.client.compute.lease({ projectId, leaseId: id }, signal)
      case 'benchmark-default':
        return this.client.benchmarks.defaults({ projectId, scorer: id }, signal)
      case 'freeze-benchmark':
      case 'benchmark-archive-retry':
        return record.benchmarkImportId
          ? this.client.benchmarks.importStatus({ projectId, importId: record.benchmarkImportId }, signal)
          : this.client.benchmarks.get({ projectId, benchmarkVersionId: id }, signal)
      default:
        throw Error('CLOUD_OPERATION_INVALID')
    }
  }
  async observe(scope: string, id: string, signal: AbortSignal) {
    if (this.active.has(id)) return this.get(scope, id)
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (isRetiredCloudOperation(record.input.operation)) return record
      if (
        !record.observationPath ||
        record.phase === 'prepared' ||
        (record.input.operation !== 'stop-deployment' && ['unknown', 'rejected'].includes(record.phase))
      )
        return record
      try {
        const raw = object(await this.readObservation(record, signal))
        if (record.benchmarkImportId) {
          const value = benchmarkImport(raw, record.benchmarkImportId, record.input.projectId)
          this.receipt(record, raw)
          record.observation = value
          record.observedAt = now()
          record.lastError = null
        } else {
          const op = record.input.operation
          const evaluation = op === 'evaluation' || op === 'evaluation-cancel'
          const serving = op === 'deployment' || op === 'stop-deployment'
          const returnedId = evaluation
            ? (raw.cloudJobId ?? raw.id)
            : serving
              ? (raw.deploymentId ?? raw.id)
              : op === 'training-cancel'
                ? (raw.job_id ?? raw.id)
                : op === 'lease-acquire' || op === 'lease-release'
                  ? (raw.leaseId ?? raw.id)
                  : (raw.importId ?? raw.benchmarkId ?? raw.benchmarkVersionId ?? raw.id)
          const expectedId =
            record.input.operation === 'stop-deployment'
              ? record.request.path.split('/').at(-1)
              : record.remoteId
          if (
            ((evaluation || serving || returnedId != null) && returnedId !== expectedId) ||
            (raw.projectId != null && raw.projectId !== record.input.projectId)
          )
            throw new Error('UPSTREAM_JOB_MISMATCH')
          if (
            record.modelVersionId &&
            (raw.modelVersionId ?? raw.model_version_id) &&
            (raw.modelVersionId ?? raw.model_version_id) !== record.modelVersionId
          )
            throw new Error('DEPLOYMENT_MODEL_MISMATCH')
          const priorPhase = record.phase
          record.observation = projection(raw, this.region())
          const phase = String(raw.state ?? raw.status ?? record.phase)
          record.phase =
            record.input.operation === 'stop-deployment' && !['deleted', 'expired', 'stopped'].includes(phase)
              ? record.phase === 'unknown' || record.phase === 'rejected'
                ? record.phase
                : 'deleting'
              : record.input.operation === 'lease-release' && phase !== 'released'
                ? 'releasing'
                : phase
          if (['cancelled', 'canceled'].includes(record.phase)) record.cancellation = 'confirmed'
          record.observedAt = now()
          record.lastError = null
          if (
            ['deployment', 'stop-deployment', 'evaluation'].includes(record.input.operation) &&
            record.remoteId
          ) {
            try {
              const aggregate = await workloadObservation(
                this.api,
                uuid(record.input.projectId),
                record.input.operation === 'evaluation' ? 'evaluation' : 'deployment',
                record.remoteId,
                signal,
              )
              record.observation.aggregate = aggregate
              const terminalDetail =
                (evaluation && ['completed', 'failed', 'cancelled', 'canceled'].includes(record.phase)) ||
                (serving && ['deleted', 'expired', 'stopped'].includes(record.phase))
              if (
                !terminalDetail &&
                (op !== 'stop-deployment' ||
                  ['deleted', 'expired', 'stopped'].includes(String(aggregate.state)))
              )
                record.phase = String(aggregate.state)
            } catch {
              record.observation.aggregateState = 'unavailable'
            }
            if (evaluation && ['completed', 'failed', 'cancelled', 'canceled'].includes(priorPhase))
              record.phase = priorPhase
          }
        }
      } catch (error) {
        record.lastError = cleanError(error)
      }
      this.save(record)
      if (done(record.phase) && record.wakeBinding && this.wakes && record.notification === 'none') {
        try {
          const locale = assistLocale(record.locale)
          const receipt = await enqueueCard(this.wakes, runCard(record, false), {
            target: { bindingId: record.wakeBinding },
            idempotencyKey: `${record.id}:terminal`,
            event: {
              name: 'posttrain.cloud.terminal',
              summary:
                locale === 'zh-CN'
                  ? `${labels[record.input.operation]}状态已更新，请读取本会话记录并刷新右侧工作台。`
                  : `Status updated for ${record.input.operation}. Check this conversation’s record and refresh the workbench.`,
              data: { locale, runId: record.id },
            },
          })
          record.notification = receipt.state
          this.save(record)
        } catch {
          /* Retry the original notification, never the remote operation. */
        }
      }
      return record
    })
  }
  async cancel(scope: string, id: string, expectedDigest: string, signal: AbortSignal) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (isRetiredCloudOperation(record.input.operation)) throw new Error('CLOUD_OPERATION_RETIRED')
      if (record.digest !== expectedDigest) throw new Error('CLOUD_SPEC_CHANGED')
      if (record.input.operation !== 'evaluation' || !record.remoteId)
        throw new Error('CLOUD_CANCELLATION_NOT_SUPPORTED')
      if (done(record.phase) || record.cancellation === 'requested' || record.cancellation === 'confirmed')
        return record
      if (record.cancellation === 'unknown') throw new Error('CANCELLATION_RECONCILIATION_REQUIRED')
      await this.membership(
        uuid(record.input.projectId),
        signal,
        ['artifact-download', 'artifact-sign'].includes(record.input.operation),
      )
      const target = { projectId: uuid(record.input.projectId), cloudJobId: record.remoteId }
      record.cancellation = 'dispatching'
      this.save(record)
      try {
        await this.client.cancelEvaluation(target, { signal })
        record.cancellation = 'requested'
      } catch (error) {
        record.cancellation = 'unknown'
        record.lastError = cleanError(error)
      }
      this.save(record)
      return record
    })
  }
  async recover() {
    for (const record of this.list()) {
      if (isRetiredCloudOperation(record.input.operation)) continue
      if (record.phase === 'submitting') {
        record.phase = 'unknown'
        record.lastError = 'INTERRUPTED_CLOUD_OPERATION'
        this.save(record)
      }
      if (record.cancellation === 'dispatching') {
        record.cancellation = 'unknown'
        record.lastError = 'CANCELLATION_RECONCILIATION_REQUIRED'
        this.save(record)
      }
    }
  }
  async tick() {
    if (!this.canObserve()) return
    for (const record of this.list()) {
      if (isRetiredCloudOperation(record.input.operation)) continue
      if (this.stopped || this.signal.aborted || !this.canObserve()) break
      if (
        record.observationPath &&
        (!done(record.phase) ||
          archivePending(record.observation) ||
          (record.input.operation === 'deployment' && record.phase === 'ready') ||
          (['stop-deployment', 'lease-release'].includes(record.input.operation) &&
            !releaseConfirmed(record.observation)) ||
          (record.notification === 'none' && record.wakeBinding) ||
          (record.observation?.aggregate as { reason?: { retryAction?: string } } | undefined)?.reason
            ?.retryAction === 'poll') &&
        record.phase !== 'prepared' &&
        (record.input.operation === 'stop-deployment' || !['unknown', 'rejected'].includes(record.phase)) &&
        (!record.observedAt || Date.now() - Date.parse(record.observedAt) >= pollDelay(record.observation, 5))
      )
        await this.observe(record.scope, record.id, this.signal).catch(() => {})
    }
  }
  start() {
    const loop = async () => {
      if (this.stopped || this.signal.aborted) return
      this.cycle = this.tick()
      await this.cycle.catch(() => {})
      if (!this.stopped && !this.signal.aborted)
        this.timer = setTimeout(() => {
          void loop()
        }, 2500)
    }
    void loop()
  }
  async stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.controller.abort()
    await this.cycle?.catch(() => {})
    await Promise.allSettled([...this.pending])
  }
}
