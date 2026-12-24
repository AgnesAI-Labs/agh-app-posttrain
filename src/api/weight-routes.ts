// 1.4.60 workbench REST reads. These operations are not exposed by MCP.
const root = '/v1/projects/{projectId}/models/{modelVersionId}'
const range = {
  analysis_id: 'string',
  row_start: 'integer',
  col_start: 'integer',
  row_end: 'integer',
  col_end: 'integer',
}
const route = (operation: string, suffix: string, query: Record<string, string>) =>
  ({
    method: 'GET',
    path: root + suffix,
    key: false,
    operation,
    query,
  }) as const
export const weightRoutes = [
  route('read_weight_analysis', '/weight-analysis', {}),
  route('read_weight_tensors', '/weight-analysis/tensors', {
    analysis_id: 'string',
    layer_index: 'integer',
    cursor: 'string',
    limit: 'integer',
  }),
  route('read_structure_graph', '/structure/graph', { layer_index: 'integer', view: 'string' }),
  route('read_weight_tiles', '/weight-analysis/tensors/{tensorId}/tiles', {
    ...range,
    bins_x: 'integer',
    bins_y: 'integer',
    view: 'string',
    aggregation: 'string',
  }),
  route('read_weight_values', '/weight-analysis/tensors/{tensorId}/values', range),
]
