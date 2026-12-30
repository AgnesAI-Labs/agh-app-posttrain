import type { Row } from './visual-model.js'
export const thinkingConflictHint =
  '题集的换行停止符会截断思考。请关闭深度思考，或重新冻结停止序列为空的题集。'
export function operationMessage(tool: string, result: Row) {
  const value = result?.structured ?? result ?? {}
  if (
    value.lastError === 'thinking_stop_sequence_conflict' ||
    value.code === 'thinking_stop_sequence_conflict'
  )
    return thinkingConflictHint
  if (
    value.lastError === 'thinking_policy_unsupported_for_recipe' ||
    value.code === 'thinking_policy_unsupported_for_recipe'
  )
    return 'CPT 配方仅允许继承基座模型的思考策略。'
  if (value.operation === 'freeze-benchmark' && !result.isError) {
    if (value.phase === 'unknown') return '题集创建结果待核对，请勿重复提交。'
    if (['rejected', 'failed', 'blocked'].includes(value.phase ?? ''))
      return '题集创建失败，请检查文件和评分规则后重试。'
    if (value.remoteId && ['ready', 'succeeded'].includes(value.phase ?? '')) return '评测题集已创建。'
    if (value.phase === 'prepared') return '正在准备题集审批…'
  }
  if (value.operation === 'model-release') {
    if (value.phase === 'unknown') return '退役结果待核对，请勿重复提交。'
    if (!result?.isError && value.phase === 'retired') return '模型已退役'
    if (result?.isError || value.lastError || ['failed', 'rejected', 'blocked'].includes(value.phase ?? '')) {
      const reason = value.observation?.reason
      const code =
        (typeof reason === 'object' ? reason?.code : undefined) ?? value.lastError ?? value.code ?? ''
      if (code === 'not_found' || code === 'model_not_found')
        return '退役失败，当前项目未找到该模型版本。请刷新列表并核对所属项目。'
      if (code === 'model_in_use') return '退役失败，该版本仍被占用。请先检查关联服务和任务。'
      if (code === 'model_not_releasable') return '退役失败，平台不允许退役该版本。'
      if (['forbidden', 'insufficient_scope', 'PROJECT_ADMIN_PERMISSION_REQUIRED'].includes(code))
        return '退役失败，请核对项目管理员权限和令牌的写入范围。'
      return '退役失败，平台未确认退役。请刷新模型列表后重试。'
    }
  }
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
