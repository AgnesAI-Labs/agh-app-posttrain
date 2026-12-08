import type { OperationContext as ToolContext } from '../operations/context.js'
import { readRegisteredBenchmark } from '../benchmarks/library.js'
import type { PresentWorkbench } from '../workbench.js'
import { Type } from '@sinclair/typebox'
import { defineOperation as defineTool } from '../operations/context.js'
import { keyFor } from '../planning/state.js'
import { source } from '../training/tools.js'
import { hashSource } from '../training/upload.js'
import { CloudInput, Id, done, type CloudRecord } from './contracts.js'
import type { CloudEngine } from './engine.js'
import { cloudPreparationFailure } from './errors.js'
import { showCloud } from './workbench.js'

const local = { isReadOnly: false, isDestructive: false, isConcurrencySafe: false, isOpenWorld: false, replay: 'idempotent' as const, requiresApproval: 'never' as const }
const effect = { ...local, isDestructive: true, isOpenWorld: true, outward: true, requiresApproval: 'always' as const }
const reference = { runId: Id, specDigest: Type.String({ pattern: '^[a-f0-9]{64}$' }) }
export function cloudResult(record: CloudRecord, workbench?: boolean) {
  const { series, ...facts } = record.observation ?? {}
  const observation = record.observation ? { ...facts, ...(Array.isArray(series) ? { metricSeries: series.map(raw => {
    const item = raw as { name: string; points?: { step: number }[] }
    return { name: item.name, samples: item.points?.length ?? 0, lastStep: item.points?.at(-1)?.step ?? null }
  }) } : {}) } : null
  const result = { runId: record.id, specDigest: record.digest, operation: record.input.operation, phase: record.phase,
    review: record.input,
    projectId: record.input.projectId, modelVersionId: record.modelVersionId ?? null, remoteId: record.remoteId,
    observedAt: record.observedAt, lastError: record.lastError, observation,
    ...(workbench === undefined ? {} : { workbench }),
    instruction: '仅在右侧跟踪实际步骤和进度。聊天只询问、确认、说明阻塞或返回用户请求的试聊回答。prepared 不表示已执行；成功删除受理不表示资源已释放。' }
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structured: result }
}
export function cloudTools(getEngine: () => Promise<CloudEngine>, present?: PresentWorkbench) {
  const show = async (context: ToolContext, record: CloudRecord) => present ? present(context, { cloud: [record] }) : showCloud(context, record)
  return [
    defineTool({ name: 'posttrain_cloud_prepare', description: 'Freeze a public MCP 1.4.19 operation for separate native approval: model import/download/retirement, benchmark freeze/default, deployment/startup/output budget, smoke or full evaluation, evaluation lease acquire/release, stop or chat. Only registered project assets and owned session/lane references. No training-card locking or pricing. Historical Harness extensions are not in the public contract. Upload/registration requests stop at registration when evaluation was not requested.',
      parameters: Type.Object({ request: CloudInput, newAttempt: Type.Optional(Type.Boolean()) }, { additionalProperties: false }), meta: local,
      async execute({ request: input, newAttempt }, context) {
        try {
          const engine = await getEngine(); const scope = keyFor(context)
          let file
          if (input.operation === 'upload-raw') {
            const value = await source(context, String(input.path))
            if (value.size > 256 * 1024) throw new Error('HARNESS_RAW_UPLOAD_LIMIT_256_KIB')
            file = { path: String(input.path), name: value.name, size: value.size, sha256: await hashSource(value, context.signal) }
          }
          const localSource = input.operation === 'freeze-benchmark' && input.localBenchmarkRunId ? { scope, runId: input.localBenchmarkRunId, snapshot: readRegisteredBenchmark(context.store!, scope, input.localBenchmarkRunId).snapshot } : undefined
          const wake = await context.wake?.bind()
          const record = await engine.prepare(scope, input as CloudInput, context.signal, wake?.bindingId ?? null, file, newAttempt, localSource)
          return cloudResult(record, await show(context, record))
        } catch (error) { context.signal.throwIfAborted(); return cloudPreparationFailure(error) }
      } }),
    defineTool({ name: 'posttrain_cloud_execute', description: 'Execute the exact frozen cloud request ONLY after native approval. Unknown idempotent submissions reconcile using the SAME record/key/body with reconcile=true. Raw upload or chat outcomes unknown require provider reconciliation and cannot be blindly retried. No tokens, signed upload URLs or raw dataset bytes are returned.',
      parameters: Type.Object({ ...reference, reconcile: Type.Optional(Type.Boolean()) }, { additionalProperties: false }), meta: effect,
      async execute(input, context) {
        if (!context.approval) throw new Error('NATIVE_APPROVAL_REQUIRED')
        const engine = await getEngine(); const scope = keyFor(context); const original = engine.get(scope, input.runId)
        const file = original.input.operation === 'upload-raw' ? await source(context, original.file!.path) : undefined
        const record = await engine.execute(scope, input.runId, input.specDigest, context.signal, file, input.reconcile)
        return cloudResult(record, await show(context, record))
      } }),
    defineTool({ name: 'posttrain_cloud_status', description: 'Read and observe only this session/lane’s cloud operation. Refresh real progress, Loss/LR curves, quality results, deployment readiness or evaluation results ONLY in the right workbench. A 45-second watch is bounded; keep observing while the user requests tracking. Do not repeat progress in chat.',
      parameters: Type.Object({ runId: Id, watchSeconds: Type.Optional(Type.Integer({ minimum: 0, maximum: 45 })) }, { additionalProperties: false }),
      meta: { ...local, isPresentational: true },
      async execute(input, context) {
        const engine = await getEngine(); const scope = keyFor(context)
        const deadline = Date.now() + Math.min((input.watchSeconds ?? 0) * 1000, Math.max(0, context.timeoutMs - 2000))
        let record = engine.get(scope, input.runId); let shown = false
        do {
          context.signal.throwIfAborted()
          record = await engine.observe(scope, record.id, context.signal); shown = await show(context, record)
          if (Date.now() >= deadline || record.input.operation === 'lease-acquire' && record.phase === 'active' || done(record.phase) || ['prepared', 'unknown', 'rejected'].includes(record.phase)) break
          await new Promise<void>((resolve, reject) => {
            const aborted = () => { clearTimeout(timer); reject(context.signal.reason) }
            const timer = setTimeout(() => { context.signal.removeEventListener('abort', aborted); resolve() }, Math.min(2500, Math.max(1, deadline - Date.now())))
            context.signal.addEventListener('abort', aborted, { once: true })
          })
        } while (Date.now() <= deadline)
        return cloudResult(record, shown)
      } }),
    defineTool({ name: 'posttrain_cloud_cancel', description: 'After separate native approval request cancellation of this session’s planned-training or evaluation. Harness training requires its verified native_job_id mapping. Acceptance is not cancelled or resource released; observe until the actual terminal state.',
      parameters: Type.Object(reference, { additionalProperties: false }), meta: effect,
      async execute(input, context) {
        if (!context.approval) throw new Error('NATIVE_APPROVAL_REQUIRED')
        const record = await (await getEngine()).cancel(keyFor(context), input.runId, input.specDigest, context.signal)
        return cloudResult(record, await show(context, record))
      } }),
    defineTool({ name: 'posttrain_cloud_list', description: 'List this conversation/lane’s cloud operation records only. Does not create work or select another session’s jobs.',
      parameters: Type.Object({}, { additionalProperties: false }), meta: { ...local, isReadOnly: true, isConcurrencySafe: true, replay: 'safe' },
      async execute(_input, context) {
        const records = (await getEngine()).list(keyFor(context)).slice(-100).map(record => ({ runId: record.id, operation: record.input.operation, phase: record.phase, updatedAt: record.updatedAt, specDigest: record.digest }))
        return { content: [{ type: 'text', text: JSON.stringify({ records }) }], structured: { records } }
      } }),
  ]
}
