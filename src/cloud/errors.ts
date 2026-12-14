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
  BENCHMARK_GENERATION_SETTING_REQUIRED:'请设置输出预算或停止条件，也可恢复平台默认。',
  COMPUTE_SELECTION_UNAVAILABLE:'所选机房、卡型或卡数不在当前可用目录中，请刷新资源选项。',
  GPU_MODEL_PREFERENCE_UNAVAILABLE:'优先卡型不在当前机房和卡数的授权目录中。',
  GPU_MODEL_SELECTORS_CONFLICT:'精确卡型和优先卡型列表不能同时指定。',
  GPU_COUNT_PROFILE_CONFLICT:'卡数与资源规格不一致，请重新选择。',
  invalid_gpu_model:'CPU 规格不能指定 GPU 卡型，请修改资源选择。',
  gpu_count_unavailable:'平台暂不支持所选训练卡数，请根据目录重新选择。',
  gpu_model_unavailable:'所选卡型当前不可用，请查看资源池或选择其他卡型。',
  EVALUATION_RESOURCE_UNAVAILABLE:'所选评测规格不支持或当前可用性未确认，请刷新规格。',
  EVALUATION_LEASE_UNAVAILABLE:'所选租约已到期、已绑定或不可用，请刷新租约。',
  PROJECT_ADMIN_PERMISSION_REQUIRED:'当前操作需要项目负责人或管理员权限，请切换到相应管理身份。',
  PROJECT_INVITATION_NOT_FOUND:'当前身份没有该项目的待处理邀请，请刷新邀请目录。',
  ONE_CHAT_SOURCE_REQUIRED:'请在单次问题和多轮消息之间选择一种输入。',
  DEPLOYMENT_OUTPUT_LIMIT_EXCEEDED:'请求输出预算超过当前服务的有效上限，请调整设置。',
  EVALUATION_DATASET_NOT_READY:'所选数据版本不是当前项目已就绪的评测数据，请刷新目录。',
  BENCHMARK_CONVERSION_LIMIT_64_MIB:'评测数据转换超过 64 MiB 上限，请按平台限制拆分数据。',
  ONE_LEASE_SOURCE_REQUIRED:'请选择本地租约记录或指定项目租约 ID，两种来源不能混用。',
  CATALOG_READ_BUDGET_EXCEEDED:'目录超过本次有界读取预算，请选择更接近的目录页后重新准备。',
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
  ONE_BENCHMARK_SOURCE_REQUIRED: '登记时只选择一种来源，可用目录题集、评测数据版本或上传记录、本地题库、显式用例或公共 HTTPS 文件。',
  ORIGINAL_OPERATION_MUST_BE_RESOLVED: '原任务仍待执行、运行或结果待核对。请读取原记录，不要创建新的尝试。',
  BENCHMARK_CASES_INVALID: '评测文件结构无效。Alpaca 需要 instruction/input/output；标准文本用例需要唯一 caseId、input.prompt 和 reference.answer。没有丢弃任何行。',
  BENCHMARK_CONVERSION_LIMIT_32_MIB: '评测转换限源文件及转换结果各 32 MiB、最多 100000 条；请先拆分文件。',
  BENCHMARK_PURPOSE_REQUIRED: 'inputFormat 只用于 purpose=evaluation；训练上传请省略该字段。',
  ALPACA_JSON_OR_JSONL_REQUIRED: '请选择 JSON 或 JSONL 文件。',
  ONE_DEPLOYMENT_SOURCE_REQUIRED: "请选择一个项目模型服务，或使用一个原有本地服务记录；不能同时指定两种来源。",
  ONE_EVALUATION_BENCHMARK_SOURCE_REQUIRED: "请选择一个云端题集版本，或使用一个原有本地题集记录；不能同时指定两种来源。",
  DEPLOYMENT_IDENTITY_MISMATCH: "平台返回的服务与所选服务或项目不一致，请刷新资源后重新选择。",
  DEPLOYMENT_NOT_READY: "所选模型服务尚未就绪、已到期或已停止，请刷新服务状态。",
  DEPLOYMENT_MODEL_MISMATCH: "服务的实际模型版本与原记录不一致，请重新核对目标。",
  BENCHMARK_IDENTITY_MISMATCH: "平台返回的题集版本或项目与所选资源不一致，请刷新后重新选择。",
  BENCHMARK_TEMPLATE_NOT_READY: "所选云端题集缺少有效的冻结版本、摘要或评测模板，暂不能评测。",
  BENCHMARK_CASE_LIMIT_EXCEEDED: "小样本题数超过题集实际题数，请调整评测范围。",
  BENCHMARK_BUDGET_EXCEEDS_TARGET: "题集输出预算超过模型服务的有效输出上限，请核对资源配置。",
  EVALUATION_RESOURCES_CHANGED: "准备后服务目标或题集内容已变化，请重新准备并核对审批。",
  CLOUD_OPERATION_RETIRED: '旧能力已停用，仅可查看历史记录。新上传与训练请使用当前工作台或专用工具。',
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
