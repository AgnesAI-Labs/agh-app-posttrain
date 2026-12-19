import { UUID } from '../contracts/queries.js'
import { readFailure } from './read-batch.js'

// A single conversation read composed only of existing, authenticated project queries.
// No arbitrary batch, writes, polling, or user-controlled routes.
type Reader = (name: string, input: Row) => Promise<unknown>
type Row = Record<string, unknown> & { items?: Row[]; state?: string; trainer_summary?: Row }
export async function trainingReport(query: Reader, args: Row, signal: AbortSignal): Promise<Row> {
  const { projectName, jobId } = args
  let { projectId } = args
  if (
    typeof jobId !== 'string' ||
    !UUID.test(jobId) ||
    Object.keys(args).some((key) => !['jobId', 'projectId', 'projectName'].includes(key)) ||
    'projectId' in args === 'projectName' in args ||
    ('projectId' in args
      ? typeof projectId !== 'string' || !UUID.test(projectId)
      : typeof projectName !== 'string' || !projectName.trim() || projectName.length > 256)
  ) {
    return {
      code: 'INVALID_ARGUMENTS',
      instruction: 'Provide jobId (UUID) and either projectName (exact name) or projectId (UUID).',
    }
  }
  async function read(name: string, input: Row) {
    signal.throwIfAborted()
    return (await query(name, input)) as Row
  }
  if (projectName) {
    const projects = await read('list_projects', {})
    const matches = (projects.items ?? []).filter((p: Row) => p.name === projectName)
    if (matches.length !== 1)
      return {
        code: matches.length ? 'PROJECT_AMBIGUOUS' : 'PROJECT_NOT_FOUND',
        matchingProjectIds: matches.map((p: Row) => p.projectId),
      }
    projectId = matches[0].projectId
    if (typeof projectId !== 'string' || !UUID.test(projectId)) throw Error('UPSTREAM_CONTRACT_MISMATCH')
  }
  const unavailable: Row = {}
  async function part(key: string, name: string, input: Row) {
    try {
      return await read(name, input)
    } catch (error) {
      signal.throwIfAborted()
      const { code, status } = readFailure(name, error)
      if (error instanceof Error && error.message === 'UPSTREAM_JOB_MISMATCH') throw error
      if (status === 401 || status === 403 || code.startsWith('POSTTRAIN_LOGIN_')) throw error
      unavailable[key] = { code, ...(status ? { status } : {}) }
    }
  }
  const [observation, trainer] = await Promise.all([
    part('observation', 'read_workload_observation', { projectId, kind: 'training', workloadId: jobId }),
    part('trainer', 'read_training_observations', { projectId, jobId }),
  ])
  if (!observation && !trainer) return { code: 'TRAINING_READ_UNAVAILABLE', unavailable }
  const succeeded = observation
    ? observation.terminal === true && ['completed', 'succeeded'].includes(observation.state ?? '')
    : ['completed', 'succeeded'].includes(trainer?.state ?? '')
  const [gpu, result] = await Promise.all([
    part('gpu', 'read_training_gpu_metrics', {
      projectId,
      jobId,
      ...(trainer?.round_id ? { round_id: trainer.round_id } : {}),
      ...(trainer?.attempt_id ? { attempt_id: trainer.attempt_id } : {}),
    }),
    succeeded ? part('result', 'read_training_result', { projectId, jobId }) : undefined,
  ])
  // Keep the plugin's measured summaries and chart sources, without duplicating raw windows.
  const report: Row = { projectId, jobId }
  if (observation) {
    const { lossSeries, series, ...summary } = observation
    report.observation = summary
  }
  if (trainer) {
    const { attempts, rounds, telemetry, trainer_summary, ...detail } = trainer
    const { trend, evaluation, ...summary } = trainer_summary ?? {}
    report.trainer = { ...detail, ...(trainer_summary ? { trainer_summary: summary } : {}) }
  }
  if (gpu) {
    const { devices, ...summary } = gpu
    report.gpu = {
      ...summary,
      ...(Array.isArray(devices)
        ? {
            devices: devices.map(({ metrics, ...device }: Row) => ({
              ...device,
              latest: Object.fromEntries(
                Object.entries(metrics ?? {}).flatMap(([key, points]) =>
                  Array.isArray(points) && points.length
                    ? [[key, points.reduce((last, p) => (Date.parse(p.at) > Date.parse(last.at) ? p : last))]]
                    : [],
                ),
              ),
            })),
          }
        : {}),
    }
  }
  if (result) report.result = result
  if (Object.keys(unavailable).length) report.unavailable = unavailable
  return report
}
