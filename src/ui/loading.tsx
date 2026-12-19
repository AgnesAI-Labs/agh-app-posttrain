import * as React from 'react'
import { PosttrainBrandIcon } from './brand-icon.js'
import type { Copy } from './messages.js'

type Shape =
  | 'brand'
  | 'table'
  | 'list'
  | 'cards'
  | 'detail'
  | 'chart'
  | 'log'
  | 'options'
  | 'inline'
  | 'transfer'

export function Spinner() {
  return <span className="pt-action-spinner" aria-hidden="true" />
}

/** Keep the real select mounted so its label, focus, value and native semantics survive a refresh. */
export function PendingSelect({ pending, children }: { pending?: boolean; children?: React.ReactNode }) {
  return (
    <span className="pt-load-select" aria-busy={!!pending}>
      {children}
      {pending && <Spinner />}
    </span>
  )
}

function Bone({ size = 'text' }: { size?: 'text' | 'short' | 'number' | 'pill' | 'icon' }) {
  return <span aria-hidden="true" className={'pt-bone pt-bone-' + size} />
}

// Match the live file grid, including its narrow dialog layout. The toolbar announces loading.
export function FileSkeleton() {
  return (
    <div className="pt-load pt-load-files pt-artifacts-list" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="pt-artifact-row">
          <span className="pt-artifact-icon">
            <Bone size="icon" />
          </span>
          <span className="pt-artifact-file">
            <Bone />
            <Bone size="short" />
          </span>
          <span className="pt-artifact-hash">
            <Bone />
          </span>
          <span className="pt-load-file-action">
            <Bone size="pill" />
          </span>
        </div>
      ))}
    </div>
  )
}

// Skeleton slots have no record identity; keep each slot stable across count changes.
const slots = (count: number) => Array.from({ length: count }, (_, position) => 'placeholder-' + position)
function Skeleton({ shape, rows }: { shape: Shape; rows: number }) {
  if (shape === 'brand') return <PosttrainBrandIcon size={40} />
  if (shape === 'transfer') return <span className="pt-load-track" aria-hidden="true" />
  if (shape === 'inline' || shape === 'chart') return null
  if (shape === 'cards' || shape === 'detail')
    return (
      <div className="pt-load-grid" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Bone size="short" />
            <Bone size="number" />
          </div>
        ))}
      </div>
    )
  return (
    <div className="pt-load-lines" aria-hidden="true">
      {slots(rows).map((slot) => (
        <div key={slot}>
          {shape === 'options' ? <Bone size="icon" /> : shape === 'log' ? <Bone size="short" /> : null}
          <span>
            <Bone />
            {shape === 'list' && <Bone size="short" />}
          </span>
          {shape === 'list' && (
            <>
              <Bone size="pill" />
              <Bone />
              <Bone size="short" />
            </>
          )}
        </div>
      ))}
    </div>
  )
}

/** Mount only while a read is pending. No data, retries, or artificial minimum wait here. */
export function Loading({
  t,
  shape = 'inline',
  label,
  rows = 3,
}: {
  t: Copy
  shape?: Shape
  label?: string
  rows?: number
}) {
  const [slow, setSlow] = React.useState(false)
  React.useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(timer)
  }, [])
  if (shape === 'table')
    return (
      <>
        {slots(rows).map((slot) => (
          <tr className="pt-load pt-load-row" key={slot}>
            <td>
              <Bone />
              <Bone size="short" />
            </td>
            <td>
              <Bone size="pill" />
            </td>
            <td>
              <Bone />
            </td>
            <td>
              <Bone />
            </td>
            <td>
              <Bone size="short" />
            </td>
          </tr>
        ))}
        <tr>
          <td className="pt-task-initial-read" colSpan={5}>
            <div role="status" className={slow ? 'pt-load pt-load-slow' : 'pt-load-sr'}>
              {label} {slow && t('读取时间较长，仍在等待响应。')}
            </div>
          </td>
        </tr>
      </>
    )
  const compact = shape === 'inline' || shape === 'transfer'
  const skeleton = ['list', 'cards', 'detail', 'options', 'log'].includes(shape)
  return (
    <div className={'pt-load pt-load-' + shape} role="status" aria-live="polite">
      <Skeleton shape={shape} rows={rows} />
      <span className={skeleton && !slow ? 'pt-load-sr' : 'pt-load-text'}>
        {(shape === 'inline' || shape === 'chart') && <Spinner />}
        <span>{label ?? t('正在读取数据…')}</span>
        {slow && !compact && <small>{t('读取时间较长，仍在等待响应。')}</small>}
      </span>
    </div>
  )
}
