import type { ProfileManagedInit } from '@agnes/extension-api'
import { loadCredential } from '../adapters/local-credentials.js'
import { TrainingEngine } from './engine.js'
import { createPublicMcp, mcpArguments } from '../adapters/public-mcp.js'
import { invoke } from '../queries/project.js'
import { CloudEngine } from '../cloud/engine.js'

/** Same current-profile managed resource pattern as Eval 5.2; no session ToolContext is retained. */
export async function startTrainingRuntime(init: ProfileManagedInit, root: URL) {
  const mcp = createPublicMcp(() => loadCredential('research', root), init.signal)
  const api = mcp.api
  const engine = new TrainingEngine(init.store, api, init.signal, () => init.assertCurrent(), init.wakes)
  const cloud = new CloudEngine(init.store, api, engine, init.signal, () => init.assertCurrent(), init.wakes, fetch, mcpArguments)
  init.onShutdown(async () => { await Promise.all([mcp.close(), engine.stop(), cloud.stop()]); return { state: 'settled' as const } })
  await engine.recover()
  await cloud.recover()
  init.assertCurrent(); init.ready(); engine.start(); cloud.start()
  return { uiStore: init.store, training: engine, cloud, connectionStatus: mcp.status,
    query: (provider: 'ops' | 'research', name: string, args: unknown, signal: AbortSignal) => invoke(provider, name, args, (path, readSignal) => api(path, { signal: readSignal }), signal) }
}
