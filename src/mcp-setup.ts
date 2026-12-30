import type { Region } from './region.js'
import { defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import { connectionChecklist, mcpDefinitions } from './mcp-definitions.js'
import { VERSION } from './providers.js'
export function createMcpSetupTool(region?: () => Promise<Region>) {
  return defineTool({
    name: 'posttrain_mcp_setup_plan',
    description:
      'Read login instructions and selected public MCP endpoint. Never reads files, accepts tokens or installs local MCP servers.',
    parameters: Type.Object({}, { additionalProperties: false }),
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
      replay: 'safe',
      requiresApproval: 'never',
    },
    async execute(_input, c) {
      c.signal.throwIfAborted()
      const value = {
        version: VERSION,
        ...connectionChecklist(await region?.()),
        definitions: mcpDefinitions(),
        remoteHealth: 'not-checked',
        next: { page: 'posttrain-workbench' },
        instructions:
          '先用 posttrain_framework_status 核对当前工作台登录状态。仅在 login.authenticated=false 时引导用户到左侧「后训练工作台」登录。已登录时直接使用 posttrain_project_read 查询。Token 只在工作台输入，不从聊天或文件获取。',
      }
      return { structured: value, content: [{ type: 'text', text: JSON.stringify(value) }] }
    },
  })
}
export const mcpSetupTool = createMcpSetupTool()
