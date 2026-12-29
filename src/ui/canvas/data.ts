import { isThinkingPolicy, thinkingPolicyLabels } from '../../contracts/thinking-policy.js'
import type { Copy } from '../messages.js'
import { assetOptions, cached, trainingInputs, trainingSelection, type Row } from '../visual-model.js'
import { recipeDefaults } from '../training-recipe.js'
import type { observedProgress } from '../task-center-model.js'
export type Draft = {
  state: Row
  args: Row
  disabled: boolean
  edit: (i: number) => void
  list: () => void
  reset: () => void
}
export type Job = {
  scope: Row
  trace?: import('../training-streams.js').Trace
  snapshot?: import('../training-streams.js').Snapshot
  readQuery: (name: string, args: Row) => Promise<Row>
  row: Row
  config: Row
  phase: string
  progress: ReturnType<typeof observedProgress>
  trainer: Row
  observation: Row
  terminal: boolean
  stale: boolean
  resultVersion?: string
  tab: string
  changeTab: (tab: string) => void
  content: React.ReactNode
  title: string
  busy: boolean
  onAction: (flow: string, args?: Row) => void
  onNew: () => void
  onEvaluate: () => void
}
const text = (s: unknown) => (typeof s === 'string' ? s : '')
export const numeric = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
export function describe(draft: Draft | undefined, job: Job | undefined, t: Copy) {
  const cfg = draft?.args ?? job?.config ?? {},
    row = job?.row ?? {},
    state = draft?.state ?? {}
  const observed = job?.observation
  const selection = trainingSelection(state, cfg)
  const inputs = draft && trainingInputs(state, cfg)
  const incompatible = inputs && cfg.modelId && !inputs.models?.some((id) => id === cfg.modelId)
  const modelId = incompatible ? undefined : cfg.modelId || row.inputModelId || observed?.model_version_id
  const dataId = cfg.datasetId || row.datasetVersionId || text(observed?.dataset_version_id)
  const base =
    draft && modelId
      ? assetOptions('modelId', state, cfg, t, 'base').find((o) => o.value === modelId)
      : undefined
  const model = incompatible
    ? undefined
    : cfg.modelName ||
      row.model_name ||
      row.modelName ||
      row.name ||
      base?.label ||
      (draft && modelId
        ? assetOptions('modelId', state, cfg, t, 'project').find((o) => o.value === modelId)?.label
        : undefined) ||
      modelId?.slice(0, 8)
  const data =
    draft && dataId
      ? cached(state, 'list_datasets', cfg.projectId)?.items?.find((r) => r.id === dataId)
      : undefined
  const dataset = cfg.datasetName || row.datasetName || row.dataset_name || data?.name || dataId?.slice(0, 8)
  const recipe = cfg.recipeId || observed?.recipe_id || row.recipeId || row.recipe_id
  const axes = recipe?.toLowerCase().split(/[-_]/) ?? []
  const objective = (
    observed?.trainingObjective ||
    selection.trainingObjective ||
    row.trainingObjective ||
    job?.trace?.pipeline?.split('-')[0] ||
    axes.find((x) => ['sft', 'dpo', 'grpo', 'cpt'].includes(x)) ||
    ''
  ).toLowerCase()
  const method = (
    observed?.updateMethod ||
    selection.updateMethod ||
    row.updateMethod ||
    axes.find((x) => ['lora', 'qlora', 'full', 'freeze'].includes(x)) ||
    ''
  ).toLowerCase()
  const policy = draft ? cfg.thinkingPolicy : observed?.thinkingPolicy
  const parameters = {
    ...(isThinkingPolicy(policy) ? { [t('思考策略')]: t(thinkingPolicyLabels[policy]) } : {}),
    ...recipeDefaults(selection.recipe),
    ...cfg.trainingOptions,
    ...(observed?.observedOptions as Row | undefined),
    ...job?.trainer.effective_options,
  }
  const gpu = [
    text(observed?.gpuModel) || text(cfg.gpuModel) || (cfg.gpuCount ? 'GPU' : ''),
    observed?.gpuCount || cfg.gpuCount ? '× ' + (observed?.gpuCount ?? cfg.gpuCount) : '',
  ]
    .filter(Boolean)
    .join(' ')
  const samples = numeric(data?.samples ?? row.samples)
  return {
    modelId,
    model,
    base: !!base,
    dataId,
    dataset,
    format: data?.format ?? row.format,
    recipe,
    objective,
    method,
    gpu,
    site: text(observed?.site) || text(cfg.site),
    parameters,
    samples,
    rank: numeric(parameters.lora_rank),
    batch: numeric(parameters.per_device_train_batch_size),
    accumulation: numeric(parameters.gradient_accumulation_steps),
  }
}
