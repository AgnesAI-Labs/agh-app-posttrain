import { cloudPreparationFailure } from '../cloud/errors.js'
import { CloudInput, cloudReviewInput } from '../cloud/contracts.js'
import { trainingPreflight, type PreflightInput } from './training-preflight.js'
import { isVisualQuery, visualQuery } from '../queries/visual-training.js'
import { parseTaskTarget } from '../task-target.js'
import { readForm } from './form-query.js'
import { formLookups, transientReads } from './lookup.js'
import { readTiming } from '../adapters/read-timing.js'
import { trainingReviewFields, cloudReviewFields } from './approval-fields.js'
import { LOCAL_FILE_MAX_BYTES } from '../contracts/file-check.js'
import { required } from '../contracts/required.js'
import { consoleActor } from '../operations/console.js'
import { randomUUID, createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import type { ServiceContext, ServiceDef, OwnedStore } from '@agnes/extension-api'
import type { ToolDef } from '@agnes/plugin-runtime'
import { Value } from '@sinclair/typebox/value'
import { toolsFor } from '../queries/project.js'
import { retryRecipe, coldRecipe, readFailure, ReadFailure } from '../queries/read-batch.js'
import { invokeOperation, type OperationContext } from '../operations/context.js'
import { saveDraft, getTask, hashValue } from '../operations/workspace.js'
import { requireConsole } from '../operations/console.js'
import { keyFor } from '../planning/state.js'
import {
  putFile,
  fileBytes,
  deleteFile,
  FILE_BLOCK_BYTES,
  ingestKey,
  fileOwnerKey,
  releasePickedFile,
} from '../operations/files.js'
import type { AssistCoordinator, AssistanceReceipt } from '../assist/coordinator.js'
import type { LoginSession } from '../auth/session.js'
export type UiRuntime = {
  assist?: AssistCoordinator
  auth?: Pick<LoginSession, 'require' | 'request'>
  uiStore: OwnedStore
  training?: Pick<import('../training/engine.js').TrainingEngine, 'get'>
  cloud?: Pick<import('../cloud/engine.js').CloudEngine, 'get' | 'rememberDirectory' | 'prepare'>
}
type Ticket = {
  retryingRecipe?: boolean
  agentAssist?: boolean
  nativeHandoff?: boolean
  loginEpoch?: string
  handoffDispatch?: { kind: string }
  id: string
  operationId: string
  actor: string
  scope: string
  session?: ServiceContext['session']
  workspaceId?: string
  tool: string
  args: import('../operations/workspace.js').OperationArgs
  taskId: string
  expectedRevision: number
  action: 'save' | 'invoke'
  expiresAt: number
  state: 'bound' | 'running' | 'done' | 'unknown'
  result?: unknown
}
export const actorKey = (c: ServiceContext) => hashValue([c.actor.id, c.actor.org])
const id = { type: 'string', pattern: '^[a-f0-9-]{36}$' }
const jsonObject = { type: 'object', maxProperties: 32, additionalProperties: true }
const outputSchema = { type: 'object' }
const policy = (approved: boolean) => ({
  isDestructive: approved,
  isOpenWorld: approved,
  replay: 'idempotent' as const,
  requiresApproval: approved ? ('always' as const) : ('never' as const),
  approvalScopes: [],
})
const ticketKey = (value: string) => `ui-ticket:${value}`
function session(c: ServiceContext) {
  if (c.session?.lane !== 'main' || c.source !== 'client-web' || c.actor.role === 'agent')
    throw Error('UI_SESSION_REQUIRED')
  return c.session
}
function domain(c: ServiceContext, input: { workspaceId?: string }) {
  if (input.workspaceId) {
    const row = requireConsole(c, input.workspaceId)
    return { scope: row.scope, session: undefined, workspaceId: row.id }
  }
  const bound = session(c)
  return { scope: keyFor({ store: c.store, session: bound }), session: bound }
}
function ticket(runtime: UiRuntime, value: string, c: ServiceContext, recovery = false) {
  const t = runtime.uiStore.get(ticketKey(value)) as Ticket | undefined
  if (!t || t.actor !== actorKey(c) || (t.expiresAt < Date.now() && !(recovery && t.handoffDispatch)))
    throw Error('UI_TICKET_EXPIRED_OR_DENIED')
  if (t.workspaceId && requireConsole(c, t.workspaceId).scope !== t.scope)
    throw Error('CONSOLE_ACCESS_DENIED')
  if (t.loginEpoch && runtime.auth?.require().epoch !== t.loginEpoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
  return t
}
function nativeOperation(t: Ticket, c: ServiceContext) {
  if (!t.args.runId || !t.handoffDispatch || !t.workspaceId || !t.loginEpoch) return
  return {
    scope: t.scope,
    workspaceId: t.workspaceId,
    runId: t.args.runId,
    kind: t.handoffDispatch.kind,
    owner: consoleActor(c),
    loginEpoch: t.loginEpoch,
    operationId: t.operationId,
  }
}
function prune(runtime: UiRuntime) {
  const store = runtime.uiStore,
    epoch = runtime.auth?.require().epoch,
    now = Date.now()
  let cursor: string | undefined
  type Expiring = {
    expiresAt: number
    handoffDispatch?: unknown
    loginEpoch?: string
    state: string
    parts: number
    scope: string
    path: string
  }
  const expired: { key: string; value: Expiring }[] = []
  do {
    const page = store.scan({ prefix: 'ui-', limit: 128, ...(cursor ? { cursor } : {}) })
    for (const row of page.rows) {
      const v = row.value as Expiring
      if (
        v &&
        typeof v === 'object' &&
        v.expiresAt < now &&
        (!v.handoffDispatch || v.loginEpoch !== epoch) &&
        !['running', 'unknown'].includes(v.state)
      )
        expired.push({ key: row.key, value: v })
    }
    cursor = page.nextCursor
  } while (cursor)
  store.transaction(() => {
    for (const { key, value: v } of expired) {
      if (key.startsWith('ui-ingest:')) for (let n = 0; n < v.parts; n++) store.delete(`${key}:${n}`)
      if (key.startsWith('ui-file-owner:')) deleteFile(store, v.scope, v.path)
      store.delete(key)
    }
  })
}
const clean = (value: unknown) => JSON.parse(JSON.stringify(value))
const supported = (t: ToolDef) =>
  ![
    'posttrain_framework_status',
    'posttrain_task_route',
    'posttrain_mcp_setup_plan',
    'posttrain_workbench',
  ].includes(t.name)
function projectReadCode(status?: number) {
  if (status === 403) return 'PROJECT_READ_FORBIDDEN'
  if (status === 404) return 'PROJECT_READ_NOT_FOUND'
  if (status === 429) return 'PROJECT_READ_RATE_LIMITED'
  return 'PROJECT_READ_UNAVAILABLE'
}

export function uiServices(
  getRuntime: () => Promise<UiRuntime>,
  tools: ToolDef[],
  contextFor: (ticket: Pick<Ticket, 'scope' | 'taskId' | 'session'>, c: ServiceContext) => OperationContext,
) {
  const lookup = (name: string) => {
    const t = tools.find((t) => t.name === name && supported(t))
    if (!t) throw Error('UI_ACTION_UNAVAILABLE')
    return t
  }
  const local: ServiceDef = {
    name: 'posttrain.ui.local',
    scope: 'profile',
    kind: 'effect',
    effectPolicy: policy(false),
    inputSchema: {
      type: 'object',
      required: ['ticketId'],
      properties: { ticketId: id },
      additionalProperties: false,
    },
    outputSchema,
    timeoutMs: 30000,
    maxResultBytes: 1048576,
    async handler(input, c) {
      try {
        return await dispatch((input as { ticketId: string }).ticketId, c, false)
      } catch (error) {
        const message = error instanceof Error ? error.message : ''
        if (/^[A-Z][A-Z0-9_]{1,100}$/.test(message)) return { isError: true, error: message }
        throw error
      }
    },
  }
  const execute: ServiceDef = {
    name: 'posttrain.ui.execute',
    scope: 'profile',
    kind: 'effect',
    effectPolicy: policy(true),
    inputSchema: local.inputSchema,
    outputSchema,
    timeoutMs: 30000,
    maxResultBytes: 1048576,
    async prepare(input, c) {
      const runtime = await getRuntime(),
        t = ticket(runtime, (input as { ticketId: string }).ticketId, c),
        tool = lookup(t.tool)
      if (t.action !== 'invoke' || tool.meta.requiresApproval !== 'always') throw Error('UI_EFFECT_REFUSED')
      const state = validateDraft(t, c)
      let frozen: Record<string, unknown> | undefined, body: Record<string, unknown> | undefined
      if (t.args.runId) {
        const record = t.tool.startsWith('posttrain_cloud_')
          ? runtime.cloud?.get(t.scope, t.args.runId)
          : t.tool.startsWith('posttrain_training_') || t.tool.startsWith('posttrain_upload_')
            ? runtime.training?.get(t.scope, t.args.runId)
            : undefined
        if (record) {
          if (record.digest !== t.args.specDigest) throw Error('UI_SPEC_CHANGED')
          body = 'request' in record ? record.request?.body : undefined
          frozen =
            'spec' in record
              ? { ...record.spec }
              : {
                  ...cloudReviewInput(record.input),
                  ...(record.benchmarkFile
                    ? {
                        fileName: record.benchmarkFile.path.split('/').pop(),
                        caseCount: record.benchmarkFile.caseCount,
                      }
                    : {}),
                  ...(record.input.operation === 'stop-deployment'
                    ? {
                        deploymentId: record.request.path.split('/').at(-1),
                        serviceName: record.serviceName,
                        modelVersionId: record.modelVersionId,
                      }
                    : {}),
                  cases: Array.isArray(record.input?.cases)
                    ? `固定 ${record.input.cases.length} 条用例`
                    : undefined,
                }
        } else if (t.tool === 'posttrain_eval_import') {
          const record = c.store?.get(`eval-benchmark:${t.scope}:${t.args.runId}`) as {
            digest: string
            name: string
            caseCount: number
            sourceSha256: string
            snapshotDigest: string
          }
          if (!record || record.digest !== t.args.specDigest) throw Error('UI_SPEC_CHANGED')
          frozen = {
            name: record.name,
            caseCount: record.caseCount,
            sourceSha256: record.sourceSha256,
            snapshotDigest: record.snapshotDigest,
          }
        }
      }
      return clean({
        input,
        resourceRevision: state,
        presentation: {
          ...(t.tool === 'posttrain_training_submit' && frozen
            ? trainingReviewFields(frozen, t.agentAssist === true)
            : cloudReviewFields(t.tool, frozen, body, t.agentAssist === true)),
          task: t.tool,
          arguments: t.args,
          agentAssist: t.agentAssist === true,
          frozenRequest: frozen ?? null,
          taskId: t.taskId,
          note: '仅执行本次固定请求；不自动继续训练、部署或评测。',
        },
      })
    },
    async handler(input, c) {
      if (
        !c.admission?.approval ||
        c.admission.prepared.resourceRevision !==
          validateDraft(ticket(await getRuntime(), (input as { ticketId: string }).ticketId, c), c)
      )
        throw Error('NATIVE_APPROVAL_OR_REVISION_REQUIRED')
      return dispatch((input as { ticketId: string }).ticketId, c, true)
    },
  }
  function validateDraft(t: Ticket, c: ServiceContext) {
    if (!c.store) throw Error('UI_STORE_REQUIRED')
    const current = getTask(c.store, t.scope, t.taskId)
    if ((current?.revision ?? 0) !== t.expectedRevision) throw Error('UI_REVISION_CONFLICT')
    return hashValue([
      t.taskId,
      t.expectedRevision,
      current?.args ?? null,
      t.tool,
      t.args,
      t.agentAssist ?? false,
      c.store.get(t.scope),
      ...(t.nativeHandoff ? [true] : []),
    ])
  }
  async function dispatch(
    ticketId: string,
    c: ServiceContext,
    approved: boolean,
  ): Promise<Parameters<OwnedStore['set']>[1]> {
    const runtime = await getRuntime(),
      t = ticket(runtime, ticketId, c),
      tool = lookup(t.tool)
    if (!c.admission || c.admission.operationId !== t.operationId) throw Error('UI_NATIVE_ADMISSION_REQUIRED')
    if (t.state === 'done') return clean(t.result)
    if (t.state !== 'bound') throw Error('UI_OUTCOME_UNKNOWN_RECONCILE_ORIGINAL_RECORD')
    if (
      (t.action === 'invoke' && (tool.meta.requiresApproval === 'always') !== approved) ||
      (t.action === 'save' && approved)
    )
      throw Error('UI_EFFECT_REFUSED')
    validateDraft(t, c)
    const operation = contextFor(t, c)
    const recipeRead =
      t.action === 'invoke' && t.tool === 'posttrain_project_read' && t.args.query === 'list_training_recipes'
    // Non-approval tickets normally stay out of pendingUi. Publish only the active
    // retry with this login's epoch, then restore the original ticket.
    operation.recipeProgress = (waiting) => {
      if (waiting) c.signal.throwIfAborted()
      const progress = waiting
        ? {
            ...t,
            retryingRecipe: true,
            loginEpoch: t.workspaceId ? runtime.auth?.require().epoch : undefined,
          }
        : t
      runtime.uiStore.set(ticketKey(t.id), clean(progress))
    }
    const invoke = () => invokeOperation(tool, t.args, operation)
    const started = Date.now()
    // UI-picked bytes stay in the authenticated actor and operation scope. Never redirect them across chat/workbench scopes.
    const localPath = t.args.path ?? t.args.request?.path
    if (typeof localPath === 'string' && localPath.startsWith('posttrain-file://')) {
      const sharedOwnerKey = `ui-shared-file-owner:${hashValue([t.scope, localPath])}`
      const shared = fileBytes(required(operation.store, 'STORE_UNAVAILABLE'), t.scope, localPath)
      if (!shared || required(operation.store, 'STORE_UNAVAILABLE').get(sharedOwnerKey) !== t.actor) {
        const bytes = fileBytes(runtime.uiStore, t.scope, localPath)
        const owner = runtime.uiStore.get(fileOwnerKey(t.scope, localPath))
        if (!bytes || (typeof owner === 'string' ? owner : (owner as { actor: string })?.actor) !== t.actor)
          throw Error('UI_FILE_NOT_READY')
        putFile(required(operation.store, 'STORE_UNAVAILABLE'), t.scope, localPath, bytes, false)
        required(operation.store, 'STORE_UNAVAILABLE').set(sharedOwnerKey, t.actor)
      }
    }
    const assist = runtime.assist
    const kind =
      approved && t.agentAssist && t.workspaceId && assist
        ? t.tool === 'posttrain_training_submit'
          ? 'training'
          : t.tool === 'posttrain_cloud_execute' && !t.args.reconcile
            ? runtime.cloud?.get(t.scope, required(t.args.runId, 'RUN_ID_REQUIRED'))?.input?.operation
            : undefined
        : undefined
    let accepted: AssistanceReceipt | undefined
    let assistanceFailed = false
    if (
      assist &&
      kind &&
      t.args.runId &&
      t.workspaceId &&
      ['training', 'deployment', 'evaluation'].includes(kind)
    ) {
      if (t.nativeHandoff && !t.loginEpoch) throw Error('ASSIST_UNAVAILABLE')
      const handoff =
        t.nativeHandoff && t.loginEpoch ? { loginEpoch: t.loginEpoch, operationId: t.operationId } : undefined
      const request = {
        owner: consoleActor(c),
        scope: t.scope,
        workspaceId: t.workspaceId,
        taskId: t.taskId,
        runId: t.args.runId,
        kind,
        ...(handoff ? { handoff } : {}),
      }
      let prepared = false
      operation.beforeCloudDispatch = () => {
        c.signal.throwIfAborted()
        runtime.uiStore.transaction(() => {
          assist.prepareRequest(request)
          if (handoff) runtime.uiStore.set(ticketKey(t.id), clean({ ...t, handoffDispatch: { kind } }))
        })
        if (handoff) t.handoffDispatch = { kind }
        prepared = true
      }
      operation.onAccepted = () => {
        if (prepared) {
          try {
            c.signal.throwIfAborted()
            accepted = assist.request(request)
          } catch {
            assistanceFailed = true
          }
        }
      }
    }
    t.state = 'running'
    runtime.uiStore.set(ticketKey(t.id), clean(t))
    try {
      const result =
        t.action === 'save'
          ? {
              task: saveDraft(operation, {
                taskId: t.taskId,
                expectedRevision: t.expectedRevision,
                tool: t.tool,
                args: t.args,
              }),
              planRevision:
                (required(operation.store, 'STORE_UNAVAILABLE').get(t.scope) as { revision?: number })
                  ?.revision ?? null,
            }
          : recipeRead
            ? await invoke().catch((error) =>
                retryRecipe(error, invoke, c.signal, started, operation.recipeProgress),
              )
            : await invoke()
      c.signal.throwIfAborted()
      const assistanceFields = accepted
        ? { assistance: accepted }
        : t.handoffDispatch
          ? { assistancePending: true }
          : assistanceFailed
            ? { assistance: { state: 'connection-failed', error: 'ASSIST_UNAVAILABLE' } }
            : {}
      // Return the revision saved by observeOperation without a second workspace snapshot.
      const prepared =
        t.action === 'invoke' &&
        t.tool === 'posttrain_cloud_prepare' &&
        t.args.request?.operation === 'model-release' &&
        c.store
          ? getTask(c.store, t.scope, t.taskId)
          : undefined
      const output =
        t.action === 'save'
          ? result
          : {
              result,
              ...assistanceFields,
              ...(prepared?.tool === t.tool &&
              prepared.run?.phase === 'prepared' &&
              prepared.preparedArgsDigest === hashValue(t.args) &&
              hashValue(prepared.args) === prepared.preparedArgsDigest
                ? { preparedRevision: prepared.revision }
                : {}),
            }
      // Receipts store only compact identities, not report contents or dataset bytes.
      t.result = { completed: true, ...output }
      t.state = 'done'
      if (Buffer.byteLength(JSON.stringify(t)) > 60000)
        t.result = { completed: true, readLatestState: true, ...assistanceFields }
      runtime.uiStore.set(ticketKey(t.id), clean(t))
      return clean(output)
    } catch (error) {
      // A refused management read is a known outcome. Keep only presentation codes
      // in the receipt, never upstream error details or credential data.
      if (
        !c.signal.aborted &&
        t.action === 'invoke' &&
        t.tool === 'posttrain_project_read' &&
        t.args.query &&
        ['list_project_tokens', 'list_project_members', 'list_project_invitations'].includes(t.args.query)
      ) {
        const { status } = readFailure(t.args.query, error)
        const code =
          t.args.query !== 'list_project_tokens'
            ? projectReadCode(status)
            : status === 401
              ? 'CREDENTIALS_AUTH_REQUIRED'
              : status === 403
                ? 'CREDENTIALS_FORBIDDEN'
                : status === 404
                  ? 'CREDENTIALS_NOT_FOUND'
                  : status === 429
                    ? 'CREDENTIALS_RATE_LIMITED'
                    : 'CREDENTIALS_UNAVAILABLE'
        t.state = 'done'
        t.result = { isError: true, error: code }
        runtime.uiStore.set(ticketKey(t.id), clean(t))
        return clean(t.result)
      }
      // Engine validation raises ReadFailure before the run can cross the dispatch boundary.
      const refusedPreflight =
        t.tool === 'posttrain_training_submit' && error instanceof ReadFailure && coldRecipe(error)
      if (
        !c.signal.aborted &&
        (refusedPreflight || (recipeRead && coldRecipe(readFailure('list_training_recipes', error))))
      ) {
        t.state = 'done'
        t.result = { isError: true, error: 'TRAINING_RECIPE_PENDING' }
        runtime.uiStore.set(ticketKey(t.id), clean(t))
        return clean(t.result)
      }
      if (operation.beforeCloudDispatch && !t.handoffDispatch && t.nativeHandoff) {
        const message = error instanceof Error ? error.message : ''
        if (!c.signal.aborted && /^[A-Z][A-Z0-9_]{1,100}$/.test(message)) {
          t.state = 'done'
          t.result = { isError: true, error: message }
          runtime.uiStore.set(ticketKey(t.id), clean(t))
          return clean(t.result)
        }
      }
      t.state = 'unknown'
      runtime.uiStore.set(ticketKey(t.id), clean(t))
      throw error
    }
  }
  const definitions = [
    {
      name: 'posttrain.assist.recoverhandoff',
      scope: 'profile',
      kind: 'query',
      inputSchema: {
        type: 'object',
        required: ['workspaceId', 'ticketId', 'operationId'],
        properties: { workspaceId: id, ticketId: id, operationId: id },
        additionalProperties: false,
      },
      outputSchema,
      timeoutMs: 5000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (
          c.source !== 'client-web' ||
          ['agent', 'extension'].includes(c.actor.role) ||
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          typeof input.ticketId !== 'string'
        )
          throw Error('ASSIST_ACCESS_DENIED')
        const runtime = await getRuntime(),
          t = ticket(runtime, input.ticketId, c, true)
        c.signal.throwIfAborted()
        if (!t.workspaceId || input.workspaceId !== t.workspaceId || input.operationId !== t.operationId)
          throw Error('ASSIST_ACCESS_DENIED')
        const original = nativeOperation(t, c)
        return original && runtime.assist ? runtime.assist.readAccepted(original) : { state: 'refused' }
      },
    },
    {
      name: 'posttrain.ui.catalog',
      scope: 'session',
      kind: 'query',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      outputSchema,
      timeoutMs: 3000,
      maxResultBytes: 262144,
      async handler(_input, c) {
        session(c)
        return JSON.parse(
          JSON.stringify({
            queries: [...toolsFor('research'), ...toolsFor('ops')],
            tools: tools.filter(supported).map((t) => ({
              name: t.name,
              schema: t.parameters,
              approval: t.meta.requiresApproval === 'always',
            })),
          }),
        )
      },
    },
    {
      name: 'posttrain.ui.bind',
      scope: 'session',
      kind: 'effect',
      effectPolicy: policy(false),
      inputSchema: {
        type: 'object',
        required: ['operationId', 'taskId', 'expectedRevision', 'tool', 'args', 'action'],
        properties: {
          operationId: id,
          taskId: id,
          expectedRevision: { type: 'integer', minimum: 0 },
          tool: { type: 'string', maxLength: 128 },
          args: jsonObject,
          agentAssist: { type: 'boolean' },
          nativeHandoff: { type: 'boolean' },
          action: { enum: ['save', 'invoke'] },
        },
        additionalProperties: false,
      },
      outputSchema,
      timeoutMs: 10000,
      maxResultBytes: 4096,
      async handler(raw, c) {
        const input = clean(raw) as Pick<
            Ticket,
            | 'operationId'
            | 'taskId'
            | 'expectedRevision'
            | 'args'
            | 'action'
            | 'tool'
            | 'workspaceId'
            | 'agentAssist'
            | 'nativeHandoff'
          >,
          bound = domain(c, input),
          tool = lookup(input.tool),
          runtime = await getRuntime()
        prune(runtime)
        if (
          Buffer.byteLength(JSON.stringify(input.args)) > 40000 ||
          (input.action === 'invoke' && !Value.Check(tool.parameters, input.args))
        )
          throw Error('UI_INPUT_INVALID')
        if (input.action === 'save') {
          const loosen = (s: unknown): unknown => {
            if (!s || typeof s !== 'object') return s
            if (Array.isArray(s)) return s.map(loosen)
            const copy: Record<string, unknown> = { ...s }
            delete copy.required
            for (const key of Object.keys(copy))
              if (copy[key] && typeof copy[key] === 'object') copy[key] = loosen(copy[key])
            return copy
          }
          if (!Value.Check(loosen(tool.parameters) as typeof tool.parameters, input.args))
            throw Error('UI_DRAFT_INVALID')
        }
        if (
          ['posttrain_upload_prepare', 'posttrain_eval_prepare'].includes(tool.name) &&
          typeof input.args.path === 'string' &&
          !input.args.path.startsWith('posttrain-file://')
        )
          throw Error('CONSOLE_PICK_FILE_REQUIRED')
        const requiresApproval = input.action === 'invoke' && tool.meta.requiresApproval === 'always'
        const loginEpoch = bound.workspaceId && requiresApproval ? runtime.auth?.require().epoch : undefined
        const t: Ticket = {
          id: randomUUID(),
          operationId: input.operationId,
          taskId: input.taskId,
          expectedRevision: input.expectedRevision,
          tool: tool.name,
          args: input.args,
          action: input.action,
          session: bound.session,
          workspaceId: bound.workspaceId,
          scope: bound.scope,
          actor: actorKey(c),
          agentAssist: input.agentAssist === true,
          nativeHandoff: input.nativeHandoff === true,
          loginEpoch,
          expiresAt: Date.now() + 15 * 60_000,
          state: 'bound',
        }
        runtime.uiStore.set(ticketKey(t.id), clean(t))
        return {
          ticketId: t.id,
          operationId: t.operationId,
          service: requiresApproval ? execute.name : local.name,
        }
      },
    },
    {
      name: 'posttrain.ui.ingest',
      scope: 'session',
      kind: 'effect',
      effectPolicy: policy(false),
      inputSchema: {
        type: 'object',
        required: ['fileId', 'name', 'size', 'sha256', 'offset', 'data'],
        properties: {
          fileId: id,
          name: { type: 'string', minLength: 1, maxLength: 180 },
          size: { type: 'integer', minimum: 1, maximum: LOCAL_FILE_MAX_BYTES },
          gzipSize: { type: 'integer', minimum: 1, maximum: LOCAL_FILE_MAX_BYTES },
          sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          offset: { type: 'integer', minimum: 0 },
          data: { type: 'string', maxLength: 350000 },
        },
        additionalProperties: false,
      },
      outputSchema,
      timeoutMs: 10000,
      maxResultBytes: 4096,
      async handler(raw, c) {
        const input = raw as {
            workspaceId?: string
            name: string
            size: number
            fileId: string
            offset: number
            data: string
            gzipSize?: number
            sha256: string
          },
          bound = domain(c, input),
          scope = bound.scope,
          runtime = await getRuntime(),
          store = runtime.uiStore
        if (input.offset === 0) prune(runtime)
        if (input.size > LOCAL_FILE_MAX_BYTES || input.size < 1) throw Error('UI_FILE_TOO_LARGE')
        if (
          input.name.includes('/') ||
          input.name.includes(String.fromCharCode(92)) ||
          [...input.name].some((c) => c.charCodeAt(0) < 32)
        )
          throw Error('UI_FILE_NAME_INVALID')
        // Offsets count wire bytes. Reservations and the final digest always use the original file.
        const total = input.gzipSize ?? input.size
        const bytes = Buffer.from(input.data, 'base64')
        if (
          bytes.toString('base64') !== input.data ||
          bytes.length < 1 ||
          bytes.length > 256 * 1024 ||
          (input.gzipSize !== undefined &&
            (!Number.isSafeInteger(total) || total < 1 || total >= input.size)) ||
          input.offset + bytes.length > total
        )
          throw Error('UI_CHUNK_INVALID')
        const key = ingestKey(scope, input.fileId),
          previous = store.get(key) as
            | {
                actor: string
                name: string
                size: number
                gzipSize?: number
                sha256: string
                received: number
                parts: number
                expiresAt: number
                ready?: boolean
              }
            | undefined
        if (
          previous &&
          (previous.actor !== actorKey(c) ||
            previous.name !== input.name ||
            previous.size !== input.size ||
            previous.gzipSize !== input.gzipSize ||
            previous.sha256 !== input.sha256)
        )
          throw Error('UI_FILE_CHANGED')
        if (!previous) {
          let reserved = 0,
            count = 0,
            cursor: string | undefined
          do {
            const page = store.scan({ prefix: 'ui-ingest:', limit: 128, ...(cursor ? { cursor } : {}) })
            for (const row of page.rows) {
              const value = row.value
              if (value && typeof value === 'object' && 'size' in value && typeof value.size === 'number') {
                reserved += value.size
                count++
              }
            }
            cursor = page.nextCursor
          } while (cursor)
          if (count >= 8 || reserved + input.size > 2 * LOCAL_FILE_MAX_BYTES)
            throw Error('UI_LOCAL_STORAGE_FULL')
        }
        const meta = previous ?? {
          actor: actorKey(c),
          name: input.name,
          size: input.size,
          ...(input.gzipSize !== undefined ? { gzipSize: input.gzipSize } : {}),
          sha256: input.sha256,
          received: 0,
          parts: 0,
          expiresAt: Date.now() + 1800000,
        }
        if (meta.expiresAt < Date.now() || input.offset !== meta.received)
          throw Error('UI_FILE_OFFSET_CONFLICT')
        meta.received += bytes.length
        if (meta.received < total) {
          store.transaction(() => {
            for (let offset = 0; offset < bytes.length; offset += FILE_BLOCK_BYTES)
              store.set(
                `${key}:${meta.parts++}`,
                bytes.subarray(offset, offset + FILE_BLOCK_BYTES).toString('base64'),
              )
            store.set(key, meta)
          })
          return { path: null, received: meta.received, total, localOnly: true }
        }
        // Use the last part directly. Invalid files never become visible to a bound operation.
        const parts = Array.from({ length: meta.parts }, (_, n) => {
          const part = store.get(`${key}:${n}`)
          if (typeof part !== 'string') throw Error('UI_FILE_INCOMPLETE')
          return Buffer.from(part, 'base64')
        })
        const payload = parts.length ? Buffer.concat([...parts, bytes]) : bytes
        if (payload.length !== total) throw Error('UI_FILE_INCOMPLETE')
        let full = payload
        if (meta.gzipSize !== undefined) {
          try {
            full = gunzipSync(payload, { maxOutputLength: meta.size })
          } catch {
            throw Error('UI_FILE_DIGEST_MISMATCH')
          }
        }
        if (full.length !== meta.size || createHash('sha256').update(full).digest('hex') !== meta.sha256)
          throw Error('UI_FILE_DIGEST_MISMATCH')
        const path = `posttrain-file://${input.fileId}/${input.name}`
        store.transaction(() => {
          for (let n = 0; n < meta.parts; n++) store.delete(`${key}:${n}`)
          putFile(store, scope, path, full, false)
          store.set(fileOwnerKey(scope, path), {
            actor: meta.actor,
            scope,
            path,
            expiresAt: Date.now() + 1800000,
          })
          store.set(key, { ...meta, parts: 0, ready: true })
        })
        return { path, received: meta.received, total, localOnly: true }
      },
    },
    local,
    execute,
  ] as ServiceDef[]
  // One journaled console operation freezes the exact version and binds the approval ticket.
  // Only posttrain.ui.execute can redeem it. No cloud writes are permitted during binding.
  async function bindRetirement(
    bind: ServiceDef,
    input: Parameters<ServiceDef['handler']>[0],
    c: ServiceContext,
  ) {
    const { workspaceId, taskId, operationId, tool, args, action, expectedRevision } = input as {
      workspaceId: string
      taskId: string
      operationId: string
      tool: string
      args: Ticket['args'] & { request?: { modelVersionId?: string } }
      action: string
      expectedRevision: number
    }
    const { scope } = requireConsole(c, workspaceId)
    if (
      tool !== 'posttrain_cloud_prepare' ||
      action !== 'invoke' ||
      expectedRevision !== 0 ||
      args?.request?.operation !== 'model-release' ||
      args.newAttempt !== true ||
      lookup('posttrain_cloud_execute').meta.requiresApproval !== 'always'
    )
      throw Error('UI_INPUT_INVALID')
    if (Buffer.byteLength(JSON.stringify(args)) > 40000) throw Error('UI_INPUT_INVALID')
    if (!c.store || getTask(c.store, scope, taskId)) throw Error('UI_REVISION_CONFLICT')
    const result = await invokeOperation(lookup(tool), args, contextFor({ scope, taskId }, c))
    if (result.isError)
      return clean({
        result: {
          isError: true,
          structured: { ...(result.structured as object), operation: 'model-release' },
        },
      })
    const task = getTask(c.store, scope, taskId)
    const run = task?.run
    if (
      !task ||
      task.tool !== tool ||
      run?.phase !== 'prepared' ||
      run.operation !== 'model-release' ||
      task.preparedArgsDigest !== hashValue(args) ||
      hashValue(task.args) !== task.preparedArgsDigest
    )
      throw Error('UI_REVISION_CONFLICT')
    const frozen = (await getRuntime()).cloud?.get(scope, run.runId)
    if (
      !frozen ||
      frozen.digest !== run.specDigest ||
      frozen.phase !== 'prepared' ||
      frozen.input.operation !== 'model-release' ||
      frozen.input.projectId !== args.request.projectId ||
      frozen.input.modelVersionId !== args.request.modelVersionId
    )
      throw Error('UI_SPEC_CHANGED')
    c.signal.throwIfAborted()
    const bound = await bind.handler(
      {
        workspaceId,
        taskId,
        operationId,
        action,
        expectedRevision: task.revision,
        tool: 'posttrain_cloud_execute',
        args: { runId: run.runId, specDigest: run.specDigest },
      },
      c,
    )
    if (!bound || typeof bound !== 'object' || Array.isArray(bound) || bound.service !== execute.name)
      throw Error('UI_EFFECT_REFUSED')
    return clean({ ...bound, preparedRevision: task.revision, review: frozen.input })
  }
  // Bind only the exact picked file and scorer to a single native cloud approval.
  async function bindBenchmark(
    bind: ServiceDef,
    raw: Parameters<ServiceDef['handler']>[0],
    c: ServiceContext,
  ) {
    const input = raw as {
      workspaceId: string
      taskId: string
      expectedRevision: number
      tool: string
      action: string
      args: { path: string; request: unknown }
    }
    const { workspaceId, taskId, expectedRevision, tool, action, args } = input
    const { scope } = requireConsole(c, workspaceId)
    const runtime = await getRuntime()
    const request = args.request
    if (
      tool !== 'posttrain_cloud_prepare' ||
      action !== 'invoke' ||
      expectedRevision !== 0 ||
      !runtime.cloud ||
      !runtime.auth ||
      !c.store ||
      getTask(c.store, scope, taskId) ||
      typeof args.path !== 'string' ||
      !args.path.startsWith('posttrain-file://') ||
      Buffer.byteLength(JSON.stringify(args)) > 40000 ||
      !Value.Check(CloudInput, request) ||
      request.operation !== 'freeze-benchmark' ||
      Object.keys(request).some(
        (k) =>
          ![
            'operation',
            'name',
            'scorer',
            'projectId',
            'split',
            'license',
            'maxCompletionTokens',
            'stopSequences',
          ].includes(k),
      ) ||
      !request.name.trim() ||
      !request.scorer
    )
      throw Error('UI_INPUT_INVALID')
    const owner = runtime.uiStore.get(fileOwnerKey(scope, args.path)) as
      | { actor: string; expiresAt: number }
      | undefined
    if (!owner || owner.actor !== actorKey(c) || owner.expiresAt <= Date.now())
      throw Error('UI_FILE_NOT_READY')
    const epoch = runtime.auth.require().epoch
    let frozen: import('../cloud/contracts.js').CloudRecord
    try {
      frozen = await runtime.cloud.prepare(scope, request, c.signal, null, false, { pickedFile: args.path })
    } catch (error) {
      c.signal.throwIfAborted()
      if (runtime.auth.require().epoch !== epoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
      releasePickedFile(runtime.uiStore, scope, args.path)
      return clean({ result: cloudPreparationFailure(error) })
    }
    c.signal.throwIfAborted()
    if (runtime.auth.require().epoch !== epoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
    if (frozen.phase !== 'prepared' || frozen.benchmarkFile?.path !== args.path)
      throw Error('UI_SPEC_CHANGED')
    return bind.handler(
      clean({
        ...input,
        tool: 'posttrain_cloud_execute',
        args: { runId: frozen.id, specDigest: frozen.digest },
      }),
      c,
    )
  }
  const standalone = definitions
    .filter((s) => ['posttrain.ui.catalog', 'posttrain.ui.bind', 'posttrain.ui.ingest'].includes(s.name))
    .map((service) => ({
      ...service,
      name: service.name.replace('posttrain.ui.', 'posttrain.console.'),
      scope: 'profile' as const,
      ...(service.name === 'posttrain.ui.bind' ? { timeoutMs: 30000 } : {}),
      inputSchema:
        service.kind === 'query'
          ? service.inputSchema
          : {
              ...service.inputSchema,
              required: [...(service.inputSchema.required ?? []), 'workspaceId'],
              properties: {
                ...service.inputSchema.properties,
                workspaceId: id,
                ...(service.name === 'posttrain.ui.bind'
                  ? { prepareRetirement: { type: 'boolean' }, prepareBenchmark: { type: 'boolean' } }
                  : {}),
              },
            },
      async handler(input: Parameters<ServiceDef['handler']>[0], c: ServiceContext) {
        if (service.kind === 'query') {
          if (c.source !== 'client-web' || c.actor.role === 'agent') throw Error('CONSOLE_ACCESS_DENIED')
          return clean({
            queries: [...toolsFor('research'), ...toolsFor('ops')],
            tools: tools.filter(supported).map((t) => ({
              name: t.name,
              schema: t.parameters,
              approval: t.meta.requiresApproval === 'always',
            })),
          })
        }
        if (!c.admission) throw Error('CONSOLE_ADMISSION_REQUIRED')
        if (
          service.name === 'posttrain.ui.bind' &&
          (input as { prepareBenchmark?: boolean }).prepareBenchmark === true
        )
          return bindBenchmark(service, input, c)
        if (
          service.name === 'posttrain.ui.bind' &&
          (input as { prepareRetirement?: boolean })?.prepareRetirement === true
        )
          return bindRetirement(service, input, c)
        return service.handler(input, c)
      },
    })) as ServiceDef[]
  // Only fixed reads, including the side-effect-free estimate POST, use the profile query path.
  const direct: ServiceDef = {
    name: 'posttrain.console.lookup',
    scope: 'profile',
    kind: 'query',
    inputSchema: {
      type: 'object',
      required: ['workspaceId', 'loginEpoch', 'query', 'args'],
      properties: {
        workspaceId: id,
        loginEpoch: id,
        query: { type: 'string', enum: transientReads },
        args: jsonObject,
        sentAtMs: { type: 'integer', minimum: 0 },
        target: {
          type: 'object',
          required: ['kind', 'projectId', 'taskId'],
          additionalProperties: false,
          properties: {
            kind: { type: 'string', enum: ['evaluation', 'deployment'] },
            projectId: id,
            taskId: id,
          },
        },
      },
      additionalProperties: false,
    },
    outputSchema,
    timeoutMs: 30000,
    maxResultBytes: 1048576,
    async handler(input, c) {
      const entered = Date.now()
      const {
        workspaceId,
        loginEpoch,
        query,
        args,
        sentAtMs,
        target: rawTarget,
      } = input as {
        sentAtMs?: number
        target?: unknown
        workspaceId: string
        loginEpoch: string
        query: string
        args: unknown
      }
      if (!loginEpoch || (await getRuntime()).auth?.require().epoch !== loginEpoch)
        throw Error('POSTTRAIN_LOGIN_CHANGED')
      const workspace = requireConsole(c, workspaceId)
      const tool = lookup('posttrain_project_read')
      if (
        !transientReads.includes(query) ||
        JSON.stringify(input).length > 40000 ||
        !tool.meta.isReadOnly ||
        tool.meta.requiresApproval !== 'never'
      )
        throw Error('UI_INPUT_INVALID')
      const target = parseTaskTarget(rawTarget)
      if (
        rawTarget !== undefined &&
        (!target ||
          target.kind === 'training' ||
          query !== 'list_projects' ||
          !args ||
          typeof args !== 'object' ||
          Object.keys(args).length)
      )
        throw Error('UI_INPUT_INVALID')
      const timing = {
        calls: 0,
        mcpMs: 0,
        restMs: 0,
        dispatchMs:
          typeof sentAtMs === 'number' &&
          Number.isSafeInteger(sentAtMs) &&
          sentAtMs > 0 &&
          sentAtMs <= entered
            ? entered - sentAtMs
            : undefined,
      }
      const start = performance.now()
      const invoke = async (name: string, params: unknown, signal = c.signal) => {
        signal.throwIfAborted()
        if ((await getRuntime()).auth?.require().epoch !== loginEpoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
        return invokeOperation(
          tool,
          { query: name, args: params },
          {
            signal,
            timeoutMs: c.timeoutMs,
            origin: 'visual',
            fs: c.fs,
            tools: {
              async invoke() {
                throw Error('UI_ACTION_UNAVAILABLE')
              },
            },
          },
        )
      }
      // A card only expands after the current account's directory authorizes its project.
      // If optional enrichment fails the ordinary, independently retryable reads still work.
      const result = await readTiming.run(timing, async () => {
        if (isVisualQuery(query)) {
          const auth = (await getRuntime()).auth
          if (!auth || auth.require().epoch !== loginEpoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
          const structured = await auth.request(
            (session) =>
              visualQuery(
                session.client.rest,
                query,
                args,
                AbortSignal.any([session.controller.signal, c.signal]),
              ),
            'query',
          )
          return { structured, isError: false }
        }
        const form = Object.values(formLookups).find((f) => f.query === query)
        if (form) return readForm(form, args, invoke, c.signal)
        const read = async () => {
          try {
            return await invoke(query, args)
          } catch (error) {
            c.signal.throwIfAborted()
            if (query !== 'list_project_members' && query !== 'list_project_invitations') throw error
            const code = projectReadCode(readFailure(query, error).status)
            return { isError: true, structured: { code } }
          }
        }
        const directory =
          query === 'list_training_recipes'
            ? await read()
                .catch((error) => retryRecipe(error, read, c.signal, entered))
                .catch((error) => {
                  if (!c.signal.aborted && coldRecipe(readFailure(query, error)))
                    return { isError: true, structured: { code: 'TRAINING_RECIPE_PENDING' } }
                  throw error
                })
            : await read()
        if (query === 'list_projects' && !directory.isError) {
          const runtime = await getRuntime()
          if (runtime.auth?.require().epoch !== loginEpoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
          runtime.cloud?.rememberDirectory(workspace.scope, directory.structured)
        }
        if (!target || directory.isError) return directory
        const { kind, projectId, taskId } = target
        const data = directory.structured as { items?: { projectId?: string }[] }
        if (!Array.isArray(data?.items) || !data.items.some((p) => p.projectId === projectId))
          return directory
        const extra: Record<string, unknown> = {}
        try {
          const observed = await invoke('read_workload_observation', { kind, projectId, workloadId: taskId })
          const obs = observed.structured as Record<string, unknown>
          if (
            observed.isError ||
            obs?.kind !== kind ||
            obs.workloadId !== taskId ||
            typeof obs.state !== 'string' ||
            (obs.projectId !== undefined && obs.projectId !== projectId)
          )
            return directory
          extra.linkedObservation = obs
          const detail =
            kind === 'deployment'
              ? await invoke('read_deployment', { projectId, deploymentId: taskId })
              : await invoke('read_evaluation', { projectId, cloudJobId: taskId })
          if (!detail.isError) extra.linkedDetail = detail.structured
        } catch {
          c.signal.throwIfAborted()
        }
        const structured = { ...data, ...extra }
        return JSON.stringify(structured).length < 240000 ? { ...directory, structured } : directory
      })
      c.signal.throwIfAborted()
      if ((await getRuntime()).auth?.require().epoch !== loginEpoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
      return clean({
        result: { structured: result.structured, isError: result.isError },
        timing: { ...timing, queryMs: Math.round(performance.now() - start) },
      })
    },
  }
  const training: ServiceDef = {
    name: 'posttrain.console.training',
    scope: 'profile',
    kind: 'effect',
    effectPolicy: policy(false),
    inputSchema: {
      type: 'object',
      required: ['workspaceId', 'taskId', 'expectedRevision', 'action', 'args'],
      properties: {
        workspaceId: id,
        taskId: id,
        expectedRevision: { type: 'integer', minimum: 0 },
        action: { enum: ['validate', 'prepare'] },
        args: jsonObject,
        save: { type: 'boolean' },
        planId: id,
        planRevision: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    },
    outputSchema,
    timeoutMs: 30000,
    maxResultBytes: 1048576,
    async handler(raw, c) {
      const input = raw as PreflightInput
      const { scope } = requireConsole(c, input.workspaceId)
      if (!c.admission) throw Error('UI_NATIVE_ADMISSION_REQUIRED')
      const { operationId } = c.admission
      const runtime = await getRuntime()
      const { workspaceId, taskId } = input
      const operation = contextFor({ scope, taskId }, c)
      // Only advertise a live recipe retry. No reusable dispatch ticket is issued.
      const progressId = randomUUID()
      operation.recipeProgress = (waiting) => {
        if (!waiting) return runtime.uiStore.delete(ticketKey(progressId))
        c.signal.throwIfAborted()
        runtime.uiStore.set(
          ticketKey(progressId),
          clean({
            id: progressId,
            actor: actorKey(c),
            scope,
            workspaceId,
            taskId,
            operationId,
            loginEpoch: runtime.auth?.require().epoch,
            action: 'invoke',
            tool: 'posttrain_plan',
            args: {},
            state: 'running',
            retryingRecipe: true,
            expiresAt: Date.now() + 30000,
          }),
        )
      }
      return clean(await trainingPreflight(input, operation, lookup))
    },
  }
  return [...definitions, ...standalone, direct, training].map((service) => {
    if (service !== training && !service.name.endsWith('.bind') && !service.name.endsWith('.ingest'))
      return service
    const handler = service.handler
    return {
      ...service,
      async handler(input: Parameters<ServiceDef['handler']>[0], c: ServiceContext) {
        try {
          return await handler(input, c)
        } catch (error) {
          const message = error instanceof Error ? error.message : ''
          if (/^[A-Z][A-Z0-9_]{1,100}$/.test(message)) return { error: message }
          throw error
        }
      },
    }
  })
}
export function pendingUi(
  runtime: Pick<UiRuntime, 'uiStore' | 'assist'>,
  scope: string,
  c: ServiceContext,
  workspace?: { id: string; loginEpoch: string },
  acceptedTraining?: ReadonlySet<string>,
) {
  const result: {
    retryingRecipe?: boolean
    ticketId: string
    operationId: string
    taskId: string
    tool: string
    state: Ticket['state']
    handoff: boolean
    expiresAt: number
  }[] = []
  if (workspace && c.actor.role === 'extension') return result
  const now = Date.now(),
    actor = actorKey(c)
  let cursor: string | undefined
  do {
    const page = runtime.uiStore.scan({ prefix: 'ui-ticket:', limit: 128, ...(cursor ? { cursor } : {}) })
    for (const row of page.rows) {
      const t = row.value as unknown as Ticket
      if (
        t.scope !== scope ||
        t.actor !== actor ||
        t.action !== 'invoke' ||
        t.workspaceId !== workspace?.id ||
        t.loginEpoch !== workspace?.loginEpoch
      )
        continue
      // A previously refused approval leaves an unexecuted ticket. Once the same
      // run is accepted, this ticket is obsolete and must not crowd out live receipts.
      if (
        t.state === 'bound' &&
        t.tool === 'posttrain_training_submit' &&
        t.args.runId &&
        acceptedTraining?.has(t.args.runId)
      )
        continue
      const original = nativeOperation(t, c)
      const handoff = Boolean(original && runtime.assist?.needsRecovery(original))
      if (handoff || (t.state !== 'done' && t.expiresAt > now))
        result.push({
          ticketId: t.id,
          operationId: t.operationId,
          taskId: t.taskId,
          tool: t.tool,
          state: t.state,
          handoff,
          expiresAt: t.expiresAt,
          ...(t.state === 'running' && t.retryingRecipe ? { retryingRecipe: true } : {}),
        })
    }
    cursor = page.nextCursor
  } while (cursor)
  return result
    .sort((a, b) => Number(b.handoff) - Number(a.handoff) || b.expiresAt - a.expiresAt)
    .slice(0, 16)
}
