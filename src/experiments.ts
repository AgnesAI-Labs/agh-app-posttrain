import { apiClient } from './api/client.js'
const serviceData = (value: unknown) => JSON.parse(JSON.stringify(value)) as Parameters<OwnedStore['set']>[1]
import { required } from './contracts/required.js'
import { Type } from '@sinclair/typebox'
import { defineOperation } from './operations/context.js'
import { keyFor } from './planning/state.js'
import { createHash } from 'node:crypto'
import type { ServiceDef, OwnedStore } from '@agnes/extension-api'
import { requireConsole } from './operations/console.js'
import { UUID } from './contracts/queries.js'
import { digest, uuid } from './training/contracts.js'
import type { RequestApi } from './training/http.js'
import { createCaseCollector } from './experiments/cases.js'
import { compareEvaluations } from './experiments/comparison.js'
export { compareEvaluations } from './experiments/comparison.js'
type Row = Record<string, unknown> & {
  id?: string
  experimentId?: string
  cursor?: string
  caseFilter?: string
  caseSearch?: string
  projectId: string
  title?: string
  revision?: number
  decisions?: {
    roundIndex: number
    decision: unknown
    evidence: unknown
    note: unknown
    recordedAt: string
  }[]
  rounds?: import('@sinclair/typebox').Static<typeof saveSchema>['rounds']
  workspaceId?: string
  roundIndex?: number
  state?: string
  platform?: { model_version_id?: string }
  version_id?: string
  baselineJobId?: string
  candidateJobId?: string
  offset?: number
}
const id = Type.String({ pattern: '^[a-fA-F0-9-]{36}$' }),
  label = Type.String({ minLength: 1, maxLength: 160 })
function requireProjectId(value: unknown) {
  if (typeof value !== 'string' || !UUID.test(value) || value === '00000000-0000-0000-0000-000000000000') {
    throw Error('PROJECT_ID_REQUIRED')
  }
}
const key = (scope: string) => 'experiment:' + createHash('sha256').update(scope).digest('hex') + ':'
// The store cursor is a scoped key. Expose only the UUID suffix and always rebuild the prefix here.
function experimentPage(store: OwnedStore, scope: string, projectId: string, cursor?: string) {
  const prefix = key(scope)
  const page = store.scan({ prefix, limit: 32, ...(cursor ? { cursor: prefix + cursor } : {}) })
  const items = page.rows.flatMap(({ value }) => {
    const row = value as Row
    if (row.projectId !== projectId) return []
    const { id, title, revision, decision, updatedAt } = row
    return [{ id, title, revision, decision, updatedAt, roundCount: row.rounds?.length ?? 0 }]
  })
  return { items, nextCursor: page.nextCursor?.slice(prefix.length) ?? null }
}
type Round = NonNullable<Row['rounds']>[number]
function sameRound(a?: Round, b?: Round) {
  return (
    !!a &&
    !!b &&
    a.trainingJobId === b.trainingJobId &&
    a.inputModelId === b.inputModelId &&
    a.outputModelId === b.outputModelId &&
    a.baselineJobId === b.baselineJobId &&
    a.candidateJobId === b.candidateJobId &&
    a.datasetVersionId === b.datasetVersionId &&
    a.recipeId === b.recipeId
  )
}
type ExperimentRuntime = () => Promise<{
  auth?: { status(): { epoch?: string | null } }
  training?: Pick<import('./training/engine.js').TrainingEngine, 'list'>
  cloud: { api: RequestApi } & Pick<import('./cloud/engine.js').CloudEngine, 'list'>
}>
type ExperimentContext = { store: OwnedStore; scope: string; signal: AbortSignal; operationId?: string }
export function createExperimentAccess(runtime: ExperimentRuntime) {
  const collect = createCaseCollector()
  return {
    async read(x: Row, c: ExperimentContext) {
      requireProjectId(x.projectId)
      if (!!x.baselineJobId !== !!x.candidateJobId) throw Error('EVALUATION_PAIR_REQUIRED')
      const r = await runtime()
      if (x.baselineJobId && x.candidateJobId)
        return compareEvaluations(
          r.cloud.api,
          x.projectId,
          x.baselineJobId,
          x.candidateJobId,
          c.signal,
          r.cloud.list(c.scope),
          x.offset ?? 0,
          collect(c.scope, r.auth?.status().epoch ?? 'test', r.cloud.api, c.signal),
          x,
        )
      if (x.experimentId) {
        const detail = c.store.get(key(c.scope) + x.experimentId) as Row | undefined
        return { items: detail?.projectId === x.projectId ? [detail] : [] }
      }
      return experimentPage(c.store, c.scope, x.projectId, x.cursor)
    },
    async save(x: Row, c: ExperimentContext) {
      requireProjectId(x.projectId)
      if (!c.operationId) throw Error('EXPERIMENT_OPERATION_REQUIRED')
      const rt = await runtime(),
        id = x.experimentId ?? c.operationId,
        storageKey = key(c.scope) + id,
        prior = required(c.store, 'STORE_UNAVAILABLE').get(storageKey) as Row | undefined,
        inputDigest = digest(
          Object.fromEntries(
            Object.entries(x).filter(([field]) => !['workspaceId', 'operationId'].includes(field)),
          ),
        )
      if (prior && prior.lastOperationId === c.operationId) {
        if (prior.lastInputDigest && prior.lastInputDigest !== inputDigest)
          throw Error('EXPERIMENT_OPERATION_CHANGED')
        return prior
      }
      if ((prior?.revision ?? 0) !== x.expectedRevision || (prior && prior.projectId !== x.projectId))
        throw Error('EXPERIMENT_REVISION_CONFLICT')
      const rounds = x.rounds ?? prior?.rounds ?? [],
        validated = [],
        ownedTraining = rt.training?.list(c.scope) ?? []
      const client = apiClient(rt.cloud.api)
      for (const round of rounds) {
        const ids = { projectId: x.projectId, jobId: round.trainingJobId }
        const job: {
          id: string
          state: string
          projectId?: string
          model_version_id?: string
          dataset_version_id?: string
        } = await client.training.get(ids, c.signal)
        if (job.id !== round.trainingJobId || (job.projectId && job.projectId !== x.projectId))
          throw Error('UPSTREAM_JOB_MISMATCH')
        const result: {
          version_id?: string
          jobId?: string
          schema?: string
          status?: string
          platform?: { model_version_id?: string }
        } | null = ['succeeded', 'completed'].includes(job.state ?? '')
          ? await client.training.results(ids, c.signal)
          : null
        if (result?.jobId && result.jobId !== round.trainingJobId) throw Error('UPSTREAM_JOB_MISMATCH')
        const outputId =
          result?.version_id ??
          (result?.schema === 'agh-eval.training-result/v1' && result.status === 'succeeded'
            ? result.platform?.model_version_id
            : undefined)
        if (round.outputModelId && outputId !== round.outputModelId) throw Error('EXPERIMENT_MODEL_MISMATCH')
        if (job.model_version_id && job.model_version_id !== round.inputModelId)
          throw Error('EXPERIMENT_MODEL_MISMATCH')
        if (
          round.datasetVersionId &&
          job.dataset_version_id &&
          job.dataset_version_id !== round.datasetVersionId
        )
          throw Error('EXPERIMENT_DATASET_MISMATCH')
        const owned = ownedTraining.find(
          (r): r is import('./training/contracts.js').TrainingRecord =>
            r.remoteId === round.trainingJobId && r.kind === 'training',
        )
        if (
          owned &&
          (owned.spec.projectId !== x.projectId ||
            owned.spec.modelId !== round.inputModelId ||
            (round.datasetVersionId && owned.spec.datasetId !== round.datasetVersionId) ||
            (round.recipeId && owned.spec.recipeId !== round.recipeId))
        )
          throw Error('EXPERIMENT_TRAINING_INPUT_MISMATCH')
        validated.push({
          ...round,
          ...(owned
            ? {
                datasetVersionId: owned.spec.datasetId,
                ...(owned.spec.recipeId ? { recipeId: owned.spec.recipeId } : {}),
              }
            : {}),
          ...(outputId ? { outputModelId: uuid(outputId) } : {}),
          status: job.state,
          lineageVerified: !!owned,
        })
      }
      const decidedIndex = prior?.decisions?.at(-1)?.roundIndex
      const keep =
        x.decision === undefined &&
        decidedIndex !== undefined &&
        prior?.decision !== 'undecided' &&
        sameRound(prior?.rounds?.[decidedIndex], validated[decidedIndex])
      let evidence: unknown = keep ? prior?.evidence : null
      if (x.decision && x.decision !== 'undecided') {
        const round = validated[x.roundIndex ?? validated.length - 1]
        if (!round) throw Error('EXPERIMENT_ROUND_REQUIRED')
        if (!round.baselineJobId || !round.candidateJobId || !round.outputModelId)
          throw Error('EXPERIMENT_EVALUATIONS_REQUIRED')
        if (!round.lineageVerified) throw Error('EXPERIMENT_TRAINING_INPUT_EVIDENCE_REQUIRED')
        const owned = rt.cloud
          .list(c.scope)
          .filter((r) => r.input?.projectId === x.projectId && r.input.operation === 'evaluation')
        if (
          owned.find((r) => r.remoteId === round.baselineJobId)?.modelVersionId !== round.inputModelId ||
          owned.find((r) => r.remoteId === round.candidateJobId)?.modelVersionId !== round.outputModelId
        )
          throw Error('EXPERIMENT_MODEL_EVIDENCE_REQUIRED')
        const result = await compareEvaluations(
          rt.cloud.api,
          x.projectId,
          round.baselineJobId,
          round.candidateJobId,
          c.signal,
          rt.cloud.list(c.scope),
          0,
          collect(c.scope, rt.auth?.status().epoch ?? 'test', rt.cloud.api, c.signal),
        )
        if (!result.comparable || !('statistics' in result) || result.statistics.unscored)
          throw Error('EXPERIMENT_NOT_COMPARABLE')
        evidence = {
          benchmarkVersionId: result.benchmarkVersionId,
          snapshotDigest: result.snapshotDigest,
          caseCount: result.caseCount,
          baselineJobId: round.baselineJobId,
          candidateJobId: round.candidateJobId,
          checkedAt: new Date().toISOString(),
        }
      }
      const decisions = [...(prior?.decisions ?? [])]
      if (x.decision && x.decision !== 'undecided')
        decisions.push({
          roundIndex: x.roundIndex ?? validated.length - 1,
          decision: x.decision,
          evidence,
          note: x.note ?? '',
          recordedAt: new Date().toISOString(),
        })
      const row = {
        decisions,
        id,
        projectId: x.projectId,
        title: x.title,
        revision: (prior?.revision ?? 0) + 1,
        rounds: validated,
        decision: x.decision ?? (keep ? prior?.decision : 'undecided'),
        note: x.note ?? prior?.note ?? '',
        evidence: evidence ?? null,
        lastOperationId: c.operationId,
        lastInputDigest: inputDigest,
        updatedAt: new Date().toISOString(),
      }
      if (Buffer.byteLength(JSON.stringify(row)) > 60000) throw Error('EXPERIMENT_STORAGE_LIMIT')
      return required(c.store, 'STORE_UNAVAILABLE').transaction(() => {
        const current = required(c.store, 'STORE_UNAVAILABLE').get(storageKey) as Row | undefined
        if (current && current.lastOperationId === c.operationId) {
          if (current.lastInputDigest && current.lastInputDigest !== inputDigest)
            throw Error('EXPERIMENT_OPERATION_CHANGED')
          return current
        }
        if ((current?.revision ?? 0) !== x.expectedRevision) throw Error('EXPERIMENT_REVISION_CONFLICT')
        required(c.store, 'STORE_UNAVAILABLE').set(storageKey, serviceData(row))
        return row
      })
    },
  }
}
const readSchema = Type.Object(
  {
    projectId: id,
    experimentId: Type.Optional(id),
    cursor: Type.Optional(id),
    baselineJobId: Type.Optional(id),
    candidateJobId: Type.Optional(id),
    caseFilter: Type.Optional(
      Type.Union(['all', 'improved', 'regressed', 'unchanged', 'unscored'].map((v) => Type.Literal(v))),
    ),
    caseSearch: Type.Optional(Type.String({ maxLength: 160 })),
    offset: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
)
const roundSchema = Type.Object(
  {
    inputModelId: id,
    trainingJobId: id,
    outputModelId: Type.Optional(id),
    datasetVersionId: Type.Optional(id),
    recipeId: Type.Optional(label),
    baselineJobId: Type.Optional(id),
    candidateJobId: Type.Optional(id),
  },
  { additionalProperties: false },
)
const saveSchema = Type.Object(
  {
    projectId: id,
    title: label,
    expectedRevision: Type.Integer({ minimum: 0 }),
    experimentId: Type.Optional(id),
    rounds: Type.Optional(Type.Array(roundSchema, { maxItems: 100 })),
    decision: Type.Optional(
      Type.Union(['baseline', 'candidate', 'undecided'].map((value) => Type.Literal(value))),
    ),
    roundIndex: Type.Optional(Type.Integer({ minimum: 0, maximum: 99 })),
    note: Type.Optional(Type.String({ maxLength: 2000 })),
  },
  { additionalProperties: false },
)
const common = {
  scope: 'profile' as const,
  outputSchema: { type: 'object' },
  timeoutMs: 30000,
  maxResultBytes: 262144,
}
const workspaceSchema = (schema: typeof readSchema | typeof saveSchema) =>
  JSON.parse(
    JSON.stringify({
      ...schema,
      required: ['workspaceId', ...(schema.required ?? [])],
      properties: { workspaceId: id, ...schema.properties },
    }),
  )
export function experimentServices(runtime: ExperimentRuntime): ServiceDef[] {
  const access = createExperimentAccess(runtime)
  return [
    {
      ...common,
      name: 'posttrain.experiments.read',
      kind: 'query',
      inputSchema: workspaceSchema(readSchema),
      async handler(input, c) {
        const x = input as Row,
          space = requireConsole(c, required(x.workspaceId, 'CONSOLE_ACCESS_DENIED'))
        return serviceData(
          await access.read(x, {
            store: required(c.store, 'STORE_UNAVAILABLE'),
            scope: space.scope,
            signal: c.signal,
          }),
        )
      },
    },
    {
      ...common,
      name: 'posttrain.experiments.save',
      kind: 'effect',
      effectPolicy: {
        isDestructive: false,
        isOpenWorld: false,
        replay: 'idempotent',
        requiresApproval: 'never',
        approvalScopes: [],
      },
      inputSchema: workspaceSchema(saveSchema),
      async handler(input, c) {
        if (!c.admission) throw Error('NATIVE_ADMISSION_REQUIRED')
        const x = input as Row,
          space = requireConsole(c, required(x.workspaceId, 'CONSOLE_ACCESS_DENIED'))
        return serviceData(
          await access.save(x, {
            store: required(c.store, 'STORE_UNAVAILABLE'),
            scope: space.scope,
            signal: c.signal,
            operationId: c.admission.operationId,
          }),
        )
      },
    },
  ]
}
/** Genuine conversation context and native console admission adapt to the same scoped domain logic. */
export function experimentTools(runtime: ExperimentRuntime) {
  const access = createExperimentAccess(runtime)
  const result = (value: unknown) => ({
    structured: value,
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  })
  return [
    defineOperation({
      name: 'posttrain_experiment_read',
      description:
        'Only for a real project ID and requested records. Never invent IDs. Answer from supplied scores without tools. Read experiments in this space or compare two native evaluations with same-benchmark evidence. List pages return summaries. Pass nextCursor as cursor for the next page, or experimentId for full detail. A collecting result needs another bounded read. Statistics cover the full aligned pair. Use caseFilter and caseSearch to page through matching case IDs. No cloud writes or task creation.',
      parameters: readSchema,
      meta: {
        isReadOnly: true,
        isDestructive: false,
        isConcurrencySafe: true,
        isOpenWorld: true,
        replay: 'safe',
        requiresApproval: 'never',
      },
      async execute(input, c) {
        if (!c.store) throw Error('POSTTRAIN_STORE_UNAVAILABLE')
        return result(await access.read(input, { store: c.store, scope: keyFor(c), signal: c.signal }))
      },
    }),
    defineOperation({
      name: 'posttrain_experiment_save',
      description:
        'Save scoped experiment metadata and verified training lineage visible in the associated console. No cloud execution. Use a stable operationId for an identical replay, expectedRevision=0 for create, or read current revision before an edit with a new operationId. Omit decision to preserve it on metadata edits. Explicit undecided clears it. Decisions require complete comparable evaluations and verified input/output model evidence; otherwise keep undecided.',
      parameters: Type.Object({ ...saveSchema.properties, operationId: id }, { additionalProperties: false }),
      meta: {
        isReadOnly: false,
        isDestructive: false,
        isConcurrencySafe: false,
        isOpenWorld: true,
        replay: 'idempotent',
        requiresApproval: 'never',
      },
      async execute(input, c) {
        if (!c.store) throw Error('POSTTRAIN_STORE_UNAVAILABLE')
        return result(
          await access.save(input, {
            store: c.store,
            scope: keyFor(c),
            signal: c.signal,
            operationId: input.operationId,
          }),
        )
      },
    }),
  ]
}
