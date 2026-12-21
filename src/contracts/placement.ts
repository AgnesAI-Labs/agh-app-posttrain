import { Type } from '@sinclair/typebox'
export const PlacementFields = {
  site: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  gpuModel: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  gpuCount: Type.Optional(Type.Integer({ minimum: 1, maximum: 64 })),
  preferredGpuModels: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
      minItems: 1,
      maxItems: 8,
      uniqueItems: true,
    }),
  ),
}
export interface Placement {
  site?: string
  gpuModel?: string
  gpuCount?: number
  preferredGpuModels?: string[]
}
export const hasPlacement = (p: Placement) =>
  p.site !== undefined ||
  p.gpuModel !== undefined ||
  p.gpuCount !== undefined ||
  p.preferredGpuModels !== undefined
export function placementBody<T extends Placement>(p: T) {
  return {
    ...(p.site !== undefined ? { site: p.site } : {}),
    ...(p.gpuModel !== undefined ? { gpu_model: p.gpuModel } : {}),
    ...(p.gpuCount !== undefined ? { gpu_count: p.gpuCount as NonNullable<T['gpuCount']> } : {}),
    ...(p.preferredGpuModels !== undefined ? { preferred_gpu_models: p.preferredGpuModels } : {}),
  }
}
const model = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/^nvidia\s+/, '')
export function validatePlacement(p: Placement, rows: Record<string, unknown>[], deployment = false) {
  if (p.gpuModel && p.preferredGpuModels?.length) throw Error('GPU_MODEL_SELECTORS_CONFLICT')
  if (deployment && p.gpuCount === 0 && (p.gpuModel || p.preferredGpuModels?.length))
    throw Error('invalid_gpu_model')
  const eligible = rows.filter(
    (r) =>
      (!p.site || r.site === p.site) &&
      (p.gpuCount === undefined || r.gpuCount === p.gpuCount) &&
      (!p.gpuModel || model(r.gpuModel) === model(p.gpuModel)),
  )
  if (!eligible.length) throw Error('COMPUTE_SELECTION_UNAVAILABLE')
  if (p.preferredGpuModels?.some((v) => !eligible.some((r) => model(r.gpuModel) === model(v))))
    throw Error('GPU_MODEL_PREFERENCE_UNAVAILABLE')
}
