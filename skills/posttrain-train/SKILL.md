---
name: posttrain-train
description: 提交、续训或取消云端训练，按审批执行并核对交付。只改方案用规划技能，只停提醒用协助技能，提交结果未知先核对原请求。
---

# 提交与交付训练

只问取消条件时说明项目、任务标识、审批和终态核实要求后停止，不准备取消请求。明确要求取消时直接核对原任务，跳过新建流程。提交回执不明转 `posttrain-recover`。仅查现状转 `posttrain-monitor`。

1. 核对已确认草案。缺少方案时按 `posttrain-plan` 补齐。续训用上一轮已核实的输出版本，重新核对训练资格。选卡时先查 `list_training_resources`，用 `posttrain_plan` 保存授权的 site、gpuCount 和 gpuModel 或有序 preferredGpuModels。精确与偏好互斥，偏好最多 8 项，K8s 卡数以目录为准，未选由平台调度。
2. 用户明确要求执行后，用 `posttrain_training_prepare` 固定项目、输入模型和数据完整版本、recipeId、thinkingPolicy、trainingOptions 与选卡约束。核对冻结内容与用户要求一致，变更后重新准备。保留 runId 和 specDigest，经 `posttrain_training_submit` 申请原生审批。自定义参数须传 platformDefaults=false，不得在审批时临时改值。
3. 通过 `posttrain_execution_status` 刷新本空间记录。watchSeconds 可在 0 到 45 秒之间，按用户要求继续观察或使用 `posttrain-assist` 订阅。分清受理、训练步进、导出上传、登记与最终状态。
4. 成功后按 projectId 和 jobId 查询 `read_training_result`。清单回执 manifest-receipt 取 versionId，training-result 须核对返回的 jobId 后取 platform.model_version_id。将完整 ID 用作部署的 modelVersionId 或下一轮规划的输入。未核实输出时不可宣称交付完成或按名称猜测部署目标。

提交结果未知时用原 runId、specDigest 经 `posttrain_training_reconcile` 审批并沿原键核对。取消本空间任务用 `posttrain_training_cancel`。项目历史任务用 `posttrain_cloud_prepare` 的 `training-cancel` 指定 jobId，再经 `posttrain_cloud_execute` 审批。继续观察实际终态和资源回收。
