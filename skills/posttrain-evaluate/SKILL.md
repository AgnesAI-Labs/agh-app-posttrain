---
name: posttrain-evaluate
description: 评测已有服务或训练产物，冻结题集与生成预算，查看逐题结果、诊断失败、调整或取消评测。
---

# 评测已有模型

不需要训练草案。优先复用当前项目的就绪 deploymentId 和冻结 benchmarkVersionId；也可使用本空间持有的 deploymentRunId/benchmarkRunId。每种资源恰选一种引用，不同时传原生与本地引用，不接受任意外部推理 URL。分别核对部署模型版本、readiness、过期时间、题集模板、评分器和快照。

没有题集时按 posttrain-data 准备；冻结前查 read_benchmark_generation_default 与 list_benchmark_catalog。maxCompletionTokens 最多8192且受项目策略约束；stopSequences 最多4个互异的1..64字符，仅在策略支持时设置。省略继承策略，[] 仅模型 EOS；部署输出上限必须覆盖冻结预算。默认预算变更是单独 benchmark-default 审批，不暗改已有快照。

cloud_prepare(request={operation:"evaluation",projectId,deploymentId,benchmarkVersionId,...}) → 核对具体请求 → cloud_execute 原生审批。全量通常省略 caseLimit；冒烟只设用户要求的范围，不能自动扩大。需要新部署或评测租约时按明确闭环范围准备和审批；eval_run 租约不能当训练锁卡。

cloud_status 或 read_evaluation/read_evaluation_cases/read_evaluation_logs 查询执行与逐题结果。先区别执行 failed 与 completed 但 score=0；核对 verdict、finish_reason、预算、解析和模型身份。保留所有页及完整统计，部分结果不下最终胜负。evaluation-scale/evaluation-cancel 仅按用户要求经 cloud_prepare/execute 执行。完成后给总数、有效评分、失败原因、使用版本与题集范围；只要登记题集就不要提交评测。

## 过程进度和上下文诊断

对已冻结 benchmarkVersionId 和部署 targetId，可用只读 `check_benchmark_context`，显式传与评测一致的 caseLimit，按 nextOffset 分页。contextIncludesTemplate=false 表示估算不含聊天模板；within_text_budget 不保证实际推理一定装入上下文。预算冲突用诊断结果解释；更改输出预算需新冻结题集并单独审批，不自动修改旧版本。

跟踪 read_evaluation 的运行中 completedCases/totalCases 及 partialMetrics；不要把部分成绩当最终得分。lengthLimitedCases、finish_reason=length、每题 usage 和 traceRef 用于定位截断，不能靠提高预算或重跑自动掩盖错误。1.4.45 不包含自动预算调整或逐题恢复。
