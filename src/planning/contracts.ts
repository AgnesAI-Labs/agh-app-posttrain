import { thinkingPolicies, type ThinkingPolicy } from '../contracts/thinking-policy.js'
import { Type, type Static } from '@sinclair/typebox'
import { PlacementFields, type Placement } from '../contracts/placement.js'
import { TrainingOptions } from '../contracts/training-options.js'

const uuid = Type.String({
  pattern: '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$',
})
const text = (maxLength: number) => Type.String({ maxLength })
export const PlanInput = Type.Object(
  {
    ...PlacementFields,
    action: Type.Union(['start', 'update', 'refresh', 'confirm'].map((value) => Type.Literal(value))),
    expectedRevision: Type.Optional(Type.Integer({ minimum: 1 })),
    goal: Type.Optional(text(1024)),
    successCriteria: Type.Optional(text(1024)),
    trainingObjective: Type.Optional(text(128)),
    updateMethod: Type.Optional(text(128)),
    method: Type.Optional(text(128)),
    resourcePreference: Type.Optional(text(512)),
    budget: Type.Optional(text(128)),
    constraints: Type.Optional(text(1024)),
    projectId: Type.Optional(Type.Union([uuid, Type.Null()])),
    modelId: Type.Optional(Type.Union([uuid, Type.Null()])),
    datasetId: Type.Optional(Type.Union([uuid, Type.Null()])),
    modelPage: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    datasetPage: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
    confirmation: Type.Optional(text(512)),
    recipeId: Type.Optional(
      Type.Union([
        Type.String({ minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9_.@/-]+$' }),
        Type.Null(),
      ]),
    ),
    recipeSourceId: Type.Optional(
      Type.Union([
        Type.String({ minLength: 1, maxLength: 128, pattern: '^[a-zA-Z0-9_.@/-]+$' }),
        Type.Null(),
      ]),
    ),
    thinkingPolicy: Type.Optional(Type.Union(thinkingPolicies.map((policy) => Type.Literal(policy)))),
    trainingOptions: Type.Optional(TrainingOptions),
  },
  { additionalProperties: false },
)
export type PlanInput = Static<typeof PlanInput>
export interface Candidate {
  id: string
  name: string
  role?: string
  ready_at?: string | null
  samples?: number
  state?: string
  can_train?: boolean
  format?: string
}
export interface Check {
  id: string
  label: string
  state: 'pending' | 'active' | 'done' | 'error'
  description: string
  checkedAt?: string
  failure?: { query: string; code: string; status?: number }
}
export interface Plan extends Placement {
  id: string
  revision: number
  operation: string
  updatedAt: string
  phase: 'checking' | 'waiting-input' | 'draft-ready' | 'confirmed-draft' | 'blocked'
  request: {
    trainingObjective?: string
    updateMethod?: string
    goal: string
    successCriteria: string
    method: string
    resourcePreference: string
    budget: string
    constraints: string
  }
  projectId: string | null
  modelId: string | null
  datasetId: string | null
  modelPage: number
  datasetPage: number
  projects: Candidate[]
  models: Candidate[]
  datasets: Candidate[]
  pages: {
    projects: { next: null; truncated: boolean }
    models: { next: number | null; truncated: boolean }
    datasets: { next: number | null; truncated: boolean }
  }
  checks: Check[]
  missing: string[]
  blockers: string[]
  capacity: {
    purpose: 'eval_run'
    cpuTotal: number | null
    gpuTotal: number | null
    gpuAvailability: string
    observedAt: string
  } | null
  confirmation: { text: string; at: string } | null
  executionAuthorized: false
  executionReady: boolean
  resources: 'not-requested'
  thinkingPolicy?: ThinkingPolicy
  recipeId?: string | null
  recipeSourceId?: string | null
  trainingOptions?: Record<string, string | number | boolean>
  ui: { id: string; revision: number } | null
  workbench: 'not-published' | 'ready' | 'unavailable'
}
export const PENDING = [
  {
    id: 'training',
    capability: '上传、训练参数、训练/取消',
    status: '已接入；需原生审批',
    owner: 'AGH 插件／科研',
    source: '训练输入与配方目录',
    need: '参数由平台配方决定；每次执行重新校验权限和版本',
  },
  {
    id: 'resources',
    capability: '训练选卡与卡时参考报价',
    status: '已接入目录校验；硬预算与结算未接入',
    owner: '运维',
    source: '项目训练资源目录',
    need: '选卡使用结构化字段与真实目录；价格不是结算或硬预算，评测租约不是训练锁卡',
  },
  {
    id: 'evaluation',
    capability: '固定新模型部署、题集冻结与云端评测',
    status: '已接入；需原生审批',
    owner: 'AGH 插件',
    source: '冻结题集和评测配置',
    need: '必须取得真实部署、冻结题集模板及精确模型版本；不替换成 canary 或旧模型',
  },
  {
    id: 'deployment',
    capability: '推理部署、试聊、停止与到期观察',
    status: '已接入；需原生审批',
    owner: 'AGH 插件／科研',
    source: '项目推理规格',
    need: '无推理规格时停止；删除受理、实际停止与费用结算分别核对',
  },
  {
    id: 'rsi',
    capability: 'RSI 自动多轮实验',
    status: '平台已有，尚未集成',
    owner: 'AGH 插件',
    source: '插件能力目录',
    need: '本次不自动开启多轮科研或消耗额外资源',
  },
] as const
export const CHECKS = [
  ['identity', '连接项目平台'],
  ['catalog', '查询项目权限与基础模型'],
  ['project', '查询训练输入、数据与配方'],
  ['validate', '校验版本与训练资格'],
  ['requirements', '补全目标与验收条件'],
  ['confirm', '确认规划草案'],
] as const
