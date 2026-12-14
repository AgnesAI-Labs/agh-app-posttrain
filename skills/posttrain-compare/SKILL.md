---
name: posttrain-compare
description: 对照多次评测或训练轮次，核验可比性、逐题得失与版本谱系，记录实验和选型决策。单次评分解读用评测技能。
---

# 实验与同题对比

`posttrain_experiment_read` 传 projectId 查本空间实验，指定实验再传 experimentId。用 baselineJobId 和 candidateJobId 提供两次原生评测 ID，不能用插件 runId 代替。用户只要求对比时不新建训练或评测。缺少关键证据时先按 `posttrain-evaluate` 查已有记录。只比较时不保存决策。

核对两次评测均完成、冻结题集与范围相同、caseId 完全对齐。collecting 时继续有界读取，分页 offset 沿 nextOffset 前进。比较 summaryMetrics、逐题 score、verdict、finish_reason、延迟及用量。零分有效。comparable=false 时指出不一致处，结果不完整或配置不同不能据此断言提升。

`posttrain_experiment_save` 只保存本空间元数据。带 operationId、expectedRevision、title、projectId、rounds 和可选 experimentId。新建用新 operationId 和 revision 0，重放沿原 operationId。修改先读取当前 revision 再用新 operationId。独立工作台笔记单独维护。

每轮记录 inputModelId、trainingJobId 和实际 outputModelId，可附 datasetVersionId、recipeId 与基线及候选评测 ID。回查平台验证训练输入输出。仅同空间有真实输入证据、两次评测目标对应输入和输出版本且完整可比时可记录 baseline 或 candidate 决策，否则保存 undecided 并指出缺失证据。
