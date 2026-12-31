import { isWaiting } from './queue.js'
import * as React from 'react'
import type { Copy } from './messages.js'
import type { Row } from './view-data.js'
type Pair = [string, unknown]
const valid = ([, v]: Pair) =>
  (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v))
export const localTime = (at: string | undefined, locale?: string) =>
  at && Number.isFinite(Date.parse(at)) ? new Date(at).toLocaleString(locale, { hour12: false }) : undefined
export function byteSize(n?: number) {
  if (n === undefined) return undefined
  if (!Number.isFinite(n) || n < 0) return
  const i = Math.min(4, Math.floor(Math.log2(Math.max(1, n)) / 10))
  return Number((n / 1024 ** i).toFixed(2)) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]
}
export function duration(sec: number, t: Copy) {
  return [
    sec >= 3600 ? Math.floor(sec / 3600) + ' ' + t('小时') : '',
    sec >= 60 && Math.floor(sec / 60) % 60 ? (Math.floor(sec / 60) % 60) + ' ' + t('分钟') : '',
    sec % 60 || sec === 0 ? (sec % 60) + ' ' + t('秒') : '',
  ]
    .filter(Boolean)
    .join(' ')
}
export function Stats({ items, t }: { items: Pair[]; t: Copy }) {
  const list = items.filter(valid)
  return list.length ? (
    <div className="ptx-summary">
      {list.map(([k, v]) => (
        <div key={k}>
          <span>{t(k)}</span>
          <b>{String(v)}</b>
        </div>
      ))}
    </div>
  ) : null
}
export function Fields({
  title,
  items,
  t,
  children,
}: {
  title: string
  items: Pair[]
  t: Copy
  children?: React.ReactNode
}) {
  const list = items.filter(valid)
  return !list.length && !React.Children.toArray(children).length ? null : (
    <section className="ptx-box">
      <div className="ptx-title">
        <h3>{t(title)}</h3>
      </div>
      {list.map(([k, v]) => (
        <div key={k} className="ptx-row">
          <span>{t(k)}</span>
          <b>{String(v)}</b>
        </div>
      ))}
      {children}
    </section>
  )
}
export function Lifetime({ expiresAt, t }: { expiresAt: string; t: Copy }) {
  const end = Date.parse(expiresAt)
  const [now, tick] = React.useState(Date.now)
  React.useEffect(() => {
    if (!Number.isFinite(end) || end <= Date.now()) return
    const timer = setInterval(() => {
      tick(Date.now())
      if (Date.now() >= end) clearInterval(timer)
    }, 15000)
    return () => clearInterval(timer)
  }, [end])
  if (!Number.isFinite(end)) return null
  return (
    <p className="ptx-note">
      {end <= now
        ? t('已到回执标注的到期时间，请刷新确认服务状态。')
        : t('剩余有效期') + ' · ' + duration(Math.ceil((end - now) / 1000), t)}
    </p>
  )
}
export function ServiceOverview({
  preparation: p = {},
  data: d,
  config: c,
  t,
  locale,
  phase,
  times,
  probe,
}: {
  preparation?: Row
  data: Row
  config: Row
  t: Copy
  locale: string
  phase?: string
  times: ReturnType<typeof import('./task-center-model.js').taskTimes>
  probe?: Row
}) {
  const managed = d.accessScope === 'managed_benchmark_runner'
  const expires = isWaiting(phase) ? undefined : (d.expiresAt ?? d.aggregate?.expiresAt)
  const url =
    typeof d.inferenceUrl === 'string' &&
    /^https:\/\/aicloud\.agnes-ai\.(?:cn|com)\/[^?#]*$/.test(d.inferenceUrl)
      ? d.inferenceUrl
      : undefined
  return (
    <>
      <Stats
        t={t}
        items={[
          ['保留时长', Number.isFinite(c.ttlSec) ? duration(Number(c.ttlSec), t) : undefined],
          ['GPU 卡数', d.gpuCount ?? c.gpuCount],
          ['推理框架', d.framework ?? c.framework],
          ['资源池', d.site ?? c.site],
        ]}
      />
      <div className="ptx-pair">
        {phase && ['stopped', 'expired', 'released', 'deleted'].includes(phase) ? (
          <Fields
            title="资源回收"
            t={t}
            items={[
              ['服务状态', t(phase === 'expired' ? '已到期' : phase === 'released' ? '已释放' : '已停止')],
              ['结束时间', localTime(times.finish, locale)],
              ['资源释放时间', localTime(times.release, locale)],
              [
                '终态观测时间',
                !times.finish && !times.release ? localTime(times.observed, locale) : undefined,
              ],
              ['原定到期时间', localTime(expires, locale)],
              ['服务 ID', d.deploymentId ?? d.aggregate?.workloadId ?? c.deploymentId],
            ]}
          />
        ) : (
          <Fields
            title="服务接入"
            t={t}
            items={[
              ['模型名称', d.endpoint?.modelName],
              [
                '支持深度思考控制',
                typeof d.thinkingControlSupported === 'boolean'
                  ? t(d.thinkingControlSupported ? '是' : '否')
                  : undefined,
              ],
              [
                '默认开启思考',
                typeof d.defaultThinkingEnabled === 'boolean'
                  ? t(d.defaultThinkingEnabled ? '是' : '否')
                  : undefined,
              ],
              [
                '支持保留历史思考',
                typeof d.preserveThinkingSupported === 'boolean'
                  ? t(d.preserveThinkingSupported ? '是' : '否')
                  : undefined,
              ],
              [
                '默认保留历史思考',
                typeof d.defaultPreserveThinking === 'boolean'
                  ? t(d.defaultPreserveThinking ? '是' : '否')
                  : undefined,
              ],
              ['调用协议', d.endpoint?.protocol === 'openai_chat' ? 'OpenAI Chat' : d.endpoint?.protocol],
              ['调用地址', managed ? undefined : url],
              ['访问范围', managed ? t('托管评测') : d.accessScope],
              ['到期时间', localTime(expires, locale)],
              ['健康探测耗时', Number.isFinite(probe?.latencyMs) ? probe?.latencyMs + ' ms' : undefined],
              ['探测时间', localTime(probe?.observedAt, locale)],
            ]}
          >
            {phase && expires && !['expired', 'released', 'deleted', 'failed', 'stopped'].includes(phase) ? (
              <Lifetime key={expires} expiresAt={expires} t={t} />
            ) : null}
            {managed && <p className="ptx-note">{t('此服务由平台托管。请通过工作台提供的入口调用。')}</p>}
          </Fields>
        )}
        <Fields
          title="运行配置"
          t={t}
          items={[
            ['模型版本', d.modelVersionId ?? c.modelVersionId],
            ['上下文长度', d.modelContextLimit],
            ['资源规格', d.resourceProfile ?? c.resourceProfile],
            ['服务目标', d.targetId ?? c.targetId],
            ['权重大小', byteSize(p.total)],
            ['已传输', p.completed !== p.total ? byteSize(p.completed) : undefined],
            ['权重校验', p.phase === 'verified' ? t('已通过') : undefined],
            ['传输速度', Number.isFinite(p.speedBps) ? byteSize(p.speedBps) + '/s' : undefined],
          ]}
        />
      </div>
    </>
  )
}
export function scoreValue(key: string, value: unknown) {
  if (
    typeof value === 'number' &&
    value >= 0 &&
    value <= 1 &&
    ['accuracy', 'exact_match', 'pass_rate'].includes(key)
  )
    return Number((value * 100).toFixed(2)) + '%'
  return value
}
const scoreLabels: Record<string, string> = {
  accuracy: '准确率',
  pass_rate: '通过率',
  score: '得分',
  exact_match: '精确匹配',
}
export function EvaluationOverview({
  t,
  progress,
  partial,
  summary,
  data: d,
  config: c,
  scorer,
  terminal,
  serviceExpires,
  waiting,
}: {
  t: Copy
  progress: Row
  partial?: Row
  summary?: Row
  data: Row
  config: Row
  scorer?: string
  terminal: boolean
  serviceExpires?: string
  waiting?: boolean
}) {
  const start = Date.parse(d.aggregate?.createdAt ?? d.createdAt ?? '')
  const end = Date.parse(
    d.aggregate?.finishedAt ?? d.finishedAt ?? (!terminal ? d.aggregate?.observedAt : undefined) ?? '',
  )
  const elapsed = end >= start ? duration(Math.floor((end - start) / 1000), t) : undefined
  const m: Row = partial?.summaryMetrics ?? summary ?? {}
  return (
    <>
      {partial && <p className="pt-task-notice is-warning">{t('当前为部分结果，不能作为最终评测结论。')}</p>}
      <Stats
        t={t}
        items={[
          ['已完成题数', progress.completed],
          ['总题数', progress.total],
          ['任务耗时', elapsed],
          ...Object.entries(m).map(([k, v]): Pair => [scoreLabels[k] ?? k, scoreValue(k, v)]),
        ]}
      />
      {!terminal && (
        <p className="pt-observation-note">
          {t('运行中的题数来自平台已核验的 Runner 进度，部分得分不代表最终结论。')}
        </p>
      )}
      <div className="ptx-pair">
        <Fields
          title="评测范围"
          t={t}
          items={[
            ['题集版本', c.benchmarkVersionId],
            ['评分器', scorer],
            ['资源规格', d.resourceProfile ?? c.resourceProfile],
            ['最大输出 Token', d.generation?.maxCompletionTokens],
            [
              '深度思考',
              typeof d.enableThinking === 'boolean' ? t(d.enableThinking ? '是' : '否') : undefined,
            ],
            [
              '保留历史思考',
              typeof d.preserveThinking === 'boolean' ? t(d.preserveThinking ? '是' : '否') : undefined,
            ],
            ['已分配分片', d.shards?.allocatedShards ?? d.allocatedShards],
            ['目标分片并发', d.shards?.desiredShards ?? d.desiredShards ?? c.desiredShards],
            ['并发上限', d.shards?.maxShards ?? d.maxShards],
          ]}
        />
        <Fields
          title="关联服务"
          t={t}
          items={[
            ['服务 ID', d.deploymentId ?? c.deploymentId],
            ['模型版本', c.modelVersionId],
            ['服务目标', c.targetId],
            ['实际模型', d.observedModel],
          ]}
        >
          {waiting && serviceExpires ? (
            <Lifetime t={t} key={serviceExpires} expiresAt={serviceExpires} />
          ) : null}
        </Fields>
      </div>
    </>
  )
}
export function DiagnosticHint({ reason, phase, t }: { reason?: Row; phase: string; t: Copy }) {
  const code = reason?.code ?? reason?.causeCode
  const message =
    code === 'placement_timeout'
      ? '评测调度超时，平台未能在期限内分配站点。请检查资源可用性。'
      : code === 'waiting_resources'
        ? '正在等待评测资源，平台将继续调度。'
        : typeof reason === 'string'
          ? reason
          : reason?.message
  return typeof message === 'string' && message ? (
    <div role="status" className={'ptx-hint' + (phase === 'failed' ? ' ptx-failure' : '')}>
      {t(message)} {typeof code === 'string' && <code>{code}</code>}
    </div>
  ) : null
}
