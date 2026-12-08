---
name: posttrain-model
description: 查询项目模型，按登记来源或公开 HF/ModelScope 仓库导入并核对固定清单与额度。
---

# 后训练 model

从公共基模/项目 inputs 与 models 选就绪版本。训练不要求先部署。登记来源用 cloud model-import/sourceRef；公开仓库用 model-download/url/revision，只允许 HF 仓库根或 ModelScope /models/owner/repo。先核对模型额度；独立审批导入，等 completed 且固定 manifest 后使用 model.modelVersionId。退役用 model-release 独立审批，核对无活跃依赖，不能自行腾额度。

基模列表默认 availability="prepared"。需要按需推理部署时，posttrain_project_read(query="list_base_models",args={availability:"deployable",page:1}) 查询，保留分页、archive_state、trainable 和 ready_at。deployable 列出的待准备模型可由部署流程按需准备，但不等于已准备好训练；训练仍检查项目 inputs 和模型就绪。多卡推理只选 read_serving_profiles 实际开放的 gpu-1x/gpu-2x/gpu-4x/gpu-8x，并核对站点、框架、startupProfile、上下文、输出上限和保留时间。没有匹配规格则停止，不拿评测租约当训练锁卡。
