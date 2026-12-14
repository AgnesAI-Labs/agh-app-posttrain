import {TaskMonitor} from '../assist/monitor.js'
import {AssistCoordinator} from '../assist/coordinator.js'
import type { ProfileManagedInit } from '@agnes/extension-api'
import { TrainingEngine } from './engine.js'
import { mcpArguments } from '../adapters/public-mcp.js'
import { invoke } from '../queries/project.js'
import { CloudEngine } from '../cloud/engine.js'
import { LoginSession } from '../auth/session.js'

/** Profile-owned login gates both interactive operations and background observation. */
export async function startTrainingRuntime(init: ProfileManagedInit) {
  const auth = new LoginSession(init.store, init.signal)
  const engine = new TrainingEngine(init.store, auth.api, init.signal, () => init.assertCurrent(), init.wakes, () => !!auth.status().authenticated)
  const cloud = new CloudEngine(init.store, auth.api, engine, init.signal, () => init.assertCurrent(), init.wakes, mcpArguments, () => !!auth.status().authenticated,(scope,operation,raw)=>auth.receipts.capture(scope,auth.require().epoch,operation,raw))
  const monitor=new TaskMonitor(init.store,init.wakes,auth.api,init.signal,()=>!!auth.status().authenticated,()=>init.assertCurrent())
  const assist=new AssistCoordinator(init.store,init.wakes,{training:engine,cloud},init.signal,()=>!!auth.status().authenticated,()=>init.assertCurrent(),monitor)
  init.onShutdown(async () => { await Promise.all([assist.close(),monitor.close()]); await auth.close(); await Promise.all([engine.stop(), cloud.stop()]); return { state: 'settled' as const } })
  await engine.recover(); await cloud.recover()
  init.assertCurrent(); init.ready(); engine.start(); cloud.start(); assist.start(); monitor.start()
  return { assist, monitor, auth, uiStore: init.store, training: engine, cloud,
    connectionStatus: () => auth.status(),
    query: (provider: 'ops' | 'research', name: string, args: unknown, signal: AbortSignal) => invoke(provider, name, args, (path, readSignal) => auth.api(path, { signal: readSignal }), signal) }
}
