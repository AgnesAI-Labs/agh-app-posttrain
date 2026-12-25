import type { StructureSnapshot as Model } from '../../../queries/visual-training.js'
type Binding = NonNullable<NonNullable<Model['adapter']>['bindings']>[number]
export function decoder(snapshot: Model, frozen = false) {
  const a = snapshot.base_architecture
  if (snapshot.structure_status !== 'ready' || !a?.num_hidden_layers || !a.hidden_size) return
  const b = snapshot.adapter
  const method = snapshot.training?.update_method ?? (frozen ? 'freeze' : (b?.method ?? ''))
  const adapter = method === 'lora' || method === 'qlora'
  const byLayer = new Map<number, Set<string>>()
  const details = new Map<number, Map<string, Binding>>()
  const frozenLayers = new Set<number>(),
    trainableLayers = new Set<number>()
  if (
    method === 'freeze' &&
    b?.binding_source !== 'config_template' &&
    b?.binding_coverage !== 'template_only'
  ) {
    for (const i of b?.frozen_layer_indices ?? []) if (i < a.num_hidden_layers) frozenLayers.add(i + 1)
    for (const i of new Set(b?.trainable_layer_indices ?? []))
      if (i < a.num_hidden_layers && !frozenLayers.delete(i + 1)) trainableLayers.add(i + 1)
  }
  const explicit =
    ['complete', 'partial'].includes(b?.binding_coverage ?? '') &&
    ['adapter_file', 'training_manifest'].includes(b?.binding_source ?? '')
  if (adapter && explicit)
    for (const binding of b?.bindings ?? []) {
      const path = /(?:^|\.)(?:layers|blocks|h)\.(\d+)\.(.+)$/.exec(binding.module)
      if (binding.attached_during_training === false) continue
      const indices = binding.layer_indices ?? (path ? [Number(path[1])] : [])
      for (const i of indices) {
        if (i >= a.num_hidden_layers || i < 0 || (path && i !== Number(path[1]))) continue
        const layer = i + 1,
          key = path?.[2] ?? binding.module
        const modules = byLayer.get(layer) ?? new Set<string>()
        const rows = details.get(layer) ?? new Map<string, Binding>()
        modules.add(key)
        rows.set(key, binding)
        details.set(layer, rows)
        byLayer.set(layer, modules)
      }
    }
  return {
    layers: a.num_hidden_layers,
    width: a.hidden_size,
    heads: a.num_attention_heads,
    method,
    adapter,
    byLayer,
    details,
    trainableLayers,
    frozenLayers,
    boundCount: [...byLayer.values()].reduce((sum, g) => sum + g.size, 0),
    targets: b?.target_modules ?? [],
    rank: b?.rank,
    meta: b,
    type: a.model_type,
    snapshot,
    caps: snapshot.capabilities,
  }
}
export type Profile = NonNullable<ReturnType<typeof decoder>>
export const fmt = (n?: number | null) =>
  n?.toLocaleString('en-US', Number.isInteger(n) ? undefined : { maximumSignificantDigits: 7 }) ?? '—'
export const layerNo = (n: number) => String(n).padStart(2, '0')
