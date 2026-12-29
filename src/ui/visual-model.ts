import { scorerLabel } from './data-workflow.js'
import { evaluationDatasetOptions, trainingDatasetOptions } from './training-datasets.js'
import { deploymentModelOptions } from './model-identity.js'
import type { Copy } from './messages.js'
export type { Row } from './view-data.js'
import type { Row } from './view-data.js'
export type Area = 'training' | 'data' | 'models' | 'evaluation' | 'management' | 'experiments' | 'compute'
export const areas: {
  id: Area
  label: string
  subtitle: string
  icon:
    | 'sliders-horizontal'
    | 'file-text'
    | 'monitor'
    | 'circle-check'
    | 'git-compare-arrows'
    | 'folder-open'
    | 'activity'
}[] = [
  { id: 'training', label: '我的训练', subtitle: '配置与训练记录', icon: 'sliders-horizontal' },
  { id: 'data', label: '我的数据', subtitle: '训练数据与评测题集', icon: 'file-text' },
  { id: 'models', label: '模型资产', subtitle: '导入、部署与推理服务', icon: 'monitor' },
  { id: 'evaluation', label: '模型评测', subtitle: '题集评测与结果', icon: 'circle-check' },
  { id: 'experiments', label: '实验对比', subtitle: '多轮谱系与同题对照', icon: 'git-compare-arrows' },
  { id: 'compute', label: '资源与任务', subtitle: '算力资源池与统一任务', icon: 'activity' },
  { id: 'management', label: '项目管理', subtitle: '成员与邀请', icon: 'folder-open' },
]
export const workflows: Record<
  string,
  {
    tool: string
    title: string
    operation?: string
    area?: Area
    primary: string[]
    advanced?: string[]
    description?: string
    cta: string
    file?: boolean
  }
> = {
  'project-create': {
    tool: 'posttrain_cloud_prepare',
    operation: 'project-create',
    title: '创建项目',
    primary: ['name'],
    cta: '准备创建请求',
  },
  'member-invite': {
    tool: 'posttrain_cloud_prepare',
    operation: 'member-invite',
    title: '邀请成员',
    primary: ['subject', 'role'],
    cta: '准备邀请',
  },
  'member-role': {
    tool: 'posttrain_cloud_prepare',
    operation: 'member-role',
    title: '修改成员角色',
    primary: ['subject', 'role'],
    cta: '准备修改',
  },
  'member-remove': {
    tool: 'posttrain_cloud_prepare',
    operation: 'member-remove',
    title: '移除成员',
    primary: ['subject'],
    cta: '准备移除',
  },
  'invitation-answer': {
    tool: 'posttrain_cloud_prepare',
    operation: 'invitation-answer',
    title: '处理邀请',
    primary: ['accept'],
    cta: '准备处理邀请',
  },
  'artifact-download': {
    tool: 'posttrain_cloud_prepare',
    operation: 'artifact-download',
    title: '下载训练产物',
    primary: ['jobId', 'artifactId'],
    cta: '准备下载',
  },
  'artifact-sign': {
    tool: 'posttrain_cloud_prepare',
    operation: 'artifact-sign',
    title: '下载模型产物',
    primary: ['modelVersionId', 'artifactId'],
    cta: '准备下载',
  },
  'evaluation-scale': {
    tool: 'posttrain_cloud_prepare',
    operation: 'evaluation-scale',
    title: '调整评测并发',
    primary: ['cloudJobId', 'desiredShards'],
    cta: '准备调整',
  },
  'evaluation-cancel': {
    tool: 'posttrain_cloud_prepare',
    operation: 'evaluation-cancel',
    title: '取消项目评测',
    primary: ['cloudJobId'],
    cta: '准备取消',
  },
  'training-cancel': {
    tool: 'posttrain_cloud_prepare',
    operation: 'training-cancel',
    title: '取消项目训练',
    primary: ['jobId'],
    cta: '准备取消',
  },
  'benchmark-default': {
    tool: 'posttrain_cloud_prepare',
    operation: 'benchmark-default',
    title: '修改项目默认生成预算',
    primary: ['scorer', 'maxCompletionTokens', 'stopSequences'],
    cta: '准备修改',
  },
  training: {
    area: 'training',
    tool: 'posttrain_plan',
    title: '用你的数据训练模型',
    description: '选择训练数据和基模，调整配置，创建可追踪的训练任务。',
    primary: ['modelId', 'datasetId', 'goal', 'successCriteria'],
    advanced: [
      'method',
      'recipeId',
      'thinkingPolicy',
      'trainingOptions',
      'resourcePreference',
      'budget',
      'constraints',
    ],
    cta: '提交训练',
  },
  trainRequest: {
    area: 'training',
    tool: 'posttrain_training_prepare',
    title: '训练请求',
    description: '使用已确认的训练配置准备固定请求。准备不会提交训练。',
    primary: [],
    advanced: [],
    cta: '提交训练',
  },
  upload: {
    area: 'data',
    tool: 'posttrain_upload_prepare',
    title: '上传训练数据',
    description: '独立上传训练集，不需要先选择模型或创建训练计划。',
    primary: [],
    advanced: [],
    file: true,
    cta: '检查并准备上传',
  },
  benchmark: {
    area: 'data',
    tool: 'posttrain_eval_prepare',
    title: '导入评测题集',
    description: '校验并保存标准评测用例。导入题集不会发起评测。',
    primary: ['name'],
    advanced: ['benchmarkId', 'expectedCases'],
    file: true,
    cta: '检查并准备题集',
  },
  'benchmark-archive-retry': {
    area: 'data',
    tool: 'posttrain_cloud_prepare',
    operation: 'benchmark-archive-retry',
    title: '重试题集归档',
    description: '仅重试原文件归档，不重新导入或改变题集版本。',
    primary: ['importId'],
    advanced: [],
    cta: '准备归档重试',
  },
  freeze: {
    area: 'data',
    tool: 'posttrain_cloud_prepare',
    operation: 'freeze-benchmark',
    title: '创建评测题集',
    description: '把工作台已导入的题集固定为云端评测版本。',
    primary: ['name'],
    advanced: ['scorer', 'split', 'license', 'maxCompletionTokens', 'stopSequences'],
    cta: '检查并准备创建',
  },
  deployment: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'deployment',
    title: '部署模型服务',
    description: '选择已有模型即可部署，无需先执行训练。',
    primary: ['modelVersionId'],
    advanced: ['startupProfile', 'framework', 'contextLength', 'maxCompletionTokens', 'ttlSec'],
    cta: '准备模型部署',
  },
  import: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'model-import',
    title: '导入平台基模',
    description: '从运维已登记的模型来源中选择。',
    primary: ['sourceRef'],
    advanced: [],
    cta: '检查模型来源',
  },
  download: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'model-download',
    title: '从地址下载模型',
    description: '使用平台支持的模型仓库地址。',
    primary: ['url'],
    advanced: ['revision'],
    cta: '准备模型下载',
  },
  chat: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'chat',
    title: '模型试聊',
    description: '对已就绪的模型服务发送一条问题。',
    primary: ['deploymentId', 'prompt'],
    advanced: [
      'messages',
      'enableThinking',
      'preserveThinking',
      'maxTokens',
      'temperature',
      'topP',
      'seed',
      'presencePenalty',
      'frequencyPenalty',
      'stop',
    ],
    cta: '准备试聊请求',
  },
  evaluation: {
    area: 'evaluation',
    tool: 'posttrain_cloud_prepare',
    operation: 'evaluation',
    title: '发起模型评测',
    description: '选择就绪模型服务和云端题集；不依赖训练流程。',
    primary: ['deploymentId', 'benchmarkVersionId'],
    advanced: ['enableThinking', 'preserveThinking', 'resourceProfile', 'leaseId'],
    cta: '准备评测请求',
  },
  stop: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'stop-deployment',
    title: '停止模型服务',
    description: '仅停止选中的模型服务，仍需单独审批。',
    primary: ['deploymentId'],
    advanced: [],
    cta: '准备停止请求',
  },
  release: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'lease-release',
    title: '释放评测资源',
    description: '释放指定租约；平台确认释放后才显示已释放。',
    primary: ['leaseId'],
    advanced: [],
    cta: '准备释放请求',
  },
  resources: {
    area: 'models',
    tool: 'posttrain_cloud_prepare',
    operation: 'lease-acquire',
    title: '申请评测资源',
    description: '只申请评测资源，不代表支持指定训练卡。',
    primary: ['profile'],
    advanced: ['activity', 'memoryGb', 'gpu', 'ttlSec'],
    cta: '准备资源申请',
  },
}
export const statusLabel = (phase = '') =>
  ({
    history: '只读历史',
    invalid: '校验失败',
    downloading: '下载中',
    validating: '校验中',
    freezing: '冻结题集',
    waiting_for_snapshot: '等待题集快照',
    archiving: '归档中',
    retrying: '归档重试中',
    archived: '已归档',
    verify_cache: '校验权重缓存',
    verified: '权重已校验',
    download_weights: '下载权重',
    upload_cos: '上传模型归档',
    validate_source: '校验模型归档',
    training_complete: '训练步数已完成',
    cpu_prepare: '准备模型与数据',
    gpu_train_export: '训练与导出',
    cpu_publish_register: '归档与登记',
    model_export: '模型导出',
    trainer: '训练器',
    allocated: '已分配',
    allocating: '分配中',
    waiting_resources: '等待资源',
    pending: '等待调度',
    checking_data: '检查训练数据',
    preparing_model: '准备模型',
    training: '训练中',
    delivering: '交付模型',
    ready: '已就绪',
    checking: '检查中',
    cancelling: '取消中',
    preparing: '准备中',
    submitting: '提交中',
    importing: '导入中',
    releasing: '释放中',
    deleting: '停止中',
    prepared: '待审批',
    succeeded: '已完成',
    completed: '已完成',
    running: '进行中',
    accepted: '已受理',
    queued: '排队中',
    uploading: '上传中',
    verifying: '校验中',
    starting: '启动中',
    active: '使用中',
    cancelled: '已取消',
    canceled: '已取消',
    rejected: '请求被拒绝',
    failed: '执行失败',
    unknown: '待核对',
    deleted: '已停止',
    released: '已释放',
    expired: '已到期',
    retired: '已退役',
    blocked: '待处理',
    draft: '草稿',
  })[phase] ?? phase
export const labels: Record<string, string> = {
  sourceUrl: '题集文件网址',
  sourceFormat: '网址数据格式',
  sourceSha256: '文件 SHA-256（可选）',
  importId: '导入任务 ID',
  purpose: '数据用途',
  datasetVersionId: '评测数据版本',
  catalogId: '平台题集',
  subject: '成员身份摘要',
  role: '项目角色',
  accept: '接受邀请',
  tokenId: '凭据 ID',
  jobId: '训练任务 ID',
  artifactId: '产物 ID',
  desiredShards: '目标分片并发',
  cloudJobId: '评测任务 ID',
  cpu: 'CPU 核数',
  memoryGb: '内存（GiB）',
  gpu: 'GPU 数量',
  leaseId: '评测租约 ID',
  messages: '多轮消息（JSON 数组）',
  temperature: 'Temperature',
  topP: 'Top P',
  projectId: '所属项目',
  modelId: '基础模型',
  modelVersionId: '模型版本',
  datasetId: '训练数据集',
  goal: '业务目标',
  trainingObjective: '训练目标',
  updateMethod: '参数更新方式',
  successCriteria: '验收条件',
  method: '训练方式',
  recipeId: '训练配方',
  thinkingPolicy: '思考策略',
  resourcePreference: '资源要求',
  budget: '预算意向',
  constraints: '其他要求',
  name: '题集名称',
  inputFormat: '数据格式',
  benchmarkId: '题集标识',
  expectedCases: '预期用例数',
  localBenchmarkRunId: '本地题集',
  scorer: '评分器',
  split: '用途划分',
  license: '数据许可',
  maxCompletionTokens: '最大输出 Token',
  stopSequences: '停止条件（每行一条）',
  resourceProfile: '资源规格',
  startupProfile: '启动配置',
  framework: '推理框架',
  site: '机房',
  gpuModel: 'GPU 卡型',
  gpuCount: 'GPU 卡数',
  preferredGpuModels: '优先卡型',
  contextLength: '上下文长度',
  ttlSec: '保留时间（秒）',
  sourceRef: '平台模型来源',
  url: '模型仓库地址',
  revision: '仓库版本',
  deploymentId: '模型服务',
  benchmarkVersionId: '评测题集',
  deploymentRunId: '模型服务',
  benchmarkRunId: '评测题集',
  leaseRunId: '评测资源（可选）',
  prompt: '试聊问题',
  maxTokens: '回答 Token 上限',
  disableThinking: '关闭深度思考',
  enableThinking: '深度思考',
  preserveThinking: '保留历史思考',
  seed: '随机种子',
  stop: '停止序列',
  presencePenalty: '存在惩罚',
  frequencyPenalty: '频率惩罚',
  profile: '评测资源规格',
  learning_rate: '学习率',
  num_train_epochs: '训练 Epoch',
  per_device_train_batch_size: '每卡批大小',
  max_steps: '最大步数',
  lora_rank: 'LoRA Rank',
}
export function cached(state: Row, query: string, project?: string) {
  return (state.catalogs ?? []).find(
    (c: Row) => c.query === query && (!c.args?.projectId || c.args?.projectId === project),
  )?.value
}

export function trainingInputs(state: Row, args: Row) {
  return state.catalogs?.find(
    (c: Row) =>
      c.query === 'read_training_inputs' &&
      c.args?.projectId === args.projectId &&
      (c.args?.recipeId || undefined) === (args.recipeId || undefined),
  )?.value
}

export function trainingSelection(state: Row, args: Row) {
  const source = args.projectId ? cached(state, 'list_training_recipes', args.projectId) : undefined
  const items = source?.items ?? []
  const details = new Map(items.map((r) => [r.recipeId, r]))
  const catalog = (Array.isArray(source?.recipes) ? source.recipes : items)
    .map((row: Row) => ({ ...details.get(row.recipeId), ...row }))
    .filter((r): r is Row & { recipeId: string } => !!(r.recipeId && r.trainingObjective && r.updateMethod))
  const recipes = catalog.filter((r) => r.available !== false && details.has(r.recipeId))
  const recipe = recipes.find((r: Row) => r.recipeId === args.recipeId)
  return {
    catalog,
    recipes,
    recipe,
    trainingObjective: args.trainingObjective || recipe?.trainingObjective || '',
    updateMethod: args.updateMethod || recipe?.updateMethod || '',
  }
}
export function assetOptions(
  key: string,
  state: Row,
  args: Row,
  t: Copy,
  modelSource: 'base' | 'project' | 'all' = 'all',
): Row[] {
  const project = args.projectId ?? args.request?.projectId,
    items = (q: string) => cached(state, q, project)?.items ?? []
  const named = (rows: Row[]) =>
    rows
      .map((r) => ({
        value: r.id ?? r.projectId ?? r.sourceRef ?? r.recipeId,
        label: r.name ?? r.title ?? r.id ?? r.projectId ?? r.sourceRef,
        disabled: false,
      }))
      .filter((r) => r.value)
  if (key === 'projectId')
    return named(items('list_projects').length ? items('list_projects') : (state.plan?.projects ?? []))
  if (key === 'modelId') {
    if (!project) return []
    const inputs = trainingInputs(state, args)
    // Catalog membership defines platform bases. Never infer model origin from display names.
    const base = (state.catalogs ?? []).find(
      (c: Row) => c.query === 'list_base_models' && c.args?.availability === 'prepared',
    )?.value
    let rows =
      modelSource === 'base'
        ? (base?.items ?? []).filter((r: Row) => r.trainable !== false)
        : items('list_project_models')
    if (modelSource === 'project') {
      // The available-model directory includes shared bases. Only retained project
      // versions prove ownership, even when the base directory has more pages.
      const quota = cached(state, 'read_model_quota', project)
      if (!inputs || quota?.projectId !== project) return []
      const retained = new Set(
        (quota.items ?? [])
          .filter(
            (r: Row) =>
              r.retentionState === 'retained' &&
              (r.reservationKind === 'training_output' || r.reservationKind === 'model_import') &&
              typeof r.modelVersionId === 'string',
          )
          .map((r: Row) => r.modelVersionId),
      )
      for (const row of base?.items ?? []) retained.delete(row.id)
      rows = rows.filter((r: Row) => retained.has(r.id))
    }
    const allowed = inputs
      ? rows.filter((r: Row) => inputs.models?.some((id) => id === r.id) && !!r.ready_at)
      : !args.recipeId && modelSource !== 'base' && state.plan?.args?.projectId === project
        ? (state.plan.models ?? []).filter(
            (model): model is Row => typeof model === 'object' && model !== null,
          )
        : []
    const unique = [...new Map<string | undefined, Row>(allowed.map((r: Row) => [r.id, r])).values()]
    const counts = new Map<string, number>()
    for (const row of unique) counts.set(row.name ?? '', (counts.get(row.name ?? '') ?? 0) + 1)
    return named(unique).map((option) => ({
      ...option,
      label:
        (counts.get(option.label ?? '') ?? 0) > 1
          ? `${option.label} · ${String(option.value).slice(0, 8)}`
          : option.label,
    }))
  }
  if (key === 'deploymentId')
    return [
      ...new Map<string | undefined, Row>(
        items('list_deployments')
          .filter((r: Row) => r.deploymentId)
          .map((r: Row) => [r.deploymentId, r]),
      ).values(),
    ]
      .map((r: Row) => {
        const expired = r.expiresAt != null && !(Date.parse(r.expiresAt) > Date.now()),
          phase = expired ? 'expired' : (r.state ?? r.status),
          stopping = args.request?.operation === 'stop-deployment'
        const local = (state.refs?.cloud ?? []).find(
          (ref: Row) =>
            ref.projectId === project && ref.operation === 'deployment' && ref.remoteId === r.deploymentId,
        )
        const label = r.name ?? (local?.name && local.name !== 'deployment' ? local.name : t('模型服务'))
        const model = r.modelVersionId ?? r.model_version_id ?? local?.modelVersionId
        const identity = model
          ? t('版本') + ' ' + String(model).slice(0, 8)
          : r.targetId
            ? t('目标') + ' ' + String(r.targetId).slice(-8)
            : ''
        return {
          value: r.deploymentId,
          label: `${label} · ${r.deploymentId?.slice(0, 8)} · ${identity ? identity + ' · ' : ''}${t(statusLabel(phase ?? 'unknown'))}`,
          disabled: stopping
            ? ![
                'pending',
                'accepted',
                'queued',
                'allocating',
                'starting',
                'running',
                'preparing',
                'failed',
                'ready',
              ].includes(phase ?? '')
            : phase !== 'ready',
        }
      })
      .sort((a, b) => Number(a.disabled) - Number(b.disabled))
  if (key === 'benchmarkVersionId')
    return [
      ...new Map<string | undefined, Row>(
        items('list_project_benchmarks')
          .filter((r: Row) => r.benchmarkVersionId)
          .map((r: Row) => [r.benchmarkVersionId, r]),
      ).values(),
    ].map((r: Row) => ({
      value: r.benchmarkVersionId,
      label: `${r.name ?? t('云端题集')} · ${r.caseCount !== undefined ? t('{count} 题', { count: r.caseCount }) : r.benchmarkVersionId?.slice(0, 8)} · ${r.benchmarkVersionId?.slice(-8)}`,
      disabled: (!!r.state && !['ready', 'succeeded'].includes(r.state ?? '')) || r.caseCount === 0,
    }))
  if (key === 'catalogId')
    return items('list_benchmark_catalog').map((r: Row) => ({
      value: r.catalogId,
      disabled: !!r.state && r.state !== 'ready',
      label: `${r.name ?? r.catalogId} · ${r.caseCount ?? '—'} · ${r.scorer ? scorerLabel(r.scorer, t) : ''}`,
    }))
  if (key === 'datasetVersionId') return evaluationDatasetOptions(items('list_datasets'))
  // Evaluation Submission.resourceProfile is an optional string, not the lease profile enum.
  if ((key === 'resourceProfile' && args.request?.operation === 'evaluation') || key === 'profile')
    return items('list_benchmark_resource_profiles').map((r: Row) => ({
      value: r.resourceProfile,
      label: `${r.resourceProfile} · ${r.cpu} CPU · ${r.memoryGb} GiB · ${r.gpu} GPU${r.unavailableReason ? ' · ' + t(({ capacity_insufficient: '容量不足', gpu_busy: 'GPU 繁忙', physical_observation_missing_or_stale: '资源状态未更新' } as Record<string, string>)[r.unavailableReason] ?? r.unavailableReason) : ''}`,
      disabled: r.supported !== true || r.available !== true,
    }))
  if (key === 'leaseId')
    return items('list_benchmark_leases').map((r: Row) => ({
      value: r.leaseId,
      label: `${r.profile ?? r.leaseId} · ${String(r.leaseId).slice(0, 8)} · ${r.expiresAt ?? ''}`,
      disabled: r.selectable !== true || Boolean(r.expired || r.bound || r.releaseRequested),
    }))
  if (['site', 'framework', 'startupProfile', 'resourceProfile'].includes(key)) {
    const profiles = items('read_serving_profiles').filter((p: Row) =>
      ['site', 'framework', 'startupProfile', 'resourceProfile'].every(
        (k) => k === key || !args.request?.[k] || args.request[k] === 'auto' || p[k] === args.request[k],
      ),
    )
    return [
      ...new Set(profiles.map((r: Row) => r[key]).filter((v): v is string => typeof v === 'string' && !!v)),
    ].map((value) => ({
      value,
      label: value,
    }))
  }
  if (key === 'modelVersionId') return deploymentModelOptions(state, project, t)
  if (key === 'datasetId') {
    const inputs = trainingInputs(state, args)
    const format = trainingSelection(state, args).recipe?.datasetFormat
    return trainingDatasetOptions(
      cached(state, 'list_datasets', project)?.items ??
        (project && state.plan?.args?.projectId === project ? (state.plan.datasets ?? []) : []),
      inputs,
      format,
      t,
      state.evaluationOptions?.read_training_inputs,
    )
  }
  if (key === 'recipeId')
    return trainingSelection(state, args).recipes.map((r: Row) => ({
      value: r.recipeId,
      label: r.name ?? r.recipeId ?? '',
    }))
  if (key === 'sourceRef')
    return items('list_model_import_sources').map((r: Row) => ({
      value: r.sourceRef ?? r.id,
      label: r.name ?? r.sourceRef ?? r.id,
    }))
  if (key === 'scorer')
    return (cached(state, 'list_benchmark_catalog', project)?.scorers ?? []).map((r: string) => ({
      value: r,
      label: scorerLabel(r, t),
    }))
  const refs = state.refs ?? {},
    cloud = (refs.cloud ?? []).filter((r: Row) => !project || r.projectId === project)
  if (key === 'localBenchmarkRunId')
    return (refs.benchmarks ?? [])
      .filter((r: Row) => r.phase === 'ready')
      .map((r: Row) => ({
        value: r.runId,
        label: t('{name} · {count} 题', { name: r.name ?? '', count: r.caseCount ?? '' }),
      }))
  const kinds: Record<string, string> = {
    deploymentRunId: 'deployment',
    benchmarkRunId: 'freeze-benchmark',
    leaseRunId: 'lease-acquire',
  }
  if (kinds[key])
    return cloud
      .filter(
        (r: Row) =>
          r.operation === kinds[key] &&
          (key === 'deploymentRunId' && args.request?.operation === 'stop-deployment'
            ? [
                'pending',
                'accepted',
                'queued',
                'allocating',
                'starting',
                'running',
                'preparing',
                'failed',
                'ready',
              ]
            : ['ready', 'succeeded', 'active']
          ).includes(r.phase ?? ''),
      )
      .map((r: Row) => ({
        value: r.runId,
        label:
          key === 'deploymentRunId' && r.remoteId
            ? t('模型服务') + ' · ' + r.remoteId.slice(0, 8)
            : r.name && r.name !== r.operation
              ? r.name
              : `${key === 'deploymentRunId' ? t('模型服务') : key === 'benchmarkRunId' ? t('云端题集') : t('评测资源')} · ${r.runId?.slice(0, 8)}`,
      }))
  return []
}
export function businessSchema(catalog: Row[], tool: string, args: Row): Row {
  let schema = catalog.find((t) => t.name === tool)?.schema ?? {}
  if (tool === 'posttrain_cloud_prepare') {
    schema = schema.properties?.request ?? {}
    schema =
      (schema.anyOf ?? schema.oneOf ?? []).find(
        (s: Row) => s.properties?.operation?.const === args.request?.operation,
      ) ?? {}
  }
  return schema
}

/** Only labels are localized; protocol values, asset names and saved arguments stay untouched. */
export function localizedModel(t: Copy) {
  return {
    areas: areas.map((a) => ({ ...a, label: t(a.label), subtitle: t(a.subtitle) })),
    workflows: Object.fromEntries(
      Object.entries(workflows).map(([key, w]) => [
        key,
        {
          ...w,
          title: t(w.title),
          description: w.description ? t(w.description) : w.description,
          cta: t(w.cta),
        },
      ]),
    ),
    labels: Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, t(value)])),
  }
}

export function changeReference(payload: Row, name: string, value: unknown) {
  const next = { ...payload },
    pairs: Record<string, string> = {
      deploymentId: 'deploymentRunId',
      deploymentRunId: 'deploymentId',
      benchmarkVersionId: 'benchmarkRunId',
      benchmarkRunId: 'benchmarkVersionId',
    }
  if (pairs[name]) delete next[pairs[name]]
  if (value === undefined) delete next[name]
  else next[name] = value
  return next
}
export function referenceField(payload: Row, remote: string, local: string) {
  return payload[local] ? local : remote
}

export const managementOperations: readonly string[] = [
  'project-create',
  'member-invite',
  'member-role',
  'member-remove',
  'invitation-answer',
] as const

/** Administrative receipts never borrow an unrelated operation or another project's late response. */
export function managementReceipt(
  projectId: string,
  result: Row | undefined | null,
  revealed: Row | undefined,
) {
  if (revealed?.projectId === projectId) return revealed?.observation
  const latest = result?.structured ?? result
  return (latest?.projectId ?? latest?.observation?.projectId) === projectId &&
    managementOperations.includes(latest?.operation ?? latest?.input?.operation ?? '')
    ? latest?.observation
    : undefined
}
