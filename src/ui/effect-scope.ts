import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'

// Event handlers use the last committed render. Changing a handler alone must not restart a request.
export function useLatestEvent<A extends unknown[], R>(handler: (...args: A) => R) {
  const ref = useRef(handler)
  useLayoutEffect(() => {
    ref.current = handler
  }, [handler])
  return useCallback((...args: A) => ref.current(...args), [])
}

// A refresh changes the lifetime of the read even when all its API arguments stayed the same.
// Invalidate callbacks at commit, before the next passive effect starts.
export function useReadScope(key: string) {
  const scope = useMemo(() => ({ key, active: false }), [key])
  useLayoutEffect(() => {
    scope.active = true
    return () => {
      scope.active = false
    }
  }, [scope])
  return scope
}
