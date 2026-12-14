import {ReceiptVault} from './receipts.js'
import {tokenRoute,tokenRest} from './token-rest.js'
import { createDecipheriv, generateKeyPairSync, privateDecrypt, randomUUID, constants } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'
import { createPublicMcp } from '../adapters/public-mcp.js'
import { invoke } from '../queries/project.js'
import { RequestError, type RequestApi } from '../training/http.js'

export const LOGIN_REQUIRED = '请先点击左侧「后训练工作台」，填写 Token 并登录。'
export type LoginState = 'logged-out' | 'authenticated'
export type SealedToken = { challengeId: string; key: string; iv: string; data: string }
type Client = ReturnType<typeof createPublicMcp>
type Session = { client: Client; token: string; subject: string; controller: AbortController; epoch: string }
export class LoginSession {
  readonly receipts=new ReceiptVault()
  private current?: Session
  private state: LoginState = 'logged-out'
  private message?: string
  private busy = false
  private serial = Promise.resolve()
  private challenges = new Map<string, { owner: string; expires: number }>()
  private pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  private lifetime = new AbortController()
  constructor(private store: OwnedStore, private signal: AbortSignal,
    private connect: (token: string, signal: AbortSignal) => Client = (token, signal) => createPublicMcp(() => token, signal)) {
    this.signal = AbortSignal.any([signal, this.lifetime.signal])
    // Retire only old, non-secret restore metadata. Never open or read a saved keychain item.
    store.transaction(() => { store.delete('login:remember'); store.delete('login:installation') })
  }
  status() { return { state: this.state, authenticated: !!this.current, persistence: 'memory',
    busy: this.busy, message: this.message ?? null, subject: this.current?.subject ?? null,
    epoch: this.current?.epoch ?? null, instruction: LOGIN_REQUIRED } }
  require() { this.signal.throwIfAborted(); if (!this.current) throw new RequestError('POSTTRAIN_LOGIN_REQUIRED', 'rejected'); return this.current }
  async request<T>(work: (session: Session) => Promise<T>): Promise<T> {
    const session = this.require()
    try { const result = await work(session); if (this.current !== session) throw new RequestError('POSTTRAIN_LOGIN_CHANGED', 'unknown'); return result }
    catch (e) {
      if ((e as {status?: number})?.status === 401 && this.current === session) { await this.clear(); this.message = 'Token 已失效，请重新登录。' }
      throw e
    }
  }
  readonly api: RequestApi = (path, init = {}) => this.request(s => (tokenRoute(path)?tokenRest(s.token,path,{...init,signal:AbortSignal.any([s.controller.signal,...(init.signal?[init.signal]:[])])}):s.client.api(path, { ...init,
    signal: AbortSignal.any([s.controller.signal, ...(init.signal ? [init.signal] : [])]) })))
  challenge(owner: string) {
    this.signal.throwIfAborted()
    const now = Date.now()
    for (const [key, value] of this.challenges) if (value.expires < now) this.challenges.delete(key)
    if (this.challenges.size >= 64) throw Error('LOGIN_BUSY')
    const id = randomUUID(); this.challenges.set(id, { owner, expires: now + 120000 })
    return { challengeId: id, publicKey: this.pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }
  }
  private unseal(owner: string, sealed: SealedToken) {
    const challenge = this.challenges.get(sealed.challengeId); this.challenges.delete(sealed.challengeId)
    if (!challenge || challenge.owner !== owner || challenge.expires < Date.now()) throw Error('LOGIN_FORM_EXPIRED')
    try {
      const key = privateDecrypt({ key: this.pair.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(sealed.key, 'base64'))
      const bytes = Buffer.from(sealed.data, 'base64'), iv = Buffer.from(sealed.iv, 'base64')
      if (key.length !== 32 || iv.length !== 12 || bytes.length < 17 || bytes.length > 16400) throw Error()
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAAD(Buffer.from(sealed.challengeId)); decipher.setAuthTag(bytes.subarray(-16))
      const token = Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString('utf8')
      key.fill(0)
      if (!/^[A-Za-z0-9._~+\/-]+=*$/.test(token) || token.length > 16384) throw Error()
      return token
    } catch { throw Error('LOGIN_TOKEN_INVALID') }
  }
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.busy) return Promise.reject(Error('LOGIN_BUSY'))
    this.busy = true
    const next = this.serial.then(async () => { try { return await work() } finally { this.busy = false } })
    this.serial = next.then(() => {}, () => {}); return next
  }
  private async verify(token: string) {
    const controller = new AbortController(), signal = AbortSignal.any([this.signal, controller.signal])
    const client = this.connect(token, signal)
    try {
      const identity = await invoke('research', 'check_connection', {}, (path, signal) => client.api(path, {signal:AbortSignal.any([signal!,AbortSignal.timeout(25000)])}), signal) as {subject:string}
      // A profile's existing drafts, immutable requests and history must never be rebound to a different account.
      const bound = this.store.get('login:subject')
      if (bound && bound !== identity.subject) throw Error('LOGIN_ACCOUNT_MISMATCH')
      return { client, token, subject: identity.subject, controller, epoch: randomUUID() }
    } catch (e) { controller.abort(); await client.close(); throw e }
  }
  async login(owner: string, sealed: SealedToken) {
    this.signal.throwIfAborted()
    const token = this.unseal(owner, sealed)
    return this.exclusive(async () => {
      const candidate = await this.verify(token)
      try {
        this.signal.throwIfAborted()
        await this.clear()
        this.signal.throwIfAborted()
        this.store.set('login:subject', candidate.subject)
        this.current = candidate; this.state = 'authenticated'; this.message = undefined
        return this.status()
      } catch (e) { candidate.controller.abort(); await candidate.client.close(); throw e }
    })
  }
  async logout() {
    return this.exclusive(async () => {
      await this.clear(); this.challenges.clear(); this.message = undefined
      return this.status()
    })
  }
  private async clear() {
    this.receipts.clear(); const old = this.current; this.current = undefined; this.state = 'logged-out'; if (old) { old.controller.abort(); await old.client.close() } }
  async close() { this.lifetime.abort(); this.challenges.clear(); await this.clear(); await this.serial }
}
