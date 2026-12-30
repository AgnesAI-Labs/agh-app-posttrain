import type { Region } from '../region.js'
import { hasControl } from '../contracts/control-characters.js'
import { randomUUID } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'

type Account = { subject: string; region: Region }
const sameAccount = (a: Account, b?: Account) => a.subject === b?.subject
type Entry = Account & { id: string; alias: string; lastUsedAt: number }
export type HistoryEdit = { accountId: string; revision: string } & (
  | { action: 'rename'; alias: string }
  | { action: 'remove' }
)
export type AccountChoice = {
  region?: Region
  useCurrent?: boolean
  accountId?: string
  revision?: string
  alias?: string
  quick?: boolean
}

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
          (r.region === undefined || r.region === 'cn' || r.region === 'intl') &&
          typeof r.subject === 'string' &&
          /^[a-f0-9]{64}$/.test(r.subject) &&
          Number.isSafeInteger(r.lastUsedAt) &&
          typeof r.alias === 'string' &&
          accountAlias(r.alias) === r.alias,
      )
    )
      throw Error('ACCOUNT_HISTORY_UNAVAILABLE')
    // Older builds could store the same subject twice. Rows are newest first.
    const unique = new Map<string, Entry>()
    for (const row of value as Entry[]) {
      const prior = unique.get(row.subject)
      if (!prior) unique.set(row.subject, { ...row, region: row.region ?? 'cn' })
      else if (!prior.alias) prior.alias = row.alias
    }
    return [...unique.values()]
  }
  list(owner: string, current: Account | undefined, cached: (id: string) => boolean) {
    return this.rows(owner)
      .map(({ id, subject, region, alias, lastUsedAt }) => ({
        region,
        id,
        alias,
        lastUsedAt,
        maskedId: subject.slice(0, 8) + '…' + subject.slice(-4),
        state: sameAccount({ subject, region }, current) ? 'current' : cached(id) ? 'quick' : 'verify',
      }))
      .sort((a, b) => Number(b.state === 'current') - Number(a.state === 'current'))
  }
  find(owner: string, id: string) {
    const entry = this.rows(owner).find((r) => r.id === id)
    if (!entry) throw Error('ACCOUNT_HISTORY_CHANGED')
    return entry
  }
  remember(owner: string, account: Account, alias?: string) {
    return this.store.transaction(() => {
      const rows = this.rows(owner)
      const prior = rows.find((r) => sameAccount(r, account))
      const entry = {
        id: prior?.id ?? randomUUID(),
        subject: account.subject,
        region: account.region,
        alias: prior?.alias || alias || '',
        lastUsedAt: Date.now(),
      }
      const next = [entry, ...rows.filter((r) => r !== prior)]
      this.store.set(key(owner), next.slice(0, limit))
      return { id: entry.id, evicted: next[limit]?.id }
    })
  }
  edit(owner: string, change: HistoryEdit, current?: Account) {
    this.store.transaction(() => {
      const rows = this.rows(owner),
        entry = rows.find((r) => r.id === change.accountId)
      if (!entry) throw Error('ACCOUNT_HISTORY_CHANGED')
      if (change.action === 'remove') {
        if (sameAccount(entry, current)) throw Error('ACCOUNT_CURRENT')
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
