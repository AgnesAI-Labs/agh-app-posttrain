import type { Row } from './visual-model.js'
import type { Copy } from './messages.js'

/** Share the same disambiguation pool across the training list and deployment picker. */
export function modelShortId(id: string, state: Row, projectId?: string) {
  const ids = new Set<string>(
    [
      id,
      ...[...(state.refs?.training ?? []), ...(state.trainingOutputs ?? [])]
        .filter((r: Row) => r.projectId === projectId)
        .map((r: Row) => r.outputModelId),
      ...(state.catalogs ?? [])
        .filter(
          (c: Row) =>
            (c.query === 'list_project_models' && c.args?.projectId === projectId) ||
            c.query === 'list_base_models',
        )
        .flatMap((c: Row) => ((c.value as Row | undefined)?.items ?? []).map((r: Row) => r.id)),
    ].filter((v): v is string => typeof v === 'string' && !!v),
  )
  let length = Math.min(8, id.length)
  while (
    length < id.length &&
    [...ids].some((other) => other !== id && other.slice(0, length) === id.slice(0, length))
  )
    length++
  return id.slice(0, length)
}
export function trainingOutputId(row: Row) {
  return row.kind === 'training' &&
    ['succeeded', 'completed'].includes(row.phase ?? '') &&
    typeof row.outputModelId === 'string'
    ? row.outputModelId
    : undefined
}

/** Catalog identity is immutable. Names and chronology never establish training provenance. */
export function deploymentModels(state: Row, projectId: string | undefined) {
  const catalogs = state.catalogs ?? []
  const project = projectId
    ? (catalogs.find((c: Row) => c.query === 'list_project_models' && c.args?.projectId === projectId)?.value
        ?.items ?? [])
    : []
  const bases =
    catalogs.find((c: Row) => c.query === 'list_base_models' && c.args?.availability === 'deployable')?.value
      ?.items ?? []
  const rows = [
    ...new Map<string, Row & { id: string }>(
      [...bases, ...project]
        .filter((r: Row): r is Row & { id: string } => typeof r.id === 'string' && !!r.id)
        .map((r) => [r.id, r]),
    ).values(),
  ]
  return rows
    .map((row) => {
      const training = [...(state.refs?.training ?? []), ...(state.trainingOutputs ?? [])].find(
        (r: Row) =>
          r.projectId === projectId &&
          r.kind === 'training' &&
          ['succeeded', 'completed'].includes(r.phase ?? '') &&
          r.outputModelId === row.id,
      )
      return {
        id: row.id,
        name: row.name,
        ready_at: row.ready_at,
        shortId: modelShortId(row.id, state, projectId),
        training,
        source: training
          ? training.origin === 'platform'
            ? '平台训练产物'
            : '本工作台训练产物'
          : bases.some((r: Row) => r.id === row.id)
            ? '平台基础模型'
            : '项目模型版本',
        readyTime:
          typeof row.ready_at === 'string' && Number.isFinite(Date.parse(row.ready_at))
            ? Date.parse(row.ready_at)
            : null,
      }
    })
    .sort((a, b) => (b.readyTime ?? -Infinity) - (a.readyTime ?? -Infinity) || a.id.localeCompare(b.id))
}
export function modelReadyTime(row: Row, t: Copy) {
  if (row.ready_at === null) return t('尚未就绪')
  if (row.readyTime == null) return t('就绪时间未提供')
  const date = new Date(row.readyTime),
    pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
export function deploymentModelOptions(state: Row, projectId: string | undefined, t: Copy) {
  return deploymentModels(state, projectId).map((row) => ({
    value: row.id,
    model: row,
    label: `${row.shortId} · ${modelReadyTime(row, t)} · ${t(row.source)} · ${row.name ?? row.id}`,
    disabled: row.ready_at === null,
  }))
}
