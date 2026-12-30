import { hasControl } from './contracts/control-characters.js'
import { randomUUID } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Type } from '@sinclair/typebox'
import { defineTool, type ToolContext } from '@agnes/plugin-runtime'
import { Id } from './cloud/contracts.js'
import { artifactPage, uuid } from './training/contracts.js'
import type { startTrainingRuntime } from './training/runtime.js'
import { transfer, writerArgv, type Download, type DownloadFile } from './artifact-transfer.js'

type Runtime = Pick<Awaited<ReturnType<typeof startTrainingRuntime>>, 'auth' | 'cloud' | 'query'>
type RecordRow = Download & {
  id: string
  owner: string
  expires: number
  controller: AbortController
  work?: Promise<void>
}
const owner = (ctx: ToolContext, rt: Runtime) =>
  JSON.stringify([ctx.session.key, ctx.session.lane, ctx.session.workspaceRoot, rt.auth.require().epoch])
const options = { additionalProperties: false }
const directory = Type.String({
  minLength: 1,
  maxLength: 4096,
  description: 'Directory on the session machine. Use . for the current workspace.',
})
const names = Type.Array(Type.String({ minLength: 1, maxLength: 255 }), {
  minItems: 1,
  maxItems: 128,
  uniqueItems: true,
})
const result = (value: object) => ({
  structured: value,
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
})
function destination(input: string, ctx: ToolContext) {
  const root = ctx.session.workspaceRoot
  if (
    !isAbsolute(root) ||
    !input.trim() ||
    input.startsWith('~') ||
    hasControl(input) ||
    /[\u202a-\u202e\u2066-\u2069]/.test(input) ||
    input.split(/[\\/]/).includes('..') ||
    (sep === '/' && input.includes('\\')) ||
    /^[a-z]+:\/\//i.test(input)
  )
    throw Error('INVALID_DOWNLOAD_DIRECTORY')
  const path = resolve(root, input),
    rel = relative(root, path)
  if (rel.split(sep).some((segment) => /^\.(git|agh|ssh|codex)$/i.test(segment)))
    throw Error('INVALID_DOWNLOAD_DIRECTORY')
  if ((isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) && !ctx.session.fullAccess)
    throw Error('DOWNLOAD_OUTSIDE_WORKSPACE')
  return path
}
async function select(
  rt: Runtime,
  projectId: string,
  jobId: string,
  ids: string[] | undefined,
  signal: AbortSignal,
) {
  const selected: DownloadFile[] = []
  const seen = new Set<string>()
  let page = 1
  for (let i = 0; i < 100; i++) {
    const data = artifactPage(
      await rt.query('research', 'list_training_artifacts', { projectId, jobId, page }, signal),
    )
    for (const item of data.items) {
      const id = item.artifact_id,
        name = item.name.normalize('NFC')
      if (ids && !ids.includes(id)) continue
      if (
        !/^[a-zA-Z0-9_.-]{1,128}$/.test(id) ||
        id === '.' ||
        id.includes('..') ||
        !/^[\p{L}\p{N}_-][\p{L}\p{N}._ @()+-]*$/u.test(name) ||
        /[. ]$/.test(name) ||
        Buffer.byteLength(name) > 255 ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
      )
        throw Error('UNSAFE_ARTIFACT_NAME_OR_ID')
      if (/^(agents\.md|agh\.ya?ml)$/i.test(name.normalize('NFKC'))) throw Error('UNSAFE_ARTIFACT_NAME_OR_ID')
      if (seen.has(name.toLowerCase()) || selected.some((file) => file.id === id))
        throw Error('AMBIGUOUS_ARTIFACT')
      seen.add(name.toLowerCase())
      selected.push({ id, name, sha256: item.digest.value })
      if (selected.length > 128) throw Error('SELECT_UP_TO_128_FILES')
    }
    if (!data.next_page) {
      if (!selected.length || (ids && ids.length !== selected.length)) throw Error('ARTIFACT_NOT_FOUND')
      return selected
    }
    if (data.next_page <= page) break
    page = data.next_page
  }
  throw Error('ARTIFACT_DIRECTORY_INCOMPLETE')
}
// Host requires JSON-safe evidence even for optional fields on a completed effect.
function summary(row: RecordRow) {
  const elapsed = (row.finished ?? Date.now()) - (row.started ?? Date.now())
  return result({
    downloadId: row.id,
    directory: row.directory,
    jobId: row.jobId,
    projectId: row.projectId,
    state: !row.started
      ? 'prepared'
      : !row.finished
        ? 'running'
        : row.error === 'CANCELLED'
          ? 'cancelled'
          : row.error
            ? 'failed'
            : 'completed',
    ...(row.error ? { error: row.error } : {}),
    bytesTransferred: row.bytes,
    ...(elapsed > 0 ? { averageBytesPerSecond: Math.round((row.bytes * 1000) / elapsed) } : {}),
    verifiedFiles: row.files.slice(0, row.saved).map((f) => ({ ...f, path: resolve(row.directory, f.name) })),
    totalFiles: row.files.length,
    remaining: row.files.slice(row.saved).map((f) => f.name),
    currentBytes: row.currentBytes,
    ...(row.totalBytes !== undefined ? { currentFileBytes: row.totalBytes } : {}),
  })
}
async function wait(row: RecordRow, ms: number, signal: AbortSignal) {
  if (row.work && !row.finished && ms > 0) {
    const timer = new AbortController()
    try {
      await Promise.race([
        row.work,
        delay(ms, undefined, { signal: AbortSignal.any([signal, timer.signal]), ref: false }),
      ])
    } finally {
      timer.abort()
    }
  }
  return summary(row)
}

// One profile registration, isolated by login, workspace, session and lane.
// A consumed plan remains the status/idempotency record. Never store a signed link.
export function artifactTools(runtime: () => Promise<Runtime>, fetcher: typeof fetch = fetch) {
  const rows = new Map<string, RecordRow>()
  function lookup(id: string, ctx: ToolContext, rt: Runtime) {
    const row = rows.get(id)
    if (!row || row.owner !== owner(ctx, rt) || (!row.started && row.expires <= Date.now()))
      throw Error('DOWNLOAD_NOT_FOUND_OR_EXPIRED')
    return row
  }
  const local = {
    isReadOnly: false,
    isConcurrencySafe: false,
    isDestructive: false,
    isOpenWorld: false,
    replay: 'idempotent' as const,
    requiresApproval: 'never' as const,
  }
  return [
    defineTool({
      name: 'posttrain_artifact_prepare',
      description:
        'Prepare a local download of training artifacts. Read the registered SHA-256 manifest only. Specify artifactIds or explicitly select all. Does not fetch file contents.',
      parameters: Type.Object(
        { projectId: Id, jobId: Id, directory, artifactIds: Type.Union([Type.Literal('all'), names]) },
        options,
      ),
      meta: { ...local, isOpenWorld: true, replay: 'never' },
      async execute(input, ctx) {
        const rt = await runtime(),
          projectId = uuid(input.projectId),
          jobId = uuid(input.jobId)
        const path = destination(input.directory, ctx)
        if (!ctx.sandbox?.openProcess) throw Error('SESSION_WRITER_UNAVAILABLE')
        const files = await select(
          rt,
          projectId,
          jobId,
          input.artifactIds === 'all' ? undefined : input.artifactIds,
          ctx.signal,
        )
        ctx.signal.throwIfAborted()
        for (const [id, row] of rows)
          if ((row.finished ? row.finished + 86400000 : row.started ? Infinity : row.expires) <= Date.now())
            rows.delete(id)
        if (rows.size >= 128) {
          // Keep pending approvals and running transfers. Evicted IDs fail closed on replay.
          let oldest: RecordRow | undefined
          for (const row of rows.values())
            if (row.finished !== undefined && row.finished < (oldest?.finished ?? Infinity)) oldest = row
          if (!oldest) throw Error('DOWNLOAD_QUEUE_FULL')
          rows.delete(oldest.id)
        }
        const id = randomUUID(),
          expires = Date.now() + 600000
        rows.set(id, {
          id,
          owner: owner(ctx, rt),
          projectId,
          jobId,
          directory: path,
          files,
          expires,
          saved: 0,
          bytes: 0,
          currentBytes: 0,
          controller: new AbortController(),
        })
        return result({
          expiresAt: new Date(expires).toISOString(),
          files,
          approvalInput: {
            downloadId: id,
            projectId,
            jobId,
            directory: path,
            fileNames: files.map((f) => f.name),
          },
        })
      },
    }),
    defineTool({
      name: 'posttrain_artifact_download',
      description:
        'Save the exact prepared files to a session-local directory. One native approval per batch. Never overwrites. Verify status before reporting success.',
      parameters: Type.Object(
        { downloadId: Id, projectId: Id, jobId: Id, directory, fileNames: names },
        options,
      ),
      meta: {
        ...local,
        isOpenWorld: true,
        outward: true,
        requiresApproval: 'always',
        replay: 'never',
        paths: [{ arg: 'directory', access: 'write' }],
      },
      async execute(input, ctx) {
        if (!ctx.approval?.requestId) throw Error('NATIVE_APPROVAL_REQUIRED')
        const rt = await runtime(),
          row = lookup(input.downloadId, ctx, rt)
        if (
          input.projectId !== row.projectId ||
          input.jobId !== row.jobId ||
          input.directory !== row.directory ||
          destination(input.directory, ctx) !== row.directory ||
          JSON.stringify(input.fileNames) !== JSON.stringify(row.files.map((f) => f.name))
        )
          throw Error('DOWNLOAD_PLAN_MISMATCH')
        if (row.started) return summary(row)
        if (!ctx.sandbox?.openProcess) throw Error('SESSION_WRITER_UNAVAILABLE')
        await rt.cloud.membership(row.projectId, ctx.signal, true)
        ctx.signal.throwIfAborted()
        if (row.started) return summary(row)
        if (row.expires <= Date.now()) throw Error('DOWNLOAD_NOT_FOUND_OR_EXPIRED')
        if ([...rows.values()].filter((r) => r.started && !r.finished).length >= 4)
          throw Error('DOWNLOAD_BUSY')
        const login = rt.auth.require()
        const lifetime = AbortSignal.any([login.controller.signal, row.controller.signal])
        row.started = Date.now()
        try {
          const writer = await ctx.sandbox.openProcess({
            argv: writerArgv(),
            cwd: ctx.session.workspaceRoot,
            signal: ctx.signal,
          })
          if (ctx.signal.aborted) row.controller.abort()
          row.work = transfer(row, writer, rt.auth.api, lifetime, fetcher, login.region)
        } catch {
          row.error = 'SESSION_WRITER_UNAVAILABLE'
          row.finished = Date.now()
        }
        return wait(row, 2000, ctx.signal)
      },
    }),
    defineTool({
      name: 'posttrain_artifact_status',
      description:
        'Read verified local file paths and download progress. Optionally wait up to 15 seconds for completion.',
      parameters: Type.Object(
        { downloadId: Id, waitMs: Type.Optional(Type.Integer({ minimum: 0, maximum: 15000 })) },
        options,
      ),
      meta: { ...local, isReadOnly: true, isConcurrencySafe: true, replay: 'safe' },
      async execute({ downloadId, waitMs }, ctx) {
        return wait(lookup(downloadId, ctx, await runtime()), waitMs ?? 0, ctx.signal)
      },
    }),
    defineTool({
      name: 'posttrain_artifact_cancel',
      description: 'Stop this session’s running artifact download. Keeps files already verified and saved.',
      parameters: Type.Object({ downloadId: Id }, options),
      meta: local,
      async execute({ downloadId }, ctx) {
        const row = lookup(downloadId, ctx, await runtime())
        if (!row.started) throw Error('DOWNLOAD_NOT_STARTED')
        row.controller.abort()
        return wait(row, 2500, ctx.signal)
      },
    }),
  ]
}
