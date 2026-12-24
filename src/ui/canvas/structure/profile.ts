import type { Responses } from '../../../api/wire.js'
import type { AdapterExtra, StructureExtra } from '../../../queries/weights.js'
type Model = Responses['read_model_structure'] & StructureExtra
export function decoder(snapshot: Model, frozen = false) {
  const a = snapshot.base_architecture
  if (snapshot.structure_status !== 'ready' || !a?.num_hidden_layers || !a.hidden_size) return
  const b = snapshot.adapter as (NonNullable<Model['adapter']> & AdapterExtra) | null | undefined
  const method = snapshot.training?.update_method ?? (frozen ? 'freeze' : (b?.method ?? ''))
  const adapter = method === 'lora' || method === 'qlora'
  const byLayer = new Map<number, Set<string>>()
  const explicit =
    ['complete', 'partial'].includes(b?.binding_coverage ?? '') &&
    ['adapter_file', 'training_manifest'].includes(b?.binding_source ?? '')
  if (adapter && explicit)
    for (const binding of b?.bindings ?? []) {
      const path = /(?:^|\.)(?:layers|blocks|h)\.(\d+)\.(.+)$/.exec(binding.module)
      if (!path) continue
      const layer = Number(path[1]) + 1
      if (layer > a.num_hidden_layers) continue
      const modules = byLayer.get(layer) ?? new Set<string>()
      modules.add(path[2])
      byLayer.set(layer, modules)
    }
  return {
    layers: a.num_hidden_layers,
    width: a.hidden_size,
    heads: a.num_attention_heads,
    method,
    adapter,
    byLayer,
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
