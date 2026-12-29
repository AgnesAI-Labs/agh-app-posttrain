---
name: posttrain-evaluate
description: 运行、调整或取消单次评测，核对题集、生成预算、逐题得分，排查零分、解析失败和截断。跨评测选版本用实验对比。
---

# 评测已有模型

## 核对评测条件

只分析已有成绩时直接进入结果分析。只登记题集用 `posttrain-data`，多次评测选型用 `posttrain-compare`。

复用同项目就绪的 deploymentId 和冻结的 benchmarkVersionId，也可分别使用本空间 deploymentRunId、benchmarkRunId。每个对象只给一种引用。核实模型版本、readiness、过期时间、题集范围、评分器、模板和摘要。无需训练草案，禁止使用任意外部推理地址。缺少部署或题集时仅在用户要求范围内转相应技能并分别审批。

- 冻结前读 `list_benchmark_catalog` 和 `read_benchmark_generation_default`。maxCompletionTokens 与停止词的数量、长度和唯一性遵守工具约束。生成预算还受评分器、项目策略、模型及部署输出上限约束。stopSequences 仅在支持时指定，省略继承策略，[] 禁用自定义停止词，保留 EOS。`benchmark-default` 可单独调整 maxCompletionTokens 或 stopSequences，null 恢复默认。更改默认值单独审批，调整已有快照预算要另行冻结。
- 预检用 `check_benchmark_context` 传 projectId、benchmarkVersionId、targetId 及实际评测范围 caseLimit，按 nextOffset 续查，可预览 maxCompletionTokens。只估算文本，不推理、不改配置。contextIncludesTemplate=false 时，within_text_budget 不能保证含聊天模板仍能放下。
- 用 `list_benchmark_resource_profiles` 核对 supported、available、maxAllocatableShards 和 unavailableReason。缺测不视为空闲。未指定规格且无租约时省略 resourceProfile，由平台分配和回收，不能套用租约枚举或擅自指定 CPU。

## 资源与执行

`list_benchmark_leases` 传 unboundOnly=true，按 nextOffset 翻页。只选 selectable=true、有效、未绑定、未释放且未申请释放的匹配租约。leaseId 与本地 leaseRunId 互斥。有租约时沿用其规格。`lease-acquire` 和 `lease-release` 需分别审批，插件申请默认 3600 秒，用 `read_lease` 核实实际释放。eval_run 不可用于训练锁卡。

评测可指定 enableThinking 和 preserveThinking。按部署返回的能力设置，保留历史思考仅用于支持该功能且已启用思考的服务。默认省略，比较结果时检查平台实际返回的设置。

`evaluation` 全量通常省略 caseLimit，冒烟测试只跑用户指定范围。只要求登记题集时不执行评测。用户要求调整或取消时分别审批 `evaluation-scale`、`evaluation-cancel`，本地评测记录也可用 `posttrain_cloud_cancel`。

## 分析结果

以 cloudJobId 读取 `read_evaluation`，运行中核对 completedCases/totalCases 和 partialMetrics。完成后分页查全 `read_evaluation_cases`、`read_evaluation_logs`，按 summaryMetrics 核对总数、有效分数、失败原因、模型与题集范围。结合 verdict、解析结果、lengthLimitedCases、finish_reason=length、usage 和 traceRef 排查截断。区分执行失败、零分与未评分。不自动增加预算、重跑或声称可逐题恢复。
