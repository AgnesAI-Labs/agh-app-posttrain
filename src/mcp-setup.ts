import { lstatSync } from 'node:fs'
import { defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import { connectionChecklist, mcpDefinitions } from './mcp-definitions.js'
import { VERSION } from './providers.js'
export function createMcpSetupTool(root = new URL('../', import.meta.url)) {
  return defineTool({ name: 'posttrain_mcp_setup_plan', description: 'Read public MCP connection mode and credential-file presence. The profile backend connects directly to the platform; do not install or start the retired Ops/Research stdio servers. Does not read or return tokens and does not call the network.',
    parameters: Type.Object({}, { additionalProperties: false }),
    meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: false, replay: 'safe', requiresApproval: 'never' },
    async execute(_input, context) {
      context.signal.throwIfAborted()
      let privateCredentialFile = 'missing'
      try { const stat = lstatSync(new URL('.env.local', root)); privateCredentialFile = stat.isFile() && stat.nlink === 1 && stat.size <= 32768 && (process.platform === 'win32' || (stat.mode & 0o077) === 0) ? 'present-unverified' : 'invalid' } catch {}
      const value = { version: VERSION, ...connectionChecklist(), definitions: mcpDefinitions(), privateCredentialFile,
        remoteHealth: 'not-checked', next: { tool: 'posttrain_project_read', arguments: { query: 'check_connection' } },
        instructions: '插件后端直接完成公网 MCP 握手和工具发现。先调用 check_connection；不要安装本地 MCP。旧连接仅保留给仍使用旧版本的会话，不自动停用或删除。连接缺凭据时由管理员维护 credentialDirectory/.env.local，禁止把 Token 放入工具参数。' }
      return { structured: value, content: [{ type: 'text', text: JSON.stringify(value) }] }
    } })
}
export const mcpSetupTool = createMcpSetupTool()
