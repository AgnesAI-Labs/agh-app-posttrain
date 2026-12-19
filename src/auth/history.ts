import { hasControl } from '../contracts/control-characters.js'
import { randomUUID } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'

type Entry = { id: string; subject: string; alias: string; lastUsedAt: number }
export type HistoryEdit = { accountId: string; revision: string } & (
  | { action: 'rename'; alias: string }
  | { action: 'remove' }
)
export type AccountChoice = { accountId?: string; revision?: string; alias?: string; quick?: boolean }

// The root store belongs to the plugin profile. The login: namespace is invisible
// to accountStore (including its legacy, unprefixed view).
// loginServices supplies a digest of the trusted actor, never a client-provided ID.
const key = (owner: string) => 'login:history:v1:' + owner
const limit = 10
export function accountAlias(value: string) {
  if (
    typeof value !== 'string' ||
    value.length > 24 ||
    hasControl(value) ||
    /[\u202a-\u202e\u2066-\u2069]/.test(value)
  )
    throw Error('ACCOUNT_ALIAS_INVALID')
  return value.trim()
}
export class AccountHistory {
  constructor(private store: OwnedStore) {}
  private rows(owner: string): Entry[] {
    const value = this.store.get(key(owner)) ?? []
    if (
      !Array.isArray(value) ||
      value.length > limit ||
      !value.every(
        (r) =>
          r &&
          typeof r === 'object' &&
          !Array.isArray(r) &&
          typeof r.id === 'string' &&
          /^[a-f0-9-]{36}$/.test(r.id) &&
          typeof r.subject === 'string' &&
          /^[a-f0-9]{64}$/.test(r.subject) &&
          Number.isSafeInteger(r.lastUsedAt) &&
          typeof r.alias === 'string' &&
          accountAlias(r.alias) === r.alias,
      )
    )
      throw Error('ACCOUNT_HISTORY_UNAVAILABLE')
    return value as Entry[]
  }
  list(owner: string, current: string | undefined, cached: (id: string) => boolean) {
    return this.rows(owner)
      .map(({ id, subject, alias, lastUsedAt }) => ({
        id,
        alias,
        lastUsedAt,
        maskedId: subject.slice(0, 8) + '…' + subject.slice(-4),
        state: subject === current ? 'current' : cached(id) ? 'quick' : 'verify',
      }))
      .sort((a, b) => Number(b.state === 'current') - Number(a.state === 'current'))
  }
  find(owner: string, id: string) {
    const entry = this.rows(owner).find((r) => r.id === id)
    if (!entry) throw Error('ACCOUNT_HISTORY_CHANGED')
    return entry
  }
  remember(owner: string, subject: string, alias?: string) {
    return this.store.transaction(() => {
      const rows = this.rows(owner)
      const prior = rows.find((r) => r.subject === subject)
      const entry = {
        id: prior?.id ?? randomUUID(),
        subject,
        alias: prior?.alias || alias || '',
        lastUsedAt: Date.now(),
      }
      const next = [entry, ...rows.filter((r) => r.subject !== subject)]
      this.store.set(key(owner), next.slice(0, limit))
      return { id: entry.id, evicted: next[limit]?.id }
    })
  }
  edit(owner: string, change: HistoryEdit, current?: string) {
    this.store.transaction(() => {
      const rows = this.rows(owner),
        entry = rows.find((r) => r.id === change.accountId)
      if (!entry) throw Error('ACCOUNT_HISTORY_CHANGED')
      if (change.action === 'remove') {
        if (entry.subject === current) throw Error('ACCOUNT_CURRENT')
        this.store.set(
          key(owner),
          rows.filter((r) => r !== entry),
        )
      } else if (change.action === 'rename') {
        const alias = accountAlias(change.alias)
        this.store.set(
          key(owner),
          rows.map((r) => (r === entry ? { ...entry, alias } : r)),
        )
      } else throw Error('ACCOUNT_HISTORY_CHANGED')
    })
  }
}
