# 1.4.40 接口依据与接入差距

本次核对使用用户提供的原始 `AGH OpenAPI 1.4.40.yaml`，`info.version: 1.4.40`，SHA-256：`d7281f3775e3ad73a5dc8482429262a4996d4cbbd4c7f53cb2f9bcc8936df5ce`。本文只记录合同事实与实现判断，不保存内部手册正文、账号、Token 或真实任务记录。

接口仍使用既定平台 origin。手册包含 76 个操作；原有 1.4.30 集成表覆盖的 69 个 operationId/方法/路径仍存在，新增 7 项。插件保留既有 `contractVersion/mcpCatalogRevision: 1.4.30` 标识，表示已接入基线，不能以本次核对冒充 1.4.40 全量接入。下表是本次重点核对的选项及行为，不是所有响应字段的完整兼容性认证，更不代表线上可用性验收。

## 选项依据与修正

| 工作台能力 | 1.4.40 合同依据 | 当前处理 |
| --- | --- | --- |
| 训练目标、更新方式、配方、超参 | `listProjectTrainingRecipes`、`readProjectTrainingInputs` | 读取当前项目真实候选；五项 UI 数值参数仅在配方公布时显示，执行前再次校验 |
| 模型、数据、题集、服务选择 | 各项目目录及公共基模目录 | 来自实际目录与已验证记录，保持项目隔离、版本标识和就绪校验 |
| 部署站点、框架、启动配置、资源规格 | `listProjectServingProfiles`、`ProjectServingProfile` | 按项目返回联动筛选；协议枚举不用于补造项目候选；保留 `allocationMode` 只读字段 |
| 部署 TTL、上下文及输出预算 | `ProjectServingDeploymentRequest`、`ProjectServingProfile` | 协议 TTL 默认 1800 秒，仍受当前 profile 上限限制；显式参数不超过已公布限制 |
| 试聊 Token 默认 | `ProjectDeploymentChatRequest` 的 `max_tokens` 默认值 | 128 有合同依据，仍受部署有效输出上限限制 |
| 评测资源规格 | `Submission.resourceProfile` 是可选字符串，无候选枚举；手册无评测规格目录接口 | 移除固定四项下拉及强制 `cpu-small`；高级设置允许填写已确认规格，未指定则省略字段，有租约则沿用原规格 |
| 评测租约规格 | `ResourceRequest.profile` 明确四项枚举 | 直接使用工具 schema 中协议枚举，去掉前端重复列表；当前容量以 `readCapacityInProject` 和实际受理为准 |
| 租约 TTL | `ResourceRequest.ttlSec` 默认 21600 秒，范围 1–86400 | 保留插件原有显式策略 3600 秒并在页面说明，避免静默延长资源占用 |
| 评分器 | 题集目录返回 scorers；生成预算路由枚举 `exact-text-v1/gsm8k-v1/multiple-choice-v1` | 目录用于冻结题集候选；生成预算读接口单独验证，409 表示当前运行时或策略不可用，不当作可用能力 |
| 评测范围 | `Submission.caseLimit`，context-check 对范围另有说明 | 全量省略 caseLimit；小样本由用户选择后显式传正数，未传不会被改为 0 的 smoke 语义 |

租约枚举与评测提交字符串不是同一项合同；评测 GPU 容量为 0 也不能推导出平台评测规格目录。缺少目录是 API 能力边界，前端不填入猜测候选。用户显式规格及默认值都在审批前冻结进请求；升级不改写已准备/已提交记录的正文、幂等键和摘要。

## 1.4.40 新增、尚未接入

| 方法与项目下路径 | operationId | 能力边界 |
| --- | --- | --- |
| GET `workload-traces` | `readProjectWorkloadTrace` | 按 jobId 或 Trace ID 关联工作负载；当前已有 workload observation 与故障事件查询，不等于已接入此新接口 |
| GET `benchmark/benchmarks/{benchmarkVersionId}/context-check` | `checkProjectBenchmarkContext` | 只读 tokenizer 上下文估算；当前插件不能声称已完成该预检，也不能保证边界提示词能装入 chat template |
| GET `training-recipe-versions` | `listProjectTrainingRecipeVersions` | 配方版本目录未接入 |
| POST `training-recipe-versions` | `createProjectTrainingRecipeDraft` | 创建配方草稿未接入 |
| GET `training-recipe-versions/{versionId}` | `getProjectTrainingRecipeVersion` | 配方版本详情未接入 |
| PATCH `training-recipe-versions/{versionId}` | `updateProjectTrainingRecipeDraft` | 修改配方草稿未接入 |
| POST `training-recipe-versions/{versionId}/publish` | `publishProjectTrainingRecipeVersion` | 发布配方版本未接入 |

后续接入写接口需各自闭合参数、项目权限检查、原生审批和未知结果恢复设计，不复用通用 URL 转发，也不因为技能说明而扩大授权。

## 已移除的旧扩展

`inspect-model`、`upload-raw`、`prepare-data`、`training-plan`、`planned-training` 不在已核对的公开 1.4.40 合同中。新工具输入、执行分支、旧私有查询路由与技能操作指引已移除。已保存记录保留只读展示，禁止新建、执行、重放和取消，恢复及后台轮询跳过这些记录；历史显示转换与旧标签仅为读兼容而保留。

本地 `posttrain_plan` 是当前训练配置校验和冻结流程，不是已停用的旧云端 `training-plan`，继续保留。当前专用上传、训练、部署和评测链路不依赖已停用扩展。历史 Eval 5.3 文档已明确标为历史，不能用来指导新调用。

## 验证与交付状态

本次仅修改独立插件，没有改动 AGH 底座、工具链或依赖，没有提交真实云任务，也没有安装、重启或更新用户正在运行的插件。源代码构建和合成测试结果见 [开发验证](development.md)。以上是文档及实现核对，不是运维故障确认；新接口的实际部署、权限与返回质量仍需独立联调。
