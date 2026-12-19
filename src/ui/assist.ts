import { serviceReply } from './view-data.js'
import type { ClientContext } from '@agnes/web-client'
import type { Row } from './view-data.js'
export function conversationHref(id: string) {
  const url = new URL(window.location.href)
  for (const key of ['page', 'pagePackage', 'new', 'workspaceId']) url.searchParams.delete(key)
  url.searchParams.set('session', id)
  return url.pathname + url.search + url.hash
}
function canLaunchWithSdk(ctx: ClientContext) {
  return (
    typeof ctx.agnes?.workspace?.list === 'function' &&
    typeof ctx.agnes?.workspace?.ensure === 'function' &&
    typeof ctx.agnes?.createSession === 'function' &&
    typeof ctx.agnes?.session?.list === 'function' &&
    typeof ctx.agnes?.session?.rename === 'function'
  )
}
export function canLaunchAssistance(ctx: ClientContext) {
  return Boolean(ctx.profile.handoffs) || canLaunchWithSdk(ctx)
}
export async function recoverAcceptedTask(
  ctx: ClientContext,
  workspaceId: string,
  original: { operationId: string; input: { ticketId: string } },
  valid: () => boolean,
  maxReads = 11,
) {
  const input = { workspaceId, ticketId: original.input.ticketId, operationId: original.operationId }
  for (let reads = 0; ; reads++) {
    if (!valid()) throw Error('ASSIST_CONTEXT_CHANGED')
    const result = await ctx.profile.services.query('posttrain.assist.recoverhandoff', input)
    if (!valid()) throw Error('ASSIST_CONTEXT_CHANGED')
    if (!result || typeof result !== 'object' || !('state' in result))
      throw Error('ASSIST_RECEIPT_UNAVAILABLE')
    switch (result.state) {
      case 'accepted': {
        const row = 'assistance' in result ? result.assistance : null
        if (!row || typeof row !== 'object' || !('id' in row) || typeof row.id !== 'string')
          throw Error('ASSIST_RECEIPT_UNAVAILABLE')
        return { state: 'accepted', assistance: { id: row.id, launchProtocol: 'host-v1' } } as const
      }
      case 'refused':
      case 'unknown':
        return { state: result.state }
      case 'pending':
        if (reads + 1 >= maxReads) return { state: result.state }
        await new Promise<void>((resolve) => setTimeout(resolve, 500))
        break
      default:
        throw Error('ASSIST_RECEIPT_UNAVAILABLE')
    }
  }
}
export async function handoffAcceptedTask(
  ctx: ClientContext,
  workspaceId: string,
  row: { id: string; launchProtocol?: string },
  valid: () => boolean,
  { maxReads = 21, delay = () => new Promise<void>((resolve) => setTimeout(resolve, 500)) } = {},
) {
  if (row.launchProtocol !== 'host-v1')
    return { state: 'completed', sessionId: await handoffAssistance(ctx, workspaceId, row, valid) } as const
  const api = ctx.profile.handoffs
  if (!api) throw Error('ASSIST_CLIENT_UNAVAILABLE')
  const operationId = row.id
  const check = () => {
    if (!valid()) throw Error('ASSIST_CONTEXT_CHANGED')
  }
  const started = new Set<string>()
  for (let reads = 1; ; reads++) {
    check()
    let receipt = await api.readOperation('assist', operationId)
    check()
    if (
      receipt.code &&
      !started.has(receipt.code) &&
      ((receipt.state === 'pending' && receipt.code === 'HANDOFF_RETRY_START') ||
        (receipt.state === 'refused' && ['HANDOFF_NOT_FOUND', 'HANDOFF_WAKE_FAILED'].includes(receipt.code)))
    ) {
      started.add(receipt.code)
      receipt = await api.start('assist', { taskRef: row.id }, { operationId })
      check()
    }
    if (reads >= maxReads || (receipt.state !== 'pending' && receipt.state !== 'queued')) return receipt
    await delay()
  }
}
const launches = new WeakMap<ClientContext, Map<string, Promise<string>>>()
export function assistanceWorkspace(items: Row[]) {
  const available = items.filter((r) => r.available && r.managedRole !== 'legacy')
  return available.find((r) => r.name === 'Post-training' && !r.kind)
}
/** New, stable ordinary chat per task; never reads or rebinds the currently selected conversation. */
export function handoffAssistance(
  ctx: ClientContext,
  workspaceId: string,
  row: Row,
  valid: () => boolean = () => true,
): Promise<string> {
  if (!row.id || !canLaunchWithSdk(ctx)) return Promise.reject(Error('ASSIST_CLIENT_UNAVAILABLE'))
  let active = launches.get(ctx)
  if (!active) {
    active = new Map()
    launches.set(ctx, active)
  }
  const prior = active.get(row.id)
  if (prior) return prior
  const launchId = row.id
  const work = (async () => {
    const login = serviceReply(await ctx.profile.services.query('posttrain.auth.status', {}))
    const current = async () => {
      if (!valid()) throw Error('ASSIST_CONTEXT_CHANGED')
      const status = serviceReply(await ctx.profile.services.query('posttrain.auth.status', {}))
      if (
        !valid() ||
        ctx.availability.getSnapshot()?.availability !== 'active' ||
        !status.authenticated ||
        status.epoch !== login.epoch
      )
        throw Error('ASSIST_CONTEXT_CHANGED')
    }
    await current()
    async function stage(stage: string, extra: Row = {}) {
      const id = crypto.randomUUID(),
        input = { workspaceId, assistanceId: row.id, stage, ...extra }
      let receipt = serviceReply(
        await ctx.profile.services.effect('posttrain.assist.launch', input, {
          operationId: id,
        }),
      )
      while (receipt.state === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 250))
        receipt = serviceReply(await ctx.profile.services.readOperation('posttrain.assist.launch', id))
      }
      if (receipt.state !== 'completed') throw Error(receipt.code ?? 'ASSIST_LAUNCH_FAILED')
      return receipt.output as Row
    }
    try {
      const catalogue = await ctx.agnes.workspace.list(),
        workspace = assistanceWorkspace(catalogue.items)
      const project = workspace ?? (await ctx.agnes.workspace.ensure('Post-training')).workspace
      if (project?.name !== 'Post-training' || !project.available) throw Error('ASSIST_WORKSPACE_UNAVAILABLE')
      const planned = await stage('prepare', {
        cwd: project.path,
        locale: ctx.locale.getSnapshot() === 'zh-CN' ? 'zh-CN' : 'en',
      })
      if (planned.alreadyQueued) return planned.sessionId
      await current()
      const session = await ctx.agnes.createSession({
        cwd: planned.cwd,
        sessionKey: planned.sessionId,
        agent: planned.agent,
      })
      if (session.id !== planned.sessionId) throw Error('ASSIST_CONVERSATION_CONFLICT')
      await current()
      // System events have no user prompt from which the sidebar can recover a name. Persist one
      // using the native preference owner, and never overwrite an existing (including user) title.
      const page = await ctx.agnes.session.list({ q: { text: session.id }, limit: 10 })
      const metadata = page.items.find((item: Row) => item.sessionId === session.id)
      if (!metadata) throw Error('ASSIST_CONVERSATION_UNAVAILABLE')
      if (!metadata.title) {
        if (typeof planned.title !== 'string' || !planned.title.trim())
          throw Error('ASSIST_TITLE_UNAVAILABLE')
        await current()
        await ctx.agnes.session.rename(session.id, planned.title)
      }
      await stage('created', { sessionId: session.id })
      await current()
      const started = serviceReply(
        await ctx.agnes.services.effect(
          'posttrain.assist.start',
          { assistanceId: row.id, loginEpoch: login.epoch },
          { operationId: planned.startCommandId ?? row.id, sessionId: session.id },
        ),
      )
      if ((started?.queued ?? started?.output?.queued) !== true) throw Error('ASSIST_START_UNCONFIRMED')
      await stage('submitted', { sessionId: session.id })
      return session.id
    } catch (error) {
      await stage('failed').catch(() => {})
      throw error
    }
  })().finally(() => active.delete(launchId))
  active.set(row.id, work)
  return work
}
/** Recovery of unfinished launch commands only; no chat history, notifications or subscription controls. */
export function followAssistanceLaunches(ctx: ClientContext) {
  if (!canLaunchWithSdk(ctx)) return () => {}
  let live = true,
    timer: ReturnType<typeof setTimeout> | undefined
  const retry = new Map<string, { count: number; at: number }>()
  const read = async () => {
    if (!live) return
    try {
      if (ctx.availability.getSnapshot()?.availability !== 'active') return
      const result = serviceReply(await ctx.profile.services.query('posttrain.assist.inbox', {}))
      if (!live) return
      if (['logged-out', 'login-changed'].includes(result.state ?? '')) {
        retry.clear()
        return
      }
      const pending = (result.items ?? [])
        .filter((item): item is Row & { id: string; workspaceId: string } => !!item.id && !!item.workspaceId)
        .filter(
          (r: Row) =>
            r.launchPending &&
            r.launchProtocol === 'system-v1' &&
            !['stopped', 'archived'].includes(r.state ?? ''),
        )
      const ids = new Set(pending.map((r: Row) => r.id))
      for (const id of retry.keys()) if (!ids.has(id)) retry.delete(id)
      for (const row of pending) {
        const prior = retry.get(row.id)
        if (prior && (prior.count >= 3 || Date.now() - prior.at <= 15000)) continue
        retry.set(row.id, { count: (prior?.count ?? 0) + 1, at: Date.now() })
        try {
          await handoffAssistance(ctx, row.workspaceId, row, () => live)
          retry.delete(row.id)
        } catch {}
      }
    } catch {
    } finally {
      if (live) timer = setTimeout(() => void read(), 5000)
    }
  }
  void read()
  return () => {
    live = false
    clearTimeout(timer)
  }
}
