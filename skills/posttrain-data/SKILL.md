---
name: posttrain-data
description: 独立上传训练或评测数据、转换 Alpaca、从公共 HTTPS 网址导入题集，核对冻结版本、下载和归档状态。
---

# 数据准备

只需项目和本地文件/附件即可 posttrain_upload_prepare，不要求模型或训练草案。训练上传默认 purpose=training；评测文件显式 purpose=evaluation，并用 inputFormat=alpaca-sft-v1 转换 instruction/input/output，或 benchmark-cases-v1 校验已有用例。新增评测转换按 64 MiB、50000 条上限全量校验，不删坏行、不截断、不把训练上传当评测数据。

用返回 runId/specDigest 经原生审批 posttrain_upload_execute，再 execution_status 核对 ready 数据版本及用途。multipart 可沿原上传会话恢复；paused 需要批准恢复，轮询不能恢复传输。512 MiB 工作区文件、32 MiB 附件是读取通道上限，转换仍受更小的用途上限限制；工作台浏览器上传限制不应套到会话文件。

仅要本地题库时，eval_prepare(path,inputFormat,benchmarkId,name,expectedCases) → eval_import 原生审批 → eval_status，independentReady=true 后停止，不需要部署或训练。插件持有自身快照，不依赖外部 Eval 插件。

云端冻结用 cloud_prepare(operation="freeze-benchmark")，从 localBenchmarkRunId、catalogId、datasetVersionId、datasetRunId 或显式 cases 选择一种来源，使用平台评分器。显式 cases 上限1000；大文件用评测用途上传后的 ready datasetVersionId/datasetRunId。收到 recovery 时沿其建议重新准备评测上传，再冻结新数据版本，不能复用旧训练上传。冻结得到 benchmarkVersionId/snapshotDigest 后才可评测；本地 bmv_ 身份不能冒充平台云端版本。

## 从公共网址导入题集

使用 `posttrain_cloud_prepare(request={operation:"freeze-benchmark",projectId,name,sourceUrl,sourceFormat,sourceSha256?,scorer})`。来源必须与 catalogId/datasetVersionId/datasetRunId/localBenchmarkRunId/cases 互斥；sourceFormat 可为 benchmark-cases-v1 或 gsm8k-source-v1，SHA-256 可选。URL 是公开 HTTPS 文件，支持平台解析的 GitHub/Hugging Face 文件链接；不接收凭据、签名URL或内网地址。插件不自行下载或绕过平台校验。

先准备固定请求，再用返回 runId/specDigest 请求原生审批后 cloud_execute。受理会返回 benchmarkImportId，而不是可评测版本；用 `read_benchmark_import(projectId,importId)` 或原 cloud_status 读下载/校验/冻结阶段。state=ready 后才使用 benchmark.benchmarkVersionId，并重新查询该版本完整冻结模板用于评测。

原文件 archive.state 与题集可评测状态独立；归档失败不会自动重建题集。用户要求恢复时，`cloud_prepare(request={operation:"benchmark-archive-retry",projectId,importId})` → 原生审批 cloud_execute，只重试原 import 的归档。未知导入提交沿原记录/正文/幂等键核对；未知归档重试仅查询原 import，不盲目重发 POST。
