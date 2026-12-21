# 从源码构建与验证

安装已打包的插件只需兼容的 AGH。开发者还需要可信的 AGH 源码副本。当前预览 SDK 没有独立的公共 npm 发行包，脚本会执行所选副本里的官方链接器和工具链。插件目录与 SDK 目录可以分开放置。

## 准备 SDK

推荐使用 `feat/agh--posttrain` 的 `a979fa5f5cedcd36704e79ec55a8ea857031d62e`。在单独的源码副本中准备依赖和声明，已有完整构建时可跳过。Node v24.20.0、pnpm 10.34.5，按 AGH 安装指南准备构建原生模块的工具。以下命令以 macOS 的 shell 为例。把各路径替换成绝对路径，保留引号。

```sh
SDK="/path/to/agh-sdk"
PLUGIN="/path/to/agh-posttrain-plugin"
cd "$SDK"
node tools/toolchain/run.mjs install --frozen-lockfile --ignore-scripts
node tools/toolchain/run.mjs exec tsc -b packages/plugin-runtime packages/protocol packages/resource-control-runtime packages/web-client packages/web-ui
node tools/toolchain/run.mjs --filter @agnes/system-node build:native
node tools/toolchain/run.mjs --filter @agnes/host build:native
```

声明供类型检查使用，两个原生模块用于真实 Host 的安装与进程测试。浏览器测试另需与该 SDK 中 Playwright 匹配的 Chromium。

## 在干净的插件目录中安装

从旧布局迁移或切换 SDK 目录时，使用新的插件源码目录。旧版 node_modules 可能含有指向其他仓库的链接，不要在其中覆盖安装。以下命令沿用上面的变量和工作目录。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" exec node scripts/link-local.mjs "$SDK"
node tools/toolchain/run.mjs --dir "$PLUGIN" install --frozen-lockfile --ignore-scripts
node tools/toolchain/run.mjs --dir "$PLUGIN" run sdk:check
```

- 官方链接器在插件的 `.sdk/` 下准备声明和开发链接。pnpm-workspace.yaml 仅在开发时覆盖预览包和共用的 React 实例。其余依赖由插件自己的 pnpm-lock.yaml 固定。不要提交 .sdk、node_modules 或本机路径。
- 构建固定使用 Extension API 5.32.0。链接器会拒绝版本不匹配的 SDK。升级同路径的 SDK 后应重新构建声明、重新链接并检查。若报告混用了 SDK，回到干净目录重新安装。
- 运行时由 AGH 提供的模块按 agnes.hostProvidedExternals 匹配。部分版本为 0.0.0，与扩展 API 的版本号独立。打包检查使用 Host 的公开接口验证版本范围，并检查私有配置、开发链接和锁文件未进入安装包。

## 构建与回归

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run format:check
node tools/toolchain/run.mjs --dir "$PLUGIN" run lint
node tools/toolchain/run.mjs --dir "$PLUGIN" run typecheck
node tools/toolchain/run.mjs --dir "$PLUGIN" run build
node tools/toolchain/run.mjs --dir "$PLUGIN" test
node tools/toolchain/run.mjs --dir "$PLUGIN" run test:e2e
node tools/toolchain/run.mjs --dir "$PLUGIN" run check:package
```

format:check 覆盖 TS、TSX、CSS、开发脚本、测试与任务卡渲染器。用 run format 统一排版。lint 对相同范围运行完整的 Biome 推荐规则，错误或警告都会阻止构建。涉及轮询时应明确订阅生命周期，并回归切换任务、账号和重连场景。

build 编译技能目录、共享引用、任务指引与回复上下文，校验名称、重复引用和字节预算，再构建前后端并按实际打包依赖更新许可清单。运行工作台浏览器用例前先完成 build。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run test:browser --monitor-only --loading-only --assistance-only --reconnect-only
```

使用 TGZ 更新时，在「版本 → 从新来源更新」中选择「本地文件」，输入归档的绝对路径，再核对版本并批准工作台界面。AGH 将「文件夹或归档路径」记录为 `path` 来源，该来源无法申请原生界面准入。

## 同一安装包的版本验证

以下是验证用的 AGH 源码版本。每份都按第一节单独准备。将 check:package 输出的 archive 路径填入 ARCHIVE。验证器打印安装包 SHA-256，依次启动各自的工具链和 Host，用独立临时目录加载同一份安装包。

| Extension API | AGH 提交 | 检查目的 |
| --- | --- | --- |
| 5.31.0 | `c8df1320add19a13773bc4d712a27604340d00d2` | 最低版本，支持任务交接、共享工具和原生导航卡 |
| 5.32.0 | `a979fa5f5cedcd36704e79ec55a8ea857031d62e` | 当前编译版本，支持自定义卡片 |

```sh
ARCHIVE="/path/to/posttrain-0.23.32.tgz"
node tools/toolchain/run.mjs --dir "$PLUGIN" run check:compatibility "$ARCHIVE" "/path/to/sdk-531" "$SDK"
```

单版本也可以执行 `run check:activation "$ARCHIVE" --ui-acceptance`。检查覆盖隔离安装、正式加载器激活、技能正文读取、按需发现及调用工具、登录与切换账号、审批拒绝与放行。模型与远端查询用合成数据，不提交真实云任务。该流程不测真实模型命中率或各版浏览器视觉效果。自定义卡片按工具侧 API 版本、后台通道能力分别判断，旧会话可回退到原生卡或文字。

## 代码维护入口

- 任务详情由 src/ui/task-detail.tsx 编排，监控、逐题结果、操作分别在 task-monitor、task-cases 和 task-actions 中，观察与轮询由 use-task-observation 管理。
- src/cloud/preflight.ts 负责云操作提交前的参数检查。授权、幂等与执行仍由服务端负责。
- src/experiments.ts 保留原服务入口。experiments/comparison.ts 判断可比性，cases.ts 读取并核对逐题结果，statistics.ts 汇总全量统计后筛选分页。
- scripts/skill-bundle.mjs 负责技能编译。详见[技能维护与验收](skill-maintenance.md)。

## 统一验收入口

在已准备好的可信 SDK 根目录运行。脚本只读取插件仓库内明确列出的源码目录和构建输入，另建临时目录重新链接 SDK、安装冻结依赖、检查格式和类型、构建、执行单元与进程测试、Chromium 工作台及卡片场景、导出技能、检查包并激活同一个归档。构建包含完整 lint。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run verify:release "$SDK"
node tools/toolchain/run.mjs --dir "$PLUGIN" run verify:release "$SDK" "$SDK531"
```

第一条只验证构建用的 SDK。第二条适用于另外准备了两个可信兼容版本的环境。每次验收只选一条，记录中只认实际运行过的 API 版本。默认拒绝包含未提交发布输入的工作树。本地开发可在 SDK 参数前加 `--candidate`，连同未忽略的新增源码验证，输出到 artifacts/candidates。依赖缓存完整时可加 `--offline`。

正式模式产物位于 artifacts/releases 下，按版本和完整 SHA-256 分目录。verification.json 包含源码内容摘要、基线提交、候选标志、实际 SDK 版本、Node 版本、检查项目与包告警。验收成功后不要再次打包替换归档。签名、权限审阅和真实模型验收仍需单独处理。

## 从 Git 安装与发布

AGH 会把 Git 地址解析到具体提交，直接读取仓库根目录的 `package.json`。开发构建与 Git 安装都使用 `dist/index.js`，工作台使用 `client/agnes.client.json` 和 `client/index.js`。会话卡片沿用 `client/task-card/`。归档由 AGH 的打包器从同一份构建结果生成。

1. 修改源码后执行上面的 `run build`，把生成的三个运行文件和有变化的 `THIRD-PARTY-NOTICES.md` 与源码一同提交。发版时同步更新 `package.json` 和 `src/providers.ts` 的版本。
2. 提交后，在 SDK 根目录执行以下检查。它会在临时目录重新安装冻结依赖、构建并逐字节核对运行文件。若文件缺失或过期，请重新构建并提交。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" run verify:release --runtime-only "$SDK"
```

向 main 提交 PR 或推送时，GitHub Actions 会自动执行上述检查。手动触发 Verify post-training plugin 会额外运行完整归档验收并上传安装包及验证记录。工作流只读取仓库，不会回写分支或发布版本。

合并后，在全新的 AGH 环境中通过 Git 安装，确认界面审批后能从侧栏打开工作台。使用 `#<完整提交 SHA>` 可复测指定版本。开发用的 SDK 链接、凭据和临时目录都不应提交。

## 维护平台 API

工作台通过 AGH 的 Query 和 Effect 调用 REST，Agent 工具通过 MCP 调用同一组平台操作。业务模块用 `src/api/client.ts` 中的具名方法读取数据，写入前用 `prepare` 固定审批内容。提交时复核摘要、权限、项目和操作，复用原幂等键。客户端不保存登录凭据、当前项目或请求结果。账号切换时，旧会话的请求由登录服务取消。

新增操作时，先核对公开 OpenAPI 和 MCP 发现结果，再更新 `src/adapters/mcp-routes.ts`。项目 Token 的列表和撤销只支持 REST，单独列在 `src/api/token-routes.ts`，不向 Agent 暴露。使用审核过的 OpenAPI 1.4.56 JSON 文件在本地生成类型，运行以下命令后检查差异并执行上面的类型检查、构建和回归测试。

```sh
node tools/toolchain/run.mjs --dir "$PLUGIN" exec node scripts/generate-api-types.mjs /path/to/openapi.json
node tools/toolchain/run.mjs --dir "$PLUGIN" exec biome format --write src/api/wire.ts
```

生成器会对照平台规范校验路由表中声明的查询参数，生成必填查询字段、请求体和响应类型。路径和可选查询参数从路由表推导。调用方仍需校验运行时数据、核对具体任务身份并过滤敏感字段。训练配方 ID 允许使用项目目录实际发布的扩展值，提交前按项目重新校验。
