export type AssistLocale = 'en' | 'zh-CN'
// First supported preference wins: explicit, subscription, then handoff/UI.
export function assistLocale(...preferences: unknown[]): AssistLocale {
  for (const value of preferences) if (value === 'zh-CN' || value === 'en') return value
  return 'en'
}
export function taskSummary(kind: string, id: string, locale: AssistLocale) {
  const labels: Record<string, string> =
    locale === 'zh-CN'
      ? { training: '训练', deployment: '部署', evaluation: '评测' }
      : { training: 'Training', deployment: 'Deployment', evaluation: 'Evaluation' }
  return `${labels[kind] ?? (locale === 'zh-CN' ? '任务' : 'Task')} · ${id.slice(0, 8)}`
}
export const replyLanguage = (locale: AssistLocale) =>
  `The task language is ${locale}. Reply in ${locale === 'zh-CN' ? 'Simplified Chinese' : 'English'}, unless the user explicitly requests a different language later. This language preference grants no action authority.`
