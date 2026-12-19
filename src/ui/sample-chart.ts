import { required } from '../contracts/required.js'
import { useMetricMotion } from './metric-motion.js'
import { createElement as h } from 'react'
import { Icon } from '@agnes/web-ui'
import { displayValue } from './task-center-model.js'
type Row = { x: number; y: number }
export function SampleChart({
  title,
  points,
  unit,
  t,
  time = false,
  stepSeconds = 60,
  live = false,
  emptyCopy,
  sampleAt,
  retained = false,
  complete = false,
  locale,
  variant = 'line',
  showLatest = false,
}: {
  title: string
  points: { x?: unknown; y?: unknown }[]
  unit?: string
  t: import('./messages.js').Copy
  time?: boolean
  stepSeconds?: number
  live?: boolean
  emptyCopy?: string
  sampleAt?: string
  retained?: boolean
  complete?: boolean
  locale?: string
  variant?: string
  showLatest?: boolean
}) {
  const clean = (points ?? [])
      .filter((p): p is Row => Number.isFinite(p.x) && Number.isFinite(p.y))
      .sort((a: Row, b: Row) => a.x - b.x),
    xs = clean.map((p: Row) => p.x),
    ys = clean.map((p: Row) => p.y),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(0, ...ys),
    maxY = Math.max(...ys)
  const motion = useMetricMotion(!complete && live && clean.length > 0)
  const scale = (p: Row) =>
    `${44 + ((p.x - minX) / (maxX - minX || 1)) * 466},${174 - ((p.y - minY) / (maxY - minY || 1)) * 144}`
  const segments: Row[][] = []
  for (const point of clean) {
    const last = segments.at(-1)
    if (!last || (time && point.x - required(last.at(-1), 'EMPTY_SEQUENCE').x > stepSeconds * 3000))
      segments.push([point])
    else last.push(point)
  }
  return h(
    'section',
    { ref: motion.ref, className: 'pt-task-card pt-task-chart' },
    h(
      'h3',
      { 'aria-label': title },
      title,
      showLatest && clean.length
        ? h('strong', { className: 'pt-metric-last' }, displayValue(clean.at(-1)?.y) + ' ' + unit)
        : null,
      live && !complete ? h('span', { className: 'pt-chart-live' }, t('持续观测中')) : null,
    ),
    clean.length
      ? h(
          'svg',
          { viewBox: '0 0 540 205', role: 'img', 'aria-label': title },
          ...[30, 78, 126, 174].map((y) => h('line', { key: y, x1: 44, x2: 510, y1: y, y2: y })),
          h('text', { x: 3, y: 34 }, displayValue(maxY)),
          h('text', { x: 3, y: 177 }, displayValue(minY)),
          ...segments.map((s, i) =>
            h(
              'g',
              { key: i },
              variant === 'area' && s.length > 1
                ? h('polygon', {
                    className: 'pt-chart-area',
                    points:
                      scale(s[0]).split(',')[0] +
                      ',174 ' +
                      s.map(scale).join(' ') +
                      ' ' +
                      scale(required(s.at(-1), 'EMPTY_SEQUENCE')).split(',')[0] +
                      ',174',
                  })
                : null,
              ['line', 'area'].includes(variant) && s.length > 1
                ? h('polyline', { points: s.map(scale).join(' ') })
                : null,
              ...s.flatMap((p) => {
                const [x, y] = scale(p).split(',').map(Number)
                return variant === 'bar'
                  ? [
                      h(
                        'rect',
                        {
                          key: p.x,
                          className: 'pt-chart-bar',
                          x: x - 4,
                          y,
                          width: 8,
                          height: Math.max(0, 174 - y),
                        },
                        h('title', null, displayValue(p.x) + ' · ' + displayValue(p.y)),
                      ),
                    ]
                  : variant === 'scatter' || s.length === 1
                    ? [
                        h(
                          'circle',
                          { key: p.x, cx: x, cy: y, r: variant === 'scatter' ? 3.5 : 2 },
                          h('title', null, displayValue(p.x) + ' · ' + displayValue(p.y)),
                        ),
                      ]
                    : []
              }),
            ),
          ),
          motion.moving
            ? h(
                'g',
                { 'aria-hidden': true, className: 'pt-chart-particles' },
                h('circle', {
                  cx: scale(required(clean.at(-1), 'EMPTY_SEQUENCE')).split(',')[0],
                  cy: scale(required(clean.at(-1), 'EMPTY_SEQUENCE')).split(',')[1],
                  r: 6,
                  className: 'pt-measured-glow',
                }),
              )
            : null,
          h('text', { x: 44, y: 199 }, time ? new Date(minX).toLocaleTimeString(locale) : displayValue(minX)),
          h(
            'text',
            { x: 510, y: 199, textAnchor: 'end' },
            time ? new Date(maxX).toLocaleTimeString(locale) : displayValue(maxX),
          ),
        )
      : complete
        ? h('p', { role: 'status' }, t('任务已结束，尚无可用采样。'))
        : emptyCopy
          ? h(
              'div',
              { className: 'pt-chart-wait', role: 'status' },
              h(Icon, { name: 'activity', size: 20 }),
              h('strong', null, t('等待训练采样')),
              h('p', null, emptyCopy),
            )
          : h('p', { role: 'status' }, t('暂无可用采样；缺测不按零值绘制。')),
    clean.length
      ? h(
          'small',
          null,
          time ? t('按设备与单位展示实际采样') : t('已收到 {count} 个实际采样点', { count: clean.length }),
        )
      : null,
    complete && clean.length
      ? h('small', null, t('任务已结束，显示最后收到的真实采样。'))
      : !complete && retained && clean.length
        ? h('small', null, t('保留上次真实采样，正在等待新数据。'))
        : null,
    sampleAt && clean.length
      ? h('small', null, t('采样时间：{time}', { time: new Date(sampleAt).toLocaleTimeString(locale) }))
      : null,
    h('small', null, unit),
  )
}
