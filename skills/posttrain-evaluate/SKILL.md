---
name: posttrain-evaluate
description: 评测已有模型或独立导入题集；无需训练草案或训练数据，按请求范围停止。
---

# 后训练评测题集

明确评测已有模型时，不创建训练草案、不提交训练。先用 posttrain_project_read 核对项目与可部署模型，分别准备推理服务和题集：部署用 modelVersionId，不要求 trainingRunId。复用本会话已有就绪 deploymentRunId 与 benchmarkRunId 可直接准备 evaluation；没有受控记录时说明限制并确认所需部署/登记。只要冒烟就不扩为全量；只要题集导入则导入完成即止。

本地文件或会话附件通过 posttrain_eval_prepare(path,inputFormat,benchmarkId,name,expectedCases) 全量严格转换。支持 Alpaca 和公开 benchmark-cases-v1 顶层文本用例。生成 benchmark.json/cases.jsonl，用例为 caseId/input.prompt/reference.expected。任一坏行或条数不符停止，不删行、不截断，不复用训练数据集记录。

使用 runId/specDigest 调用 posttrain_eval_import，经本插件自身的原生审批，保存到本插件内置题库。没有 eval_import_benchmark、eval_list_assets、Eval 服务或动态模块依赖，不要求安装 Eval。posttrain_eval_status 从自身持久快照校验版本、摘要与全部条数。导入成功后即使转换目录丢失也可查询；同一请求重复导入只核对既有快照。提交失败沿原记录处理，不能盲目换请求。

旧 registry=eval-local 记录是历史外部登记，不等于独立题库 ready。用户要求独立迁移时从原始数据重新 prepare，再导入自身题库；不能读取或修改 Eval 私有数据库，不能把旧成功标记直接升级成独立成功。所有实际步骤仍归并到一个后训练工作台，不增加静态页。

只要求导入/登记时到 independentReady=true 即停止。未经明确要求不能提交训练、Smoke、Full、部署或申请资源。

用户后续明确要求云端评测时，可先 posttrain_cloud_prepare(request={operation:"freeze-benchmark",projectId,name,localBenchmarkRunId:本会话独立题集runId,scorer:目录真实评分器})。后端读取自身完整快照并转换全部 cases，再由 posttrain_cloud_execute 单独审批冻结。超过 1000 条或 2 MiB 拒绝，不能截断；数据集上传的用途映射未修复时不自动回退上传。云端返回的 benchmarkRunId 才供原 evaluation 流程引用，本地 bmv_ 版本不能冒充云端 UUID。部署 cap 覆盖冻结输出预算，评测继续按平台原生接口和审批。当前精确匹配快照不代表开放生成主观质量验收。

冻结前可用 read_benchmark_generation_default(projectId,scorer) 及 list_benchmark_catalog 查看真实生成策略。maxCompletionTokens 的公网上限为 8192，实际不得超过该项目策略；stopSequences 为最多 4 个互不重复的 1..64 字符字符串，仅在 customStopSequencesSupported=true 时提供。省略表示继承策略，[] 表示仅模型 EOS，不要混为一谈。二者在 freeze-benchmark 中冻结并在审批前展示；不能默默更改已登记题集。benchmark-default 支持 1..8192 或 null 以恢复平台默认，仍需 owner/admin 与单独原生审批。只要求登记则不提交评测。
