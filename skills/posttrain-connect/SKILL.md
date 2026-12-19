---
name: posttrain-connect
description: 检查后训练插件、登录身份、MCP 工具与平台连接。用于无法登录、工具缺失或平台不可达。已连接后的项目权限管理交给项目技能。
---

# 连接与身份

1. 用 `posttrain_framework_status` 读取工作台登录状态。本地 `capabilities` 仅说明插件提供的能力，不能证明平台可达。已登录就沿用当前身份。只有 `login.authenticated=false` 或 `POSTTRAIN_LOGIN_REQUIRED` 才引导到左侧「后训练工作台」登录。状态读取失败时，登录情况未知。
2. 需要验证连通性时，通过 `posttrain_project_read` 先查 `check_connection`，仅当需要核对项目可见性时再查 `list_projects`。身份已核实但项目不可见，转 `posttrain-project` 核对授权。插件自带 MCP 客户端，`posttrain_mcp_setup_plan` 仅提供接入说明。
3. 排查失败时保留原任务，按证据处理。
   - 工具缺失时核对插件是否已受信任并启用。升级前的会话可能仍用旧工具集，此时用新对话核对。策略拒绝时说明受限操作，停止执行。
   - 旧 MCP 桥接错误、`UPSTREAM_UNREACHABLE` 或超时仅说明本次读取失败。不要枚举 URI。原生查询可用时直接查询，仍失败则报告阻塞。
   - 平台拒绝访问时核对项目权限。身份过期或登录发生变化时重新读取状态，重新核对原请求和审批，禁止重放写入。
