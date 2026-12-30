import { isThinkingPolicy, thinkingPolicyLabels } from '../contracts/thinking-policy.js'
export function trainingReviewFields(spec: Record<string, unknown>, assist: boolean) {
  const label = (zh: string, en: string) => ({ 'zh-CN': zh, en })
  const asset = (name: unknown, id: unknown) =>
    [name, typeof id === 'string' ? id.slice(0, 8) : undefined].filter(Boolean).join(' · ')
  const options = Object.entries(spec.trainingOptions ?? {})
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => k + ' = ' + v)
    .join(' · ')
  // Keep each preference within the Host's 512-character field limit (at most eight models).
  const preferences: string[] = Array.isArray(spec.preferredGpuModels) ? spec.preferredGpuModels : []
  const compute = [
    spec.site,
    spec.gpuModel,
    spec.gpuCount ? (spec.gpuModel ? '× ' + spec.gpuCount : spec.gpuCount + ' GPU') : '',
  ]
    .filter(Boolean)
    .join(' ')
  const policy = isThinkingPolicy(spec.thinkingPolicy)
    ? label(thinkingPolicyLabels[spec.thinkingPolicy], spec.thinkingPolicy.replaceAll('_', ' '))
    : undefined
  const rows = [
    { label: label('项目', 'Project'), value: asset(spec.projectName, spec.projectId) },
    { label: label('基础模型', 'Base model'), value: asset(spec.modelName, spec.modelId) },
    { label: label('训练数据集', 'Dataset'), value: asset(spec.datasetName, spec.datasetId) },
    {
      label: label('训练配方', 'Recipe'),
      value: [spec.recipeId, spec.trainingObjective, spec.updateMethod].filter(Boolean).join(' · '),
    },
    {
      label: label('思考策略', 'Thinking policy'),
      value: policy,
    },
    {
      label: label('算力', 'Compute'),
      value: compute || (!preferences.length && label('平台自动选择', 'Automatic')),
    },
    ...preferences.map((value, i) => ({
      label: label('优先卡型 ' + (i + 1), 'GPU preference ' + (i + 1)),
      value,
    })),
    { label: label('训练参数', 'Parameters'), value: options || label('平台默认', 'Platform defaults') },
    {
      label: label('Agent 协助', 'Agent assistance'),
      value: assist ? label('开启，使用模型额度', 'On, uses model quota') : label('关闭', 'Off'),
    },
  ]
  return { title: label('提交训练', 'Submit training'), reviewFields: rows.filter((row) => row.value) }
}
export function cloudReviewFields(
  tool: string,
  request?: Record<string, unknown>,
  body: Record<string, unknown> = {},
  assist = false,
) {
  const label = (zh: string, en: string) => ({ 'zh-CN': zh, en })
  const fallback = { title: label('后训练操作确认', 'Confirm post-training operation') }
  if (!request) return fallback
  // Only show allowlisted fields from the digest-checked request. Never forward the raw body.
  const field = (zh: string, en: string, value: unknown) => ({
    label: label(zh, en),
    value: typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, 512) : '',
  })
  const project = field('项目 ID', 'Project ID', request.projectId)
  const agent = {
    label: label('Agent 协助', 'Agent assistance'),
    value: assist ? label('开启，使用模型额度', 'On, uses model quota') : label('关闭', 'Off'),
  }
  if (tool === 'posttrain_eval_import')
    return {
      title: label('导入本地评测题集', 'Import local benchmark'),
      reviewFields: [
        field('题集名称', 'Benchmark name', request.name),
        field('题数', 'Cases', request.caseCount),
        { label: label('写入范围', 'Scope'), value: label('仅保存到本地题库', 'Save only to local library') },
      ].filter((f) => f.value),
    }
  if (tool === 'posttrain_upload_execute')
    return {
      title:
        request.purpose === 'evaluation'
          ? label('上传评测数据', 'Upload evaluation data')
          : label('上传训练数据', 'Upload training data'),
      reviewFields: [
        project,
        field('文件名', 'Filename', request.name),
        field('文件大小（字节）', 'Size in bytes', request.size),
        field('数据格式', 'Format', request.format ?? request.trainingFormat),
      ].filter((f) => f.value),
    }
  if (tool !== 'posttrain_cloud_execute') return fallback
  if (request.operation === 'model-release')
    return {
      title: label('退役模型版本', 'Retire model version'),
      reviewFields: [
        project,
        field('模型版本 ID', 'Model version ID', request.modelVersionId),
        {
          label: label('退役影响', 'Impact'),
          value: label(
            '退役后无法再用该版本新建训练或部署。请核对关联服务和备份。',
            'This version will be unavailable for new training and deployments. Check dependent services and backups.',
          ),
        },
      ],
    }
  if (request.operation === 'stop-deployment')
    return {
      title: label('停止模型服务', 'Stop model service'),
      reviewFields: [
        project,
        field('服务名称', 'Service name', request.serviceName),
        field('服务 ID', 'Service ID', request.deploymentId),
        field('模型版本', 'Model version', request.modelVersionId),
        {
          label: label('停止影响', 'Impact'),
          value: label(
            '服务停止后将无法调用，正在使用该服务的评测可能中断。',
            'The service will become unavailable. Evaluations using it may be interrupted.',
          ),
        },
      ].filter((f) => f.value),
    }
  if (request.operation === 'deployment')
    return {
      title: label('部署模型服务', 'Deploy model service'),
      reviewFields: [
        project,
        field('模型版本', 'Model version', body.model_version_id ?? request.modelVersionId),
        field('资源规格', 'Resource profile', body.resource_profile ?? request.resourceProfile),
        field('保留时长（秒）', 'Lifetime in seconds', body.ttl_sec ?? request.ttlSec),
        field('资源池', 'Site', body.site),
        field('推理框架', 'Framework', body.framework),
        agent,
      ].filter((f) => f.value),
    }
  const thinkingFields = (enabled: unknown, preserve: unknown) => [
    ...(typeof enabled === 'boolean'
      ? [
          {
            label: label('深度思考', 'Deep thinking'),
            value: enabled ? label('开启', 'On') : label('关闭', 'Off'),
          },
        ]
      : []),
    ...(typeof preserve === 'boolean'
      ? [
          {
            label: label('保留历史思考', 'Preserve past reasoning'),
            value: preserve ? label('开启', 'On') : label('关闭', 'Off'),
          },
        ]
      : []),
  ]
  if (request.operation === 'chat')
    return {
      title: label('模型试聊', 'Trial chat'),
      reviewFields: [
        project,
        field('服务 ID', 'Service ID', request.deploymentId ?? request.deploymentRunId),
        field('消息条数', 'Messages', Array.isArray(body.messages) ? body.messages.length : undefined),
        ...thinkingFields(body.enable_thinking, body.preserve_thinking),
        field('回答 Token 上限', 'Max output tokens', body.max_tokens),
      ].filter((f) => f.value),
    }
  if (request.operation === 'evaluation')
    return {
      title: label('提交模型评测', 'Submit evaluation'),
      reviewFields: [
        project,
        field(
          '服务 ID',
          'Service ID',
          (body.target as { deploymentId?: string })?.deploymentId ?? request.deploymentId,
        ),
        field('题集版本', 'Benchmark version', body.benchmarkVersionId ?? request.benchmarkVersionId),
        field('资源规格', 'Resource profile', body.resourceProfile ?? request.resourceProfile),
        field('评分器', 'Scorer', (body.runnerSpec as { scorer?: string })?.scorer),
        ...thinkingFields(body.enableThinking, body.preserveThinking),
        body.caseLimit || request.caseLimit
          ? field('题数上限', 'Case limit', body.caseLimit ?? request.caseLimit)
          : { label: label('评测范围', 'Scope'), value: label('全量题集', 'All cases') },
        agent,
      ].filter((f) => f.value),
    }
  if (request.operation === 'freeze-benchmark')
    return {
      title: label('创建评测题集', 'Create benchmark'),
      reviewFields: [
        project,
        field('题集名称', 'Name', request.name),
        field('文件名', 'Filename', request.fileName),
        field('题数', 'Cases', request.caseCount),
        field('数据划分', 'Split', request.split),
        field('许可', 'License', request.license),
        field(
          '停止序列',
          'Stop sequences',
          Array.isArray(request.stopSequences) ? JSON.stringify(request.stopSequences) : undefined,
        ),
        field(
          '评测数据版本',
          'Evaluation dataset version',
          body.dataset_version_id ?? request.datasetVersionId,
        ),
        field('评分器', 'Scorer', body.scorer ?? request.scorer),
        field('最大输出 Token', 'Maximum output tokens', request.maxCompletionTokens),
      ].filter((f) => f.value),
    }
  if (!['artifact-sign', 'artifact-download'].includes(String(request.operation))) return fallback
  const model = request.operation === 'artifact-sign'
  return {
    title: label('下载模型产物', 'Download model artifact'),
    reviewFields: [
      { label: label('产物 ID', 'Artifact ID'), value: request.artifactId },
      { label: label('项目 ID', 'Project ID'), value: request.projectId },
      {
        label: model ? label('模型版本', 'Model version') : label('训练任务', 'Training job'),
        value: model ? request.modelVersionId : request.jobId,
      },
      {
        label: label('下载方式', 'Delivery'),
        value: label('批准后自动下载此文件到浏览器', 'Start this browser download on approval'),
      },
    ],
  }
}
