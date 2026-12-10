---
name: posttrain-connect
description: 连接后训练平台、处理登录或工具不可用；核对当前身份与连接，不执行训练任务。
---

# 连接与身份

先读 posttrain_framework_status：本地 ready 不证明平台已连通。未登录请用户打开左侧「后训练工作台」登录；Token 仅在后端内存，退出或重启后需重新登录。禁止从会话、文件、环境变量或钥匙串读取凭据。

已登录时用 posttrain_project_read(query="check_connection") 核对真实身份，再 list_projects 选择当前可见项目。连接失败保留原任务，说明网络、登录或项目权限的实际错误。插件后端直接调用公网 MCP 1.4.30，无需安装旧本地 MCP；posttrain_mcp_setup 仅提供接入指引，不配置凭据。

旧会话可能固定旧工具集合；缺少新工具时请用户在采用新版插件后新建会话，不反复调用不存在的工具。只要求连通检查，到身份和项目可读即停止。
