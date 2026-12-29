import { isThinkingPolicy, thinkingPolicyLabels } from '../contracts/thinking-policy.js'
import { Loading } from './loading.js'
import { TrainerBoard } from './observation-board.js'
import { Stats } from './insights.js'
import { TrainingGpu } from './training-gpu.js'
import { createElement as h } from 'react'
import { SampleChart } from './sample-chart.js'
import { displayValue } from './task-center-model.js'
import { statusLabel } from './visual-model.js'
import type { Row } from './view-data.js'
const labels: Record<string, string> = {
  epoch: '当前 Epoch',
  epoch_total: '总 Epoch',
  epoch_step: '本轮步数',
  epoch_steps_total: '本轮总步数',
  step_seconds_p50: '步耗时 P50',
  estimated_finish_at: '预计完成时间',
  as_of: '进度采样时间',
  unavailable_reason: '估时不可用原因',
  global_step: '训练步数',
  total_steps: '总步数',
  percent: '训练百分比',
  learning_rate: '学习率',
  num_train_epochs: '训练 Epoch 配置',
  per_device_train_batch_size: '单卡批量大小',
  max_steps: '最大训练步数',
  lora_rank: 'LoRA Rank',
  grad_norm: '梯度范数',
  loss: 'Loss',
  step: '采样步数',
  bytes: '已处理字节',
  total_bytes: '总字节数',
  bytes_downloaded: '已下载字节',
  bytes_uploaded: '已上传字节',
  speed_bps: '传输速度',
  duration_seconds: '耗时',
  elapsed_seconds: '已用时间',
  duration: '耗时',
  seconds: '秒数',
  sample_count: '采样数',
  cache_hit: '缓存命中',
  reused: '复用',
  method: '观测方法',
  measurement_method: '观测方法',
  source: '来源',
  unit: '单位',
  startedAt: '开始时间',
  finishedAt: '结束时间',
  observedAt: '观测时间',
  count: '计数',
}
const availability: Record<string, string> = {
  available: '可用',
  unavailable: '不可用',
  fresh: '最新采样',
  historical: '历史采样',
  stale: '采样过期',
  missing: '缺测',
  ok: '正常',
  partial: '部分数据',
}
const gpuReasons: Record<string, string> = {
  gpu_observation_pending: 'GPU 采样尚未就绪',
  stage_window_unconfirmed: 'GPU 阶段时间尚未确认',
  gpu_identity_unconfirmed: 'GPU 设备身份尚未确认',
  recent_window_only: '仅取得部分历史采样',
}
const units: Record<string, string> = {
  轮询间隔: 's',
  采样间隔: 's',
  step_seconds_p50: 's',
  bytes: 'B',
  total_bytes: 'B',
  bytes_downloaded: 'B',
  bytes_uploaded: 'B',
  speed_bps: 'B/s',
  duration_seconds: 's',
  elapsed_seconds: 's',
  duration: 's',
  seconds: 's',
  percent: '%',
}
const events: Record<string, string> = {
  training_workspace_capacity_verified: '工作空间检查',
  training_model_input_ready: '模型输入准备',
  model_export_progress: '模型导出',
  training_publish_manifest_scanned: '发布清单检查',
  validate_source: '归档校验',
  upload_cos: '归档上传',
  training_archive_committed: '归档提交',
  model_registered: '模型登记',
  trainer_plan_observed: '训练计划观测',
  trainer_observed: '训练器观测',
  trainer_step_observed: '训练步数观测',
  trainer_metric: '训练器指标',
}
function date(value: unknown, locale?: string) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(locale)
    : '—'
}
function value(key: string, v: unknown, t: import('./messages.js').Copy, locale?: string) {
  if (v === undefined || v === null) return '—'
  if (/(?:_at|At)$/.test(key) || key === 'estimated_finish_at') return date(v, locale)
  if (typeof v === 'boolean') return t(v ? '是' : '否')
  return `${displayValue(v)}${units[key] ? ' ' + units[key] : ''}`
}
function facts(entries: [string, unknown][], t: import('./messages.js').Copy, locale?: string) {
  return h(
    'dl',
    { className: 'pt-observation-facts' },
    ...entries.map(([key, v]) =>
      h('div', { key }, h('dt', null, t(labels[key] ?? key)), h('dd', null, value(key, v, t, locale))),
    ),
  )
}
function sampleTable(points: Row[], t: import('./messages.js').Copy) {
  return points.length
    ? h(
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
              ...['采样步数', 'Loss', '学习率', '观测时间'].map((k) => h('th', { key: k }, t(k))),
            ),
          ),
          h(
            'tbody',
            null,
            ...points.map((p) =>
              h(
                'tr',
                { key: p.step },
                h('td', null, displayValue(p.step)),
                h('td', null, displayValue(p.loss)),
                h('td', null, displayValue(p.learning_rate)),
                h('td', null, p.observedAt ?? '—'),
              ),
            ),
          ),
        ),
      )
    : h('p', { className: 'pt-observation-note' }, t('尚未上报'))
}
function card(title: string, content: React.ReactNode, t: import('./messages.js').Copy) {
  return h('section', { className: 'pt-task-card' }, h('h3', null, t(title)), content)
}
export function TelemetryDetails({
  details,
  t,
  locale,
}: {
  details: Row
  t: import('./messages.js').Copy
  locale?: string
}) {
  const entries = Object.entries(details ?? {}).filter(
    ([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v),
  ) as [string, unknown][]
  return entries.length ? facts(entries, t, locale) : null
}
export function TrainingOverview({
  observation: o,
  terminal = false,
  receivedAt,
  t,
  locale,
}: {
  observation: Row
  terminal?: boolean
  receivedAt?: string
  t: import('./messages.js').Copy
  locale?: string
}) {
  const device = typeof o.gpu === 'object' ? o.gpu : undefined,
    a = o.aggregate ?? {},
    p = o.progress ?? {},
    trainer = o.trainer_summary ?? {},
    stage = a.stageProgress,
    telemetry = o.telemetry ?? {},
    stages = a.stages ?? o.stages ?? []
  const counters = [
    'epoch',
    'epoch_total',
    'epoch_step',
    'epoch_steps_total',
    'step_seconds_p50',
    'estimated_finish_at',
  ].map((k) => [k, p[k] ?? (k === 'epoch' ? trainer.epoch : undefined)] as [string, unknown])
  if (isThinkingPolicy(o.thinkingPolicy))
    counters.unshift(['思考策略', t(thinkingPolicyLabels[o.thinkingPolicy])])
  return h(
    'div',
    { className: 'pt-training-observation' },
    h(
      'div',
      { className: 'pt-observation-grid' },
      card(
        '训练进度详情',
        h(
          'div',
          null,
          facts(
            counters.filter(([, v]) => v != null),
            t,
            locale,
          ),
          !terminal && p.unavailable_reason && p.unavailable_reason !== 'training_complete'
            ? h('p', { className: 'pt-observation-note' }, t('估时不可用原因') + ' · ' + p.unavailable_reason)
            : null,
        ),
        t,
      ),
      card(
        '阶段进度',
        stage
          ? h(
              'div',
              null,
              h(
                'p',
                { className: 'pt-stage-heading' },
                t(statusLabel(stage.phase ?? a.phase ?? o.phase ?? 'unknown')),
              ),
              h(
                'strong',
                { className: 'pt-stage-count' },
                `${displayValue(stage.completed)} / ${displayValue(stage.total)} ${stage.unit ?? ''}`,
              ),
              typeof stage.percent === 'number'
                ? h(
                    'div',
                    {
                      className: 'pt-stage-meter',
                      role: 'meter',
                      'aria-label': t('阶段进度'),
                      'aria-valuemin': 0,
                      'aria-valuemax': 100,
                      'aria-valuenow': Math.min(100, Math.max(0, stage.percent)),
                    },
                    h('span', { style: { width: Math.min(100, Math.max(0, stage.percent)) + '%' } }),
                  )
                : null,
              h(
                'small',
                null,
                typeof stage.percent === 'number'
                  ? `${displayValue(stage.percent)}%`
                  : t('阶段百分比暂未上报'),
              ),
              h(
                'p',
                { className: 'pt-observation-note' },
                t('观测时间') + ' · ' + date(stage.observedAt, locale),
              ),
            )
          : stages.length
            ? h(
                'div',
                null,
                ...stages.map((s: Row, i: number) =>
                  h(
                    'p',
                    { key: i },
                    t(events[s.stage ?? ''] ?? statusLabel(s.stage ?? s.name ?? '—')),
                    ' · ',
                    t(statusLabel(s.phase ?? s.state ?? 'unknown')),
                  ),
                ),
              )
            : h(
                'p',
                { className: 'pt-observation-note' },
                t(
                  terminal
                    ? '任务已结束，可展开查看已完成阶段与归档历史。'
                    : '平台尚未上报输入、导出或归档阶段进度。',
                ),
              ),
        t,
      ),
    ),
    h(
      'details',
      { className: 'pt-observation-disclosure' },
      h('summary', null, t('查看观测来源与数据状态')),
      h(
        'div',
        { className: 'pt-observation-grid' },
        card(
          '观测来源与时间',
          facts(
            [
              ['Trainer 数据', t(o.trainer_state === 'available' ? '可用' : '尚未上报')],
              ['Trainer 来源', o.reported_trainer_source ?? o.trainer_source],
              [
                '数据读取来源',
                o.trainer_source === 'native_workflow_logs' ? t('原生训练日志') : o.trainer_source,
              ],
              ['Trainer 采样时间', trainer.log_updated_at ? date(trainer.log_updated_at, locale) : null],
              ['进度采样时间', p.as_of ? date(p.as_of, locale) : null],
              ['平台观测时间', a.observedAt ? date(a.observedAt, locale) : null],
              [
                '最近成功观测',
                a.lastSuccessfulObservationAt ? date(a.lastSuccessfulObservationAt, locale) : null,
              ],
              ['最近请求', receivedAt ? date(receivedAt, locale) : null],
              ['轮询间隔', a.pollAfterSeconds ?? o.poll_after_seconds],
              ['缺测原因', o.availabilityReason],
            ],
            t,
            locale,
          ),
          t,
        ),
        card(
          'GPU 分配与采集',
          facts(
            [
              ['GPU 状态', device?.state ? t(statusLabel(device.state)) : null],
              ['设备数量', device?.device_count],
              ['GPU 观测时间', device?.observed_at ? date(device.observed_at, locale) : null],
              ['GPU 缺测原因', a.gpuAvailabilityReason],
              ['遥测状态', t(availability[telemetry.status ?? ''] ?? telemetry.status ?? '—')],
              ['遥测来源', telemetry.source],
              ['遥测采样时间', telemetry.observed_at ? date(telemetry.observed_at, locale) : null],
              ['遥测缺测原因', telemetry.reason],
            ],
            t,
            locale,
          ),
          t,
        ),
      ),
    ),
    h(
      'details',
      { className: 'pt-observation-disclosure' },
      h('summary', null, t('查看输入、导出与归档观测')),
      stages.length
        ? h(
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
                  ...['阶段', '状态', '开始时间', '结束时间', '观测时间', '计数'].map((k) =>
                    h('th', { key: k }, t(k)),
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                ...stages.map((s: Row, i: number) =>
                  h(
                    'tr',
                    { key: i },
                    h('td', null, t(events[s.stage ?? ''] ?? statusLabel(s.stage ?? s.name ?? '—'))),
                    h('td', null, t(statusLabel(s.phase ?? s.state ?? 'unknown'))),
                    h('td', null, date(s.startedAt, locale)),
                    h('td', null, date(s.finishedAt, locale)),
                    h('td', null, date(s.observedAt, locale)),
                    h('td', null, displayValue(s.count)),
                  ),
                ),
              ),
            ),
          )
        : null,
      Object.keys(telemetry.phases ?? {}).length
        ? h(
            'div',
            { className: 'pt-telemetry-grid' },
            ...Object.entries(telemetry.phases ?? {}).map(([name, e]: [string, Row]) =>
              h(
                'section',
                { className: 'pt-telemetry-event', key: name },
                h('h4', null, t(events[name] ?? name)),
                h('time', null, date(e.timestamp, locale)),
                h('p', { className: 'pt-observation-note' }, t(statusLabel(e.phase ?? e.event ?? ''))),
                h(TelemetryDetails, { details: e.details ?? {}, t, locale }),
              ),
            ),
          )
        : h('p', { className: 'pt-observation-note' }, t('暂无阶段测量；不会用任务耗时推算进度。')),
    ),
  )
}
export function TrainingMonitor({
  trainerSamples,
  observation: o,
  resultVersion,
  progress,
  gpu,
  gpuState,
  onRefreshGpu,
  terminal = false,
  attempt,
  t,
  locale,
  live = false,
}: {
  observation: Row
  trainerSamples: number | string
  resultVersion?: string
  progress?: Row
  gpu?: Row
  gpuState?: Row
  onRefreshGpu: () => void
  terminal?: boolean
  attempt?: string
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  const gpuStage = gpu?.stage as Row | undefined
  const trainer = attempt
      ? ((o.attempts ?? []).find((v: Row) => v.attempt_id === attempt)?.trainer_summary ?? {})
      : (o.trainer_summary ?? {}),
    trend = trainer.trend ?? [],
    evaluation = trainer.evaluation ?? [],
    latest = trend.at(-1),
    options = trainer.effective_options ?? {}
  const metricPoints = (key: string) =>
    trend.filter((p: Row) => typeof p[key] === 'number').map((p: Row) => ({ x: p.step, y: p[key] }))
  return h(
    'div',
    { className: 'pt-training-monitor' },
    h(Stats, {
      t,
      items: [
        [
          '训练步数',
          progress?.total != null && progress?.completed != null
            ? progress.completed + ' / ' + progress.total
            : (trainer.global_step ?? latest?.step),
        ],
        ['当前 Epoch', trainer.epoch],
        [
          'Loss',
          (trainer.last_loss ?? latest?.loss) != null
            ? displayValue(trainer.last_loss ?? latest?.loss)
            : undefined,
        ],
        ['学习率', latest?.learning_rate != null ? displayValue(latest.learning_rate) : undefined],
        ['训练器采样数', typeof trainerSamples === 'number' ? trainerSamples : t(trainerSamples)],
        ['输出版本', resultVersion ? String(resultVersion).slice(0, 8) : undefined],
      ],
    }),
    h(TrainerBoard, { t, trainer, gpu, gpuPending: gpuState?.loading, terminal }),
    trend.length || gpu?.devices?.length
      ? h(
          'small',
          { className: 'pt-observation-note' },
          t('悬停或使用方向键查看采样。训练曲线按步数联动，GPU 曲线按时间联动。'),
        )
      : null,
    h(
      'div',
      { className: 'ptx-tools' },
      h(
        'button',
        { type: 'button', className: 'pt-task-btn', onClick: onRefreshGpu, disabled: gpuState?.loading },
        t('刷新 GPU 监控'),
      ),
      gpuState?.loading && gpu ? h(Loading, { t, label: t('正在刷新，保留上次采样。') }) : null,
    ),
    h(
      'details',
      { className: 'ptx-more' },
      h('summary', null, t('训练器指标')),
      h(
        'div',
        { className: 'pt-observation-grid' },
        h(SampleChart, {
          title: t('学习率采样'),
          variant: 'bar',
          live,
          points: metricPoints('learning_rate'),
          unit: t('学习率'),
          t,
          locale,
          complete: terminal,
          sampleAt: trainer.log_updated_at,
        }),
        evaluation.length
          ? h(SampleChart, {
              title: t('训练器评估 Loss'),
              variant: 'scatter',
              live,
              points: evaluation
                .filter((p) => typeof p.loss === 'number')
                .map((p: Row) => ({ x: p.step, y: p.loss })),
              unit: t('训练器内部评估采样，不是基准评测结果。'),
              t,
              locale,
              complete: terminal,
              sampleAt: trainer.log_updated_at,
            })
          : null,
      ),
      h(
        'details',
        { className: 'pt-observation-disclosure' },
        h('summary', null, t('查看训练器采样明细')),
        h('h4', null, t('训练 Loss')),
        trainer.trainWindow
          ? h(
              'p',
              { className: 'pt-observation-note' },
              (locale === 'en' ? 'Retention window · ' : '保留窗口 · ') + trainer.trainWindow,
            )
          : null,
        trainer.downsampled
          ? h(
              'p',
              { className: 'pt-observation-note' },
              locale === 'en' ? 'Partial or downsampled series' : '曲线展示部分采样或降采样结果',
            )
          : null,
        sampleTable(trend, t),
        evaluation.length ? h('h4', null, t('训练器评估 Loss')) : null,
        evaluation.length && trainer.evaluationWindow
          ? h(
              'p',
              { className: 'pt-observation-note' },
              (locale === 'en' ? 'Retention window · ' : '保留窗口 · ') + trainer.evaluationWindow,
            )
          : null,
        sampleTable(evaluation, t),
      ),
    ),
    h(
      'details',
      { className: 'pt-observation-disclosure' },
      h('summary', null, t('查看 Trainer 生效参数')),
      Object.keys(options).length
        ? facts(Object.entries(options), t, locale)
        : h('p', { className: 'pt-observation-note' }, t('平台尚未返回训练器生效参数。')),
    ),
    gpuState?.retrying
      ? h(
          'p',
          { role: 'status', className: 'pt-observation-note' },
          t('任务已结束，正在限时补查迟到的 GPU 采样。'),
        )
      : null,
    gpuState?.exhausted
      ? h(
          'p',
          { role: 'status', className: 'pt-observation-note' },
          t('自动补查已结束，可手动刷新 GPU 监控；已有历史采样仍保留。'),
        )
      : null,
    gpu?.unavailable
      ? h(
          'p',
          { role: 'status', className: 'pt-task-notice is-warning' },
          t('GPU 监控暂时无法刷新，保留已有采样。'),
        )
      : gpu?.retained
        ? h(
            'p',
            { role: 'status', className: 'pt-observation-note' },
            t('当前采样窗口暂缺，显示上次取得的历史采样。'),
          )
        : null,
    gpuState?.loading && !gpu
      ? null
      : h(
          'details',
          {
            className: 'ptx-more',
            open: gpu?.unavailable || gpu?.retained || !gpu?.devices?.length || undefined,
          },
          h('summary', null, t('GPU 采样状态')),
          card(
            'GPU 采样状态',
            facts(
              [
                ['采集状态', t(availability[gpu?.status ?? ''] ?? gpu?.status ?? '—')],
                ['采样质量', t(availability[gpu?.quality ?? ''] ?? gpu?.quality ?? '—')],
                [
                  '来源',
                  gpu?.source
                    ? ((
                        {
                          training_pod_nvidia_smi: t('训练容器 NVIDIA-SMI'),
                          runner_nvml: t('Runner NVML'),
                          dcgm_prometheus: t('DCGM / Prometheus'),
                        } as Row
                      )[gpu.source] ?? gpu.source)
                    : null,
                ],
                ['最新采样时间', gpu?.latestSampleAt ? date(gpu.latestSampleAt, locale) : null],
                ['采样间隔', gpu?.stepSeconds],
                [
                  '缺测原因',
                  gpu?.reasonCodes
                    ?.map((code: string) => t(gpuReasons[code] ?? 'GPU 采样信息暂不完整，请查看诊断详情。'))
                    .join(' · '),
                ],
                ['GPU 阶段', gpuStage?.stage ? t(statusLabel(gpuStage.stage)) : null],
                ['GPU 执行阶段', gpuStage?.phase ? t(statusLabel(gpuStage.phase)) : null],
                ['GPU 阶段状态', gpuStage?.state ? t(statusLabel(gpuStage.state)) : null],
                ['GPU 阶段开始', gpuStage?.startedAt ? date(gpuStage.startedAt, locale) : null],
                ['GPU 阶段结束', gpuStage?.finishedAt ? date(gpuStage.finishedAt, locale) : null],
              ],
              t,
              locale,
            ),
            t,
          ),
          gpu?.reasonCodes?.length
            ? h(
                'details',
                null,
                h('summary', null, t('GPU 诊断详情')),
                h('code', null, gpu.reasonCodes.join(' · ')),
              )
            : null,
          gpu && h(TrainingGpu, { gpu, t, locale, live }),
        ),
    Array.isArray(o.aggregate?.metrics) && o.aggregate.metrics.length
      ? card(
          '平台最新指标',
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
                  ...['指标', '数值', '单位', '采样步数', '观测时间', '来源', '设备'].map((k) =>
                    h('th', { key: k }, t(k)),
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                ...o.aggregate.metrics.map((m: Row, i: number) =>
                  h(
                    'tr',
                    { key: i },
                    h('td', null, m.name),
                    h('td', null, displayValue(m.value)),
                    h('td', null, m.unit ?? '—'),
                    h('td', null, displayValue(m.step)),
                    h('td', null, date(m.observedAt, locale)),
                    h('td', null, m.source ?? '—'),
                    h('td', null, m.deviceRef ?? '—'),
                  ),
                ),
              ),
            ),
          ),
          t,
        )
      : null,
  )
}
