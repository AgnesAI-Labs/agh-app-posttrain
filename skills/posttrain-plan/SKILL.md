---
name: posttrain-plan
description: 拟定或修改训练方案，选配方、模型、数据、算力和参数，校验并确认草案。只要求规划时止于草案，明确开跑再转训练执行。
---

# 确认训练方案

仅咨询参数时根据任务目标、数据规模和约束说明建议及权衡，标清平台默认值和建议改动，不改草稿。需要保存方案时，先 `posttrain_plan_read`，再用 `posttrain_plan` 启动草案。更新、刷新、确认都带当前 expectedRevision。冲突时重读草案，对照用户修改和最新值，只合并互不冲突的变更。涉及同一字段且意图不明时让用户选定，禁止直接覆盖。核对项目、目标、验收标准、可训练的完整 modelId 和 ready 且 can_train 的 datasetId。切换项目后重新读取授权和输入目录。

## 配方与自定义参数

从 `list_training_recipes` 的当前项目 items 选择 recipeId。按配方取得 trainingObjective、updateMethod、datasetFormat 和可调参数，分别核对训练目标、参数更新方式和数据格式。不能把 LoRA 当训练目标，或擅自改成 SFT。读取失败时保留输入，区分暂时不可用与目录无匹配。

用户改目标或更新方式时重新匹配。唯一匹配使用实际 recipeId，多个匹配请用户选择，无匹配停止并说明原因。切换配方清理旧参数，手动调整组合只保留新配方允许的键，保留数据选择并指出实际不兼容处。

trainingOptions 只覆盖配方公布且执行器支持的数值项，按 trainingOptions 的工具定义逐项核对范围，默认值只取明确的 default。Epoch 可为小数，max_steps 优先。自定义保留基础 recipeId，恢复原值后恢复原配方展示。recipeSourceId 只标记显示来源，不授权、不传给训练接口。保存草案不会新建或发布云端配方，项目配方版本管理尚未接入。

## 资源与确认

先查 `list_training_resources`，在授权组合中保存 site、gpuCount、精确 gpuModel 或有序 preferredGpuModels，精确与偏好互斥。遵守目录支持的卡数，未指定由平台选择。resourcePreference 文本不执行选卡，`read_capacity` 只针对评测。硬预算和结算未接入，遇到此类约束需说明。重新核验后 confirm 只确认意图，用户明确要求执行才转入 `posttrain-train`。
