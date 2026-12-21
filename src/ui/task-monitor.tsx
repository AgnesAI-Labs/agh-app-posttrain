import { createElement as h } from 'react'
import type { Row } from './visual-model.js'
import { DeviceBoard, metricTitle, serviceMetrics } from './observation-board.js'
import { Loading } from './loading.js'
import { Stats, localTime } from './insights.js'
import { Facts } from './facts.js'
import { TrainingMonitor } from './training-panels.js'
import { heartbeatActive } from './task-center-model.js'
import type { Copy } from './messages.js'
import type { useTaskObservation } from './use-task-observation.js'

type Props = Pick<
  ReturnType<typeof useTaskObservation>,
  | 'trainerSamples'
  | 'extra'
  | 'observation'
  | 'failed'
  | 'progress'
  | 'phase'
  | 'stale'
  | 'terminal'
  | 'gpuState'
  | 'refreshGpu'
> & {
  row: Row
  resultVersion?: string
  t: Copy
  locale: string
  round: string
  attempt: string
  windowMinutes: number
  stepSeconds: number
  metricFilter: string
  setRound: (id: string) => void
  setAttempt: (id: string) => void
  setWindowMinutes: (minutes: number) => void
  setStepSeconds: (seconds: number) => void
  setMetricFilter: (filter: string) => void
}
export function TaskMonitor({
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
}: Props) {
  return h(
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
              {
                value: round,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => setRound(e.target.value),
              },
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
              {
                value: attempt,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => setAttempt(e.target.value),
              },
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
          { className: 'pt-task-actions pt-monitor-filters' },
          h(
            'label',
            null,
            t('监控窗口'),
            h(
              'select',
              {
                value: windowMinutes,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => setWindowMinutes(Number(e.target.value)),
              },
              ...[15, 60, 360, 1440].map((v) => h('option', { key: v, value: v }, v + ' min')),
            ),
          ),
          h(
            'label',
            null,
            t('采样聚合间隔'),
            h(
              'select',
              {
                value: stepSeconds,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => setStepSeconds(Number(e.target.value)),
              },
              ...[45, 60, 300, 900, 3600].map((v) => h('option', { key: v, value: v }, v + ' s')),
            ),
          ),
          h(
            'label',
            null,
            t('指标'),
            h(
              'select',
              {
                value: metricFilter,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => setMetricFilter(e.target.value),
              },
              h('option', { value: '' }, t('全部指标')),
              ...serviceMetrics.map((v) => h('option', { key: v, value: v }, metricTitle(v, t))),
            ),
          ),
          null,
        )
      : null,
    row.operation === 'deployment' && extra?.rangeEnd
      ? h(
          'p',
          { className: 'pt-observation-note' },
          t('历史监控窗口截至'),
          ' ',
          localTime(extra.rangeEnd, locale),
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
          trainerSamples,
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
          locale,
        })
      : !extra && !failed
        ? h(Loading, { t, shape: 'chart', label: t('正在读取监控采样…') })
        : extra?.series?.some((s: Row) => Array.isArray(s.samples) && s.samples.length) ||
            extra?.devices?.length
          ? h(DeviceBoard, { gpu: extra, t })
          : h(
              'p',
              { className: 'pt-task-empty', role: 'status' },
              t(extra?.unavailable || failed ? '读取失败，请重试。' : '暂无可用采样；缺测不按零值绘制。'),
            ),
  )
}
