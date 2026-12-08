> 历史版本记录。当前接入见 [公网 MCP 1.4.19](public-mcp-1.4.19.md)，旧双 MCP 与 REST 主链路描述不适用于 0.4.0。

# 0.3.0 补充

规划草案新增可选 recipeId/trainingOptions，变更后重新确认；平台配方最终校验参数。模型目录仍为已登记版本，不称 COS 全量库。当前实现及验证见 [Eval 5.3 接入记录](eval-5.3-integration.md)。下文历史联调记录保留原时间语境。

# 训练规划（0.2.0；含 0.1.5 验收历史）

用户在聊天中提出训练意图，Agent 使用 posttrain-start / posttrain-plan，按原生多轮对话询问并补全，调用真实 MCP，右侧自动显示检查进度。没有自定义选择卡片，没有定时推进的模拟结果。这是规划阶段，不会上传、占卡或开始训练。

## 模块与权限

- Skill：理解意图、提问、解释真实候选、请求用户确认；不拥有状态或执行授权。
- posttrain_plan：通过 Host tools.invoke 调用两个现有 MCP，只使用只读业务入口。所有嵌套调用仍受当前会话权限、工具过滤和取消控制。
- posttrain_plan_read：读取当前会话/通道的保存草案，不访问上游。
- OwnedStore：store 命名空间保存脱敏规划、版本 ID、权限检查、缺失字段和展示引用。key 派生自 Host 注入 session/lane，参数不能指定其他会话。带 revision 比较与 operation 隔离；刷新取消中的只读操作不会重复创建训练。修改会清除旧确认。
- 右侧：使用 AGH Intelligent UI 的只读状态和执行记录表，placement.inline=false/workbench=true，actions=[]。只显示非 pending 的真实检查，结果用简短用户文案表达；不显示规划清单百分比、未选字段、能力边界或技术 ID。补全与确认继续通过原生对话进行。

插件新增 store 能力，需沿用 AGH 插件版本信任审阅。plan 工具写本地草案，故没有伪装成只读工具；业务 API 均为只读。确认文本只保存用户意向，executionAuthorized 始终 false，executionReady 仅在默认方案可准备时为 true，任何未来外部写操作仍需原生审批和受控执行器。无 API 地址可写入参数，无任意工具调用参数；凭据不返回给模型或 UI。

## 交互与真实检查

1. start：保存已知目标，检查两侧身份，查询项目角色与基础模型版本，显示缺失字段。
2. Agent 在原生对话中询问项目/模型/目标，read 当前 revision 后 update。
3. 项目有效后，查询项目的数据集和运维评测池，自动推进工作台。模型 ready_at、数据 state=ready/can_train=true、角色 owner/admin/editor 是规划前置，不代表质量验收或服务端最终授权。
4. Agent 继续询问数据版本及验收条件；以真实 ID 和页码保存。项目改变会清除旧数据选择。
5. 完整且检查通过显示 draft-ready。用户在对话中确认后 confirm 重新查询，成功为 confirmed-draft。不能启动训练。

只有目标、验收条件、项目、模型版本、数据版本为初版必填。预算、训练方式、卡型、限制可记录用户意向，不能凭空生成报价或平台支持承诺。接口容量是 eval_run，GPU 总量不等于可用训练卡。资源收尾显示“未申请资源，无待回收资源”，不显示“还卡成功”。评测版本与部署在待对接表中明确列出。

## 恢复和初版范围

- 每个会话/通道一份规划，新任务开新会话。重复 start 返回已有草案。
- update/refresh/confirm 需要 expectedRevision，冲突先 read。取消后检查停留未完成，refresh 重新查询；不靠后台计时器伪造结果。
- 查询失败显示 blocked，不以历史成功替代；工作台失败不丢草案，workbench=unavailable，用户可 refresh 恢复显示。已关闭的旧 surface 不复用；失败后的显式 refresh 可新建展示。无限次关闭/重建仍受 AGH 每会话 surface 上限约束。
- 模型/数据按真实 next_page 翻页，每页最多 40 项并标 truncated，选择项在该页时保留。项目目录最多 40 项，超出需要后续搜索/过滤能力。不能将截断或第一页视为完整列表。
- 同版本 OwnedStore 保持重启恢复；跨版本存储迁移尚未承诺。UI 为投影，浏览器刷新按原生 UI ledger 恢复；草案状态以 store 为准。
- 原生对话中的训练意图确认不是执行批准。0.2.0 训练需单独原生审批；执行器与真实资源收尾限制见 execution.md。

## 第三方来源与待接入

见 integration-status.md；本版不修改科研/运维系统，不把已有 API 未封装误写为供应方未提供。

- 公网接入包：AGH-5.2.0-公网项目API接入包-20261203-r2，OpenAPI 1.3.1，接入指南。已有 me/projects/base-models/project datasets/benchmark capacity，只读适配已可用；上传/训练链路已在 0.2.0 封装，生产成功终态和新产物仍待验收。
- 科研双服务设计：https://my.feishu.cn/wiki/JLmywJBFKiZJCFkoGmJchW6Jnjg 。训练资源等尚需冻结契约，见表。
- Eval 5.3：https://agnes-ai.feishu.cn/docx/UzfKdJV6poSh5OxfKnxcfi37npf 。不是已经上线接口的证明。

## 验收

用合成公开 author host 测试权限/跨项目/版本、分页、冲突、取消、会话隔离、重启恢复、API/UI 失败与工作台 schema。当前 AGH 另用独立验收会话调用真实 MCP 和 UI，核对 tool/result 和 uiRead。不会创建训练、租约或部署，不输出用户资产/身份原文。

## 当前实例验收（2026-12-03）

当前 AGH 独立会话完成四轮实际规划：意图提出 → 真实项目/模型选择 → 数据版本与验收补全 → 对话确认。双 MCP 的身份、目录、容量查询均成功；同一右侧 surface 自动更新到修订 30，最终六项检查完成、confirmed-draft，executionAuthorized=false、resources=not-requested。浏览器已核对右侧“界面”面板实际显示进度、角色、版本和待对接表。

原 MCP 启动命令指向可回收安装快照，升级回收后曾失联。已按用户明确批准，通过原生管理与 MCP 连接助手改为持久开发插件目录下的 dist/mcp/ops.mjs 和 research.mjs，保留 network 沙箱，均恢复 ready。其他部署也需使用持久运行目录；插件不自动覆盖用户的既有 MCP 定义。

验收仅查询业务接口，未上传、申请租约、训练、评测或部署。生产资产与身份原文未写入源码，详细回执只留在本机临时验收记录。打包回归检查 esbuild 实际外部依赖是否全部属于已声明且 Host 支持的公开模块；另外通过当前 AGH 原生安装、激活和四轮执行验证部署链路。
