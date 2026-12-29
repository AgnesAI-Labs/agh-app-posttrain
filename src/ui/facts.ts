import { serviceReply } from './view-data.js'
import { Loading, Spinner } from './loading.js'
import { createElement as h, useState, useRef, useEffect } from 'react'
import { releaseConfirmed } from '../contracts/evidence.js'
import type { Row } from './view-data.js'
const labels: Record<string, string> = {
  projectId: '项目 ID',
  ttlSec: '保留时长（秒）',
  deploymentId: '服务 ID',
  caseLimit: '题数上限',
  resourceProfile: '资源规格',
  scorer: '评分器',
  gpuIds: '物理 GPU 标识',
  gpuModel: 'GPU 卡型',
  gpuCount: 'GPU 卡数',
  preferredGpuModels: '优先卡型',
  price: '卡时参考报价',
  perGpuHour: '单卡每小时',
  perHour: '合计每小时',
  currency: '币种',
  failedStage: '失败阶段',
  executorStage: '执行器阶段',
  errorType: '异常类型',
  attempts: '尝试次数',
  historical: '历史审计重建',
  schedulingBlocker: '调度阻塞',
  nextCheckAt: '下次检查时间',
  sourceHost: '来源域名',
  sourceFormat: '网址数据格式',
  archive: '原文件归档',
  archiveError: '归档错误',
  error: '原因',
  importId: '导入任务 ID',
  downloadedBytes: '已下载字节',
  totalBytes: '总字节数',
  bytes: '已处理字节',
  percent: '进度百分比',
  speedBps: '传输速度',
  modelArchive: '模型归档',
  phase: '阶段',
  upstreamHttpStatus: '上游 HTTP 状态',
  tokenId: '凭据 ID',
  name: '名称',
  scopes: '权限范围',
  createdAt: '创建时间',
  revokedAt: '撤销时间',
  role: '项目角色',
  subject: '成员身份摘要',
  accepted: '已接受邀请',
  projectToken: '项目凭据',
  invitedBy: '邀请人',
  lineageVerified: '谱系已核验',
  status: '状态原值',
  baseline: '基线',
  candidate: '候选',
  summaryMetrics: '汇总指标',
  inputModelId: '输入模型版本',
  outputModelId: '输出模型版本',
  trainingJobId: '训练任务 ID',
  datasetVersionId: '数据版本',
  recipeId: '训练配方',
  thinkingPolicy: '思考策略',
  baselineJobId: '基线评测 ID',
  candidateJobId: '候选评测 ID',
  code: '错误码',
  errorNumber: '错误编号',
  causeCode: '根因代码',
  causeErrorNumber: '根因编号',
  stage: '阶段',
  message: '说明',
  nextAction: '下一步',
  evidenceState: '证据状态',
  retryable: '可重试',
  retryAction: '恢复动作',
  retryAfterSeconds: '建议等待秒数',
  exitCode: '退出码',
  traceId: 'Trace ID',
  requestId: '请求 ID',
  podUid: 'Pod UID',
  shardId: '分片 ID',
  observedAt: '观测时间',
  resourceReleasedAt: '资源释放时间',
  releasedAt: '释放时间',
  maxCompletionTokens: '最大输出 Token',
  completedCases: '已完成题数',
  totalCases: '总题数',
  score: '得分',
  observedModel: '实际模型',
  finish_reason: '结束原因',
  reply: '模型回答',
  effectiveMaxTokens: '实际输出上限（Token）',
  replyTruncated: '回答已截断',
  thinkingChars: '思考字符数',
  maxTokens: '回答 Token 上限',
  disableThinking: '关闭深度思考',
  enableThinking: '深度思考',
  preserveThinking: '保留历史思考',
  thinkingControlSupported: '支持深度思考控制',
  defaultThinkingEnabled: '默认开启思考',
  preserveThinkingSupported: '支持保留历史思考',
  defaultPreserveThinking: '默认保留历史思考',
  reasoning_content: '思考过程',
  reasoningTruncated: '思考内容已截断',
  seed: '随机种子',
  stop: '停止序列',
  presencePenalty: '存在惩罚',
  frequencyPenalty: '频率惩罚',
  responseId: '响应 ID',
  traceRef: '用例 Trace',
  prompt_tokens: '输入 Token',
  completion_tokens: '输出 Token',
  total_tokens: '总 Token',
  latencyMs: '耗时（ms）',
  receiptRef: '一次性回执',
  receiptExpiresAt: '回执有效期',
  manifestSha256: 'Manifest SHA-256',
  manifestVersion: 'Manifest 版本',
  versionId: '模型版本',
  modelVersionId: '模型版本',
  snapshotDigest: '题集摘要',
  benchmarkVersionId: '题集版本',
}
export function ChatNotice({ observation, t }: { observation: Row; t: import('./messages.js').Copy }) {
  if (!observation.replyTruncated) return null
  return h(
    'p',
    { role: 'status', className: 'pt-task-notice is-warning' },
    observation.finish_reason === 'length'
      ? t('回答达到长度限制。请在更多设置中留空或调高回答 Token 上限，也可以关闭深度思考后重试。')
      : t('回答超过本地显示上限，仅保留前 8,192 个字符。'),
  )
}
export function Facts({
  value,
  t,
  depth = 0,
}: {
  value: unknown
  t: import('./messages.js').Copy
  depth?: number
}): React.ReactElement | null {
  if (value === undefined || value === null) return h('span', { className: 'pt-observation-note' }, '—')
  if (typeof value !== 'object')
    return h('span', null, typeof value === 'boolean' ? t(value ? '是' : '否') : String(value))
  if (depth > 6) return h('span', null, '…')
  if (Array.isArray(value))
    return h(
      'div',
      null,
      ...value.map((v, i) =>
        h('div', { key: i, className: 'pt-evidence-item' }, h(Facts, { value: v, t, depth: depth + 1 })),
      ),
    )
  return h(
    'dl',
    { className: 'pt-observation-facts' },
    ...Object.entries(value)
      .filter(([k, v]) => v !== undefined && !['receiptRef', 'secretAvailable'].includes(k))
      .map(([k, v]) =>
        h(
          'div',
          { key: k },
          h('dt', null, t(labels[k] ?? k)),
          h(
            'dd',
            null,
            k === 'reasoning_content' && typeof v === 'string'
              ? h(
                  'details',
                  null,
                  h('summary', null, t('思考过程')),
                  h('pre', { className: 'pt-local-preview' }, v),
                )
              : h(Facts, { value: v, t, depth: depth + 1 }),
          ),
        ),
      ),
  )
}
export function Diagnostics({
  observation,
  query,
  projectId,
  workloadId,
  t,
}: {
  observation: Row
  query: (name: string, args: Row) => Promise<Row>
  projectId: string
  workloadId?: string
  t: import('./messages.js').Copy
}) {
  const [trace, setTrace] = useState<Row>(),
    [events, setEvents] = useState<Row>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const reason = observation.reason ?? observation.lastError,
    traceId = observation.traceId ?? observation.requestTrace?.traceId
  async function read(cursor?: number) {
    setBusy(true)
    try {
      const result = await query('list_failure_events', {
        projectId,
        ...(workloadId ? { workloadId } : traceId ? { traceId } : {}),
        ...(cursor ? { cursor } : {}),
        limit: 50,
      })
      if (live.current) {
        setEvents(result)
        setError('')
      }
    } catch {
      if (live.current) setError('故障事件读取失败，请重试。')
    } finally {
      if (live.current) setBusy(false)
    }
  }
  async function readTrace(offset = 0) {
    setBusy(true)
    try {
      const result = await query('read_workload_trace', { projectId, traceId, offset, limit: 25 })
      if (live.current) {
        setTrace(result)
        setError('')
      }
    } catch {
      if (live.current) setError('任务链路读取失败，请重试。')
    } finally {
      if (live.current) setBusy(false)
    }
  }
  return h(
    'section',
    { className: 'pt-task-card' },
    h('h3', null, t('诊断与追踪')),
    h(Facts, {
      value: {
        ...(typeof reason === 'string' ? { message: reason } : (reason ?? {})),
        traceId,
        requestTrace: observation.requestTrace,
        shards: observation.shards,
        diagnostics: observation.diagnostics,
        schedulingBlocker: observation.schedulingBlocker ?? observation.aggregate?.schedulingBlocker,
        modelArchive: observation.modelArchive ?? observation.aggregate?.modelArchive,
        resourceTime: observation.resourceTime,
      },
      t,
    }),
    h(
      'button',
      { type: 'button', className: 'pt-task-btn', disabled: busy, onClick: () => void read() },
      t(workloadId ? '查看本任务故障事件' : traceId ? '查看同 Trace 故障事件' : '查看项目故障事件'),
    ),
    /^[a-f0-9]{32}$/.test(traceId ?? '')
      ? h(
          'button',
          { type: 'button', className: 'pt-task-btn', disabled: busy, onClick: () => void readTrace() },
          t('查看关联任务链路'),
        )
      : null,
    busy ? h(Loading, { t, shape: trace || events ? 'inline' : 'log' }) : null,
    trace
      ? h(
          'div',
          null,
          h(Facts, { value: trace, t }),
          trace.nextOffset != null
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'pt-task-btn',
                  disabled: busy,
                  onClick: () => void readTrace(trace.nextOffset ?? 0),
                },
                t('下一页'),
              )
            : null,
        )
      : null,
    error ? h('p', { role: 'alert' }, t(error)) : null,
    events
      ? h(
          'div',
          null,
          h(Facts, { value: events.items, t }),
          events.items?.length === 0 ? h('p', null, t('未找到保留的故障事件；不代表没有历史失败。')) : null,
          events.nextCursor
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'pt-task-btn',
                  disabled: busy,
                  onClick: () => void read(events.nextCursor),
                },
                t('下一页'),
              )
            : null,
        )
      : null,
  )
}
export function ReleaseEvidence({ observation, t }: { observation: Row; t: import('./messages.js').Copy }) {
  return h(
    'section',
    { className: 'pt-task-card' },
    h('h3', null, t('资源回收')),
    h('p', { role: 'status' }, t(releaseConfirmed(observation) ? '资源释放已确认' : '资源释放待确认')),
    h(Facts, {
      value: {
        state: observation.state ?? observation.status,
        resourceReleasedAt: observation.resourceReleasedAt,
        releasedAt: observation.releasedAt,
        releaseRequested: observation.releaseRequested,
      },
      t,
    }),
  )
}
const bytes = (s: string) => Uint8Array.from(atob(s), (v) => v.charCodeAt(0))
export async function readSecret(
  ctx: import('@agnes/web-client').ClientContext,
  workspaceId: string,
  receiptRef: string,
  live: () => boolean,
) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['encrypt', 'decrypt'],
  )
  const raw = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)),
    publicKey = btoa(String.fromCharCode(...raw))
  if (!live()) return
  const res = serviceReply(
      await ctx.profile.services.query('posttrain.auth.receipt', {
        workspaceId,
        receiptRef,
        publicKey,
      }),
    ),
    r = res.output ?? res
  if (
    typeof r.key !== 'string' ||
    typeof r.iv !== 'string' ||
    typeof r.data !== 'string' ||
    typeof r.kind !== 'string' ||
    typeof r.expiresAt !== 'number'
  )
    throw Error('INVALID_RECEIPT')
  const key = await crypto.subtle.importKey(
    'raw',
    await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pair.privateKey, bytes(r.key)),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  )
  const text = new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes(r.iv), additionalData: new TextEncoder().encode(receiptRef) },
      key,
      bytes(r.data),
    ),
  )
  if (!Number.isFinite(r.expiresAt) || r.expiresAt <= Date.now()) throw Error('EXPIRED')
  return { text, kind: r.kind, expires: r.expiresAt }
}
export function ReceiptReveal({
  ctx,
  workspaceId,
  receipt,
  t,
}: {
  ctx: import('@agnes/web-client').ClientContext
  workspaceId: string
  receipt: Row
  t: import('./messages.js').Copy
}) {
  const live = useRef(true),
    timer = useRef<ReturnType<typeof setTimeout>>()
  const [value, setValue] = useState(''),
    [kind, setKind] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [expires, setExpires] = useState(0)
  async function reveal() {
    setBusy(true)
    setError('')
    try {
      const result = await readSecret(ctx, workspaceId, receipt.receiptRef ?? '', () => live.current)
      if (!live.current || !result) return
      if (result.kind === 'download' && new URL(result.text).protocol !== 'https:')
        throw Error('INVALID_DOWNLOAD')
      setKind(result.kind)
      setExpires(result.expires)
      setValue(result.text)
      timer.current = setTimeout(
        () => setValue(''),
        Math.max(0, Math.min(300000, result.expires - Date.now())),
      )
    } catch {
      if (live.current) setError('一次性回执已过期、已读取或无法验证，请核对原记录。')
    } finally {
      if (live.current) setBusy(false)
    }
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      clearTimeout(timer.current)
    }
  }, [])
  const anchor = h(
    'a',
    {
      href: value,
      download: true,
      rel: 'noopener noreferrer',
      className: 'pt-task-btn',
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        if (Date.now() >= expires) {
          event.preventDefault()
          setValue('')
        }
      },
    },
    t('下载产物'),
  )
  return !receipt?.receiptRef
    ? null
    : h(
        'section',
        { className: 'pt-task-card' },
        h('h3', null, t('一次性回执')),
        h('p', null, t('内容仅在当前登录的内存中短暂保留，离开或到期后清除。')),
        value
          ? kind === 'download'
            ? anchor
            : h(
                'div',
                null,
                h('textarea', { readOnly: true, value, 'aria-label': t('新项目凭据'), rows: 3 }),
                h(
                  'button',
                  { type: 'button', className: 'pt-task-btn', onClick: () => setValue('') },
                  t('隐藏凭据'),
                ),
              )
          : h(
              'button',
              { type: 'button', className: 'pt-task-btn', disabled: busy, onClick: () => void reveal() },
              busy ? h(Spinner) : null,
              t('读取一次性回执'),
            ),
        error ? h('p', { role: 'alert' }, t(error)) : null,
      )
}
