import { useLatestEvent, useReadScope } from '../effect-scope.js'
import { PendingSelect, Spinner } from '../loading.js'
import * as React from 'react'
import type { Copy } from '../messages.js'
export type { Row } from '../view-data.js'
import type { Row } from '../view-data.js'
export type Pair = { baselineJobId: string; candidateJobId: string }
export const emptyPair: Pair = { baselineJobId: '', candidateJobId: '' }
export const short = (id?: string) => id?.replace(/^bmv_p_/, '').slice(0, 8)
export const uuid = (id = '') => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
export const stamp = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
export const pairOf = (row: Row): Pair => ({
  baselineJobId: row.baselineJobId || '',
  candidateJobId: row.candidateJobId || '',
})
const idFor = (name: string, row: Row) =>
  row[
    {
      list_evaluations: 'cloudJobId',
      list_project_benchmarks: 'benchmarkVersionId',
      list_deployments: 'deploymentId',
      list_training_recipes: 'recipeId',
    }[name] ?? 'id'
  ]
export const catalogNames: Record<string, string> = {
  list_evaluations: '评测目录',
  list_project_benchmarks: '评测题集',
  list_deployments: '模型服务',
  list_training_jobs: '训练任务',
  list_project_models: '项目模型',
  list_base_models: '平台基础模型',
  list_datasets: '训练数据',
  list_training_recipes: '训练配方',
}
const initial = ['list_evaluations', 'list_project_benchmarks', 'list_deployments']
type Catalog = { items: Row[]; next?: number | null; loading?: boolean; failed?: boolean }
export function useDirectory(
  project: string,
  query: (key: string, args: Row) => Promise<Row>,
  generation: number,
  editing: boolean,
) {
  const [catalogs, set] = React.useState<Record<string, Catalog>>({})
  const requests = React.useRef<Record<string, number>>({})
  const scope = useReadScope(JSON.stringify([project, generation]))
  const load = useLatestEvent(async (key: string, more = false) => {
    if (!project) return
    const token = (requests.current[key] ?? 0) + 1
    requests.current[key] = token
    const patch = (p: Partial<Catalog>) =>
      set((prev) => ({ ...prev, [key]: { ...(prev[key] ?? { items: [] }), ...p } }))
    patch({ loading: true, failed: false })
    const offset = key === 'list_evaluations',
      page = more ? catalogs[key]?.next : offset ? 0 : 1
    try {
      const res = await query(key, {
        ...(key === 'list_base_models' ? { availability: 'prepared' } : { projectId: project }),
        ...(offset
          ? { offset: page ?? undefined, limit: 200 }
          : key === 'list_training_recipes'
            ? {}
            : { page }),
      })
      if (!scope.active || requests.current[key] !== token) return
      const next = res.nextOffset ?? res.next_page
      if (
        !Array.isArray(res.items) ||
        (next != null && (!Number.isSafeInteger(next) || next <= Number(page)))
      )
        throw Error()
      const map = new Map<string, Row>()
      for (const row of [...(more ? (catalogs[key]?.items ?? []) : []), ...res.items]) {
        const id = idFor(key, row)
        if (typeof id === 'string' && id) map.set(id, row)
      }
      patch({ items: [...map.values()], next, loading: false })
    } catch {
      if (scope.active && requests.current[key] === token) patch({ failed: true, loading: false })
    }
  })
  React.useEffect(() => {
    if (scope.active) for (const key of initial) void load(key)
  }, [scope, load])
  React.useEffect(() => {
    if (editing && scope.active)
      for (const key of Object.keys(catalogNames)) if (!initial.includes(key)) void load(key)
  }, [editing, scope, load])
  const items = (name: string) => catalogs[name]?.items ?? []
  return { catalogs, load, items }
}
export type Directory = ReturnType<typeof useDirectory>
export function DirectoryActions({
  dir,
  t,
  manager = false,
}: {
  dir: Directory
  t: Copy
  manager?: boolean
}) {
  return (
    <div className="xp-actions">
      {Object.entries(dir.catalogs).map(([key, c]) => {
        if (manager === initial.includes(key) || (!c.failed && c.next == null)) return null
        const name = t(catalogNames[key])
        return (
          <button
            type="button"
            key={key}
            className="pt-task-link"
            disabled={c.loading}
            aria-busy={c.loading}
            onClick={() => dir.load(key, c.next != null)}
          >
            {c.loading && <Spinner />}
            {c.failed
              ? name + ' · ' + t('读取失败，重试')
              : key === 'list_evaluations'
                ? t('加载更多评测')
                : t('加载更多') + ' · ' + name}
          </button>
        )
      })}
    </div>
  )
}
export function evaluationLabels(dir: Directory, refs: NonNullable<Row['refs']>, project: string, t: Copy) {
  const dictionary = (key: string, id: string) => new Map(dir.items(key).map((r) => [r[id], r.name]))
  const books = dictionary('list_project_benchmarks', 'benchmarkVersionId')
  const services = new Map<string, Row>()
  for (const r of dir.items('list_deployments'))
    for (const id of [r.targetId, r.deploymentId]) if (id) services.set(id, r)
  const own = (refs?.cloud ?? []).filter((r: Row) => r.operation === 'evaluation' && r.projectId === project)
  return dir.items('list_evaluations').map((r) => {
    const service =
      services.get(r.targetId ?? '') ??
      services.get(
        (r.targetId ?? '')
          .replace(/^agh-/, '')
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'),
      )
    const model =
      r.modelVersionId ??
      service?.modelVersionId ??
      service?.model_version_id ??
      own.find((v: Row) => v.remoteId === r.cloudJobId)?.modelVersionId
    const title =
      r.benchmarkName ||
      books.get(r.benchmarkVersionId) ||
      [t('题集'), short(r.benchmarkVersionId)].filter(Boolean).join(' ')
    const source =
      service?.name ||
      (model
        ? t('模型') + ' ' + short(model)
        : r.targetId
          ? t('服务') + ' ' + short(r.targetId.replace(/^agh-/, ''))
          : '')
    const text = [title, source, stamp(r.updatedAt), short(r.cloudJobId)].filter(Boolean).join(' · ')
    return {
      ...r,
      title,
      text,
      source,
      modelLabel: model,
      search: [text, r.cloudJobId, r.benchmarkVersionId, model, r.targetId].join(' ').toLowerCase(),
    }
  })
}
export function PairPicker({
  pending,
  value,
  change,
  items,
  t,
}: {
  pending?: boolean
  value: Pair
  change: (pair: Pair) => void
  items: Row[]
  t: Copy
}) {
  const [text, search] = React.useState('')
  const jobs = items.filter((r) => r.state === 'completed')
  const found = jobs.filter((r) => r.search?.includes(text.trim().toLowerCase()))
  function field(side: keyof Pair, other: keyof Pair) {
    const current = items.find((r) => r.cloudJobId === value[side]),
      opposite = items.find((r) => r.cloudJobId === value[other])
    const badge = side === 'baselineJobId' ? 'A' : 'B',
      name = t(side === 'baselineJobId' ? '基线评测' : '候选评测')
    const options = jobs.filter(
      (r) =>
        r.cloudJobId === value[side] ||
        (r.search?.includes(text.trim().toLowerCase()) &&
          r.cloudJobId !== value[other] &&
          (!opposite?.benchmarkVersionId ||
            !r.benchmarkVersionId ||
            r.benchmarkVersionId === opposite.benchmarkVersionId)),
    )
    return (
      <div className="xp-side">
        <label>
          <span>
            <b>{badge}</b>
            {name}
          </span>
          <PendingSelect pending={pending}>
            <select
              disabled={pending}
              aria-label={name}
              value={value[side]}
              title={current?.text}
              onChange={(e) => change({ ...value, [side]: e.target.value })}
            >
              <option value="">{t(pending ? '正在获取评测…' : '请选择已完成的评测')}</option>
              {value[side] && !options.some((r) => r.cloudJobId === value[side]) && (
                <option value={value[side]}>{current?.text ?? value[side]}</option>
              )}
              {options.map((row) => (
                <option key={row.cloudJobId} value={row.cloudJobId}>
                  {row.text}
                </option>
              ))}
            </select>
          </PendingSelect>
        </label>
        <small>
          {current
            ? [
                current.modelLabel ? t('模型') + ' ' + short(String(current.modelLabel)) : '',
                Number.isInteger(current.totalCases) ? current.totalCases + ' ' + t('题') : '',
                current.benchmarkVersionId
                  ? t('题集') + ' ' + short(current.benchmarkVersionId)
                  : short(value[side]),
              ]
                .filter(Boolean)
                .join(' · ')
            : value[side]
              ? short(value[side])
              : opposite
                ? t('仅列出同题集或待核验的其他评测')
                : t(side === 'baselineJobId' ? '选作参照的评测' : '选择要验证的评测')}
        </small>
      </div>
    )
  }
  return (
    <div className="xp-picker">
      <div className="xp-line">
        <strong>{t('选择评测任务')}</strong>
        <input
          type="search"
          aria-label={t('搜索已完成评测')}
          placeholder={t('搜索题集、服务或任务 ID')}
          value={text}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="xp-sides">
        {field('baselineJobId', 'candidateJobId')}
        <button
          type="button"
          className="pt-task-btn xp-swap"
          title={t('交换基线与候选')}
          aria-label={t('交换基线与候选')}
          disabled={!value.baselineJobId && !value.candidateJobId}
          onClick={() => change({ baselineJobId: value.candidateJobId, candidateJobId: value.baselineJobId })}
        >
          ⇄
        </button>
        {field('candidateJobId', 'baselineJobId')}
      </div>
      {!found.length && text && <p role="status">{t('没有匹配的评测，请更换关键词。')}</p>}
    </div>
  )
}
