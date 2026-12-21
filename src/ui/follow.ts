import { required } from '../contracts/required.js'
import { sameBinding } from './binding.js'
export type Snapshot = {
  state: 'ready' | 'empty' | 'unavailable'
  revision: string
  controls?: import('./view-data.js').Row
  view: { components: import('./renderer.js').Component[]; data: Record<string, unknown> } | null
}
type Readiness = { status: string; sessionId?: string; epoch?: number }
export type ReadSource = {
  selectedTaskId?(): string | undefined
  session: { readiness: { getSnapshot(): Readiness } }
  availability: { getSnapshot(): { availability: string } | undefined }
  profile: {
    services: {
      query(
        name: string,
        input: Record<string, unknown>,
        options: { sessionReads: string[] },
      ): Promise<unknown>
    }
  }
}
/** Poll only the host-owned read service. No platform fetches, effects or caller-selected session/lane. */
export function followWorkbench(source: ReadSource, notify: (value: Snapshot | null) => void, delay = 2000) {
  const readiness = source.session.readiness.getSnapshot(),
    binding = source.availability.getSnapshot()
  let live = true,
    busy = false,
    timer: ReturnType<typeof setTimeout> | undefined
  const current = () =>
    live &&
    readiness.status === 'ready' &&
    !!readiness.sessionId &&
    binding?.availability === 'active' &&
    source.session.readiness.getSnapshot() === readiness &&
    sameBinding(source.availability.getSnapshot(), binding)
  const refresh = async () => {
    if (!current() || busy) return
    clearTimeout(timer)
    busy = true
    try {
      const raw = await source.profile.services.query(
        'posttrain.workbench.read',
        {
          sessionId: readiness.sessionId,
          ...(source.selectedTaskId?.() ? { taskId: source.selectedTaskId() } : {}),
        },
        { sessionReads: [required(readiness.sessionId, 'READINESS_SESSIONID_REQUIRED')] },
      )
      if (!current()) return
      const value = raw as Snapshot | undefined
      if (
        !value ||
        !['ready', 'empty', 'unavailable'].includes(value.state) ||
        typeof value.revision !== 'string' ||
        (value.state === 'ready' &&
          (!value.view || !Array.isArray(value.view.components) || !value.view.data))
      )
        throw Error('WORKBENCH_READ_INVALID')
      notify(value)
    } catch {
      if (current()) notify(null)
    } finally {
      busy = false
      if (current()) timer = setTimeout(() => void refresh(), delay)
    }
  }
  void refresh()
  return {
    refresh,
    stop() {
      live = false
      clearTimeout(timer)
    },
  }
}

/** Independent domain polling. Neither the selected conversation nor its readiness is consulted. */
export function followConsole(
  source: {
    target?: import('../task-target.js').TaskTarget
    availability: ReadSource['availability']
    profile: { services: { query(name: string, input: Record<string, unknown>): Promise<unknown> } }
  },
  workspaceId: string,
  selectedTaskId: () => string | undefined,
  notify: (value: Snapshot | null) => void,
  delay: number | ((value?: Snapshot) => number) = 2000,
  visibility:
    | Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>
    | undefined = typeof document === 'undefined' ? undefined : document,
) {
  const binding = source.availability.getSnapshot()
  let live = true,
    busy = false,
    timer: ReturnType<typeof setTimeout> | undefined
  const current = () =>
    live && binding?.availability === 'active' && sameBinding(source.availability.getSnapshot(), binding)
  const refresh = async () => {
    if (!current() || busy) return
    clearTimeout(timer)
    if (visibility?.hidden) return
    let snapshot: Snapshot | undefined
    busy = true
    try {
      const value = (await source.profile.services.query('posttrain.console.read', {
        workspaceId,
        ...(source.target && !selectedTaskId() ? { target: source.target } : {}),
        ...(selectedTaskId() ? { taskId: selectedTaskId() } : {}),
      })) as Snapshot
      if (!current()) return
      if (
        !value ||
        !['ready', 'empty', 'unavailable'].includes(value.state) ||
        typeof value.revision !== 'string'
      )
        throw Error('CONSOLE_READ_INVALID')
      snapshot = value
      notify(value)
    } catch {
      if (current()) notify(null)
    } finally {
      busy = false
      if (current() && !visibility?.hidden)
        timer = setTimeout(() => void refresh(), typeof delay === 'function' ? delay(snapshot) : delay)
    }
  }
  const wake = () => {
    clearTimeout(timer)
    if (!visibility?.hidden) void refresh()
  }
  visibility?.addEventListener('visibilitychange', wake)
  void refresh()
  return {
    refresh,
    stop() {
      live = false
      clearTimeout(timer)
      visibility?.removeEventListener('visibilitychange', wake)
    },
  }
}
