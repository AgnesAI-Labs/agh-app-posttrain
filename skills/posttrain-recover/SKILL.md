---
name: posttrain-recover
description: 排查卡住、排队超时、提交结果未知或失败的任务。按原记录关联 Trace、区分历史与当前原因，恢复上传、归档或核实资源释放。
---

# 诊断与恢复

只问排查方法时，依据现有信息说明核对顺序和不能重提的条件，不读取实际记录。要求排查具体任务时先区分请求未发出、回执未知、已受理后失败和观测失败。查原执行和当前平台状态。记录最后成功观测、证据缺口和用户希望恢复的范围。只问原因时止于证据和建议。只读失败时保留最后已知状态与时间，不能判定云任务失败。无需绑定工作台或另建任务。停用插件不会终止云任务，当前工具缺失时引导采用更新后的插件并新建会话，不创建隐藏会话。

## 只读排查

- `read_workload_trace` 传 projectId 和 jobId 或 traceId 之一，按 nextOffset 分页。相同 Trace 只代表关联，各任务仍按 kind 和原生 ID 分别核实。`list_failure_events` 用真实 traceId、workloadId 过滤，按 nextCursor 续查。空页不能排除历史故障，historical=true 的事件与当前状态分开。
- 选卡失败时对照冻结请求、`list_training_resources`、`read_serving_profiles` 与 `list_resource_pools`，结合 errorNumber、causeErrorNumber 及对应释义核实站点、卡型、卡数和可用性。区分当前错误与历史原因，保留同 Trace 的阶段证据。认证或权限拒绝不换凭据，冲突响应不授权新建请求。
- 部署查 `read_deployment` 与 `read_deployment_logs`。先看 schedulingBlocker 的 code、source、observedAt、nextCheckAt。deployment_expired 表示原请求排队到期。causeCode、causeObservedAt 只说明当时原因。modelArchive 校验和传输进度不能证明服务 ready。
- `read_harness_data_job` 只查已有数据准备阶段。`read_benchmark_import` 用 importId 分开核对下载、冻结与原件归档。归档重试未知时只查原导入。评测预算问题用 `check_benchmark_context` 按冻结版本和目标估算，不改配置。

## 选择恢复路径

1. retryAction 只作提示。poll 仅读原任务，retry_step 需工具支持并明确绑定原步骤。仅在原操作已核实、问题已修正、平台允许 resubmit 且用户明确要求时准备新请求并重新审批。权限不足或观测失败时说明阻塞。
2. 超时不能证明未执行。训练结果未知用 `posttrain_training_reconcile`，幂等云提交未知用 `posttrain_cloud_execute` 的 reconcile=true。保留原 runId、specDigest、正文与幂等键，经原生审批核对。非幂等直传或试聊未知先查平台，不盲目重放。
3. 暂停 multipart 用 `posttrain_upload_execute` 沿原会话审批恢复，不换文件或分片。取消训练、取消评测、停止部署、释放租约按目标分别审批。继续观察终态与实际回收字段，不能擅自扩容、停止、删除或释放。
