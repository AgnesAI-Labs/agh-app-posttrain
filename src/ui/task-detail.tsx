import { thinkingConflictHint } from './operation-feedback.js'
import { queueText, queueFull, activeQueue } from './queue.js'
import { TrainingCanvas } from './canvas/index.js'
import { Fragment } from 'react'
import { TaskActions } from './task-actions.js'
import { TaskMonitor } from './task-monitor.js'
import { TaskCases } from './task-cases.js'
import { useDetailAssembly } from './module-stage.js'
import { Loading } from './loading.js'
import { EventList } from './event-list.js'
import { Stats, ServiceOverview, EvaluationOverview, DiagnosticHint, duration, byteSize } from './insights.js'
import { scorerLabel } from './data-workflow.js'
import { BenchmarkImportPanel } from './benchmark-import-panel.js'
import { trainingOutputId } from './model-identity.js'
import { SampleChart } from './sample-chart.js'
import { TrainingOverview } from './training-panels.js'
import { createElement as h, useState } from 'react'
import { Icon } from '@agnes/web-ui'
import { statsFields } from './thinking-summary.js'
import { ModelResult, EvaluationDiagnostics, PlatformNotices } from './model-result.js'
import { Artifacts } from './artifacts.js'
import { ChatNotice, Facts, Diagnostics, ReleaseEvidence, ReceiptReveal } from './facts.js'
import { TrainingReceipt } from './receipt-details.js'
import { PhaseStream } from './phase-stream.js'
import { WorkloadSnapshot } from './compute-panel.js'
import { statusLabel, type Row } from './visual-model.js'
import {
  taskTimes,
  showProgress,
  activeStates,
  heartbeatActive,
  displayValue,
  deploymentLifetime,
} from './task-center-model.js'
import { useTaskObservation } from './use-task-observation.js'
export function TaskDetail({
  visual,
  ctx,
  row,
  entry,
  benchmarks = [],
  onResources,
  services = [],
  retryAssistance,
  workspaceId,
  readQuery,
  theme,
  t,
  onBack,
  onRefresh,
  onResume,
  onAction,
  onRecordAction,
  busy,
  checkingAccess,
  recordName,
  generation,
}: Pick<Parameters<typeof TaskActions>[0], 'row' | 'onRefresh' | 'onAction'> &
  Partial<Pick<Parameters<typeof TaskActions>[0], 'onRecordAction' | 'onResume'>> & {
    ctx: import('@agnes/web-client').ClientContext
    visual?: { operation?: React.ReactNode; onNew: () => void; onEvaluate: () => void }
    entry?: React.MutableRefObject<string | null>
    benchmarks?: Row[]
    services?: Row[]
    onResources?: () => void
    retryAssistance?: (r: Row) => void
    workspaceId: string
    readQuery: (key: string, args: Row) => Promise<Row>
    theme: string
    t: import('./messages.js').Copy
    onBack: () => void
    busy: boolean
    checkingAccess?: boolean
    recordName: (row: Row) => string
    generation: number
  }) {
  const [windowMinutes, setWindowMinutes] = useState(60),
    [stepSeconds, setStepSeconds] = useState(60),
    [metricFilter, setMetricFilter] = useState('')
  const [tab, setTab] = useState('overview'),
    [offset, setOffset] = useState(0),
    [caseFilter, setCaseFilter] = useState('all'),
    [round, setRound] = useState(''),
    [attempt, setAttempt] = useState(''),
    [reload, setReload] = useState(0)
  const {
    probe,
    overviewReady,
    pendingDetail,
    extra,
    failed,
    evidence,
    detail,
    observation,
    aggregate,
    progress,
    phase,
    lastAt,
    stale,
    reason,
    trainer,
    trainerSamples,
    trace,
    snapshot,
    terminal,
    gpuState,
    refreshGpu,
    clearExtra,
  } = useTaskObservation({
    visual: !!visual,
    ctx,
    row,
    workspaceId,
    readQuery,
    generation,
    tab,
    offset,
    round,
    attempt,
    reload,
    windowMinutes,
    stepSeconds,
    metricFilter,
  })
  const resultVersion =
    detail.result?.versionId ??
    detail.result?.platform?.model_version_id ??
    (row.kind === 'training' ? observation.outputModelId : undefined) ??
    trainingOutputId(row)
  const deliveryWaiting =
    !resultVersion &&
    reason?.code === 'model_registration_unconfirmed' &&
    reason.category === 'waiting' &&
    reason.retryAction === 'poll' &&
    !terminal
  const waitingCopy = terminal
    ? '任务已结束，尚无可用采样。'
    : !evidence
      ? '正在读取训练观测…'
      : deliveryWaiting
        ? '训练已结束，正在等待平台登记模型版本。'
        : phase === 'unknown'
          ? '提交结果待核对；请保留原请求，不要重复创建任务。'
          : phase === 'pending' || progress.phase === 'checking_data'
            ? '平台正在检查数据或等待调度，尚未产生训练步数。'
            : progress.phase === 'preparing_model'
              ? '正在准备模型与训练环境，等待训练器上报。'
              : progress.phase === 'delivering'
                ? '训练步数已完成，正在交付模型；任务尚未完成。'
                : '等待平台上报新的训练步数和 Loss 采样。'
  const progressCopy =
    progress.unit === 'bytes' && Number.isFinite(progress.completed) && Number.isFinite(progress.total)
      ? byteSize(Number(progress.completed)) + ' / ' + byteSize(Number(progress.total))
      : Number.isFinite(progress.completed) && Number.isFinite(progress.total)
        ? `${displayValue(progress.completed)} / ${displayValue(progress.total)} ${progress.unit === 'steps' ? t('步') : progress.unit === 'cases' ? t('题') : progress.unit === 'bytes' ? 'B' : ''}${row.kind === 'training' && !terminal && progress.phase === 'delivering' ? ' · ' + t('模型交付中') : ''}`
        : Number.isFinite(progress.percent)
          ? ''
          : t(row.kind === 'training' ? waitingCopy : '正在等待平台进度上报。')
  const button = (text: string, fn: () => void, primary = false) =>
    h(
      'button',
      {
        type: 'button',
        className: `pt-task-btn${primary ? ' is-primary' : ''}`,
        disabled: busy,
        onClick: fn,
      },
      t(text),
    )
  const field = (name: string, value: unknown) =>
    h(
      'div',
      { key: name },
      h(
        'dt',
        null,
        t(
          (
            {
              modelVersionId: '模型版本',
              benchmarkVersionId: '题集版本',
              deploymentId: '服务 ID',
              maxTokens: '回答 Token 上限',
              disableThinking: '关闭深度思考',
              enableThinking: '深度思考',
              preserveThinking: '保留历史思考',
              seed: '随机种子',
              stop: '停止序列',
              presencePenalty: '存在惩罚',
              frequencyPenalty: '频率惩罚',
              targetId: '服务目标',
              gpuModel: 'GPU 卡型',
              gpuCount: 'GPU 卡数',
              trainingObjective: '训练目标',
              updateMethod: '参数更新方式',
              modelName: '基础模型',
              datasetName: '训练数据集',
              projectName: '所属项目',
              goal: '业务目标',
              successCriteria: '验收条件',
              recipeId: '训练配方',
              framework: '推理框架',
              site: '站点',
              resourceProfile: '资源规格',
              contextLength: '上下文长度',
              ttlSec: '保留时间（秒）',
              caseLimit: '评测范围',
              size: '文件字节数',
              format: '数据格式',
            } as Record<string, string>
          )[name] ?? name,
        ),
      ),
      h(
        'dd',
        null,
        typeof value === 'string' && ['产物状态', '资源收尾'].includes(name)
          ? t(
              value === 'pending' && name === '产物状态'
                ? '等待模型登记'
                : value === 'platform-managed-unconfirmed'
                  ? '平台托管，回收待确认'
                  : statusLabel(value),
            )
          : displayValue(value),
      ),
    )
  const tabs =
    row.kind === 'training'
      ? [
          ['overview', '概览'],
          ['monitor', '训练监控'],
          ['logs', '日志'],
        ]
      : row.operation === 'deployment'
        ? [
            ['overview', '概览'],
            ['monitor', '资源监控'],
            ['logs', '日志'],
          ]
        : row.operation === 'evaluation'
          ? [
              ['overview', '概览'],
              ['cases', '逐题结果'],
              ['logs', '日志'],
            ]
          : [['overview', '概览']]
  const config: Row = { ...detail.configuration }
  if (
    row.operation === 'evaluation' ||
    row.operation === 'deployment' ||
    row.operation === 'freeze-benchmark'
  ) {
    config.benchmarkVersionId ??= observation.benchmarkVersionId ?? row.benchmarkVersionId
    config.targetId ??= observation.targetId ?? row.targetId
    config.modelVersionId ??= observation.modelVersionId ?? row.modelVersionId
  }
  const configRows = Object.entries(config)
    .filter(
      ([k, v]) =>
        !['projectId', 'modelId', 'datasetId'].includes(k) &&
        ['string', 'number', 'boolean'].includes(typeof v),
    )
    .slice(0, 16)
  const preparation = Object.entries(observation.weightPreparation ?? observation.progress ?? {})
    .filter(([, v]) => ['string', 'number'].includes(typeof v))
    .slice(0, 12)
  const traceId = aggregate.traceId ?? observation.traceId ?? detail.errorEvidence?.traceId ?? row.traceId
  const locale = ctx.locale.getSnapshot()
  const workload = row.kind === 'training' || row.operation === 'deployment' || row.operation === 'evaluation'
  const waiting =
    !terminal && ['waiting_resources', 'waiting_for_resources', 'queued', 'pending'].includes(phase)
  const serviceId = observation.deploymentId ?? config.deploymentId
  const serviceExpires = serviceId
    ? services?.find((r: Row) => r.deploymentId === serviceId)?.expiresAt
    : undefined
  const scorerId =
    observation.scorer ??
    config.scorer ??
    row.scorer ??
    (config.benchmarkVersionId
      ? benchmarks?.find((b: Row) => b.benchmarkVersionId === config.benchmarkVersionId)?.scorer
      : undefined)
  const scorer = typeof scorerId === 'string' ? scorerLabel(scorerId, t) : undefined
  const diagnostics =
    detail.errorEvidence ||
    reason ||
    traceId ||
    observation.requestTrace ||
    observation.shards ||
    row.workloadKind
      ? h(Diagnostics, {
          key: [row.key, traceId, phase, reason?.code].join('/'),
          workloadId: row.workloadKind ? row.remoteId : undefined,
          observation: {
            ...observation,
            reason: reason ?? detail.errorEvidence,
            traceId,
            requestTrace: observation.requestTrace ?? detail.errorEvidence?.requestTrace,
          },
          query: readQuery,
          projectId: row.projectId ?? '',
          t,
        })
      : null
  const summary =
      observation.summaryMetrics ?? (terminal && Number.isFinite(row.score) ? { score: row.score } : {}),
    partial = terminal && Object.keys(summary).length ? undefined : observation.partialMetrics,
    current = { ...observation, state: phase, terminal },
    queueMessage = workload && !stale ? queueText(current, t) : '',
    queueError = queueFull(detail, t),
    maxQueueWait = activeQueue(current)?.maxQueueWaitSeconds,
    lifetime = deploymentLifetime(current)
  const times = taskTimes(row, observation, phase)
  const endAt = times.finish ?? times.release ?? times.observed
  const syncedAt = detail.receivedAt ?? (row.local ? row.observedAt : undefined)
  const history = terminal && (row.operation === 'deployment' || row.operation === 'evaluation')
  const waitForOverview = tab === 'overview' || (tab === 'monitor' && row.kind === 'training')
  const detailRoot = useDetailAssembly(
    tab,
    failed || (waitForOverview ? !pendingDetail || (tab === 'overview' && overviewReady) : !!extra),
    entry,
  )
  const body = h(
    Fragment,
    null,
    tab === 'overview'
      ? h(
          'div',
          null,
          detail.benchmarkImportId
            ? h(BenchmarkImportPanel, {
                observation,
                projectId: row.projectId ?? '',
                importId: detail.benchmarkImportId ?? '',
                onAction,
                t,
              })
            : null,
          row.kind === 'model' && row.id && row.projectId
            ? h(ModelResult, { projectId: row.projectId, modelVersionId: row.id, query: readQuery, t })
            : null,
          pendingDetail &&
            !failed &&
            (row.remoteId && ['deployment', 'evaluation'].includes(row.operation ?? '')
              ? !overviewReady
              : !evidence?.receivedAt && (workload || !evidence))
            ? h(Loading, { t, shape: 'detail', label: t('正在读取任务详情…') })
            : row.kind === 'training'
              ? h(Stats, {
                  t,
                  items: [
                    [
                      '训练步数',
                      progress.completed != null && progress.total != null
                        ? progress.completed + ' / ' + progress.total
                        : progress.completed,
                    ],
                    ['Epoch', trainer.epoch],
                    ['Loss', trainer.last_loss != null ? displayValue(trainer.last_loss) : undefined],
                    [
                      '学习率',
                      trainer.trend?.at(-1)?.learning_rate != null
                        ? displayValue(trainer.trend.at(-1)?.learning_rate)
                        : undefined,
                    ],
                    ['输出版本', resultVersion?.slice(0, 8)],
                  ],
                })
              : row.operation === 'deployment'
                ? h(ServiceOverview, {
                    data: observation,
                    preparation: progress.preparation,
                    config,
                    t,
                    locale,
                    phase,
                    probe,
                    times,
                  })
                : row.operation === 'evaluation'
                  ? phase === 'prepared'
                    ? h('p', null, t('待确认，尚未提交。'))
                    : h(EvaluationOverview, {
                        t,
                        progress,
                        partial,
                        summary,
                        serviceExpires,
                        waiting,
                        data: observation,
                        config,
                        scorer,
                        terminal,
                      })
                  : row.kind === 'upload'
                    ? h(
                        'div',
                        { className: 'pt-task-metrics' },
                        metric(t('已上传字节'), detail.transferredBytes),
                        metric(t('文件字节数'), detail.size),
                        metric(
                          t('数据条数'),
                          detail.dataset?.samples ??
                            row.samples ??
                            (!evidence && !failed ? t('正在核验数据…') : undefined),
                        ),
                      )
                    : null,
          row.operation === 'evaluation' && terminal && row.remoteId
            ? h(
                'div',
                { className: 'pt-task-actions' },
                button('查看未通过的题目', () => {
                  clearExtra()
                  setOffset(0)
                  setCaseFilter('fail')
                  setTab('cases')
                }),
              )
            : null,
          row.stopHistory?.length
            ? h(
                'details',
                null,
                h('summary', null, t('停止服务请求')),
                ...row.stopHistory.map((stop) =>
                  h(
                    'p',
                    { key: stop.runId },
                    [
                      t(statusLabel(stop.phase ?? '')),
                      stop.updatedAt && new Date(stop.updatedAt).toLocaleString(locale),
                      stop.runId,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                ),
              )
            : null,
          row.kind === 'training' && resultVersion
            ? h(
                'section',
                { className: 'pt-task-card' },
                h('h3', null, t('训练结果')),
                h('p', null, t('输出模型版本'), ' · ', resultVersion),
              )
            : null,
          row.kind === 'training' && !pendingDetail
            ? h(TrainingOverview, {
                observation,
                terminal,
                receivedAt: detail.receivedAt,
                t,
                locale: ctx.locale.getSnapshot(),
              })
            : null,
          h(
            'div',
            { className: 'pt-task-detail-grid' },
            row.kind === 'training' && pendingDetail && !failed
              ? h(Loading, { shape: 'chart', t, label: t('正在读取训练观测…') })
              : row.kind === 'training'
                ? h(SampleChart, {
                    title: t('Loss 趋势'),
                    points: (trainer.trend ?? [])
                      .filter((p) => typeof p.loss === 'number')
                      .map((p: Row) => ({ x: p.step, y: p.loss })),
                    unit: 'Loss',
                    t,
                    live: !terminal && activeStates.has(phase) && !stale,
                    emptyCopy: t(waitingCopy),
                    sampleAt: trainer.log_updated_at,
                    retained: observation.samples_retained,
                    complete: terminal,
                  })
                : (preparation.length || observation.queue) &&
                    ['model-import', 'model-download'].includes(row.operation ?? '')
                  ? h(
                      'section',
                      { className: 'pt-task-card' },
                      h('h3', null, t(row.kind === 'upload' ? '上传与校验' : '资源准备')),
                      h('dl', null, ...preparation.map(([k, v]) => field(k, v))),
                      observation.queue
                        ? h(
                            'dl',
                            null,
                            field('排队位置', observation.queue.position),
                            field('预计等待秒数', observation.queue.estimatedWaitSeconds),
                          )
                        : null,
                    )
                  : null,
            ['dataset', 'upload'].includes(row.kind ?? '')
              ? h(
                  'section',
                  { className: 'pt-task-card' },
                  h('h3', null, t('数据概览')),
                  h(
                    'dl',
                    null,
                    field(
                      '数据格式',
                      row.format ??
                        detail.dataset?.format ??
                        detail.configuration?.format ??
                        detail.configuration?.trainingFormat,
                    ),
                    ...statsFields(
                      row.thinking_stats ?? detail.dataset?.thinking_stats ?? row.dataset?.thinking_stats,
                    ).map(([name, value]) => field(name, value)),
                    field(
                      '数据条数',
                      row.samples ??
                        detail.dataset?.samples ??
                        row.dataset?.samples ??
                        (!evidence && !failed && row.local ? t('正在核验数据…') : undefined),
                    ),
                    field(
                      '数据版本',
                      row.datasetId ?? detail.dataset?.id ?? (row.kind === 'dataset' ? row.id : undefined),
                    ),
                    typeof row.can_train === 'boolean'
                      ? field('可用于训练', t(row.can_train ? '是' : '否'))
                      : null,
                  ),
                  phase === 'invalid'
                    ? h(
                        'p',
                        { className: 'pt-task-notice is-warning' },
                        t('平台未通过数据校验。请核对原文件的格式与必填字段，修正后重新上传。'),
                      )
                    : null,
                )
              : row.operation === 'deployment' ||
                  row.operation === 'evaluation' ||
                  row.kind === 'model' ||
                  (!configRows.length &&
                    detail.caseCount == null &&
                    !detail.artifactsState &&
                    !detail.result?.versionId &&
                    !detail.resourceClosure)
                ? null
                : h(
                    'section',
                    { className: 'pt-task-card' },
                    h('h3', null, t('配置与版本')),
                    h(
                      'dl',
                      null,
                      ...configRows.map(([k, v]) =>
                        field(k, typeof v === 'boolean' ? t(v ? '是' : '否') : v),
                      ),
                      detail.caseCount != null ? field('题数', detail.caseCount) : null,
                      detail.artifactsState
                        ? field(
                            '产物状态',
                            resultVersion && detail.artifactsState === 'pending'
                              ? 'ready'
                              : detail.artifactsState,
                          )
                        : null,
                      resultVersion ? field('模型版本', resultVersion) : null,
                      detail.resourceClosure ? field('资源收尾', detail.resourceClosure) : null,
                    ),
                  ),
          ),
          row.kind === 'training' && ['succeeded', 'completed'].includes(phase)
            ? h(Artifacts, {
                projectId: row.projectId ?? '',
                jobId: row.remoteId,
                phase,
                query: readQuery,
                onAction,
                busy,
                t,
              })
            : null,
          row.operation === 'chat' ? h(ChatNotice, { observation, t }) : null,
          h(ReceiptReveal, {
            key: observation.receiptRef ?? 'none',
            ctx,
            workspaceId,
            receipt: observation,
            t,
          }),
          row.operation === 'stop-deployment' || row.operation === 'lease-release'
            ? h(ReleaseEvidence, { observation, t })
            : null,
          row.kind === 'training'
            ? h(TrainingReceipt, {
                configuration: detail.configuration,
                result: detail.result,
                observation,
                t,
                locale: ctx.locale.getSnapshot(),
              })
            : h(
                'details',
                { open: row.operation === 'chat' ? true : undefined },
                h('summary', null, t('完整配置与结果回执')),
                h(Facts, {
                  value: { configuration: detail.configuration, result: detail.result, observation },
                  t,
                }),
              ),
          detail.lastError && !queueError
            ? h(
                'p',
                { role: 'status', className: 'pt-task-notice is-warning' },
                detail.lastError === 'thinking_stop_sequence_conflict'
                  ? t(thinkingConflictHint)
                  : [
                      t('本地任务记录更新失败'),
                      detail.observedAt && new Date(detail.observedAt).toLocaleString(locale),
                      detail.lastError,
                    ]
                      .filter(Boolean)
                      .join(' · '),
              )
            : null,
        )
      : tab === 'monitor'
        ? h(TaskMonitor, {
            trainerSamples,
            row,
            observation,
            extra,
            failed,
            progress,
            phase,
            stale,
            terminal,
            gpuState,
            refreshGpu,
            resultVersion,
            t,
            locale,
            round,
            attempt,
            windowMinutes,
            stepSeconds,
            metricFilter,
            setRound,
            setAttempt,
            setWindowMinutes,
            setStepSeconds,
            setMetricFilter,
          })
        : tab === 'logs'
          ? h(EventList, {
              extra: extra ?? (failed ? { unavailable: true } : undefined),
              t,
              locale,
              offset,
              next: setOffset,
              failed: phase === 'failed',
            })
          : h(TaskCases, {
              extra,
              caseResults: observation.caseResults,
              partial: observation.caseResultsPartial,
              failed,
              terminal,
              phase,
              scorer,
              caseFilter,
              setCaseFilter,
              offset,
              setOffset,
              t,
              button,
            }),
  )
  return h(
    'section',
    { ref: detailRoot, className: workload ? 'pt-task-detail ptx-compact' : 'pt-task-detail' },
    h(
      'button',
      { type: 'button', className: 'pt-task-back', onClick: onBack },
      h(Icon, { name: 'arrow-left', size: 16 }),
      t('返回列表'),
    ),
    h(
      'header',
      { className: 'pt-task-heading' },
      h(
        'div',
        null,
        h(
          'h2',
          null,
          recordName(
            row.operation === 'evaluation'
              ? {
                  ...row,
                  benchmarkName: row.benchmarkName ?? observation.benchmarkName,
                  benchmarkVersionId: config.benchmarkVersionId,
                  modelVersionId: config.modelVersionId,
                }
              : row,
          ),
        ),
        h(
          'p',
          null,
          workload
            ? h(
                'code',
                { title: row.remoteId ?? row.id },
                t(row.local && !row.remoteId ? '本地请求 · {id}' : '任务 ID · {id}', {
                  id: String(row.remoteId ?? row.id).slice(0, 8),
                }),
              )
            : null,
          h(
            'span',
            { className: `pt-task-status is-${phase}` },
            t(deliveryWaiting ? '等待模型登记' : statusLabel(phase)),
          ),
          history
            ? endAt
              ? h(
                  'span',
                  null,
                  t(times.finish ? '结束时间' : times.release ? '资源释放时间' : '终态观测时间'),
                  ' ',
                  new Date(endAt).toLocaleString(locale),
                )
              : null
            : h('span', null, lastAt ? new Date(lastAt).toLocaleString(locale) : t('尚未取得观测')),
          history && syncedAt
            ? h('span', null, t('同步时间'), ' ', new Date(syncedAt).toLocaleString(locale))
            : null,
        ),
      ),
      h(TaskActions, {
        row,
        detail,
        observation,
        phase:
          (pendingDetail || failed) &&
          row.remoteId &&
          (row.operation === 'evaluation' || row.operation === 'deployment')
            ? 'checking'
            : phase,
        resultVersion,
        deliveryWaiting,
        button,
        onAction,
        onRecordAction,
        onRefresh,
        onResume,
        setReload,
      }),
    ),
    row.assistanceId && ctx.profile.handoffs && retryAssistance && !busy
      ? h(
          'div',
          { className: 'pt-task-notice is-warning' },
          h('span', null, t('尚未确认跟踪会话。重试仅启动 Agent 协助，会使用模型额度，不会重复提交任务。')),
          button('重试 Agent 协助', () => retryAssistance(row)),
        )
      : null,
    row.workloadKind ? h(WorkloadSnapshot, { row, t, aggregate }) : null,
    row.retired
      ? h(
          'p',
          { role: 'status', className: 'pt-task-notice' },
          t('旧能力已停用，仅展示保存的历史记录；不再执行或轮询旧接口。'),
          row.savedPhase ? t('保存时状态：{phase}', { phase: t(statusLabel(row.savedPhase)) }) : null,
        )
      : null,
    failed
      ? h(
          'p',
          { role: 'status', className: 'pt-task-notice is-warning' },
          t('最新观测暂不可用；保留上次数据，请重试。'),
        )
      : null,
    visual
      ? null
      : h(
          'nav',
          { 'aria-label': t('任务详情'), className: 'pt-task-detail-tabs' },
          ...tabs.map(([id, label]) =>
            h(
              'button',
              {
                key: id,
                type: 'button',
                'aria-current': tab === id ? 'page' : undefined,
                onClick: () => {
                  if (id !== tab) clearExtra()
                  setTab(id)
                  setOffset(0)
                },
              },
              t(label),
            ),
          ),
        ),
    row.kind === 'training' && phase === 'succeeded' && resultVersion && (detail.projectId ?? row.projectId)
      ? detail.result?.qualityWarnings?.length
        ? h(PlatformNotices, { training: true, t, warnings: detail.result.qualityWarnings })
        : h(ModelResult, {
            key: [row.projectId, resultVersion, reload].join(':'),
            projectId: String(detail.projectId ?? row.projectId),
            modelVersionId: resultVersion,
            query: readQuery,
            t,
            warningsOnly: true,
          })
      : null,
    row.operation === 'evaluation' && tab === 'overview'
      ? h(EvaluationDiagnostics, { value: observation.thinkingDiagnostics, t })
      : null,
    queueError ? h('p', { role: 'alert', className: 'pt-task-notice is-warning' }, queueError) : null,
    !visual && queueMessage
      ? h('p', { role: 'status', className: 'pt-observation-note' }, queueMessage)
      : null,
    !visual &&
      !queueMessage &&
      tab === 'overview' &&
      phase !== 'prepared' &&
      phase !== 'invalid' &&
      !(row.operation === 'evaluation' && terminal) &&
      !(row.operation === 'deployment' && pendingDetail && progress.percent === null) &&
      showProgress(phase, terminal, progress)
      ? h(PhaseStream, {
          active: !terminal && heartbeatActive(phase, progress.phase) && !stale && !!lastAt,
          percent: progress.percent,
          label: t(
            terminal
              ? statusLabel(phase)
              : deliveryWaiting
                ? '等待模型登记'
                : statusLabel(progress.phase ?? phase),
          ),
          caption: progressCopy,
          qualifier:
            row.kind === 'training'
              ? t('训练步数')
              : row.operation === 'deployment'
                ? t('权重准备（不代表服务就绪）')
                : undefined,
          tone: !deliveryWaiting && ['failed', 'unknown', 'rejected'].includes(phase) ? 'warning' : 'normal',
          theme,
        })
      : null,
    workload && reason ? h(DiagnosticHint, { reason, phase, t }) : null,
    !visual && waiting && workload && onResources ? button('查看资源与任务', onResources) : null,
    diagnostics
      ? h('details', { className: 'ptx-diagnostics' }, h('summary', null, t('技术诊断')), diagnostics)
      : null,
    row.operation === 'deployment' && waiting
      ? h(
          'p',
          { className: 'pt-observation-note' },
          t('排队期间不消耗服务保留时间，获得资源后开始计时。'),
          maxQueueWait != null ? ' ' + t('最长排队时间') + ' ' + duration(maxQueueWait, t) : null,
          lifetime.atRisk && lifetime.remaining !== null
            ? h(
                'strong',
                null,
                ' ',
                t('预计等待时间超过排队剩余时限。'),
                ' ',
                duration(lifetime.remaining, t),
              )
            : null,
        )
      : null,
    !failed &&
      (checkingAccess ||
        (pendingDetail && overviewReady && evidence?.receivedAt && tab === 'overview') ||
        (tab !== 'monitor' && extra?.refreshing))
      ? h(Loading, { t, label: t('正在刷新，保留上次结果。') })
      : null,
    tab !== 'overview' && extra?.unavailable
      ? h(
          'p',
          { className: 'pt-task-notice is-warning', role: 'alert' },
          t('最新观测暂不可用；保留上次数据，请重试。'),
        )
      : null,
    visual && row.kind === 'training'
      ? h(TrainingCanvas, {
          operation: visual.operation,
          dark: theme === 'dark',
          english: locale === 'en',
          t,
          job: {
            ...visual,
            scope: {
              projectId: detail.projectId ?? row.projectId,
              jobId: detail.remoteId ?? row.remoteId,
              ...(round || observation.round_id ? { round_id: round || observation.round_id } : {}),
              ...(attempt
                ? { attempt_id: attempt }
                : (!round || round === observation.round_id) && observation.attempt_id
                  ? { attempt_id: observation.attempt_id }
                  : {}),
            },
            trace,
            snapshot,
            readQuery,
            row,
            config,
            phase,
            progress,
            trainer,
            observation,
            terminal,
            stale,
            resultVersion,
            tab,
            changeTab: (id: string) => {
              if (tab !== id) clearExtra()
              setTab(id)
              setOffset(0)
            },
            content: body,
            title: recordName(row),
            busy,
            onAction,
          },
        })
      : body,
  )
}
function metric(label: string, value: unknown) {
  return h('div', { key: label }, h('span', null, label), h('strong', null, displayValue(value)))
}
