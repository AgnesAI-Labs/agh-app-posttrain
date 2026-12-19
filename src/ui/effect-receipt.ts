import type { ClientContext } from '@agnes/web-client'

export type EffectRequest = { service: string; input: { ticketId: string }; operationId: string }
type Receipt = { state: string; approvalStatus?: unknown; code?: string; output?: unknown }
type Options = {
  valid(): boolean
  onWait(state: string): void
  onApproved?(): void
  delay?(): Promise<void>
  maxReads?: number
  replayed?: Set<string>
  resumeUnrecorded?: boolean
}

function isReceipt(value: unknown): value is Receipt {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'state' in value &&
      typeof value.state === 'string' &&
      (!('code' in value) || value.code === undefined || typeof value.code === 'string'),
  )
}
function readReceipt(value: unknown): Receipt {
  if (!isReceipt(value)) throw Error('UI_RECEIPT_UNAVAILABLE')
  return value
}
export async function readOriginalReceipt(
  ctx: Pick<ClientContext, 'profile'>,
  service: string,
  operationId: string,
) {
  return readReceipt(
    await ctx.profile.services.readOperation(service, operationId, { includeApprovalStatus: true }),
  )
}

export function approvalEnded(receipt: Receipt) {
  return (
    (receipt.state === 'refused' && receipt.code === 'APPROVAL_REFUSED') ||
    (receipt.state === 'approval-required' &&
      ['rejected', 'expired', 'withdrawn'].includes(String(receipt.approvalStatus)))
  )
}

export function operationNotRecorded(receipt: Receipt) {
  return receipt.state === 'refused' && receipt.code === 'OPERATION_NOT_RECORDED'
}

export async function waitEffectReceipt(
  ctx: Pick<ClientContext, 'profile'>,
  request: EffectRequest,
  initial: unknown,
  options: Options,
) {
  const { service, input, operationId } = request
  const delay = options.delay ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 1000)))
  const check = () => {
    if (!options.valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
  }
  let receipt = initial === undefined ? undefined : readReceipt(initial),
    reads = 0,
    replayed = false,
    projected = false,
    resumeUnrecorded = options.resumeUnrecorded === true
  for (;;) {
    check()
    if (receipt && projected && resumeUnrecorded && operationNotRecorded(receipt)) {
      resumeUnrecorded = false
      receipt = readReceipt(await ctx.profile.services.effect(service, input, { operationId }))
      projected = false
      continue
    }
    if (receipt?.state === 'approval-required' && projected) {
      switch (receipt.approvalStatus) {
        case 'rejected':
        case 'expired':
        case 'withdrawn':
          return receipt
        case 'pending':
          break
        case 'allowed':
          if (replayed || options.replayed?.has(operationId)) throw Error('UI_APPROVAL_STATE_UNAVAILABLE')
          replayed = true
          options.replayed?.add(operationId)
          options.onApproved?.()
          receipt = readReceipt(await ctx.profile.services.effect(service, input, { operationId }))
          projected = false
          continue
        default:
          throw Error('UI_APPROVAL_STATE_UNAVAILABLE')
      }
    } else if (receipt && receipt.state !== 'approval-required' && receipt.state !== 'running') return receipt
    if (reads >= (options.maxReads ?? 30)) return receipt
    if (receipt) options.onWait(receipt.state ?? 'running')
    if (receipt && (projected || receipt.state === 'running')) await delay()
    check()
    reads++
    receipt = await readOriginalReceipt(ctx, service, operationId)
    projected = true
  }
}
