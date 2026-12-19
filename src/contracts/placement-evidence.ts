const scalar = (v: unknown) =>
  v === null ||
  typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v)) ||
  typeof v === 'string'
const pick = (v: unknown, keys: string[]) =>
  Object.fromEntries(
    keys
      .filter((k) => v && typeof v === 'object' && k in v && scalar((v as Record<string, unknown>)[k]))
      .map((k) => [
        k,
        typeof (v as Record<string, unknown>)[k] === 'string'
          ? String((v as Record<string, unknown>)[k]).slice(0, 256)
          : (v as Record<string, unknown>)[k],
      ]),
  )
export const priceQuote = (v: unknown) =>
  v == null
    ? null
    : pick(v, ['site', 'gpuModel', 'currency', 'perGpuHour', 'gpuCount', 'perHour', 'updatedAt'])
export function placementEvidence(v: Record<string, unknown>) {
  return {
    ...pick(v, ['site', 'gpuModel', 'gpuCount']),
    ...(v.gpuIds !== undefined
      ? {
          gpuIds: Array.isArray(v.gpuIds)
            ? v.gpuIds
                .filter((v: unknown) => typeof v === 'string')
                .slice(0, 128)
                .map((v: string) => v.slice(0, 256))
            : [],
        }
      : {}),
    ...(v.price !== undefined ? { price: priceQuote(v.price) } : {}),
  }
}
