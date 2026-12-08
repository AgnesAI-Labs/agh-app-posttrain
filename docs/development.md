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
