import { defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import { connectionChecklist, mcpDefinitions } from './mcp-definitions.js'
import { VERSION } from './providers.js'
export function createMcpSetupTool() {
  return defineTool({name:'posttrain_mcp_setup_plan',description:'Read login instructions and fixed public MCP endpoint. Never reads files, accepts tokens or installs local MCP servers.',
    parameters:Type.Object({},{additionalProperties:false}),
    meta:{isReadOnly:true,isDestructive:false,isConcurrencySafe:true,isOpenWorld:false,replay:'safe',requiresApproval:'never'},
    async execute(_input,c){c.signal.throwIfAborted();const value={version:VERSION,...connectionChecklist(),definitions:mcpDefinitions(),remoteHealth:'not-checked',next:{page:'posttrain-workbench'},instructions:'请先点击左侧「后训练工作台」，填写 Token 并登录。Token 仅在本次服务运行期间有效，重启后需重新登录；不读取环境变量或 env 文件，不在会话中提供 Token。'};return {structured:value,content:[{type:'text',text:JSON.stringify(value)}]}}
  })
}
export const mcpSetupTool=createMcpSetupTool()
