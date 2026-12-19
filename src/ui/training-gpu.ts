import { required } from '../contracts/required.js'
import { createElement as h, useId, useState } from 'react'
import { SampleChart } from './sample-chart.js'
import { useMetricMotion } from './metric-motion.js'
import { displayValue } from './task-center-model.js'
import type { Row } from './view-data.js'
const metrics = [
  ['util_percent', 'GPU 利用率', '%'],
  ['fb_used_mib', '已用显存', 'MiB'],
  ['fb_free_mib', '可用显存', 'MiB'],
  ['fb_total_mib', '总显存', 'MiB'],
  ['temperature_c', 'GPU 温度', '°C'],
  ['power_w', 'GPU 功耗', 'W'],
]
const points = (values: unknown) =>
  Array.isArray(values)
    ? values
        .filter(
          (p) =>
            typeof p?.value === 'number' && Number.isFinite(p.value) && Number.isFinite(Date.parse(p.at)),
        )
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    : []
const timeX = (list: Row[], at: string) => {
  const first = Date.parse(list[0]?.at ?? ''),
    last = Date.parse(list.at(-1)?.at ?? '')
  return last > first ? 10 + ((Date.parse(at) - first) / (last - first)) * 300 : 160
}
const clock = (at: string, locale?: string) =>
  at && Number.isFinite(Date.parse(at)) ? new Date(at).toLocaleTimeString(locale) : '—'
function Counts({
  device,
  keys,
  t,
}: {
  device: Row & { metrics?: Record<string, unknown> }
  keys: string[]
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  return h(
    'small',
    { className: 'pt-gpu-sample-count-inline' },
    t('采样数') +
      ' · ' +
      keys
        .map(
          (key: string) =>
            `${t(metrics.find(([name]) => name === key)?.[1] ?? key)} ${displayValue(device.sampleCountByMetric?.[key] ?? points(device.metrics?.[key]).length)}`,
        )
        .join(' · '),
  )
}
function Gauge({
  device,
  t,
  locale,
  live,
}: {
  device: Row & { metrics?: Record<string, unknown> }
  keys?: string[]
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  const samples = points(device.metrics?.util_percent),
    last = samples.at(-1),
    valid = last && last.value >= 0 && last.value <= 100,
    motion = useMetricMotion(!!live && !!valid),
    id = 'pt-gauge-' + useId().replaceAll(':', ''),
    circumference = 2 * Math.PI * 45,
    title = `${device.deviceRef} · ${t('GPU 利用率')} (%)`
  return h(
    'section',
    { ref: motion.ref, className: 'pt-task-card pt-gpu-gauge' },
    h('h3', null, title),
    h(
      'div',
      { className: 'pt-gauge-layout' },
      h(
        'svg',
        { viewBox: '0 0 120 120', role: 'img', 'aria-label': title, className: 'pt-metric-gauge' },
        h('circle', { cx: 60, cy: 60, r: 45, className: 'pt-gauge-track' }),
        valid
          ? h('circle', {
              cx: 60,
              cy: 60,
              r: 45,
              className: 'pt-gauge-value',
              transform: 'rotate(-90 60 60)',
              strokeDasharray: circumference,
              strokeDashoffset: circumference * (1 - last.value / 100),
            })
          : null,
        motion.moving
          ? h(
              'g',
              { 'aria-hidden': true },
              h(
                'defs',
                null,
                h(
                  'mask',
                  { id },
                  h('circle', {
                    cx: 60,
                    cy: 60,
                    r: 45,
                    fill: 'none',
                    stroke: 'white',
                    strokeWidth: 10,
                    transform: 'rotate(-90 60 60)',
                    strokeDasharray: circumference,
                    strokeDashoffset: circumference * (1 - last.value / 100),
                  }),
                ),
              ),
              h('circle', { cx: 60, cy: 60, r: 45, mask: `url(#${id})`, className: 'pt-gauge-particles' }),
            )
          : null,
        h(
          'text',
          { x: 60, y: 62, textAnchor: 'middle', className: 'pt-gauge-number' },
          displayValue(last?.value),
        ),
        h('text', { x: 60, y: 79, textAnchor: 'middle' }, '%'),
      ),
      h(
        'div',
        null,
        h('p', { className: 'pt-observation-note' }, t('最新采样时间') + ' · ' + clock(last?.at, locale)),
        last && !valid
          ? h('p', { className: 'pt-observation-note' }, t('采样超出百分比范围，暂不绘制仪表。'))
          : null,
        h('small', { className: 'pt-gpu-sample-count-inline' }, t('利用率历史采样')),
        h(
          'svg',
          { viewBox: '0 0 320 70', role: 'img', 'aria-label': t('利用率历史采样'), className: 'pt-gpu-mini' },
          ...samples
            .filter((p) => p.value >= 0 && p.value <= 100)
            .map((p, i) =>
              h(
                'rect',
                {
                  key: i,
                  x: timeX(samples, p.at) - 3,
                  y: 60 - Math.min(100, Math.max(0, p.value)) * 0.5,
                  width: Math.max(0.5, Math.min(14, 320 / Math.max(1, samples.length) - 1)),
                  height: Math.min(100, Math.max(0, p.value)) * 0.5,
                  className: 'pt-mini-bar',
                },
                h('title', null, clock(p.at, locale) + ' · ' + p.value + '%'),
              ),
            ),
        ),
        h(Counts, { device, keys: ['util_percent'], t }),
      ),
    ),
  )
}
function Memory({
  device,
  t,
  locale,
  live,
}: {
  device: Row & { metrics?: Record<string, unknown> }
  keys?: string[]
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  const used = points(device.metrics?.fb_used_mib),
    free = points(device.metrics?.fb_free_mib),
    total = points(device.metrics?.fb_total_mib),
    usedMap = new Map(used.map((p) => [Date.parse(p.at), p.value])),
    freeMap = new Map(free.map((p) => [Date.parse(p.at), p.value]))
  const aligned = total
      .filter((p) => usedMap.has(Date.parse(p.at)) && freeMap.has(Date.parse(p.at)))
      .map((p) => ({
        at: p.at,
        total: p.value,
        used: required(usedMap.get(Date.parse(p.at)), 'MISSING_RECORD'),
        free: required(freeMap.get(Date.parse(p.at)), 'MISSING_RECORD'),
      })),
    last = aligned.at(-1),
    valid = last && last.total > 0 && last.used >= 0 && last.free >= 0 && last.used + last.free <= last.total,
    motion = useMetricMotion(!!live && !!valid),
    maxTotal = Math.max(1, ...aligned.map((p) => p.total)),
    gap = aligned.length < Math.max(used.length, free.length, total.length)
  return h(
    'section',
    { ref: motion.ref, className: 'pt-task-card pt-memory-card' },
    h('h3', null, `${device.deviceRef} · ${t('显存容量与占用')} (MiB)`),
    h(
      'dl',
      { className: 'pt-memory-numbers' },
      ...[
        ['已用显存', last?.used ?? used.at(-1)?.value],
        ['可用显存', last?.free ?? free.at(-1)?.value],
        ['总显存', last?.total ?? total.at(-1)?.value],
      ].map(([label, v]) =>
        h('div', { key: label as string }, h('dt', null, t(label)), h('dd', null, displayValue(v))),
      ),
    ),
    h(
      'div',
      { className: 'pt-memory-capacity', 'aria-label': t('显存容量与占用') },
      valid
        ? h(
            'div',
            { className: 'pt-memory-used', style: { width: (last.used / last.total) * 100 + '%' } },
            motion.moving ? h('span', { className: 'pt-capacity-particles', 'aria-hidden': true }) : null,
          )
        : null,
      valid
        ? h('div', { className: 'pt-memory-free', style: { width: (last.free / last.total) * 100 + '%' } })
        : null,
    ),
    h(
      'svg',
      { viewBox: '0 0 320 95', role: 'img', 'aria-label': t('显存占用时间图'), className: 'pt-gpu-mini' },
      ...aligned.map((p, i) => {
        const w = Math.max(0.5, Math.min(22, 320 / Math.max(1, aligned.length) - 2)),
          x = timeX(aligned, p.at) - w / 2,
          scale = 70 / maxTotal,
          ok = p.total > 0 && p.used >= 0 && p.free >= 0 && p.used + p.free <= p.total
        return h(
          'g',
          { key: i },
          h('title', null, clock(p.at, locale) + ` · ${p.used} / ${p.free} / ${p.total} MiB`),
          h('rect', {
            x,
            y: 75 - Math.max(0, p.total) * scale,
            width: w,
            height: Math.max(0, p.total) * scale,
            className: 'pt-memory-total',
          }),
          ok
            ? h('rect', {
                x,
                y: 75 - p.used * scale,
                width: w,
                height: p.used * scale,
                className: 'pt-memory-used-fill',
              })
            : null,
          ok
            ? h('rect', {
                x,
                y: 75 - (p.used + p.free) * scale,
                width: w,
                height: p.free * scale,
                className: 'pt-memory-free-fill',
              })
            : null,
        )
      }),
      h('text', { x: 0, y: 92 }, clock(aligned[0]?.at, locale)),
      h('text', { x: 320, y: 92, textAnchor: 'end' }, clock(last?.at, locale)),
    ),
    !valid || gap
      ? h(
          'p',
          { className: 'pt-observation-note' },
          t('显存采样未完全对齐或容量不可用；原始值可在采样明细中查看。'),
        )
      : null,
    h(
      'small',
      { className: 'pt-observation-note' },
      t('同一时刻的已用、可用与总容量；灰色部分表示未覆盖的容量。'),
    ),
    h(Counts, { device, keys: ['fb_used_mib', 'fb_free_mib', 'fb_total_mib'], t }),
  )
}
function Temperature({
  device,
  t,
  locale,
  live,
}: {
  device: Row & { metrics?: Record<string, unknown> }
  keys?: string[]
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  const samples = points(device.metrics?.temperature_c),
    last = samples.at(-1),
    min = Math.min(...samples.map((p) => p.value)),
    max = Math.max(...samples.map((p) => p.value)),
    motion = useMetricMotion(!!live && samples.length > 0),
    title = `${device.deviceRef} · ${t('GPU 温度')} (°C)`
  return h(
    'section',
    { ref: motion.ref, className: 'pt-task-card pt-temperature-card' },
    h('h3', null, title),
    h(
      'div',
      { className: 'pt-temperature-reading' },
      h('strong', null, displayValue(last?.value)),
      h('span', null, '°C'),
      h('small', null, clock(last?.at, locale)),
    ),
    h(
      'p',
      { className: 'pt-observation-note' },
      t('已观测区间') + ' · ' + (samples.length ? `${displayValue(min)} – ${displayValue(max)} °C` : '—'),
    ),
    h(
      'svg',
      {
        viewBox: '0 0 320 80',
        role: 'img',
        'aria-label': t('温度采样区间'),
        className: 'pt-temperature-strip',
      },
      ...samples.map((p, i) =>
        h(
          'rect',
          {
            key: i,
            x: timeX(samples, p.at) - Math.min(12, (300 / samples.length) * 0.7) / 2,
            y: 15,
            width: Math.min(12, (300 / samples.length) * 0.7),
            height: 30,
            rx: 1,
            fill: 'var(--pt-accent)',
            opacity: 0.22 + ((p.value - min) / (max - min || 1)) * 0.78,
          },
          h('title', null, clock(p.at, locale) + ' · ' + p.value + ' °C'),
        ),
      ),
      motion.moving
        ? h('circle', {
            cx: timeX(samples, last.at),
            cy: 30,
            r: 5,
            className: 'pt-measured-glow pt-temperature-particle',
            'aria-hidden': true,
          })
        : null,
      h('text', { x: 0, y: 69 }, clock(samples[0]?.at, locale)),
      h('text', { x: 320, y: 69, textAnchor: 'end' }, clock(last?.at, locale)),
    ),
    h('small', { className: 'pt-observation-note' }, t('色深对应当前采样范围，不代表安全阈值。')),
    h(Counts, { device, keys: ['temperature_c'], t }),
  )
}
function RawSamples({
  device,
  t,
  locale,
}: {
  device: Row & { metrics?: Record<string, unknown> }
  keys?: string[]
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  const [open, setOpen] = useState(false),
    [page, setPage] = useState(0),
    rows = metrics
      .flatMap(([key, label, unit]) => points(device.metrics?.[key]).map((p) => ({ ...p, label, unit })))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    size = 100
  return h(
    'details',
    {
      className: 'pt-observation-disclosure',
      onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => setOpen(e.currentTarget.open),
    },
    h('summary', null, t('查看 GPU 原始采样')),
    open
      ? h(
          'div',
          null,
          h(
            'div',
            { className: 'pt-task-table-scroll' },
            h(
              'table',
              null,
              h(
                'thead',
                null,
                h('tr', null, ...['指标', '观测时间', '数值', '单位'].map((k) => h('th', { key: k }, t(k)))),
              ),
              h(
                'tbody',
                null,
                ...rows
                  .slice(page * size, (page + 1) * size)
                  .map((p, i) =>
                    h(
                      'tr',
                      { key: i },
                      h('td', null, t(p.label)),
                      h('td', null, new Date(p.at).toLocaleString(locale)),
                      h('td', null, displayValue(p.value)),
                      h('td', null, p.unit),
                    ),
                  ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'pt-task-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'pt-task-btn',
                disabled: page === 0,
                onClick: () => setPage((v) => v - 1),
              },
              t('上一页'),
            ),
            h('span', null, `${page + 1} / ${Math.max(1, Math.ceil(rows.length / size))}`),
            h(
              'button',
              {
                type: 'button',
                className: 'pt-task-btn',
                disabled: (page + 1) * size >= rows.length,
                onClick: () => setPage((v) => v + 1),
              },
              t('下一页'),
            ),
          ),
        )
      : null,
  )
}
export function TrainingGpu({
  gpu,
  t,
  locale,
  live = false,
}: {
  gpu: Row
  t: import('./messages.js').Copy
  locale?: string
  live?: boolean
}) {
  const animate = !!live && gpu?.quality === 'fresh' && !gpu.unavailable
  return gpu?.devices?.length
    ? h(
        'div',
        null,
        ...gpu.devices.map((device: Row) =>
          h(
            'section',
            { key: device.deviceRef, className: 'pt-gpu-device' },
            h('h4', null, device.deviceRef),
            h(
              'div',
              { className: 'pt-observation-grid' },
              h(Gauge, { device, t, locale, live: animate }),
              h(Memory, { device, t, locale, live: animate }),
              h(Temperature, { device, t, locale, live: animate }),
              h(SampleChart, {
                title: `${device.deviceRef} · ${t('GPU 功耗')} (W)`,
                points: points((device.metrics as Record<string, unknown> | undefined)?.power_w).map((p) => ({
                  x: Date.parse(p.at),
                  y: p.value,
                })),
                unit: 'W',
                t,
                locale,
                time: true,
                stepSeconds: gpu.stepSeconds,
                variant: 'area',
                showLatest: true,
                live: animate,
              }),
            ),
            h(Counts, { device, keys: ['power_w'], t }),
            h(RawSamples, { device, t, locale }),
          ),
        ),
      )
    : gpu?.series?.length
      ? h(
          'div',
          { className: 'pt-observation-grid' },
          ...gpu.series.map((s: Row) =>
            h(SampleChart, {
              key: s.name,
              title: `${s.deviceRef ?? ''} · ${s.name} (${s.unit ?? ''})`,
              points: points(s.samples).map((p) => ({ x: Date.parse(p.at), y: p.value })),
              unit: s.unit,
              t,
              locale,
              time: true,
              stepSeconds: gpu.stepSeconds,
              variant: 'area',
              showLatest: true,
              live: animate,
            }),
          ),
        )
      : h(
          'p',
          { className: 'pt-task-empty', role: 'status' },
          t(gpu ? '暂无 GPU 采样；请查看采集状态与原因。' : '正在读取监控采样…'),
        )
}
