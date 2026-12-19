import { Spinner } from './loading.js'
import { createElement as h } from 'react'
import type { listPage } from './task-center-model.js'
type Copy = (key: string, vars?: Record<string, string | number>) => string
export function TaskPagination({
  page,
  count,
  loaded,
  size,
  hasMore,
  loading,
  onNext,
  onPage,
  onSize,
  t,
}: {
  page: ReturnType<typeof listPage>
  count: number
  loaded: number
  size: number
  hasMore: boolean
  loading: boolean
  onNext(): void
  onPage(index: number): void
  onSize(size: number): void
  t: Copy
}) {
  const first = Math.max(1, Math.min(page.index - 2, page.pages - 4)),
    numbers = Array.from({ length: Math.min(5, page.pages) }, (_, i) => first + i)
  return h(
    'footer',
    { className: 'pt-task-pagination' },
    h(
      'div',
      { className: 'pt-task-page-summary' },
      h('strong', null, t('显示 {start}–{end} 项', { start: page.start, end: page.end })),
      h(
        'span',
        null,
        count === loaded
          ? t('已加载 {count} 项', { count: loaded })
          : t('匹配 {count} 项 · 已加载 {loaded} 项', { count, loaded }),
      ),
    ),
    h(
      'div',
      { className: 'pt-task-page-controls' },
      h(
        'label',
        null,
        t('每页'),
        h(
          'select',
          {
            'aria-label': t('每页条数'),
            value: size,
            disabled: loading,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
              onSize(Number(e.target.value)),
          },
          ...[10, 20, 50].map((n) => h('option', { key: n, value: n }, n)),
        ),
      ),
      h(
        'nav',
        { 'aria-label': t('任务列表分页') },
        h(
          'button',
          {
            type: 'button',
            className: 'pt-task-btn',
            disabled: loading || page.index === 1,
            onClick: () => onPage(page.index - 1),
          },
          t('上一页'),
        ),
        first > 1 ? h('span', { 'aria-hidden': true }, '…') : null,
        ...numbers.map((n) =>
          h(
            'button',
            {
              key: n,
              type: 'button',
              className: 'pt-task-btn',
              disabled: loading,
              'aria-label': t('第 {page} 页', { page: n }),
              'aria-current': n === page.index ? 'page' : undefined,
              onClick: () => onPage(n),
            },
            n,
          ),
        ),
        first + numbers.length <= page.pages ? h('span', { 'aria-hidden': true }, '…') : null,
        h(
          'button',
          {
            type: 'button',
            className: 'pt-task-btn',
            disabled: loading || (page.index === page.pages && !hasMore),
            'aria-busy': loading,
            onClick: onNext,
          },
          loading ? h(Spinner) : null,
          t('下一页'),
        ),
      ),
    ),
  )
}
