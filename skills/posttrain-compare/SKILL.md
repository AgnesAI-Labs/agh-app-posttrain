---
name: posttrain-compare
description: 对照多次评测或训练轮次，核验可比性、逐题得失与版本谱系，记录实验和选型决策。单次评分解读用评测技能。
---

# 实验与同题对比

## 只分析已给出的分数

用户已给分数、要判断可比性或选型时，直接回答并结束本轮。不要再调用任何工具，包括查工具说明、工作区、项目和实验。即使同名，冻结版本不同也不能据此选优。说明现有差值仅作描述，建议用同一冻结版本、评分器和生成配置重测并按 caseId 配对。证据不足只说明缺口。

## 仅在明确要求查询或保存真实记录时执行以下步骤

必须有真实项目 ID。缺少时先询问，严禁使用占位值或全零 ID。

用户要求查询实际实验时，`posttrain_experiment_read` 传 projectId 查本空间实验，列表仅含摘要。需要下一页时将 nextCursor 原样传入 cursor，直到返回 null。指定实验传 experimentId 读取轮次和历史。只改标题或备注时省略 decision，主动撤销选型才传 undecided。用 baselineJobId 和 candidateJobId 提供两次原生评测 ID，不能用插件 runId 代替。用户只要求对比时不新建训练或评测。用户要求查证且有真实评测标识时，按 `posttrain-evaluate` 查已有记录。只比较时不保存决策。

核对两次评测均完成、冻结题集与范围相同、caseId 完全对齐。collecting 时继续有界读取，分页 offset 沿 nextOffset 前进。statistics 汇总全量对齐的题目，筛选只影响逐题列表。用 caseFilter 选择 improved、regressed、unchanged 或 unscored，caseSearch 按用例 ID 搜索。比较 summaryMetrics、逐题 score、verdict、finish_reason、延迟及用量。延迟和 Token 分别报告成对样本数，有缺分时不推断全量均分。零分有效。comparable=false 时指出不一致处，结果不完整或配置不同不能据此断言提升。

`posttrain_experiment_save` 只保存本空间元数据。带 operationId、expectedRevision、title、projectId、rounds 和可选 experimentId。新建用新 operationId 和 revision 0，重放沿原 operationId。修改先读取当前 revision 再用新 operationId。独立工作台笔记单独维护。

每轮记录 inputModelId、trainingJobId 和实际 outputModelId，可附 datasetVersionId、recipeId 与基线及候选评测 ID。回查平台验证训练输入输出。仅同空间有真实输入证据、两次评测目标对应输入和输出版本且完整可比时可记录 baseline 或 candidate 决策，否则保存 undecided 并指出缺失证据。
