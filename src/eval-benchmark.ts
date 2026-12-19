import { required } from './contracts/required.js'
import type { OperationContext as ToolContext } from './operations/context.js'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { defineOperation as defineTool } from './operations/context.js'
import { Type } from '@sinclair/typebox'
import { source } from './training/tools.js'
import { cloudPreparationFailure } from './cloud/errors.js'
import { benchmarkSource } from './training/benchmark-data.js'
import { keyFor, type StateContext } from './planning/state.js'
import type { PresentWorkbench } from './workbench.js'

import {
  sha,
  canonical,
  registerSnapshot,
  readRegisteredBenchmark,
  validateSnapshot,
} from './benchmarks/library.js'
export type EvalBenchmarkRecord = {
  registry?: 'posttrain-local'
  id: string
  scope: string
  revision: number
  phase: 'prepared' | 'importing' | 'ready' | 'unknown' | 'blocked'
  createdAt: string
  updatedAt: string
  digest: string
  sourcePath: string
  sourceSha256: string
  directory: string
  benchmarkId: string
  name: string
  caseCount: number
  manifestSha256: string
  casesSha256: string
  expectedVersionId: string
  snapshotDigest: string
  versionId: string | null
  lastError: string | null
}
const prefix = (scope: string) => `eval-benchmark:${scope}:`
export function evalRecords(context: StateContext): EvalBenchmarkRecord[] {
  if (!context.store) throw Error('POSTTRAIN_STORE_UNAVAILABLE')
  const records: EvalBenchmarkRecord[] = []
  let cursor: string | undefined
  do {
    const page = context.store.scan({
      prefix: prefix(keyFor(context)),
      limit: 128,
      ...(cursor ? { cursor } : {}),
    })
    records.push(...page.rows.map((row) => row.value as unknown as EvalBenchmarkRecord))
    cursor = page.nextCursor
  } while (cursor)
  return records
}
function get(context: ToolContext, id: string) {
  const record = context.store?.get(prefix(keyFor(context)) + id) as unknown as
    | EvalBenchmarkRecord
    | undefined
  if (!record || record.scope !== keyFor(context)) throw Error('EVAL_IMPORT_NOT_FOUND')
  return record
}
function save(context: ToolContext, record: EvalBenchmarkRecord) {
  context.signal.throwIfAborted()
  record.updatedAt = new Date().toISOString()
  record.revision++
  required(context.store, 'STORE_UNAVAILABLE').set(
    prefix(record.scope) + record.id,
    JSON.parse(JSON.stringify(record)),
  )
}
async function preparedSnapshot(context: ToolContext, record: EvalBenchmarkRecord) {
  const files: string[] = []
  for (const [name, digest] of [
    ['benchmark.json', record.manifestSha256],
    ['cases.jsonl', record.casesSha256],
  ]) {
    const path = resolve(record.directory, name)
    const stat = await context.fs.stat(path)
    if (stat.kind !== 'file' || stat.size > 32 * 1024 * 1024) throw Error('EVAL_IMPORT_FILES_CHANGED')
    const bytes = await context.fs.read(path, { offset: 0, limit: stat.size + 1 })
    if (bytes.length !== stat.size || sha(bytes) !== digest) throw Error('EVAL_IMPORT_FILES_CHANGED')
    files.push(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  }
  const value = validateSnapshot({ manifest: JSON.parse(files[0]), casesText: files[1] })
  if (
    value.versionId !== record.expectedVersionId ||
    value.snapshotDigest !== record.snapshotDigest ||
    value.cases.length !== record.caseCount ||
    value.snapshot.manifest.benchmarkId !== record.benchmarkId
  )
    throw Error('EVAL_IMPORT_FILES_CHANGED')
  return value.snapshot
}
const queues = new Map<string, Promise<unknown>>()
function serial<T>(scope: string, fn: () => Promise<T>): Promise<T> {
  const previous = queues.get(scope) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(fn)
  queues.set(scope, next)
  return next.finally(() => {
    if (queues.get(scope) === next) queues.delete(scope)
  })
}
export function evalBenchmarkTools(present: PresentWorkbench) {
  const show = async (context: ToolContext, record: EvalBenchmarkRecord) => {
    const workbench = await present(context, { benchmarks: [record] })
    const value = {
      runId: record.id,
      specDigest: record.digest,
      phase: record.phase,
      registry: record.registry ?? 'eval-local',
      independentReady: record.registry === 'posttrain-local' && record.phase === 'ready',
      benchmarkId: record.benchmarkId,
      name: record.name,
      caseCount: record.caseCount,
      sourceSha256: record.sourceSha256,
      directory: record.directory,
      versionId: record.versionId,
      snapshotDigest: record.phase === 'ready' ? record.snapshotDigest : null,
      lastError: record.lastError,
      workbench,
      evaluationSubmitted: false,
      instruction:
        '题集由后训练插件自身保存；登记成功后停止，不提交评测。历史 eval-local 记录仅保留历史事实，不视为独立导入成功。后续云端登记用 freeze-benchmark.localBenchmarkRunId 引用本会话记录，经单独审批执行。',
    }
    return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structured: value }
  }
  const local = {
    isReadOnly: false,
    isDestructive: false,
    isConcurrencySafe: false,
    isOpenWorld: false,
    requiresApproval: 'never' as const,
    replay: 'idempotent' as const,
  }
  const reference = {
    runId: Type.String({
      pattern: '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$',
    }),
    specDigest: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  }
  return [
    defineTool({
      name: 'posttrain_eval_prepare',
      description:
        'Prepare all standard JSON/JSONL cases (unique caseId, prompt and answer strings) for the built-in post-training benchmark library. Creates only new session-owned benchmark.json/cases.jsonl under workspace tmp/posttrain-eval; never uploads to dataset-uploads or reuses training dataset records. Freezes exact file identities. No import or evaluation execution. No external Eval plugin, tool or service is required.',
      parameters: Type.Object(
        {
          path: Type.String({ minLength: 1, maxLength: 4096 }),
          inputFormat: Type.Literal('benchmark-cases-v1'),
          benchmarkId: Type.String({ pattern: '^[a-z0-9][a-z0-9._-]{0,63}$' }),
          name: Type.String({ minLength: 1, maxLength: 128 }),
          expectedCases: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })),
        },
        { additionalProperties: false },
      ),
      meta: local,
      async execute(input, context) {
        return serial(keyFor(context), async () => {
          if (!context.fs.create) throw Error('EXCLUSIVE_FILE_CREATE_REQUIRED')
          const original = await source(context, input.path)
          if (input.inputFormat !== 'benchmark-cases-v1')
            return cloudPreparationFailure(Error('BENCHMARK_CASES_INVALID'))
          let converted: Awaited<ReturnType<typeof benchmarkSource>>
          try {
            converted = await benchmarkSource(original, 'benchmark-cases-v1', context.signal)
          } catch (error) {
            if (error instanceof Error && error.message === 'BENCHMARK_CASES_INVALID')
              return cloudPreparationFailure(error)
            throw error
          }
          if (input.expectedCases !== undefined && converted.conversion.samples !== input.expectedCases)
            throw Error('EVAL_CASE_COUNT_MISMATCH')
          const flat = new TextDecoder()
            .decode(await converted.file.read(0, converted.file.size))
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as { caseId: string; prompt: string; answer: string })
          const cases =
            flat
              .map((row) =>
                JSON.stringify({
                  caseId: row.caseId,
                  input: { prompt: row.prompt },
                  reference: { expected: row.answer },
                }),
              )
              .join('\n') + '\n'
          if (Buffer.byteLength(cases) > 32 * 1024 * 1024) throw Error('BENCHMARK_CONVERSION_LIMIT_32_MIB')
          const manifest = {
            schemaVersion: '1.0',
            benchmarkId: input.benchmarkId,
            name: input.name.trim(),
            evalMode: 'api_single_turn',
            defaultGrader: { type: 'exact_match', caseSensitive: true, normalizeWhitespace: true },
            casesFile: 'cases.jsonl',
          }
          if (!manifest.name) throw Error('EVAL_BENCHMARK_NAME_REQUIRED')
          validateSnapshot({ manifest, casesText: cases })
          const manifestText = JSON.stringify(manifest, null, 2) + '\n'
          const digest = sha(
            JSON.stringify([converted.conversion.sourceSha256, input.inputFormat, manifest, sha(cases)]),
          )
          const existing = evalRecords(context).find(
            (record) => record.registry === 'posttrain-local' && record.digest === digest,
          )
          if (existing) {
            if (existing.phase === 'ready')
              readRegisteredBenchmark(
                required(context.store, 'STORE_UNAVAILABLE'),
                keyFor(context),
                existing.id,
              )
            else await preparedSnapshot(context, existing)
            return show(context, existing)
          }
          const id = randomUUID()
          const directory = resolve(
            context.session?.workspaceRoot ?? `/posttrain-console/${sha(keyFor(context))}`,
            'tmp/posttrain-eval',
            sha(keyFor(context)).slice(0, 24),
            id,
          )
          const snapshotDigest = sha(`${canonical(manifest)}\n---\n${cases}\n---\n`)
          const now = new Date().toISOString()
          const record: EvalBenchmarkRecord = {
            registry: 'posttrain-local',
            id,
            scope: keyFor(context),
            revision: 0,
            phase: 'prepared',
            createdAt: now,
            updatedAt: now,
            digest,
            sourcePath: input.path,
            sourceSha256: converted.conversion.sourceSha256,
            directory,
            benchmarkId: input.benchmarkId,
            name: manifest.name,
            caseCount: flat.length,
            manifestSha256: sha(manifestText),
            casesSha256: sha(cases),
            expectedVersionId: `bmv_${snapshotDigest.slice(0, 16)}`,
            snapshotDigest: `sha256:${snapshotDigest}`,
            versionId: null,
            lastError: null,
          }
          for (const [name, text] of [
            ['benchmark.json', manifestText],
            ['cases.jsonl', cases],
          ])
            await context.fs.create(resolve(directory, name), Buffer.from(text))
          save(context, record)
          return show(context, record)
        })
      },
    }),
    defineTool({
      name: 'posttrain_eval_import',
      description:
        'After native approval, import the exact frozen local cases into THIS plugin’s immutable, durable benchmark library. No external Eval plugin, subprocess, network request or cloud registration. Repeated calls verify the same owned snapshot. Historical Eval records require a fresh independent prepare. Does not execute any evaluation. Updates the ONE workbench.',
      parameters: Type.Object(
        { ...reference, reconcile: Type.Optional(Type.Boolean()) },
        { additionalProperties: false },
      ),
      meta: {
        ...local,
        isDestructive: true,
        isOpenWorld: true,
        outward: true,
        requiresApproval: 'always' as const,
      },
      async execute(input, context) {
        return serial(keyFor(context), async () => {
          if (!context.approval) throw Error('NATIVE_APPROVAL_REQUIRED')
          let record = get(context, input.runId)
          if (record.digest !== input.specDigest) throw Error('EVAL_IMPORT_DIGEST_MISMATCH')
          if (record.registry !== 'posttrain-local') throw Error('LEGACY_EVAL_RECORD_REPREPARE_REQUIRED')
          if (record.phase === 'ready') {
            readRegisteredBenchmark(required(context.store, 'STORE_UNAVAILABLE'), keyFor(context), record.id)
            return show(context, record)
          }
          const snapshot = await preparedSnapshot(context, record)
          record.phase = 'importing'
          record.lastError = null
          save(context, record)
          await show(context, record)
          context.signal.throwIfAborted()
          try {
            required(context.store, 'STORE_UNAVAILABLE').transaction(() => {
              const value = registerSnapshot(
                required(context.store, 'STORE_UNAVAILABLE'),
                record.scope,
                snapshot,
              )
              record.versionId = value.versionId
              record.phase = 'ready'
              save(context, record)
            })
          } catch {
            context.signal.throwIfAborted()
            record = get(context, input.runId)
            if (record.phase !== 'ready') {
              record.phase = 'blocked'
              record.lastError = 'BENCHMARK_IMPORT_NOT_COMMITTED'
              save(context, record)
            }
          }
          return show(context, record)
        })
      },
    }),
    defineTool({
      name: 'posttrain_eval_status',
      description:
        'Read this session/lane’s built-in benchmark records and validate durable snapshot bytes, digest and case count. No Eval plugin or source files are needed after import. Legacy external records remain historical; no automatic migration or evaluation.',
      parameters: Type.Object({ runId: Type.Optional(reference.runId) }, { additionalProperties: false }),
      meta: { ...local, isPresentational: true },
      async execute(input, context) {
        if (!input.runId) {
          const records = evalRecords(context)
          await present(context, { benchmarks: records })
          const value = {
            records: records.map((r) => ({
              runId: r.id,
              specDigest: r.digest,
              phase: r.phase,
              registry: r.registry ?? 'eval-local',
              versionId: r.versionId,
              name: r.name,
              caseCount: r.caseCount,
            })),
            evaluationSubmitted: false,
          }
          return { structured: value, content: [{ type: 'text' as const, text: JSON.stringify(value) }] }
        }
        const runId = input.runId
        return serial(keyFor(context), async () => {
          const record = get(context, runId)
          if (record.phase === 'ready' && record.registry === 'posttrain-local')
            readRegisteredBenchmark(required(context.store, 'STORE_UNAVAILABLE'), keyFor(context), record.id)
          return show(context, record)
        })
      },
    }),
  ]
}
