import * as React from 'react'
import { Icon } from '@agnes/web-ui'
import { regions, type Region } from '../region.js'
import type { Copy } from './messages.js'

const names = { cn: '中国', intl: '国际' }
const nodes = { cn: '加速节点 · 南京', intl: '加速节点 · 新加坡' }
export function RegionPicker({
  value,
  onChange,
  disabled,
  t,
}: {
  value: Region
  onChange: (value: Region) => void
  disabled: boolean
  t: Copy
}) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const root = React.useRef<HTMLDivElement>(null)
  const toggle = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!open) return
    const doc = root.current?.ownerDocument
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    doc?.addEventListener('pointerdown', outside)
    doc?.addEventListener('focusin', outside)
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({ preventScroll: true })
    return () => {
      doc?.removeEventListener('pointerdown', outside)
      doc?.removeEventListener('focusin', outside)
    }
  }, [open])
  function close() {
    setOpen(false)
    toggle.current?.focus({ preventScroll: true })
  }
  function navigate(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const options = menu.current?.querySelectorAll('button')
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : e.target === options?.[0] ? 1 : 0
      options?.[next]?.focus()
    }
  }
  return (
    <div className="pt-region" data-region={value} ref={root}>
      <button
        type="button"
        className="pt-region-toggle"
        ref={toggle}
        onKeyDown={navigate}
        disabled={disabled}
        aria-label={t('连接线路') + ' · ' + t(names[value])}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <i aria-hidden="true" />
        {t(names[value])}
        <Icon name="chevron-down" size={16} />
      </button>
      {open && (
        <div role="menu" id={id} aria-label={t('连接线路')} className="pt-region-options" ref={menu}>
          {regions.map((r) => (
            <button
              type="button"
              key={r}
              className="pt-region-option"
              onKeyDown={navigate}
              tabIndex={-1}
              role="menuitemradio"
              aria-checked={r === value}
              data-region={r}
              onClick={() => {
                close()
                if (value !== r) onChange(r)
              }}
            >
              <i aria-hidden="true" />
              <span>
                {t(names[r])}
                <small>{t(nodes[r])}</small>
              </span>
              {r === value && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
