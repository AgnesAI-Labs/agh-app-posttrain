import type { Row } from './visual-model.js'
export function operationMessage(tool: string, result: Row) {
  const value = result?.structured ?? result ?? {}
  if (result?.isError) return '操作未完成，请查看返回原因。'
  if (tool === 'posttrain_plan')
    return value.phase === 'blocked'
      ? '训练配置校验未通过，请查看校验结果。'
      : value.phase === 'waiting-input'
        ? '训练配置尚未补全，请查看缺少的内容。'
        : value.phase === 'draft-ready'
          ? '训练配置校验通过，请确认训练配置。'
          : value.phase === 'confirmed-draft'
            ? '训练配置已确认，可以准备训练请求。'
            : '已收到校验回执，正在核对结果。'
  if (value.phase === 'unknown') return '提交结果待核对；请保留原请求，不要重复创建任务。'
  if (['failed', 'rejected', 'blocked'].includes(value.phase ?? '') || value.lastError)
    return '操作未完成，请查看错误码与诊断详情。'
  if (value.operation === 'model-release' && value.phase === 'retired') return '模型已退役'
  if (value.phase === 'prepared') return '请求已准备，尚未提交。请确认本次操作。'
  return ['ready', 'succeeded', 'completed'].includes(value.phase ?? '')
    ? '操作已完成，请查看结果并继续下一步。'
    : ['accepted', 'queued', 'running', 'starting', 'deleting', 'uploading', 'verifying'].includes(
          value.phase ?? '',
        )
      ? '平台已受理，请查看任务进度；受理不代表完成。'
      : '操作结果已返回，请在任务列表中查看对应记录。'
}
export function trainingReview(state: Row, w: Row) {
  if (w.tool !== 'posttrain_plan') return null
  const result = w.lastResult?.structured ?? w.lastResult
  if (!result || result.revision === undefined || !Number.isSafeInteger(result.revision)) return null
  const matching =
    !w.dirty &&
    result.revision === w.planRevision &&
    state.plan?.revision === result.revision &&
    state.plan?.phase === result.phase
  const syncing = !w.dirty && (!state.plan || state.plan.revision < result.revision)
  const phase = w.dirty ? 'changed' : syncing ? 'syncing' : !matching ? 'stale' : result.phase
  return {
    phase,
    unavailable:
      phase === 'blocked' &&
      (result.checks ?? []).some(
        (check: Row) =>
          ['identity', 'catalog', 'project'].includes(check.id ?? '') && check.state === 'error',
      ),
    blockers: (result.blockers ?? []).filter((v: unknown) => typeof v === 'string'),
    missing: (result.missing ?? []).filter((v: unknown) => typeof v === 'string'),
    checks: (result.checks ?? []).filter((v: Row) =>
      ['identity', 'catalog', 'project', 'validate'].includes(v.id ?? ''),
    ),
    canConfirm:
      matching &&
      !result.blockers?.length &&
      !result.missing?.length &&
      ['draft-ready', 'confirmed-draft'].includes(result.phase ?? ''),
  }
}
