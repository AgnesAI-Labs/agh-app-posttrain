---
name: posttrain-compare
description: 比较基线与候选的同题评测，记录多轮训练谱系、实验和选择决策，并在工作台实验对比中继续查看。
---

# 实验与同题对比

posttrain_experiment_read(projectId) 读取当前空间实验；带 experimentId 读取指定实验。用 baselineJobId/candidateJobId 比较两次平台评测，不接受插件 runId 冒充原生评测 ID。两次任务须完成且同冻结题集、相同范围，逐题 caseId 完全对齐；collecting 时继续有界 read，comparable=false 时说明理由，不宣布优胜。

查看实际 summaryMetrics、逐题 score/verdict、finish_reason、延迟与用量差异；分页 offset 按 nextOffset 继续。零分有效，部分结果和不同配置不能证明提升。用户只要求对比时不额外启动训练或评测。

posttrain_experiment_save 使用新 operationId、当前 expectedRevision、title/projectId、可选 experimentId 和 rounds。新建 expectedRevision=0；重放同一请求沿原 operationId，修改先 read 当前 revision 再用新 operationId。每轮记录 inputModelId、trainingJobId、实际 outputModelId，可附 datasetVersionId/recipeId 及基线/候选评测 ID。该工具仅保存本空间实验元数据，不提交云任务。

平台回查验证训练结果与输入；只有同空间有实际训练输入证据、评测目标对应输入/输出版本且完整可比较时，才可记录 baseline/candidate 决策。否则保存 undecided 并解释缺失证据，不伪造谱系。实验笔记属于本会话，独立工作台的实验笔记单独维护；两者都用真实项目和评测任务 ID 查询平台事实，不共享草稿或绑定会话。
