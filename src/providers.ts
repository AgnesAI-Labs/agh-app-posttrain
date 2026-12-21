/** Version-owned endpoints. No Base URL environment override or local fallback. */
export const VERSION = '0.23.20'
export const PUBLIC_API = Object.freeze({
  baseUrl: 'https://aicloud.agnes-ai.cn/api/agh-eval',
  contractVersion: '1.4.30',
  mcpCatalogRevision: '1.4.50',
})
export type Provider = 'ops' | 'research'
export const PROVIDERS = Object.freeze({
  ops: { serverId: 'agh-posttrain-ops' },
  research: { serverId: 'agh-posttrain-research' },
})
export const CAPABILITIES = Object.freeze([
  { id: 'visual-workbench', state: 'independent-console-shared-tasks-native-approval', source: 'agh-plugin' },
  { id: 'task-routing', state: 'independent-workflows-guidance-only', source: 'agh-plugin' },
  { id: 'training-planning', state: 'implemented-native-conversation', source: 'agh-plugin' },
  { id: 'planning-workbench', state: 'implemented-native-panel', source: 'agh-plugin' },
  { id: 'mcp-onboarding', state: 'plugin-managed-streamable-http', source: 'public-1.4.30' },
  { id: 'project-catalog', state: 'read-only-implemented', source: 'public-1.4.30' },
  { id: 'eval-capacity-lease', state: 'read-only-implemented', source: 'public-1.4.30' },
  { id: 'training-submit-observe', state: 'implemented-native-approval', source: 'public-1.4.30' },
  { id: 'local-benchmark-library', state: 'implemented-independent-native-approval', source: 'agh-plugin' },
  {
    id: 'training-options',
    state: 'implemented-five-options-recipe-validated',
    source: 'live-mcp-2026-12-07',
  },
  { id: 'local-artifact-download', state: 'implemented-native-approval', source: 'agh-plugin' },
  { id: 'model-import-download', state: 'implemented-native-approval', source: 'public-1.4.30' },
  {
    id: 'training-card-pricing',
    state: 'implemented-catalog-validated-reference-pricing',
    source: 'public-1.4.50',
  },
  {
    id: 'failure-events',
    state: 'implemented-read-only-trace-workload-pagination',
    source: 'live-mcp-2026-12-07',
  },
  {
    id: 'benchmark-generation',
    state: 'implemented-policy-validated-262144-and-stops',
    source: 'live-mcp-2026-12-07',
  },
  { id: 'on-demand-inference-models', state: 'implemented-deployable-view', source: 'live-mcp-2026-12-07' },
  {
    id: 'multi-gpu-deployment',
    state: 'implemented-serving-profile-validated',
    source: 'live-mcp-2026-12-07',
  },
  { id: 'deployment', state: 'implemented-native-approval', source: 'public-1.4.30' },
  { id: 'controlled-executor', state: 'implemented', source: 'agh-plugin' },
])
export function frameworkStatus() {
  return {
    version: VERSION,
    phase: 'execution',
    workbenchMode: 'native-panel',
    workbenchPresentation: 'additive-ui',
    connectionMode: 'plugin-managed-public-mcp',
    contractVersion: PUBLIC_API.contractVersion,
    mcpCatalogRevision: PUBLIC_API.mcpCatalogRevision,
    remoteHealth: 'not-checked',
    effectsEnabled: true,
    effectPolicy: 'native-approval-always',
    capabilities: CAPABILITIES.map((capability) => ({ ...capability })),
  }
}

/** Technical provenance stays available to structured consumers and the profile service. */
export function capabilityText(value: Record<string, unknown>) {
  const { contractVersion, mcpCatalogRevision, capabilities, ...status } = value
  return JSON.stringify({
    ...status,
    capabilities: Array.isArray(capabilities)
      ? capabilities.map(({ id, state }) => ({ id, state }))
      : capabilities,
  })
}
