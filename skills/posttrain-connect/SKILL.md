---
name: posttrain-connect
description: 核对插件直接连接的公网 MCP 身份和私有凭据配置，不安装本地服务。
---

# 后训练 connect

直接 posttrain_project_read({query:"check_connection"}) 验证平台身份。profile 后端完成公网 MCP 握手和发现，不调用 mcp_manage 安装两个本地服务。异常时 posttrain_mcp_setup_plan 查看连接方式与文件存在状态。凭据仅由后端读取管理员配置 credentialDirectory 下 0600 的 .env.local，不进入工具参数。旧 stdio 连接留给旧会话，不自动删除。
