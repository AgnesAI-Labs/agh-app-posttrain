import { object } from './queries.js'

type Recipe = Record<string, unknown>
function list(value: unknown) {
  if (!Array.isArray(value) || value.length > 500) throw Error('UPSTREAM_CONTRACT_MISMATCH')
  return value.map(object)
}

function denied(row: Recipe) {
  return (
    (row.available !== undefined && row.available !== true) ||
    (row.status != null && row.status !== 'available') ||
    row.policyMode === 'disabled_all' ||
    !!row.unavailableReason ||
    row.reason === 'recipe_disabled_by_policy'
  )
}

// The platform resolves internal_only for the caller. Legacy items are the allowed list.
export function recipeCatalog(data: Recipe) {
  const unified = data.recipes != null
  const items = list(unified ? (data.items ?? []) : data.items)
  const unavailable = list(data.unavailable ?? [])
  const entries = unified ? list(data.recipes) : [...items, ...unavailable]
  if (entries.length > 500) throw Error('UPSTREAM_CONTRACT_MISMATCH')
  const details = new Map(items.map((row) => [row.recipeId, row]))
  const blocked = new Set(
    [...unavailable, ...items.filter(denied), ...entries.filter(denied)].map((row) => row.recipeId),
  )
  const seen = new Set<string>()
  const result: (Recipe & { recipeId: string; available: boolean })[] = []
  for (const row of entries) {
    const id = row.recipeId
    if (typeof id !== 'string' || !id) throw Error('UPSTREAM_CONTRACT_MISMATCH')
    if (seen.has(id)) continue
    seen.add(id)
    const available =
      !blocked.has(id) && (row.available === true || row.status === 'available' || details.has(id))
    result.push({ ...details.get(id), ...row, recipeId: id, available })
  }
  return result
}
