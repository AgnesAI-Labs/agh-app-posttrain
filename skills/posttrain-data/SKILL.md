---
name: posttrain-data
description: 单独上传训练或评测数据、校验标准用例、建本地题库、从公共网址导入或冻结云端题集，核对下载和归档。登记完成即停。
---

# 数据上传与题集登记

用户只提供样例要求检查格式时，直接对照字段和类型给出判断，注明只能检查提供的样例，不查题库、文件或项目。

先确定交付物。项目中的数据版本、本地题库和云端冻结题集各有独立标识。只办理用户要求的一项。明确要求用题集跑分再转 `posttrain-evaluate`。

## 上传数据

只需项目和本地文件或附件，用 `posttrain_upload_prepare` 准备，无需模型或训练草案。训练默认 purpose=training。评测明确设 purpose=evaluation，本地文件和附件仅用 inputFormat=benchmark-cases-v1。支持 UTF-8 JSON 数组或 JSONL，每题包含唯一的 caseId、问题 prompt 和参考答案 answer，均为非空文本。格式不符时指出错误和支持的格式，给出标准示例后停止，不转换、不建议或询问是否转换。须全量校验，最多 64 MiB、50000 条，不删坏行、不截断。会话工作区文件和附件读取上限分别为 512 MiB、32 MiB，仍受用途限制，不套用浏览器上限。

训练上传默认使用 SFT。DPO 需要指定 trainingFormat=alpaca-pairwise-v1。训练上传支持多轮 JSONL 的 messages。assistant 轮可携带 reasoning_content 或在 content 内使用 <think> 标签。数据思考占比只引用平台回传的统计，不能从预览样本外推。

用原 runId 和 specDigest 经 `posttrain_upload_execute` 原生审批上传。通过 `posttrain_execution_status` 核对用途和 ready 版本，`list_datasets` 可查项目数据。暂停的 multipart 沿原会话审批恢复，轮询不能恢复传输。已有数据准备任务用 `read_harness_data_job` 按 projectId、jobId 查阶段，progress.unit=stages 不能换算成训练步。

## 选择登记方式

- 只建本地题库时用 `posttrain_eval_prepare` 指定 path、inputFormat=benchmark-cases-v1、benchmarkId、name 和可选的 expectedCases，再经 `posttrain_eval_import` 原生审批，`posttrain_eval_status` 返回 independentReady=true 即停止。插件自持快照，无需外部 Eval、训练或部署。
- 云端用 `freeze-benchmark`。先核对 `list_benchmark_catalog` 的评分器及 `read_benchmark_generation_default`。来源只选 localBenchmarkRunId、catalogId、datasetVersionId、datasetRunId、cases 或 sourceUrl 之一。显式 cases 最多 1000 条，大文件走评测上传。不能把训练上传或本地 bmv_ 标识当云端冻结版本。
- 公共网址填写 name、sourceUrl、sourceFormat 和评分器，可带 sourceSha256。支持 benchmark-cases-v1、gsm8k-source-v1 和平台可解析的 GitHub 或 Hugging Face 公共 HTTPS 文件。拒绝凭据、签名链接与内网地址，由平台下载并校验。

## 核对结果

网址导入受理后用 benchmarkImportId 作为 importId 调用 `read_benchmark_import` 或查原云记录，分别观察下载、校验、冻结。ready 后从 benchmark 取得 benchmarkVersionId，核对 snapshotDigest，并用 `read_project_benchmark` 按 benchmarkId 重新读取完整模板，必要时从 `list_project_benchmarks` 查找。只要求登记时到此停止。

archive.state 单独判断。用户要求恢复归档时只对原 importId 准备 `benchmark-archive-retry`。导入响应未知沿原记录、正文和幂等键核对。归档重试响应未知只读取原导入，不重发或重建题集。
