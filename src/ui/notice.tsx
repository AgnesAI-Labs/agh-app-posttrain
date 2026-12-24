import * as React from 'react'
import { Icon } from '@agnes/web-ui'

interface NoticeProps {
  closeLabel: string
  reopenLabel?: string
  warning?: boolean
  transient?: boolean
  children?: React.ReactNode
}

export function Notice({ closeLabel, reopenLabel, warning, transient, children }: NoticeProps) {
  const [hidden, hide] = React.useState(false)
  const bubble = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (hidden || !transient) return
    const id = window.setInterval(() => {
      if (!bubble.current?.matches(':hover, :focus-within')) hide(true)
    }, 6000)
    return () => window.clearInterval(id)
  }, [hidden, transient])
  if (hidden)
    return reopenLabel ? (
      <button type="button" className="pt-notice-reopen" onClick={() => hide(false)}>
        <Icon name="info" size={16} />
        {reopenLabel}
      </button>
    ) : null
  return (
    <div className={'pt-task-notice pt-bubble' + (warning ? ' is-warning' : '')} ref={bubble}>
      <Icon name="info" size={18} />
      <div role="status">{children}</div>
      <button type="button" aria-label={closeLabel} title={closeLabel} onClick={() => hide(true)}>
        <Icon name="x" size={16} />
      </button>
    </div>
  )
}
