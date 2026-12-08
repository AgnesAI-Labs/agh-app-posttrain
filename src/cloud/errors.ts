import type { UploadRecord } from '../training/contracts.js'

/** Recovery comes from the session-owned upload, never remote error text. */
export class BenchmarkDatasetFormatError extends Error {
  readonly recovery
  constructor(upload: UploadRecord) {
    super('BENCHMARK_DATASET_FORMAT_REQUIRED')
    this.recovery = upload.dataset?.format === 'alpaca-sft-v1' ? {
      tool: 'posttrain_eval_prepare',
      arguments: { path: upload.spec.path, inputFormat: 'alpaca-sft-v1', benchmarkId: `heldout-${upload.id.slice(0, 8)}`, name: upload.spec.name.slice(0, 128) },
      sourceRunId: upload.id,
      instruction: '从原文件全量转换到后训练内置题库，再用 posttrain_eval_import 经自身原生审批登记；不调用 Eval，不重传云端数据集，不复用旧训练记录。只要求登记时到独立题集 ready 即停止。',
    } : undefined
  }
}

const reasons: Record<string, string> = {
  BENCHMARK_GENERATION_BUDGET_NOT_AVAILABLE: '输出 Token 数超过该项目评分策略开放的上限，请先查询生成策略。',
  BENCHMARK_STOP_SEQUENCES_NOT_SUPPORTED: '当前项目的 Runner 尚未开放自定义停止字符串，请保留默认设置或等待兼容运行时。',
  SERVING_PROFILE_NOT_AVAILABLE: '当前项目没有满足站点、框架、卡数、上下文或预算要求的部署规格。',
  SERVING_PROFILES_UNAVAILABLE: '当前项目未返回可用部署规格，请先核对平台目录。',
  LOCAL_BENCHMARK_NOT_READY: '当前会话未找到独立登记成功的题集，请先完成内置题集导入。',
  LOCAL_BENCHMARK_CLOUD_LIMIT_EXCEEDED: '完整题集超过云端冻结的 1000 条或 2 MiB 上限，不能截断提交。',
  BENCHMARK_SNAPSHOT_CORRUPT: '本地题集快照未通过完整性检查，请保留记录并核对存储，不提交评测。',
  EVALUATION_UPLOAD_REPREPARE_REQUIRED: '旧评测上传没有冻结数据用途，不能更改其请求后重发。请从原文件重新准备 purpose=evaluation 的新上传，经原生审批后执行。',
  EXECUTION_NOT_FOUND: '未找到本会话的上传任务。datasetRunId 应使用上传工具返回的本地 runId，不能填写平台数据集 ID。',
  CLOUD_EXECUTION_NOT_FOUND: '未找到本会话的云端任务，请核对任务引用和项目。',
  BENCHMARK_DATASET_NOT_READY: '请先完成本会话的评测数据上传并观察到 ready。',
  BENCHMARK_DATASET_FORMAT_REQUIRED: '该数据是训练格式。请以 purpose=evaluation 和明确的 inputFormat 准备新的评测上传，不能直接登记训练数据集。',
  BENCHMARK_DATASET_FORMAT_MISMATCH: '平台返回的格式与冻结的评测格式不一致，请保留原上传记录并核对。',
  BENCHMARK_SCORER_REQUIRED: '请先从平台目录读取可用评分器，与用户确认评分方式后再准备登记。',
  BENCHMARK_SCORER_NOT_AVAILABLE: '指定评分器不在平台返回的目录中，请勿猜测名称或批量尝试。',
  BENCHMARK_CATALOG_NOT_AVAILABLE: '指定题集不在平台目录中，请使用真实 catalogId。',
  ONE_BENCHMARK_SOURCE_REQUIRED: '登记时只选择一个来源：目录题集 catalogId 或本会话评测上传 datasetRunId。',
  ORIGINAL_OPERATION_MUST_BE_RESOLVED: '原任务仍待执行、运行或结果待核对。请读取原记录，不要创建新的尝试。',
  BENCHMARK_CASES_INVALID: '评测文件结构无效。Alpaca 需要 instruction/input/output；标准文本用例需要唯一 caseId、input.prompt 和 reference.answer。没有丢弃任何行。',
  BENCHMARK_CONVERSION_LIMIT_32_MIB: '评测转换限源文件及转换结果各 32 MiB、最多 100000 条；请先拆分文件。',
  BENCHMARK_PURPOSE_REQUIRED: 'inputFormat 只用于 purpose=evaluation；训练上传请省略该字段。',
  ALPACA_JSON_OR_JSONL_REQUIRED: '请选择 JSON 或 JSONL 文件。',
  CLOUD_INPUT_INVALID: '云端准备参数无效，请核对操作与引用。',
  CLOUD_DEPENDENCY_NOT_READY: '引用的本会话任务尚未就绪，请先核对原任务状态。',
  PROJECT_EDIT_PERMISSION_REQUIRED: '当前账号不具备该项目的编辑权限。',
  UPLOAD_SOURCE_REFUSED: '无法读取文件，或文件大小超出支持范围。',
  UPLOAD_SOURCE_CHANGED: '文件与准备时的内容不一致，请重新准备并审批。',
  CREDENTIAL_REQUIRED: '科研凭据不可用，请核对插件执行器配置。',
  UPSTREAM_UNREACHABLE: '科研只读校验暂未连通，请稍后核对连接。',
  UPSTREAM_HTTP_ERROR: '平台拒绝了准备阶段的查询，请核对接口状态。',
}
/** Expected preparation failures cross the code bridge as bounded results, never opaque exceptions. */
export function cloudPreparationFailure(error: unknown) {
  const value = error as { code?: unknown; message?: unknown; allowedScorers?: unknown }
  const candidate = typeof value?.code === 'string' ? value.code : value?.message
  const code = typeof candidate === 'string' && Object.hasOwn(reasons, candidate) ? candidate : 'CLOUD_PREPARATION_UNAVAILABLE'
  const allowedScorers = Array.isArray(value?.allowedScorers) ? value.allowedScorers.filter((item): item is string => typeof item === 'string' && /^[a-zA-Z0-9_.@/-]{1,128}$/.test(item)).slice(0, 64) : undefined
  const result = { code, status: 'blocked', remoteWriteDispatched: false, reason: reasons[code] ?? '本次准备未完成，请读取原任务记录核对，不要盲目重复提交。',
    ...(allowedScorers ? { allowedScorers } : {}), ...(error instanceof BenchmarkDatasetFormatError && error.recovery ? { recovery: error.recovery } : {}), instruction: '准备阻塞不会自动执行远程写入。根据原因修正输入；保留原任务，不猜测评分器、不批量创建尝试。有 recovery 时按其步骤继续，不重复原参数。' }
  return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(result) }], structured: result }
}
