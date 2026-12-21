import type { Row } from './view-data.js'
function distinctDatasets(rows: Row[]) {
  const byId = new Map<string, Row>()
  for (const row of rows) if (row.id) byId.set(row.id, row)
  return [...byId.values()]
}

function datasetLabel(row: Row) {
  return row.name ? `${row.name} · ${row.id?.slice(0, 8)}` : row.id
}

export function evaluationDatasetOptions(rows: Row[]) {
  return distinctDatasets(rows)
    .filter((r) => r.format === 'benchmark-cases-v1' && r.purpose !== 'training' && r.state === 'ready')
    .map((r) => ({ value: r.id, label: datasetLabel(r) }))
}

// Purpose and format identify evaluation data. A training dataset may simply be waiting for validation.
export function trainingDatasetOptions(
  rows: Row[],
  inputs: Row | undefined,
  format: string | undefined,
  t: import('./messages.js').Copy,
  inputState?: string,
): Row[] {
  return distinctDatasets(rows)
    .filter((r) => r.purpose !== 'evaluation' && r.format !== 'benchmark-cases-v1')
    .map((r) => {
      const reason =
        r.state !== 'ready'
          ? '数据尚未就绪'
          : r.can_train === false
            ? '该数据集暂不可用于训练'
            : r.can_train !== true || !inputs || inputState === 'loading' || inputState === 'unavailable'
              ? '训练资格待核验'
              : !(inputs.datasets as string[] | undefined)?.includes(r.id ?? '')
                ? '不在当前训练输入中'
                : format && !r.format
                  ? '数据格式待核验'
                  : format && r.format !== format
                    ? '与当前训练配方不匹配'
                    : undefined
      return {
        value: r.id,
        label: `${datasetLabel(r)}${reason ? ' · ' + t(reason) : ''}`,
        disabled: !!reason,
        reason,
      }
    })
}
