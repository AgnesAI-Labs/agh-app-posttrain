---
name: posttrain-model
description: 查找基础模型、项目模型和训练输出；导入、下载、退役及产物获取，按版本 ID 关联训练与部署。
---

# 模型与产物

训练先查 read_training_inputs 和 list_project_models，基础目录 list_base_models 默认 prepared；availability=deployable 包括按需准备的推理模型，不保证可训练。ready_at=null 或 trainable=false 不能当就绪训练输入。目录必须跟随分页。

用 projectId + 平台 jobId 查询 read_training_result，核对返回任务身份，再取清单回执 versionId 或导出结果 platform.model_version_id；它才是部署和下一轮训练的模型版本 ID。平台 jobId、插件 trainingRunId 和输出版本不可混用。展示名称、短 ID 便于辨认，提交使用完整真实 ID；不按同名、数据文件名或相近时间推断产物。

导入、下载和退役用 cloud_prepare 对应 model-import、model-download、model-release，经 cloud_execute 审批。下载模型时可指定仓库 revision；项目配额、归档状态和退役条件按实时返回处理。产物先 list_training_artifacts/read_model_training_result 核对元数据；artifact-download/artifact-sign 产生受控回执，由用户在工作台获取链接，聊天不输出签名 URL 或模型字节。

已核对的公网 1.4.40 不提供旧模型体检、数据质检或探针训练规划接口。需要这些能力时说明接口缺口；可继续查询已有模型、产物和训练结果，不能调用旧扩展路径。
