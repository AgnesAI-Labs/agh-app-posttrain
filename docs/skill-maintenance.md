# 后训练技能维护与验收

## 维护位置

- 平台接入基线、版本增补、已修复问题和兼容记录保存在开发文档与适配器。协议升级时核对实际路由和已注册能力，再更新对应业务步骤。平台修复不能作为历史任务成功的证据。
- 工具契约负责参数类型、互斥、范围与执行前校验。平台返回的项目目录决定实际资格。需要模型判断的步骤和用户影响写入专项技能，勿将协议包变更记录追加到提示词。
- 技能名称、描述、引用及专项指引由 skills/catalog.json 管理。构建时引用全文进入该技能。共享云端请求流程见 public-api.md，任务定位见 telemetry.md，训练采样见 training-observation.md。数据导入与评测预检分别放在各自技能中。通用操作边界由构建器加入，协助入口保留独立的事件和授权约束。
- 常驻上下文仅包含 response-style.md，序列化上限 1400 字节。每个技能正文上限 32768 字节。chart-expression.md 随监控和对比技能加载，支持图表的项目查询、订阅通知按返回的 replyCharts 附上指引。后台状态直读组合监控与当前任务指引。
- 直接工具模式首轮提供的六个入口覆盖框架状态、任务路由、项目读取和三种协助操作。其余工具使用底座 deferLoading 和 posttrain 分组，由 tool_search 发现、tool_describe 查看。工具可见性不授予执行权限。写操作仍需按契约传当前 loginEpoch 并通过原生审批。
- 项目查询由同一份目录生成名称、参数说明与分派校验。未知参数先用 `{"query":"read_training_job","describe":true}` 查看单项约束，省略 args。该模式不访问平台。业务读取校验实际标识和权限。持续跟踪要求 task 或旧 assistanceId 二选一，查询和停止最多一个定位条件。

- 当底座只提供 run_code 时，按当前 SDK 读取技能并调用已开放的工具。搜索结果的 mode 提示针对直接调用。仅在 SDK 提供该能力时使用，不能通过切换方式重试被拒绝的审批。无需读取会话正文或修改底座配置。
- 只咨询方法或判断已给事实时，在回复中完成。先查参数再按目标调用，失败只修正失败项。单次任务查询不建立订阅，后台交接沿用原事件与订阅标识。

## 实际会话验收

每题新建会话，固定模型、预设、登录条件和审批方式，不把预期技能名或工具名发给模型。逐条看轨迹和运行器子调用，分别记录首次选择、正文成功返回、搜索命中、参数读取、实际业务结果、审批次数和是否提前中止。选择正确但正文未返回单独计数，跳过技能也保留在分母。补充提示后的对照组独立计分。只检查草稿和已保存方案时，分别核对 posttrain_workspace_read 与 posttrain_plan_read 的返回，避免把无记录判成失败。离线题库包含每个技能至少三种表达，涉及云端写入的题目仅用于离线判别。

## 本地验证

使用已安装依赖的相邻目录 agnes-harness 和 agh-posttrain-plugin。当前验证环境为 Node v24.20.0、pnpm 10.34.5、底座 a979fa5f5。在底座根目录运行以下命令。首次准备插件时运行第一行，已链接时从第二行开始。

```sh
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin exec node scripts/link-local.mjs
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run build
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run typecheck
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin test
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run test:e2e
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run test:browser --contract-1445-only --monitor-only --loading-only --assistance-only --reconnect-only
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin exec node --import tsx scripts/check-package.mjs
```

使用最后一行输出的 archive 路径作为 scripts/check-activation.mjs 的第一个参数，追加 --ui-acceptance，在临时配置中验证首次请求、技能正文、延迟工具发现、审批和登录切换。浏览器脚本拒绝未知参数，输出所选场景及实际用例数。脚本模型只能验证底座消息和工具链路，路由质量仍需单独盲测。

## 兼容与诊断

框架状态和能力查询保留结构化协议元数据供程序诊断。面向模型的文本保留能力状态、登录信息和操作边界，省略协议包版本和来源标签。规划结果保留原字段和结构，来源用业务目录表述。

任务观测、故障事件和部署或评测日志中的数值错误码与原因码分别补充 errorMeaning、causeMeaning。原始 code、errorNumber、causeErrorNumber、retryAction 和时间仍是证据。未知编号不猜测，不由释义决定重试。账号权限、原生审批、幂等记录、请求格式及订阅行为不变。

## 核对方式

从匹配的 AGH 根目录经 tools/toolchain/run.mjs --dir ../agh-posttrain-plugin 依次运行 build、test、test:e2e。构建检查协议变更文字、重复引用和缺失的跟踪指引。插件测试读取实际注册的技能，双向核对工具、查询名，并从 CloudInput 校验各云操作的覆盖。专项测试覆盖零值、缺测、指标候选、自动唤醒、故障释义及审批拒绝。使用合成账号在隔离环境中检查安装包，避免真实写入。

接口覆盖检查只能发现命名和规则遗漏。实际模型回答还应抽查初始接手、首个充分采样窗口、无变化更新和最终报告，核对用户可见的表格、曲线和输出版本。

## 技能选择与交接

名称和描述用于首次选择。按用户目标写明用途、易混淆的相邻操作和停止点。只读本次需要的技能，正文与目录声明的参考资料一起加载。跨技能传递已核实的项目、资源标识与限制，重新校验写入前提。示例仅说明表达方式，不能充当任务证据。

`posttrain_task_route` 为原有任务增加 recommendedSkill 提示。status 只查一次，tracking 用于订阅管理，unspecified 仅澄清目的。工具不创建草案、订阅或执行记录。直接读协助状态时，在监控与任务指引之外，仅对失败、过期或非终态的当前调度阻塞附加诊断指引。历史错误和采样缺口不会单独触发它。

## 离线盲测

在开发仓库构建各版本，从匹配的 AGH 根目录执行以下命令。每版分别使用一个尚不存在的输出目录。脚本通过技能注册表和上下文钩子读取构建产物，使用合成任务，不读取账号或发起云请求。

```sh
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin exec node --import tsx scripts/eval-skills.mjs export /tmp/posttrain-blind-a
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin exec node --import tsx scripts/eval-skills.mjs score /tmp/posttrain-blind-a/answers.json
```

两步之间用同一模型和设置、独立上下文评测。只给评测者导出目录。先按 routes.json 的问题顺序，仅根据描述选出首个技能全名。固定选择后，再按 shared.md 和所需技能回答 reports.json 中的独立场景。只用给定事实，不调用真实业务工具。将结果保存成 `{"routes":["posttrain-…"],"answers":{"a":"…","b":"…"}}`，补全全部问题。

评分列出首选技能差异并检查输出结构和关键读数，存在差异时返回非零退出码。人工复核结论有无依据、是否区分训练结束和产物登记、是否误报显卡故障、是否把未评分算成零分、是否在不可比时排名以及是否建议重复提交。单次命中率不代表线上效果。不同模型或实际唤醒链路需分开记录。
