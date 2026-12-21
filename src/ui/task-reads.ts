import { ended } from './task-center-model.js'
import { pendingEvidence } from '../contracts/evidence.js'
import { shareReads } from './read-loading.js'
import type { Row } from './view-data.js'

type Sample = { value: Row; receivedAt: string }
/** One mounted deployment/evaluation, one login and refresh generation. No persistent storage. */
export function createTaskReads(source: (name: string, args: Row) => Promise<Row>, valid: () => boolean) {
  const recent = new Map<string, Sample>()
  let until = 0
  let terminal: { key: string; sample: Sample } | undefined
  return shareReads(async (name, args) => {
    const key = JSON.stringify([name, args])
    if (Date.now() >= until) {
      terminal = undefined
      recent.clear()
    }
    if (terminal?.key === key) return terminal.sample
    const hit = recent.get(key)
    if (hit) return hit
    const value = await source(name, args)
    const sample = { value, receivedAt: new Date().toISOString() }
    if (!valid()) return sample
    if (name === 'read_workload_observation') {
      recent.clear()
      const finished = ended.has(value.state ?? '') && !pendingEvidence(value) && value.terminal !== false
      terminal = finished ? { key, sample } : undefined
      until = finished ? Date.now() + 30000 : 0
      return sample
    }
    if (
      Date.now() < until &&
      !pendingEvidence(value) &&
      !value.unavailable &&
      ((name !== 'read_evaluation' && name !== 'read_deployment') || ended.has(value.state ?? ''))
    ) {
      if (recent.size >= 8) {
        const oldest = recent.keys().next().value
        if (oldest) recent.delete(oldest)
      }
      recent.set(key, sample)
    }
    return sample
  }, valid)
}
