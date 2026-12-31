# 更新记录与 Release notes

## 0.24.4

- 登录和切换账号时可选择中国（南京）或国际（新加坡）线路。国际线路新增对 aicloud.agnes-ai.com 的网络访问权限。两条线路共享同一账号的项目和任务，切换线路无需重新输入 Token。
- Choose China (Nanjing) or International (Singapore) at sign-in or when switching accounts. The international route adds network access to aicloud.agnes-ai.com. Both routes share the same account, projects and tasks. You can switch routes without re-entering your token.

- 登录页的「前往开通 Key」链接随工作台语言切换，中文打开中国站，英文打开国际站。
- The sign-in page’s **Get a key** link now follows the workbench language, opening the .cn site in Chinese and the .com site in English.

## 0.24.3

- 从本地文件创建云端评测题集只需一次审批。插件直接提交题目和参考答案，不再另存评测数据集。创建明确失败时会提示并清理临时文件。
- 本地文件分片传输支持 gzip 压缩，单文件上限仍按原始大小计算。任务和资产列表为空时只显示提示文字。
- Creating a cloud benchmark from a local file now takes one approval. The plugin submits the cases directly without creating a separate dataset. If creation fails, it shows an error and clears the temporary file.
- Local file transfers support gzip compression. The size limit still applies to the original file. Empty task and asset lists now show text only.

## 0.24.2

- 工作台上传训练数据和评测文件时直接选择本地 JSON 或 JSONL 文件，单文件上限提升至 4 MiB。移除工作区路径入口，改进分片传输和错误提示。
- 我的训练和可视化训练支持选择思考策略。试聊和评测根据服务能力提供保留历史思考选项。训练列表同步任务详情中的完成状态和输出版本。
- Select local JSON or JSONL files up to 4 MiB for training and evaluation in the workbench. The file picker replaces workspace paths and provides clearer transfer errors.
- Both training views support thinking policies. Chat and evaluation offer history preservation on supported services. The training list reflects completion and output versions reported in task details.

## 0.24.1

- 登录页新增「前往开通 Key」入口。在新标签页打开 Agnes 平台后，注册账号并进入「开发者服务」开通后训服务 Key。调整了英文登录说明、按钮和功能图标的对齐方式。
- The sign-in page now links to the Agnes platform in a new tab. Select **Get a key**, register, then open Developer Services to get a post-training key. The English layout keeps the link beside the sign-in instructions when space allows and aligns the feature icons with their headings.

## 0.24.0

- 可视化训练支持计算图回放、算子跨步对比、检查点和权重上传记录。模型结构按训练清单展示 LoRA 绑定和冻结状态。
- 试聊和评测可按服务能力控制深度思考。试聊默认使用服务提供的输出额度，显示回答截断和结束原因。
- 退役版本直接进入原生审批。工作台可复用最近查询的项目管理权限，批准后重新校验。暗色工作台修复了桌面四角露白的问题。
- Visual training adds graph replay, operator timing comparisons across steps, checkpoints and weight upload history. The model view shows reported LoRA bindings and frozen layers.
- Chat and evaluation support thinking controls where available. Chat uses the service output limit by default and reports truncation and the finish reason.
- Model retirement opens native approval directly, reuses recent project role checks during preparation and rechecks permissions after approval. The dark desktop workbench now fills all four corners.

## 0.23.36

- 列表和详情中的退役操作直接进入原生审批。退役失败时用气泡提示原因，模型资产列表不再展示失败回执。
- Model retirement now opens native approval directly. Failed attempts appear in a notification and no longer create model rows.

## 0.23.35

- 可视化训练接入 OpenAPI 1.4.63，按实际计算图和训练事件回放算子耗时。新增检查点历史和上传曲线，支持训练清单中的逐层 LoRA 绑定及冻结层状态。
- Visual training now links measured operators to verified graphs and shows reported checkpoints, upload samples, adapter bindings and frozen layers.

## 0.23.34

- 训练、评测和部署展示平台返回的排队预估与实时队列位置。队列已满时提示重试时间，部署排队期间暂停保留时间倒计时。

- 可视化训练的配置、确认、监控和任务操作面板在画布内展开。桌面上画布自动缩放，窄屏上保留顶部预览。

- 可视化训练移除排队时的重复资源入口。计算环节按事件耗时和类型调节回放节奏，沿连线过渡。监控、节点详情和操作抽屉采用统一的悬浮面板。

- 模型结构读取时显示旋转粒子球，加载后展开详情。逐层适配器按绑定路径统计，模板和未确认的参数量单独说明。

- 训练画布对批量到达的计算事件逐个回放，中心特效与高亮同步，实时步数和指标独立更新。

- 提交训练时，校验配置和准备请求各调用一次 AGH，保留原生审批。

- 训练校验和进度刷新只写入新增或变化的工作台记录，减少历史任务较多时的等待和连接超时。

- 可视化训练在计算事件延迟上报时自动重试，结束后补查历史事件。监控面板的 Epoch 最多显示三位小数。

- 训练步数预估以本地化明细展示计算依据，并在 GPU 卡数待分配时说明可以继续提交。

- 按配方筛选训练模型并在提交前复核。画布对齐 SFT、CPT、DPO 和 GRPO 的计算环节，支持并行打分及组内明细。缺少事件时展示灰色流程，冻结微调仅展示基础架构。

- 接入训练步数预估、计算事件、历史曲线与模型结构。发布阶段显示上传进度，微步不可用时保留常规阶段和步数。

- 工作台各模块的操作消息改为可关闭的悬浮提示。修复画布节点文字裁切、监控区过窄、浅色连线过淡和审批恢复后停留在空画布的问题。

- 新建训练时，「项目模型」只显示当前项目已保留且可继续训练的训练产物和导入版本，平台基础模型单独列出。

### English

- Training, evaluation and deployment show platform queue estimates and current positions. Full queues show retry guidance. Deployment retention stays paused while queued.

- The training canvas replays batches of reported stages in order, keeping the animation in sync with the pipeline while metrics stay current.

- Training validation and preparation now each use one AGH effect. Native approval still gates submission.

- Training validation and progress updates now save only new or changed workbench entries to reduce delays and connection timeouts with large histories.

- Localized step estimate details and clarified that pending GPU allocation does not prevent submission.

- Filter and validate training models by recipe. Updated SFT, CPT, DPO and GRPO pipelines support parallel scoring and group details. Missing events leave the diagram gray. Frozen fine-tuning shows only the base architecture.

- Added platform step estimates, compute events, historical curves, model metadata and upload progress. Jobs without compute events retain stage and step tracking.

- Added dismissible floating notifications across the workbench. Fixed clipped canvas labels, monitor sizing, light theme connection contrast and navigation after approval recovery.
- When starting training, **Project models** shows only retained training outputs and imports eligible for further training in the current project. Platform base models appear separately.

## 0.23.33

- 会话进度面板将已停用的任务标为只读历史，保留最后记录的状态。查询旧任务立即返回。旧凭据签发记录可与当前任务一起查看。
- 评测资源说明明确申请与释放均需原生审批。移除已失效的凭据目录设置。请在工作台登录。
- 插件帮助页提供独立的中文和英文指南。安装包只附带用户文档。

### English

- The conversation panel labels retired tasks as read-only history and shows their last recorded state. Queries return immediately. Historical credential issuance records can appear alongside current tasks.
- Resource requests and releases require native approval. The obsolete credential directory setting has been removed. Sign in through the workbench.
- The plugin includes separate Chinese and English help pages. Developer documentation stays in the source repository.

## 0.23.32

- 本地题集导入审批显示题集名、实际题数和写入范围。导入成功后，列表按同一请求的回执更新状态。
- 修复切换部署与评测卡片时重复读取详情的问题。
- 增加只读 `turn_end` 钩子。对话正常结束且已返回相同终态卡片时，跳过重复提醒。升级时请核对新增权限。

### English

- Local benchmark approvals show the name, actual case count, and write scope. The list reflects the matching import receipt.
- Switching deployment or evaluation cards no longer triggers duplicate detail reads.
- Review the new read-only `turn_end` hook when upgrading. It suppresses duplicate notifications after a normal turn ends with the same final status card.

## 0.23.29 至 0.23.31

七个模块采用统一布局。长列表在表格内滚动。训练页面新增分栏监控。审批前关闭准备中的抽屉时，列表不再误报连接变化。

### English

The seven modules share a layout. Long tables scroll within the page. Training now has a split monitoring view. Closing the drawer during preparation no longer reports a connection change.

## 0.23.28 及更早的预览版

工作台支持 Token 登录、切换账号和选择项目。可上传训练数据、微调模型、部署服务、创建评测题集并对比结果。对话支持查询进度和订阅提醒。提交、停止等操作需要核对原生审批。

### English

Preview versions introduced token sign-in, account switching, and project selection. The workbench supports data uploads, fine-tuning, deployment, benchmarks, and result comparison. Chat supports status checks and notifications. Review native approvals before submitting or stopping tasks.
