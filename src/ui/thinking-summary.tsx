import * as React from 'react'
import { thinkingPolicyLabels } from '../contracts/thinking-policy.js'
import { structureThinking, thinkingStats } from '../contracts/thinking-metadata.js'
import { useLatestEvent } from './effect-scope.js'
import type { Copy } from './messages.js'
import type { Row } from './view-data.js'

export function statsFields(value: unknown) {
  const stats = thinkingStats(value)
  const fields: [string, string][] = []
  if (stats?.total_samples != null) fields.push(['总样本', String(stats.total_samples)])
  if (stats?.thinking_samples != null) fields.push(['思考样本数', String(stats.thinking_samples)])
  if (stats?.thinking_ratio != null)
    fields.push([
      '思考样本占比',
      new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 4 }).format(
        stats.thinking_ratio,
      ),
    ])
  return fields
}

export function ThinkingSummary({ snapshot, t }: { snapshot: unknown; t: Copy }) {
  const { thinking_contract: c, thinking_data_stats } = structureThinking(snapshot)
  const fields: [string, string][] = []
  if (c?.policy) fields.push(['思考策略', t(thinkingPolicyLabels[c.policy])])
  if (c?.model_thinking_origin)
    fields.push(['思考能力来源', t(c.model_thinking_origin === 'native' ? '基座原生' : '训练注入')])
  if (c?.template_sha256) fields.push(['模板 SHA-256', c.template_sha256.slice(0, 8)])
  if (c?.enable_thinking_default != null)
    fields.push(['默认开启思考', t(c.enable_thinking_default ? '是' : '否')])
  if (c?.preserve_thinking_default != null)
    fields.push(['默认保留历史思考', t(c.preserve_thinking_default ? '是' : '否')])
  if (c?.think_open_tag) fields.push(['思考起始标签', c.think_open_tag])
  if (c?.think_close_tag) fields.push(['思考结束标签', c.think_close_tag])
  fields.push(...statsFields(thinking_data_stats))
  if (!fields.length) return null
  return (
    <section>
      <h3>{t(c ? '思考模式契约' : '训练数据思考统计')}</h3>
      <dl>
        {fields.map(([label, value]) => (
          <div className="ms-row" key={label}>
            <dt>{t(label)}</dt>
            <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function ModelThinking({
  projectId,
  modelVersionId,
  query,
  t,
}: {
  projectId: string
  modelVersionId: string
  query: (name: string, args: Row) => Promise<Row>
  t: Copy
}) {
  const [snapshot, set] = React.useState<Row>()
  const read = useLatestEvent(query)
  React.useEffect(() => {
    let active = true
    read('read_model_structure', { projectId, modelVersionId })
      .then((value) => {
        if (active && value.model_version_id === modelVersionId) set(value)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [read, projectId, modelVersionId])
  return <ThinkingSummary snapshot={snapshot} t={t} />
}
