# 开发验证记录

当前环境准备、打包与多版本验证请参阅[从源码构建与验证](source-build.md)。以下保留各历史版本的验证条件与命令。

## 0.19.0：1.4.45 功能与诊断验证

实际 Node v24.20.0、pnpm 10.34.5，均通过匹配 AGH 的 tools/toolchain/run.mjs 入口运行。build 包含前后端类型检查；快速测试91/91、真实 Host/进程测试8/8通过。新增原生 lossSeries 回归先在修改前失败，再在修复后通过；扩展原文件测试而非增加重复套件。

浏览器 --contract-1445-only 与 --additive-only 共4场景通过（浅色1280、深色390）：原生Loss连续累计2/3/5步且保留零值、Trainer挂起不阻塞曲线、GPU采样来源、聚合挂起时评测0/2/4题、网址来源配置与待审批请求、ready后归档失败独立显示、中英文、受限门面无locale.bind与原始SDK时仍可人工使用。截图已人工查看，未用合成结果宣称生产采样已恢复。

新增云执行测试覆盖同正文同键恢复、来源互斥、私网/凭据URL拒绝、恢复引擎延续原importId、ready独立于archive、归档POST未知只GET核对、项目/作用域隔离和200联合回执。诊断测试覆盖Trace选择器、上下文估算局限、原生数据准备只读、脱敏及错误身份拒绝。git diff --check通过。

打包通过 check-package.mjs 检查；隔离安装与正式代际加载使用 check-activation.mjs ARCHIVE --ui-acceptance，最终结果随0.19.0交付产物记录。未提交真实云任务，未升级或重启用户正在运行的插件，未改动AGH底座。线上接口的数据时效仍需真实凭据联调。

## 0.18.3 协助会话命名回归

Node v24.20.0、pnpm 10.34.5，经根目录 toolchain 入口执行 build、test 和浏览器 `--assistance-only`。扩展现有协助用例，验证标题与启动语言及任务一致；客户端回归覆盖两个会话名称独立、丢失重命名响应后恢复、保留已有名称、命名拒绝和会话身份不匹配不启动。浏览器使用正式客户端与合成服务，桌面 1280 和窄屏 390 深浅色验证连续两个协助会话命名、视图切换后保留、失败自动重试及一次云提交；不创建真实云任务。

## 0.18.2 回执可读性验证

Node v24.20.0、pnpm 10.34.5，经 AGH 根目录 `node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin` 执行 build、test 和 `exec node scripts/check-workbench-browser.mjs --receipt-only`。快速测试覆盖安全文本、零值、false 释放状态、缺失回执、提交与生效参数分别展示、折叠技术记录和标识复制。浏览器沿正式客户端入口，合成服务验证 1280/390、深浅色、中英文、真实剪贴板、展开/刷新及无水平溢出；未提交真实云任务。升级包还需执行 check-package 和隔离 check-activation，再通过原生插件升级及应用采用更新运行实例。

## 0.16.0 一次交接与独立普通会话

移除 loginTool 对工作台任务空间的自动绑定；keyFor 不再使用旧 assist-conversation 键，保留用户显式 console-binding。原交接记录仅用于会话创建和首条系统事件去重。后续订阅使用明确的 projectId、kind、真实云 taskId，先由当前平台账号查询授权，再绑定当前原生会话的通知目标；不接受输入 scope 或 sessionId。

原来测试“自动共享人工草稿”的场景随该行为移除，改为验证普通草稿独立、多任务跟踪、旧自动绑定无效、显式用户关联保留，以及真实 Host 的完整技能与原生审批。此轮没有继续修改 AGH 底座；仅依赖上一轮已准备的 Extension API 5.26 能力。实际验证记录随交付保存。

## 0.14.3 历史协作任务恢复修复

协作收件箱继续展示已完成任务，但不再自动为已完成、已停止、已归档的历史记录创建会话；已完成任务可由用户主动重试创建会话，新的进行中任务仍按勾选结果自动交接。登录即恢复旧协作记录曾触发 MCP 冷启动；本地调查发现该初始化的 Node 诊断报告可因同步网络地址解析阻塞整个共享 worker。底座 MCP 初始化需配套跳过报告中的网络解析，保留动态库授权范围与调用方原有诊断选项；不新增任何业务接口或协同权限。

## 0.14.2 连接恢复保护

认证状态查询暂时失败时保留上次确认的登录状态与未提交表单，显示自动重连提示并暂停提交；服务返回真实退出状态时仍清除登录。共享状态查询、超时、退避、并发上限及迟到响应保护不改变服务端授权，不在浏览器持久化 Token。此更新防止暂时通信异常被误判为退出，不代表已解决底层连接中断的根因。

Node v24.20.0 / pnpm 10.34.5，经匹配 AGH 根目录 toolchain 入口验证：build、81 项快速测试、8 项真实 Host 测试通过；reconnect 浏览器覆盖浅色 1280、浅色/深色 390，确认断线不退登录、保留模型与目标、暂停提交及恢复后继续操作。测试使用合成服务，没有提交真实云任务或调用付费模型。沿用现有公开接口，无 AGH 底座改动。

## 0.14.1 自动创建普通会话

修复 0.14.0 错误的手动建会话前置条件。勾选不触发关联；受理后通过现有浏览器 SDK 自动创建稳定任务会话，工作台不跳转、不改绑已有会话。任务关联使用独立的插件领域键，保留完整技能和写审批。测试重点为无当前会话、已有其他会话、创建响应丢失、消息重试、任务恢复、跨会话拒绝与旧记录兼容。使用 Node v24.20.0、pnpm 10.34.5，经根目录 toolchain 入口验证；无 AGH 底座修改。

## 0.14.0 普通会话协作

本版移除对新增 AGH 底座接口的依赖。协助权限、交接、原生唤醒、共享空间与兼容性见 [Agent 协作](agent-assistance.md)。验证使用 Node v24.20.0、pnpm 10.34.5，均经根目录 toolchain 入口执行。0.13 验证记录是历史方案，受管会话与新增底座要求已由本版替代。

## 0.13.0 Agent 协作验证

实际运行 Node v24.20.0，pnpm 10.34.5，所有 JS/TS 检查通过 AGH 根目录 `node tools/toolchain/run.mjs` 执行。插件 build、typecheck、test（80/80）、test:e2e（8/8）通过。扩展既有真实 Host 云操作测试：专属会话使用完整云操作工具，准备结果写回原人工任务空间，拒绝审批不产生执行，批准后才执行。协作单测覆盖延后首轮输入、同请求单会话、人工/会话草稿互读、跨空间拒绝、持久提交意图恢复、事件幂等、阶段变化不中断、未读结果和停止协助保留会话。

配套 AGH 全量 typecheck 通过；定向 runtime、managed-sessions、workspace catalog、UI registry 144 项通过；guards 603 项通过、1 项原有跳过。隔离 source daemon 的 managed-sessions.e2e 真实进程验证通过：首轮延后到绑定保存后再运行，同 startKey 复用，真实合成模型文本进入会话。公共文档验证 0 错误；新增技能通过官方 quick_validate（临时虚拟环境提供 PyYAML，不修改系统环境）。

浏览器 `--assistance-only` 覆盖浅色 1280、浅色/深色 390：首次原生授权、勾选跨准备阶段保留、云操作单独审批、一次提交、桌面自动打开会话、窄屏持久协作入口、已读和无水平溢出。另回归 `--conversation-only` 的原有空间关联与中英文。使用正式客户端构建与合成服务；截图为合成任务，未真实训练、部署或评测。

`check-package.mjs` 无阻断；新增 managed sessions 能力须重新信任，未签名来源仍需正常审阅。`check-activation.mjs ARCHIVE --ui-acceptance` 在隔离 home 完成正式包安装/信任、代际加载、协作 Bundle 解析、完整权限和原工作台审批回归。用户正在运行的旧 Host/旧插件未被切换，也未重启用户 daemon；需要配套构建并加载新版 AGH 与 0.13.0 后生效。

## 0.11.7 验证

使用 AGH tools/toolchain/run.mjs，实际 Node v24.20.0 / pnpm 10.34.5。扩展现有 cloud 测例覆盖新项目引用、旧本地引用兼容、重复/缺少来源、身份/项目不匹配、到期以及准备后模板变化拒绝；验证准备与被拒绝的执行只发 GET。扩展现有选择器测例覆盖跨项目隔离、非就绪禁用和无本地记录的版本选择；浏览器覆盖分页、失败重试、空目录、重复项、语言切换和无自动保存。

## 0.11.6 验证

通过 AGH toolchain 入口运行，实际 Node v24.20.0、pnpm 10.34.5。扩展已有测例：旧 Trainer 详情不得压住新聚合步数，Loss 不随计数伪造；浏览器挂起 Trainer 接口时聚合计数仍能连续推进，反向挂起聚合接口时 Trainer 仍更新。沿用切换/卸载停止读取及迟到响应拒收场景。真实平台仅只读核对用户已建任务；未创建或重试训练，不将合成数据验证描述成真实中间采样修复。

## 0.11.5 验证

工具链 Node v24.20.0、pnpm 10.34.5，通过 AGH tools/toolchain/run.mjs 执行 build（含前后端类型检查）、test（67/67）和 test:e2e（8/8）。初次快速测试的数值断言受 7/50*100 浮点表示影响，改用容差后重跑通过。

完整指标追加验证：保留 Trainer evaluation、effective_options、采样学习率、阶段传输计数和六类 GPU 时序；结构化日志显示梯度范数和字节/速度/耗时。日志与 GPU 均非阻塞加载，循环归属与真实零值继续验证。前端拆分 SampleChart/TrainingPanels，在原客户端类型检查配置中检查，无新增外部 UI 依赖。

扩展现有浏览器验收：等待状态无心跳、运行状态动态、减少动态效果静止、显式 step 的聚合 train/loss、计划 total_steps，以及人为挂起日志时主指标仍先显示。深浅色 1280/390，登录含 480/300。新增图形类型断言覆盖学习率柱、评估散点、GPU 仪表环、显存堆叠、温度区间和功耗面积；粒子尊重可见性、生命周期和减少动态效果。包检查和隔离正式加载完成后再更新运行实例；最终结果保存在 artifacts/verification-0.11.5。

只读核对了已有真实任务，并重新核对 1.4.30 原包的三份文件。包仅有接口和说明，没有平台采集器实现。合成回归不能证明真实平台连续采样，原始真实日志不进入仓库；详见 docs/training-live-observability-1.4.30.md。本次不新建训练或评测。

## 0.11.4 验证

纯前端心跳波形改动，无新增依赖或后端、存储、授权合同变更。工具链 Node v24.20.0、pnpm 10.34.5，通过 AGH tools/toolchain/run.mjs 执行 run build（包含前后端类型检查）、run test（67/67）与 run test:browser。浏览器沿正式客户端入口使用合成服务，扩展已有验收以确认活动画面发生变化、减少动态效果后画面静止，保留真实百分比、终态/异常停止及卸载清理；深浅色 1280/390，登录另含 480/300。包检查和隔离正式加载通过后升级；本次不重跑无逻辑变化的真实进程测试。完整结果和合成截图见 artifacts/verification-0.11.4，未提交真实训练或评测。

## 0.11.3 验证

工具链：Node v24.20.0，pnpm 10.34.5。通过 AGH 根目录 tools/toolchain/run.mjs 执行插件 build、typecheck、test（67/67）与 test:e2e（8/8）。扩展现有测试验证 pending 活动状态、聚合空值、当前尝试摘要、结构化日志与观测 telemetry、滚动采样累计、真实零值、迟到旧采样、不同任务/轮次/尝试隔离和部分数据恢复。

浏览器入口 test:browser 使用真实客户端构建与合成服务，验证无需手动刷新连续更新步数和 Loss、等待动效、减少动态效果、浅深色及窄屏、错误保留、终态停止和卸载清理。check-package.mjs 与 check-activation.mjs ARCHIVE --ui-acceptance 用于包准入和隔离正式代际加载。最终结果与合成截图保存在 artifacts/verification-0.11.3。

仅只读核对现有真实任务与日志，未新建训练、评测、部署或上传。历史日志不代表曾实时公开；不能据此保证平台中间采样时效。平台未提供的早期曲线不可补造。首次未提权的构建（目录写入）和进程测试（本机监听）受沙盒限制；在授权范围内提权重跑通过。没有修改全局工具链或重启用户守护进程。

## 0.10.0 验证

运行时 Node v24.20.0，pnpm 10.34.5。通过匹配 AGH 根目录的 tools/toolchain/run.mjs 执行：run build、run test（66/66）、run test:e2e（8/8）、run test:browser（浅色/深色 1280、浅色 480、深色 300）、exec node --import tsx scripts/check-package.mjs，以及 exec node --import tsx scripts/check-activation.mjs ARCHIVE。打包准入无阻断；隔离 profile 的正式后端代际加载、登录、状态服务及应用预览通过。浏览器验证两个配方选框、旧超参清理、连续训练、双向同步、中英文、空状态和不提交任务。所有平台写入回执均为合成，本次未真实训练、部署或评测。

额外核对 1.4.30 全部 69 个操作和 54 个命名 schema：66 个 MCP 路由的 method/path/operationId 及查询参数类型匹配，3 个凭据管理操作为 REST-only。打包器会重新编译客户端，安装包 client/index.js 不是源构建文件的逐字节副本；使用隔离正式加载与浏览器行为检查其交付结果。

> 0.9.0 登录更新：以下 env / credentialDirectory 描述仅为历史记录，现已停用。当前以 [Token 登录说明](login.md) 为准；URL 仍内置。

> 历史版本记录。当前接入见 [公网 MCP 1.4.19](public-mcp-1.4.19.md)，旧双 MCP 与 REST 主链路描述不适用于 0.4.0。

# 开发阶段

0.2.0 已完成平台默认训练接入，当前范围与限制以 [execution.md](execution.md) 为准。下方历史记录保留各版本当时的验收结论。

负责人均为 AGH 开发；科研、运维内部开发不在本项目拆分。

1. 双 MCP 基础：已建立服务入口、固定地址、本机私有凭据直读、只读查询、资源引用和离线验证。继续补齐接口清单及冻结约定。
2. 训练规划 Skills：初版已实现，复用原生多轮询问并补全；真实目录/权限/版本校验、OwnedStore 与右侧自动进度见 planning.md。0.2.0 上传/训练/观察/恢复 Skills 已接入受控工具。
3. 执行器：0.2.0 已实现固定请求、写前持久化、原键核对、原生审批、profile 托管观测与恢复。
4. 对话：不开发自定义选择卡片；复用 Agent 多轮询问。后续外部写操作沿用原生审批。
5. 工作台：规划阶段已用内置 Intelligent UI 实现真实检查自动更新；0.2.0 增加真实 Loss、任务/产物状态及独立资源收尾；回合停止后永久刷新流待接入。
6. 现有链路联调：真实身份、项目、模型、数据及评测池只读调用已通过当前 AGH 验收。先身份、目录、上传、已登记 CPU 评测及回收；新产物以真实回执验收。
7. 扩展接入：科研计划、RSI、新模型服务、5.3、部署。缺项见 integration-status.md，不用 mock 假称上线。
8. 打包交付：构建、类型、离线测试与依赖许可证已建立，AGH 原生打包和静态检查通过；真实安装、启停联动及发行验收待完成。

## 验证记录

2026-12-03：Node 实测 v24.20.0，pnpm 10.34.5，与 AGH 固定版本相同。当前环境没有 mise 命令，直接使用仓库同一 tools/toolchain/run.mjs 入口，仍检查主进程、包管理器和测试子进程；未修改全局工具链。

0.1.1 已通过构建、TypeScript 检查、12 项快速测试，以及 1 项真实 stdio 进程测试，覆盖两个 MCP。进程测试复制 bundle 与 Skill 资源到不含 node_modules 的隔离目录，验证握手、工具、资源、缺凭据拒绝，以及运行中读取私有文件后安全拒绝 Base 不匹配。

本机已导入用户提供的生产 API 配置，校验两个 MCP 均能本地读取，文件权限为 0600；未展示凭据、未访问真实 API，也没有启动训练、锁卡、评测或部署。自动化测试使用合成凭据，不证明生产可用、完整安装流程、原生 UI 准入或全部训练业务。

实际执行的命令均从 AGH 仓库根目录发起：

```sh
node tools/toolchain/run.mjs exec node ../agh-posttrain-plugin/scripts/link-local.mjs
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run build
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run typecheck
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run test
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin run test:e2e
node tools/toolchain/run.mjs --dir ../agh-posttrain-plugin exec node --import tsx scripts/check-package.mjs
```

原生打包检查使用临时配置，明确声明 UI 能力上限；默认没有该上限的配置会拒绝工作台能力。检查没有阻断项，仍有未验签及需要信任决定的正常提示，未自动授权。受限执行环境的打包子进程首次失败，之后在获准的进程环境中完成，现有 AGH 配置未更改。


## 0.1.1 变更

按本次用户要求，双 MCP 不接 AGH 凭据管理，读取插件目录私有 .env.local；连接定义无密钥绑定，启动命令不含密钥。
配置缺失、权限过宽、Base 不匹配、循环引用均有拒绝路径。API 地址仍由代码版本维护。
通用打包继续排除私有文件；本机快速接入与可分发安装包分开，不修改 AGH 的打包守卫。


## 0.1.2 变更

新增随包双 MCP 静态清单、无需 MCP 的只读计划工具及 posttrain-connect Skill。所有后训练 Skill 都要求先核对依赖，通过内置 mcp_manage list/prepare/commit/status 接入。
此次未修改底座，未调用用户实际 MCP 管理接口，未请求生产 API。原生助手处理授权及跨回合生效，仍需在实际新会话验收 Agent 路由和连接结果。


## 0.1.3 连接故障排查与修复

- 修复确定的 UUID schema 兼容问题：当前 AGH 只启用 uri/date-time 格式校验，原 format: uuid 会使工具被目录过滤。改用与执行校验共用的 UUID 正则，保留大小写十六进制支持。
- 新增真实 AGH 沙箱 opener 与完整目录校验的进程测试，要求运维 4 个、科研 5 个工具全部通过，skipped 为空。测试使用临时运行目录，无生产 API 请求。
- Node v24.20.0、pnpm 10.34.5；构建、typecheck、13 项快速测试和 2 项进程测试通过，原生打包检查无阻断项。
- 现场旧快照的直接握手与独立 AGH 沙箱握手均约 100ms 内完成，不能将快照路径本身判为超时根因。当前运行 Host 的原生测试、重连仍失败，尚未确认超时根因或修复现场连接。
- 用户选择自行重启验证；未替用户重启、升级已安装实例或改写两个 MCP 定义。当前已有连接仍指向 0.1.2 快照，源码 0.1.3 不会自动替换它们。

## 0.1.4 工作目录格式修复

- 定位到安装引导生成的 workspacePath 含末尾目录分隔符：fileURLToPath(new URL('../', import.meta.url)) 会保留末尾斜杠。AGH 沙箱编译要求规范路径，拒绝这个读取授权路径；候选后端编译均失败后只返回 E_MCP_SANDBOX_UNAVAILABLE，并非远程 API 请求失败。
- 使用 node:path 的 resolve 生成规范的包根目录；启动脚本、API 地址、凭据读取和 network 沙箱保持原有行为，无需修改 AGH 底座或关闭沙箱。
- 修正现有进程回归测试：从隔离部署中的实际 mcpDefinitions() 获取两个连接定义，再交给 AGH 沙箱 opener。此前测试手写了不带末尾斜杠的目录，漏掉了安装引导产生的真实配置。加强后的测试在修复前稳定失败，修复后两个目录完整接纳（运维 4 个、科研 5 个工具，均无 skipped）。
- Node v24.20.0、pnpm 10.34.5；构建、typecheck、13 项快速测试及 2 项真实进程测试通过。测试不请求生产 API。
- 已保存的连接不会因源码升级或重启而自动纠正。需要通过 AGH 原生配置更新去掉末尾斜杠，再由 MCP 连接助手按更新后的定义重新取得启动授权。定义修改后旧授权失效是 AGH 的原生规则，不能改写私有授权记录或用关闭沙箱替代。
- 现场验收以实际 AGH MCP 状态 ready 和工具目录为准；独立进程测试通过不代表当前实例已恢复。

## 0.1.5 训练规划

新增 posttrain_plan/read、原生对话规划 Skill 与右侧工作台。增加 store 声明，无本次 AGH 底座修改。规划持久化与展示不能替代未来执行审批，资源状态固定未申请。当前快速回归 17 项、双 MCP 真进程回归 2 项及 typecheck 通过；实际 Node v24.20.0/pnpm 10.34.5。当前实例四轮真实规划与右侧页面已验收，记录见 planning.md。

## 0.2.0 默认训练执行

- 参考随资料提供的 Eval 5.2：profileRuntime 托管、持久任务、直接 HTTP 后端适配和终态 wakes；没有复制评分引擎，没有本次底座改动。
- 新增平台默认训练准备/提交/原键核对/取消、上传准备/执行、会话范围查询与右侧观察。双 MCP 继续只读，目录为运维 4 项、科研 12 项。
- 构建、typecheck、26 项快速测试及 3 项进程/Host 测试通过。实际 Node v24.20.0、pnpm 10.34.5。真实 sandbox opener 需在允许启动本机隔离进程的环境运行；外层受限沙箱拒绝嵌套 sandbox 时，通过批准后的隔离执行环境复跑通过，未关闭 MCP 的 network 沙箱。
- 真实 Host 回归覆盖拒绝不执行、人工 allowed-once 后由 Host 注入精确审批证明；上传/训练写工具标记 outward，不能用自动审核或 approved 参数替代人工确认。
- 当前 AGH 已加载 0.2.0。真实只读链路验证身份、项目、基础模型、数据、容量、inputs、项目模型、任务列表/详情/观察；后端执行器重新校验实际权限与版本，生成 prepared 请求，右侧模型训练 surface render/update 正常。没有上传真实文件、提交/取消云端任务、锁卡或部署。
- 对话确认后同回合读取外部结果可能触发额外原生准入，不能绕过；新回合本地 prepare 可正常执行。验收不代替用户批准任何云端写入。
- 打包检查确认私有配置排除。后端通过原生管理员配置 credentialDirectory 定位已存在的 0600 私有文件，不向不可变安装快照写入 Token。通用发行包不包含生产凭据。
- 平台成功训练及新产物端到端仍需真实 Job 回执验收；文档 TrainingResult 重复定义、取消未知的幂等/回执、上传清理、训练资源回收/结算待对接，不冒充已验收。


## 0.12.0 · 1.4.30 全量能力补齐验收（2026-12-08）

完成清单与明确边界见 [69 项公开操作覆盖表](integration-1.4.30.md)，授权、状态与兼容设计见 [实施设计](implementation-1.4.30.md)。这次未修改 AGH 底座、全局环境、工具链或第三方依赖，未提交或推送代码。

实际运行 Node v24.20.0、pnpm 10.34.5，使用 AGH 根目录 `tools/toolchain/run.mjs` 入口。已通过：

- `--dir ../agh-posttrain-plugin run build`：后端/客户端构建与 TypeScript 检查。
- `--dir ../agh-posttrain-plugin run test`：74/74，0 失败、0 跳过。覆盖合同字段、固定管理请求、REST 路由、秘密回执作用域/登录代次/一次消费、实验 CAS 与真实血缘、5000 题分批续读和并发隔离、取消/释放证据、分页与大文件权限。
- `--dir ../agh-posttrain-plugin run test:e2e`：8/8，0 失败、0 跳过。使用真实隔离进程/Host，包含原生审批拒绝与允许、任务恢复和会话隔离。
- `--dir ../agh-posttrain-plugin run test:browser`：登录 1280/480/300 宽度；工作台 1280/390 明暗主题。六模块、动态候选与分页、待调度无心跳、真实采样增量、指标图形/粒子/reduced-motion、项目管理、实验对比、三类题源与工作区文件均通过；页面错误 0、外部网络请求 0。
- `--dir ../agh-posttrain-plugin exec node scripts/check-workbench-browser.mjs --completion-only`：新增能力在桌面与手机端重复通过；稳定截图完成目视核对。
- `--dir ../agh-posttrain-plugin exec node --import tsx scripts/check-package.mjs`：原生交付包准入无阻断，私有配置排除，客户端声明完整。未验签及精确包信任提示保留。
- `--dir ../agh-posttrain-plugin exec node --import tsx scripts/check-activation.mjs <archive> --ui-acceptance`：隔离安装/信任、正式 generation loader、原生页面准入、独立工作台、内存登录/退出与精确审批通过；不改变用户应用。

测试平台全部为合成 fixture，没有以验收为由提交真实训练、部署、租约、评测或项目管理写入。上述证据证明客户端合同和恢复/审批行为，不能证明特定真实项目具备容量、Runner 扩缩容支持或每步即时采样。平台不返回的数据继续显示缺测，禁止补造。更新本机包后的实际版本与完整性另由原生包管理回执核对；更新会清除内存登录，需要用户重新登录。

### 0.12.1 real-loop regression validation

Node v24.20.0 / pnpm 10.34.5 through the repository toolchain runner. The 74-test suite covers lowercase branded HTTP errors and redacted durable evidence, original-key unknown recovery, exact-one service references, action-specific readiness, direct/multipart dataset identity merging and queue lifetime warnings. The 8 actual Host/process checks cover native refusal/allow and frozen-request execution. Browser acceptance covers 1280 desktop and 390 narrow light/dark workbench, plus 1280/480/300 login; a DOM native-overlay fixture verifies that the plugin modal is closed before the approval opens and restored on refusal/completion. Actual platform evidence is recorded outside the repository; platform faults and delayed telemetry are not replaced with synthetic results.


## 待发布源码 · 旧扩展清理与 1.4.40 核对（2026-12-09）

接口依据及尚未接入的 7 项见 [1.4.40 核对](contract-1.4.40-review.md)。旧五项操作从新工具参数、执行器及技能移除，保存记录只读，恢复和定时轮询跳过；专用训练、上传及公开部署/评测保持现有权限与审批边界。评测规格不再复用租约枚举或强制 cpu-small；部署 profile 读取保留 allocationMode。去掉重复规格列表和已停用能力宣传，区分平台默认值与插件策略。

实际 Node **v24.20.0**，`process.execPath` 为 `<repository-selected Node executable>`，pnpm **10.34.5**。从 AGH 根目录经 `node tools/toolchain/run.mjs` 执行：

- `--dir ../agh-posttrain-plugin build`：通过，含后端/客户端 TypeScript 与技能目录、frontmatter 和资源引用验证。
- `--dir ../agh-posttrain-plugin test`：86/86 通过，0 失败、0 跳过。包含五项停用输入拒绝、跨作用域保护、历史只读/恢复/轮询拒绝、评测省略与显式规格、部署 allocationMode 投影及实际表单输入渲染。
- `--dir ../agh-posttrain-plugin test:e2e`：8/8 通过，0 失败、0 跳过；真实隔离 Host/进程与合成上游，覆盖原生审批拒绝/允许及受控执行。
- `git diff --check`：通过。

Skill Creator 的 Python quick_validate 未执行成功：当前解释器缺少 PyYAML（`ModuleNotFoundError: yaml`）；未修改全局依赖。上述构建中的技能一致性校验与打包技能测试已通过，不把两者冒充同一个检查。

本次未改动 AGH 底座，未使用真实云任务作回归，未提交、推送、安装或重启运行实例；本节是待发布源码的验证记录，不是已安装插件的版本回执，也不是线上接口实时可用性验收。


## 0.19.1：新增界面模式原生审批恢复

仅修改插件，底座无变更。审批等待不再调用原始 SDK 的全局决定列表，改为读取原操作受控回执；现有宿主窗口 `agnes:decisions-changed` 只提供匹配 decisionId 的核对提示。每次接续使用原 service、input、operationId，Host 重新校验原生决定；通知携带的 approved 等字段没有授权作用。尚未解决的自动 Agent 会话启动限制保持不变。

先在旧实现上用受限上下文扩展既有测试，复现 `UI_APPROVAL_STATE_UNAVAILABLE`，修复后通过。实际 Node v24.20.0、pnpm 10.34.5，经匹配 AGH 根目录 `tools/toolchain/run.mjs` 执行：

- `--dir ../agh-posttrain-plugin run build`：后端/客户端构建与类型检查通过。
- `--dir ../agh-posttrain-plugin run test`：91/91，0 失败、0 跳过。扩展既有审批测试，覆盖无原始 SDK、无关/伪造通知、原始操作身份、拒绝/取消/未知、读取失败、撤销、句柄变更、快速通知和监听清理。
- `--dir ../agh-posttrain-plugin exec node scripts/check-workbench-browser.mjs --approval-only`：6 个真实 Chromium 场景通过，1280 浅色和 390 深色分别覆盖允许、拒绝、回执读取异常及显式恢复；原生审批始终可见，无正常流程手动恢复，允许仅执行一次；页面异常为 0。服务和云任务均为合成。
- `--dir ../agh-posttrain-plugin exec node --import tsx scripts/check-package.mjs`：0.19.1 原生打包准入无阻断。
- `--dir ../agh-posttrain-plugin exec node --import tsx scripts/check-activation.mjs <archive> --ui-acceptance`：隔离安装/正式代际加载、受控审批等待、原生拒绝/允许、同一操作恢复和修订边界通过；不读取或更改日常实例，不提交真实云任务。

真实生产浏览器中先前观察到的问题与本次隔离验证不是同一环境。当前运行的用户插件没有在本次源码修复中自动升级或切换应用，运行时生效需要更新到 0.19.1。


## 0.19.1：合并新增界面原生任务交接

合并底座与插件的原生 handoff 实现，保留本地原生审批弹窗故障保护。审批恢复改用正式 `includeApprovalStatus`；原窗口通知测试由原操作审批状态的合同测试替代，六个浏览器审批回归场景保留。

底座新增 `ServiceContext.handoff` 按规范标记为 Extension API 5.29.0；插件要求 `^5.29.0`。新增客户端声明需要重新审阅界面。需使用匹配源码、SDK 和构建，刷新浏览器不会升级运行实例。

所有检查通过匹配底座的 `node tools/toolchain/run.mjs` 入口运行，实际 Node v24.20.0、pnpm 10.34.5；此环境无 mise，未修改全局工具链。

- 插件 `--dir ../agh-posttrain-plugin build`、`--dir ../agh-posttrain-plugin test`：构建与 95 项测试通过。
- 插件 `exec node ../agh-posttrain-plugin/scripts/check-workbench-browser.mjs --approval-only --additive-only`：9 个合成浏览器场景通过，含 390 px 暗色和桌面亮色。
- 插件 `check-package.mjs`：临时归档检查无 blockers；新增服务声明需要重新信任。
- 插件 `check-activation.mjs <archive> --ui-acceptance`：隔离 Host 激活与原生审批验收通过，使用 `exec node --import tsx` 加载。
- 底座相关测试 13 个文件、8813 项用例通过；API 版本、范围和公开面检查另有 67 项通过。
- 底座 `typecheck`、`gen:check`、公共文档检查和 619 项守卫通过（另有 1 项既有跳过）；受影响文件 Biome 检查无错误，仍有警告。超限代码按职责提取，没有扩大预算。

验证缺口：底座 `packages/web/test/client-modules.reconcile.test.ts` 在第三方 Markdown 包加载 CSS 时出现 `SyntaxError: Unexpected token '.'`，未执行到用例；该文件本次未修改。真实插件归档的 7 个 Playwright 场景仅完成收集，未执行完整旅程。本次未启动真实云任务、真实模型回复或远端 CI，不声称生产链路完整验收。未安装或重启日常实例。
