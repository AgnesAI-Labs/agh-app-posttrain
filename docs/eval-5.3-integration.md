> 历史接入记录：其中 inspect-model、upload-raw、prepare-data、training-plan、planned-training 已停用，不再提供新建、执行、重放、取消或后台轮询。当前能力以 [1.4.40 核对](contract-1.4.40-review.md) 为准。

> 历史版本记录。当前接入见 [公网 MCP 1.4.19](public-mcp-1.4.19.md)，旧双 MCP 与 REST 主链路描述不适用于 0.4.0。

# Eval 5.3 能力接入（插件 0.3.0）

## 本次交付

| 环节 | 后训练插件现有能力 | 仍需满足的条件 |
| --- | --- | --- |
| 模型 | 平台基模/项目模型目录、模型检查 | 仅消费平台已登记版本；没有独立 COS 全量模型目录和任意权重导入 |
| 训练参数 | 配方查询；在原生对话草案中记录 recipeId/trainingOptions，确认后冻结提交 | 参数限学习率、Epoch、每卡批大小、max_steps、LoRA Rank；还须当前项目配方公布，不承诺任意参数有效 |
| 训练数据 | 保留普通 JSON/JSONL 小文件和分片上传；新增 Harness CSV/JSONL 原件上传与质量检查 | Harness 路径限 256 KiB、256 行；对象版本、摘要及质量/兼容状态必须有效 |
| 训练计划 | 固定模型/数据 revision、配方与硬件画像，查询计划并提交训练 | 平台已登记硬件画像和批准探针；awaiting_probe 不得提交 |
| 进度 | 普通训练实际阶段/指标；Harness 步数、总步数、Epoch、ETA、Loss/LR 等曲线；日志与 GPU 指标只读查询 | 不同 Job ID 必须通过平台映射关联；没有总量时不造百分比，查询失败保留最近事实 |
| 评测 | 云端题集目录/登记，固定本次训练产物部署后评测，状态/题数及平台汇总 | 必须有平台冻结的模板、摘要和可用部署；自有数据格式仍须平台认可 |
| 部署 | 推理规格查询、按训练产物版本或明确选定的已有模型部署、状态、试聊、停止 | 无 serving profile 则停止；试聊非流式、1–512 token；不输出凭据 |
| 恢复 | 按会话/通道隔离、请求写前持久化、原 key 核对、实际终态通知、独立原生审批取消 | 原件上传/试聊未知不能盲目重放；停止受理不等于资源回收或费用结清 |

本插件使用 Eval 5.3 已交付的公开 REST 契约，独立实现受控适配；未复制 Eval 发布包或评分引擎，没有增加 AGH 底座业务模块。

## 用户交互

继续使用 AGH 原生多轮对话补全和确认，所有外部写入独立走原生审批，不新增选择卡片。右侧内置“界面”工作台仅记录已发生和进行中的步骤，保留轨迹式布局。

普通训练/上传用 `posttrain_execution_status`，新增云端操作用 `posttrain_cloud_status`。每次观察窗口最多 45 秒，窗口内自动刷新，Agent 按需继续观察。回合结束后工作台保留最后投影，后台服务继续只读查询；终态通知原会话后再更新投影。**这不表示页面能脱离会话更新事件独立轮询。**

曲线在持久记录中保留最近最多 500 点/指标，工作台最多展示最近 200 点/指标，不声称是任意长训练的完整历史。公开 MCP 曲线查询为有界读取。

## 操作入口

- `posttrain_cloud_prepare({request:{operation,projectId,...}})`：只读校验和保存本地草案，返回 runId/specDigest/review；不远程执行。
- `posttrain_cloud_execute({runId,specDigest})`：独立原生审批后执行冻结请求。
- `posttrain_cloud_status({runId,watchSeconds:45})`：读取/观察当前会话记录并更新右侧。
- `posttrain_cloud_cancel({runId,specDigest})`：独立审批取消 Harness 训练或云端评测；继续查询最终状态。
- `posttrain_cloud_list()`：仅列当前会话/通道记录。

operation 支持 inspect-model、upload-raw、prepare-data、training-plan、planned-training、freeze-benchmark、deployment、evaluation、stop-deployment、chat。

默认重复 prepare 返回原记录。只有用户明确要求再次执行、原操作已有确定终态时，才使用 `newAttempt=true` 创建新的意图；不能用它绕过正在运行、结果未知或仍可用的原服务。

示例（ID 必须来自本会话真实结果）：

```json
{"request":{"operation":"deployment","projectId":"<项目 UUID>","trainingRunId":"<本会话成功训练 runId>","site":"<平台允许的站点>","framework":"vllm","resourceProfile":"gpu-1x","ttlSec":1800}}
```

部署和评测引用本次训练的真实新版本，不使用旧模型或 CPU canary 替代。题集由服务器返回 benchmarkVersionId、snapshotDigest 和 runnerSpec；Agent 不得填写执行命令、镜像或任意端点。

## 兼容与状态边界

- 原 execution:/plan: 记录保留；新增 cloud: 记录，普通训练 spec 的 recipeId/trainingOptions 为可选字段，旧记录仍可读取。
- 回退到 0.2.x 不会自动跟踪新增 cloud: 记录，也不会取消其云端任务；需先核对原任务及服务生命周期，不能把停止本地服务视为远端资源已回收。
- 新操作的请求、摘要、原幂等键和会话范围在外部写入前保存；网络超时保留 unknown，不当作未执行。
- 不信任 Agent 传入的 approved/role。新效果工具 requiresApproval=always，并检查 Host 注入证明；未沿用 Eval 包里免批的写操作设置。
- DELETE 返回 204 只代表请求确认；继续读取服务状态。若平台不保留终态查询回执，则保持待核对，不宣称资源或账单已结清。
- 签名 URL 和数据原文仅存在于批准的传输调用内；Token 不进入工具结果或状态记录。
- 原 MCP serverId、稳定启动路径及凭据读取方式不变。更新包后需 AGH 加载新插件版本，MCP 进程重连后才能发现新增只读工具；不需要因此重新登记启动命令。

## 只读联调事实（2026-12-04）

在当前凭据可编辑项目中，训练配方接口返回 sft-lora-v1；评测目录返回 GSM8K；serving-profiles 和项目云端题集列表为空。空目录是真实环境状态，不能作为部署/评测写入验收成功的证据。

本次使用合成身份测试训练/部署/评测副作用与真实 Host 的允许/拒绝分支，不在生产环境创建任务或申请算力。具体检查结果随最终交付记录。

## 待对接或尚未集成

- 运维 COS 完整基模目录、未登记模型拉取/准备、任意模型/训练数据地址导入。
- 指定训练卡、训练租约与任务绑定、报价、硬预算、续租和结算。
- 平台硬件画像发现与批准探针的完整接入材料。
- RSI 自动多轮实验：平台已有文档，本次未自动启用。
- 精细评测报告、逐题分析、比较/门禁继续复用独立 Eval 能力；本插件显示云端权威汇总，不自建评分器。

## 0.3.3 评测数据登记修复

- posttrain_upload_prepare 新增可选 purpose（training/evaluation）及评测 inputFormat（alpaca-sft-v1/benchmark-cases-v1）。默认训练行为与历史摘要不变。
- 评测在插件后端本地转换：Alpaca instruction 与非空 input 以两个换行拼为 prompt，output 完整保留为 reference.answer，逐行确定唯一 caseId。已有标准文本用例按公共案例契约验证。原文件不修改；未知字段不传入 runner。转换不是数据质量审核或评分。
- 源和输出各限 32 MiB、最多 100000 条；严格 UTF-8，任何坏行/重复用例 ID 均拒绝，不抽样、不丢行。持久化源和输出摘要、大小、格式、转换方式与条数，不存题目或答案。审批执行时重新转换并验证摘要，变更文件拒绝。
- 评测仅走已有 dataset-uploads 分片链路，明确 format=benchmark-cases-v1；直传无法明确声明格式时拒绝。已有训练格式上传不会被改写；需新准备评测上传，再独立原生审批。
- freeze-benchmark 前查询平台 catalog.scorers；自有用例必须明确选择可用 scorer。目录来源允许继承该目录的 scorer；空目录或未声明评分器时停止。exact-text-v1 仅为文本匹配，不可当作开放生成质量评分。
- datasetRunId 始终为本会话插件上传 runId，平台 ID 仅由后端解析。训练格式、无效引用、未解决原操作和评分器不符均返回 status=blocked/code/reason，附有界 allowedScorers，不分派远程写入。不将普通校验异常抛成内部桥接错误。
- 已拒绝请求保留；仅显式 newAttempt=true 可在确定拒绝后另建尝试。prepared/unknown/运行中继续拒绝另建，不自动执行。
- 登记回执兼容 benchmarkVersionId 作为题集引用；评测接收平台返回的纯 SHA256 或 sha256: 前缀，冻结并原样传递，不编造或改写摘要。
- 不新增宿主权限、网络域名或第三方依赖；更新后需加载 0.3.3，MCP 旧进程重连后才会展示新增 scorers 字段。
