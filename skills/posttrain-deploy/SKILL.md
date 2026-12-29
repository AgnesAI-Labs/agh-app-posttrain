---
name: posttrain-deploy
description: 咨询部署配置、创建推理服务、试聊或停止服务并确认资源回收。只问配置无需查询实际资源，单独试聊复用已有服务。
---

# 部署、试聊和停止服务

仅咨询部署所需配置时，按下文列出必需输入、可选设置及需要平台核实的值后停止。没指定目标时不代选模型、跨项目查询或准备部署。只有要求核实具体可用配置时才查目标项目。

只试聊或停止时先定位现有服务，跳过新建流程。持续排队且用户要求排障时按 `posttrain-recover` 核对阻塞原因。

新部署先按项目核实完整 modelVersionId、版本来源和可部署状态。已有模型可直接部署，前轮产物也可用本空间 trainingRunId 引用。核对输出与部署版本一致，不能用原生 jobId 或名称代替。

- `deployment` 先查 `read_serving_profiles`，按模型和站点支持范围确定 startupProfile、site、framework、resourceProfile、contextLength、maxCompletionTokens、ttlSec。卡数与规格须匹配，精确 gpuModel 与有序 preferredGpuModels 互斥，CPU 或 gpuCount=0 均不带卡型。auto 指定卡型时也须匹配 GPU 规格。默认保留时间按 1800 秒与规格上限取较小值，从受理开始，含排队和冷启动。
- 按 `list_deployments`、`read_deployment` 和 `read_deployment_logs` 核对队列、readiness、租约及 expiresAt。权重加载完成后仍需验证 ready。以详情或聚合观测核对 site、gpuModel、gpuCount、gpuIds、price，报价仅供参考。容量不足继续观察原请求，禁止擅停其他服务或重复创建。
- 仅部署时不自动试聊或评测。`chat` 单独审批，deploymentId 与本地 deploymentRunId 二选一，prompt 与 messages 二选一。按服务上限设置 temperature、topP、maxTokens，省略 maxTokens 使用服务可用额度。返回所问内容，结果未知不自动重发。
- 仅按部署返回的 thinkingControlSupported 和 preserveThinkingSupported 使用 enableThinking 和 preserveThinking，默认省略。保留历史思考要求已启用思考。多轮 messages 中只有 assistant 消息可携带 reasoning_content。仅回传经用户授权的对话历史，避免重复附带内联思考标签。
- `stop-deployment` 核对目标后单独审批。删除受理后继续核实终态和 resourceReleasedAt，历史卡号可能保留。
