import type { Row } from './visual-model.js'
export type OutputCache = Map<
  string,
  { output?: string; pending?: Promise<string | undefined>; retryAt: number }
>
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
export function resultOutputId(result: Row, jobId: string) {
  if (result.jobId && result.jobId !== jobId) throw Error('UPSTREAM_JOB_MISMATCH')
  const id =
    result.kind === 'manifest-receipt'
      ? result.versionId
      : result.kind === 'training-result'
        ? result.platform?.model_version_id
        : undefined
  if (typeof id !== 'string' || !uuid.test(id)) throw Error('TRAINING_OUTPUT_UNAVAILABLE')
  return id
}
/** Bounded read-only resolution of native jobs, independent of local execution records. */
export async function collectTrainingOutputs(
  rows: Row[],
  projectId: string,
  read: (name: string, args: Row) => Promise<Row>,
  cache: OutputCache,
  valid: () => boolean,
  emit: (row: Row) => void,
  now = Date.now,
) {
  const jobs = [
    ...new Map(
      rows
        .filter(
          (r): r is Row & { remoteId: string } =>
            r.projectId === projectId &&
            r.kind === 'training' &&
            ['succeeded', 'completed'].includes(r.phase ?? '') &&
            !r.outputModelId &&
            typeof r.remoteId === 'string' &&
            uuid.test(r.remoteId),
        )
        .map((r) => [r.remoteId, r]),
    ).values(),
  ]
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(3, jobs.length) }, async () => {
      while (valid()) {
        const job = jobs[next++]
        if (!job) return
        let entry = cache.get(job.remoteId)
        if (!entry) {
          entry = { retryAt: 0 }
          cache.set(job.remoteId, entry)
        }
        const current = entry
        if (!current.output && !current.pending && current.retryAt <= now()) {
          current.pending = read('read_training_result', { projectId, jobId: job.remoteId })
            .then((value) => resultOutputId(value, job.remoteId))
            .then((id) => {
              current.output = id
              return id
            })
            .catch(() => {
              current.retryAt = now() + 30000
              return undefined
            })
            .finally(() => {
              current.pending = undefined
            })
        }
        const id = current.output ?? (current.pending ? await current.pending : undefined)
        if (valid())
          emit({
            projectId,
            remoteId: job.remoteId,
            kind: 'training',
            phase: job.phase,
            name: job.name,
            datasetName: job.datasetName,
            origin: 'platform',
            outputModelId: id,
            outputState: id ? 'ready' : 'unavailable',
          })
      }
    }),
  )
}
