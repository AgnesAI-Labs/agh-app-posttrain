# AGH 后训练工作台

**简体中文** · [English](docs/README.en.md)

用自己的数据微调模型，部署推理服务，再用同一套题比较新旧模型。这个 [Agnes Harness](https://github.com/AgnesAI-Labs/agnes-harness)（AGH）插件让你在工作台里逐题查看模型的表现，也能在对话里请 Agent 跟踪训练进度。

[快速开始](#快速开始) · [使用指南](docs/plugin.md) · [工单分类示例](#客服工单分类示例) · [参与开发](#参与开发) · [更新记录](CHANGELOG.md)

## 从你手头的资源开始

| 已有资源 | 从这里开始 |
| --- | --- |
| 标注好的样本 | 上传训练集，选择基础模型微调。在训练详情里看 Loss、GPU 利用率和日志。 |
| 一个模型版本 | 将它部署为推理服务，试聊并查看服务状态和资源占用。 |
| 一个可用的推理服务 | 用现有题集评测服务，查看每道题的回答与得分。 |
| 两次评测结果 | 逐题对比基线和候选模型，找出改善、退化和缺分的样本。 |

## 快速开始

`@agh/posttrain-plugin` 是 AGH 插件。**训练、部署和评测运行在云平台上**，需要平台访问 Token 和相应的项目权限。插件本身不提供模型权重或算力。

准备支持 Extension API `^5.31.0` 的 AGH。推荐使用 API `5.32.0` 以获得完整的工具发现和任务卡片体验。主分支已包含运行文件，无须在本地构建。

1. 打开 **插件 → 添加插件**，选择 **Git**，填入 `https://github.com/AgnesAI-Labs/agh-app-posttrain.git`。如果使用归档，请选择 **本地文件** 并填写 AGH 服务所在机器上的 `.tgz` 绝对路径。
2. 核对来源和权限。确认信任后，启用插件并允许它把界面添加到当前工作台。
3. 从侧栏打开 **后训练工作台**，在登录页输入 Token，选择项目。需要创建项目或接受邀请时，打开 **项目管理**。

也可以在运行 AGH 的机器上用命令行安装。要固定版本，请在 Git 地址后追加 `#` 和完整提交 SHA。

```sh
agh plugins add https://github.com/AgnesAI-Labs/agh-app-posttrain.git
```

如果侧栏没有入口，请在插件详情中选择 **审核并添加界面**。升级后也需要重新批准界面。

## 客服工单分类示例

**模型总分提高了，退款工单还会分对吗？** 假设模型要把客服工单分到物流（A）、退款（B）和账号（C）三个队列。用一组未参与训练的工单评测新旧模型，就能找出总分变化背后的具体得失。

<details>
<summary>查看训练集和评测集的 JSONL 示例</summary>

训练集和评测集都支持 UTF-8 编码的 JSON 数组或 JSONL。下面每段只演示一条记录，实际训练时请补充各类别的样本，并留出一批未参与训练的工单做评测。

**`train.jsonl`** 使用 Alpaca 格式。`instruction` 和 `output` 必填，`input` 可选。

```json
{"instruction":"工单分类。A 物流，B 退款，C 账号。只回答字母。","input":"快递三天没有更新了。","output":"A"}
```

**`eval.jsonl`** 使用标准评测用例格式。三个字段均为非空文本，`caseId` 在题集内唯一。创建题集时选择 **选择题评分**（`multiple-choice-v1`）。

```json
{"caseId":"ticket-001","prompt":"工单分类。A 物流，B 退款，C 账号。只回答字母。退货已签收，钱还没到账。","answer":"B"}
```

</details>

**比较方法**

1. 在 **我的数据** 中上传训练集、创建评测题集，再到 **我的训练** 微调基础模型。训练完成并登记输出版本后，点 **部署此版本**。
2. 在 **模型资产** 中为两个版本各准备一个就绪的服务。可以复用已有服务。
3. 在 **模型评测** 里分别评测两个服务，选用相同的题集版本和评测范围。提交前核对项目、模型版本和资源配置。

**如何解读结果**

打开 **实验对比 → 快速对比**，把基础模型设为基线，微调模型设为候选。筛选 **退化**，展开工单查看两次回答。如果 `ticket-001` 从 `B` 变成了 `A`，你就找到了一个把退款误判成物流的例子。**缺分** 的工单单独检查，先确认评分器能否解析模型输出。

用完后可以在 **模型资产** 中停止不再需要的服务，并在 **资源与任务** 中核对资源回收情况。

## 让 Agent 跟踪任务

提交时勾选 **Agent 协助**，或打开新对话，提供项目和任务 ID。下面是两个常用请求。

> 这次训练的 Loss 还在下降吗？只查一次，用最近的采样说明。
>
> 跟踪这次部署，服务就绪或失败时通知我。

点击会话里的任务卡片可回到详情页。停止提醒后，云端任务仍会继续运行。详见[任务协助指南](docs/guide/agent-assistance.md)。

## 数据与权限

- 只在工作台登录页输入 Token。插件仅在服务内存中保存 Token，退出登录或重启服务后需要重新登录。
- 同一 AGH 配置档的工作台与对话共用当前账号。插件按平台身份隔离任务和实验记录。聊天历史和本地文件仍然可见，共用设备时请使用独立的配置档和工作目录。
- 上传数据、提交任务和停止服务都受项目权限与 AGH 审批策略约束。请仅上传有权使用的数据。

[工作台指南](docs/plugin.md) · [账号与隔离](docs/guide/login.md) · [训练提交与重试](docs/guide/training.md)

## 参与开发

先阅读[架构说明](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/architecture.md)和[测试指南](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/testing.md)。本地测试使用合成数据，无需平台 Token。要调整 Agent 选择技能或调用工具的行为，请参阅[技能与工具开发指南](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/skill-maintenance.md)。

按[构建指南](https://github.com/AgnesAI-Labs/agh-app-posttrain/blob/main/docs/development/source-build.md)准备 AGH 源码、预览 SDK 和依赖后，从插件仓库根目录运行以下命令。

```sh
PLUGIN="$PWD"
cd /path/to/agnes-harness
node tools/toolchain/run.mjs --dir "$PLUGIN" run build
node tools/toolchain/run.mjs --dir "$PLUGIN" test
```

报告问题时，请附上插件版本、AGH 版本、复现步骤、预期结果和实际结果。分享前请移除 Token、签名链接、真实业务数据和私有日志。

## 许可证

本项目采用 [Apache License 2.0](LICENSE)。另见 [NOTICE](NOTICE) 和[第三方依赖声明](THIRD-PARTY-NOTICES.md)。
