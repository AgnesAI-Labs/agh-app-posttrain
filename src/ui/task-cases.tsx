import { createElement as h } from 'react'
import type { Row } from './visual-model.js'
import { Facts } from './facts.js'
import { Loading } from './loading.js'
import { displayValue } from './task-center-model.js'
import type { Copy } from './messages.js'

type Props = {
  extra?: Row
  caseResults?: Row[]
  partial?: boolean
  failed: boolean
  terminal: boolean
  phase: string
  scorer?: string
  caseFilter: string
  setCaseFilter: (filter: string) => void
  offset: number
  setOffset: (offset: number) => void
  t: Copy
  button: (text: string, action: () => void, primary?: boolean) => React.ReactElement
}
export function TaskCases({
  extra,
  caseResults,
  partial,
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
}: Props) {
  const byId = new Map(caseResults?.map((r) => [r.caseId, r]))
  const fallback = offset === 0 && !!caseResults?.length && !extra?.items?.length
  const items: Row[] = fallback
    ? caseResults
    : (extra?.items ?? []).map((r: Row) => ({ ...byId.get(r.caseId), ...r }))
  const selectedCases = items.filter((r: Row) => caseFilter === 'all' || r.verdict === caseFilter)
  return h(
    'section',
    { className: 'pt-task-card' },
    partial && (fallback || items.some((r) => !byId.has(r.caseId) && r.scoredResponseText === undefined))
      ? h('p', null, t('仅展示平台返回的部分逐题结果。'))
      : null,
    scorer ? h('p', null, t('评分器'), ' · ', scorer) : null,
    h('p', { className: 'pt-observation-note' }, t('评分未通过不等于执行失败。')),
    h('p', { className: 'pt-observation-note' }, t('此视图不展示题干和参考答案，请按用例 ID 对照原题集。')),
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
    caseFilter === 'fail' && extra?.items && !extra.unavailable && !selectedCases.length
      ? h('p', { role: 'status' }, t('当前页未找到未通过的题目。'))
      : null,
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
                  (
                    { pass: '通过', fail: '未通过', error: '执行错误', skipped: '已跳过' } as Record<
                      string,
                      string
                    >
                  )[r.verdict ?? ''] ??
                    r.verdict ??
                    '—',
                ),
                r.score != null ? h('small', null, t('得分'), ' ', displayValue(r.score)) : null,
                typeof r.reason === 'string' && r.reason ? h('small', null, r.reason) : null,
              ),
              h(
                'td',
                { className: 'pt-task-answer' },
                typeof r.scoredResponseText === 'string'
                  ? h(
                      'div',
                      null,
                      h('strong', null, t(r.scoredResponseText ? '评分文本' : '评分文本为空')),
                      h('div', null, r.scoredResponseText),
                    )
                  : null,
                r.thinkingStripped === true ? h('small', null, t('已剥离思考')) : null,
                r.thinkingIncomplete === true ? h('small', null, t('思考未完成')) : null,
                r.thinkingTruncatedByStop === true ? h('small', null, t('停止符截断')) : null,
                typeof r.scoredResponseText !== 'string'
                  ? r.responseText || '—'
                  : typeof r.responseText === 'string'
                    ? h('details', null, h('summary', null, t('原始回答')), h('div', null, r.responseText))
                    : null,
              ),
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
                      thinkingChars: r.thinkingChars,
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
          ? button('下一页', () => setOffset(extra.nextOffset ?? 0))
          : null,
      ),
    ),
  )
}
