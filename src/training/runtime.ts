import { TaskMonitor } from '../assist/monitor.js'
import { AssistCoordinator } from '../assist/coordinator.js'
import type { BoundWakes, ProfileManagedInit } from '@agnes/extension-api'
import { TrainingEngine } from './engine.js'
import { mcpArguments } from '../adapters/public-mcp.js'
import { invoke } from '../queries/project.js'
import { CloudEngine } from '../cloud/engine.js'
import type { RequestApi } from './http.js'
import { LoginSession, type Session } from '../auth/session.js'

// A worker keeps its own store, cancellation signal and network authority for its entire lifetime.
async function prepareWorkers(init: ProfileManagedInit, auth: LoginSession, session: Session) {
  const store = session.scoped(init.store)
  const signal = AbortSignal.any([init.signal, session.controller.signal])
  const current = () => {
    signal.throwIfAborted()
    init.assertCurrent()
  }
  const active = () => !signal.aborted && auth.status().epoch === session.epoch
  const api: RequestApi = (path, options) => {
    current()
    return auth.api(path, options)
  }
  const wakes: BoundWakes = {
    supportsNavigationCard: init.wakes.supportsNavigationCard,
    supportsCustomNavigationCard: init.wakes.supportsCustomNavigationCard,
    enqueue(input) {
      current()
      return init.wakes.enqueue(input)
    },
    read(id) {
      current()
      return init.wakes.read(id)
    },
  }
  const training = new TrainingEngine(store, api, signal, current, wakes, active)
  const cloud = new CloudEngine(
    store,
    api,
    training,
    signal,
    current,
    wakes,
    mcpArguments,
    active,
    (scope, operation, raw) => {
      current()
      return auth.receipts.capture(scope, session.epoch, operation, raw, session.region)
    },
    () => session.region,
  )
  const monitor = new TaskMonitor(store, wakes, api, signal, active, current)
  const assist = new AssistCoordinator(store, wakes, { training, cloud }, signal, active, current, monitor)
  await training.recover()
  await cloud.recover()
  current()
  return {
    training,
    cloud,
    assist,
    monitor,
    uiStore: store,
    start() {
      training.start()
      cloud.start()
      assist.start()
      monitor.start()
    },
    async stop() {
      await Promise.allSettled([assist.close(), monitor.close(), training.stop(), cloud.stop()])
    },
  }
}

export async function startTrainingRuntime(
  init: ProfileManagedInit,
  connect?: ConstructorParameters<typeof LoginSession>[2],
) {
  let workers: Awaited<ReturnType<typeof prepareWorkers>> | undefined
  let stopping = Promise.resolve()
  const auth: LoginSession = new LoginSession(init.store, init.signal, connect, async (session) => {
    await stopping
    const next = await prepareWorkers(init, auth, session)
    return () => {
      workers = next
      // A worker can itself encounter 401. Revoke synchronously but never await its own cycle.
      session.controller.signal.addEventListener(
        'abort',
        () => {
          workers = undefined
          stopping = next.stop()
        },
        { once: true },
      )
      next.start()
    }
  })
  function account() {
    auth.require()
    if (!workers) throw Error('POSTTRAIN_LOGIN_REQUIRED')
    return workers
  }
  init.onShutdown(async () => {
    await auth.close()
    await stopping
    return { state: 'settled' as const }
  })
  init.assertCurrent()
  init.ready()
  return {
    auth,
    get assist() {
      return account().assist
    },
    get monitor() {
      return account().monitor
    },
    get training() {
      return account().training
    },
    get cloud() {
      return account().cloud
    },
    get uiStore() {
      return account().uiStore
    },
    connectionStatus: () => auth.status(),
    query: (provider: 'ops' | 'research', name: string, args: unknown, signal: AbortSignal) =>
      invoke(
        provider,
        name,
        args,
        (path, readSignal) => auth.api(path, { signal: readSignal }),
        signal,
        auth.require().region,
      ),
  }
}
