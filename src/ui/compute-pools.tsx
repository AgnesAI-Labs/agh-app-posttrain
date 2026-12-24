import { capacityText, waitEstimate } from './queue.js'
import * as React from 'react'
import {
  Badge,
  Info,
  Select,
  Feedback,
  kinds,
  labels,
  numeric,
  time,
  quote,
  usePage,
  usePaging,
  type Context,
} from './compute-shared.js'
import { statusLabel, type Row } from './visual-model.js'
import type { Copy } from './messages.js'

function Capacity({ pool: p, t }: { pool: Row; t: Copy }) {
  const c = p.capacity ?? {},
    q = p.queue ?? {},
    total = c.gpuTotal,
    free = c.gpuAvailable
  const reliable = p.freshness === 'fresh' && p.status !== 'observation_incomplete'
  const showFree = reliable && numeric(free) && (!numeric(total) || free <= total)
  const prices = (p.prices ?? []).filter((v: Row) => quote(v, t))
  return (
    <>
      <div className="rc-cap">
        <div>
          {(showFree || numeric(total)) && <span>{t(showFree ? '空闲 GPU' : 'GPU 总量')}</span>}
          {showFree ? (
            <strong>
              {free}
              {numeric(total) && <small> / {total}</small>}
            </strong>
          ) : numeric(total) ? (
            <strong>{total}</strong>
          ) : null}
          {numeric(total) && showFree && total > 0 && (
            <progress aria-label={t('空闲 GPU')} value={free} max={total} />
          )}
        </div>
        <div className="rc-hardware">
          {!!p.gpuModels?.length && <b>{p.gpuModels.join(' · ')}</b>}
          {!!p.supportedGpuCounts?.length && (
            <span>{t('支持 {n} 卡', { n: p.supportedGpuCounts.join(' / ') })}</span>
          )}
          {!showFree && (
            <span>
              {[
                p.freshness && p.freshness !== 'fresh' ? t(labels[p.freshness] ?? p.freshness) : null,
                t('空闲卡数未确认'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>
      </div>
      <Info
        t={t}
        items={[
          ['可分配 GPU', reliable && numeric(c.gpuAllocatable) && c.gpuAllocatable],
          ['已分配 GPU', reliable && numeric(c.gpuAllocated) && c.gpuAllocated],
          ['CPU 总量', numeric(c.cpuTotal) && c.cpuTotal],
          ['可用 CPU', reliable && numeric(c.cpuAvailable) && c.cpuAvailable],
          ['总内存', numeric(c.memoryTotalGb) && c.memoryTotalGb + ' GB'],
          ['可用内存', reliable && numeric(c.memoryAvailableGb) && c.memoryAvailableGb + ' GB'],
          [
            '资源池排队',
            numeric(q.maxQueueDepth) ? capacityText(q, t) || undefined : (q.queueDepth ?? q.queuedCount),
          ],
          ['本项目最前排位', q.queuePosition],
          ['排队预估', reliable ? waitEstimate(q, t) || undefined : undefined],
          ['本项目排队', numeric(q.projectQueuedCount) && q.projectQueuedCount],
          ['本项目运行中', numeric(q.projectRunningCount) && q.projectRunningCount],
        ]}
      />
      {p.unavailableReason && (
        <p className="rc-reason">{t(labels[p.unavailableReason] ?? p.unavailableReason)}</p>
      )}
      {prices.length > 0 && (
        <details>
          <summary>
            {t('平台报价')} · {prices.length}
          </summary>
          {prices.map((v: Row) => (
            <p key={JSON.stringify([v.site, v.gpuModel, v.gpuCount, v.currency, v.updatedAt, quote(v, t)])}>
              {[v.gpuModel, numeric(v.gpuCount) ? v.gpuCount + ' GPU' : null, quote(v, t), time(v.updatedAt)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ))}
        </details>
      )}
    </>
  )
}
export function Pools({
  ctx,
  purpose,
  setPurpose,
  onTasks,
}: {
  ctx: Context
  purpose: string
  setPurpose: (s: string) => void
  onTasks: (r: Row) => void
}) {
  const { t } = ctx,
    state = usePage(ctx, 'list_resource_pools', purpose ? { purpose } : {}),
    page = state.page,
    items: Row[] = page?.items ?? [],
    policy = page?.schedulingPolicy
  const [status, filter] = React.useState('')
  const shown = items.filter((p) => !status || status === p.status)
  const groups = Array.from(new Set(items.map((p) => p.status).filter(Boolean)))
  if (status && !groups.includes(status)) groups.push(status)
  return (
    <>
      <div className="rc-bar">
        <Select
          label="资源用途"
          value={purpose}
          options={{ '': '全部用途', ...kinds }}
          t={t}
          onChange={(v) => {
            setPurpose(v)
            filter('')
          }}
        />
        {page && items.length > 0 && (
          <div className="rc-counts">
            {['', ...groups].map((v) => (
              <button type="button" key={v} aria-pressed={status === v} onClick={() => filter(v ?? '')}>
                {t(v ? (labels[v] ?? v) : '全部资源池')}{' '}
                <b>{v ? items.filter((p) => p.status === v).length : items.length}</b>
              </button>
            ))}
          </div>
        )}
        {time(page?.observedAt) && (
          <small>
            {t('观测时间')} {time(page?.observedAt)}
          </small>
        )}
      </div>
      <Feedback shape="cards" state={state} t={t} />
      {page && (
        <div className="rc-sub">
          {[
            page.capacityState && t(labels[page.capacityState] ?? page.capacityState),
            page.capacityReason,
            policy?.mode && t('调度策略') + ' ' + policy.mode,
            typeof policy?.preemptionEnabled === 'boolean'
              ? t(policy.preemptionEnabled ? '允许抢占' : '不允许抢占')
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
      {page && !!items.length && !shown.length && <p className="rc-empty">{t('没有匹配的记录')}</p>}
      <div className="rc-grid" aria-busy={state.busy}>
        {shown.map((p, i) => (
          <article key={[p.poolId, p.site, p.purpose, i].join(':')}>
            <header>
              <div>
                <h3>{p.site || p.poolId}</h3>
                <small>
                  {[
                    t(kinds[p.purpose ?? ''] ?? p.purpose ?? ''),
                    p.engineType,
                    p.healthStatus && t(labels[p.healthStatus] ?? p.healthStatus),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <Badge value={p.status} t={t} />
            </header>
            <Capacity pool={p} t={t} />
            <footer>
              <small title={p.poolId}>{time(p.observedAt) ?? (p.site ? p.poolId : null)}</small>
              {p.site && p.site.length <= 64 && (
                <button type="button" className="pt-task-link" onClick={() => onTasks(p)}>
                  {t('查看同站点任务')} →
                </button>
              )}
            </footer>
          </article>
        ))}
      </div>
    </>
  )
}

function EvaluationEvidence({ ctx, leaseId }: { ctx: Context; leaseId?: string }) {
  const [open, toggle] = React.useState(false)
  return (
    <details className="rc-evidence" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{ctx.t(leaseId ? '租约详情' : '当前评测容量')}</summary>
      {open && <EvaluationRead ctx={ctx} leaseId={leaseId} />}
    </details>
  )
}
export function capacityItems(row: Row): [string, React.ReactNode][] {
  type Resources = { cpu?: number; memoryGb?: number; gpu?: number }
  const r = row as Row & { allocated?: Resources; available?: Resources }
  const memory = (n?: number) => numeric(n) && n + ' ' + (r.memoryUnit || 'GiB')
  return [
    ['服务提供方', r.provider],
    ['观测时间', time(r.observedAt)],
    ['CPU 总量', r.cpuTotal],
    ['已分配 CPU', r.allocated?.cpu],
    ['可用 CPU', r.available?.cpu],
    ['总内存', memory(r.memoryTotalGb)],
    ['已分配内存', memory(r.allocated?.memoryGb)],
    ['可用内存', memory(r.available?.memoryGb)],
    ['GPU 总量', r.gpuTotal],
    ['已分配 GPU', r.allocated?.gpu],
    ['可用 GPU', r.available?.gpu],
  ]
}
function EvaluationRead({ ctx, leaseId }: { ctx: Context; leaseId?: string }) {
  const state = usePage(ctx, leaseId ? 'read_lease' : 'read_capacity', leaseId ? { leaseId } : {})
  const r = state.page,
    { t } = ctx

  return (
    <>
      <Feedback shape="cards" state={state} t={t} />
      {r && (
        <Info
          t={t}
          items={
            leaseId
              ? [
                  ['服务提供方', r.provider],
                  ['状态', r.status && t(statusLabel(r.status))],
                  ['授予时间', time(r.grantedAt)],
                  ['到期时间', time(r.expiresAt)],
                  [
                    '已申请释放',
                    typeof r.releaseRequested === 'boolean' && t(r.releaseRequested ? '是' : '否'),
                  ],
                  ['资源释放时间', time(r.resourceReleasedAt)],
                  ['租约释放时间', time(r.releasedAt)],
                  ['评测 ID', r.cloudJobId],
                ]
              : capacityItems(r)
          }
        />
      )}
    </>
  )
}

export function Catalog({
  ctx,
  source,
  setSource,
}: {
  ctx: Context
  source: string
  setSource: (v: string) => void
}) {
  const { t } = ctx,
    [status, filter] = React.useState(''),
    [unbound, toggle] = React.useState(false),
    paging = usePaging()
  const leases = source === 'list_benchmark_leases',
    training = source === 'list_training_resources'
  const state = usePage(
    ctx,
    source,
    leases
      ? { ...paging.args, ...(status ? { status } : {}), ...(unbound ? { unboundOnly: true } : {}) }
      : {},
  )
  const page = state.page
  return (
    <>
      <div className="rc-bar">
        <Select
          label="资源目录"
          value={source}
          options={{
            list_training_resources: '训练规格',
            list_benchmark_resource_profiles: '评测规格',
            list_benchmark_leases: '评测租约',
          }}
          t={t}
          onChange={(v) => {
            setSource(v)
            paging.reset()
          }}
        />
        {leases && (
          <>
            <Select
              label="租约状态"
              t={t}
              options={{ '': '全部状态', active: '使用中', released: '已释放' }}
              value={status}
              onChange={(v) => {
                filter(v ?? '')
                paging.reset()
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={unbound}
                onChange={(e) => {
                  toggle(e.target.checked)
                  paging.reset()
                }}
              />
              {t('仅未绑定')}
            </label>
          </>
        )}
      </div>
      <Feedback shape="cards" state={state} t={t} />
      {page && (
        <Info
          t={t}
          items={[
            ['默认站点', page.defaultSite],
            ['默认卡数', page.defaultGpuCount],
            ['默认规格', page.defaultProfile],
            ['计费依据', page.billingBasis],
            ['需要租约', typeof page.leaseRequired === 'boolean' && t(page.leaseRequired ? '是' : '否')],
            ['容量状态', page.capacityState && t(labels[page.capacityState] ?? page.capacityState)],
            ['原因', page.capacityReason],
          ]}
        />
      )}
      {!training && !leases && <EvaluationEvidence ctx={ctx} />}
      <div className="rc-grid" aria-busy={state.busy}>
        {page?.items?.map((r: Row, i: number) => (
          <article key={r.leaseId ?? i}>
            <header>
              <h3>
                {training
                  ? [r.site, r.gpuModel, numeric(r.gpuCount) ? r.gpuCount + ' GPU' : null]
                      .filter(Boolean)
                      .join(' · ')
                  : (r.resourceProfile ?? r.profile ?? r.leaseId)}
              </h3>
              {leases ? (
                <Badge value={r.status ?? r.state} t={t} />
              ) : r.supported === false ? (
                <b>{t('不支持')}</b>
              ) : typeof r.available === 'boolean' ? (
                <Badge value={r.available ? 'available' : 'unavailable'} t={t} />
              ) : null}
            </header>
            <Info
              t={t}
              items={[
                ['引擎', r.engineType],
                ['默认规格', r.isDefault === true && t('是')],
                ['CPU', r.cpu],
                ['内存', numeric(r.memoryGb) && r.memoryGb + ' ' + (r.memoryUnit ?? 'GiB')],
                ['GPU', numeric(r.gpu) && r.gpu],
                ['卡型', r.gpuModels?.join(' · ')],
                ['最多可分配分片', r.maxAllocatableShards],
                ['租约 ID', r.leaseId],
                ['评测 ID', r.cloudJobId],
                ['到期时间', time(r.expiresAt)],
                ['已绑定', typeof r.bound === 'boolean' && t(r.bound ? '是' : '否')],
                ['已申请释放', r.releaseRequested === true && t('是')],
              ]}
            />
            {r.unavailableReason && (
              <p className="rc-reason">{t(labels[r.unavailableReason] ?? r.unavailableReason)}</p>
            )}
            {leases && r.leaseId && <EvaluationEvidence ctx={ctx} leaseId={r.leaseId} />}
            {quote(r.price, t) && (
              <p>
                {quote(r.price, t)} <small>{time(r.price?.updatedAt)}</small>
              </p>
            )}
          </article>
        ))}
      </div>
      {leases && paging.footer(state, t)}
    </>
  )
}
