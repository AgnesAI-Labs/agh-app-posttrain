import type { HookReturnMap, PromptSection } from '@agnes/extension-api'

// Build-owned instructions only. Never interpolate upstream observations or tool input as policy.
declare const POSTTRAIN_REPLY_SECTIONS: readonly PromptSection[]

/** Stable guidance survives direct status calls, background wakes and context compaction. */
export function replyContext(): HookReturnMap['context'] {
  return { sections: POSTTRAIN_REPLY_SECTIONS.map((section) => ({ ...section })) }
}
