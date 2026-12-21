type ModelOption = Row & { value: string; model: Row & { source: string } }
import { Loading, Spinner } from './loading.js'
import { createElement as h, useEffect, useRef, useState } from 'react'
import { Icon } from '@agnes/web-ui'
import { modelReadyTime } from './model-identity.js'
import type { Row } from './visual-model.js'
import type { Copy } from './messages.js'
export function isModelOption(row: Row): row is ModelOption {
  return typeof row.value === 'string' && typeof row.model?.source === 'string'
}
export type ModelGroup = {
  id: string
  label: string
  options: ModelOption[]
  loading?: boolean
  unavailable?: boolean
  hasMore?: boolean
  onVisit?(): void
  onRefresh?(): void
  onMore?(): void
}

/** Presentation only: browsing groups never changes the chosen immutable catalog ID. */
export function ModelPicker({
  id,
  value,
  selectedShortId,
  options = [],
  groups = [],
  initialGroup,
  loading = false,
  disabled,
  onChange,
  t,
  emptyLabel,
  placeholder,
  listLabel = '可部署的模型版本',
}: {
  id: string
  value?: string
  selectedShortId?: string
  options?: ModelOption[]
  groups?: ModelGroup[]
  loading?: boolean
  initialGroup?: string
  disabled: boolean
  onChange(value?: string): void
  t: Copy
  emptyLabel?: string
  placeholder?: string
  listLabel?: string
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [active, setActive] = useState(0),
    [groupId, setGroupId] = useState(initialGroup ?? groups[0]?.id ?? ''),
    [selectionGroup, setSelectionGroup] = useState(initialGroup ?? groups[0]?.id ?? '')
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null)
  const group = groups.find((g) => g.id === groupId) ?? groups[0],
    listOptions = group?.options ?? options,
    pending = loading || !!group?.loading,
    blocked = disabled || pending || !!group?.unavailable
  const selected =
    groups.find((g) => g.id === selectionGroup)?.options.find((o) => o.value === value) ??
    groups.flatMap((g) => g.options).find((o) => o.value === value) ??
    options.find((o) => o.value === value)
  const matches = listOptions.filter((o) =>
      `${o.model.name ?? ''} ${o.value} ${o.model.training?.datasetName ?? ''} ${o.model.training?.remoteId ?? ''} ${t(o.model.source)}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ),
    available = blocked ? [] : matches.filter((o) => !o.disabled),
    listId = id + '-options'
  const close = (focus = false) => {
    setOpen(false)
    if (focus) trigger.current?.focus()
  }
  const choose = (option: ModelOption) => {
    if (blocked || option.disabled) return
    if (group) setSelectionGroup(group.id)
    onChange(option.value)
    close(true)
  }
  const visited = useRef(new Set<string>())
  const visit = (source?: ModelGroup) => {
    if (!source || visited.current.has(source.id)) return
    visited.current.add(source.id)
    source.onVisit?.()
  }
  const switchGroup = (next: string, focus = false) => {
    visit(groups.find((g) => g.id === next))
    setGroupId(next)
    setSearch('')
    setActive(0)
    if (focus) document.getElementById(id + '-tab-' + next)?.focus()
  }
  useEffect(() => {
    if (open) {
      input.current?.focus()
      const outside = (event: PointerEvent) => {
        if (!root.current?.contains(event.target as Node)) setOpen(false)
      }
      document.addEventListener('pointerdown', outside)
      return () => document.removeEventListener('pointerdown', outside)
    }
  }, [open])
  const lastSelection = useRef(value)
  useEffect(() => {
    if (disabled || value !== lastSelection.current) setOpen(false)
    lastSelection.current = value
  }, [value, disabled])
  const activeOption = available[active]?.value
  useEffect(() => {
    if (open && activeOption !== undefined)
      document.getElementById(listId + '-' + activeOption)?.scrollIntoView({ block: 'nearest' })
  }, [open, listId, activeOption])
  const meta = (option: ModelOption) =>
    h(
      'span',
      { className: 'pt-model-picker-meta' },
      h('code', { title: option.value }, option.model.shortId),
      h('span', null, modelReadyTime(option.model, t)),
      h('span', { className: 'pt-model-origin' }, t(option.model.source)),
      option.model.training?.remoteId
        ? h('span', null, t('来源任务 · {id}', { id: option.model.training.remoteId.slice(0, 8) }))
        : null,
    )
  const show = () => {
    const selectedGroup =
      groups.find((g) => g.id === selectionGroup && g.options.some((o) => o.value === value)) ??
      groups.find((g) => g.options.some((o) => o.value === value))
    if (selectedGroup) setGroupId(selectedGroup.id)
    visit(selectedGroup ?? group)
    setSearch('')
    setActive(0)
    setOpen(true)
  }
  return h(
    'div',
    {
      className: 'pt-model-picker',
      ref: root,
      onBlur: (e: React.FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close()
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault()
          e.stopPropagation()
          close(true)
        }
      },
    },
    h(
      'button',
      {
        id,
        ref: trigger,
        type: 'button',
        role: 'combobox',
        'aria-haspopup': 'listbox',
        'aria-expanded': open,
        'aria-controls': open ? listId : undefined,
        'data-selected-id': value ?? '',
        disabled,
        'aria-busy': pending,
        className: 'pt-model-picker-trigger',
        onClick: () => (open ? close() : show()),
        onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            show()
          }
        },
      },
      h(
        'span',
        null,
        h(
          'strong',
          null,
          selected?.model.name ??
            (value
              ? t('已选 · {value}', { value: selectedShortId ?? value })
              : placeholder
                ? t(placeholder)
                : t(
                    options.length
                      ? '选择要部署的模型版本'
                      : (emptyLabel ?? '暂无可选项，请刷新或先准备资产'),
                  )),
        ),
        selected ? meta(selected) : null,
      ),
      pending ? h(Spinner) : h(Icon, { name: 'chevron-down', size: 16 }),
    ),
    open
      ? h(
          'div',
          { className: 'pt-model-picker-panel' },
          groups.length
            ? h(
                'div',
                { role: 'tablist', 'aria-label': t('模型分类'), className: 'pt-model-picker-tabs' },
                ...groups.map((g, index) =>
                  h(
                    'button',
                    {
                      key: g.id,
                      id: id + '-tab-' + g.id,
                      type: 'button',
                      role: 'tab',
                      'aria-selected': g.id === group?.id,
                      'aria-controls': id + '-panel',
                      tabIndex: g.id === group?.id ? 0 : -1,
                      onClick: () => switchGroup(g.id),
                      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
                        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                          e.preventDefault()
                          const n =
                            e.key === 'Home'
                              ? 0
                              : e.key === 'End'
                                ? groups.length - 1
                                : (index + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length
                          switchGroup(groups[n].id, true)
                        }
                      },
                    },
                    t(g.label),
                  ),
                ),
              )
            : null,
          h(
            'div',
            {
              id: id + '-panel',
              role: group ? 'tabpanel' : undefined,
              'aria-labelledby': group ? id + '-tab-' + group.id : undefined,
            },
            h(
              'div',
              { className: 'pt-model-picker-search' },
              h(Icon, { name: 'search', size: 16 }),
              h('input', {
                ref: input,
                type: 'search',
                role: 'combobox',
                'aria-label': t('搜索模型版本'),
                'aria-expanded': true,
                'aria-controls': listId,
                'aria-autocomplete': 'list',
                'aria-activedescendant': available[active]
                  ? listId + '-' + available[active].value
                  : undefined,
                placeholder: t('搜索名称、版本 ID 或训练数据'),
                value: search,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => {
                  setSearch(e.target.value)
                  setActive(0)
                },
                onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
                  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                    e.preventDefault()
                    setActive(
                      (index) =>
                        (index + (e.key === 'ArrowDown' ? 1 : -1) + available.length) %
                        Math.max(1, available.length),
                    )
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    if (available[active]) choose(available[active])
                  }
                },
              }),
            ),
            h(
              'div',
              { className: 'pt-model-picker-count', role: 'status' },
              pending
                ? matches.length
                  ? h('span', null, t('正在读取项目资源…'))
                  : null
                : group?.unavailable
                  ? h('span', null, t('资源读取失败，请重试。'))
                  : h('span', null, t('找到 {count} 个版本', { count: matches.length })),
              value
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'pt-task-link',
                      onClick: () => {
                        onChange(undefined)
                        close(true)
                      },
                    },
                    t('清除选择'),
                  )
                : null,
            ),
            h(
              'div',
              {
                id: listId,
                role: 'listbox',
                'aria-label': t(listLabel),
                'aria-busy': pending,
                className: 'pt-model-picker-list',
              },
              pending && !matches.length ? h(Loading, { t, shape: 'options' }) : null,
              ...matches.map((option) =>
                h(
                  'button',
                  {
                    key: option.value,
                    id: listId + '-' + option.value,
                    type: 'button',
                    role: 'option',
                    tabIndex: -1,
                    'aria-label': `${option.model.name ?? ''} · ${option.value}`,
                    'aria-selected': option.value === value,
                    'aria-disabled': blocked || !!option.disabled,
                    'data-model-id': option.value,
                    className:
                      'pt-model-picker-option' +
                      (available[active]?.value === option.value ? ' is-active' : ''),
                    onMouseMove: () => {
                      const index = available.indexOf(option)
                      if (index >= 0) setActive(index)
                    },
                    onClick: () => choose(option),
                  },
                  h('span', null, h('strong', null, option.model.name ?? option.value), meta(option)),
                  option.value === value ? h(Icon, { name: 'check', size: 16 }) : null,
                ),
              ),
            ),
            matches.length || pending || group?.unavailable
              ? null
              : h(
                  'p',
                  { className: 'pt-model-picker-empty', role: 'status' },
                  t(
                    search
                      ? '没有匹配的版本，请换个名称或 ID。'
                      : (emptyLabel ?? '没有匹配的版本，请换个名称或 ID。'),
                  ),
                ),
          ),
          group
            ? h(
                'div',
                { className: 'pt-model-picker-footer' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'pt-task-link',
                    disabled,
                    'aria-disabled': !!group.loading,
                    onClick: group.loading ? undefined : group.onRefresh,
                  },
                  t('刷新选项'),
                ),
                group.hasMore
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'pt-task-link',
                        disabled: disabled || group.loading,
                        onClick: group.onMore,
                      },
                      t('加载更多选项'),
                    )
                  : null,
              )
            : null,
        )
      : null,
  )
}
