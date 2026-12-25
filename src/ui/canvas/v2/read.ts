import * as React from 'react'
import { useLatestEvent } from '../../effect-scope.js'
import type { Row } from '../../view-data.js'
import type { Job } from '../data.js'
export function useResult<T>(job: Job, op: string, input: Row | null, refresh = 0, poll = false) {
  const read = useLatestEvent(job.readQuery)
  const key = JSON.stringify([op, input, refresh])
  const [state, set] = React.useState<{ key: string; value?: T; error?: boolean }>()
  React.useEffect(() => {
    const [name, args] = JSON.parse(key)
    if (!args) {
      set(undefined)
      return
    }
    let live = true,
      timer: ReturnType<typeof setTimeout>
    async function fetchData() {
      try {
        if (poll && document.hidden) return
        const result = await read(name, args)
        if (!live) return
        if (result.expired || result.inspection_error) throw Error('unavailable')
        set({ key, value: result as T })
      } catch {
        if (live) set({ key, error: true })
      } finally {
        if (live && poll) timer = setTimeout(fetchData, 12000)
      }
    }
    void fetchData()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key, read, poll])
  return state?.key === key
    ? { ...state, loading: false }
    : { key, loading: !!input, value: undefined, error: false }
}
