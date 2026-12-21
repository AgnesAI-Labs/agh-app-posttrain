import { taskCard, toolCard } from '../task-navigation.js'
import type { LoginSession } from '../auth/session.js'
import { isRequestError } from '../training/http.js'
import { defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import type { ServiceDef } from '@agnes/extension-api'
import { consoleActor, requireConsole } from '../operations/console.js'
import { taskTarget, type TaskMonitor } from './monitor.js'
import type { AssistCoordinator } from './coordinator.js'
type Runtime = () => Promise<{
  assist: AssistCoordinator
  monitor: TaskMonitor
  auth: Pick<LoginSession, 'request' | 'require'>
}>
const id = { type: 'string', pattern: '^[a-fA-F0-9-]{36}$' },
  policy = {
    isDestructive: false,
    isOpenWorld: false,
    replay: 'idempotent' as const,
    requiresApproval: 'never' as const,
    approvalScopes: [],
  }
const locale = { enum: ['en', 'zh-CN'] }
const result = (v: unknown) => ({
  structured: v,
  content: [{ type: 'text' as const, text: JSON.stringify(v) }],
})
const selectorId = Type.String({ pattern: '^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$' })
const targetSchema = Type.Object(
  {
    kind: Type.Union(['training', 'deployment', 'evaluation'].map((v) => Type.Literal(v))),
    projectId: selectorId,
    taskId: selectorId,
  },
  { additionalProperties: false },
)
const language = Type.Optional(Type.Union([Type.Literal('en'), Type.Literal('zh-CN')]))
function selectors(watch: boolean) {
  const options = { additionalProperties: false }
  const choices = [
    Type.Object({ task: targetSchema, locale: language }, options),
    Type.Object({ assistanceId: selectorId, locale: language }, options),
    ...(watch ? [] : [Type.Object({ watchId: Type.Optional(selectorId), locale: language }, options)]),
  ]
  return Type.Union(choices, { type: 'object' })
}
export function assistanceTools(
  runtime: Runtime,
  guides: Readonly<Record<string, string>> = {},
  customCards = false,
) {
  const report = (v: Awaited<ReturnType<TaskMonitor['status']>>, watch = false) => {
    if (v.state === 'stopped' && 'instruction' in v) return result(v)
    // A previous error or a gap in telemetry alone is not a current failure.
    const {
      locale,
      observation: { state, terminal, schedulingBlocker },
    } = v
    const blocked = !terminal && Boolean(schedulingBlocker?.code) && schedulingBlocker?.historical !== true
    const diagnose = state === 'failed' || state === 'expired' || blocked
    const replyGuide = [
      guides.monitoring,
      guides[v.task.kind],
      v.observation.replyCharts?.length && guides.charts,
      diagnose && guides.diagnostics,
    ]
      .filter(Boolean)
      .join('\n')
    const card =
      v.terminal && v.state === 'completed' && !('error' in v && v.error)
        ? taskCard(v.task, 'finished', state, locale, v.observation)
        : watch && v.state === 'tracking' && !v.terminal
          ? taskCard(v.task, 'tracking', state, locale, v.observation)
          : undefined
    return { ...result(replyGuide ? { replyGuide, ...v } : v), ...toolCard(card, customCards) }
  }
  return (['watch', 'status', 'stop'] as const).map((action) =>
    defineTool({
      name: 'posttrain_assist_' + action,
      description:
        action === 'watch'
          ? 'Supply task or legacy assistanceId, never watchId. Observe an explicit remote training, deployment or evaluation task and subscribe to native status events in this ordinary conversation. Multiple tasks are supported. Project/task ids are locators; the current API account must be authorized. Never changes the conversation draft, scope or workbench association.'
          : action === 'status'
            ? 'Use at most one of task, watchId or legacy assistanceId. Explicit task reads fresh remote state even after stop. Ignore late events for stopped watchIds. No task selection or workbench association is changed. Specify a target when multiple tasks exist.'
            : 'Use at most one of task, watchId or legacy assistanceId. Stop only this conversation’s selected task subscription. Keeps the cloud task, ordinary conversation and other task subscriptions running.',
      parameters: selectors(action === 'watch'),
      modelParameters: Type.Object(
        {
          task: Type.Optional(targetSchema),
          ...(action === 'watch' ? {} : { watchId: Type.Optional(selectorId) }),
          assistanceId: Type.Optional(selectorId),
          locale: language,
        },
        {
          additionalProperties: false,
          description:
            action === 'watch'
              ? 'Exactly one of task or legacy assistanceId.'
              : 'At most one locator. Omit only for a single unambiguous subscription.',
        },
      ),
      meta: {
        isReadOnly: action === 'status',
        isDestructive: false,
        isConcurrencySafe: false,
        isOpenWorld: action !== 'stop',
        replay: action === 'status' ? 'safe' : 'idempotent',
        requiresApproval: 'never',
        deferLoading: false,
      },
      async execute(input, c) {
        const x = input as {
          task?: import('./monitor.js').TaskTarget
          watchId?: string
          assistanceId?: string
          locale?: 'en' | 'zh-CN'
        }
        if ([x.task, x.watchId, x.assistanceId].filter((v) => v !== undefined).length > 1)
          throw Error('ASSIST_TARGET_AMBIGUOUS')
        const rt = await runtime()
        if (action === 'status') {
          const view = x.assistanceId
            ? await rt.assist.status(c, true, c.signal, x.assistanceId, x.locale)
            : await rt.monitor.status(c, c.signal, x.watchId, x.task, x.locale)
          const response = report(view)
          c.signal.throwIfAborted()
          if ('details' in response && response.details) rt.monitor.reportingCard(c, view)
          return response
        }
        if (x.assistanceId)
          return report(
            action === 'watch'
              ? await rt.assist.watch(c, c.wake, c.signal, x.assistanceId, x.locale)
              : await rt.assist.stopFromSession(c, x.assistanceId),
            action === 'watch',
          )
        if (action === 'watch') {
          if (!x.task) throw Error('ASSIST_TASK_REQUIRED')
          return report(await rt.monitor.watch(c, c.wake, c.signal, taskTarget(x.task), x.locale), true)
        }
        return report(rt.monitor.stop(c, x.watchId, x.task))
      },
    }),
  )
}
export function assistanceServices(runtime: Runtime): ServiceDef[] {
  return [
    {
      name: 'posttrain.assist.preparehandoff',
      scope: 'profile',
      kind: 'query',
      inputSchema: {
        type: 'object',
        required: ['taskRef', 'locale'],
        properties: { taskRef: id, locale: { type: 'string', maxLength: 32 } },
        additionalProperties: false,
      },
      outputSchema: { type: 'object' },
      timeoutMs: 5000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (
          c.source !== 'client-web' ||
          ['agent', 'extension'].includes(c.actor.role) ||
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          typeof input.taskRef !== 'string' ||
          typeof input.locale !== 'string'
        )
          return { state: 'refused' }
        const { taskRef, locale } = input,
          rt = await runtime()
        c.signal.throwIfAborted()
        try {
          return await rt.auth.request(async (login) =>
            rt.assist.prepareHandoff(taskRef, consoleActor(c), login.epoch, locale),
          )
        } catch (error) {
          const code = isRequestError(error) ? error.code : error instanceof Error ? error.message : ''
          if (
            [
              'POSTTRAIN_LOGIN_REQUIRED',
              'POSTTRAIN_LOGIN_CHANGED',
              'ASSIST_ACCESS_DENIED',
              'ASSIST_STOPPED',
              'ASSIST_TASK_NOT_SUBMITTED',
            ].includes(code)
          )
            return { state: 'refused' }
          throw error
        }
      },
    },
    {
      name: 'posttrain.assist.start',
      scope: 'session',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        required: ['assistanceId'],
        properties: { assistanceId: id, locale },
        additionalProperties: false,
      },
      outputSchema: { type: 'object' },
      timeoutMs: 30000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (
          c.source !== 'client-web' ||
          ['agent', 'extension'].includes(c.actor.role) ||
          !c.session ||
          c.session.lane !== 'main' ||
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          typeof input.assistanceId !== 'string'
        )
          throw Error('ASSIST_ACCESS_DENIED')
        const id = input.assistanceId,
          sessionId = c.session.key,
          owner = consoleActor(c),
          rt = await runtime()
        const { handoff } = c
        if (handoff) {
          if (
            handoff.taskRef !== id ||
            handoff.sessionId !== sessionId ||
            typeof handoff.bindWake !== 'function'
          )
            throw Error('ASSIST_ACCESS_DENIED')
          return rt.assist.startHandoff({
            id,
            owner,
            sessionId,
            loginEpoch: rt.auth.require().epoch,
            locale: typeof input.locale === 'string' ? input.locale : undefined,
            wake: c.wake,
            bindWake: () => handoff.bindWake(),
            signal: c.signal,
          })
        }
        return rt.assist.kickoff(id, owner, sessionId, c.wake, c.signal)
      },
    },
    {
      name: 'posttrain.assist.inbox',
      scope: 'profile',
      kind: 'query',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      outputSchema: { type: 'object' },
      timeoutMs: 5000,
      maxResultBytes: 65536,
      async handler(_input, c) {
        if (c.source !== 'client-web' || ['agent', 'extension'].includes(c.actor.role))
          throw Error('ASSIST_ACCESS_DENIED')
        const rt = await runtime()
        try {
          return await rt.auth.request(async () => ({
            state: 'authenticated',
            items: rt.assist
              .all(consoleActor(c))
              .filter((row) => row.launchPending && row.launchProtocol === 'system-v1'),
          }))
        } catch (error) {
          if (
            isRequestError(error) &&
            ['POSTTRAIN_LOGIN_REQUIRED', 'POSTTRAIN_LOGIN_CHANGED'].includes(error.code)
          )
            return {
              state: error.code === 'POSTTRAIN_LOGIN_REQUIRED' ? 'logged-out' : 'login-changed',
              items: [],
            }
          throw error
        }
      },
    },
    {
      name: 'posttrain.assist.retry',
      scope: 'profile',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        required: ['workspaceId', 'assistanceId', 'loginEpoch'],
        properties: { workspaceId: id, assistanceId: id, loginEpoch: id },
        additionalProperties: false,
      },
      outputSchema: { type: 'object' },
      timeoutMs: 20000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (!c.admission || c.actor.role === 'extension') throw Error('ASSIST_ACCESS_DENIED')
        const { workspaceId, assistanceId, loginEpoch } = input as Record<string, string>
        const space = requireConsole(c, workspaceId),
          rt = await runtime()
        if (rt.auth.require().epoch !== loginEpoch) throw Error('POSTTRAIN_LOGIN_CHANGED')
        return rt.assist.retry(assistanceId, space.scope, consoleActor(c), workspaceId, loginEpoch, c.signal)
      },
    },
    {
      name: 'posttrain.assist.launch',
      scope: 'profile',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        required: ['workspaceId', 'assistanceId', 'stage'],
        properties: {
          workspaceId: id,
          assistanceId: id,
          stage: { enum: ['prepare', 'created', 'submitted', 'failed'] },
          locale: { enum: ['en', 'zh-CN'] },
          cwd: { type: 'string', minLength: 1, maxLength: 4096 },
          sessionId: { type: 'string', minLength: 1, maxLength: 512 },
        },
        additionalProperties: false,
      },
      outputSchema: { type: 'object' },
      timeoutMs: 10000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (!c.admission) throw Error('NATIVE_ADMISSION_REQUIRED')
        const x = input as {
            workspaceId: string
            assistanceId: string
            stage: Parameters<AssistCoordinator['launch']>[2]
            cwd?: string
            sessionId?: string
            locale?: string
          },
          space = requireConsole(c, x.workspaceId),
          a = (await runtime()).assist,
          owner = consoleActor(c)
        if (!a.list(space.scope, owner).some((r) => r.id === x.assistanceId))
          throw Error('ASSIST_ACCESS_DENIED')
        return a.launch(x.assistanceId, owner, x.stage, x.cwd, x.sessionId, x.locale)
      },
    },
  ]
}
