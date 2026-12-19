import type { Row } from './view-data.js'
/** Show why a project-visible dataset is unavailable rather than pretending the directory is empty. */
export function trainingDatasetOptions(
  rows: Row[],
  inputs: Row | undefined,
  format: string | undefined,
  t: import('./messages.js').Copy,
  inputState?: string,
): Row[] {
  return [...new Map<string | undefined, Row>(rows.filter((r) => r.id).map((r) => [r.id, r])).values()].map(
    (r) => {
      const reason =
        r.state !== 'ready'
          ? '数据尚未就绪'
          : r.can_train !== true
            ? '平台未允许训练'
            : !inputs || inputState === 'loading' || inputState === 'unavailable'
              ? '训练资格待核验'
              : !(inputs.datasets as string[] | undefined)?.includes(r.id ?? '')
                ? '不在当前训练输入中'
                : format && !r.format
                  ? '数据格式待核验'
                  : format && r.format !== format
                    ? '与配方数据格式不匹配'
                    : undefined
      return {
        value: r.id,
        label: `${r.name ?? r.id}${r.name ? ' · ' + String(r.id).slice(0, 8) : ''}${reason ? ' · ' + t(reason) : ''}`,
        disabled: !!reason,
        reason,
      }
    },
  )
}
