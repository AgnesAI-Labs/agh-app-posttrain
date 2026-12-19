import { createElement as h } from 'react'
import { Facts } from './facts.js'
import { statusLabel } from './visual-model.js'
import { displayValue } from './task-center-model.js'
export function BenchmarkImportPanel({
  observation: o,
  projectId,
  importId,
  onAction,
  t,
}: {
  observation: import('./visual-model.js').Row
  projectId: string
  importId: string
  onAction: (name: string, args: import('./visual-model.js').Row) => void
  t: import('./messages.js').Copy
}) {
  const p = o.progress ?? {},
    a = o.archive ?? {},
    downloaded = p.downloadedBytes,
    total = p.totalBytes
  return h(
    'section',
    { className: 'pt-task-card', 'aria-label': t('网址题集导入') },
    h('h3', null, t('网址题集导入')),
    h(
      'p',
      { role: 'status' },
      t(
        o.state === 'ready'
          ? '题集已就绪，可用于评测；原文件归档状态单独显示。'
          : o.state === 'failed'
            ? '题集导入失败，请查看原因。'
            : '平台正在下载、校验并冻结题集；尚未就绪。',
      ),
    ),
    h(
      'dl',
      { className: 'pt-observation-facts' },
      ...[
        [t('导入阶段'), t(statusLabel(o.phase ?? o.state ?? 'unknown'))],
        [t('已下载字节'), displayValue(downloaded)],
        [t('总字节数'), displayValue(total)],
        [t('原文件归档'), t(statusLabel(a.state ?? 'unknown'))],
        [t('题集版本'), o.benchmark?.benchmarkVersionId ?? '—'],
      ].map(([label, value]) => h('div', { key: label }, h('dt', null, label), h('dd', null, value))),
    ),
    typeof downloaded === 'number' && typeof total === 'number' && total > 0
      ? h('progress', { 'aria-label': t('题集下载进度'), max: total, value: Math.min(downloaded, total) })
      : null,
    o.benchmark ? h('p', null, t('{count} 道题 · 云端题集', { count: o.benchmark.caseCount ?? '—' })) : null,
    o.error || a.error
      ? h(Facts, {
          value: { ...(o.error ? { error: o.error } : {}), ...(a.error ? { archiveError: a.error } : {}) },
          t,
        })
      : null,
    a.state === 'failed'
      ? h(
          'button',
          {
            type: 'button',
            className: 'pt-task-btn',
            onClick: () =>
              onAction('benchmark-archive-retry', {
                request: { operation: 'benchmark-archive-retry', projectId, importId },
              }),
          },
          t('重试题集归档'),
        )
      : null,
    h(
      'details',
      null,
      h('summary', null, t('查看导入与归档证据')),
      h(Facts, {
        value: {
          importId,
          sourceHost: o.sourceHost,
          sourceFormat: o.sourceFormat,
          observedAt: p.observedAt,
          archive: a,
          benchmark: o.benchmark,
        },
        t,
      }),
    ),
  )
}
