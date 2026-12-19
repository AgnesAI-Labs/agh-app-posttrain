> 0.9.0 登录更新：以下 env / credentialDirectory 描述仅为历史记录，现已停用。当前以 [Token 登录说明](login.md) 为准；URL 仍内置。

> 历史版本记录。当前接入见 [公网 MCP 1.4.19](public-mcp-1.4.19.md)，旧双 MCP 与 REST 主链路描述不适用于 0.4.0。

# 0.3.0 补充

普通训练支持确认并冻结 recipeId/trainingOptions；旧模型检查、数据质检和探针计划已停用，旧记录仅可读取。[Eval 5.3 接入记录](eval-5.3-integration.md) 仅供历史参考，当前接口依据见 [1.4.40 核对](contract-1.4.40-review.md)。下文为 0.2.0 默认链路历史说明，能力状态以当前接入记录为准。

# 平台默认训练接入（0.2.0）

按公网 OpenAPI 1.4.19 及 2026-12-07 实时 MCP 合同接入，不改变 AGH 底座。不支持自选训练卡、报价、硬预算或任意训练参数；支持项目配方明确开放的五项参数，见 mcp-2026-12-07.md。模型、数据、训练进程和产物仍在科研平台；AGH 本地只传文件、保存脱敏记录并观察任务。

## 模块和兼容

参考随开发资料提供的 Eval 5.2 发布包（dist/bundle.mjs 的 startProfileEval、managed profileRuntime、directHttpCloudJobRunnerAdapter、终态 wakes），复用其任务托管模式，没有复制评分器或修改 Eval 插件。
- 双 MCP 保持只读：科研增加 inputs、项目模型、任务列表/详情、observations、artifacts、results；共 12 个工具，运维仍 4 个。
- 受控插件工具执行写入：prepare 固定不可变请求，submit/reconcile/cancel/upload_execute 要求原生审批，并验证 Host 注入证明。直接固定 REST 适配器与 Eval 的后端执行模式一致，不把写 API 暴露为可绕过批准的原始 MCP。
- profileRuntime 的 posttrainworker 使用 OwnedStore、后台轮询、shutdown 和终态 wakes。只有实际 Job 回执才进入自动观察，恢复绝不自动 POST。会话/通道范围由 Host 注入值派生，输入不能指定 actor、scope、role 或 approved。
- Intelligent UI 只投影真实状态，全部进度在右侧，无自定义对话卡片。新增 API range ^5.25.0，声明 store/wake/network/只读工作区/managedServices；旧 AGH 不满足时不能加载。规划确认仍 executionAuthorized=false；executionReady 仅表示可准备默认请求。

## 文件与任务流程

1. 已有数据直接用真实目录 ID。新文件先 upload_prepare 计算大小/SHA-256，原生审批 upload_execute 后才上传。支持工作区文件和当前会话附件（附件最多 32 MiB），仅 JSON/JSONL alpaca-sft-v1。
2. 默认分片创建会话 → 查询布局 → 签名分片 → COS PUT → finish → verifying → ready。持久化 uploadId/已确认字节和版本，不保存字节和签名 URL；COS 不接收平台 Authorization，不跟随跳转。恢复重新核对文件摘要与服务器确认分片，需新一次原生审批。direct 小文件限 4 MiB，未知结果不自动重传。
3. 原生对话完成规划并确认；用户明确要开始后 training_prepare 固定项目/模型/数据版本与 specDigest。预算、卡型和不支持的方法必须解决，不会默默忽略。
4. training_submit 另行原生批准。写前保存 submitting，Idempotency-Key 固定为本地 runId，请求体只有 dataset_version_id/model_version_id。立即保存实际 Job ID；202 是受理，非成功。
5. 真实 observations 更新阶段、step/epoch/Loss；无真实百分比则不展示百分比。succeeded 后分别读取 artifacts 和 results，不把产物读取失败改写为训练失败。只显示元数据与 SHA，不传内部 backend_ref、下载签名或权重。
6. cancel 另行批准；requested、unknown 和 cancelled 独立。没有取消幂等/独立回执时，unknown 仅观察，不自动重发。
7. 终态尝试以固定通知幂等键入队原会话。queued 与 delivered/refused 分开，通知失败重试不重复提交训练。

## 恢复和展示边界

- 请求超时/断线保留 unknown。training_reconcile 经新审批以原键与原请求核对，不创建新任务；重启中的 submitting 也变 unknown。
- 相同版本的同一 OwnedStore 可恢复；跨版本仍需升级验收，不保证迁移任意旧存储。现有规划 key 和结构保持兼容，新执行记录独立前缀。
- 后台 worker 按平台 poll_after_seconds 自动查询，插件停止会撤销信号并等待在途工作。浏览器或会话结束不会取消云端任务。
- 右侧原生工作台在 posttrain_execution_status 的观察窗口（最多 45 秒，受 Host 工具期限约束）内自动刷新。Agent 可连续观察，无需用户点进度。回合停止后展示暂留最后观测，后台继续查询，终态尝试唤醒更新。当前没有浏览器永久订阅流；如果要求关闭回合后仍连续刷新，需下一步接入声明式 UI 数据流，不能用伪造计时替代。
- 资源状态独立为 platform-managed-unconfirmed；没有训练租约/回收/结算 API，绝不显示已还卡。eval_run 租约不是训练资源证据。
- 文件中断不等于远程清理，缺少上传删除/取消契约；保留暂停/未知并说明。没有在后台保留已过期的 ToolContext/fs 来继续读用户文件。

## 本机凭据与升级

保留用户选择的私有 0600 .env.local，不接凭据管理，API 地址仍由源码版本固定。MCP 从持久运行目录读取。
后端由 AGH 安装快照加载，快照不能追加私有文件，否则破坏摘要。管理员用原生插件配置 credentialDirectory 指向含私有文件的持久目录，仅保存目录位置，不保存 Token，不开放 API URL 配置。通用包排除私有文件，迁移机器时另行部署。

## 已有能力与第三方待补

来源是本地公网接入包 r2 的 OpenAPI 1.3.1、调用约定、接入指南和验收状态；设计文档不是上线证明。
- 已有：项目身份/目录/权限、小文件和分片上传、固定版本训练提交/列表/详情/取消/观察/产物/结果。本版完成 AGH 适配。
- 科研仍需：成功训练及新产物的生产验收；统一文档重复定义的 TrainingResult（manifest receipt 与完整交接结果不同）；取消幂等/回执、上传取消清理/保留周期；HF 服务端导入、科研体检/RSI/自由参数及部署契约。
- 运维仍需：训练专用卡选择、报价、硬预算、租约与释放/结算回执。现有 benchmark/capacity 仅 eval_run，本版不调用它来锁训练卡。
- AGH 后续：Eval 5.2 实际交接与固定评测版本、后台工作台订阅流、部署接入。当前不重新开发评分器。

验收不运行生产训练、锁卡、部署或上传真实数据。合成测试验证写链路与审批，当前实例只做真实只读查询和本地准备；生产端到端成功必须另有实际 Job/产物回执才能声明。

## 工作台中的数据、模型与评测

- 训练上传在计算 SHA-256 的同一次读取中检查 UTF-8、JSON 数组或 JSONL 以及 Alpaca 必填字段。浏览器小文件可在本机预览开头，提交前还会检查所选格式。标准评测用例使用唯一的 caseId、prompt 和 answer。平台仍负责最终校验。
- “我的数据”按训练数据、评测题集与云端题集分类。评测用途的上传只进入评测题集。平台标记 invalid 的版本可从“需处理”进入详情。
- 模型版本支持按已加载的、同项目成功训练回执中的来源任务 ID 查找。单轮与多轮试聊各保留本次表单的输入，仅当前模式的消息进入请求。
- 评测使用平台已就绪的服务和冻结题集。服务缺少模型版本或必要预算时，准备阶段读取 context-check，核对目标、题集版本、快照摘要、模型与预算。无法确认时阻止提交。执行前重新核对，结果未知的请求仍走原恢复路径。
- “暂时收起”仅改变当前列表中的待确认记录显示，可用“全部展开”恢复。不撤销审批，不删除记录，不停止平台任务。实际待审批或结果未知的操作仍需核对原请求。
