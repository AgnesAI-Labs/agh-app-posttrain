import { platformOrigin, type Region } from '../region.js'
import { createPublicKey, randomUUID } from 'node:crypto'
import { publicEvidence } from '../contracts/evidence.js'
/** Runtime-only one-shot material, tied to the current login and domain scope. */
export class ReceiptVault {
  private rows = new Map<
    string,
    { scope: string; epoch: string; expires: number; value: string; kind: string }
  >()
  clear() {
    this.rows.clear()
  }
  capture(
    scope: string,
    epoch: string,
    operation: string,
    raw: Record<string, unknown>,
    region: Region = 'cn',
  ) {
    const result = publicEvidence(raw) as Record<string, unknown>
    const value =
      operation === 'project-create'
        ? (raw.projectToken as { token?: unknown })?.token
        : ['artifact-download', 'artifact-sign'].includes(operation)
          ? (raw.download_url ?? raw.url)
          : undefined
    if (raw.projectToken) result.projectToken = publicEvidence(raw.projectToken)
    if (typeof value === 'string' && value.length) {
      const download = operation.startsWith('artifact-')
      if (download) {
        const u = new URL(value)
        if (
          u.protocol !== 'https:' ||
          u.username ||
          u.password ||
          !(u.origin === platformOrigin(region) || u.hostname.endsWith('.myqcloud.com'))
        )
          throw Error('ARTIFACT_DESTINATION_REFUSED')
      }
      for (const [k, v] of this.rows) if (v.expires < Date.now()) this.rows.delete(k)
      if (this.rows.size >= 32) throw Error('RECEIPT_VAULT_FULL')
      const id = randomUUID(),
        expires = Math.min(
          Date.now() + 300000,
          typeof raw.expires_at === 'string' ? Date.parse(raw.expires_at) : Infinity,
        )
      if (!Number.isFinite(expires) || expires <= Date.now()) throw Error('RECEIPT_EXPIRED_OR_DENIED')
      this.rows.set(id, { scope, epoch, value, expires, kind: download ? 'download' : 'credential' })
      result.receiptRef = id
      result.receiptExpiresAt = new Date(expires).toISOString()
      result.secretAvailable = true
    }
    return result
  }
  reveal(scope: string, epoch: string, id: string, publicKey: string) {
    const row = this.rows.get(id)
    if (!row || row.scope !== scope || row.epoch !== epoch || row.expires <= Date.now())
      throw Error('RECEIPT_EXPIRED_OR_DENIED')
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })
    if (key.asymmetricKeyType !== 'rsa' || Number(key.asymmetricKeyDetails?.modulusLength) < 4096)
      throw Error('RECEIPT_KEY_INVALID')
    // RSA-OAEP capacity at 4096 bits is 446 bytes. Encrypt an AES key, not arbitrary URL/token length.
    return { row, key, consume: () => this.rows.delete(id) }
  }
}
