---
name: posttrain-deploy
description: 独立部署已有模型、试聊与停止服务；不要求训练或题集。
---

# 后训练 deploy

只部署已有模型直接使用 modelVersionId，不创建训练草案、不要求训练数据或评测题集。部署 ready 后停止；试聊、评测和停止服务仅在用户要求时继续。

查 read_serving_profiles，从同一记录选 site/framework/resourceProfile/startupProfile；contextLength/maxCompletionTokens/ttlSec 均按目录范围。deployment 引用成功 trainingRunId 或明确可用 modelVersionId，经独立审批后等 ready；使用 endpoint.modelName 试聊。chat 单独审批、非流式、请求预算不超过部署 cap。stop-deployment 经审批后核对 deleted/expired 和 resourceReleasedAt；受理不等于释放或费用结清。
