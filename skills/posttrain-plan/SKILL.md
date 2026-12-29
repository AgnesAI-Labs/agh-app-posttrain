---
name: posttrain-plan
description: 拟定微调方案或修改训练草案，选择配方、数据、模型、算力和参数。咨询止于建议，要求保存才改草稿，明确开跑用训练执行。
---

# 确认训练方案

## 只拟建议

用户只要求拟配方、参数草案或咨询训练方法，未要求保存、查询实际配置或执行时，直接在回答里给建议并结束本轮。不要再调用工具，包括查参数说明、读草稿和枚举目录。说明假设、数据划分、配方方向、起始参数和验证标准。例如小样本有标注任务可建议监督微调、低秩适配和少量轮次，提醒检查过拟合。建议值不能当作平台默认值，实际支持项待选定项目后核实。

## 仅在用户明确要求操作草稿时

需要保存方案时，先 `posttrain_plan_read`，再用 `posttrain_plan` 启动草案。更新、刷新、确认都带当前 expectedRevision。冲突时重读草案，对照用户修改和最新值，只合并互不冲突的变更。涉及同一字段且意图不明时让用户选定，禁止直接覆盖。核对项目、目标、验收标准、可训练的完整 modelId 和 ready 且 can_train 的 datasetId。切换项目后重新读取授权和输入目录。

## 查询实际项目配方或配置已授权的草稿

从 `list_training_recipes` 的当前项目 items 选择 recipeId。按配方取得 trainingObjective、updateMethod、datasetFormat 和可调参数，分别核对训练目标、参数更新方式和数据格式。不能把 LoRA 当训练目标，或擅自改成 SFT。读取失败时保留输入，区分暂时不可用与目录无匹配。

用户改目标或更新方式时重新匹配。唯一匹配使用实际 recipeId，多个匹配请用户选择，无匹配停止并说明原因。切换配方清理旧参数，手动调整组合只保留新配方允许的键，保留数据选择并指出实际不兼容处。

thinkingPolicy 与 trainingOptions 并列。默认省略或 inherit，关闭思考用 disabled，仅保留当前轮用 last_turn_only，保留全部轮次用 preserve_all_turns。CPT 只能继承。以平台的 thinkingPolicy、模型契约和质量告警为准，不按模型名称推测。

trainingOptions 只覆盖配方公布且执行器支持的数值项，按 trainingOptions 的工具定义逐项核对范围，默认值只取明确的 default。Epoch 可为小数，max_steps 优先。自定义保留基础 recipeId，恢复原值后恢复原配方展示。recipeSourceId 只标记显示来源，不授权、不传给训练接口。保存草案不会新建或发布云端配方，项目配方版本管理尚未接入。

## 核实实际资源和确认草稿

先查 `list_training_resources`，在授权组合中保存 site、gpuCount、精确 gpuModel 或有序 preferredGpuModels，精确与偏好互斥。遵守目录支持的卡数，未指定由平台选择。resourcePreference 文本不执行选卡，`read_capacity` 只针对评测。硬预算和结算未接入，遇到此类约束需说明。重新核验后 confirm 只确认意图，用户明确要求执行才转入 `posttrain-train`。
