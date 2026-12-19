import { defineTool } from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'

/** Guidance only: no task state, authority, remote calls or implied continuation. */
const routes = {
  'artifact-download': {
    recommendedSkill: 'posttrain-model',
    label: '保存模型产物到本地',
    requiresTrainingPlan: false,
    requiredInputs: ['项目、训练任务或可关联的模型版本', '产物范围', '会话工作区或指定目录'],
    preparation: '核实产物目录并冻结文件与目标，整批审批一次。',
    tools: [
      'posttrain_project_read',
      'posttrain_artifact_prepare',
      'posttrain_artifact_download',
      'posttrain_artifact_status',
      'posttrain_artifact_cancel',
    ],
    stopAfter: '按校验结果报告已保存的路径和未完成的文件',
  },
  'evaluation-data-upload': {
    recommendedSkill: 'posttrain-data',
    label: '上传评测数据',
    requiresTrainingPlan: false,
    requiredInputs: ['项目', '评测文件及格式'],
    preparation: 'upload_prepare 显式 purpose=evaluation；仅使用 benchmark-cases-v1 全量校验。',
    tools: ['posttrain_upload_prepare', 'posttrain_upload_execute', 'posttrain_execution_status'],
    stopAfter: '评测用途数据版本就绪；不自动冻结或评测',
  },
  experiment: {
    recommendedSkill: 'posttrain-compare',
    label: '实验与同题对比',
    requiresTrainingPlan: false,
    requiredInputs: ['项目', '基线和候选的原生评测 ID，或实验标识'],
    preparation: '读取同题证据或保存经验证谱系；不新建云端任务。',
    tools: ['posttrain_experiment_read', 'posttrain_experiment_save'],
    stopAfter: '比较完整结果或保存所请求实验记录；不扩大训练或评测范围',
  },
  administration: {
    recommendedSkill: 'posttrain-project',
    label: '项目与资源管理',
    requiresTrainingPlan: false,
    requiredInputs: ['目标项目或邀请', '具体管理目的与对象'],
    preparation: '先读权限和现状，按具体 cloud operation 准备可审阅请求，再原生审批。',
    tools: [
      'posttrain_project_read',
      'posttrain_cloud_prepare',
      'posttrain_cloud_execute',
      'posttrain_cloud_status',
    ],
    stopAfter: '所请求管理结果已核对',
  },
  recovery: {
    recommendedSkill: 'posttrain-recover',
    label: '恢复既有任务',
    requiresTrainingPlan: false,
    requiredInputs: ['原任务身份和已知错误'],
    preparation: '先读原状态；未知结果沿原键和摘要核对，需要写操作时仍单独审批。',
    tools: [
      'posttrain_workspace_read',
      'posttrain_execution_list',
      'posttrain_cloud_list',
      'posttrain_execution_status',
      'posttrain_cloud_status',
      'posttrain_project_read',
    ],
    stopAfter: '原任务状态已查明或需用户处理；不盲目新建任务',
  },
  'training-plan': {
    recommendedSkill: 'posttrain-plan',
    label: '仅规划训练',
    requiresTrainingPlan: true,
    requiredInputs: ['项目', '训练目标与验收条件', '候选模型和训练数据'],
    preparation: '查询与补全训练草案，不准备或提交训练请求。',
    tools: ['posttrain_plan', 'posttrain_plan_read'],
    stopAfter: '草案已确认；确认不授权准备或提交训练',
  },
  training: {
    recommendedSkill: 'posttrain-train',
    label: '训练模型',
    requiresTrainingPlan: true,
    requiredInputs: ['项目', '训练目标与验收条件', '可训练模型版本', '就绪训练数据'],
    preparation: '模型选择、数据上传可独立准备，无固定先后；提交前需确认训练草案且输入就绪。',
    tools: [
      'posttrain_plan',
      'posttrain_training_prepare',
      'posttrain_training_submit',
      'posttrain_execution_status',
    ],
    stopAfter: '训练结果已查询；不自动部署或评测',
  },
  evaluation: {
    recommendedSkill: 'posttrain-evaluate',
    label: '评测已有模型',
    requiresTrainingPlan: false,
    requiredInputs: ['项目', '已有模型或当前项目就绪部署', '评测题集', '评测范围与评分器'],
    preparation: '模型/推理服务和题集可独立准备；就绪后才准备评测请求。已有模型直接用于部署，无需训练。',
    tools: [
      'posttrain_project_read',
      'posttrain_eval_prepare',
      'posttrain_eval_import',
      'posttrain_cloud_prepare',
      'posttrain_cloud_execute',
      'posttrain_cloud_status',
    ],
    stopAfter: '所请求的评测结果已查询；不自动训练或扩大评测范围',
    limitation:
      '支持当前项目 deploymentId/benchmarkVersionId，或本空间 deploymentRunId/benchmarkRunId，每种资源恰选一种；不能冒用其他空间记录或外部地址。',
  },
  'training-data-upload': {
    recommendedSkill: 'posttrain-data',
    label: '上传训练数据',
    requiresTrainingPlan: false,
    requiredInputs: ['项目', '本地文件或附件', '数据格式'],
    preparation: '只准备文件身份、上传并核对平台校验，无需选择模型或填写训练目标。',
    tools: ['posttrain_upload_prepare', 'posttrain_upload_execute', 'posttrain_execution_status'],
    stopAfter: '平台数据版本就绪；不自动规划或训练',
  },
  'benchmark-import': {
    recommendedSkill: 'posttrain-data',
    label: '导入本地题集',
    requiresTrainingPlan: false,
    requiredInputs: ['本地文件或附件', '题集名称与格式', '预期条数（如用户指定）'],
    preparation:
      '校验标准评测用例并导入插件内置题库；不需要项目、模型、部署或训练数据，也不要求平台连接检查。',
    tools: ['posttrain_eval_prepare', 'posttrain_eval_import', 'posttrain_eval_status'],
    stopAfter: 'independentReady=true，题集已登记；不自动冻结云端题集或提交评测',
  },
  'benchmark-register': {
    recommendedSkill: 'posttrain-data',
    label: '登记云端评测题集',
    requiresTrainingPlan: false,
    requiredInputs: ['项目', '题集来源', '平台可用评分器'],
    preparation:
      '从本地题集快照、平台目录、评测数据、显式用例或公共 HTTPS 文件中选择一种来源准备云端题集；不要求模型或部署。',
    tools: [
      'posttrain_project_read',
      'posttrain_cloud_prepare',
      'posttrain_cloud_execute',
      'posttrain_cloud_status',
    ],
    stopAfter: '云端题集版本和快照已核对；不提交评测',
  },
  deployment: {
    recommendedSkill: 'posttrain-deploy',
    label: '部署已有模型',
    requiresTrainingPlan: false,
    requiredInputs: ['项目', '可部署模型版本', '平台可用推理规格'],
    preparation: '直接指定 modelVersionId，核对 serving profiles 后部署；不要求训练或题集。',
    tools: [
      'posttrain_project_read',
      'posttrain_cloud_prepare',
      'posttrain_cloud_execute',
      'posttrain_cloud_status',
    ],
    stopAfter: '推理服务已就绪；只有用户要求时才继续试聊或评测',
  },
  chat: {
    recommendedSkill: 'posttrain-deploy',
    label: '模型试聊',
    requiresTrainingPlan: false,
    requiredInputs: ['当前项目就绪 deploymentId 或本空间 deploymentRunId', '用户问题'],
    preparation: '复用已有部署记录；需要新部署时先单独确认部署，不自动训练或导入题集。',
    tools: ['posttrain_cloud_status', 'posttrain_cloud_prepare', 'posttrain_cloud_execute'],
    stopAfter: '返回所请求的回答；不自动评测',
  },
  tracking: {
    recommendedSkill: 'posttrain-assist',
    label: '管理本会话的任务跟踪',
    requiresTrainingPlan: false,
    requiredInputs: ['已核实的项目、任务类型和平台任务 ID，或本会话的订阅 ID'],
    preparation: '先定位目标。开始跟踪用明确的任务，已有订阅按订阅 ID 查询，停止提醒只关闭所选订阅。',
    tools: ['posttrain_assist_watch', 'posttrain_assist_status', 'posttrain_assist_stop'],
    stopAfter: '核实跟踪状态，后续由后台通知。保留云任务和其他订阅。',
  },
  status: {
    recommendedSkill: 'posttrain-monitor',
    label: '查询进度或结果',
    requiresTrainingPlan: false,
    requiredInputs: ['待查询的已有任务或记录'],
    preparation: '读取原记录和平台观测，不新建草案或业务任务。',
    tools: [
      'posttrain_execution_list',
      'posttrain_execution_status',
      'posttrain_cloud_list',
      'posttrain_cloud_status',
      'posttrain_eval_status',
      'posttrain_project_read',
    ],
    stopAfter: '返回实际状态或结果',
  },
} as const
const tasks = [...Object.keys(routes), 'unspecified']
export const taskRouteTool = defineTool({
  name: 'posttrain_task_route',
  description:
    'Read task-specific prerequisites and stop boundaries for training, evaluation of existing models, local artifact download, independent dataset upload, local benchmark import, cloud benchmark registration, deployment, chat, one-time status or ongoing tracking (including stopping alerts). This is guidance only, not authorization, preparation or execution. Use posttrain-start for general workflow questions. Choose unspecified for an unclear goal. Skip this tool when the intent already matches a skill.',
  parameters: Type.Object(
    { task: Type.Union(tasks.map((task) => Type.Literal(task))) },
    { additionalProperties: false },
  ),
  meta: {
    isReadOnly: true,
    isDestructive: false,
    isConcurrencySafe: true,
    isOpenWorld: false,
    replay: 'safe',
    requiresApproval: 'never',
  },
  async execute({ task }, context) {
    context.signal.throwIfAborted()
    const route =
      task === 'unspecified'
        ? {
            recommendedSkill: 'posttrain-start',
            label: '确认任务用途',
            requiresTrainingPlan: false,
            requiredInputs: ['只确认要训练、评测、上传数据、导入题集还是部署'],
            tools: [],
            stopAfter: '明确用途后选择相应入口',
            choices: Object.keys(routes),
          }
        : routes[task as keyof typeof routes]
    const result = {
      task,
      ...route,
      guidanceOnly: true,
      executionAuthorized: false,
      toolListMeaning: 'tools 是按需选用的入口集合，不是必须依次执行的清单；已满足的前置条件直接复用。',
      instruction:
        '仅补问本任务缺少的信息；只执行用户要求的范围。读目录和准备不等于执行，写操作仍由各工具原生审批。工作台只记录实际操作，不预建整条训练流水线。',
    }
    return { structured: result, content: [{ type: 'text' as const, text: JSON.stringify(result) }] }
  },
})
