import { Type as T, type Static, type TSchema } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { weightRoutes } from '../api/weight-routes.js'
import { Id } from '../contracts/identifier.js'
import { isRequestError, type RequestApi } from '../training/http.js'

const opt = <S extends TSchema>(s: S) => T.Optional(T.Union([s, T.Null()]))
const count = T.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
const tag = T.String({ pattern: '^[A-Za-z0-9_./:+-]{1,512}$' })
const opaque = T.String({ pattern: '^[!-~]{1,2048}$' })
const key = T.String({ pattern: '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,511}$' })
const layer = T.Integer({ minimum: 0, maximum: 1024 })
const bins = T.Integer({ minimum: 1, maximum: 128 })
const position = { row_start: count, row_end: count, col_start: count, col_end: count }
const region = T.Object(position)
const model = { projectId: Id, modelVersionId: Id }
const snapshot = { ...model, analysis_id: opaque }
const slice = { ...snapshot, tensorId: key, ...position }
const view = T.Union([T.Literal('trained'), T.Literal('base')])
const strict = { additionalProperties: false }
export const weightInputs = {
  read_weight_analysis: T.Object(model, strict),
  read_weight_tensors: T.Object({ ...snapshot, layer_index: layer, cursor: T.Optional(opaque) }, strict),
  read_structure_graph: T.Object({ ...model, layer_index: layer, view }, strict),
  read_weight_tiles: T.Object(
    {
      ...slice,
      view: T.Union([view, T.Literal('delta')]),
      bins_x: bins,
      bins_y: bins,
      aggregation: T.Union([T.Literal('mean_abs'), T.Literal('mean'), T.Literal('max_abs')]),
    },
    strict,
  ),
  read_weight_values: T.Object(slice, strict),
}
const counts = {
  total_params: opt(count),
  trainable_params: opt(count),
  count_source: opt(tag),
  count_scope: opt(tag),
}
const identity = { base_digest: opt(tag), artifact_digest: opt(tag) }
export const structureFields = {
  ...identity,
  training_job_id: opt(Id),
  base_model_version_id: opt(Id),
  base_revision: opt(tag),
  start_checkpoint_id: opt(tag),
  capabilities: opt(
    T.Object({
      tensor_inventory: T.Optional(T.Boolean()),
      weight_diff: T.Optional(T.Boolean()),
      graph: T.Optional(T.Boolean()),
      tiles: T.Optional(T.Boolean()),
      values: T.Optional(T.Boolean()),
    }),
  ),
  training: opt(
    T.Object({
      ...counts,
      update_method: opt(tag),
      trainable_ratio: opt(T.Number({ minimum: 0, maximum: 1 })),
    }),
  ),
  artifact: opt(T.Object(counts)),
}
export const adapterFields = {
  scale: opt(T.Number()),
  binding_source: opt(tag),
  binding_coverage: opt(tag),
  bound_module_count: opt(count),
  trainable_layer_indices: opt(T.Array(layer, { maxItems: 1024 })),
  frozen_layer_indices: opt(T.Array(layer, { maxItems: 1024 })),
}
const stats = T.Object({
  changed_count: opt(count),
  epsilon: opt(T.Number()),
  delta_l2: opt(T.Number()),
  base_l2: opt(T.Number()),
  relative_delta_l2: opt(T.Number()),
  mean_abs_delta: opt(T.Number()),
  max_abs_delta: opt(T.Number()),
})
const comparison = {
  comparison_status: opt(tag),
  stats: opt(stats),
  coverage: opt(T.Object({ scope: opt(tag), total_elements: opt(count), compared_elements: opt(count) })),
}
type Endpoint = 'embed_tokens' | 'lm_head'
function endpoints(raw: unknown) {
  const found = new Set<Endpoint>()
  if (!raw || typeof raw !== 'object' || !('other_modules' in raw) || !Array.isArray(raw.other_modules))
    return []
  for (const item of raw.other_modules as unknown[]) {
    let path: unknown = item
    if (item && typeof item === 'object') {
      const row = item as Record<string, unknown>
      if (
        row.layer_index != null ||
        row.source === 'config_template' ||
        (row.shape_source != null && row.shape_source !== 'checkpoint_header')
      )
        continue
      path =
        row.module_path ?? row.tensor_name ?? row.module_name ?? row.name ?? row.module ?? row.module_type
    }
    if (typeof path !== 'string' || path.length > 512 || /(?:^|\.)(?:layers|blocks|h)\.\d+\./i.test(path))
      continue
    if (/(?:^|\.)(?:embed_tokens|word_embeddings|tok_embeddings|wte|embedding)(?:\.weight)?$/i.test(path))
      found.add('embed_tokens')
    if (/(?:^|\.)lm_head(?:\.weight)?$/i.test(path)) found.add('lm_head')
  }
  return [...found]
}
const analysis = T.Object({
  ...identity,
  model_version_id: opt(Id),
  analysis_id: opt(opaque),
  status: tag,
  reason_code: opt(tag),
  comparison_mode: opt(tag),
  precision: opt(tag),
  epsilon: opt(T.Number()),
  layers: opt(
    T.Array(T.Object({ ...comparison, layer_index: layer, tensor_count: opt(count) }), { maxItems: 1025 }),
  ),
})
const shape = T.Array(T.Integer({ minimum: 1 }), { maxItems: 16 })
const tensor = T.Object({
  ...comparison,
  tensor_id: key,
  module_id: opt(tag),
  layer_index: layer,
  module_path: opt(tag),
  role: opt(tag),
  shape_source: opt(tag),
  shape,
  axis_order: opt(T.Array(tag, { maxItems: 16 })),
  numel: opt(count),
  dtype: opt(tag),
  was_trainable: opt(T.Boolean()),
  available_views: opt(T.Array(tag, { maxItems: 3 })),
  adapter: opt(
    T.Object({
      attached_during_training: opt(T.Boolean()),
      binding_source: opt(tag),
      merge_state: opt(tag),
      rank: opt(count),
      alpha: opt(T.Number()),
      scale: opt(T.Number()),
      lora_a_shape: opt(shape),
      lora_b_shape: opt(shape),
    }),
  ),
})
const page = T.Object({
  analysis_id: opaque,
  items: T.Array(tensor, { maxItems: 100 }),
  next_cursor: opt(opaque),
})
const graph = T.Object({
  ...identity,
  model_version_id: Id,
  graph_id: opaque,
  view,
  layer_index: layer,
  source: tag,
  coverage: tag,
  graph_stage: opt(tag),
  nodes: T.Array(
    T.Object({
      node_id: tag,
      op_type: tag,
      module_path: opt(tag),
      tensor_ids: opt(T.Array(key, { maxItems: 256 })),
    }),
    { maxItems: 512 },
  ),
  edges: T.Array(T.Object({ from_node: tag, to_node: tag, kind: opt(tag) }), { maxItems: 2048 }),
})
const matrix = <S extends TSchema>(s: S, max = 128) =>
  T.Array(T.Array(s, { minItems: 1, maxItems: max }), { minItems: 1, maxItems: max })
const cells = matrix(T.Number(), 16)
const area = { analysis_id: opaque, tensor_id: key, actual_range: region }
const values = T.Object({
  ...area,
  storage_dtype: opt(tag),
  compute_dtype: opt(tag),
  dequantized: opt(T.Boolean()),
  trained_values: cells,
  base_values: opt(cells),
  delta_values: opt(cells),
})
const edges = T.Array(count, { minItems: 2, maxItems: 129 })
const tiles = T.Object({
  ...area,
  view: tag,
  aggregation: tag,
  row_edges: edges,
  col_edges: edges,
  grid: matrix(T.Union([T.Number(), T.Null()])),
  counts: matrix(count),
  missing_mask: matrix(T.Boolean()),
})
export type Analysis = Static<typeof analysis> & { other_modules?: Endpoint[] }
export type TensorPage = Static<typeof page>
export type Tensor = Static<typeof tensor>
export type Graph = Static<typeof graph>
export type Tiles = Static<typeof tiles>
export type Values = Static<typeof values>
export type StructureExtra = Static<import('@sinclair/typebox').TObject<typeof structureFields>>
export type AdapterExtra = Static<import('@sinclair/typebox').TObject<typeof adapterFields>>
type Name = keyof typeof weightInputs
export const isWeightRead = (name: string): name is Name => Object.hasOwn(weightInputs, name)
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('UPSTREAM_WEIGHT_MISMATCH')
}
function decode<S extends TSchema>(schema: S, raw: unknown): Static<S> {
  const result = Value.Clean(schema, structuredClone(raw))
  check(Value.Check(schema, result))
  return result
}
export async function weightRead(rest: RequestApi, name: Name, input: unknown, signal: AbortSignal) {
  if (!Value.Check(weightInputs[name], input)) throw Error('UI_INPUT_INVALID')
  const args = input as Static<(typeof weightInputs)[Name]>
  const route = weightRoutes.find((r) => r.operation === name)
  if (!route) throw Error('UI_INPUT_INVALID')
  let path = route.path
    .replace('{projectId}', args.projectId)
    .replace('{modelVersionId}', args.modelVersionId)
  if ('tensorId' in args) {
    const h = args.row_end - args.row_start,
      w = args.col_end - args.col_start
    if (
      args.tensorId.includes('..') ||
      h <= 0 ||
      w <= 0 ||
      (name === 'read_weight_values' && (h > 16 || w > 16))
    )
      throw Error('UI_INPUT_INVALID')
    path = path.replace('{tensorId}', args.tensorId)
  }
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(args)) if (Object.hasOwn(route.query, k)) params.set(k, String(v))
  if (name === 'read_weight_tensors') params.set('limit', '50')
  let raw: unknown
  try {
    raw = await rest(path + (params.size ? '?' + params.toString() : ''), { signal })
  } catch (error) {
    if (isRequestError(error) && [400, 403, 404, 409, 422, 429, 503].includes(error.status ?? 0))
      return { inspection_error: error.code, inspection_status: error.status }
    throw error
  }
  if ('tensorId' in args) {
    const data = name === 'read_weight_tiles' ? decode(tiles, raw) : decode(values, raw)
    check(data.analysis_id === args.analysis_id && data.tensor_id === args.tensorId)
    const r = data.actual_range
    check(
      r.row_start >= args.row_start &&
        r.row_end <= args.row_end &&
        r.col_start >= args.col_start &&
        r.col_end <= args.col_end,
    )
    const matches = (m: unknown[][], h: number, w: number) =>
      m.length === h && m.every((row) => row.length === w)
    if ('grid' in data) {
      check('bins_x' in args && data.view === args.view && data.aggregation === args.aggregation)
      const h = data.row_edges.length - 1,
        w = data.col_edges.length - 1
      check(
        h <= args.bins_y &&
          w <= args.bins_x &&
          [data.grid, data.counts, data.missing_mask].every((m) => matches(m, h, w)),
      )
      const valid = (a: number[], start: number, end: number) =>
        a[0] === start && a.at(-1) === end && a.every((v, i) => !i || v > a[i - 1])
      check(valid(data.row_edges, r.row_start, r.row_end) && valid(data.col_edges, r.col_start, r.col_end))
    } else {
      check(
        [data.base_values, data.trained_values, data.delta_values].every(
          (m) => !m || matches(m, r.row_end - r.row_start, r.col_end - r.col_start),
        ),
      )
    }
    return data
  }
  if ('analysis_id' in args) {
    const data = decode(page, raw)
    check(
      data.analysis_id === args.analysis_id && data.items.every((t) => t.layer_index === args.layer_index),
    )
    return data
  }
  if ('view' in args) {
    const data = decode(graph, raw)
    const ids = new Set(data.nodes.map((n) => n.node_id))
    check(
      data.model_version_id === args.modelVersionId &&
        data.view === args.view &&
        data.layer_index === args.layer_index &&
        ids.size === data.nodes.length &&
        data.edges.every((e) => ids.has(e.from_node) && ids.has(e.to_node)),
    )
    return data
  }
  const data = decode(analysis, raw)
  check(!data.model_version_id || data.model_version_id === args.modelVersionId)
  return { ...data, other_modules: endpoints(raw) }
}
