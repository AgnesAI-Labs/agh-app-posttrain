---
name: posttrain-monitor
description: 查询和持续跟踪已有任务，核对实时 Loss、训练 GPU 来源、评测过程进度、日志、阶段与资源回收；解释缺测。
---

# 观察真实任务

先 workspace_read、execution_list/cloud_list 找已有插件记录；execution_status/cloud_status 支持一次刷新或最多45秒有界观察。用户要求跟踪时继续检查至请求条件完成、失败或需要用户处理；不要把一次超时当任务失败，也不要承诺脱离当前任务永久监控。

平台历史任务按 projectId 和原生 ID 用 project_read 查询，无需重新创建训练计划或业务请求。工作台会分别刷新训练聚合、Trainer、GPU、日志及部署/评测状态；浏览器刷新并非仅重绘本地快照。右侧显示本会话进度；独立工作台通过相同项目和云任务 ID 查询平台状态，不共享会话草稿。

报告有意义的变化、完成或阻塞，附正确任务和版本身份；无需复述每条日志。缺测保留 unavailable/partial/stale/reason 和最后观测时间，0 是有效值。粒子只表明活动状态，不代表 GPU、Loss 或步骤采样。错误优先核对结构化原因、失败事件与对应日志；不从单张空图推断平台没有接口。

## 1.4.45 渐进式观测

`posttrain_project_read(query="read_workload_observation",args={projectId,kind:"training",workloadId:jobId})` 的 `lossSeries` 是最近128个真实优化步采样，字段为 step/value/observedAt/source=native_workflow_logs。按任务、轮次和执行尝试保存采样窗口；不要将当前尝试的窗口拼进用户指定的历史尝试，不补造中间步或零 Loss。总步数未知就不报百分比，100%训练步数不表示已导出、登记模型。

GPU 用 `read_training_gpu_metrics`，保留 `source/status/quality/latestSampleAt/reasonCodes` 和 deviceRef；`training_pod_nvidia_smi`、`runner_nvml`、`dcgm_prometheus` 都是平台声明的实际来源，来源名称不代表采样最新或完整。

评测用 `read_evaluation` 的 completedCases/totalCases 观察执行中的已核验 Runner 进度；`partialMetrics` 明确标注部分结果，最终 completed 后再核对 summaryMetrics 和逐题结果。慢的日志或 GPU 接口不代表主任务停止；遵守平台轮询间隔。
