import { required } from '../contracts/required.js'
import { createHash } from 'node:crypto'
import type { Plan, PlanInput } from './contracts.js'

const lifetime = 30_000
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
type Evidence = { revision: number; digest: string; epoch: string; taskId: string; expires: number }
/** Single-use backend evidence for an unchanged visual draft, never execution authority. */
export class PlanValidation {
  private entries = new Map<string, Evidence>()
  private prune() {
    for (const [scope, entry] of this.entries) if (entry.expires <= Date.now()) this.entries.delete(scope)
  }
  take(scope: string, plan: Plan | undefined, input: PlanInput, epoch?: string, taskId?: string) {
    this.prune()
    const entry = this.entries.get(scope)
    this.entries.delete(scope)
    if (
      !entry ||
      !plan ||
      !epoch ||
      !taskId ||
      input.action !== 'confirm' ||
      !input.confirmation?.trim() ||
      plan.phase !== 'draft-ready' ||
      input.expectedRevision !== plan.revision ||
      entry.revision !== plan.revision ||
      entry.expires - Date.now() > lifetime ||
      entry.epoch !== epoch ||
      entry.taskId !== taskId ||
      entry.digest !== digest(plan)
    )
      return false
    for (const [key, value] of Object.entries(input)) {
      if (['action', 'expectedRevision', 'confirmation'].includes(key)) continue
      const expected = Object.hasOwn(plan.request, key)
        ? (plan.request as typeof plan.request & Record<string, unknown>)[key]
        : (plan as typeof plan & Record<string, unknown>)[key]
      if (JSON.stringify(value) !== JSON.stringify(expected)) return false
    }
    return true
  }
  remember(scope: string, plan: Plan, epoch?: string, taskId?: string) {
    this.prune()
    if (
      !epoch ||
      !taskId ||
      plan.phase !== 'draft-ready' ||
      plan.blockers.length ||
      plan.missing.length ||
      ['identity', 'catalog', 'project', 'validate'].some(
        (id) => !plan.checks.some((check) => check.id === id && check.state === 'done'),
      )
    )
      return
    if (this.entries.size >= 64)
      this.entries.delete(required(this.entries.keys().next().value, 'MISSING_RECORD'))
    this.entries.set(scope, {
      revision: plan.revision,
      digest: digest(plan),
      epoch,
      taskId,
      expires: Date.now() + lifetime,
    })
  }
}
