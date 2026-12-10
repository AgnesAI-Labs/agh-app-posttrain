# 按目的组合流程

| 用户目的 | 入口 | 停止点 |
| --- | --- | --- |
| 只上传 | upload_prepare → upload_execute → execution_status | 数据版本 ready |
| 本地题库 | eval_prepare → eval_import → eval_status | independentReady=true |
| 云端题集 | evaluation用途上传（需要时）→ freeze-benchmark prepare/execute | 冻结版本与摘要可读 |
| 只规划 | plan_read → plan start/update/confirm | 确认草案 |
| 训练 | 确认草案 → training_prepare → training_submit → execution_status | 成功且输出版本可核对 |
| 部署 | 真实模型版本 → deployment prepare/execute → cloud_status | 服务 ready |
| 评测 | 现有就绪部署+冻结题集 → evaluation prepare/execute | 结果与逐题证据 |
| 实验 | experiment_read / experiment_save | 完整可比结果及有证据的决策 |
| 项目管理 | project_read → 对应 cloud_prepare/execute | 所请求管理结果 |

完整闭环只在用户要求时组合这些流程，每步复用已有就绪资产。某步失败先恢复原记录；不要重跑已成功的上传、训练或部署。独立工作台可按相同项目查看平台任务与资产；本地草稿分别维护，不需要关联会话。
