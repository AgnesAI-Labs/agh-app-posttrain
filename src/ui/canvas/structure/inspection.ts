import * as React from 'react'
import { useLatestEvent } from '../../effect-scope.js'
import type { Row } from '../../visual-model.js'
import type { Analysis } from '../../../queries/weights.js'
import type { Profile } from './profile.js'
export type Reader = import('../data.js').Job['readQuery']
export type Text = (zh: string, en: string) => string
export type Context = {
  read: Reader
  projectId?: string
  version: string
  m: Profile
  t: Text
  retry: () => void
}
export function useInspection<T>(ctx: Context, name: string, args: Row | null, attempt = 0) {
  const query = useLatestEvent(ctx.read)
  const key = args
    ? JSON.stringify([name, { ...args, projectId: ctx.projectId, modelVersionId: ctx.version }, attempt])
    : ''
  const [result, set] = React.useState<{ key: string; value?: T; error?: string }>()
  React.useEffect(() => {
    if (!key) {
      set(undefined)
      return
    }
    let live = true
    const [op, input] = JSON.parse(key)
    query(op, input)
      .then((value) => {
        if (!live) return
        const reason = typeof value.inspection_error === 'string' ? value.inspection_error : undefined
        const mismatch =
          (value.model_version_id && value.model_version_id !== input.modelVersionId) ||
          (input.analysis_id && value.analysis_id !== input.analysis_id)
        if (reason || mismatch) set({ key, error: reason || 'analysis_snapshot_mismatch' })
        else set({ key, value: value as T })
      })
      .catch(() => {
        if (live) set({ key, error: 'unavailable' })
      })
    return () => {
      live = false
    }
  }, [query, key])
  return result?.key === key
    ? { ...result, loading: false }
    : { loading: !!key, value: undefined, error: undefined }
}
export function sameVersion(m: Profile, r: { base_digest?: string | null; artifact_digest?: string | null }) {
  return (
    (!m.snapshot.base_digest || !r.base_digest || m.snapshot.base_digest === r.base_digest) &&
    (!m.snapshot.artifact_digest || !r.artifact_digest || m.snapshot.artifact_digest === r.artifact_digest)
  )
}
export function failure(reason: string, t: Text) {
  switch (reason) {
    case 'analysis_snapshot_mismatch':
    case 'cursor_invalid':
      return t('分析快照已变化，请重新读取。', 'Analysis changed. Reload the snapshot.')
    case 'baseline_unavailable':
      return t('起始权重不可用。', 'Baseline unavailable.')
    case 'rate_limit_exceeded':
      return t('请求频繁，请稍后重试。', 'Rate limited. Try again later.')
    case 'unsupported_tensor_dtype':
      return t('平台暂不支持此张量精度。', 'Unsupported tensor precision.')
    case 'values_permission_required':
      return t('当前权限不支持此读取范围。', 'The selected range requires additional access.')
    default:
      return t('暂时无法读取数据。', 'Data unavailable.')
  }
}

export function canCompare(m: Profile, a?: Analysis) {
  return (
    !!m.caps?.weight_diff &&
    !!a &&
    (a.comparison_mode === 'effective_adapter' || a.comparison_mode === 'exported') &&
    a.reason_code !== 'weight_diff_disabled_by_policy' &&
    a.reason_code !== 'baseline_unavailable'
  )
}
