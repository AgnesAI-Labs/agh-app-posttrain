## 训练观测

用 `read_training_job` 和 `read_training_observations` 核对项目、jobId 和轮次 round_id，再按需查 `read_training_logs`。区分全局步与本轮步，按采样时间解读 Loss、学习率、Epoch、步耗时中位数和预计完成时间。总步数未知时只报实际步数。Trainer 评估损失不能代替独立模型评测。

聚合观测的 lossSeries 来自 native_workflow_logs，最多保留最近 128 个优化步采样。只在同任务、同轮次、同一次尝试内分析 step、value 和 observedAt，窗口外的步数不可推断。训练步数达到 100% 后还要核对导出和模型登记。

用 `read_training_gpu_metrics` 按 jobId 和所需 round_id、attempt_id 查询设备。结合 deviceRef、source、status、quality、latestSampleAt 和 reasonCodes 判断时效与缺口。Pod、Runner 或监控系统来源都可能过期。身份未确认、采样数为零或查询失败时利用率未知。页面动画不能作为指标证据。

查询学习率或训练器评估时使用 read_training_observations。查询显存或利用率历史时使用 read_training_gpu_metrics。协助状态已返回对应指标摘要时直接复用，不重复查询。
