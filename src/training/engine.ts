import { isThinkingPolicy, incompatiblePolicy } from '../contracts/thinking-policy.js'
import { apiClient, type PosttrainClient } from '../api/client.js'
import { recipeCatalog } from '../contracts/recipe-catalog.js'
import { assistLocale, type AssistLocale } from '../assist/locale.js'
import { runCard, enqueueCard } from '../task-navigation.js'
import { hasPlacement, validatePlacement, placementBody } from '../contracts/placement.js'
import { readBatch, type RecipeProgress } from '../queries/read-batch.js'
import { publicEvidence } from '../contracts/evidence.js'
import { mergeTrainingObservation } from './live-observation.js'
import { trainingLogs } from '../queries/telemetry.js'
import { randomUUID } from 'node:crypto'
import type { OwnedStore, BoundWakes } from '@agnes/extension-api'
import { recipeMatchesAxes } from '../contracts/training-requirements.js'
import { validateTrainingOptions } from '../contracts/training-options.js'
import { object } from '../contracts/queries.js'
import {
  trainingTerminal as terminal,
  artifactPage,
  digest,
  jobObservation,
  now,
  trainingResult,
  type RunRecord,
  type TrainingRecord,
  type TrainingSpec,
  type UploadRecord,
  type UploadSpec,
} from './contracts.js'
import { isRequestError, type RequestApi } from './http.js'
import { workloadObservation } from './observations.js'
import { observeUpload } from './upload.js'

const storeKey = (id: string) => `execution:${id}`
const encode = (value: unknown) => JSON.parse(JSON.stringify(value))
const errorCode = (error: unknown) =>
  error &&
  typeof error === 'object' &&
  'code' in error &&
  typeof error.code === 'string' &&
  /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(error.code)
    ? error.code
    : error instanceof Error && /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(error.message)
      ? error.message
      : 'INTEGRATION_FAILURE'
export class TrainingEngine {
  private active = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  private cycle: Promise<void> | undefined
  private tasks = new Set<Promise<unknown>>()
  private controller = new AbortController()
  readonly client: PosttrainClient
  readonly api: RequestApi
  private signal: AbortSignal
  constructor(
    readonly store: OwnedStore,
    api: RequestApi,
    signal: AbortSignal,
    private assertCurrent: () => void = () => {},
    private wakes?: BoundWakes,
    private canObserve: () => boolean = () => true,
  ) {
    this.signal = AbortSignal.any([signal, this.controller.signal])
    this.api = (path, init = {}) =>
      api(path, { ...init, signal: AbortSignal.any([this.signal, ...(init.signal ? [init.signal] : [])]) })
    this.client = apiClient(this.api)
  }
  get(scope: string, id: string): RunRecord {
    const record = this.store.get(storeKey(id)) as unknown as RunRecord | undefined
    if (!record || record.scope !== scope) throw new Error('EXECUTION_NOT_FOUND')
    return structuredClone(record)
  }
  list(scope?: string) {
    const records: RunRecord[] = []
    let cursor: string | undefined
    do {
      const page = this.store.scan({ prefix: 'execution:', limit: 128, ...(cursor ? { cursor } : {}) })
      for (const row of page.rows) {
        const record = row.value as unknown as RunRecord
        if (!scope || record.scope === scope) records.push(structuredClone(record))
      }
      cursor = page.nextCursor
    } while (cursor)
    return records
  }
  save(record: RunRecord) {
    this.assertCurrent()
    this.signal.throwIfAborted()
    this.store.transaction(() => {
      const previous = this.store.get(storeKey(record.id)) as unknown as RunRecord | undefined
      if (previous && previous.revision !== record.revision) throw new Error('EXECUTION_REVISION_CONFLICT')
      record.revision++
      record.updatedAt = now()
      this.store.set(storeKey(record.id), encode(record))
    })
  }
  prepare(
    scope: string,
    spec: TrainingSpec,
    wakeBinding: string | null,
    locale?: AssistLocale,
  ): TrainingRecord {
    return this.store.transaction(() => {
      const specHash = digest(spec)
      const existing = this.list(scope).find(
        (record) => record.kind === 'training' && record.digest === specHash,
      )
      if (existing) return existing as TrainingRecord
      const record: TrainingRecord = {
        id: randomUUID(),
        kind: 'training',
        scope,
        revision: 0,
        digest: specHash,
        spec,
        createdAt: now(),
        updatedAt: now(),
        phase: 'prepared',
        lastError: null,
        remoteId: null,
        remoteState: null,
        observedAt: null,
        observation: null,
        artifacts: [],
        artifactsState: 'pending',
        result: null,
        cancellation: 'none',
        resourceClosure: 'not-requested',
        observer: 'paused',
        ...(locale ? { locale } : {}),
        wakeBinding,
        notification: 'none',
      }
      this.save(record)
      return record
    })
  }
  prepareUpload(scope: string, spec: UploadSpec): UploadRecord {
    return this.store.transaction(() => {
      const fingerprint = digest(spec)
      const existing = this.list(scope).find(
        (record) => record.kind === 'upload' && record.digest === fingerprint,
      )
      if (existing) return existing as UploadRecord
      const record: UploadRecord = {
        id: randomUUID(),
        kind: 'upload',
        scope,
        revision: 0,
        digest: fingerprint,
        spec,
        createdAt: now(),
        updatedAt: now(),
        phase: 'prepared',
        lastError: null,
        wakeBinding: null,
        notification: 'none',
        remoteId: null,
        transferredBytes: 0,
        dataset: null,
        strategy: null,
      }
      this.save(record)
      return record
    })
  }
  private async membership(projectId: string, signal: AbortSignal) {
    const projects = object(await this.client.projects.list({}, signal))
    if (!Array.isArray(projects.items)) throw new Error('UPSTREAM_CONTRACT_MISMATCH')
    const project = projects.items.map(object).find((row) => row.projectId === projectId)
    if (!project || !['owner', 'admin', 'editor'].includes(String(project.role)))
      throw new Error('PROJECT_EDIT_PERMISSION_REQUIRED')
  }
  async validate(spec: TrainingSpec, signal: AbortSignal, progress?: RecipeProgress) {
    if (spec.thinkingPolicy !== undefined && !isThinkingPolicy(spec.thinkingPolicy))
      throw Error('INVALID_THINKING_POLICY')
    if (incompatiblePolicy(spec.thinkingPolicy, spec.recipeId, spec.trainingObjective))
      throw Error('THINKING_POLICY_UNSUPPORTED_FOR_RECIPE')
    await this.membership(spec.projectId, signal)
    if (hasPlacement(spec)) {
      const catalog = object(await this.client.compute.resources({ projectId: spec.projectId }, signal))
      if (!Array.isArray(catalog.items)) throw Error('UPSTREAM_CONTRACT_MISMATCH')
      validatePlacement(spec, catalog.items.map(object))
    }
    const [datasetResult, inputResult, modelResult, recipeResult] = await readBatch(
      [
        {
          name: 'list_datasets',
          read: () =>
            this.client.datasets.list({ projectId: spec.projectId, page: spec.datasetPage }, signal),
        },
        {
          name: 'read_training_inputs',
          read: () =>
            this.client.training.inputs(
              { projectId: spec.projectId, recipe_id: spec.recipeId ?? undefined },
              signal,
            ),
        },
        {
          name: 'list_project_models',
          read: () => this.client.models.list({ projectId: spec.projectId, page: spec.modelPage }, signal),
        },
        {
          name: 'list_training_recipes',
          read: () =>
            spec.recipeId || (spec.trainingOptions && Object.keys(spec.trainingOptions).length)
              ? this.client.training.recipes({ projectId: spec.projectId }, signal)
              : Promise.resolve(undefined),
        },
      ],
      signal,
      progress,
    )
    signal.throwIfAborted()
    this.assertCurrent()
    const datasets = object(datasetResult)
    if (!Array.isArray(datasets.items)) throw new Error('UPSTREAM_CONTRACT_MISMATCH')
    const dataset = datasets.items.map(object).find((item) => item.id === spec.datasetId)
    if (dataset?.state !== 'ready' || dataset.can_train !== true) throw new Error('DATASET_NOT_TRAINABLE')
    const inputs = object(inputResult)
    if (!Array.isArray(inputs.datasets) || !inputs.datasets.includes(spec.datasetId))
      throw new Error('DATASET_NOT_TRAINABLE')
    if (!Array.isArray(inputs.models) || !inputs.models.includes(spec.modelId))
      throw new Error('MODEL_NOT_AVAILABLE_IN_PROJECT')
    const models = object(modelResult)
    if (
      !Array.isArray(models.items) ||
      !models.items
        .map(object)
        .some(
          (item) =>
            item.id === spec.modelId &&
            typeof item.ready_at === 'string' &&
            Number.isFinite(Date.parse(item.ready_at)),
        )
    )
      throw new Error('MODEL_NOT_READY')
    if (spec.recipeId || (spec.trainingOptions && Object.keys(spec.trainingOptions).length)) {
      if (!spec.recipeId || !/^[a-zA-Z0-9_.@/-]{1,128}$/.test(spec.recipeId))
        throw new Error('TRAINING_RECIPE_REQUIRED')
      const recipe = recipeCatalog(object(recipeResult)).find(
        (row) => row.available && row.recipeId === spec.recipeId,
      )
      if (!recipe) throw Error('TRAINING_RECIPE_NOT_AVAILABLE')
      if (incompatiblePolicy(spec.thinkingPolicy, spec.recipeId, recipe.trainingObjective))
        throw Error('THINKING_POLICY_UNSUPPORTED_FOR_RECIPE')
      if (!recipeMatchesAxes(recipe, spec)) throw Error('TRAINING_RECIPE_AXES_MISMATCH')
      if (recipe.datasetFormat && dataset.format !== recipe.datasetFormat)
        throw Error('TRAINING_DATASET_FORMAT_MISMATCH')
      const options = recipe.options && typeof recipe.options === 'object' ? object(recipe.options) : {}
      validateTrainingOptions(spec.trainingOptions ?? {}, options)
    }
  }
  async exclusive<T>(id: string, work: () => Promise<T>): Promise<T> {
    if (this.active.has(id)) throw new Error('EXECUTION_BUSY')
    this.assertCurrent()
    this.signal.throwIfAborted()
    this.active.add(id)
    const task = work()
    this.tasks.add(task)
    try {
      return await task
    } finally {
      this.active.delete(id)
      this.tasks.delete(task)
    }
  }
  async submit(
    scope: string,
    id: string,
    specDigest: string,
    signal: AbortSignal,
    reconcile = false,
    beforeCloudDispatch?: () => void,
    progress?: RecipeProgress,
  ) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (record.kind !== 'training' || record.digest !== specDigest) throw new Error('TRAINING_SPEC_CHANGED')
      if (record.remoteId) return record
      if (record.phase === 'unknown' && !reconcile) throw new Error('RECONCILE_SAME_IDEMPOTENCY_KEY_REQUIRED')
      if (!['prepared', 'unknown', 'rejected'].includes(record.phase))
        throw new Error('TRAINING_STATE_REFUSED')
      const wasUnknown = record.phase === 'unknown'
      await this.validate(record.spec, signal, progress)
      signal.throwIfAborted()
      this.assertCurrent()
      record.phase = 'submitting'
      record.lastError = null
      record.errorEvidence = null
      record.resourceClosure = 'platform-managed-unconfirmed'
      this.save(record)
      // Intent is durable BEFORE dispatch. The remote idempotency key is the stable local run id.
      let dispatched = false
      try {
        signal.throwIfAborted()
        this.assertCurrent()
        beforeCloudDispatch?.()
        dispatched = true
        const receipt = jobObservation(
          await this.client.submitTraining(
            { projectId: record.spec.projectId },
            {
              key: record.id,
              body: {
                ...placementBody(record.spec),
                dataset_version_id: record.spec.datasetId,
                model_version_id: record.spec.modelId,
                ...(record.spec.recipeId ? { recipe_id: record.spec.recipeId } : {}),
                ...(record.spec.thinkingPolicy && record.spec.thinkingPolicy !== 'inherit'
                  ? { thinkingPolicy: record.spec.thinkingPolicy }
                  : {}),
                ...(record.spec.trainingOptions && Object.keys(record.spec.trainingOptions).length
                  ? { training_options: record.spec.trainingOptions }
                  : {}),
              },
              signal,
            },
          ),
        )
        record.remoteId = receipt.id
        record.remoteState = receipt.state
        record.observation = receipt
        record.observedAt = now()
        record.phase = receipt.state
        record.resourceClosure = 'platform-managed-unconfirmed'
        record.observer = 'active'
        this.save(record)
      } catch (error) {
        record.phase =
          wasUnknown || (dispatched && (!isRequestError(error) || error.outcome === 'unknown'))
            ? 'unknown'
            : 'rejected'
        record.lastError = errorCode(error)
        record.errorEvidence = isRequestError(error)
          ? publicEvidence({ code: error.code, upstreamHttpStatus: error.status, ...(error.evidence ?? {}) })
          : null
        this.save(record)
      }
      return record
    })
  }
  async cancel(scope: string, id: string, expectedDigest: string, signal: AbortSignal) {
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (record.kind !== 'training' || record.digest !== expectedDigest || !record.remoteId)
        throw new Error('TRAINING_STATE_REFUSED')
      if (terminal.has(record.phase) || record.cancellation === 'requested') return record
      if (record.cancellation === 'unknown') throw new Error('CANCELLATION_RECONCILIATION_REQUIRED')
      await this.membership(record.spec.projectId, signal)
      record.cancellation = 'dispatching'
      this.save(record)
      try {
        await this.client.cancelTraining(
          { projectId: record.spec.projectId, jobId: record.remoteId },
          { signal },
        )
        record.cancellation = 'requested'
        record.lastError = null // Accepted is not cancelled.
      } catch (error) {
        record.cancellation = 'unknown'
        record.lastError = errorCode(error)
      }
      this.save(record)
      return record
    })
  }
  async observe(scope: string, id: string, signal: AbortSignal) {
    if (this.active.has(id)) return this.get(scope, id)
    return this.exclusive(id, async () => {
      const record = this.get(scope, id)
      if (record.kind !== 'training' || !record.remoteId) return record
      try {
        let aggregate: Record<string, unknown> | undefined
        try {
          aggregate = await workloadObservation(
            this.api,
            record.spec.projectId,
            'training',
            record.remoteId,
            signal,
          )
        } catch (error) {
          if (error instanceof Error && error.message === 'UPSTREAM_JOB_MISMATCH') throw error
        }
        let observation: ReturnType<typeof jobObservation>
        try {
          observation = jobObservation(
            await this.client.training.observations(
              { projectId: record.spec.projectId, jobId: record.remoteId },
              signal,
            ),
          )
        } catch (error) {
          if (!aggregate) throw error
          observation = jobObservation({
            id: record.remoteId,
            state: aggregate.state,
            phase: aggregate.phase,
            stages: aggregate.stages,
            observed_at: aggregate.observedAt,
          })
        }
        if (observation.id !== record.remoteId) throw new Error('UPSTREAM_JOB_MISMATCH')
        const previous = record.observation
        let logs: ReturnType<typeof trainingLogs> | undefined
        if (!aggregate?.terminal || !observation.trainer_summary) {
          try {
            logs = trainingLogs(
              object(
                await this.client.training.logs(
                  {
                    projectId: record.spec.projectId,
                    jobId: record.remoteId,
                    round_id: observation.round_id ?? undefined,
                  },
                  signal,
                ),
              ),
              { jobId: record.remoteId, ...(observation.round_id ? { round_id: observation.round_id } : {}) },
            )
          } catch {
            signal.throwIfAborted()
          }
        }
        observation = mergeTrainingObservation(
          previous,
          { ...observation, aggregateCurrent: true, ...(aggregate ? { aggregate } : {}) },
          logs,
        ) as typeof observation
        record.observation = observation
        record.remoteState = observation.state
        record.phase = observation.state
        record.observedAt = now()
        record.observer = 'active'
        record.lastError = null
        if (aggregate) {
          record.observation.aggregate = aggregate
          record.remoteState = String(aggregate.state)
          record.phase = record.remoteState
          if (Array.isArray(aggregate.stages)) record.observation.stages = aggregate.stages
          const progress = aggregate.progress as Record<string, unknown> | undefined
          if (progress?.unit === 'steps')
            record.observation.progress = {
              ...((record.observation.progress ?? {}) as object),
              global_step:
                (record.observation.progress as Record<string, unknown>)?.global_step ?? progress.completed,
              total_steps:
                (record.observation.progress as Record<string, unknown>)?.total_steps ?? progress.total,
              percent: (record.observation.progress as Record<string, unknown>)?.percent ?? progress.percent,
              as_of: progress.observedAt,
            }
          if (typeof aggregate.pollAfterSeconds === 'number')
            record.observation.poll_after_seconds = aggregate.pollAfterSeconds
        } else record.observation.aggregateState = 'unavailable'
        if (observation.gpu?.state === 'released') record.resourceClosure = 'release-observed'
        else if (
          observation.gpu &&
          ['allocated', 'allocating', 'releasing'].includes(String(observation.gpu.state))
        )
          record.resourceClosure = 'platform-managed-unconfirmed'
        if (['cancelled', 'canceled'].includes(record.phase)) record.cancellation = 'confirmed'
        else if (record.cancellation === 'unknown') record.lastError = 'CANCELLATION_UNCONFIRMED'
        if (record.phase === 'succeeded') {
          try {
            const job = { projectId: record.spec.projectId, jobId: record.remoteId }
            const artifacts = artifactPage(await this.client.training.artifacts({ ...job, page: 1 }, signal))
            record.artifacts = artifacts.items
            record.result = {
              ...trainingResult(await this.client.training.results(job, signal)),
              artifactNextPage: artifacts.next_page,
              artifactTruncated: artifacts.truncated,
            }
            if ('jobId' in record.result && record.result.jobId !== record.remoteId)
              throw new Error('UPSTREAM_JOB_MISMATCH')
            record.artifactsState = record.artifacts.length ? 'ready' : 'pending'
          } catch (error) {
            record.artifactsState = 'unavailable'
            record.lastError = errorCode(error)
          }
        }
      } catch (error) {
        record.observer = 'paused'
        record.lastError = errorCode(error)
      }
      this.save(record)
      if (terminal.has(record.phase)) await this.notify(record)
      return record
    })
  }
  private async notify(record: TrainingRecord) {
    if (
      !record.wakeBinding ||
      !this.wakes ||
      ['queued', 'delivered', 'refused'].includes(record.notification)
    )
      return
    record.notification = 'pending'
    this.save(record)
    try {
      const locale = assistLocale(record.locale)
      const receipt = await enqueueCard(this.wakes, runCard(record, false), {
        target: { bindingId: record.wakeBinding },
        idempotencyKey: `${record.id}:terminal`,
        event: {
          name: 'posttrain.training.terminal',
          summary:
            locale === 'zh-CN'
              ? `训练 ${record.id} 的平台状态为 ${record.remoteState}。请读取实际记录并更新右侧工作台；产物状态 ${record.artifactsState}，${record.resourceClosure === 'release-observed' ? '已观测到显卡释放，费用结算未确认' : '平台托管资源收尾仍待核对'}。`
              : `Training ${record.id}: ${record.remoteState}. Check the record and refresh the workbench. Artifacts: ${record.artifactsState}. ${record.resourceClosure === 'release-observed' ? 'GPU release observed, billing unconfirmed.' : 'Resource release unconfirmed.'}`,
          data: {
            locale,
            runId: record.id,
            state: record.remoteState,
            artifactsState: record.artifactsState,
          },
        },
      })
      record.notification = receipt.state
      this.save(record)
    } catch {
      /* Persisted outbox is retried with the same key, never by repeating a training submission. */
    }
  }
  async recover() {
    for (const record of this.list()) {
      if (record.kind === 'training' && record.phase === 'submitting') {
        record.phase = 'unknown'
        record.lastError = 'INTERRUPTED_SUBMISSION'
        this.save(record)
      }
      if (record.kind === 'training' && record.cancellation === 'dispatching') {
        record.cancellation = 'unknown'
        record.lastError = 'CANCELLATION_UNCONFIRMED'
        this.save(record)
      }
      if (record.kind === 'upload' && ['uploading', 'submitting'].includes(record.phase)) {
        record.phase = record.strategy === 'direct' && !record.remoteId ? 'unknown' : 'paused'
        record.lastError = 'UPLOAD_RESUME_REQUIRES_APPROVAL'
        this.save(record)
      }
    }
  }
  async tick() {
    if (!this.canObserve()) return
    for (const record of this.list()) {
      if (this.signal.aborted || this.stopped || !this.canObserve()) break
      if (
        record.kind === 'training' &&
        record.remoteId &&
        (!terminal.has(record.phase) ||
          (record.phase === 'succeeded' && record.artifactsState !== 'ready') ||
          (record.observation?.aggregate as { reason?: { retryAction?: string } } | undefined)?.reason
            ?.retryAction === 'poll')
      ) {
        const seconds = Number(record.observation?.poll_after_seconds ?? 5)
        if (
          !record.observedAt ||
          Date.now() - Date.parse(record.observedAt) >= Math.max(2, seconds) * 1000 ||
          record.observer === 'paused'
        )
          await this.observe(record.scope, record.id, this.signal).catch(() => {})
      } else if (
        record.kind === 'training' &&
        terminal.has(record.phase) &&
        ['none', 'pending'].includes(record.notification)
      )
        await this.notify(record).catch(() => {})
      else if (
        record.kind === 'upload' &&
        record.remoteId &&
        record.phase === 'verifying' &&
        !this.active.has(record.id)
      )
        await this.exclusive(record.id, () => observeUpload(this, record, this.signal)).catch(() => {})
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
    this.controller.abort(new Error('TRAINWORKER_STOPPED'))
    await this.cycle?.catch(() => {})
    await Promise.allSettled([...this.tasks])
    return { state: 'settled' as const }
  }
}
