import type { UiSurface } from '@agnes/protocol'

/** Presentation only. Original ids, timestamps and provider states remain in the detail tabs. */
export const displayState = (state: string) =>
  ({
    prepared: '等待提交',
    submitting: '正在提交',
    unknown: '提交结果待核对',
    rejected: '提交被拒绝',
    queued: '排队中',
    pending: '等待中',
    running: '训练中',
    training: '训练中',
    preparing: '模型准备中',
    succeeded: '训练完成',
    failed: '训练失败',
    cancelled: '已取消',
    canceled: '已取消',
    uploading: '正在上传',
    verifying: '平台校验中',
    ready: '数据已就绪',
    paused: '已暂停',
    invalid: '校验未通过',
    expired: '上传会话已过期',
    verify_unavailable: '校验暂不可用',
  })[state] ?? state
export const stepState = (state: string) =>
  ({ done: 'completed', active: 'running', error: 'failed', pending: 'pending' })[state] ?? state
export const brief = (text: string, max = 100) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
type Component = UiSurface['components'][number]
export function details(
  id: string,
  title: string,
  dataKey: string,
  fields: [string, string][],
): Extract<Component, { kind: 'detail-card' }> {
  return { id, kind: 'detail-card', title, dataKey, fields: fields.map(([key, label]) => ({ key, label })) }
}
export function rows(
  id: string,
  title: string,
  dataKey: string,
  columns: [string, string, ('text' | 'status' | 'date' | 'number')?][],
): Component {
  return {
    id,
    kind: 'table',
    title,
    dataKey,
    rowKey: 'id',
    selection: 'none',
    columns: columns.map(([key, label, format]) => ({ key, label, ...(format ? { format } : {}) })),
  }
}
export function bytes(value: number) {
  if (value < 1024) return `${value} B`
  const power = Math.min(4, Math.floor(Math.log(value) / Math.log(1024)))
  return `${Number((value / 1024 ** power).toFixed(1))} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][power]}`
}
