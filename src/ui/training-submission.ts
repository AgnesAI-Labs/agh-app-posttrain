import { Spinner } from './loading.js'
import { createElement as h, useEffect, useState } from 'react'
import type { Row } from './visual-model.js'
export type SubmissionPhase = 'checking' | 'preparing' | 'approval' | 'submitting' | 'handoff'
export type SubmissionState = {
  phase: SubmissionPhase
  active: boolean
  paused?: boolean
  retryingRecipe?: boolean
  recipeUnavailable?: boolean
  unavailable?: boolean
  reason?: string
  outcome?: 'accepted' | 'blocked' | 'stopped' | 'uncertain'
}
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value
/** Refuse an unexpectedly prepared draft before asking the Host to authorize its frozen request. */
export function assertPreparedTraining(result: Row, input: Row, planId: string) {
  if (
    result.kind !== 'training' ||
    result.phase !== 'prepared' ||
    !result.id ||
    !result.digest ||
    !result.spec ||
    !planId
  )
    throw Error('TRAINING_PREPARATION_NOT_CONFIRMED')
  const spec = result.spec
  if (
    spec.planId !== planId ||
    ['projectId', 'modelId', 'datasetId'].some(
      (key) => String(spec[key]).toLowerCase() !== String(input[key]).toLowerCase(),
    ) ||
    [
      'site',
      'gpuModel',
      'gpuCount',
      'preferredGpuModels',
      'recipeId',
      'trainingObjective',
      'updateMethod',
    ].some((key) => JSON.stringify(spec[key]) !== JSON.stringify(input[key])) ||
    ['goal', 'successCriteria'].some(
      (key) => String(spec[key] ?? '').trim() !== String(input[key] ?? '').trim(),
    ) ||
    JSON.stringify(canonical(spec.trainingOptions ?? {})) !==
      JSON.stringify(canonical(input.trainingOptions ?? {}))
  )
    throw Error('TRAINING_CONFIGURATION_CHANGED')
}
/** A fresh revision is usable only when it still represents the exact clicked business configuration. */
export function assertTrainingDraft(plan: Row, input: Row) {
  const args = plan.args
  if (!plan.id || !Number.isSafeInteger(plan.revision) || !args) throw Error('TRAINING_CONFIGURATION_CHANGED')
  if (
    ['projectId', 'modelId', 'datasetId'].some(
      (key) => String(args[key] ?? '').toLowerCase() !== String(input[key] ?? '').toLowerCase(),
    ) ||
    [
      'site',
      'gpuModel',
      'gpuCount',
      'preferredGpuModels',
      'recipeId',
      'recipeSourceId',
      'trainingObjective',
      'updateMethod',
      'method',
      'goal',
      'successCriteria',
      'resourcePreference',
      'budget',
      'constraints',
    ].some(
      (key) => input[key] !== undefined && String(args[key] ?? '').trim() !== String(input[key] ?? '').trim(),
    ) ||
    JSON.stringify(canonical(args.trainingOptions ?? {})) !==
      JSON.stringify(canonical(input.trainingOptions ?? {}))
  )
    throw Error('TRAINING_CONFIGURATION_CHANGED')
}
export const submissionTitles: Record<SubmissionPhase, string> = {
  checking: '正在校验训练配置…',
  preparing: '正在准备训练请求…',
  approval: '等待原生审批…',
  submitting: '正在提交训练任务…',
  handoff: '正在启动 Agent 协助…',
}
export function SubmissionProgress({ state, t }: { state: SubmissionState; t: (text: string) => string }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!state.active || state.paused || state.phase !== 'checking') return
    const timer = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(timer)
  }, [state.phase, state.active, state.paused])
  const title = state.paused
    ? '正在恢复工作台连接…'
    : state.outcome === 'accepted'
      ? '平台已受理训练任务'
      : state.outcome === 'uncertain'
        ? '提交结果待核对'
        : state.outcome === 'stopped'
          ? '已停止后续准备'
          : state.outcome === 'blocked'
            ? '本次训练尚未提交'
            : submissionTitles[state.phase]
  const description = state.paused
    ? '输入已保留；连接恢复后继续当前准备，不会重新提交已派发的操作。'
    : state.retryingRecipe
      ? '平台正在检查训练环境，正在自动重试读取配方…'
      : state.recipeUnavailable
        ? '训练配方暂不可用，输入已保留。稍后点击“重试提交”即可继续。'
        : state.outcome === 'accepted'
          ? '受理不代表训练完成，可在任务详情查看实际进度。'
          : state.outcome === 'uncertain'
            ? '请核对原请求；不要重复提交训练任务。'
            : state.outcome === 'stopped'
              ? '当前请求的结果仍以原操作记录为准，不会自动继续后续步骤。'
              : state.outcome === 'blocked'
                ? state.unavailable
                  ? '校验所需数据读取失败，输入已保留；请重试或检查连接与权限。'
                  : '请查看原因并修改配置，输入已保留。'
                : state.phase === 'checking'
                  ? slow
                    ? '仍在等待平台校验数据，完成后会自动准备请求，无需再次提交。'
                    : '正在检查模型、数据、配方和项目权限。'
                  : state.phase === 'preparing'
                    ? '正在固定本次配置，完成后会直接打开原生审批。'
                    : state.phase === 'approval'
                      ? '请在 AGH 审批窗口中核对并允许本次训练。'
                      : state.phase === 'handoff'
                        ? '训练已受理，正在为本任务启动独立协助会话。'
                        : '正在等待平台返回受理回执，请勿重复操作。'
  const steps = [
      ['checking', '校验配置'],
      ['preparing', '准备请求'],
      ['approval', '原生审批'],
      ['submitting', '提交任务'],
    ],
    index =
      state.outcome === 'accepted' || state.phase === 'handoff'
        ? steps.length
        : steps.findIndex(([phase]) => phase === state.phase)
  return h(
    'section',
    {
      className: `pt-submit-progress${state.outcome ? ' is-' + state.outcome : ''}`,
      role: 'status',
      'aria-live': 'polite',
      'aria-busy': state.active,
      'aria-label': t('训练提交进度'),
    },
    h(
      'div',
      { className: 'pt-submit-progress-title' },
      state.active && !state.paused && state.phase !== 'approval' ? h(Spinner) : null,
      h('strong', null, t(title)),
    ),
    h('p', null, t(description)),
    state.reason ? h('p', { className: 'pt-submit-reason' }, t(state.reason)) : null,
    h(
      'ol',
      { 'aria-label': t('提交步骤') },
      ...steps.map(([phase, label], i) =>
        h(
          'li',
          {
            key: phase,
            className: i < index ? 'is-done' : i === index ? 'is-current' : '',
            'aria-current': i === index ? 'step' : undefined,
          },
          h('span', { 'aria-hidden': true }, i < index ? '✓' : String(i + 1)),
          t(label),
        ),
      ),
    ),
  )
}
