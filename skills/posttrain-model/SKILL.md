---
name: posttrain-model
description: 查询可微调的基础模型目录、可部署版本或训练产物，处理导入、退役、下载到本地或工作区。创建推理服务用部署技能。
---

# 选择模型与核实产物

只问某次产物时直接核实该任务的回执。要用它续训或部署时，分别按 `posttrain-plan` 或 `posttrain-deploy` 核实目标用途的资格。

只查可训练基础模型时用 `list_base_models`，核对就绪时间与可训练标志。满足用户要求的示例数量即停，不查项目模型或执行训练。

为指定项目准备训练时先查 `read_training_inputs` 和 `list_project_models`。`list_base_models` 默认返回 prepared，availability=deployable 还包括按需准备的推理模型。ready_at=null 或 trainable=false 时不可作为就绪训练输入。要求完整目录时按页查全。

用 `read_training_result` 按项目和 jobId 核实任务身份。清单回执取 versionId，导出结果取 platform.model_version_id。部署和续训使用完整模型版本 ID，不能用 jobId、trainingRunId、同名文件或相近时间代替。

- 导入前查 `list_model_import_sources` 和 `read_model_quota`。按需准备 `model-import`、`model-download` 或 `model-release`，下载可指定仓库 revision。用 `list_model_imports` 和 `read_model_import` 核实归档、配额及退役条件。
- 仅查看产物时用 `list_training_artifacts`。工作台手动下载仍使用 `artifact-download` 或 `artifact-sign`。
- 模型体检、原件准备、数据质检、探针规划和旧计划训练仅能查看已有记录。说明能力缺口，可继续核对已有模型、产物和训练结果，禁止调用已停用的写入路径。

## 保存到会话所在机器

1. 用户说“下载到当前工作区”时用目录 `.`，相对路径从工作区根目录算起。指定本地目录时保留用户路径。远程会话写在远端，不能声称文件已在浏览器所在电脑。不要把本地保存误作平台导入 `model-download`。
2. 沿用当前项目和完整训练任务 ID。只有模型版本时，通过 `posttrain_project_read` 查询 `read_model_training_result` 核实关联 jobId，再用 `list_training_artifacts` 核对文件。禁止根据版本 ID 猜测下载地址。缺少关联或文件范围不清时只补问必要信息。按用户指定的产物选 artifactIds，仅明确整批下载时用 `all`。
3. 用 `posttrain_artifact_prepare` 核对目录和文件。原样使用 approvalInput，加上当前 loginEpoch 调用 `posttrain_artifact_download`，整批只申请一次原生审批。禁止取得链接交给 Shell。目录无权写入时说明限制，勿擅自改目标。
4. running 时用 `posttrain_artifact_status` 携带 downloadId 和 waitMs 等待进度，用户要求中止时用 `posttrain_artifact_cancel`。只按 verifiedFiles 报告已校验的实际路径，部分失败说明保留项与未完成项。不要覆盖同名文件或自动重下整批。
