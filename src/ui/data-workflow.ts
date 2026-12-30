import { createElement as h, useEffect, useState } from 'react'
import { sampleCheck, SampleError } from '../contracts/file-check.js'
import type { Copy } from './messages.js'
import type { Row } from './visual-model.js'

// Bind feedback to the selected file so a late read cannot approve a replacement.
export function useBenchmarkCheck(file: File | undefined) {
  const [result, setResult] = useState<{ file: File; error?: SampleError | string }>()
  useEffect(() => {
    if (!file) return
    let active = true
    void file
      .arrayBuffer()
      .then((buffer) => {
        if (!active) return
        const cases = sampleCheck(false)
        cases.feed(new Uint8Array(buffer))
        cases.finish()
        setResult({ file })
      })
      .catch((error) => {
        if (active)
          setResult({ file, error: error instanceof SampleError ? error : '无法读取文件，请重新选择。' })
      })
    return () => {
      active = false
    }
  }, [file])
  if (!file) return
  return result?.file === file ? result : { file, pending: true }
}

export function BenchmarkFormat({ t }: { t: Copy }) {
  return h(
    'div',
    { className: 'pt-benchmark-format' },
    h(
      'p',
      { className: 'pt-observation-note' },
      t(
        '支持 UTF-8 JSON 数组或 JSONL（每行一题）。每题包含唯一的 caseId、问题 prompt 和参考答案 answer，均为非空文本。',
      ),
    ),
    h('code', null, '{"caseId":"q1","prompt":"2 + 2 = ?","answer":"4"}'),
  )
}

const sources = [
  ['file', '上传新文件', '支持 JSON 和 JSONL 文件。审批前仅在本机校验。'],
  ['dataset', '已上传的云端数据', '复用项目中已上传的评测数据，无需重复上传文件。'],
  ['catalog', '平台公共题集', '使用平台提供的题目和评分规则。'],
  ['url', '从网址导入', '平台将读取公开的 HTTPS 文件。请勿填写凭据或签名链接。'],
  ['local', '本地题库', '从本地题库选择题集。确认创建后，题目和参考答案将提交到当前项目。'],
] as const

export const benchmarkFields = ['name', 'scorer', 'split', 'license', 'maxCompletionTokens', 'stopSequences']

export function benchmarkHint(draft: Row, customStops: boolean) {
  if (!draft.name?.trim()) return '请填写题集名称。'
  if (!draft.scorer) return '请选择评分器。'
  const stops = draft.stopSequences
  if (
    customStops &&
    (!stops?.length ||
      stops.length > 4 ||
      new Set(stops).size !== stops.length ||
      stops.some((s: string) => !s.trim() || s.length > 64))
  )
    return '请填写 1 至 4 个不同的停止词，每个最多 64 个字符。'
  return ''
}

// Only continue the click that prepared this exact request. Never auto-run a restored draft.
export function preparedBenchmark(result: Row | undefined, request: Row) {
  const value = result?.structured ?? result
  if (
    !value ||
    result?.isError ||
    value.phase !== 'prepared' ||
    value.operation !== 'freeze-benchmark' ||
    !value.runId ||
    !value.specDigest ||
    !value.review
  )
    return
  const review = value.review
  if (
    !Object.keys({ ...review, ...request }).every(
      (key) => JSON.stringify(review[key]) === JSON.stringify(request[key]),
    )
  )
    return
  return { runId: value.runId, specDigest: value.specDigest }
}

export function scorerLabel(id: string, t: Copy) {
  const label: Record<string, string> = {
    'exact-text-v1': '精确文本匹配',
    'gsm8k-v1': '数学答案评分',
    'multiple-choice-v1': '选择题评分',
  }
  return Object.hasOwn(label, id) ? t(label[id]) + ' · ' + id : id
}

export function ScoringNote({ id, t }: { id?: string; t: Copy }) {
  const notes: Record<string, string> = {
    'exact-text-v1': '适合固定答案。标准答案为“北京”时，回答“答案是北京”可能不得分。',
    'gsm8k-v1': '适合 GSM8K 格式的数学题，按最终数值答案评分。',
    'multiple-choice-v1': '适合选择题，请确保参考答案和模型输出使用一致的选项标识。',
  }
  return h(
    'p',
    { className: 'pt-observation-note' },
    t(
      id && Object.hasOwn(notes, id)
        ? notes[id]
        : '题集创建后评分规则固定。如需更换，请用同一份数据创建新题集。',
    ),
  )
}

export function SourcePicker({
  value,
  localOnly,
  onChoose,
  disabled,
  t,
}: {
  value: string
  localOnly: boolean
  onChoose: (source: string) => void
  disabled: boolean
  t: Copy
}) {
  return h(
    'section',
    { className: 'pt-source-picker' },
    h(
      'label',
      null,
      t('题集来源'),
      h(
        'select',
        {
          'aria-label': t('题集来源'),
          value,
          disabled,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChoose(e.currentTarget.value),
        },
        ...sources.map(([key, label]) => h('option', { key, value: key }, t(label))),
      ),
    ),
    value === 'file'
      ? h(
          'label',
          { className: 'pt-local-only' },
          h('input', {
            type: 'checkbox',
            checked: localOnly,
            disabled,
            onChange: (e) => onChoose(e.currentTarget.checked ? 'library' : 'file'),
          }),
          t('仅保存到本地题库'),
        )
      : null,
    h(
      'p',
      { className: 'pt-observation-note' },
      t(
        localOnly
          ? '仅保存到本机。以后从「本地题库」创建云端题集时再选择评分器。'
          : (sources.find((s) => s[0] === value)?.[2] ?? ''),
      ),
    ),
  )
}

export function nextDataAction(row: Row, projectId: string) {
  if (
    !projectId ||
    (row.projectId && row.projectId !== projectId) ||
    row.retired ||
    !['ready', 'succeeded', 'completed'].includes(row.phase ?? '') ||
    (row.cloudPhase && !['ready', 'succeeded', 'completed'].includes(row.cloudPhase))
  )
    return
  const freeze = (source: Row) => ({
    label: '创建题集',
    flow: 'freeze',
    args: { request: { operation: 'freeze-benchmark', projectId, name: row.name, ...source } },
  })
  if (row.kind === 'benchmark' && row.runId) return freeze({ localBenchmarkRunId: row.runId })
  if (row.operation === 'freeze-benchmark' && row.remoteId && row.caseCount !== 0)
    return {
      label: '发起评测',
      flow: 'evaluation',
      args: { request: { operation: 'evaluation', projectId, benchmarkVersionId: row.remoteId } },
    }
  if (!['upload', 'dataset'].includes(row.kind ?? '')) return
  const id = row.kind === 'upload' ? row.datasetId : row.id
  if (!id) return
  if (row.format === 'benchmark-cases-v1') return freeze({ datasetVersionId: id })
  if (
    row.purpose !== 'evaluation' &&
    row.can_train === true &&
    ['alpaca-sft-v1', 'alpaca-pairwise-v1'].includes(row.format ?? '')
  )
    return { label: '发起训练', flow: 'training', args: { action: 'start', projectId, datasetId: id } }
}
