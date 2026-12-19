import type { HistoryEntry } from './results.js'
import { serviceReply } from '../view-data.js'
import { useReadScope } from '../effect-scope.js'
import { PendingSelect, Loading } from '../loading.js'
import * as React from 'react'
import type { Copy } from '../messages.js'
import { Facts } from '../facts.js'
import {
  DirectoryActions,
  PairPicker,
  pairOf,
  short,
  stamp,
  uuid,
  type Directory,
  type Pair,
  type Row,
} from './catalog.js'
import { score } from './report.js'
type Summary = { id: string; title: string; revision: number; updatedAt: string; roundCount: number }
function isSummary(x: unknown): x is Summary {
  return (
    !!x &&
    typeof x === 'object' &&
    'id' in x &&
    typeof x.id === 'string' &&
    'title' in x &&
    typeof x.title === 'string' &&
    'revision' in x &&
    Number.isSafeInteger(x.revision) &&
    'updatedAt' in x &&
    typeof x.updatedAt === 'string' &&
    'roundCount' in x &&
    Number.isSafeInteger(x.roundCount)
  )
}
const fields = [
  'trainingJobId',
  'inputModelId',
  'datasetVersionId',
  'recipeId',
  'outputModelId',
  'baselineJobId',
  'candidateJobId',
]
const clean = (round: Row) => Object.fromEntries(fields.filter((k) => round[k]).map((k) => [k, round[k]]))
const saveErrors: Record<string, string> = {
  EXPERIMENT_REVISION_CONFLICT: '实验已更新，请重新载入后编辑。',
  EXPERIMENT_MODEL_EVIDENCE_REQUIRED: '评测模型与训练输入、产物的关联证据不足。',
  EXPERIMENT_TRAINING_INPUT_EVIDENCE_REQUIRED: '当前工作区没有对应的训练输入记录。',
  EXPERIMENT_NOT_COMPARABLE: '无法核验全量得分，请重新读取本轮对比。',
  EXPERIMENT_MODEL_MISMATCH: '模型版本与训练记录不符。',
  EXPERIMENT_DATASET_MISMATCH: '数据版本与训练记录不符。',
  EXPERIMENT_TRAINING_INPUT_MISMATCH: '请核对训练输入、数据和配方。',
}
type Props = {
  ctx: import('@agnes/web-client').ClientContext
  query: (key: string, args: Row) => Promise<Row>
  workspaceId: string
  projectId: string
  t: Copy
  items: Row[]
  dir: Directory
  refs: Row['refs']
  generation: number
  compare: (pair: Pair) => void
  history: Record<string, HistoryEntry>
  pair: Pair
}
export function Manager({
  ctx,
  query,
  workspaceId,
  projectId,
  t,
  items,
  dir,
  refs,
  generation,
  compare,
  history,
  pair,
}: Props) {
  const [cursor, more] = React.useState<string>()
  const [list, update] = React.useState<Summary[]>([]),
    [failed, fail] = React.useState(false),
    [loading, setLoading] = React.useState(!!projectId)
  const [selected, choose] = React.useState<Row>(),
    [title, name] = React.useState(''),
    [note, write] = React.useState('')
  const [index, edit] = React.useState<number>(),
    [draft, fill] = React.useState<Row>({})
  const [message, notify] = React.useState(''),
    [busy, wait] = React.useState(false)
  const [pending, ask] = React.useState<{ row?: Row }>()
  const token = React.useRef(0),
    alive = React.useRef(true),
    id = React.useRef(crypto.randomUUID())
  const rounds: Row[] = selected?.rounds ?? []
  const dirty = title !== (selected?.title ?? '') || note !== (selected?.note ?? '') || index !== undefined
  const scope = useReadScope(JSON.stringify([projectId, workspaceId, generation]))
  const load = React.useCallback(
    async (after?: string) => {
      if (!projectId) return
      const seq = ++token.current
      setLoading(true)
      try {
        const r = serviceReply(
          await ctx.profile.services.query('posttrain.experiments.read', {
            workspaceId,
            projectId,
            ...(after ? { cursor: after } : {}),
          }),
        )
        if (scope.active && seq === token.current) {
          const { items, nextCursor } = r.output ?? r
          if (
            !Array.isArray(items) ||
            !items.every(isSummary) ||
            (nextCursor != null && typeof nextCursor !== 'string')
          )
            throw Error('INVALID_INDEX')
          const summaries: Summary[] = items
          update((old) =>
            after
              ? [...old, ...summaries.filter((item) => !old.some((prev) => prev.id === item.id))]
              : summaries,
          )
          more(nextCursor ?? undefined)
          fail(false)
        }
      } catch {
        if (scope.active && seq === token.current) fail(true)
      } finally {
        if (scope.active && seq === token.current) setLoading(false)
      }
    },
    [ctx, projectId, workspaceId, scope],
  )
  React.useEffect(() => {
    alive.current = true
    void load()
    return () => {
      alive.current = false
      token.current++
    }
  }, [load])
  function reset(row?: Row) {
    request.current++
    choose(row)
    name(row?.title ?? '')
    write(row?.note ?? '')
    edit(undefined)
    fill({})
    notify('')
    ask(undefined)
    id.current = crypto.randomUUID()
  }
  async function open(row?: Row) {
    if (!row) {
      reset()
      return
    }
    ask(undefined)
    wait(true)
    try {
      const r = serviceReply(
        await ctx.profile.services.query('posttrain.experiments.read', {
          workspaceId,
          projectId,
          experimentId: row.id,
        }),
      )
      if (!alive.current || !scope.active) return
      const detail = (r.output ?? r).items?.[0]
      if (!detail || detail.id !== row.id || detail.projectId !== projectId || !Array.isArray(detail.rounds))
        throw Error('INVALID_EXPERIMENT')
      reset(detail)
    } catch {
      if (alive.current && scope.active) notify('读取失败，重试')
    } finally {
      if (alive.current) wait(false)
    }
  }
  function switchTo(row?: Row) {
    if (dirty) ask({ row })
    else void open(row)
  }
  function start(i: number) {
    request.current++
    edit(i)
    fill(rounds[i] ?? {})
    notify('')
  }
  const jobs = dir.items('list_training_jobs')
  const local = (refs?.training ?? []).filter(
    (r: Row) => r.kind === 'training' && r.projectId === projectId && r.remoteId,
  )
  const jobMap = new Map<string, Row>(jobs.map((j) => [j.id ?? '', j]))
  for (const row of local)
    if (!jobMap.has(row.remoteId ?? '')) jobMap.set(row.remoteId ?? '', { id: row.remoteId, name: row.name })
  const request = React.useRef(0)
  async function training(jobId: string) {
    const ticket = ++request.current
    const r = jobMap.get(jobId),
      own = local.find((j: Row) => j.remoteId === jobId)
    fill({
      ...pairOf(draft),
      trainingJobId: jobId,
      inputModelId: own?.inputModelId ?? r?.model_version_id,
      datasetVersionId: own?.datasetVersionId ?? r?.dataset_version_id,
      recipeId: own?.recipeId ?? r?.recipe_id,
    })
    if (!uuid(jobId) || own?.inputModelId || r?.model_version_id) return
    try {
      const detail = await query('read_training_job', { projectId, jobId })
      if (ticket !== request.current || detail.id !== jobId) return
      fill((old) =>
        old.trainingJobId !== jobId
          ? old
          : {
              ...old,
              inputModelId: old.inputModelId ?? detail.model_version_id,
              datasetVersionId: old.datasetVersionId ?? detail.dataset_version_id,
              recipeId: old.recipeId ?? detail.recipe_id,
            },
      )
    } catch {
      /* Manual entry remains available when the job has no readable detail. */
    }
  }
  // The platform and project catalogs can expose the same version. Keep the project label.
  const models = new Map<string, Row>()
  for (const model of [...dir.items('list_project_models'), ...dir.items('list_base_models')]) {
    if (model.id && !models.has(model.id)) models.set(model.id, model)
  }
  const inputs: Record<string, [string, Row[]]> = {
    inputModelId: ['输入模型版本', [...models.values()]],
    datasetVersionId: ['训练数据版本（可选）', dir.items('list_datasets')],
    recipeId: ['配方（可选）', dir.items('list_training_recipes')],
  }
  const valid =
    index === undefined ||
    (uuid(draft.trainingJobId) &&
      uuid(draft.inputModelId) &&
      (!draft.datasetVersionId || uuid(draft.datasetVersionId)) &&
      (!draft.baselineJobId || draft.baselineJobId !== draft.candidateJobId))
  async function save(decision?: string, roundIndex = 0) {
    if (busy || !valid || !projectId || !title.trim()) return
    wait(true)
    notify('')
    const next = rounds.map(clean)
    if (index !== undefined) next[index] = clean(draft)
    try {
      const operationId = crypto.randomUUID()
      let res = serviceReply(
        await ctx.profile.services.effect(
          'posttrain.experiments.save',
          {
            workspaceId,
            projectId,
            experimentId: selected?.id ?? id.current,
            expectedRevision: selected?.revision ?? 0,
            rounds: next,
            title: title.trim(),
            ...(decision ? { decision, roundIndex } : {}),
            note,
          },
          { operationId },
        ),
      )
      const op = res.operationId ?? operationId
      while (res.state === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 250))
        if (!alive.current) return
        res = serviceReply(await ctx.profile.services.readOperation('posttrain.experiments.save', op))
      }
      if (!alive.current) return
      if (res.state !== 'completed') throw Error(res.code ?? res.state)
      const row = res.output ?? res
      reset(row)
      const resetDecision =
        selected?.decision && selected.decision !== 'undecided' && row.decision === 'undecided'
      notify(
        decision
          ? '接受决策已记录。'
          : resetDecision
            ? '关联已更改，原决策保留在历史中，请重新核验。'
            : '实验已保存。',
      )
      void load()
    } catch (e) {
      const code = Object.keys(saveErrors).find((k) => String(e).includes(k))
      notify(code ? saveErrors[code] : '保存未确认，请刷新并核对实验记录。')
      void load()
    } finally {
      wait(false)
    }
  }
  const latest = list.find((r) => r.id === selected?.id)
  const stale = latest && selected && Number(latest.revision) > Number(selected.revision)
  const current = (round: Row) => history[round.baselineJobId + '/' + round.candidateJobId]
  // Decisions identify a round by experiment and roundIndex. Two rounds may reuse the same jobs.
  const roundViews = rounds.map((record, roundIndex) => ({
    record,
    roundIndex,
    identity: JSON.stringify([selected?.id, roundIndex]),
  }))
  const trends = roundViews
    .map(({ record, roundIndex, identity }) => ({
      ...current(record),
      roundNumber: roundIndex + 1,
      identity,
    }))
    .filter(
      (r): r is HistoryEntry & { identity: string; roundNumber: number } =>
        !!r.statistics && !r.statistics.unscored,
    )
  const distinct = new Set(
    trends.map((r) =>
      [r.benchmarkVersionId, r.snapshotDigest, r.caseSetDigest, r.caseCount, r.statistics?.binary].join('/'),
    ),
  )
  return (
    <fieldset className="xp-stack" disabled={busy}>
      <section className="xp-card">
        <div className="xp-line">
          <strong>
            {t('实验记录')}
            {(!loading || list.length > 0) && ' · ' + list.length}
          </strong>
          <button type="button" className="pt-task-btn" onClick={() => switchTo()}>
            {t('新建实验')}
          </button>
        </div>
        {failed && (
          <button type="button" className="pt-task-link" onClick={() => void load(cursor)}>
            {t('读取失败，重试')}
          </button>
        )}
        <div className="xp-columns">
          <label>
            {t('选择实验')}
            <PendingSelect pending={loading}>
              <select
                aria-label={t('选择实验')}
                disabled={loading}
                value={selected?.id ?? ''}
                onChange={(e) => switchTo(list.find((r) => r.id === e.target.value))}
              >
                <option value="">{t(loading ? '正在读取' : '新建实验')}</option>
                {selected && !latest && <option value={selected.id}>{selected.title}</option>}
                {list.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} · {r.roundCount} {t('轮次')} · {stamp(r.updatedAt)}
                  </option>
                ))}
              </select>
            </PendingSelect>
          </label>
          <label>
            {t('实验名称')}
            <input maxLength={160} value={title} onChange={(e) => name(e.target.value)} />
          </label>
        </div>
        {cursor && !failed && (
          <button type="button" className="pt-task-link" disabled={loading} onClick={() => void load(cursor)}>
            {t('加载更多')}
          </button>
        )}
        {stale && (
          <button type="button" className="pt-task-link" onClick={() => switchTo(latest)}>
            {t('实验已更新，请重新载入后编辑。')}
          </button>
        )}
        {pending && (
          <div className="xp-actions" role="alert">
            {t('放弃未保存的改动？')}
            <button type="button" className="pt-task-btn" onClick={() => ask(undefined)}>
              {t('继续编辑')}
            </button>
            <button type="button" className="pt-task-btn" onClick={() => void open(pending.row)}>
              {t('放弃改动')}
            </button>
          </div>
        )}
      </section>
      {trends.length > 1 && (
        <section className="xp-card">
          <strong>{t('已读轮次 · 得分变化')}</strong>
          {distinct.size !== 1 ? (
            <p>{t('题集、范围或评分口径不同，请逐轮查看。')}</p>
          ) : (
            trends.map(({ identity, roundNumber, statistics: s }) => (
              <div className="xp-line xp-row" key={identity}>
                <span>
                  {t('轮次')} {roundNumber}
                </span>
                <span>
                  A {score(s, s.baseline)} → B {score(s, s.candidate)}
                </span>
                {s.binary && s.baseline !== null && s.candidate !== null && (
                  <div className="xp-trend">
                    <span style={{ width: s.baseline * 100 + '%' }} />
                    <span style={{ width: s.candidate * 100 + '%' }} />
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}
      <section className="xp-card">
        {selected && (
          <small>
            {t('当前决策')} ·{' '}
            {t(
              selected.decision === 'candidate' ? '候选' : selected.decision === 'baseline' ? '基线' : '待定',
            )}
          </small>
        )}
        <div className="xp-line">
          <strong>
            {t('训练轮次')} · {rounds.length}
          </strong>
          <button
            type="button"
            className="pt-task-btn"
            disabled={index !== undefined || rounds.length >= 100}
            onClick={() => start(rounds.length)}
          >
            {t('添加轮次')}
          </button>
        </div>
        <small>{t('关联训练任务与前后两次评测。读取本轮对比后，返回这里核对并记录接受决策。')}</small>
        {roundViews.map(({ record: r, roundIndex: i, identity }) => {
          const s = current(r)?.statistics,
            job = jobMap.get(r.trainingJobId ?? '')
          const reason = !r.lineageVerified
            ? '当前工作区没有对应的训练输入记录。'
            : !r.outputModelId
              ? '尚未确认训练产物。'
              : !r.baselineJobId || !r.candidateJobId
                ? '请先关联两次评测。'
                : !s
                  ? '请先读取本轮对比。'
                  : s.unscored
                    ? '存在缺失分数，暂不汇总均分或记录接受决策。'
                    : current(r).modelEvidence?.baseline !== r.inputModelId ||
                        current(r).modelEvidence?.candidate !== r.outputModelId
                      ? '评测模型与训练输入、产物的关联证据不足。'
                      : ''
          return (
            <div className="xp-round" key={identity}>
              <div className="xp-line">
                <strong>
                  {t('轮次')} {i + 1} · {job?.name ?? short(r.trainingJobId)}
                </strong>
                <div className="xp-actions">
                  <button
                    type="button"
                    className="pt-task-link"
                    disabled={index !== undefined}
                    onClick={() => start(i)}
                  >
                    {t('编辑关联')}
                  </button>
                  <button
                    type="button"
                    className="pt-task-btn"
                    disabled={!r.baselineJobId || !r.candidateJobId || r.baselineJobId === r.candidateJobId}
                    onClick={() => compare(pairOf(r))}
                  >
                    {t('读取本轮对比')}
                  </button>
                </div>
              </div>
              <details>
                <summary>
                  {short(r.inputModelId)} → {short(r.outputModelId) ?? '—'} · {t('关联详情')}
                </summary>
                <Facts value={r} t={t} />
              </details>
              {reason || !s ? (
                <small>{t(reason)}</small>
              ) : (
                <div className="xp-actions">
                  <span>
                    A {score(s, s.baseline)} → B {score(s, s.candidate)}
                  </span>
                  {['baseline', 'candidate'].map((k) => (
                    <button
                      type="button"
                      key={k}
                      className="pt-task-btn"
                      disabled={!!stale || index !== undefined || title !== selected?.title}
                      onClick={() => save(k, i)}
                    >
                      {t(k === 'baseline' ? '记录接受基线' : '记录接受候选')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {index !== undefined && (
          <div className="xp-round xp-stack">
            <div className="xp-line">
              <strong>
                {t('轮次')} {index + 1}
              </strong>
              <button
                type="button"
                className="pt-task-link"
                onClick={() => {
                  edit(undefined)
                  fill({})
                  notify('')
                }}
              >
                {t('取消编辑')}
              </button>
            </div>
            <div className="xp-columns">
              <label>
                {t('训练任务')}
                <select
                  aria-label={t('训练任务')}
                  value={draft.trainingJobId ?? ''}
                  onChange={(e) => training(e.target.value)}
                >
                  <option value="">{t('请选择')}</option>
                  {draft.trainingJobId && !jobMap.has(draft.trainingJobId) && (
                    <option value={draft.trainingJobId}>{draft.trainingJobId}</option>
                  )}
                  {[...jobMap.values()].map((j) => (
                    <option key={j.id} value={j.id}>
                      {[j.name, j.model_name, stamp(j.created_at), short(j.id)].filter(Boolean).join(' · ')}
                    </option>
                  ))}
                </select>
              </label>
              {Object.entries(inputs).map(([key, [label, options]]) => (
                <label key={key}>
                  {t(label)}
                  <input
                    aria-label={t(label)}
                    maxLength={160}
                    list={'xp-' + key}
                    placeholder={t('选择或填写 ID')}
                    value={String(draft[key] ?? '')}
                    onChange={(e) => fill({ ...draft, [key]: e.target.value })}
                  />
                  {!!draft[key] && (
                    <small>{options.find((o) => (o.recipeId ?? o.id) === draft[key])?.name}</small>
                  )}
                  <datalist id={'xp-' + key}>
                    {options.map((r) => (
                      <option key={r.recipeId ?? r.id} value={r.recipeId ?? r.id}>
                        {r.name ?? r.trainingObjective}
                      </option>
                    ))}
                  </datalist>
                </label>
              ))}
            </div>
            <details>
              <summary>{t('手动填写训练任务 ID')}</summary>
              <input
                aria-label={t('训练任务 ID')}
                value={draft.trainingJobId ?? ''}
                onChange={(e) => training(e.target.value.trim())}
              />
            </details>
            <DirectoryActions dir={dir} t={t} manager />
            {pair.baselineJobId && pair.candidateJobId && (
              <button type="button" className="pt-task-link" onClick={() => fill({ ...draft, ...pair })}>
                {t('使用快速对比中的两次评测')}
              </button>
            )}
            <PairPicker value={pairOf(draft)} change={(p) => fill({ ...draft, ...p })} items={items} t={t} />
            <DirectoryActions dir={dir} t={t} />
            {!valid && <small>{t('请核对训练任务、输入模型和所填数据版本的 UUID，两次评测须不同。')}</small>}
          </div>
        )}
      </section>
      <section className="xp-card">
        <label>
          {t('接受决策说明')}
          <textarea rows={2} maxLength={2000} value={note} onChange={(e) => write(e.target.value)} />
        </label>
        <div className="xp-line">
          <small>{t('保存仅更新实验记录，接受决策会重新核验训练和评测的模型版本。')}</small>
          <button
            type="button"
            className="pt-task-btn is-primary"
            disabled={!valid || !projectId || !title.trim() || !!stale || !dirty}
            onClick={() => save()}
          >
            {t('保存实验与轮次')}
          </button>
        </div>
        {busy ? <Loading t={t} label={t('正在核验并保存…')} /> : message && <p role="status">{t(message)}</p>}
        {selected && !!selected.decisions?.length && (
          <details>
            <summary>
              {t('决策历史')} · {selected.decisions.length}
            </summary>
            {selected.decisions.map((d: Row) => (
              <div key={d.recordedAt + '-' + d.roundIndex} className="xp-row">
                <strong>
                  {t('轮次')} {Number(d.roundIndex) + 1} · {t(d.decision === 'candidate' ? '候选' : '基线')} ·{' '}
                  {stamp(d.recordedAt)}
                </strong>
                <p>{d.note}</p>
                <Facts value={d.evidence} t={t} />
              </div>
            ))}
          </details>
        )}
      </section>
    </fieldset>
  )
}
