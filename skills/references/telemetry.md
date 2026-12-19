## 定位与核实任务

- 训练综合报告按监控技能一次查询即可。其他通用观测在已知项目、任务类型和原生 ID 时直接用 `read_workload_observation`，参数为 projectId、kind、workloadId。目标不清先用 `list_workloads` 按类型、状态、站点或时间筛选，沿 nextOffset 翻页。不可按近似名称猜任务。
- 对照实际 site、gpuModel、gpuCount、gpuIds、price 与请求约束，保留观测时间。历史卡号不能证明仍占用，卡时报价不能推断结算金额或免费。
- 异常先查 reason、lastError、retryAction、nextAction 与相关阶段日志。按 failedStage、executorStage、exitCode、errorType、attempts 还原执行过程，证据不足时保留不确定性。进一步排查见恢复与诊断技能。
