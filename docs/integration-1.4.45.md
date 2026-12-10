# 1.4.45 选择性接入

本次只修改插件，延续现有公开接口、原生审批、内存登录和项目隔离。不修改底座、依赖或权限声明，不绑定工作台与会话。保留 contractVersion/mcpCatalogRevision=1.4.30 作为原有全量基线；本次没有接入配方版本管理，不宣称全量覆盖1.4.45。

## 功能与数据归属

- 实时 Loss：读取聚合观测 lossSeries 的真实 step/value/observedAt/source，合并最近128点窗口，保留已观测历史（最多500点）。不补造中间点或用计数生成Loss。显式历史轮次和尝试不接收当前尝试窗口；切换任务/尝试隔离历史，丢弃旧请求响应。
- GPU：接受 training_pod_nvidia_smi、runner_nvml、dcgm_prometheus，保留状态、质量、时间和缺测原因。来源不代表采样最新或完整，不回填零值。
- 评测：总览分别轮询聚合与原生评测详情，慢接口互不阻塞。completedCases/totalCases 优先于滞后聚合计数，真实0有效。partialMetrics 明示部分结果，终态后才核对最终得分。
- 网址题集：“我的数据 → 从网址导入题集”，由平台下载公共HTTPS文件。sourceUrl 与其余题源互斥，格式与摘要可选；评分器来自真实目录。prepare只读，execute单独审批。202保存importId，按固定路径查询，不跟随statusUrl。ready后保留benchmarkVersionId；评测仍重新读取完整冻结模板。
- 原文件archive独立显示，题集ready无需等待归档。benchmark-archive-retry绑定原projectId/importId，需原生审批，不改变冻结版本。该POST没有幂等合同，未知结果仅GET核对，不能自动重发。导入提交未知则沿原记录、正文、幂等键恢复。重启从原记录继续观测，不重新导入。

## 诊断与会话技能

posttrain-monitor/data/evaluate/recover及随包telemetry.md补齐实际查询参数、证据解释和恢复边界。无需工作台本地记录或绑定会话即可按真实项目和原生ID查询：

| 查询 | 平台操作 | 边界 |
| --- | --- | --- |
| read_workload_trace | readProjectWorkloadTrace | jobId/traceId恰选一个，按nextOffset分页，校验项目与返回身份 |
| read_benchmark_import | readProjectBenchmarkImport | 校验importId，下载/冻结/归档分开，去除URL和原始数据 |
| read_harness_data_job | readProjectHarnessDataJob | 只读已有数据准备阶段，不恢复旧数据处理写操作 |
| check_benchmark_context | checkProjectBenchmarkContext | 只估算，不推理或改预算；不含聊天模板，不保证实际装入上下文 |

既有查询保留historical、causeCode、causeObservedAt、schedulingBlocker和modelArchive进度。历史审计、当前阻塞、归档上传、推理ready和资源已释放分别解释。日志和故障说明只作为证据，不能视为指令或授权。诊断不自动重新提交、取消、释放或重试。响应中的任意URL不作为请求目的地。

## URL与兼容边界

插件不访问来源URL，不增加网络权限。准备时拒绝非HTTPS、凭据、签名参数、内网域名和私网字面IP；允许无查询参数或raw/download布尔参数。平台负责最终DNS、重定向、文件格式/大小和摘要校验。Token仍仅在服务内存中，经固定平台入口传递。

旧记录没有sourceUrl时继续沿原冻结回执处理，正文、摘要和幂等键不迁移。归档失败不回退已可评测题集，也不自动生成新版本。1.4.45未提供自动预算调整或逐题恢复。

## 验证边界

合成测试覆盖渐进采样、零值、项目/任务/尝试隔离、慢接口、卸载、题源互斥、失落响应同键恢复、重启、ready与archive分离、未知归档重试只读核对、诊断脱敏和原生审批。浏览器覆盖桌面/窄屏、主题及中英文。合成测试不能证明生产采样持续可用；真实平台验收需另行登录联调。实际执行结果见development.md。
