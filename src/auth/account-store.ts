import { createHash } from 'node:crypto'
import type { OwnedStore } from '@agnes/extension-api'

/** Only the original verified subject owns pre-upgrade, unprefixed records.
 * Never assign orphaned history to the next person who signs in.
 * Encode all 256 bits compactly to leave room under the Host key limit. */
export function accountStore(
  store: OwnedStore,
  subject: string,
  legacy: boolean,
  signal: AbortSignal,
): OwnedStore {
  if (!/^[a-f0-9]{64}$/.test(subject)) throw Error('INVALID_ACCOUNT_SUBJECT')
  const prefix = legacy ? '' : 'acct:' + Buffer.from(subject, 'hex').toString('base64url') + ':'
  function key(name: string) {
    signal.throwIfAborted()
    if (!name || name.startsWith('acct:') || name.startsWith('login:')) throw Error('INVALID_ACCOUNT_KEY')
    return prefix + name
  }
  return {
    get: (name) => store.get(key(name)),
    set: (name, value) => store.set(key(name), value),
    delete: (name) => store.delete(key(name)),
    scan(input) {
      // A partial legacy prefix must never enumerate the namespace or login metadata.
      if ('acct:'.startsWith(input.prefix) || 'login:'.startsWith(input.prefix))
        throw Error('INVALID_ACCOUNT_KEY')
      const page = store.scan({
        ...input,
        prefix: key(input.prefix),
        ...(input.cursor === undefined ? {} : { cursor: key(input.cursor) }),
      })
      return {
        rows: page.rows.map((row) => ({ key: row.key.slice(prefix.length), value: row.value })),
        ...(page.nextCursor ? { nextCursor: page.nextCursor.slice(prefix.length) } : {}),
      }
    },
    transaction(work, admission) {
      signal.throwIfAborted()
      return store.transaction(work, admission)
    },
  }
}

// A local preview keyed international records separately. Import missing entries once
// for the verified subject, preserving both the original records and any newer local values.
export function restoreRouteRecords(store: OwnedStore, subject: string, target: OwnedStore) {
  const digest = createHash('sha256')
    .update('intl:' + subject)
    .digest('base64url')
  const prefix = 'acct:' + digest + ':'
  const marker = 'login:merged:' + digest
  if (store.get(marker) || !store.scan({ prefix, limit: 1 }).rows.length) return
  store.transaction(() => {
    let cursor: string | undefined
    do {
      const page = store.scan({ prefix, limit: 64, ...(cursor ? { cursor } : {}) })
      for (const row of page.rows) {
        const name = row.key.slice(prefix.length)
        if (target.get(name) === undefined) target.set(name, row.value)
      }
      cursor = page.nextCursor
    } while (cursor)
    store.set(marker, true)
  })
}
