/** Version-owned endpoints. No Base URL environment override or local fallback. */
export const VERSION = '0.8.4'
export const PUBLIC_API = Object.freeze({
  baseUrl: 'https://aicloud.agnes-ai.cn/api/agh-eval',
  contractVersion: '1.4.19',
  mcpCatalogRevision: '2026-12-07',
})
export type Provider = 'ops' | 'research'
export const PROVIDERS = Object.freeze({
  ops: { serverId: 'agh-posttrain-ops', tokenEnv: 'AGH_POSTTRAIN_OPS_TOKEN' },
  research: { serverId: 'agh-posttrain-research', tokenEnv: 'AGH_POSTTRAIN_RESEARCH_TOKEN' },
})
export const CAPABILITIES = Object.freeze([
  { id: 'visual-workbench', state: 'independent-console-shared-tasks-native-approval', source: 'agh-plugin' },
  { id: 'task-routing', state: 'independent-workflows-guidance-only', source: 'agh-plugin' },
  { id: 'training-planning', state: 'implemented-native-conversation', source: 'agh-plugin' },
  { id: 'planning-workbench', state: 'implemented-native-panel', source: 'agh-plugin' },
  { id: 'mcp-onboarding', state: 'plugin-managed-streamable-http', source: 'public-1.4.19' },
  { id: 'project-catalog', state: 'read-only-implemented', source: 'public-1.4.19' },
  { id: 'eval-capacity-lease', state: 'read-only-implemented', source: 'public-1.4.19' },
  { id: 'training-submit-observe', state: 'implemented-native-approval', source: 'public-1.4.19' },
  { id: 'eval-5.2', state: 'legacy-reference', source: 'eval-5.2' },
  { id: 'local-benchmark-library', state: 'implemented-independent-native-approval', source: 'agh-plugin' },
  { id: 'model-inspection-quality-training-plan', state: 'legacy-extension-not-in-public-contract', source: 'eval-5.3' },
  { id: 'rsi-experiments', state: 'not-integrated', source: 'eval-5.3' },
  { id: 'training-options', state: 'implemented-five-options-recipe-validated', source: 'live-mcp-2026-12-07' },
  { id: 'model-import-download', state: 'implemented-native-approval', source: 'public-1.4.19' },
  { id: 'training-card-pricing', state: 'pending-contract', source: 'provider' },
  { id: 'failure-events', state: 'implemented-read-only-trace-workload-pagination', source: 'live-mcp-2026-12-07' },
  { id: 'benchmark-generation', state: 'implemented-policy-validated-8192-and-stops', source: 'live-mcp-2026-12-07' },
  { id: 'on-demand-inference-models', state: 'implemented-deployable-view', source: 'live-mcp-2026-12-07' },
  { id: 'multi-gpu-deployment', state: 'implemented-serving-profile-validated', source: 'live-mcp-2026-12-07' },
  { id: 'deployment', state: 'implemented-native-approval', source: 'eval-5.3' },
  { id: 'controlled-executor', state: 'implemented', source: 'agh-plugin' },
])
export function frameworkStatus() {
  return { version: VERSION, phase: 'execution', workbenchMode: 'native-panel', workbenchPresentation: 'requires-application-adoption', connectionMode: 'plugin-managed-public-mcp', contractVersion: PUBLIC_API.contractVersion, mcpCatalogRevision: PUBLIC_API.mcpCatalogRevision, remoteHealth: 'not-checked',
    effectsEnabled: true, effectPolicy: 'native-approval-always', capabilities: CAPABILITIES.map(capability => ({ ...capability })) }
}
