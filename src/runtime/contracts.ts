/** Planning types only. No in-memory pretend scheduler or authorization token. */
export type Phase =
  | 'draft'
  | 'awaiting-approval'
  | 'accepted'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'unknown'
export interface RunRef {
  runId: string
  projectId: string
  subject: string
  provider: string
  contractVersion: string
  specRevision: string
}
export interface ResourceClosure {
  cancelRequested: boolean
  nativeTerminal: boolean | null
  releaseRequested: boolean
  leaseState: 'active' | 'released' | 'unknown'
  capacityRestored: boolean | null
  billingState: 'unknown' | 'pending' | 'settled'
}
// TODO: durable run/operation store, managed observer, native approval executor and reconciliation.
// Implement through AGH owned store/profileRuntime; never infer these facts from browser state.
