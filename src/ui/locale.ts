import { useSyncExternalStore } from 'react'
import type { ClientContext } from '@agnes/web-client'
import { messageKey, messages, type Copy } from './messages.js'
export function useCopy(ctx: ClientContext): Copy {
  useSyncExternalStore(ctx.locale.subscribe, ctx.locale.getSnapshot)
  return (source, vars) => (Object.hasOwn(messages, source) ? ctx.locale.t(messageKey(source), vars) : source)
}
