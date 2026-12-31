import type { Region } from '../region.js'
export type LoginStatus = {
  region?: Region
  state: string
  authenticated: boolean
  subject?: string | null
  persistence?: 'memory'
  busy?: boolean
  message?: string | null
  epoch?: string | null
  defaultWorkspaceId?: string
}
type Snapshot = { status: LoginStatus | undefined; failed: boolean }
type Timer = ReturnType<typeof setTimeout>
/** Transport failures never establish logout. Only an authoritative status reply may revoke the UI login. */
export function createLoginMonitor(
  read: () => Promise<unknown>,
  options: {
    delay?: number
    deadline?: number
    setTimer?: typeof setTimeout
    clearTimer?: typeof clearTimeout
  } = {},
) {
  const set = options.setTimer ?? setTimeout,
    clear = options.clearTimer ?? clearTimeout,
    listeners = new Set<() => void>(),
    pending = new Map<number, Timer>()
  let snapshot: Snapshot = { status: undefined, failed: false },
    timer: Timer | undefined,
    epoch = 0,
    sequence = 0,
    latest = 0,
    failures = 0
  const publish = (next: Snapshot) => {
    if (JSON.stringify(snapshot) === JSON.stringify(next)) return
    snapshot = next
    for (const listener of listeners) listener()
  }
  const schedule = (delay: number) => {
    clear(timer)
    if (listeners.size)
      timer = set(() => {
        timer = undefined
        void refresh()
      }, delay)
  }
  const failed = () => {
    failures++
    publish({ ...snapshot, failed: true })
    schedule(Math.min(15000, 1000 * 2 ** Math.min(failures, 4)))
  }
  async function refresh() {
    if (!listeners.size) return
    clear(timer)
    timer = undefined
    // The native read may still be completing after its UI deadline. Keep retries bounded.
    if (pending.size >= 2) {
      schedule(5000)
      return
    }
    const current = epoch,
      id = ++sequence
    latest = id
    pending.set(
      id,
      set(
        () => {
          if (listeners.size && epoch === current && latest === id) failed()
        },
        options.deadline ?? (snapshot.status?.authenticated && !snapshot.failed ? 15000 : 8000),
      ),
    )
    try {
      const value = (await read()) as LoginStatus
      if (!listeners.size || epoch !== current || id !== latest) return
      if (
        !value ||
        typeof value.authenticated !== 'boolean' ||
        typeof value.state !== 'string' ||
        (value.authenticated && typeof value.epoch !== 'string')
      )
        throw Error('LOGIN_STATUS_INVALID')
      failures = 0
      publish({ status: value, failed: false })
      schedule(options.delay ?? 2000)
    } catch {
      if (listeners.size && epoch === current && id === latest) failed()
    } finally {
      clear(pending.get(id))
      pending.delete(id)
    }
  }
  return {
    getSnapshot: () => snapshot,
    refresh: () => void refresh(),
    // Immediately retire the old view, even if a status poll is still in flight.
    accept(status: LoginStatus) {
      if (!listeners.size) return
      if (
        typeof status?.authenticated !== 'boolean' ||
        !status.state ||
        (status.authenticated && !status.epoch)
      ) {
        void refresh()
        return
      }
      latest = ++sequence
      failures = 0
      publish({ status, failed: false })
      schedule(options.delay ?? 2000)
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) void refresh()
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          epoch++
          snapshot = { status: undefined, failed: false }
          clear(timer)
          timer = undefined
          for (const deadline of pending.values()) clear(deadline)
          pending.clear()
        }
      }
    },
  }
}
