# 1.4.30 能力入口与验收边界（0.12.0）

> 本表记录历史版本的入口。当前工作台的项目管理只提供成员和待处理邀请，具体操作见[工作台说明](workbench.md)。

本表覆盖公开合同 69 个 operation：66 个通过固定 MCP 路由，3 个凭据管理操作通过固定 REST 路由。每项均有工作台主流程、详情入口或其受控后台步骤。接口有路径不等于在所有真实项目/Runner 上可用；平台权限、实时容量和 Runner 明确拒绝仍必须原样处理。内部原始资料、凭据和真实私人日志不进入仓库。

## 保持的边界

- 项目业务身份与个人 API Token 管理权限分开。登录仅内存，管理流程不替用户切换身份或持久保存 Token。所有外部变更均单独原生审批；签名下载也需用户主动准备/确认，秘密回执不进入工具输出和持久记录。
- 未知的幂等创建继续原键/原正文；没有幂等保证的管理变更和试聊不盲目重发。取消请求受理与取消终态分开；部署 `deleted/expired` 仍须 `resourceReleasedAt` 才确认回收；租约以真实 `released` 状态确认。
- 训练采样与 GPU 只显示已收到的真实值，不补零、不按耗时伪造进度。普通轮询用 `pollAfterSeconds`，补证据用 `retryAction/retryAfterSeconds`。平台合同未承诺每步实时出样或 SSE。
- 工作台浏览器选文件为 2 MiB；工作区路径上传支持 512 MiB，仍经 Host 文件权限和摘要复核。新评测数据转换/上传为 64 MiB、50000 题；旧编码恢复保持原 32 MiB/100000 题。大云端题集通过 ready 评测数据版本冻结，本地 OwnedStore 题库及内联少量用例保持原存储预算，不绕过 Host 配额。
- 多轮消息最多 32 条，实际 Token 上限受部署预算约束。交互请求与记录受 Host 大小预算限制；过大请求明确拒绝。试聊长回答显示截断标记并保留响应 ID、用量和结束原因；不把部分回答冒充完整内容。
- 实验按轮次保存输入/数据/配方/训练/产物/基线/候选和决策证据。各外部任务分别审批。两边必须 completed、同一不可变题集和范围、完整 caseId 对齐；接受决策还需当前范围内的真实模型版本证据。远端历史结果可对比，证据不足不登记接受。分页收集为登录/作用域隔离的短时内存缓存，受限批次续读，不把“收集中”标成可比较。
- 产物内容返回短时签名链接，保留文件摘要与版本等元数据；原始存储路径、凭据和签名不写入业务记录。健康探测单独显示，不冒充端到端 P95/P99。

## 全部操作

| operationId | 工作台 / 后台使用位置 |
| --- | --- |
| `readApiSubject` | 登录身份校验 |
| `listPreparedPlatformBaseModels` | 训练/部署的公共模型选择与分页 |
| `listProjects` | 所属项目目录 |
| `createProject` | 项目管理 → 创建项目；个人 API Token 权限由平台验证 |
| `listProjectTokens` | 项目管理 → 项目凭据（固定 REST） |
| `issueProjectToken` | 项目管理 → 签发凭据（审批；一次性加密回执） |
| `revokeProjectToken` | 项目管理 → 撤销凭据（审批） |
| `listProjectMembers` | 项目管理 → 成员 |
| `inviteProjectMember` | 项目管理 → 邀请成员（审批） |
| `updateProjectRole` | 项目管理 → 修改角色（审批） |
| `removeProjectMember` | 项目管理 → 移除成员（审批） |
| `listProjectInvitations` | 项目管理 → 待处理邀请 |
| `answerProjectInvitation` | 项目管理 → 接受/拒绝邀请（审批） |
| `readProjectTrainingInputs` | 训练候选/提交前复核 |
| `listProjectDatasets` | 数据版本列表与训练/评测用途候选 |
| `publishProjectDataset` | 数据 → 小文件上传（审批） |
| `createProjectDatasetUpload` | 数据 → 分片上传（审批） |
| `readProjectDatasetUpload` | 上传原记录回查/恢复 |
| `signProjectDatasetUploadParts` | 上传执行器 → 签名分片（不返回平台 Token） |
| `finishProjectDatasetUpload` | 上传执行器 → 完成并等待真实 ready |
| `listProjectTrainingJobs` | 训练任务中心（page 分页） |
| `submitProjectTrainingJob` | 新建训练 → 校验 → 固定请求 → 原生审批 |
| `listProjectFailureEvents` | 项目管理 → 故障事件；详情按 Trace 关联分页 |
| `readProjectWorkloadObservation` | 训练/服务/评测统一观测；按建议间隔轮询，终态按 retryAction 补证据 |
| `readProjectTrainingJob` | 训练详情/原记录核对 |
| `cancelProjectTrainingJob` | 本地或项目训练 → 取消（审批；继续确认终态） |
| `readProjectTrainingObservations` | Trainer 中间采样、轮次/尝试及真实历史累计 |
| `readProjectTrainingMetrics` | 训练 GPU 仪表、显存堆叠、温度区间、功耗面积及原始采样 |
| `readProjectTrainingLogs` | 训练日志、阶段计数和结构化诊断 |
| `listProjectTrainingArtifacts` | 训练详情 → 产物目录与分页 |
| `readProjectTrainingResult` | 训练详情 → 正确版本/Manifest 回执 |
| `readProjectTrainingArtifact` | 训练详情 → 训练产物 → 下载（审批签名，内存回执） |
| `listProjectModels` | 模型资产与训练/部署候选分页 |
| `getProjectModelQuota` | 项目管理 → 模型额度 |
| `releaseProjectModelVersion` | 模型详情 → 退役版本（审批） |
| `listProjectModelImportSources` | 模型 → 平台来源（无多余 page） |
| `listProjectModelImports` | 导入/下载目录 |
| `startProjectModelImport` | 模型 → 导入平台基模（审批） |
| `startProjectModelDownload` | 模型 → 从仓库下载（审批） |
| `readProjectModelImport` | 原导入/下载记录回查 |
| `readCapacityInProject` | 项目管理 → 评测容量；租约/评测准备展示容量 |
| `acquireLeaseInProject` | 模型 → 申请评测资源（CPU/内存/GPU/TTL，审批） |
| `readLeaseInProject` | 项目管理 → 租约查询与释放；原租约记录持续观察 |
| `releaseLeaseInProject` | 租约记录或指定项目租约 → 释放（审批） |
| `submitEvaluationInProject` | 评测 → 当前项目就绪服务和冻结题集（审批） |
| `listOrRecoverEvaluationsInProject` | 评测目录（offset 分页） |
| `readEvaluationInProject` | 完整/部分结果、所有汇总指标及计数 |
| `cancelEvaluationInProject` | 本地或项目评测 → 取消（审批；继续确认终态） |
| `scaleEvaluationInProject` | 评测详情 → 调整并发（审批；Runner 可明确拒绝） |
| `getBenchmarkObservationsInProject` | 评测详情 → 分片/原生观测及监控 |
| `listEvaluationLifecycleLogsInProject` | 评测详情 → 生命周期日志/完整诊断/Trace/Pod/分片 |
| `exportTrainingResultInProject` | 模型详情 → 模型训练结果 |
| `signArtifactInProject` | 模型详情 → 下载产物（审批签名，内存回执） |
| `createProjectDeploymentChatCompletion` | 就绪服务 → 单次/多轮试聊（审批），Temperature / Top P / Token 预算 |
| `listProjectServingProfiles` | 部署表单 → 当前项目 site/framework/startupProfile/resourceProfile 联动与限制 |
| `listProjectDeployments` | 服务目录和评测候选分页 |
| `createProjectDeployment` | 已有项目版本/公共可部署基模 → 部署（审批） |
| `readProjectDeployment` | 真实就绪、到期、队列与权重准备 |
| `releaseProjectDeployment` | 本地或项目服务 → 停止（审批；显示释放证据） |
| `readProjectDeploymentMetrics` | 服务监控 → 时间窗口、聚合粒度、指标及健康探测 |
| `readProjectDeploymentLogs` | 服务详情 → 分页日志/诊断 |
| `listProjectBenchmarkCatalog` | 数据 → 公共目录题源/评分器 |
| `readProjectBenchmarkGenerationDefault` | 项目管理 → 默认生成预算 |
| `updateProjectBenchmarkGenerationDefault` | 项目管理 → 修改默认预算（审批） |
| `listFrozenProjectBenchmarks` | 数据和评测的冻结题集目录/分页 |
| `freezeProjectBenchmark` | 数据 → 登记云端题集；本地题集 / 公共目录 / ready 评测数据版本 |
| `readFrozenProjectBenchmark` | 评测准备与实验对比校验不可变题集、Runner 与生成预算 |
| `listProjectEvaluationCases` | 评测详情 → 逐题全部字段；实验 → caseId 对齐对比 |
| `listProjectTrainingRecipes` | 训练目标/更新方式、配方与当前允许的超参 |

## 回归验证

扩展现有适配/云执行/训练测试，并新增此前没有覆盖的管理与实验合同测试。覆盖错误参数、计数和预算脱敏、Pod/分片诊断、原生服务准入、加密一次性回执、固定 REST 路由、跨作用域/登录拒绝、未知结果与旧记录、取消和释放证据、5000 题有界续读、完整性/模型/修订冲突，以及真实客户端的六个分区和目录/题源交互。最终执行命令与结果记录在 docs/development.md；合成验收不等同真实平台写入验收。
