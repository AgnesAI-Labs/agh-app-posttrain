import { useLatestEvent } from './effect-scope.js'
import { Loading, FileSkeleton } from './loading.js'
import { createElement as h, useEffect, useCallback, useRef, useState } from 'react'
import { Icon } from '@agnes/web-ui'
import type { Copy } from './messages.js'
import type { Row } from './visual-model.js'

const types: Record<string, string> = {
  model_weights: '模型权重',
  model_metadata: '模型元数据',
  lora_adapter: 'LoRA 适配器',
  metrics: '训练指标',
  checkpoint: '检查点',
}
const validId = (id: string) =>
  /^[a-zA-Z0-9_.@/-]{1,128}$/.test(id) &&
  !id.split('/').some((segment) => segment === '.' || segment === '..' || !segment)
type DirectoryProps = {
  projectId: string
  jobId?: string
  modelVersionId?: string
  query: (name: string, args: Row) => Promise<Row>
  busy: boolean
  t: Copy
  onDownload: (id: string) => void
}

function ArtifactDirectory({ projectId, jobId, modelVersionId, query, busy, t, onDownload }: DirectoryProps) {
  const [items, setItems] = useState<Row[]>([]),
    [next, setNext] = useState<number | null>(null)
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [manual, setManual] = useState('')
  const request = useLatestEvent(query),
    epoch = useRef(0)
  const read = useCallback(
    async (page = 1) => {
      const id = ++epoch.current
      setLoading(true)
      setError('')
      try {
        let job = jobId
        if (!job && modelVersionId) {
          const result = await request('read_model_training_result', { projectId, modelVersionId })
          if (id !== epoch.current) return
          if (result.platform?.model_version_id && result.platform.model_version_id !== modelVersionId)
            throw Error('MODEL_MISMATCH')
          job = result.jobId
        }
        if (!job) throw Error('JOB_UNAVAILABLE')
        const data = await request('list_training_artifacts', { projectId, jobId: job, page })
        if (id !== epoch.current) return
        const rows: Row[] = data.items ?? []
        setItems((old) => (page === 1 ? rows : [...old, ...rows]))
        setNext(
          data.next_page !== undefined && Number.isSafeInteger(data.next_page) && data.next_page > page
            ? data.next_page
            : null,
        )
      } catch {
        if (id === epoch.current) setError('产物目录读取失败，请重试。')
      } finally {
        if (id === epoch.current) setLoading(false)
      }
    },
    [projectId, jobId, modelVersionId, request],
  )
  useEffect(() => {
    setItems([])
    setNext(null)
    void read()
    return () => {
      epoch.current++
    }
  }, [read])
  const disabled = busy || loading
  return h(
    'div',
    { className: 'pt-artifacts', 'aria-busy': loading },
    h(
      'div',
      { className: 'pt-artifacts-tools' },
      loading
        ? h(Loading, { t, label: t(items.length ? '正在更新产物列表…' : '正在读取训练产物…') })
        : error && !items.length
          ? null
          : h(
              'span',
              { role: 'status' },
              t(items.length ? '已加载 {count} 个文件' : '暂无产物', { count: items.length }),
            ),
      h(
        'button',
        { type: 'button', className: 'pt-task-link', disabled, onClick: () => void read() },
        h(Icon, { name: 'refresh-cw', size: 16 }),
        t('刷新产物'),
      ),
    ),
    loading && !items.length ? h(FileSkeleton) : null,
    error ? h('p', { role: 'alert' }, t(error)) : null,
    items.length
      ? h(
          'ul',
          { className: 'pt-artifacts-list' },
          ...items.map((row) => {
            const id = row.artifact_id ?? row.artifactId ?? row.id ?? '',
              name = row.name || id,
              sha = (row.digest as { value?: string } | undefined)?.value
            const weights = ['model_weights', 'lora_adapter', 'checkpoint'].includes(row.type ?? '')
            return h(
              'li',
              { key: id, className: 'pt-artifact-row' },
              h(
                'span',
                { className: 'pt-artifact-icon' + (weights ? ' is-weight' : ''), 'aria-hidden': true },
                h(Icon, { name: weights ? 'file' : 'file-text', size: 18 }),
              ),
              h(
                'div',
                { className: 'pt-artifact-file' },
                h('strong', null, name),
                h(
                  'small',
                  null,
                  t(types[row.type ?? ''] ?? row.type ?? '文件'),
                  id !== name ? ' · ' + id : null,
                ),
              ),
              sha
                ? h(
                    'details',
                    { className: 'pt-artifact-hash' },
                    h(
                      'summary',
                      { title: sha },
                      'SHA-256 ',
                      h('code', null, sha.slice(0, 8) + '…' + sha.slice(-6)),
                    ),
                    h('code', null, sha),
                  )
                : null,
              h(
                'button',
                {
                  type: 'button',
                  className: 'pt-artifact-download',
                  disabled: disabled || !validId(id),
                  'aria-label': t('下载 {file}', { file: name }),
                  onClick: () => onDownload(id),
                },
                h(Icon, { name: 'download', size: 16 }),
                t('下载'),
              ),
            )
          }),
        )
      : null,
    next
      ? h(
          'button',
          { type: 'button', className: 'pt-task-link', disabled, onClick: () => void read(next) },
          t('加载更多产物'),
        )
      : null,
    modelVersionId && !loading
      ? h(
          'details',
          { className: 'pt-artifact-manual', open: !items.length || undefined },
          h('summary', null, t('按产物 ID 下载')),
          h(
            'div',
            null,
            h('input', {
              'aria-label': t('产物 ID'),
              placeholder: t('产物 ID'),
              value: manual,
              disabled,
              maxLength: 128,
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
                setManual(e.target.value),
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'pt-task-btn',
                disabled: disabled || !validId(manual.trim()),
                onClick: () => onDownload(manual.trim()),
              },
              t('下载'),
            ),
          ),
        )
      : null,
  )
}

export function Artifacts({
  projectId,
  jobId,
  phase,
  query,
  onAction,
  busy,
  t,
}: Omit<DirectoryProps, 'onDownload'> & { phase: string; onAction: (flow: string, args: Row) => void }) {
  const [expanded, setExpanded] = useState(false)
  if (!['succeeded', 'completed'].includes(phase)) return null
  return h(
    'details',
    {
      className: 'pt-task-card pt-artifact-section',
      open: expanded,
      onToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => setExpanded(event.currentTarget.open),
    },
    h('summary', null, t('训练产物'), h(Icon, { name: 'chevron-down', size: 16 })),
    expanded
      ? h(ArtifactDirectory, {
          projectId,
          jobId,
          query,
          busy,
          t,
          onDownload: (artifactId) =>
            onAction('artifact-download', {
              request: { operation: 'artifact-download', projectId, jobId, artifactId },
            }),
        })
      : null,
  )
}

export function ArtifactDialog({
  w,
  state,
  query,
  t,
  onClose,
}: {
  w: ReturnType<typeof import('./visual-controller.js').useVisualWorkspace>
  state: Row
  query: DirectoryProps['query']
  t: Copy
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { projectId, modelVersionId, jobId, operation } = w.args.request ?? {}
  const source = [...(state.refs?.training ?? []), ...(state.trainingOutputs ?? [])].find(
    (row) =>
      row.projectId === projectId &&
      row.outputModelId === modelVersionId &&
      ['succeeded', 'completed'].includes(row.phase ?? '') &&
      row.remoteId,
  )
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])
  const download = (artifactId: string) => {
    if (
      w.downloadArtifact({
        operation,
        projectId,
        ...(modelVersionId ? { modelVersionId } : { jobId }),
        artifactId,
      })
    )
      onClose()
  }
  const locked = w.busy && !w.connectionFailed
  const close = () => {
    if (!locked) onClose()
  }
  return h(
    'dialog',
    {
      ref: dialog,
      className: 'pt-artifact-dialog',
      'aria-labelledby': 'pt-download-title',
      onCancel: (e: React.SyntheticEvent<HTMLDialogElement>) => {
        e.preventDefault()
        close()
      },
    },
    h(
      'header',
      null,
      h(
        'div',
        null,
        h('h2', { id: 'pt-download-title' }, t('下载模型产物')),
        h('p', null, t('选择文件，审批通过后浏览器会自动开始下载。')),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'pt-task-icon',
          'aria-label': t('关闭'),
          disabled: locked,
          onClick: close,
        },
        h(Icon, { name: 'x', size: 18 }),
      ),
    ),
    h(
      'div',
      { className: 'pt-artifact-body', ref: w.form },
      projectId &&
        h(ArtifactDirectory, {
          projectId,
          modelVersionId,
          jobId: source?.remoteId ?? jobId,
          query,
          busy: w.busy,
          t,
          onDownload: download,
        }),
    ),
  )
}
