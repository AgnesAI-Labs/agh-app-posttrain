import { platformOrigin, type Region } from '../region.js'
import { required } from '../contracts/required.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { AccountHistory, accountAlias, type AccountChoice, type HistoryEdit } from './history.js'
import { accountStore, restoreRouteRecords } from './account-store.js'
import { ReceiptVault } from './receipts.js'
import { tokenRoute, tokenRest } from './token-rest.js'
import { createDecipheriv, generateKeyPairSync, privateDecrypt, randomUUID, constants } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'
import { workbenchRest } from '../adapters/workbench-rest.js'
import { createPublicMcp } from '../adapters/public-mcp.js'
import { invoke } from '../queries/project.js'
import { RequestError, type RequestApi } from '../training/http.js'

export const LOGIN_REQUIRED = '请先点击左侧「后训练工作台」，填写 Token 并登录。'
export type LoginState = 'logged-out' | 'authenticated' | 'switching'
export type SealedToken = { challengeId: string; key: string; iv: string; data: string }
type Client = ReturnType<typeof createPublicMcp> & { rest: RequestApi }
type Channel = 'agent' | 'query' | 'effect'
export type Session = {
  scoped(store: OwnedStore): OwnedStore
  client: Client
  token: string
  region: Region
  subject: string
  controller: AbortController
  epoch: string
}
export class LoginSession {
  readonly receipts = new ReceiptVault()
  private current?: Session
  private history: AccountHistory
  private revision: string = randomUUID()
  private cached = new Map<string, string>()
  private cacheOwner?: string
  private changed() {
    this.revision = randomUUID()
    this.challenges.clear()
  }
  accounts(owner: string) {
    this.signal.throwIfAborted()
    return {
      revision: this.revision,
      items: this.history.list(owner, this.current, (id) => owner === this.cacheOwner && this.cached.has(id)),
    }
  }
  editAccount(owner: string, input: HistoryEdit) {
    return this.exclusive(async () => {
      this.signal.throwIfAborted()
      if (input.revision !== this.revision) throw Error('ACCOUNT_HISTORY_CHANGED')
      if (input.action === 'rename') this.checkAlias(input.alias)
      this.history.edit(owner, input, this.current)
      if (input.action === 'remove' && owner === this.cacheOwner) this.cached.delete(input.accountId)
      this.changed()
      return { updated: true }
    })
  }
  private checkAlias(value: string, token?: string) {
    const alias = accountAlias(value)
    if (
      alias &&
      [token, this.current?.token, ...this.cached.values()].some((secret) => secret && alias.includes(secret))
    )
      throw Error('ACCOUNT_ALIAS_INVALID')
    return alias
  }
  // Pin nested asynchronous calls to the login that admitted the outer call.
  private readonly requestScope = new AsyncLocalStorage<{ epoch: string; channel: Channel }>()
  private state: LoginState = 'logged-out'
  private message?: string
  private busy = false
  private serial = Promise.resolve()
  private challenges = new Map<string, { owner: string; expires: number; region: Region }>()
  private pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  private lifetime = new AbortController()
  constructor(
    private store: OwnedStore,
    private signal: AbortSignal,
    private connect: (token: string, signal: AbortSignal, region: Region) => Client = (
      token,
      signal,
      region,
    ) => ({
      ...createPublicMcp(() => token, signal, fetch, region),
      rest: workbenchRest(token, fetch, region),
    }),
    private prepareAccount?: (session: Session) => Promise<() => void>,
  ) {
    this.history = new AccountHistory(store)
    this.signal = AbortSignal.any([signal, this.lifetime.signal])
    // Retire only old, non-secret restore metadata. Never open or read a saved keychain item.
    store.transaction(() => {
      store.delete('login:remember')
      store.delete('login:installation')
    })
  }
  status() {
    return {
      state: this.state,
      region: this.current?.region ?? 'cn',
      authenticated: !!this.current,
      persistence: 'memory',
      busy: this.busy,
      message: this.message ?? null,
      subject: this.current?.subject ?? null,
      epoch: this.current?.epoch ?? null,
      ...(this.current ? {} : { instruction: LOGIN_REQUIRED }),
    }
  }
  require() {
    this.signal.throwIfAborted()
    const epoch = this.requestScope.getStore()?.epoch
    if (epoch && this.current?.epoch !== epoch) throw new RequestError('POSTTRAIN_LOGIN_CHANGED', 'rejected')
    if (!this.current) throw new RequestError('POSTTRAIN_LOGIN_REQUIRED', 'rejected')
    return this.current
  }
  async request<T>(
    work: (session: Session) => Promise<T>,
    channel: Channel = this.requestScope.getStore()?.channel ?? 'agent',
  ): Promise<T> {
    const session = this.require()
    const client = session.client
    try {
      const result = await this.requestScope.run({ epoch: session.epoch, channel }, work, session)
      if (this.current !== session) throw new RequestError('POSTTRAIN_LOGIN_CHANGED', 'unknown')
      return result
    } catch (e) {
      if (
        (e as { status?: number })?.status === 401 &&
        this.current === session &&
        session.client === client
      ) {
        this.message = 'Token 已失效，请重新登录。'
        for (const [id, token] of this.cached) if (token === session.token) this.cached.delete(id)
        this.challenges.clear()
        await this.clear()
      }
      throw e
    }
  }
  readonly api: RequestApi = (path, init = {}) =>
    this.request((s) => {
      const channel = this.requestScope.getStore()?.channel
      if (channel === 'query' && (init.method ?? 'GET') !== 'GET')
        throw new RequestError('REST_READ_ONLY', 'rejected')
      const options = {
        ...init,
        signal: AbortSignal.any([s.controller.signal, ...(init.signal ? [init.signal] : [])]),
      }
      if (tokenRoute(path)) {
        if (channel === 'agent') throw new RequestError('PUBLIC_MCP_ROUTE_NOT_SUPPORTED', 'rejected')
        return tokenRest(s.token, path, options, fetch, s.region)
      }
      return channel === 'agent' ? s.client.api(path, options) : s.client.rest(path, options)
    })
  challenge(owner: string, region: Region = 'cn') {
    platformOrigin(region)
    this.signal.throwIfAborted()
    const now = Date.now()
    for (const [key, value] of this.challenges) if (value.expires < now) this.challenges.delete(key)
    if (this.challenges.size >= 64) throw Error('LOGIN_BUSY')
    const id = randomUUID()
    this.challenges.set(id, { owner, region, expires: now + 120000 })
    return {
      challengeId: id,
      publicKey: this.pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    }
  }
  private unseal(owner: string, sealed: SealedToken, region: Region) {
    const challenge = this.challenges.get(sealed.challengeId)
    this.challenges.delete(sealed.challengeId)
    if (
      !challenge ||
      challenge.owner !== owner ||
      challenge.region !== region ||
      challenge.expires < Date.now()
    )
      throw Error('LOGIN_FORM_EXPIRED')
    try {
      const key = privateDecrypt(
        { key: this.pair.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
        Buffer.from(sealed.key, 'base64'),
      )
      const bytes = Buffer.from(sealed.data, 'base64'),
        iv = Buffer.from(sealed.iv, 'base64')
      if (key.length !== 32 || iv.length !== 12 || bytes.length < 17 || bytes.length > 16400) throw Error()
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAAD(Buffer.from(sealed.challengeId))
      decipher.setAuthTag(bytes.subarray(-16))
      const token = Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString(
        'utf8',
      )
      key.fill(0)
      if (!/^[A-Za-z0-9._~+/-]+=*$/.test(token) || token.length > 16384) throw Error()
      return token
    } catch {
      throw Error('LOGIN_TOKEN_INVALID')
    }
  }
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.busy) return Promise.reject(Error('LOGIN_BUSY'))
    this.busy = true
    const next = this.serial.then(async () => {
      try {
        return await work()
      } finally {
        this.busy = false
      }
    })
    this.serial = next.then(
      () => {},
      () => {},
    )
    return next
  }
  private async verify(token: string, region: Region, lifetime = this.signal) {
    const controller = new AbortController(),
      signal = AbortSignal.any([lifetime, controller.signal])
    const client = this.connect(token, signal, region)
    try {
      const identity = (await invoke(
        'research',
        'check_connection',
        {},
        (path, signal) =>
          client.rest(path, {
            signal: AbortSignal.any([required(signal, 'SIGNAL_REQUIRED'), AbortSignal.timeout(25000)]),
          }),
        signal,
      )) as { subject: string }
      const legacy = this.store.get('login:subject') === identity.subject
      const scoped = (store: OwnedStore) => accountStore(store, identity.subject, legacy, signal)
      return { client, token, region, subject: identity.subject, controller, epoch: randomUUID(), scoped }
    } catch (e) {
      controller.abort()
      await client.close()
      throw e
    }
  }
  private async changeRoute(owner: string, accountId: string, revision: string, region: Region) {
    const active = this.current
    if (
      !active ||
      owner !== this.cacheOwner ||
      active.region === region ||
      this.history.find(owner, accountId).subject !== active.subject
    )
      throw Error('ACCOUNT_HISTORY_CHANGED')
    const candidate = await this.verify(
      active.token,
      region,
      AbortSignal.any([this.signal, active.controller.signal]),
    )
    try {
      this.signal.throwIfAborted()
      if (this.current !== active || this.revision !== revision) throw Error('ACCOUNT_HISTORY_CHANGED')
      if (candidate.subject !== active.subject) throw Error('ACCOUNT_MISMATCH')
      this.history.remember(owner, candidate)
    } catch (e) {
      candidate.controller.abort()
      await candidate.client.close()
      throw e
    }
    // Only replace the transport. Workers, approvals and the current workspace retain their login epoch.
    const previous = active.client
    active.client = candidate.client
    active.region = region
    this.changed()
    await previous.close().catch(() => {})
    return this.status()
  }
  async login(owner: string, sealed?: SealedToken, choice: AccountChoice & { useCached?: boolean } = {}) {
    this.signal.throwIfAborted()
    return this.exclusive(async () => {
      const { accountId, useCached, quick, alias, region = 'cn' } = choice
      platformOrigin(region)
      const revision = this.revision
      if (
        (choice.revision !== undefined ||
          accountId !== undefined ||
          useCached ||
          quick ||
          alias !== undefined) &&
        choice.revision !== revision
      )
        throw Error('ACCOUNT_HISTORY_CHANGED')
      if (choice.useCurrent) {
        if (
          !accountId ||
          !choice.region ||
          sealed ||
          useCached !== undefined ||
          quick !== undefined ||
          alias !== undefined
        )
          throw Error('LOGIN_FORM_EXPIRED')
        return this.changeRoute(owner, accountId, revision, region)
      }
      if (useCached ? sealed || !accountId || quick !== undefined || alias !== undefined : !sealed)
        throw Error('LOGIN_FORM_EXPIRED')
      const target = accountId === undefined ? undefined : this.history.find(owner, accountId)
      if (target && target.subject === this.current?.subject) throw Error('ACCOUNT_CURRENT')
      const token = sealed
        ? this.unseal(owner, sealed, region)
        : owner === this.cacheOwner && target
          ? this.cached.get(target.id)
          : undefined
      if (!token) throw Error('ACCOUNT_TOKEN_EXPIRED')
      const label = alias === undefined ? undefined : this.checkAlias(alias, token)
      const invalidate = () => {
        if (target && owner === this.cacheOwner && this.cached.get(target.id) === token) {
          this.cached.delete(target.id)
          this.changed()
        }
      }
      const candidate = await this.verify(token, region).catch((e) => {
        if (e?.status === 401) {
          invalidate()
          throw Error('ACCOUNT_TOKEN_EXPIRED')
        }
        throw e
      })
      try {
        this.signal.throwIfAborted()
        if (revision !== this.revision) throw Error('ACCOUNT_HISTORY_CHANGED')
        if (target && target.subject !== candidate.subject) {
          invalidate()
          throw Error('ACCOUNT_MISMATCH')
        }
        restoreRouteRecords(this.store, candidate.subject, candidate.scoped(this.store))
        this.changed()
        await this.clear()
        this.signal.throwIfAborted()
        const start = await this.prepareAccount?.(candidate)
        this.signal.throwIfAborted()
        this.current = candidate
        this.state = 'authenticated'
        this.message = undefined
        this.requestScope.run({ epoch: candidate.epoch, channel: 'agent' }, () => start?.())
        if (owner !== this.cacheOwner) this.cached.clear()
        this.cacheOwner = owner
        try {
          const { id, evicted } = this.history.remember(owner, candidate, label)
          if (evicted) this.cached.delete(evicted)
          if (useCached || quick) this.cached.set(id, token)
          else this.cached.delete(id)
        } catch {
          this.cached.clear()
          this.message = '登录成功，未能保存账号历史，快速切换已关闭。'
        }
        this.changed()
        return this.status()
      } catch (e) {
        if (!this.current) this.state = 'logged-out'
        if (!this.current || this.current === candidate) {
          this.cached.clear()
          this.changed()
        }
        if (this.current === candidate) await this.clear()
        else {
          candidate.controller.abort()
          await candidate.client.close()
        }
        throw e
      }
    })
  }
  async logout(expectedEpoch?: string) {
    return this.exclusive(async () => {
      if (expectedEpoch !== undefined && this.current?.epoch !== expectedEpoch)
        throw Error('ACCOUNT_HISTORY_CHANGED')
      this.cached.clear()
      this.changed()
      await this.clear()
      this.message = undefined
      return this.status()
    })
  }
  private async clear(state: 'switching' | 'logged-out' = 'logged-out') {
    this.receipts.clear()
    const old = this.current
    this.current = undefined
    this.state = state
    if (old) {
      old.controller.abort()
      await old.client.close()
    }
  }
  async close() {
    this.lifetime.abort()
    this.cached.clear()
    this.changed()
    await this.clear()
    await this.serial
  }
}
