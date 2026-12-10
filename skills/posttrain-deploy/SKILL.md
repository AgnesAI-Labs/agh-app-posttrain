---
name: posttrain-deploy
description: 部署真实模型版本、观察排队和冷启动、试聊已有服务、停止服务和确认资源回收。
---

# 模型服务

先核对完整 modelVersionId 的来源、项目与可部署状态，查询项目推理规格和模型限制。直接部署已有模型无需训练；前轮产物也可用本空间 trainingRunId，但不能把原生 jobId 当该 runId。名称仅供展示，训练列表输出版本与部署选择必须是同一个完整版本 ID。

cloud_prepare(operation="deployment",projectId,modelVersionId,...) 冻结平台支持的 startupProfile/site/framework/resourceProfile/contextLength/maxCompletionTokens/ttlSec，再 cloud_execute 原生审批。首次验证建议保留1800秒，仍须在当前规格允许范围；TTL 从平台受理起含排队和冷启动，不是 ready 后重新计时。权重准备100%不等于服务ready；按queue、readiness、lease、expiresAt和日志判断。

容量不足保持原请求观察；不能未经授权停止既有服务，也不盲目新建多个部署。需要停止时核对具体 deploymentId 再审批 stop-deployment，删除受理不是物理资源已回收。

试聊支持当前项目 deploymentId 或本空间 deploymentRunId，恰选一个；prompt 或 messages 恰选一种，可按平台限制设置 temperature/topP/maxTokens。chat 经独立原生审批，返回用户请求的回答。未知试聊不自动重发；只部署不自动试聊或评测。
