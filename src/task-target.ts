export type TaskTarget = { kind: 'training' | 'deployment' | 'evaluation'; projectId: string; taskId: string }
export const taskUuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

/** Both the agent and home entry receive untrusted input. Only carry remote identities. */
export function parseTaskTarget(value: unknown): TaskTarget | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { kind, projectId, taskId } = value as Partial<TaskTarget>
  if (kind !== 'training' && kind !== 'deployment' && kind !== 'evaluation') return
  if (
    typeof projectId !== 'string' ||
    !taskUuid.test(projectId) ||
    typeof taskId !== 'string' ||
    !taskUuid.test(taskId)
  )
    return
  return { kind, projectId: projectId.toLowerCase(), taskId: taskId.toLowerCase() }
}
