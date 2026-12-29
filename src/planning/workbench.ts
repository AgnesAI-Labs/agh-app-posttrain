import type { OperationContext as ToolContext } from '../operations/context.js'
import type { UiSurface } from '@agnes/protocol'
import type { Plan } from './contracts.js'
import { read, save } from './state.js'
import { publishWorkbench, workbenchHandle, type PresentWorkbench } from '../workbench.js'
import { stepState } from '../presentation.js'

const phases = {
  checking: '正在检查',
  'waiting-input': '等待补全',
  'draft-ready': '等待确认',
  'confirmed-draft': '规划已确认',
  blocked: '需要处理',
}
export function surfaceFor(plan: Plan, id: string, revision: number): UiSurface {
  const result = (check: Plan['checks'][number]) => {
    if (check.state === 'active') return '进行中'
    if (check.state === 'error') return '检查未通过'
    switch (check.id) {
      case 'identity':
        return '科研与运维连接正常'
      case 'catalog':
        return `${plan.projects.length} 个项目 · ${plan.models.length} 个基础模型`
      case 'project':
        return `${plan.datasets.length} 个训练数据集`
      case 'validate':
        return '所选项目、模型与数据已通过检查'
      case 'requirements':
        return '训练目标与验收条件已记录'
      case 'confirm':
        return '已记录你的规划确认'
      default:
        return '已完成'
    }
  }
  const labels: Record<string, string> = {
    identity: '连接科研与运维',
    catalog: '查询项目与模型',
    project: '查询训练数据',
    validate: '检查所选训练版本',
    requirements: '整理训练需求',
    confirm: '确认训练规划',
  }
  const names = (label: string, items: Plan['projects']) =>
    `${label}：${items
      .slice(0, 10)
      .map((item) => item.name)
      .join('、')}${items.length > 10 ? '…' : ''}`
  const selection = [
    names(
      '项目',
      plan.projects.filter((item) => item.id === plan.projectId),
    ),
    names(
      '模型',
      plan.models.filter((item) => item.id === plan.modelId),
    ),
    names(
      '训练数据',
      plan.datasets.filter((item) => item.id === plan.datasetId),
    ),
  ]
  const detail = (check: Plan['checks'][number]) =>
    check.state !== 'done'
      ? ''
      : check.id === 'catalog'
        ? [names('项目', plan.projects), names('基础模型', plan.models)].join('\n')
        : check.id === 'project'
          ? names('训练数据', plan.datasets)
          : check.id === 'validate'
            ? selection.join('\n')
            : check.id === 'requirements'
              ? `目标：${plan.request.goal}\n验收条件：${plan.request.successCriteria}${plan.recipeId ? `\n训练配方：${plan.recipeId}` : ''}${plan.thinkingPolicy ? `\n思考策略：${plan.thinkingPolicy}` : ''}${Object.keys(plan.trainingOptions ?? {}).length ? `\n训练参数：${JSON.stringify(plan.trainingOptions)}` : ''}`
              : check.id === 'confirm'
                ? (plan.confirmation?.text ?? '')
                : ''
  const steps = plan.checks
    .filter((check) => check.state !== 'pending')
    .map((check) => ({
      id: check.id,
      label: labels[check.id] ?? check.label,
      state: check.state,
      status: stepState(check.state),
      ...(check.state !== 'active' ? { description: result(check) } : {}),
      ...(detail(check) ? { details: detail(check) } : {}),
      ...(check.checkedAt ? { checkedAt: check.checkedAt } : {}),
    }))
  return {
    id,
    revision,
    title: '训练规划',
    summary: phases[plan.phase],
    placement: { inline: false, workbench: true, preferred: 'workbench' },
    actions: [],
    components: [
      { id: 'state', kind: 'status', dataKey: 'state' },
      ...(steps.length ? [{ id: 'steps', kind: 'steps' as const, dataKey: 'steps' }] : []),
    ],
    data: { state: phases[plan.phase], steps },
  }
}

export async function publish(
  context: ToolContext,
  plan: Plan,
  present: PresentWorkbench = publishWorkbench,
) {
  context.signal.throwIfAborted()
  if (read(context)?.operation !== plan.operation) throw new Error('POSTTRAIN_OPERATION_SUPERSEDED')
  plan.workbench = (await present(context, { plan })) ? 'ready' : 'unavailable'
  const handle = workbenchHandle(context)
  if (plan.workbench === 'ready' && handle) plan.ui = handle
  // The UI projection never changes checked business facts.
  save(context, plan)
}
