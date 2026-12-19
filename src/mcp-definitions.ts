import type { McpServerDefinitionInput } from '@agnes/protocol'
import { PUBLIC_API } from './providers.js'
export function connectionChecklist() {
  return {
    schemaVersion: 2,
    connectionMode: 'plugin-managed-public-mcp',
    endpoint: PUBLIC_API.baseUrl + '/v1/mcp',
    transport: 'streamable-http',
    credentialMode: 'workbench-token-login-memory-only',
    legacyServerIds: ['agh-posttrain-ops', 'agh-posttrain-research'],
  }
}
/** Compatibility export: this release starts no stdio server and registers no duplicate AGH connection. */
export function mcpDefinitions(): McpServerDefinitionInput[] {
  return []
}
