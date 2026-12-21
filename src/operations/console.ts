import { required } from '../contracts/required.js'
import { createHash, randomUUID } from 'node:crypto'
import type { ServiceContext, ServiceDef } from '@agnes/extension-api'

/** These are plugin domain workspaces, not Host sessions or filesystem workspaces. */
export type ConsoleWorkspace = {
  id: string
  scope: string
  owner: string
  title: string
  createdAt: string
  sourceSessionId?: string
  lastProjectId?: string
}
export const consoleActor = (c: Pick<ServiceContext, 'actor'>) =>
  createHash('sha256')
    .update(JSON.stringify([c.actor.id, c.actor.org]))
    .digest('hex')
const prefix = 'console-space:'
export function requireConsole(c: ServiceContext, workspaceId: string): ConsoleWorkspace {
  if (c.source !== 'client-web' || c.actor.role === 'agent' || !c.store) throw Error('CONSOLE_ACCESS_DENIED')
  const row = c.store.get(prefix + workspaceId) as ConsoleWorkspace | undefined
  if (!row || row.owner !== consoleActor(c)) throw Error('CONSOLE_ACCESS_DENIED')
  return row
}
// Verify the saved pointer against the account-scoped service store before resuming.
export function defaultWorkspaceId(c: ServiceContext) {
  const actor = consoleActor(c)
  const saved = c.store?.get('console-default:' + actor)
  if (typeof saved !== 'string' || !/^[a-f0-9-]{36}$/.test(saved)) return
  const space = c.store?.get(prefix + saved) as ConsoleWorkspace | undefined
  if (space?.id === saved && space.owner === actor && !space.sourceSessionId) return saved
}

export function consoleSpaces(c: ServiceContext): ConsoleWorkspace[] {
  if (c.source !== 'client-web' || c.actor.role === 'agent' || !c.store) throw Error('CONSOLE_ACCESS_DENIED')
  const rows: ConsoleWorkspace[] = []
  let cursor: string | undefined
  do {
    const page = c.store.scan({ prefix, limit: 128, ...(cursor ? { cursor } : {}) })
    for (const row of page.rows) {
      const value = row.value as ConsoleWorkspace
      if (value.owner === consoleActor(c)) rows.push(value)
    }
    cursor = page.nextCursor
  } while (cursor)
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 64)
}
function register(c: ServiceContext, scope: string, title: string, sourceSessionId?: string) {
  const all = consoleSpaces(c),
    existing = all.find((row) => row.scope === scope)
  if (existing) return existing
  if (all.length >= 64) throw Error('CONSOLE_WORKSPACE_LIMIT')
  const row: ConsoleWorkspace = {
    id: randomUUID(),
    scope,
    owner: consoleActor(c),
    title,
    createdAt: new Date().toISOString(),
    ...(sourceSessionId ? { sourceSessionId } : {}),
  }
  required(c.store, 'STORE_UNAVAILABLE').set(prefix + row.id, row)
  return row
}
const outputSchema = { type: 'object' },
  policy = {
    isDestructive: false,
    isOpenWorld: false,
    replay: 'idempotent' as const,
    requiresApproval: 'never' as const,
    approvalScopes: [],
  }
export function consoleServices(): ServiceDef[] {
  return [
    {
      name: 'posttrain.console.list',
      scope: 'profile',
      kind: 'query',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      outputSchema,
      timeoutMs: 5000,
      maxResultBytes: 65536,
      async handler(_input, c) {
        return { workspaces: consoleSpaces(c) }
      },
    },
    {
      name: 'posttrain.console.open',
      scope: 'profile',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      outputSchema,
      timeoutMs: 5000,
      maxResultBytes: 4096,
      async handler(_input, c) {
        if (!c.admission) throw Error('CONSOLE_ADMISSION_REQUIRED')
        consoleSpaces(c) // Enforce the authenticated actor before reading the default pointer.
        const workspace = required(c.store, 'STORE_UNAVAILABLE').transaction(() => {
          const key = `console-default:${consoleActor(c)}`,
            saved = required(c.store, 'STORE_UNAVAILABLE').get(key)
          const spaces = consoleSpaces(c).filter((row) => !row.sourceSessionId)
          const row =
            spaces.find((row) => row.id === saved) ??
            spaces[0] ??
            register(c, `plan:console:${randomUUID()}`, '后训练工作台')
          required(c.store, 'STORE_UNAVAILABLE').set(key, row.id)
          return row
        })
        return { workspace }
      },
    },
    {
      name: 'posttrain.console.selectproject',
      scope: 'profile',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        required: ['workspaceId', 'projectId'],
        properties: {
          workspaceId: { type: 'string', pattern: '^[a-f0-9-]{36}$' },
          projectId: { type: 'string', pattern: '^([a-fA-F0-9-]{36})?$' },
        },
        additionalProperties: false,
      },
      outputSchema,
      timeoutMs: 5000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (!c.admission || c.actor.role === 'extension') throw Error('CONSOLE_ADMISSION_REQUIRED')
        const { workspaceId, projectId } = input as { workspaceId: string; projectId: string }
        const row = requireConsole(c, workspaceId)
        // Local preference only. Project access is always checked against the live directory.
        required(c.store, 'STORE_UNAVAILABLE').set(prefix + row.id, { ...row, lastProjectId: projectId })
        return { saved: true }
      },
    },
    {
      name: 'posttrain.console.create',
      scope: 'profile',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        required: ['title'],
        properties: { title: { type: 'string', minLength: 1, maxLength: 80 } },
        additionalProperties: false,
      },
      outputSchema,
      timeoutMs: 5000,
      maxResultBytes: 4096,
      async handler(input, c) {
        if (!c.admission) throw Error('CONSOLE_ADMISSION_REQUIRED')
        const title = String((input as { title: string }).title).trim()
        if (!title) throw Error('CONSOLE_TITLE_REQUIRED')
        return { workspace: register(c, `plan:console:${randomUUID()}`, title) }
      },
    },
  ]
}
