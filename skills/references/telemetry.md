# 实际观测与诊断

- 训练聚合：read_training_job/read_training_observations；细粒度 Trainer/GPU/日志查询名从 posttrain_project_read schema 取，轮次/尝试用真实返回 ID。阶段、训练全局步、本轮步、Loss/LR/Epoch、步耗时P50和估时各自保留采样时间与缺测原因。
- 历史及通用任务：read_workload_observation；任务类型与原生 ID 必须对应。部署指标与日志用 read_deployment_metrics/read_deployment_logs；评测用 list_evaluations/read_evaluation/read_evaluation_cases/read_evaluation_logs。
- 失败先看结构化 reason/lastError、retryAction/nextAction、失败事件，再读对应日志；平台 Trainer 评估 Loss 不等于独立模型评测结果。
- GPU 采集 unavailable、身份未确认或 sampleCount=0 不代表利用率为0。缺测图不补零、不造采样点；粒子只标示活动。发布模型仍须核对最终输出版本，取消和停止仍须核对资源回收证据。

1.4.45 诊断只读入口（统一通过 posttrain_project_read）：

- read_workload_trace：projectId 加恰一个 jobId/traceId；offset/limit，返回当前凭据可见的关联任务。Trace 相同只说明保留关联，不证明每个阶段成功。
- check_benchmark_context：projectId/benchmarkVersionId/targetId，可选 caseLimit/offset/limit/maxCompletionTokens。只估算，不推理、不更改冻结配置。
- read_benchmark_import：projectId/importId；下载进度 progress 与 archive 独立，ready 后才有冻结版本。
- read_harness_data_job：projectId/jobId，读取已有数据准备原生阶段；progress.unit=stages，不换算为训练步数。
- list_failure_events：projectId，按真实 traceId/workloadId 过滤，保留 historical/causeCode，读 nextCursor；空页不证明无失败。
- read_deployment/read_deployment_logs：解释 schedulingBlocker、lastError 与 modelArchive；显式区分当前阻塞、历史根因、归档传输、ready 与 resourceReleasedAt。

禁止跟随响应中的任意 statusUrl/observationPath/failureEventsPath；使用上面固定路由和平台原生 ID。所有诊断只读，不自动执行 retryAction。
