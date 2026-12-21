# 插件架构

`@agh/posttrain-plugin` 运行在 AGH 中。工作台与对话共享登录服务、平台客户端和执行记录。界面只提交请求并展示结果。平台决定项目权限、资源分配和任务终态。

## 一次查询经过哪里

| 入口 | 请求路径 | 关键文件 |
| --- | --- | --- |
| 工作台 | AGH Query 读取项目目录、列表与详情。新建训练、部署和评测表单按需聚合读取。平台查询通过 REST 发出。 | `src/ui/client.ts`、`src/ui/read.ts` |
| 会话 | 技能说明如何选择工具。工具校验参数后通过平台 MCP 查询。插件不启动本地 MCP 服务。 | `src/index.ts`、`src/adapters/public-mcp.ts` |
| 任务监控 | 工作台按当前任务刷新观测。对话订阅由后台监控器管理。 | `src/ui/use-task-observation.tsx`、`src/assist/monitor.ts` |

`src/api/client.ts` 为业务模块提供具名方法。新增平台操作前，先核对公开 API 与 MCP 的方法、路径和参数。共用映射在 `src/adapters/mcp-routes.ts`。项目 Token 列表和撤销仅使用工作台 REST 路由，见 `src/api/token-routes.ts`。

## 一次写操作如何获得授权

1. 插件校验当前身份、项目、资源和配置，固定待审批请求与摘要。
2. 工作台通过 AGH Effect 发起写操作。会话工具使用 AGH 工具审批。技能文本、表单确认和任务卡片都不能授予权限。
3. 后端复核原生审批、登录代次和固定请求。训练与云操作执行器按原幂等键提交。受理后按平台标识追踪任务。
4. 结果未知时，先核对原请求。对话交接或通知失败不会重新创建云任务。

训练执行见 `src/training/engine.ts`。部署、评测等操作见 `src/cloud/engine.ts`。只读 `turn_end` 钩子用于避免重复终态提醒。

## 账号、项目与历史数据

登录服务在内存中保存 Token。切换账号后，原登录代次的请求失效。插件按完整平台身份隔离持久记录。项目相关读取还需要匹配具体项目和任务。会话记录受会话范围约束。

已有记录可包含退役的操作名称。读取时保留原始事实，禁止重新准备、执行、取消或恢复轮询。退役名单见 `src/cloud/contracts.ts`。普通训练规划仍由独立规划工具负责。会话列表和状态工具使用 `readOnly` 标记历史操作，保留原始 `phase`。进度面板只展示最后保存的状态，不把历史记录计入当前任务。

## 构建入口

Git 安装读取已提交的 `dist/index.js` 和 `client/index.js`。工作台和任务卡片分别由 `client/agnes.client.json` 与 `client/task-card/agnes.client.json` 声明。归档使用同一组运行文件。查看[构建指南](source-build.md)、[测试指南](testing.md)和[技能维护](skill-maintenance.md)。
