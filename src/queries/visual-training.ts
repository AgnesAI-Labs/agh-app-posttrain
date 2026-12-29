import { historyRoutes } from '../api/history-routes.js'
import { queueForecast } from '../contracts/queue.js'
import { structureThinking } from '../contracts/thinking-metadata.js'
import { adapterFields, structureFields, isWeightRead, weightInputs, weightRead } from './weights.js'
import { Type as T, type TSchema, type Static } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { pathFor, readClient } from '../api/client.js'
import type { RequestBodies } from '../api/wire.js'
import { Id } from '../contracts/identifier.js'
import { isRequestError, type RequestApi } from '../training/http.js'
import { redact } from './failures.js'

const tag = T.String({ pattern: '^[A-Za-z0-9_./:-]{1,180}$' })
const cursor = T.String({ minLength: 1, maxLength: 64, pattern: '^[!-~]+$' })
const positive = T.Integer({ minimum: 1 })
const count = T.Integer({ minimum: 0 })
const time = T.String({ maxLength: 64, pattern: '^\\d{4}-\\d{2}-\\d{2}T' })
const maybe = <S extends TSchema>(schema: S) => T.Optional(T.Union([schema, T.Null()]))
const duration = T.Number({ minimum: 0 })
const scope = { round_id: maybe(Id), attempt_id: maybe(Id) }
const group = {
  index: T.Integer({ minimum: 0, maximum: 31 }),
  reward: maybe(T.Number()),
  advantage: maybe(T.Number()),
}
const span = {
  span_id: tag,
  parent_span_id: maybe(tag),
  branch_id: maybe(tag),
  phase: tag,
  step: maybe(count),
  micro_step: maybe(positive),
}
const accumulation = { accumulation_done: maybe(count), accumulation_target: maybe(positive) }
const coverage = T.Union([
  T.Literal('full'),
  T.Literal('sampled'),
  T.Literal('aggregated'),
  T.Literal('unavailable'),
])
const timing = T.Union([T.Literal('measured'), T.Literal('estimated')])
const operator = T.Object({
  node_id: tag,
  op_type: tag,
  direction: T.Union([T.Literal('forward'), T.Literal('backward')]),
  layer_sample: count,
  duration_ms: duration,
  timing_mode: timing,
})
const snapshot = T.Object({
  timing_mode: maybe(timing),
  phase: maybe(tag),
  current_phase: maybe(tag),
  coverage: T.Optional(coverage),
  global_step: maybe(count),
  total_steps: maybe(positive),
  updated_at: maybe(time),
  elapsed_seconds: maybe(duration),
  micro_step: maybe(positive),
  ...accumulation,
  active_spans: T.Optional(T.Array(T.Object({ ...span, started_at: maybe(time) }), { maxItems: 128 })),
  phase_totals_ms: T.Optional(
    T.Record(T.String({ pattern: '^[a-zA-Z0-9_-]{1,64}$' }), duration, { maxProperties: 128 }),
  ),
  event_cursor: maybe(cursor),
})
const page = { job_id: Id, ...scope, next_cursor: T.Union([cursor, T.Null()]), has_more: T.Boolean() }
const events = T.Object({
  ...page,
  schema_version: T.Literal(1),
  coverage,
  pipeline_version: tag,
  observed_at: time,
  events: T.Array(
    T.Object({
      ...span,
      ...accumulation,
      seq: positive,
      state: T.Union(['started', 'completed', 'skipped', 'failed'].map((v) => T.Literal(v))),
      at: time,
      duration_ms: maybe(duration),
      timing_mode: maybe(timing),
      trace_id: maybe(tag),
      graph_id: maybe(tag),
      graph_stage: maybe(tag),
      node_ids: maybe(T.Array(tag, { maxItems: 32 })),
      operator_spans: maybe(T.Array(operator, { maxItems: 32 })),
      group_id: maybe(tag),
      group_size: maybe(T.Integer({ minimum: 1, maximum: 32 })),
      members: T.Optional(T.Array(T.Object(group), { maxItems: 32 })),
    }),
    { maxItems: 200 },
  ),
})
export type ComputePage = Static<typeof events>
const checkpointFields = {
  checkpoint_id: tag,
  step: positive,
  epoch: maybe(duration),
  created_at: maybe(time),
  storage_status: tag,
  resumable: T.Boolean(),
}
const bytes = {
  total_bytes: count,
  uploaded_bytes: count,
  progress_pct: T.Number({ minimum: 0, maximum: 100 }),
}
const uploadFields = {
  ...bytes,
  status: T.Union(['pending', 'uploading', 'completed', 'failed', 'unavailable'].map((v) => T.Literal(v))),
  avg_speed_mbps: maybe(duration),
  started_at: maybe(time),
  completed_at: maybe(time),
  duration_seconds: maybe(duration),
}
const checkpoints = T.Object({
  job_id: Id,
  ...scope,
  total_count: count,
  latest_checkpoint_id: maybe(tag),
  items: T.Array(
    T.Object({
      ...checkpointFields,
      size_bytes: count,
      metrics: T.Object({
        train_loss: maybe(T.Number()),
        eval_loss: maybe(T.Number()),
        loss: maybe(T.Number()),
      }),
    }),
    { maxItems: 10000 },
  ),
})
const upload = T.Object({
  job_id: Id,
  ...scope,
  ...uploadFields,
  points: T.Array(T.Object({ ...bytes, at: time, phase: tag, speed_mbps: maybe(duration) }), {
    maxItems: 200,
  }),
})
export type Checkpoints = Static<typeof checkpoints>
export type Upload = Static<typeof upload>
const summaries = T.Object({
  checkpoint_count: T.Optional(count),
  checkpoints_summary: T.Optional(T.Array(T.Object(checkpointFields), { maxItems: 10000 })),
  upload_summary: T.Optional(T.Object({ ...uploadFields, point_count: T.Optional(count) })),
})
export type Summaries = Static<typeof summaries>
export function historySummary(raw: Record<string, unknown>) {
  try {
    return decode(summaries, {
      ...(raw.checkpoint_count !== undefined ? { checkpoint_count: raw.checkpoint_count } : {}),
      ...(raw.checkpoints_summary !== undefined ? { checkpoints_summary: raw.checkpoints_summary } : {}),
      ...(raw.upload_summary !== undefined ? { upload_summary: raw.upload_summary } : {}),
    })
  } catch {
    return {}
  }
}
const series = T.Object({
  ...page,
  kind: tag,
  downsampled: T.Boolean(),
  retention_window: maybe(T.String({ maxLength: 512 })),
  total_count: count,
  points: T.Array(
    T.Object({
      step: positive,
      observed_at: maybe(time),
      loss: maybe(T.Number()),
      eval_loss: maybe(T.Number()),
      learning_rate: maybe(duration),
    }),
    { maxItems: 500 },
  ),
})
const shape = T.Array(positive, { minItems: 2, maxItems: 2 })
const structure = T.Object({
  ...structureFields,
  model_version_id: Id,
  base_model_id: maybe(Id),
  structure_status: T.Union([T.Literal('ready'), T.Literal('unavailable')]),
  base_architecture: maybe(
    T.Object({
      model_type: T.Optional(tag),
      num_hidden_layers: T.Optional(T.Integer({ minimum: 1, maximum: 512 })),
      hidden_size: T.Optional(positive),
      intermediate_size: T.Optional(positive),
      num_attention_heads: T.Optional(positive),
      num_key_value_heads: T.Optional(positive),
      vocab_size: maybe(positive),
      layer_templates: T.Optional(T.Array(T.Object({ name: tag, group: tag, shape }), { maxItems: 256 })),
    }),
  ),
  adapter: maybe(
    T.Object({
      ...adapterFields,
      method: T.Optional(tag),
      rank: maybe(positive),
      alpha: maybe(T.Number()),
      dropout: maybe(T.Number()),
      merge_state: maybe(tag),
      trainable_params: maybe(count),
      total_params: maybe(count),
      trainable_ratio: maybe(duration),
      target_modules: T.Optional(T.Array(tag, { maxItems: 256 })),
      bindings: T.Optional(
        T.Array(
          T.Object({
            module: tag,
            group: tag,
            shape: maybe(shape),
            layer_indices: maybe(T.Array(count, { maxItems: 1024 })),
            attached_during_training: maybe(T.Boolean()),
            was_trainable: maybe(T.Boolean()),
            lora_a_shape: maybe(shape),
            lora_b_shape: maybe(shape),
            params_per_layer: maybe(count),
            total_module_params: maybe(count),
          }),
          { maxItems: 256 },
        ),
      ),
    }),
  ),
})
export type StructureSnapshot = Static<typeof structure> & ReturnType<typeof structureThinking>
const estimate = T.Object({
  estimated_total_steps: maybe(positive),
  unavailable_reason: maybe(T.String()),
  steps_per_epoch: maybe(positive),
  effective_global_batch_size: maybe(positive),
  gpu_count: maybe(positive),
  samples: maybe(positive),
  assumptions: T.Array(T.String({ maxLength: 512 }), { maxItems: 64 }),
})
// Project only known fields. In particular, do not pass free-form metrics or config objects to the browser.
function decode<S extends TSchema>(schema: S, raw: unknown): Static<S> {
  const result = Value.Clean(schema, structuredClone(raw))
  if (!Value.Check(schema, result)) throw Error('UPSTREAM_CONTRACT_MISMATCH')
  return result
}
export function computeSnapshot(value: unknown) {
  if (!value) return
  try {
    return decode(snapshot, value)
  } catch {
    return undefined
  }
}
const strict = { additionalProperties: false }
const jobs = { projectId: Id, jobId: Id, round_id: T.Optional(Id), attempt_id: T.Optional(Id) }
const inputs = {
  ...weightInputs,
  read_training_checkpoints: T.Object(jobs, strict),
  read_training_upload_progress: T.Object(jobs, strict),
  read_training_compute_events: T.Object(
    {
      ...jobs,
      after: T.Optional(cursor),
      trace_id: T.Optional(tag),
      graph_id: T.Optional(tag),
      node_id: T.Optional(tag),
    },
    strict,
  ),
  read_training_series: T.Object(
    { ...jobs, kind: T.Union([T.Literal('train'), T.Literal('evaluation')]), cursor: T.Optional(cursor) },
    strict,
  ),
  read_model_structure: T.Object({ projectId: Id, modelVersionId: Id }, strict),
  estimate_training_steps: T.Object(
    {
      projectId: Id,
      dataset_id: Id,
      recipe_id: tag,
      gpu_count: T.Optional(positive),
      training_options: T.Object(
        {
          num_train_epochs: T.Optional(T.Number({ exclusiveMinimum: 0 })),
          max_steps: T.Optional(positive),
          per_device_train_batch_size: T.Optional(positive),
          gradient_accumulation_steps: T.Optional(positive),
          packing: T.Optional(T.Boolean()),
        },
        strict,
      ),
    },
    strict,
  ),
}
export const isVisualQuery = (name: string): name is keyof typeof inputs => Object.hasOwn(inputs, name)
function validate<S extends TSchema>(schema: S, args: unknown): Static<S> {
  if (!Value.Check(schema, args)) throw Error('UI_INPUT_INVALID')
  return args
}
export async function visualQuery(
  rest: RequestApi,
  name: keyof typeof inputs,
  input: unknown,
  signal: AbortSignal,
) {
  if (isWeightRead(name)) return weightRead(rest, name, input, signal)
  const client = readClient((path, signal) => rest(path, { signal }))
  if (name === 'estimate_training_steps') {
    const { projectId, ...options } = validate(inputs[name], input)
    const body: RequestBodies['estimateTrainingSteps'] = { ...options, ...options.training_options }
    const raw = await rest(pathFor('estimateTrainingSteps', { projectId }), { method: 'POST', body, signal })
    const forecast = queueForecast((raw as { queue_forecast?: unknown } | null)?.queue_forecast)
    const data = decode(estimate, raw)
    return {
      ...data,
      ...(forecast ? { queue_forecast: forecast } : {}),
      unavailable_reason: data.unavailable_reason === 'gpu_count_unknown' ? data.unavailable_reason : null,
      assumptions: data.assumptions.map((x) => redact(x)),
    }
  }
  if (name === 'read_model_structure') {
    const args = validate(inputs[name], input)
    const raw = await client.models.structure(args, signal)
    const result = { ...decode(structure, raw), ...structureThinking(raw) }
    if (result.model_version_id !== args.modelVersionId) throw Error('UPSTREAM_MODEL_MISMATCH')
    return result
  }
  const params = validate(inputs[name], input)
  try {
    const history = historyRoutes.find((r) => r.operation === name)
    const loadHistory = async () => {
      if (!history) throw Error('INVALID_ROUTE')
      const search = new URLSearchParams()
      if (params.round_id) search.set('round_id', params.round_id)
      if (params.attempt_id) search.set('attempt_id', params.attempt_id)
      const path = history.path.replace('{projectId}', params.projectId).replace('{jobId}', params.jobId)
      const raw = await rest(path + (search.size ? '?' + search : ''), { signal })
      return name === 'read_training_checkpoints' ? decode(checkpoints, raw) : decode(upload, raw)
    }
    const result = history
      ? await loadHistory()
      : name === 'read_training_series'
        ? decode(series, await client.training.series({ ...params, limit: 200 }, signal))
        : decode(events, await client.training.events({ ...params, limit: 200 }, signal))
    if (
      result.job_id !== params.jobId ||
      (params.round_id && result.round_id !== params.round_id) ||
      (params.attempt_id && result.attempt_id !== params.attempt_id) ||
      ('kind' in result && 'kind' in params && result.kind !== params.kind)
    )
      throw Error('UPSTREAM_JOB_MISMATCH')
    if ('retention_window' in result && result.retention_window)
      result.retention_window = redact(result.retention_window)
    return result
  } catch (e) {
    if (name === 'read_training_compute_events' && isRequestError(e) && e.status === 410)
      return { expired: true }
    throw e
  }
}
