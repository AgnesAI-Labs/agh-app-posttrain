# 1.4.30 训练过程采样合同核对

核对资料为 1.4.30 原始压缩包内的接入手册、个人 Token 文档与 OpenAPI；包不包含平台运行实现源码。

| 需求 | REST（项目前缀 `/v1/projects/{projectId}`） | MCP | 采样字段 |
| --- | --- | --- | --- |
| 当前阶段与训练进度 | `/workload-observations/training/{jobId}` | `agh.readProjectWorkloadObservation` | `state/phase/terminal/pollAfterSeconds`、`progress.completed/total/percent`、`metrics[].name/value/step/observedAt` |
| Trainer 过程与 Loss | `/training-jobs/{jobId}/observations?round_id=...` | `agh.readProjectTrainingObservations` | `progress.global_step/total_steps/percent/as_of`、`trainer_state/trainer_source/availabilityReason`、`trainer_summary.global_step/last_loss/epoch/log_updated_at/trend`、`attempts[].trainer_summary` |
| GPU 时间序列 | `/training-jobs/{jobId}/metrics?round_id=...&attempt_id=...` | `agh.readProjectTrainingMetrics` | 设备利用率、显存、温度和功耗；`status/quality/reasonCodes/latestSampleAt`，不属于 Loss 数据源 |
| 生命周期与补充遥测 | `/training-jobs/{jobId}/logs?round_id=...` | `agh.readProjectTrainingLogs` | `items`、`telemetry.phases`，异步采集；数值计数可作补充，不能从文字或条数推断 step |

接入手册第 4 节明确要求日志与曲线分开加载，按 `pollAfterSeconds` 轮询。趋势是有限采样窗口，OpenAPI `TrainerSummary.trend` 最多 16 点；客户端按任务、轮次、尝试和 step 累计自己已观测的历史。

合同没有声明每步/每秒的采样间隔、Trainer 输出刷新频率或 Loss 专用 SSE/WebSocket 订阅。MCP 的传输通道不是训练采样推送接口。`terminal=false` 不等于 Trainer 数据已可用，`trainer_state=unavailable`、空计数和空摘要都需处理。

本次只读核对的最近一次历史任务：生命周期日志仅记录一次最终步数；Trainer metric 日志时间集中，loss/epoch 存在但没有各自的 step；最终 summary 只给最近 8 点。该事实不能证明这些点在运行中何时已可从接口取得，也不能据此补造早期曲线。当时没有正在运行的本插件任务可做全过程取样，未创建新任务。

插件侧已发现的读取问题：没有将聚合 `train/loss` 的实际 step 用于趋势，忽略计划遥测的 `total_steps`，并等待日志完成后才显示主观测。0.11.5 修正这三处；没有 Loss 点时不显示“保留上次采样”。训练与 GPU 的完整字段展示映射见 workbench.md 的指标覆盖表。

若下一次用户自行启动的任务中，直接轮询上述主观测/Trainer 接口仍只在结束后出现数值，需要平台核查训练器输出是否按步刷新、采集器是否持续更新摘要/计数，以及采样是否仅在训练进程退出后批量入库。提高前端轮询频率不能生成平台未发布的数据。

## 后续运行任务核对与 0.11.6

用户自行启动的后续任务中，只读接口在 `state=running / phase=training` 时已返回 50/50 和最终 Loss；同时 `trainer_state=unavailable`、`availabilityReason=no_verified_trainer_summary`、摘要为空。任务成功后摘要变为 available，给出最后 8 点。日志的训练计划与最终计数相隔约 8.6 秒；32 条指标日志时间集中于同一毫秒附近且无各自 step。GPU 成功后返回 historical、单个实际采样、30 秒采样间隔。没有完整覆盖训练全过程，不能从日志事件时间宣称采样的首次 API 可读时间，也不能断言更早计数不存在。

插件另有可独立修正的延迟：两种主观测通过 Promise.allSettled 等待最慢一路后才发布，并在请求结束后额外等待整个建议间隔；较旧的详细步数会压住较新的聚合步数。0.11.6 将两路拆成独立串行轮询，立即发布各自成功结果，按请求起始时间计算各自建议间隔；较新且属于同一未过滤任务的聚合计数可推进进度。终态等待迟到的完整摘要最多补读三次；停止与切换后忽略迟到结果。日志、GPU 继续独立。合成浏览器分别挂起主接口并验证另一接口持续更新，不能代替平台实时采集验收。
