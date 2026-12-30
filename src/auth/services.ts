import { regions, type Region } from '../region.js'
import { createCipheriv, randomBytes, publicEncrypt, constants } from 'node:crypto'
import { requireConsole, defaultWorkspaceId } from '../operations/console.js'
import { createHash } from 'node:crypto'
import type { ServiceContext, ServiceDef } from '@agnes/extension-api'
import type { LoginSession, SealedToken } from './session.js'
import type { AccountChoice, HistoryEdit } from './history.js'
const id = { type: 'string', pattern: '^[a-f0-9-]{36}$' }
const alias = { type: 'string', maxLength: 24 }
function failure(e: unknown) {
  const code = (e as Error)?.message
  return {
    state: 'failed',
    code: [
      'LOGIN_FORM_EXPIRED',
      'LOGIN_TOKEN_INVALID',
      'LOGIN_BUSY',
      'ACCOUNT_ALIAS_INVALID',
      'ACCOUNT_MISMATCH',
      'ACCOUNT_HISTORY_CHANGED',
      'ACCOUNT_TOKEN_EXPIRED',
      'ACCOUNT_CURRENT',
    ].includes(code)
      ? code
      : 'LOGIN_VERIFICATION_FAILED',
  }
}
const region = { type: 'string', enum: [...regions] }
const object = { type: 'object', properties: {}, additionalProperties: false } as const
const policy = {
  isDestructive: false,
  isOpenWorld: false,
  replay: 'never' as const,
  requiresApproval: 'never' as const,
  approvalScopes: [],
}
function owner(c: ServiceContext) {
  if (c.source !== 'client-web' || c.actor.role === 'agent' || c.actor.role === 'extension' || !c.actor.id)
    throw Error('LOGIN_OWNER_REQUIRED')
  return createHash('sha256')
    .update(JSON.stringify([c.actor.id, c.actor.org]))
    .digest('hex')
}
export function loginServices(runtime: () => Promise<{ auth: LoginSession }>): ServiceDef[] {
  const common = {
    scope: 'profile' as const,
    outputSchema: { type: 'object' },
    timeoutMs: 30000,
    maxResultBytes: 8192,
  }
  return [
    {
      ...common,
      name: 'posttrain.auth.receipt',
      kind: 'query',
      maxResultBytes: 65536,
      inputSchema: {
        type: 'object',
        required: ['workspaceId', 'receiptRef', 'publicKey'],
        properties: {
          workspaceId: { type: 'string', pattern: '^[a-f0-9-]{36}$' },
          receiptRef: { type: 'string', pattern: '^[a-f0-9-]{36}$' },
          publicKey: { type: 'string', maxLength: 2048 },
        },
        additionalProperties: false,
      },
      async handler(input, c) {
        owner(c)
        const a = input as { workspaceId: string; receiptRef: string; publicKey: string },
          auth = (await runtime()).auth,
          s = auth.require(),
          space = requireConsole({ ...c, store: c.store && s.scoped(c.store) }, a.workspaceId)
        const { row, key, consume } = auth.receipts.reveal(space.scope, s.epoch, a.receiptRef, a.publicKey),
          aes = randomBytes(32),
          iv = randomBytes(12),
          cipher = createCipheriv('aes-256-gcm', aes, iv)
        cipher.setAAD(Buffer.from(a.receiptRef))
        const data = Buffer.concat([cipher.update(row.value), cipher.final(), cipher.getAuthTag()])
        const encrypted = publicEncrypt(
          { key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
          aes,
        )
        aes.fill(0)
        consume()
        return {
          kind: row.kind,
          key: encrypted.toString('base64'),
          iv: iv.toString('base64'),
          data: data.toString('base64'),
          expiresAt: row.expires,
        }
      },
    },
    {
      ...common,
      name: 'posttrain.auth.status',
      kind: 'query',
      inputSchema: object,
      async handler(_input, c) {
        owner(c)
        const { auth } = await runtime()
        const status = auth.status()
        if (!status.authenticated || !c.store || status.state !== 'authenticated') return status
        const id = defaultWorkspaceId({ ...c, store: auth.require().scoped(c.store) })
        return id ? { ...status, defaultWorkspaceId: id } : status
      },
    },
    {
      ...common,
      name: 'posttrain.auth.accounts',
      kind: 'query',
      inputSchema: object,
      async handler(_input, c) {
        const actor = owner(c)
        return (await runtime()).auth.accounts(actor)
      },
    },
    {
      ...common,
      name: 'posttrain.auth.history',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        required: ['accountId', 'revision', 'action'],
        properties: {
          accountId: id,
          revision: id,
          action: { type: 'string', enum: ['rename', 'remove'] },
          alias,
        },
        additionalProperties: false,
      },
      async handler(input, c) {
        const actor = owner(c)
        if (!c.admission) throw Error('LOGIN_ADMISSION_REQUIRED')
        try {
          return await (await runtime()).auth.editAccount(actor, input as HistoryEdit)
        } catch (e) {
          return failure(e)
        }
      },
    },
    {
      ...common,
      name: 'posttrain.auth.challenge',
      kind: 'query',
      inputSchema: { ...object, properties: { region } },
      async handler(input, c) {
        return (await runtime()).auth.challenge(owner(c), (input as { region?: Region }).region)
      },
    },
    {
      ...common,
      name: 'posttrain.auth.login',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: {
        type: 'object',
        properties: {
          accountId: id,
          revision: id,
          alias,
          region,
          quick: { type: 'boolean' },
          useCached: { type: 'boolean' },
          useCurrent: { type: 'boolean' },
          sealed: {
            type: 'object',
            required: ['challengeId', 'key', 'iv', 'data'],
            properties: {
              challengeId: { type: 'string', pattern: '^[a-f0-9-]{36}$' },
              key: { type: 'string', maxLength: 1024 },
              iv: { type: 'string', maxLength: 32 },
              data: { type: 'string', maxLength: 22000 },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      async handler(input, c) {
        const actor = owner(c)
        if (!c.admission) throw Error('LOGIN_ADMISSION_REQUIRED')
        const { sealed, ...choice } = input as AccountChoice & { sealed?: SealedToken; useCached?: boolean }
        try {
          return await (await runtime()).auth.login(actor, sealed, choice)
        } catch (e) {
          return failure(e)
        }
      },
    },
    {
      ...common,
      name: 'posttrain.auth.logout',
      kind: 'effect',
      effectPolicy: policy,
      inputSchema: { ...object, properties: { epoch: id } },
      async handler(_input, c) {
        owner(c)
        if (!c.admission) throw Error('LOGIN_ADMISSION_REQUIRED')
        return await (await runtime()).auth.logout((_input as { epoch?: string }).epoch)
      },
    },
  ]
}
