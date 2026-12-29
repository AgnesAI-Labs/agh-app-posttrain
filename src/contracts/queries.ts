import { IntegrationError } from '../adapters/public-api.js'
export const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new IntegrationError('INVALID_ARGUMENTS')
  return value as Record<string, unknown>
}
export function argumentsFor<const K extends string>(value: unknown, names: readonly K[]) {
  const args = object(value ?? {})
  if (Object.keys(args).some((key) => !names.some((name) => name === key)))
    throw new IntegrationError('INVALID_ARGUMENTS')
  for (const key of names) {
    const item = args[key]
    if (key === 'page') {
      if (item !== undefined && (!Number.isInteger(item) || Number(item) < 1 || Number(item) > 100000))
        throw new IntegrationError('INVALID_ARGUMENTS')
    } else if (typeof item !== 'string' || !UUID.test(item)) throw new IntegrationError('INVALID_ARGUMENTS')
  }
  return args as Record<Exclude<K, 'page'>, string> & { page?: number }
}
/** Only contract fields are projected; provider bodies/errors never pass through wholesale. */
export function pick(value: unknown, fields: string[]) {
  const data = object(value)
  return Object.fromEntries(
    fields
      .filter((key) => key in data)
      .map((key) => {
        const item = data[key]
        const scalar =
          item === null ||
          typeof item === 'boolean' ||
          (typeof item === 'number' && Number.isFinite(item)) ||
          (typeof item === 'string' && item.length <= 2048)
        const names =
          key === 'gpuNames' &&
          Array.isArray(item) &&
          item.length <= 128 &&
          item.every((name) => typeof name === 'string' && name.length <= 256)
        if (!scalar && !names) throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
        return [key, item]
      }),
  )
}
export function page(
  value: unknown,
  fields: string[],
  paginated = true,
  extra?: (item: Record<string, unknown>) => Record<string, unknown>,
) {
  const data = object(value)
  if (!Array.isArray(data.items) || data.items.length > 500)
    throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
  if (
    paginated &&
    data.next_page !== null &&
    (!Number.isInteger(data.next_page) || Number(data.next_page) < 1)
  )
    throw new IntegrationError('UPSTREAM_CONTRACT_MISMATCH')
  return {
    items: data.items.map((item) =>
      extra ? { ...pick(item, fields), ...extra(object(item)) } : pick(item, fields),
    ),
    ...(paginated ? { next_page: data.next_page } : {}),
  }
}
