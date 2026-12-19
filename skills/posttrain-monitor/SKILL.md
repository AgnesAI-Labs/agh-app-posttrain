---
name: posttrain-monitor
description: 查一次已有任务的进度、阶段、日志、Loss、GPU 或最终结果。支持按项目和任务短 ID 定位。持续提醒用协助技能，异常诊断用恢复技能。
---

# 查询已有任务

给出训练短 ID 时先用 `list_projects` 精确定位项目，再按页查该项目的 `list_training_jobs`。只在前缀唯一匹配时用返回的完整 jobId 查报告；匹配不唯一或不能确认时请用户补充标识。不得拼接或补全短 ID。

先确认对象和查询范围。仅查当前值时读对应事实即可。多条记录符合描述时按项目、时间和任务标识缩小范围，仍有歧义先确认。用户要停止提醒时直接转 `posttrain-assist`。

指定项目和完整训练任务 ID 的综合查询优先使用 `posttrain_project_read` 的 `read_training_report`，参数为 jobId 和 projectName 或 projectId。该查询一次返回当前状态、训练和 GPU 摘要及成功产物。以 observation 的终态和阶段为准，trainer 和 gpu 补充指标，result 核对版本。按采样窗口去重，同一指标只展示一次。unavailable 仅说明对应部分未读到。不要另起跟踪或重复查已返回的信息。

仅需查本会话记录时，用 `posttrain_execution_list` 或 `posttrain_cloud_list` 找本空间记录，再用 `posttrain_execution_status` 或 `posttrain_cloud_status` 单次刷新或有界观察，单次最长 45 秒。历史任务可直接按项目和平台 ID 查询，无需重建计划。右侧面板显示会话进度，独立工作台按相同项目和云任务 ID 查询平台。

只问状态时读一次。确需分析评分、服务性能或故障时再分别读 `posttrain-evaluate`、`posttrain-deploy` 或 `posttrain-recover`，沿用原任务和已核实的观测。要求持续跟踪时按 `posttrain-assist` 登记或复用订阅，遵守平台轮询间隔，直到指定条件、终态或需要用户处理。一次等待超时、日志或 GPU 查询慢都不能证明主任务停止。

- 用 `list_training_jobs` 按 page 查项目训练历史，按下方观测规则核实进展，完成后用 `read_training_result` 核对实际产物。
- 部署查 `read_deployment`、`read_deployment_logs` 与 `read_deployment_metrics`，按 deploymentId 核对服务可用性、实际采样和资源释放。
- 评测用 `list_evaluations` 定位 cloudJobId，再读 `read_evaluation`、`read_evaluation_observations`。以 completedCases/totalCases 报告进度，partialMetrics 只代表部分成绩。完成后对照 summaryMetrics、`read_evaluation_cases` 与 `read_evaluation_logs`。
- 保留 unavailable、partial、stale、reason 和最后成功观测时间的区别。只在影响判断时说明缺口，不能从缺测推断平台没有该能力。
