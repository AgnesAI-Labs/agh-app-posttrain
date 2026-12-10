---
name: posttrain-train
description: 冻结并审批提交训练、观察中间指标与最终产物、恢复或取消；支持以前轮真实输出版本继续训练。
---

# 受控训练

用户要求执行后 posttrain_training_prepare 冻结已确认草案；保存 runId/specDigest、projectId、输入模型/数据完整版本、recipeId 和 trainingOptions。再 posttrain_training_submit 申请原生审批。自定义参数已冻结时 platformDefaults=false；参数必须与冻结请求一致，不能在提交时临时改值。

execution_status(watchSeconds=0..45) 获取真实平台状态；用户要求跟踪时继续有界观察，结合右侧后训练页签和工作台训练监控。受理、Trainer 100%、导出上传、模型登记和最终 succeeded 是不同阶段。中间 Loss、LR、Epoch、GPU、阶段进度以平台实际采样和时间为准，缺测不填零、不用动画模拟指标。

成功后 read_training_result 核对实际结果身份：kind=manifest-receipt 取 versionId；schema=agh-eval.training-result/v1（kind=training-result）须确认返回 jobId 等于请求的 jobId，再取 platform.model_version_id。把该完整 ID 作为后续 modelVersionId，不能寻找并不存在的同名字段或使用训练 jobId 代替；没有有效输出不能部署或宣称交付完成。第二轮显式使用前轮登记的输出版本重新规划，不按名称选模型。未知提交使用原 runId/specDigest 走 training_reconcile，经审批沿原键核对；training_cancel 只是申请取消，还须观察终态与资源回收。历史平台任务可用 cloud_prepare(operation="training-cancel",jobId) 受控取消，不能借用其他会话 runId。
