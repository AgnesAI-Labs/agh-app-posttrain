import { parseTaskTarget } from '../task-target.js'
import { consoleRecord, trainingOutputReference } from './records.js'
import type { ServiceDef } from '@agnes/extension-api'
import { readWorkbench, type WorkbenchFacts } from '../workbench.js'
import { keyFor, read as readPlan } from '../planning/state.js'
import { evalRecords } from '../eval-benchmark.js'
import type { RunRecord } from '../training/contracts.js'
import { requireConsole } from '../operations/console.js'
import { consoleActor } from '../operations/console.js'
import { pendingUi, type UiRuntime } from './actions.js'
import { workspaceState, hashValue } from '../operations/workspace.js'
import { isRetiredCloudOperation, type CloudRecord } from '../cloud/contracts.js'

/** Profile-owned store, restricted to an authenticated session read requested by the native client. */
export function workbenchReadService(
  getRuntime: () => Promise<
    Partial<Pick<UiRuntime, 'uiStore' | 'auth' | 'assist'>> & {
      training: { list(scope: string): RunRecord[] }
      cloud: { list(scope: string): CloudRecord[]; get?(scope: string, id: string): CloudRecord }
    }
  >,
  standalone = false,
): ServiceDef {
  return {
    name: standalone ? 'posttrain.console.read' : 'posttrain.workbench.read',
    scope: 'profile',
    kind: 'query',
    inputSchema: {
      type: 'object',
      required: [standalone ? 'workspaceId' : 'sessionId'],
      properties: {
        ...(standalone
          ? {
              cloudDetailOnly: { type: 'boolean' },
              target: {
                type: 'object',
                additionalProperties: false,
                required: ['kind', 'projectId', 'taskId'],
                properties: {
                  kind: { type: 'string', enum: ['deployment', 'evaluation'] },
                  projectId: { type: 'string', maxLength: 36 },
                  taskId: { type: 'string', maxLength: 36 },
                },
              },
            }
          : {}),
        runId: { type: 'string', pattern: '^[a-fA-F0-9-]{36}$' },
        workspaceId: { type: 'string', maxLength: 128 },
        sessionId: { type: 'string', minLength: 1, maxLength: 128 },
        taskId: { type: 'string', maxLength: 128 },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['state', 'revision', 'view'],
      additionalProperties: false,
      properties: {
        state: { enum: ['ready', 'empty', 'unavailable'] },
        revision: { type: 'string' },
        view: { type: ['object', 'null'] },
        controls: { type: 'object' },
      },
    },
    timeoutMs: 5000,
    maxResultBytes: 196608,
    async handler(input, context) {
      if (!context.store) throw Error('WORKBENCH_READ_UNAVAILABLE')
      const sessionId = (input as { sessionId: string }).sessionId,
        taskId = (input as { taskId?: string }).taskId
      const workspace = standalone
        ? requireConsole(context, (input as { workspaceId: string }).workspaceId)
        : undefined
      if (!standalone) {
        if (!context.sessionAccess) throw Error('WORKBENCH_READ_UNAVAILABLE')
        await context.sessionAccess.requireRead(sessionId)
      }
      context.signal.throwIfAborted()
      const stateContext = {
        store: context.store,
        ...(workspace ? { operationScope: workspace.scope } : { session: { key: sessionId, lane: 'main' } }),
        workbenchTaskId: taskId,
      }
      if (workspace && (input as { cloudDetailOnly?: boolean }).cloudDetailOnly) {
        const { runId } = input as { runId?: string }
        const cloud = (await getRuntime()).cloud
        if (!runId || !cloud.get) throw Error('RECORD_UNAVAILABLE')
        const record = cloud.get(keyFor(stateContext), runId)
        if (!['deployment', 'evaluation'].includes(record.input.operation)) throw Error('RECORD_UNAVAILABLE')
        const detail = consoleRecord(record)
        return { state: 'ready', revision: hashValue(detail), view: null, controls: { detail } }
      }
      let pending: unknown[] = []
      const unstarted = new Map<string, string>()
      const facts: WorkbenchFacts = { benchmarks: evalRecords(stateContext) }
      try {
        const runtime = await getRuntime(),
          scope = keyFor(stateContext)
        const loginEpoch = workspace ? runtime.auth?.require().epoch : undefined
        facts.executions = runtime.training.list(scope)
        facts.cloud = runtime.cloud.list(scope)
        if (runtime.uiStore && (!workspace || loginEpoch)) {
          const accepted = new Set(
            facts.executions.filter((r) => r.kind === 'training' && r.remoteId).map((r) => r.id),
          )
          pending = pendingUi(
            { uiStore: runtime.uiStore, assist: runtime.assist },
            scope,
            context,
            workspace && loginEpoch ? { id: workspace.id, loginEpoch } : undefined,
            accepted,
          )
        }
        if (workspace && runtime.assist && context.actor.role !== 'extension') {
          for (const row of runtime.assist.list(scope, consoleActor(context))) {
            if (
              row.workspaceId === workspace.id &&
              row.launchProtocol === 'host-v1' &&
              row.state === 'awaiting-session' &&
              row.launchPending &&
              !row.sessionId
            )
              unstarted.set(row.runId, row.id)
          }
        }
      } catch {
        context.signal.throwIfAborted()
      }
      context.signal.throwIfAborted()
      const controls = workspaceState(stateContext),
        plan = readPlan(stateContext)
      const planSummary = plan
        ? {
            id: plan.id,
            revision: plan.revision,
            phase: plan.phase,
            args: {
              action: 'update',
              ...plan.request,
              projectId: plan.projectId,
              modelId: plan.modelId,
              datasetId: plan.datasetId,
              ...Object.fromEntries(
                ['site', 'gpuModel', 'gpuCount', 'preferredGpuModels']
                  .filter((k) => (plan as typeof plan & Record<string, unknown>)[k] != null)
                  .map((k) => [k, (plan as typeof plan & Record<string, unknown>)[k]]),
              ),
              ...(plan.recipeId ? { recipeId: plan.recipeId } : {}),
              ...(plan.recipeSourceId !== undefined ? { recipeSourceId: plan.recipeSourceId } : {}),
              trainingOptions: plan.trainingOptions ?? {},
            },
            blockers: plan.blockers.slice(0, 8),
            missing: plan.missing.slice(0, 8),
            checks: plan.checks.map(({ id, label, state }) => ({ id, label, state })),
            projects: plan.projects.slice(0, 40),
            models: plan.models.slice(0, 40),
            datasets: plan.datasets.slice(0, 40),
          }
        : null
      const catalogs: { observedAt?: unknown }[] = []
      let cursor: string | undefined
      do {
        const page = context.store.scan({
          prefix: `ui-catalog:${hashValue(keyFor(stateContext))}:`,
          limit: 128,
          ...(cursor ? { cursor } : {}),
        })
        catalogs.push(
          ...page.rows.flatMap(({ value }) =>
            value && typeof value === 'object' && 'observedAt' in value ? [value] : [],
          ),
        )
        cursor = page.nextCursor
      } while (cursor)
      const result = readWorkbench(stateContext, facts)
      const refs = {
        training: (facts.executions ?? [])
          .map((r) => ({
            runId: r.id,
            phase: r.phase,
            kind: r.kind,
            specDigest: r.digest,
            name: r.kind === 'training' ? r.spec.modelName : r.spec.name,
            projectId: r.spec.projectId,
            remoteId: r.remoteId,
            ...trainingOutputReference(r),
            ...(r.kind === 'training'
              ? {
                  inputModelId: r.spec.modelId,
                  datasetVersionId: r.spec.datasetId,
                  recipeId: r.spec.recipeId,
                }
              : {}),
            ...(r.kind === 'upload'
              ? {
                  datasetId: r.dataset?.id,
                  samples: r.dataset?.samples,
                  format: r.dataset?.format ?? r.spec.format,
                  purpose: r.spec.purpose,
                  size: r.spec.size,
                }
              : {}),
            createdAt: r.createdAt,
            observedAt: 'observedAt' in r ? r.observedAt : null,
            updatedAt: r.updatedAt,
            datasetName: r.kind === 'training' ? r.spec.datasetName : undefined,
            platformDefaults:
              r.kind === 'training' ? !Object.keys(r.spec.trainingOptions ?? {}).length : true,
          }))
          .slice(-64),
        cloud: (facts.cloud ?? [])
          .map((r) => ({
            runId: r.id,
            phase: r.phase,
            operation: r.input.operation,
            retired: isRetiredCloudOperation(r.input.operation),
            projectId: r.input.projectId,
            remoteId: r.remoteId,
            createdAt: r.createdAt,
            observedAt: 'observedAt' in r ? r.observedAt : null,
            updatedAt: r.updatedAt,
            modelVersionId: r.modelVersionId,
            finishedAt: r.observation?.finishedAt,
            resourceReleasedAt: r.observation?.resourceReleasedAt,
            releasedAt: r.observation?.releasedAt,
            name: r.input.name ?? r.input.operation,
            ...(r.input.operation === 'freeze-benchmark' && typeof r.input.scorer === 'string'
              ? { scorer: r.input.scorer }
              : {}),
            benchmarkImportId: r.benchmarkImportId,
            ...(r.input.operation === 'evaluation' && typeof r.request.body?.benchmarkVersionId === 'string'
              ? { benchmarkVersionId: r.request.body.benchmarkVersionId }
              : {}),
            specDigest: r.digest,
            completedCases: r.observation?.completedCases,
            totalCases: r.observation?.totalCases,
          }))
          .slice(-64),
        benchmarks: (facts.benchmarks ?? [])
          .map((r) => ({
            runId: r.id,
            phase: r.phase,
            name: r.name,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            caseCount: r.caseCount,
            specDigest: r.digest,
          }))
          .slice(-64),
      }
      for (const ref of [...refs.training, ...refs.cloud]) {
        const assistanceId = unstarted.get(ref.runId)
        if (assistanceId && ref.remoteId) Object.assign(ref, { assistanceId })
      }
      for (const task of [...controls.tasks, ...(controls.selectedTask ? [controls.selectedTask] : [])]) {
        if (task.run) {
          const current = [...refs.training, ...refs.cloud, ...refs.benchmarks].find(
            (ref) => ref.runId === task.run?.runId,
          )
          if (current) {
            task.run = { ...task.run, phase: current.phase }
            if ('retired' in current && current.retired && 'canExecute' in task) task.canExecute = false
          }
        }
      }
      const target = workspace && parseTaskTarget((input as { target?: unknown }).target)
      const requested =
        (input as { runId?: string }).runId ??
        (target && target.kind !== 'training'
          ? refs.cloud.find(
              (r) =>
                r.projectId === target.projectId &&
                r.operation === target.kind &&
                r.remoteId === target.taskId,
            )?.runId
          : undefined)
      const found = requested
        ? [...(facts.executions ?? []), ...(facts.cloud ?? []), ...(facts.benchmarks ?? [])].find(
            (r) => r.id === requested,
          )
        : undefined
      const detail = found ? consoleRecord(found) : null
      const available: unknown[] = []
      let budget = Math.max(
        0,
        185000 -
          Buffer.byteLength(
            JSON.stringify({
              ...result,
              controls: { ...controls, plan: planSummary, refs, pending, detail },
            }),
          ),
      )
      for (const entry of catalogs.sort((a, b) => String(b.observedAt).localeCompare(String(a.observedAt)))) {
        const size = Buffer.byteLength(JSON.stringify(entry))
        if (size <= budget) {
          available.push(entry)
          budget -= size
        }
        if (available.length >= 24) break
      }
      return JSON.parse(
        JSON.stringify({
          ...result,
          revision: hashValue([
            result.revision,
            controls.revision,
            controls.selectedTask?.id,
            refs,
            available,
            pending,
            detail,
            workspace?.lastProjectId ?? null,
          ]),
          controls: {
            ...controls,
            plan: planSummary,
            catalogs: available,
            refs,
            pending,
            detail,
            ...(workspace ? { workspaceId: workspace.id, lastProjectId: workspace.lastProjectId } : {}),
          },
        }),
      )
    },
  }
}
