import { useDetailAssembly } from './module-stage.js'
import { Loading } from './loading.js'
import { DeviceBoard, metricTitle, serviceMetrics } from './observation-board.js'
import { EventList } from './event-list.js'
import {
  Stats,
  ServiceOverview,
  EvaluationOverview,
  DiagnosticHint,
  duration,
  byteSize,
  localTime,
  Fields,
} from './insights.js'
import { scorerLabel } from './data-workflow.js'
import { BenchmarkImportPanel } from './benchmark-import-panel.js'
import { trainingOutputId } from './model-identity.js'
import { SampleChart } from './sample-chart.js'
import { TrainingOverview, TrainingMonitor } from './training-panels.js'
import { createElement as h, useState } from 'react'
import { Icon } from '@agnes/web-ui'
import { ModelResult } from './model-result.js'
import { Artifacts } from './artifacts.js'
import { Facts, Diagnostics, ReleaseEvidence, ReceiptReveal } from './facts.js'
import { TrainingReceipt } from './receipt-details.js'
import { PhaseStream } from './phase-stream.js'
import { WorkloadSnapshot } from './compute-panel.js'
import { statusLabel, type Row } from './visual-model.js'
import {
  category,
  showProgress,
  activeStates,
  heartbeatActive,
  displayValue,
  deploymentLifetime,
} from './task-center-model.js'
import { useTaskObservation } from './use-task-observation.js'
export function TaskDetail({
  ctx,
  row,
  entry,
  benchmarks,
  onResources,
  services,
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
  recordName,
  generation,
}: any) {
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
    terminal,
    gpuState,
    refreshGpu,
    clearExtra,
  } = useTaskObservation({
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
  const deliveryWaiting =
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
      ? byteSize(progress.completed) + ' / ' + byteSize(progress.total)
      : Number.isFinite(progress.completed) && Number.isFinite(progress.total)
        ? `${displayValue(progress.completed)} / ${displayValue(progress.total)} ${progress.unit === 'steps' ? t('步') : progress.unit === 'cases' ? t('题') : progress.unit === 'bytes' ? 'B' : ''}${row.kind === 'training' && !terminal && progress.phase === 'delivering' ? ' · ' + t('模型交付中') : ''}`
        : Number.isFinite(progress.percent)
          ? ''
          : t(row.kind === 'training' ? waitingCopy : '正在等待平台进度上报。')
  const button = (text: string, fn: () => void, primary = false) =>
    h(
      'button',
      { type: 'button', className: `pt-task-btn${primary ? ' is-primary' : ''}`, disabled: busy, onClick: fn },
      t(text),
    )
  const field = (name: string, value: any) =>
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
            } as Row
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
  if (row.operation === 'evaluation' || row.operation === 'deployment' || row.operation === 'freeze-benchmark') {
    config.benchmarkVersionId ??= observation.benchmarkVersionId ?? row.benchmarkVersionId
    config.targetId ??= observation.targetId ?? row.targetId
    config.modelVersionId ??= observation.modelVersionId ?? row.modelVersionId
  }
  const configRows = Object.entries(config)
    .filter(
      ([k, v]) =>
        !['projectId', 'modelId', 'datasetId'].includes(k) && ['string', 'number', 'boolean'].includes(typeof v),
    )
    .slice(0, 16)
  const preparation = Object.entries(observation.weightPreparation ?? observation.progress ?? {})
    .filter(([, v]) => ['string', 'number'].includes(typeof v))
    .slice(0, 12)
  const traceId = aggregate.traceId ?? observation.traceId ?? detail.errorEvidence?.traceId ?? row.traceId
  const locale = ctx.locale.getSnapshot()
  const workload = row.kind === 'training' || row.operation === 'deployment' || row.operation === 'evaluation'
  const waiting = !terminal && ['waiting_resources', 'waiting_for_resources', 'queued', 'pending'].includes(phase)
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
    detail.errorEvidence || reason || traceId || observation.requestTrace || observation.shards || row.workloadKind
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
          projectId: row.projectId,
          t,
        })
      : null
  const selectedCases = (extra?.items ?? []).filter((r: Row) => caseFilter === 'all' || r.verdict === caseFilter)
  const summary =
      observation.summaryMetrics ?? (terminal && Number.isFinite(row.score) ? { score: row.score } : {}),
    partial = terminal && Object.keys(summary).length ? undefined : observation.partialMetrics,
    lifetime = deploymentLifetime(observation),
    resultVersion = detail.result?.versionId ?? detail.result?.platform?.model_version_id ?? trainingOutputId(row)
  const waitForOverview = tab === 'overview' || (tab === 'monitor' && row.kind === 'training')
  const detailRoot = useDetailAssembly(tab, failed || (waitForOverview ? !pendingDetail : !!extra), entry)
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
        h('h2', null, recordName(row)),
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
          h('span', null, lastAt ? new Date(lastAt).toLocaleString(ctx.locale.getSnapshot()) : t('尚未取得观测')),
        ),
      ),
      h(
        'div',
        { className: 'pt-task-actions' },
        row.kind === 'model'
          ? button('退役版本', () =>
              onAction('model-release', {
                request: { operation: 'model-release', projectId: row.projectId, modelVersionId: row.id },
              }),
            )
          : null,
        row.kind === 'model'
          ? button('下载产物', () =>
              onAction('artifact-sign', {
                request: { operation: 'artifact-sign', projectId: row.projectId, modelVersionId: row.id },
              }),
            )
          : null,
        !row.local && !row.retired && row.kind === 'training' && activeStates.has(phase)
          ? button('取消项目训练', () =>
              onAction('training-cancel', {
                request: { operation: 'training-cancel', projectId: row.projectId, jobId: row.remoteId },
              }),
            )
          : null,
        !row.local && !row.retired && row.operation === 'evaluation' && activeStates.has(phase)
          ? button('取消项目评测', () =>
              onAction('evaluation-cancel', {
                request: { operation: 'evaluation-cancel', projectId: row.projectId, cloudJobId: row.remoteId },
              }),
            )
          : null,
        row.operation === 'evaluation' && activeStates.has(phase)
          ? button('调整并发', () =>
              onAction(
                'evaluation-scale',
                { request: { operation: 'evaluation-scale', projectId: row.projectId, cloudJobId: row.remoteId } },
                {
                  projectId: row.projectId,
                  jobId: row.remoteId,
                  allocated: observation.shards?.allocatedShards ?? observation.allocatedShards,
                  desired: observation.shards?.desiredShards ?? observation.desiredShards,
                  maximum: observation.shards?.maxShards ?? observation.maxShards,
                },
              ),
            )
          : null,
        !row.local &&
          !row.retired &&
          row.operation === 'deployment' &&
          [
            'pending',
            'accepted',
            'queued',
            'allocating',
            'starting',
            'running',
            'preparing',
            'failed',
            'ready',
          ].includes(phase)
          ? button('停止服务', () =>
              onAction('stop', {
                request: { operation: 'stop-deployment', projectId: row.projectId, deploymentId: row.remoteId },
              }),
            )
          : null,
        !row.local && !row.retired && row.operation === 'deployment' && phase === 'ready'
          ? button('试聊', () =>
              onAction('chat', {
                request: { operation: 'chat', projectId: row.projectId, deploymentId: row.remoteId },
              }),
            )
          : null,
        row.kind === 'training' && ['succeeded', 'completed'].includes(phase) && resultVersion
          ? button(
              '部署此模型版本',
              () =>
                onAction('deployment', {
                  request: {
                    operation: 'deployment',
                    projectId: row.projectId,
                    modelVersionId: resultVersion,
                    ttlSec: 1800,
                  },
                }),
              true,
            )
          : null,
        row.operation === 'deployment' && phase === 'ready'
          ? button(
              '评测此服务',
              () =>
                onAction('evaluation', {
                  request: {
                    operation: 'evaluation',
                    projectId: row.projectId,
                    ...(row.local ? { deploymentRunId: row.runId } : { deploymentId: row.remoteId }),
                  },
                }),
              true,
            )
          : null,
        row.kind === 'upload' && phase === 'ready' && detail.dataset?.format === 'benchmark-cases-v1'
          ? button(
              '创建评测题集',
              () =>
                onAction('freeze', {
                  request: {
                    operation: 'freeze-benchmark',
                    projectId: row.projectId,
                    datasetVersionId: detail.dataset?.id,
                    name: detail.name,
                  },
                }),
              true,
            )
          : null,
        button('刷新状态', () => {
          onRefresh()
          setReload((n) => n + 1)
        }),
        phase === 'prepared' && row.local && !row.retired ? button('继续确认', onResume, true) : null,
        row.kind === 'model'
          ? button(
              '部署',
              () =>
                onAction('deployment', {
                  request: { operation: 'deployment', projectId: row.projectId, modelVersionId: row.id },
                }),
              true,
            )
          : null,
        row.kind === 'benchmark' && row.phase === 'ready'
          ? button(
              '创建评测题集',
              () =>
                onAction('freeze', {
                  request: {
                    operation: 'freeze-benchmark',
                    projectId: row.projectId,
                    localBenchmarkRunId: row.runId,
                    name: row.name,
                  },
                }),
              true,
            )
          : null,
        row.local &&
          !row.retired &&
          phase === 'unknown' &&
          !deliveryWaiting &&
          ['training', 'cloud'].includes(row.kind)
          ? button('核对原提交', () =>
              onRecordAction(
                row.kind === 'training' ? 'posttrain_training_reconcile' : 'posttrain_cloud_execute',
                {
                  runId: row.runId,
                  specDigest: row.specDigest,
                  ...(row.kind === 'training'
                    ? { platformDefaults: row.platformDefaults ?? true }
                    : { reconcile: true }),
                },
              ),
            )
          : null,
        row.local &&
          !row.retired &&
          row.operation === 'evaluation' &&
          ['queued', 'running', 'accepted'].includes(phase)
          ? button('取消评测', () =>
              onRecordAction('posttrain_cloud_cancel', { runId: row.runId, specDigest: row.specDigest }),
            )
          : null,
        row.local &&
          !row.retired &&
          ['unknown', 'accepted', 'queued', 'running', 'uploading', 'verifying', 'starting'].includes(phase)
          ? button('核对任务', () =>
              onRecordAction(
                ['training', 'upload'].includes(row.kind)
                  ? 'posttrain_execution_status'
                  : 'posttrain_cloud_status',
                { runId: row.runId },
              ),
            )
          : null,
        row.local && !row.retired && row.kind === 'training' && ['accepted', 'queued', 'running'].includes(phase)
          ? button('取消任务', () =>
              onRecordAction('posttrain_training_cancel', {
                runId: row.runId,
                specDigest: row.specDigest,
                platformDefaults: row.platformDefaults ?? true,
              }),
            )
          : null,
        row.local &&
          !row.retired &&
          row.operation === 'deployment' &&
          [
            'pending',
            'accepted',
            'queued',
            'allocating',
            'ready',
            'running',
            'starting',
            'preparing',
            'failed',
          ].includes(phase)
          ? button('停止服务', () =>
              onAction('stop', {
                request: { operation: 'stop-deployment', projectId: row.projectId, deploymentRunId: row.runId },
              }),
            )
          : null,
        row.local && !row.retired && row.operation === 'lease-acquire' && phase === 'active'
          ? button('释放资源', () =>
              onAction('release', {
                request: { operation: 'lease-release', projectId: row.projectId, leaseRunId: row.runId },
              }),
            )
          : null,
        row.local && !row.retired && row.operation === 'deployment' && phase === 'ready'
          ? button('试聊', () =>
              onAction('chat', {
                request: { operation: 'chat', projectId: row.projectId, deploymentRunId: row.runId },
              }),
            )
          : null,
      ),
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
        )
      : null,
    failed
      ? h(
          'p',
          { role: 'status', className: 'pt-task-notice is-warning' },
          t('最新观测暂不可用；保留上次数据，请重试。'),
        )
      : null,
    h(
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
    tab === 'overview' &&
      phase !== 'prepared' &&
      phase !== 'invalid' &&
      !(row.operation === 'evaluation' && terminal) &&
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
    waiting && workload && onResources ? button('查看资源与任务', onResources) : null,
    diagnostics
      ? h('details', { className: 'ptx-diagnostics' }, h('summary', null, t('技术诊断')), diagnostics)
      : null,
    row.operation === 'deployment' &&
      lifetime.remaining !== null &&
      !['expired', 'released', 'deleted', 'failed', 'stopped'].includes(phase) &&
      lifetime.atRisk
      ? h(
          'p',
          {
            role: lifetime.atRisk ? 'alert' : 'status',
            className: `pt-task-notice${lifetime.atRisk ? ' is-warning' : ''}`,
          },
          t(
            lifetime.atRisk
              ? '预计排队时间已超过剩余有效期；此请求可能在就绪前到期。请等待原请求结束后调整保留时间。'
              : '服务有效期包含排队与启动时间。',
          ),
          ' ',
          duration(lifetime.remaining, t),
        )
      : null,
    tab !== 'overview' && extra?.unavailable
      ? h(
          'p',
          { className: 'pt-task-notice is-warning', role: 'alert' },
          t('最新观测暂不可用；保留上次数据，请重试。'),
        )
      : null,
    tab === 'overview'
      ? h(
          'div',
          null,
          detail.benchmarkImportId
            ? h(BenchmarkImportPanel, {
                observation,
                projectId: row.projectId,
                importId: detail.benchmarkImportId,
                onAction,
                t,
              })
            : null,
          row.kind === 'model'
            ? h(ModelResult, { projectId: row.projectId, modelVersionId: row.id, query: readQuery, t })
            : null,
          pendingDetail && !failed && (workload || !evidence)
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
                        ? displayValue(trainer.trend.at(-1).learning_rate)
                        : undefined,
                    ],
                    ['输出版本', resultVersion?.slice(0, 8)],
                  ],
                })
              : row.operation === 'deployment'
                ? h(ServiceOverview, { data: observation, config, t, locale, phase, probe })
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
                    points: (trainer.trend ?? []).map((p: Row) => ({ x: p.step, y: p.loss })),
                    unit: 'Loss',
                    t,
                    live: !terminal && activeStates.has(phase) && !stale,
                    emptyCopy: t(waitingCopy),
                    sampleAt: trainer.log_updated_at,
                    retained: observation.samples_retained,
                    complete: terminal,
                  })
                : row.operation === 'deployment' && observation.queue
                  ? h(Fields, {
                      title: '排队信息',
                      t,
                      items: [
                        ['排队位置', observation.queue.position],
                        ['预计等待秒数', observation.queue.estimatedWaitSeconds],
                      ],
                    })
                  : (preparation.length || observation.queue) &&
                      ['model-import', 'model-download'].includes(row.operation)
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
            ['dataset', 'upload'].includes(row.kind)
              ? h(
                  'section',
                  { className: 'pt-task-card' },
                  h('h3', null, t('数据概览')),
                  h(
                    'dl',
                    null,
                    field('数据格式', row.format ?? detail.dataset?.format ?? detail.configuration?.format),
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
                      ...configRows.map(([k, v]) => field(k, typeof v === 'boolean' ? t(v ? '是' : '否') : v)),
                      detail.caseCount != null ? field('题数', detail.caseCount) : null,
                      detail.artifactsState ? field('产物状态', detail.artifactsState) : null,
                      detail.result?.versionId ? field('模型版本', detail.result.versionId) : null,
                      detail.resourceClosure ? field('资源收尾', detail.resourceClosure) : null,
                    ),
                  ),
          ),
          row.kind === 'training' && ['succeeded', 'completed'].includes(phase)
            ? h(Artifacts, {
                projectId: row.projectId,
                jobId: row.remoteId,
                phase,
                query: readQuery,
                onAction,
                busy,
                t,
              })
            : null,
          h(ReceiptReveal, { key: observation.receiptRef ?? 'none', ctx, workspaceId, receipt: observation, t }),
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
                null,
                h('summary', null, t('完整配置与结果回执')),
                h(Facts, {
                  value: { configuration: detail.configuration, result: detail.result, observation },
                  t,
                }),
              ),
          detail.lastError
            ? h('p', { role: 'status', className: 'pt-task-notice is-warning' }, detail.lastError)
            : null,
        )
      : tab === 'monitor'
        ? h(
            'div',
            null,
            row.kind === 'training'
              ? h(
                  'div',
                  { className: 'pt-task-observation-select' },
                  h(
                    'label',
                    null,
                    t('训练轮次'),
                    h(
                      'select',
                      { value: round, onChange: (e: any) => setRound(e.target.value) },
                      h('option', { value: '' }, t('最新轮次')),
                      ...(observation.rounds ?? []).map((r: Row) =>
                        h('option', { key: r.round_id, value: r.round_id }, r.ordinal ?? r.round_id),
                      ),
                    ),
                  ),
                  h(
                    'label',
                    null,
                    t('执行尝试'),
                    h(
                      'select',
                      { value: attempt, onChange: (e: any) => setAttempt(e.target.value) },
                      h('option', { value: '' }, t('最新尝试')),
                      ...(observation.attempts ?? []).map((a: Row) =>
                        h('option', { key: a.attempt_id, value: a.attempt_id }, a.state ?? a.attempt_id),
                      ),
                    ),
                  ),
                )
              : null,
            extra?.refreshing ? h(Loading, { t, label: t('正在刷新，保留上次采样。') }) : null,
            row.kind !== 'training' && extra?.reasonCodes?.length
              ? h('p', { className: 'pt-task-notice' }, extra.reasonCodes.join(' · '))
              : null,
            row.operation === 'deployment'
              ? h(
                  'div',
                  { className: 'pt-task-actions' },
                  h(
                    'label',
                    null,
                    t('监控窗口'),
                    h(
                      'select',
                      { value: windowMinutes, onChange: (e: any) => setWindowMinutes(Number(e.target.value)) },
                      ...[15, 60, 360, 1440].map((v) => h('option', { key: v, value: v }, v + ' min')),
                    ),
                  ),
                  h(
                    'label',
                    null,
                    t('采样聚合间隔'),
                    h(
                      'select',
                      { value: stepSeconds, onChange: (e: any) => setStepSeconds(Number(e.target.value)) },
                      ...[45, 60, 300, 900, 3600].map((v) => h('option', { key: v, value: v }, v + ' s')),
                    ),
                  ),
                  h(
                    'label',
                    null,
                    t('指标'),
                    h(
                      'select',
                      { value: metricFilter, onChange: (e: any) => setMetricFilter(e.target.value) },
                      h('option', { value: '' }, t('全部指标')),
                      ...serviceMetrics.map((v) => h('option', { key: v, value: v }, metricTitle(v, t))),
                    ),
                  ),
                  null,
                )
              : null,
            row.operation === 'deployment' && extra?.readinessProbe
              ? h(Stats, {
                  t,
                  items: [
                    [
                      '健康探测耗时',
                      Number.isFinite(extra.readinessProbe.latencyMs)
                        ? extra.readinessProbe.latencyMs + ' ms'
                        : undefined,
                    ],
                    ['观测时间', localTime(extra.readinessProbe.observedAt, locale)],
                    ['来源', extra.readinessProbe.source],
                  ],
                })
              : null,
            row.operation === 'deployment' && extra?.readinessProbe
              ? h(
                  'details',
                  null,
                  h('summary', null, t('健康探测（非请求 P95/P99）')),
                  h(Facts, { value: extra.readinessProbe, t }),
                )
              : null,
            row.operation === 'evaluation' ? h(Facts, { value: extra, t }) : null,
            row.kind === 'training'
              ? h(TrainingMonitor, {
                  observation,
                  resultVersion: attempt || round ? undefined : resultVersion,
                  progress: attempt || round ? undefined : progress,
                  gpu: gpuState?.value,
                  gpuState,
                  onRefreshGpu: refreshGpu,
                  terminal,
                  attempt,
                  t,
                  live: !terminal && heartbeatActive(phase, progress.phase) && !stale,
                  locale: ctx.locale.getSnapshot(),
                })
              : !extra && !failed
                ? h(Loading, { t, shape: 'chart', label: t('正在读取监控采样…') })
                : extra?.series?.some((s: Row) => s.samples?.length) || extra?.devices?.length
                  ? h(DeviceBoard, { gpu: extra!, t })
                  : h(
                      'p',
                      { className: 'pt-task-empty', role: 'status' },
                      t(extra?.unavailable || failed ? '读取失败，请重试。' : '暂无可用采样；缺测不按零值绘制。'),
                    ),
          )
        : tab === 'logs'
          ? h(EventList, {
              extra: extra ?? (failed ? { unavailable: true } : undefined),
              t,
              locale,
              offset,
              next: setOffset,
              failed: phase === 'failed',
            })
          : h(
              'section',
              { className: 'pt-task-card' },
              scorer ? h('p', null, t('评分器'), ' · ', scorer) : null,
              h('p', { className: 'pt-observation-note' }, t('评分未通过不等于执行失败。')),
              h(
                'p',
                { className: 'pt-observation-note' },
                t('此视图不展示题干和参考答案，请按用例 ID 对照原题集。'),
              ),
              h(
                'div',
                { className: 'pt-task-actions' },
                ...[
                  ['all', '全部'],
                  ['pass', '通过'],
                  ['fail', '未通过'],
                  ['error', '执行错误'],
                  ['skipped', '已跳过'],
                ].map(([id, label]) =>
                  h(
                    'button',
                    {
                      key: id,
                      type: 'button',
                      className: 'pt-task-btn',
                      'aria-pressed': caseFilter === id,
                      onClick: () => setCaseFilter(id),
                    },
                    t(label),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'pt-task-table-scroll' },
                h(
                  'table',
                  null,
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      ...['用例', '评分结果', '模型回答', '耗时（ms）', 'Token 与诊断'].map((label) =>
                        h('th', { key: label }, t(label)),
                      ),
                    ),
                  ),
                  h(
                    'tbody',
                    null,
                    ...selectedCases.map((r: Row) =>
                      h(
                        'tr',
                        { key: r.caseId },
                        h('td', null, r.caseId),
                        h(
                          'td',
                          null,
                          t(
                            ({ pass: '通过', fail: '未通过', error: '执行错误', skipped: '已跳过' } as Row)[
                              r.verdict
                            ] ?? r.verdict,
                          ),
                          r.score != null ? h('small', null, t('得分'), ' ', displayValue(r.score)) : null,
                          typeof r.reason === 'string' && r.reason ? h('small', null, r.reason) : null,
                        ),
                        h('td', { className: 'pt-task-answer' }, r.responseText || '—'),
                        h('td', null, displayValue(r.latencyMs)),
                        h(
                          'td',
                          null,
                          displayValue(r.usage?.total_tokens),
                          h(
                            'details',
                            null,
                            h('summary', null, t('查看诊断')),
                            h(Facts, {
                              value: {
                                reason: r.reason,
                                score: r.score,
                                observedModel: r.observedModel,
                                finish_reason: r.finish_reason,
                                usage: r.usage,
                                responseId: r.responseId,
                                traceRef: r.traceRef,
                                shardId: r.shardId,
                              },
                              t,
                            }),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                selectedCases.length
                  ? null
                  : !extra && !failed
                    ? h(Loading, { t, shape: 'list', label: t('正在读取逐题结果…') })
                    : h(
                        'p',
                        { role: 'status' },
                        t(
                          !extra || extra.unavailable
                            ? '读取失败，请重试。'
                            : extra?.items?.length
                              ? '本页没有匹配的用例。'
                              : phase === 'failed'
                                ? '任务失败，未取得逐题结果。'
                                : !terminal
                                  ? '等待平台返回逐题结果。'
                                  : '暂无逐题结果。',
                        ),
                      ),
                h(
                  'div',
                  { className: 'pt-task-actions' },
                  offset > 0 ? button('第一页', () => setOffset(0)) : null,
                  extra?.nextOffset !== undefined && extra.nextOffset !== null
                    ? button('下一页', () => setOffset(extra.nextOffset))
                    : null,
                ),
              ),
            ),
  )
}
function metric(label: string, value: any) {
  return h('div', { key: label }, h('span', null, label), h('strong', null, displayValue(value)))
}
