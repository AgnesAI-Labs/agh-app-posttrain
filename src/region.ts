export const regions = ['cn', 'intl'] as const
export type Region = (typeof regions)[number]

export function platformOrigin(region: Region) {
  if (region === 'cn') return 'https://aicloud.agnes-ai.cn'
  if (region === 'intl') return 'https://aicloud.agnes-ai.com'
  throw Error('INVALID_REGION')
}
export function apiBase(region: Region) {
  return platformOrigin(region) + '/api/agh-eval'
}
