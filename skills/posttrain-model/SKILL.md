---
name: posttrain-model
description: 查找可训练或可部署的模型、核实训练输出版本、下载产物，处理模型导入、下载和退役。只取版本或文件时到此为止。
---

# 选择模型与核实产物

只问某次产物时直接核实该任务的回执。要用它续训或部署时，分别按 `posttrain-plan` 或 `posttrain-deploy` 核实目标用途的资格。

训练先查 `read_training_inputs` 和 `list_project_models`。`list_base_models` 默认返回 prepared，availability=deployable 还包括按需准备的推理模型。ready_at=null 或 trainable=false 时不可作为就绪训练输入。目录需按页查全。

用 `read_training_result` 按项目和 jobId 核实任务身份。清单回执取 versionId，导出结果取 platform.model_version_id。部署和续训使用完整模型版本 ID，不能用 jobId、trainingRunId、同名文件或相近时间代替。

- 导入前查 `list_model_import_sources` 和 `read_model_quota`。按需准备 `model-import`、`model-download` 或 `model-release`，下载可指定仓库 revision。用 `list_model_imports` 和 `read_model_import` 核实归档、配额及退役条件。
- 用 `list_training_artifacts` 和 `read_model_training_result` 查产物元数据。`artifact-download` 按任务和产物定位，`artifact-sign` 按模型版本和产物定位。由用户在工作台通过受控回执取链接。
- 模型体检、原件准备、数据质检、探针规划和旧计划训练仅能查看已有记录。说明能力缺口，可继续核对已有模型、产物和训练结果，禁止调用已停用的写入路径。
