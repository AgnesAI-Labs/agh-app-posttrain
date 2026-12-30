import { queueFull } from './queue.js'
import { transientReads } from './lookup.js'
import { LOCAL_FILE_MAX_BYTES } from '../contracts/file-check.js'
import { fileFailure, ingestFile } from './file-ingest.js'
import { required } from '../contracts/required.js'
import { serviceReply, type DraftTask } from './view-data.js'

import { readSecret } from './facts.js'
import { sameBinding } from './binding.js'
import {
  assertTrainingDraft,
  assertPreparedTraining,
  type SubmissionState,
  type SubmissionPhase,
} from './training-submission.js'
import { shareReads } from './read-loading.js'
import { canLaunchAssistance, handoffAcceptedTask, recoverAcceptedTask } from './assist.js'
import { useLogin } from './login.js'
import { operationMessage } from './operation-feedback.js'
import { SampleError, sampleMessage } from '../contracts/file-check.js'
import { useCopy } from './locale.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientContext } from '@agnes/web-client'
import css from './visual.css'
import {
  approvalEnded,
  operationNotRecorded,
  readOriginalReceipt,
  waitEffectReceipt,
  type EffectRequest,
} from './effect-receipt.js'
export type { Row } from './view-data.js'
import type { Row } from './view-data.js'
import { unwrap } from './view-data.js'
const clone = (v: unknown) => JSON.parse(JSON.stringify(v))
const approvalService = 'posttrain.ui.execute'
type DownloadLink = { id: string; file: string; url: string; expires: number; sent: boolean }
const isArtifact = (operation: unknown) => operation === 'artifact-download' || operation === 'artifact-sign'
type Recovery = {
  tool?: string
  taskId: string
  ticketId: string
  operationId: string
  handoff?: boolean
  needsReview?: boolean
}
export function useVisualWorkspace({
  ctx,
  state,
  onSelect,
  refresh,
  workspaceId,
  onDirtyChange,
}: {
  ctx: ClientContext
  state?: Row
  workspaceId: string
  onDirtyChange?(value: boolean): void
  onSelect(id: string): void
  refresh(): void
}) {
  const t = useCopy(ctx),
    connection = useLogin(ctx),
    assistAvailable = canLaunchAssistance(ctx)
  const [agentAssist, setAgentAssist] = useState(false),
    assistRef = useRef(false)
  const [recoveredTraining, setRecoveredTraining] = useState<{
    taskId: string
    runId?: string
    remoteId?: string
  }>()
  const [trainingSubmission, setTrainingSubmission] = useState<SubmissionState>(),
    trainingAttempt = useRef<{ live: boolean; phase: SubmissionPhase; operationId?: string }>()

  // Only the drawer's preparation is cancellable. Once handed to native approval,
  // the receipt belongs to the workspace even if the drawer disappears.
  const preparation = useRef<{ cancelled: boolean }>()
  function beginPreparation() {
    const pending = { cancelled: false }
    preparation.current = pending
    return pending
  }
  const trainingPhase = (phase: SubmissionPhase) => {
    if (trainingAttempt.current?.live) {
      trainingAttempt.current.phase = phase
      setTrainingSubmission({ phase, active: true })
    }
  }
  const fileGeneration = useRef(0),
    filePreparing = useRef(false),
    [fileError, setFileError] = useState('')
  const pendingFile = useRef<File>(),
    [pickedFile, setPickedFile] = useState<File>()
  const [messageVars, setMessageVars] = useState<Record<string, string | number>>()
  const drawerNotice = useRef(false)
  const noticeOwner = useRef<string>(),
    [messageTaskId, setMessageTaskId] = useState<string>()
  const [assistSession, setAssistSession] = useState<string>()
  const setNotice = useCallback((source: string, vars?: Record<string, string | number>) => {
    drawerNotice.current = false
    setAssistSession(undefined)
    setMessage(source)
    setMessageVars(vars)
    setMessageTaskId(source ? noticeOwner.current : undefined)
  }, [])
  const ready = workspaceId,
    loginEpoch = connection.status?.epoch,
    binding = ctx.availability.getSnapshot()
  const identity = useRef({ ready, loginEpoch, failed: connection.failed })
  identity.current = { ready, loginEpoch, failed: connection.failed }
  const [recoverable, setRecoverable] = useState<Recovery[]>([]),
    resolved = useRef(new Set<string>()),
    replayed = useRef(new Set<string>())
  const [catalog, setCatalog] = useState<Row[]>([]),
    [catalogStatus, setCatalogStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading'),
    [selected, setSelected] = useState(''),
    [tool, setTool] = useState('posttrain_plan'),
    [args, setArgs] = useState<Row>({ action: 'start' }),
    [revision, setRevision] = useState(0),
    [dirty, setDirty] = useState(false),
    [conflict, setConflict] = useState<DraftTask | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [lastResult, setLastResult] = useState<Row | null | undefined>(null),
    [nativeApproval, setNativeApproval] = useState(false)
  // Bridge only the gap between an approved import and the next workspace snapshot.
  const [importReceipts, setImportReceipts] = useState<Row[]>([])
  function rememberImport(result: Row) {
    const value = result.structured ?? result
    if (result.isError || value.phase !== 'ready' || !value.runId || !value.specDigest) return
    const { runId, specDigest, phase, registry, independentReady } = value
    setImportReceipts((rows) =>
      [
        ...rows.filter((r) => r.runId !== runId),
        { runId, specDigest, phase, registry, independentReady },
      ].slice(-64),
    )
  }
  useEffect(() => {
    if (!importReceipts.length || !state?.refs?.benchmarks) return
    const pending = importReceipts.filter(
      (r) =>
        !state.refs?.benchmarks?.some(
          (b) => b.runId === r.runId && b.specDigest === r.specDigest && b.phase !== 'prepared',
        ),
    )
    if (pending.length !== importReceipts.length) setImportReceipts(pending)
  }, [state?.refs?.benchmarks, importReceipts])
  const [downloads, setDownloads] = useState<DownloadLink[]>([])
  const dismissDownload = (id: string) => setDownloads((rows) => rows.filter((row) => row.id !== id))
  useEffect(() => {
    if (!downloads.length) return
    const expires = Math.min(...downloads.map((row) => row.expires))
    const timer = setTimeout(
      () => setDownloads((rows) => rows.filter((row) => row.expires > Date.now())),
      Math.max(0, expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [downloads])
  const downloadScope = useRef({ workspaceId, loginEpoch })
  useEffect(() => {
    if (downloadScope.current.workspaceId === workspaceId && downloadScope.current.loginEpoch === loginEpoch)
      return
    downloadScope.current = { workspaceId, loginEpoch }
    setDownloads([])
  }, [workspaceId, loginEpoch])
  const form = useRef<HTMLDivElement>(null),
    planRevision = useRef(state?.planRevision ?? 0)
  const live = useRef(true),
    edit = useRef({ selected, tool, args, revision, dirty })
  edit.current = { selected, tool, args, revision, dirty }
  const busyRef = useRef(false),
    saveTimer = useRef<ReturnType<typeof setTimeout>>()
  const mountedHere = useCallback(
    () => live.current && identity.current.ready === ready && identity.current.loginEpoch === loginEpoch,
    [ready, loginEpoch],
  )
  // A failed health read is not a revocation. Keep scoped in-flight receipts, but pause new dispatches.
  const valid = useCallback(
    () =>
      mountedHere() &&
      binding?.availability === 'active' &&
      sameBinding(binding, ctx.availability.getSnapshot()),
    [mountedHere, binding, ctx],
  )
  async function awaitConnection() {
    const deadline = Date.now() + 15000
    while (valid() && identity.current.failed && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 250))
    if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    if (identity.current.failed) throw Error('连接暂时中断，已停止后续准备。请恢复连接后核对原请求。')
  }
  useEffect(() => {
    live.current = true
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
    }
  }, [])
  useEffect(() => {
    live.current = identity.current.ready === ready && identity.current.loginEpoch === loginEpoch
    return () => {
      live.current = false
      if (trainingAttempt.current) trainingAttempt.current.live = false
      clearTimeout(saveTimer.current)
    }
  }, [ready, loginEpoch])
  useEffect(() => {
    let current = true
    if (connection.failed) return
    ctx.profile.services
      .query('posttrain.console.catalog', {})
      .then((v: unknown) => {
        if (!current || !valid()) return
        const result = unwrap(v)
        setCatalog(result.tools ?? [])
        setCatalogStatus('ready')
      })
      .catch(() => {
        if (current && valid()) {
          setCatalogStatus('unavailable')
          setNotice('控制台操作服务暂不可用；已有记录仍可查看。')
        }
      })
    return () => {
      current = false
    }
  }, [ctx, valid, setNotice, connection.failed])
  useEffect(() => {
    const incoming = state?.selectedTask
    if (!incoming || incoming.id !== edit.current.selected) return
    // Refresh request revision only; never restore or overwrite the page-local form.
    if (!edit.current.dirty && incoming.revision > edit.current.revision) {
      setRevision(incoming.revision)
      edit.current = { ...edit.current, revision: incoming.revision }
    }
  }, [state?.selectedTask])
  useEffect(() => {
    onDirtyChange?.(dirty || busy || !!conflict)
    return () => onDirtyChange?.(false)
  }, [dirty, busy, conflict, onDirtyChange])
  async function localEffect(
    name: string,
    input: Row,
    options: { operationId: string },
    guard: () => boolean = valid,
  ) {
    await awaitConnection()
    if (!guard()) throw Error('TRAINING_SUBMISSION_STOPPED')
    let receipt = serviceReply(await ctx.profile.services.effect(name, input, options))
    while (valid() && receipt?.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 250))
      receipt = serviceReply(await ctx.profile.services.readOperation(name, options.operationId))
    }
    if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    if (receipt?.state && receipt.state !== 'completed') throw Error(receipt.code ?? receipt.state)
    return receipt
  }
  function retain(record: Recovery, keep: boolean) {
    setRecoverable((rows) =>
      keep
        ? [...rows.filter((row) => row.operationId !== record.operationId), record]
        : rows.filter((row) => row.operationId !== record.operationId),
    )
    if (!keep) resolved.current.add(record.operationId)
  }
  async function finish(
    request: EffectRequest,
    initial: unknown,
    recovery?: Recovery,
    mode: 'submit' | 'background' | 'manual' = 'submit',
    stillCurrent = valid,
  ): Promise<Row> {
    const background = mode === 'background'
    const receipt = await waitEffectReceipt(ctx, request, initial, {
      valid: stillCurrent,
      replayed: replayed.current,
      resumeUnrecorded: mode === 'manual',
      ...(background ? { maxReads: 1 } : {}),
      onApproved: () => {
        if (request.service !== approvalService) return
        setNativeApproval(false)
        if (trainingAttempt.current?.live) {
          trainingPhase('submitting')
          setNotice('正在提交训练任务…')
        } else setNotice('操作处理中…')
      },
      onWait: (state) => {
        if (state === 'approval-required') {
          form.current?.closest('dialog')?.close()
          setNativeApproval(true)
        } else setNativeApproval(false)
        if (request.service === approvalService && trainingAttempt.current?.live)
          trainingPhase(state === 'approval-required' ? 'approval' : 'submitting')
        setNotice(state === 'approval-required' ? '等待原生审批；批准前不会执行。' : '操作处理中…')
      },
    })
    if (!stillCurrent()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    // A failed read leaves the last observed approval visible above the business drawer.
    // Restore the drawer only after a scoped receipt confirms that approval has ended.
    if (receipt) setNativeApproval(receipt.state === 'approval-required' && !approvalEnded(receipt))
    const resolve = () => {
      if (recovery) retain(recovery, false)
    }
    if (receipt && approvalEnded(receipt)) {
      resolve()
      throw Error(
        receipt.approvalStatus === 'rejected' || receipt.code === 'APPROVAL_REFUSED'
          ? '操作被拒绝；当前输入仍保留。'
          : '原生审批已结束；未执行操作。',
      )
    }
    if (receipt && operationNotRecorded(receipt)) {
      if (recovery && !recovery.needsReview) retain({ ...recovery, needsReview: true }, true)
      throw Error('原操作尚待核对，请继续核对原记录，勿重复提交。')
    }
    let output = receipt?.state === 'completed' ? unwrap(receipt) : undefined
    const nativePending =
      recovery?.handoff && (receipt?.state === 'running' || receipt?.state === 'completed')
    if (
      ctx.profile.handoffs &&
      (nativePending ||
        output?.assistancePending === true ||
        output?.assistance?.launchProtocol === 'host-v1' ||
        receipt?.state === 'unknown')
    ) {
      setNotice('正在核对原云任务是否已受理；请勿重复提交。')
      const accepted = await recoverAcceptedTask(ctx, workspaceId, request, valid, background ? 1 : 11)
      if (accepted.state === 'accepted')
        output = { ...output, assistance: accepted.assistance, assistancePending: false }
      else if (accepted.state === 'pending') return { ...output, assistancePending: true }
      else if (accepted.state === 'unknown') {
        if (recovery && !recovery.needsReview) retain({ ...recovery, needsReview: true }, true)
        throw Error('结果未知，请读取原执行记录核对，勿重复提交。')
      } else if (output) output = { ...output, assistance: undefined, assistancePending: false }
    }
    if (receipt?.state !== 'completed' && !output?.assistance) {
      if (receipt?.state === 'unknown' && recovery && !recovery.needsReview)
        retain({ ...recovery, needsReview: true }, true)
      if (background && (receipt?.state === 'running' || receipt?.state === 'approval-required'))
        return { assistancePending: true }
      throw Error(
        receipt?.state === 'unknown'
          ? '结果未知，请读取原执行记录核对，勿重复提交。'
          : receipt?.state === 'refused'
            ? '操作被拒绝；当前输入仍保留。'
            : receipt?.state === 'running' || receipt?.state === 'approval-required'
              ? '原操作仍在等待，请继续核对原记录，勿重复提交。'
              : (receipt?.code ?? 'UI_RECEIPT_UNAVAILABLE'),
      )
    }
    if (output?.isError && output?.error) {
      resolve()
      throw Error(output.error)
    }
    if (typeof output?.assistance?.id === 'string') {
      trainingPhase('handoff')
      setNotice('任务已提交，正在为本任务创建 Agent 会话；请勿重复提交。')
      try {
        const handoff = await handoffAcceptedTask(
          ctx,
          workspaceId,
          { ...output.assistance, id: output.assistance.id },
          valid,
          background ? { maxReads: 1 } : {},
        )
        if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
        if (handoff.state === 'completed') {
          resolve()
          setNotice('任务已提交，Agent 会话已创建，可从 AGH 侧边栏进入。')
          if ('sessionId' in handoff && typeof handoff.sessionId === 'string')
            setAssistSession(handoff.sessionId)
        } else if (handoff.state === 'refused') {
          resolve()
          setNotice(
            handoff.code === 'HANDOFF_TARGET_UNAVAILABLE'
              ? '任务已提交，AGH 未能创建会话。请在任务详情中重试 Agent 协助，无需重新提交任务。'
              : '任务已提交，但未能启动 Agent 会话。请勿重复提交任务。',
          )
        } else {
          if (handoff.state === 'unknown' && recovery && !recovery.needsReview)
            retain({ ...recovery, needsReview: true }, true)
          setNotice('任务已提交，Agent 会话尚未确认。请核对原操作，勿重复提交任务。')
        }
      } catch {
        if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
        setNotice('任务已提交，Agent 会话尚未确认。请核对原操作，勿重复提交任务。')
      }
    } else {
      resolve()
      if (output?.assistance) setNotice('任务已提交，但未能启动 Agent 会话。请勿重复提交任务。')
    }
    return required(output, 'UI_RECEIPT_UNAVAILABLE')
  }
  async function command(
    action: 'save' | 'invoke',
    name: string,
    input: Row,
    expected = edit.current.revision,
    target?: { taskId: string; revision: number },
    guard: () => boolean = valid,
    review?: 'retirement' | 'benchmark',
  ) {
    const retire = review === 'retirement'
    const benchmark = review === 'benchmark'
    await awaitConnection()
    if (!guard()) throw Error('TRAINING_SUBMISSION_STOPPED')
    const current = edit.current,
      taskId = target?.taskId ?? (current.selected || crypto.randomUUID())
    if (!target && !current.selected) {
      setSelected(taskId)
      edit.current = { ...edit.current, selected: taskId }
    }
    noticeOwner.current = taskId
    const requiresApproval =
      benchmark ||
      retire ||
      (action === 'invoke' && catalog.some((item) => item.name === name && item.approval))
    const explicitlyReconciling = Boolean(
      target &&
        (name === 'posttrain_training_reconcile' ||
          (name === 'posttrain_cloud_execute' && input.reconcile === true)),
    )
    if (requiresApproval)
      for (const row of pending) {
        if (
          row.taskId !== taskId ||
          resolved.current.has(row.operationId) ||
          (explicitlyReconciling && row.needsReview)
        )
          continue
        const previous = await readOriginalReceipt(ctx, approvalService, row.operationId)
        if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
        const output = previous.state === 'completed' ? unwrap(previous) : undefined
        if (
          approvalEnded(previous) ||
          (output && !row.handoff && !output.assistance && !output.assistancePending)
        )
          retain(row, false)
        else throw Error('原操作尚待核对，请继续核对原记录，勿重复提交。')
      }
    const operationId = crypto.randomUUID()
    const agentAssist = !explicitlyReconciling && assistRef.current
    const bound = unwrap(
      await localEffect(
        'posttrain.console.bind',
        {
          workspaceId,
          operationId,
          taskId,
          expectedRevision: target?.revision ?? expected,
          tool: name,
          args: input,
          action,
          ...(retire ? { prepareRetirement: true } : {}),
          ...(benchmark ? { prepareBenchmark: true } : {}),
          agentAssist,
          ...(agentAssist && ctx.profile.handoffs ? { nativeHandoff: true } : {}),
        },
        { operationId: crypto.randomUUID() },
        guard,
      ),
    )
    if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    if (!guard()) throw Error('TRAINING_SUBMISSION_STOPPED')
    if (bound.error) throw Error(bound.error)
    if (benchmark) {
      if (bound.result?.isError) return bound
      if (bound.operationId !== operationId || bound.service !== approvalService || !bound.ticketId)
        throw Error('UI_RECEIPT_UNAVAILABLE')
      name = 'posttrain_cloud_execute'
    }
    if (retire) {
      if (bound.result?.isError) return bound
      const revision = bound.preparedRevision
      if (
        edit.current.selected !== taskId ||
        bound.operationId !== operationId ||
        bound.service !== approvalService ||
        !bound.ticketId ||
        typeof revision !== 'number' ||
        !Number.isSafeInteger(revision) ||
        revision < 1 ||
        !input.request?.projectId ||
        !input.request.modelVersionId ||
        Object.entries(input.request).some(([key, value]) => bound.review?.[key] !== value)
      )
        throw Error('请求状态已变化，请重新检查本次配置。')
      edit.current = { ...edit.current, revision, dirty: false }
      setRevision(revision)
      setDirty(false)
      name = 'posttrain_cloud_execute'
    }
    if (!bound.service || !bound.ticketId || !bound.operationId) throw Error('UI_RECEIPT_UNAVAILABLE')
    const request = {
      service: bound.service,
      input: { ticketId: bound.ticketId },
      operationId: bound.operationId,
    }
    if (
      action === 'invoke' &&
      trainingAttempt.current?.live &&
      ['posttrain_plan', 'posttrain_training_prepare', 'posttrain_training_submit'].includes(name)
    )
      trainingAttempt.current.operationId = operationId
    const recovery =
      request.service === approvalService
        ? { taskId, tool: name, ticketId: bound.ticketId, operationId: bound.operationId }
        : undefined
    await awaitConnection()
    if (!guard()) throw Error('TRAINING_SUBMISSION_STOPPED')
    if (recovery) {
      preparation.current = undefined
      retain(recovery, true)
      form.current?.closest('dialog')?.close()
      setNativeApproval(true)
    }
    // Selecting a task refreshes the entire workspace. Let the host open the review first.
    try {
      const initial = await ctx.profile.services.effect(request.service, request.input, {
        operationId: request.operationId,
      })
      return await finish(request, initial, recovery, 'submit', recovery ? valid : guard)
    } finally {
      if (retire && valid() && edit.current.selected === taskId) onSelect(taskId)
    }
  }
  async function resume(recovery: Recovery, background = false) {
    if (busyRef.current || !valid() || resolved.current.has(recovery.operationId)) return
    busyRef.current = true
    setBusy(true)
    noticeOwner.current = recovery.taskId
    try {
      const output = await finish(
        {
          service: approvalService,
          input: { ticketId: recovery.ticketId },
          operationId: recovery.operationId,
        },
        undefined,
        recovery,
        background ? 'background' : 'manual',
      )
      if (
        valid() &&
        recovery.tool === 'posttrain_cloud_execute' &&
        isArtifact(output?.result?.structured?.operation)
      ) {
        // Only resume the task bound to this pending approval. Never scan completed history.
        const snapshot = unwrap(
          await ctx.profile.services.query('posttrain.console.read', {
            workspaceId,
            taskId: recovery.taskId,
          }),
        )
        if (!valid()) return
        const task = snapshot.controls?.selectedTask
        if (task?.id !== recovery.taskId || task.tool !== 'posttrain_cloud_prepare' || !task.canExecute)
          throw Error('产物请求已变更，请重新选择文件。')
        await deliverDownload(
          required(task.run, 'RUN_ID_REQUIRED'),
          required(task.args?.request, 'REQUEST_REQUIRED'),
          output.result.structured,
        )
        return
      }
      if (valid() && !output?.assistancePending) {
        const result = output?.result ?? output,
          value = result?.structured ?? result
        if (recovery.tool === 'posttrain_eval_import' && result) rememberImport(result)
        setLastResult(result)
        const training = recovery.tool === 'posttrain_training_submit'
        if (
          training &&
          !result?.isError &&
          (value?.remoteId ||
            ['accepted', 'pending', 'queued', 'running', 'starting', 'succeeded', 'completed'].includes(
              value?.phase ?? '',
            ) ||
            output?.assistance?.id)
        ) {
          const runId =
            value?.runId ??
            output?.assistance?.runId ??
            state?.tasks?.find((task: Row) => task.id === recovery.taskId)?.run?.runId
          if (recovery.taskId === edit.current.selected && edit.current.tool === 'posttrain_training_prepare')
            setTrainingSubmission({ phase: 'submitting', active: false, outcome: 'accepted', runId })
          setRecoveredTraining({ taskId: recovery.taskId, runId, remoteId: value?.remoteId })
          if (background) refresh()
        }
        if (!output?.assistance)
          setNotice(
            queueFull(value, t) ||
              (value?.operation === 'model-release'
                ? operationMessage('posttrain_cloud_execute', result)
                : training
                  ? operationMessage('posttrain_training_submit', result)
                  : '原操作已完成。'),
          )
      }
    } catch (error) {
      const ended =
        error instanceof Error &&
        (error.message === '操作被拒绝；当前输入仍保留。' || error.message === '原生审批已结束；未执行操作。')
      if (
        background &&
        ended &&
        recovery.tool === 'posttrain_training_submit' &&
        recovery.taskId !== edit.current.selected
      )
        return
      if (
        valid() &&
        ended &&
        recovery.taskId === edit.current.selected &&
        edit.current.tool === 'posttrain_training_prepare'
      )
        setTrainingSubmission({ phase: 'approval', active: false, outcome: 'stopped', reason: error.message })
      if (
        valid() &&
        error instanceof Error &&
        error.message === 'UI_APPROVAL_STATE_UNAVAILABLE' &&
        !recovery.needsReview
      )
        retain({ ...recovery, needsReview: true }, true)
      report(error)
    } finally {
      busyRef.current = false
      if (mountedHere()) setBusy(false)
      if (valid() && !background) refresh()
    }
  }
  const recheck = useRef<() => Promise<void>>()
  recheck.current = async () => {
    for (const record of pending) {
      if (!valid() || busyRef.current) break
      if (!record.needsReview) await resume(record, true)
    }
  }
  useEffect(() => {
    if (
      loginEpoch &&
      !connection.failed &&
      state &&
      catalogStatus !== 'loading' &&
      valid() &&
      !busyRef.current
    )
      void recheck.current?.()
  }, [valid, connection.failed, loginEpoch, catalogStatus, state])
  function report(cause: unknown) {
    const error = cause instanceof Error ? cause : new Error(String(cause))
    if (valid())
      setNotice(
        ['POSTTRAIN_REVISION_CONFLICT', 'UI_REVISION_CONFLICT', 'TRAINING_CONFIGURATION_CHANGED'].includes(
          error?.message,
        )
          ? '草案记录已更新，当前输入已保留。请重新校验后提交；这不表示模型或配方不匹配。'
          : error?.message === 'UI_APPROVAL_STATE_UNAVAILABLE'
            ? '审批状态暂时无法核对，已停止自动重试。请点击“继续核对原审批”查看原请求。'
            : String(error?.message ?? error).includes('REVISION')
              ? '请求状态已变化，请重新检查本次配置。'
              : String(error?.message ?? '操作未完成，请核对原记录。'),
      )
  }
  async function save(current: () => boolean = valid) {
    if (busyRef.current || conflict || catalogStatus !== 'ready') return false
    if (!edit.current.dirty) return true
    busyRef.current = true
    setBusy(true)
    clearTimeout(saveTimer.current)
    if (form.current?.querySelector(':invalid')) {
      busyRef.current = false
      setBusy(false)
      setNotice('字段格式不正确，请先修正。')
      return
    }
    const saved = clone(edit.current.args)
    try {
      const output = await command(
        'save',
        edit.current.tool,
        saved,
        edit.current.revision,
        undefined,
        current,
      )
      if (!current()) return
      const row = output.task
      if (row) {
        setRevision(row.revision)
        onSelect(row.id)
        if (output.planRevision) planRevision.current = output.planRevision
        if (JSON.stringify(edit.current.args) === JSON.stringify(saved)) {
          edit.current = { ...edit.current, revision: row.revision, dirty: false }
          setDirty(false)
        }
      }
      setNotice('')
      return true
    } catch (error) {
      if (current()) {
        if (filePreparing.current) setFileError('请核对文件及必填项后重试。')
        else report(error)
        refresh()
      }
      return false
    } finally {
      if (current()) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }
  // No autosave: ordinary edits, navigation and refresh create no request or workflow record.
  function change(next: Row) {
    if (trainingAttempt.current?.live) return
    setFileError('')
    if (lastResult?.isError) setLastResult(undefined)
    setTrainingSubmission(undefined)
    const oldProject = edit.current.args.projectId ?? edit.current.args.request?.projectId,
      newProject = next.projectId ?? next.request?.projectId
    if (oldProject !== newProject) {
      const fields = next.request ?? next
      for (const key of [
        'site',
        'gpuModel',
        'gpuCount',
        'preferredGpuModels',
        'leaseId',
        'modelId',
        'modelVersionId',
        'datasetId',
        'recipeId',
        'recipeSourceId',
        'thinkingPolicy',
        'enableThinking',
        'disableThinking',
        'preserveThinking',
        'chat_template_kwargs',
        'deploymentRunId',
        'benchmarkRunId',
        'deploymentId',
        'benchmarkVersionId',
        'trainingRunId',
        'leaseRunId',
        'trainingObjective',
        'updateMethod',
        'method',
        'trainingOptions',
      ])
        delete fields[key]
    }
    if (next.runId && next.runId !== edit.current.args.runId) {
      const ref = [
        ...(state?.refs?.cloud ?? []),
        ...(state?.refs?.training ?? []),
        ...(state?.refs?.benchmarks ?? []),
      ].find((r: Row) => r.runId === next.runId)
      if (ref?.specDigest) next.specDigest = ref.specDigest
      if (ref?.platformDefaults !== undefined) next.platformDefaults = ref.platformDefaults
    }
    edit.current = { ...edit.current, args: next, dirty: true }
    setArgs(next)
    setDirty(true)
    setNotice('')
  }
  function choose(name: string, operation?: string, initial?: Row) {
    if (busyRef.current) return false
    setTrainingSubmission(undefined)
    const id = crypto.randomUUID(),
      next =
        initial ??
        (operation ? { request: { operation } } : name === 'posttrain_plan' ? { action: 'start' } : {})
    setFileError('')
    assistRef.current = false
    setAgentAssist(false)
    edit.current = { selected: id, tool: name, args: next, revision: 0, dirty: true }
    setSelected(id)
    setTool(name)
    setArgs(next)
    setRevision(0)
    setConflict(null)
    setDirty(true)
    setLastResult(null)
    setNotice('')
    pendingFile.current = undefined
    setPickedFile(undefined)
    return true
  }
  async function start(name: string, operation?: string, initial?: Row) {
    return choose(name, operation, initial)
  }
  async function loadTask(task: DraftTask) {
    if (busyRef.current) return false
    setTrainingSubmission(undefined)
    if (task.id !== edit.current.selected) {
      assistRef.current = false
      setAgentAssist(false)
    }
    const next = clone(task.args)
    edit.current = { selected: task.id, tool: task.tool, args: next, revision: task.revision, dirty: false }
    setSelected(task.id)
    setTool(task.tool)
    setArgs(next)
    setRevision(task.revision)
    setDirty(false)
    setConflict(null)
    setLastResult(null)
    onSelect(task.id)
    refresh()
    return true
  }
  async function invoke(name = tool, input = args, benchmark?: Row) {
    if (name === 'posttrain_project_read') {
      const result: Row = {
        structured: await readQuery(required(input.query, 'UI_INPUT_INVALID'), input.args ?? {}),
      }
      return result
    }
    if (form.current?.querySelector(':invalid')) {
      setNotice('字段格式不正确，请先修正。')
      return
    }
    if (busyRef.current || conflict) return
    const fileFlow = name === 'posttrain_upload_prepare' || name === 'posttrain_eval_prepare'
    const generation = fileGeneration.current
    const pending =
      ['posttrain_cloud_prepare', 'posttrain_cloud_execute'].includes(name) &&
      ['deployment', 'evaluation'].includes(edit.current.args.request?.operation ?? '')
        ? beginPreparation()
        : undefined
    const current = () =>
      valid() && !pending?.cancelled && (!fileFlow || fileGeneration.current === generation)
    if (fileFlow) {
      if (
        (name === 'posttrain_eval_prepare' || input.purpose === 'evaluation') &&
        input.inputFormat !== 'benchmark-cases-v1'
      ) {
        setFileError('请重新选择标准评测用例文件。')
        return
      }
      if (!pickedFile) {
        setFileError('请先选择本地文件。')
        return
      }
      filePreparing.current = true
      setFileError('')
    }
    try {
      if (fileFlow && pendingFile.current) {
        await materializeFile(pendingFile.current, current)
        if (!current() || pendingFile.current) return
        input = edit.current.args
      }
      const retire =
        name === 'posttrain_cloud_prepare' &&
        input.request?.operation === 'model-release' &&
        edit.current.dirty &&
        edit.current.revision === 0
      if (retire && !catalog.some((item) => item.name === 'posttrain_cloud_execute' && item.approval)) {
        setNotice('操作暂不可用。')
        return
      }
      if (!benchmark && !retire && edit.current.dirty && !(await save(current))) return
      if (!current()) return
      busyRef.current = true
      setBusy(true)
      setNotice('正在准备操作…')
      if (name === 'posttrain_plan') {
        const snapshot = unwrap(
          await ctx.profile.services.query('posttrain.console.read', {
            workspaceId,
            taskId: edit.current.selected,
          }),
        )
        if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
        const plan = snapshot.controls?.plan,
          row = snapshot.controls?.selectedTask
        if (!row || row.id !== edit.current.selected || row.tool !== name)
          throw Error('TRAINING_CONFIGURATION_CHANGED')
        if (plan) {
          assertTrainingDraft(plan, input)
          planRevision.current = plan.revision
        }
        edit.current = { ...edit.current, revision: row.revision }
        setRevision(row.revision)
        input = {
          ...input,
          action: plan ? (input.action === 'start' ? 'update' : input.action) : 'start',
          ...(plan ? { expectedRevision: plan.revision } : {}),
        }
      }
      const output = benchmark
        ? await command(
            'invoke',
            'posttrain_cloud_prepare',
            { path: input.path, request: benchmark },
            0,
            undefined,
            current,
            'benchmark',
          )
        : await command(
            'invoke',
            name,
            input,
            edit.current.revision,
            undefined,
            current,
            retire ? 'retirement' : undefined,
          )
      if (retire && !output.result?.isError) name = 'posttrain_cloud_execute'
      if (current()) {
        if (fileFlow && output.result?.isError) {
          if (benchmark && output.result.structured?.remoteWriteDispatched === false)
            pendingFile.current = pickedFile
          setNotice('')
          setFileError(
            (typeof output.result.structured?.reason === 'string' && output.result.structured.reason) ||
              (
                {
                  BENCHMARK_CASES_INVALID:
                    '请核对题集格式和必填字段，标准用例需要唯一 caseId、prompt 和 answer。',
                  EVAL_CASE_COUNT_MISMATCH: '题目数量与预期不符，请核对预期题数。',
                } as Record<string, string>
              )[output.result.error ?? ''] ||
              fileFailure(output.result.error, 'prepare'),
          )
          return
        }
        if (output.result?.structured?.revision && name === 'posttrain_plan')
          planRevision.current = output.result.structured.revision
        const result = output.result ?? output
        if (name === 'posttrain_eval_import') rememberImport(result)
        setLastResult(result)
        if (!output.assistance && !output.assistancePending) {
          setNotice(queueFull(result.structured ?? result, t) || operationMessage(name, result))
          drawerNotice.current =
            !!pending &&
            name === 'posttrain_cloud_prepare' &&
            !result.isError &&
            (result.structured ?? result).phase === 'prepared'
        }
        return result
      }
    } catch (error) {
      if (current() && fileFlow && !benchmark) {
        setNotice('')
        setFileError(fileFailure(error, 'prepare'))
      } else if (current()) report(error)
    } finally {
      if (pending && preparation.current === pending) preparation.current = undefined
      if (!fileFlow || generation === fileGeneration.current) {
        if (fileFlow) filePreparing.current = false
        busyRef.current = false
        if (mountedHere()) setBusy(false)
        if (valid()) refresh()
      }
    }
  }
  // Both approval paths hand the signed URL directly to the browser. Rendering is
  // only for feedback and manual fallback, never a trigger for file transfer.
  async function deliverDownload(run: Row, request: Row, result: Row) {
    if (!valid()) return
    if (
      !run?.runId ||
      !run.specDigest ||
      !request?.artifactId ||
      !isArtifact(request.operation) ||
      result?.runId !== run.runId ||
      result.specDigest !== run.specDigest ||
      result.operation !== request.operation ||
      Object.entries(request).some(([key, value]) => result.review?.[key] !== value)
    )
      throw Error('产物请求已变更，请重新选择文件。')
    const ref = result.observation?.receiptRef
    if (result.phase !== 'succeeded' || typeof ref !== 'string' || !ref)
      throw Error('未获得下载链接，请重新选择产物。')
    setNotice('审批已通过，正在获取下载链接…')
    let link: Awaited<ReturnType<typeof readSecret>>
    try {
      link = await readSecret(ctx, workspaceId, ref, valid)
      if (!valid() || !link) return
      if (link.kind !== 'download' || new URL(link.text).protocol !== 'https:' || link.expires <= Date.now())
        throw Error('INVALID_DOWNLOAD')
    } catch {
      throw Error('无法获取下载链接，请重新选择产物。')
    }
    const anchor = document.createElement('a')
    anchor.href = link.text
    anchor.download = ''
    anchor.rel = 'noopener noreferrer'
    let sent = false
    try {
      anchor.click()
      sent = true
    } catch {
      /* A real user click can still start the transfer. */
    }
    const entry = {
      id: run.runId,
      file: request.artifactId,
      url: link.text,
      expires: Math.min(link.expires, Date.now() + 300000),
      sent,
    }
    setDownloads((rows) => [...rows.filter((row) => row.id !== entry.id), entry])
    setNotice('')
  }
  function retireVersion(projectId: string, modelVersionId: string) {
    const tool = 'posttrain_cloud_prepare'
    const request = { operation: 'model-release', projectId, modelVersionId }
    const args = { request, newAttempt: true }
    if (!valid() || busyRef.current) return
    if (conflict || !catalog.some((item) => item.name === tool)) {
      setNotice('操作暂不可用。')
      return
    }
    if (!choose(tool, request.operation, args)) return
    noticeOwner.current = edit.current.selected
    return invoke(tool, args)
  }
  function downloadArtifact(request: Row) {
    const tool = 'posttrain_cloud_prepare',
      args = { request, newAttempt: true }
    if (
      !isArtifact(request.operation) ||
      !request.artifactId ||
      !valid() ||
      conflict ||
      busyRef.current ||
      !catalog.some((q) => q.name === 'posttrain_cloud_execute' && q.approval)
    )
      return false
    if (!choose(tool, request.operation, args)) return false
    void dispatchDownload(edit.current.selected, tool, args)
    return true
  }
  async function dispatchDownload(id: string, tool: string, args: Row) {
    const request = required(args.request, 'UI_INPUT_INVALID')
    const current = () => valid() && edit.current.selected === id
    busyRef.current = true
    setBusy(true)
    noticeOwner.current = id
    setNotice('正在准备下载…')
    try {
      const prepared = await command('invoke', tool, args, 0, { taskId: id, revision: 0 }, current)
      const frozen = prepared.result?.structured
      if (!current()) return
      if (
        frozen?.phase !== 'prepared' ||
        !frozen.runId ||
        !frozen.specDigest ||
        Object.entries(request).some(([key, value]) => frozen.review?.[key] !== value)
      )
        throw Error('无法准备下载，请检查产物和访问权限。')
      const snapshot = unwrap(
        await ctx.profile.services.query('posttrain.console.read', { workspaceId, taskId: id }),
      )
      const row = snapshot.controls?.selectedTask
      if (!current()) return
      if (
        row?.id !== id ||
        row.tool !== tool ||
        !row.canExecute ||
        row.run?.phase !== 'prepared' ||
        row.run.runId !== frozen.runId ||
        row.run.specDigest !== frozen.specDigest
      )
        throw Error('产物请求已变更，请重新选择文件。')
      setRevision(row.revision)
      setDirty(false)
      onSelect(id)
      edit.current = { ...edit.current, revision: row.revision, dirty: false }
      const output = await command(
        'invoke',
        'posttrain_cloud_execute',
        { runId: frozen.runId, specDigest: frozen.specDigest },
        row.revision,
        { taskId: id, revision: row.revision },
        current,
      )
      if (!current()) return
      await deliverDownload(frozen, request, required(output.result?.structured, 'UI_RECEIPT_UNAVAILABLE'))
    } catch (error) {
      if (current()) report(error)
    } finally {
      busyRef.current = false
      if (mountedHere()) setBusy(false)
      if (valid()) refresh()
    }
  }
  function cancelPreparation() {
    const pending = preparation.current
    if (!pending) {
      if (drawerNotice.current) setNotice('')
      return
    }
    pending.cancelled = true
    if (trainingAttempt.current?.live) {
      trainingAttempt.current.live = false
      setTrainingSubmission(undefined)
    }
    setNotice('')
  }
  async function submitTraining() {
    if (
      busyRef.current ||
      conflict ||
      catalogStatus !== 'ready' ||
      !valid() ||
      !['posttrain_plan', 'posttrain_training_prepare'].includes(edit.current.tool)
    )
      return
    if (form.current?.querySelector(':invalid')) {
      setNotice('字段格式不正确，请先修正。')
      return
    }
    if (
      edit.current.tool === 'posttrain_plan' &&
      ['goal', 'successCriteria'].some((key) => !String(edit.current.args[key] ?? '').trim())
    ) {
      setNotice('请填写业务目标和验收条件')
      return
    }
    const pending = beginPreparation()
    const attempt = { live: true, phase: 'checking' as SubmissionPhase }
    trainingAttempt.current = attempt
    const current = () => attempt.live && trainingAttempt.current === attempt && valid(),
      check = () => {
        if (!current()) throw Error('TRAINING_SUBMISSION_STOPPED')
      }
    const adopt = (row: DraftTask) => {
      check()
      edit.current = {
        selected: row.id,
        tool: row.tool,
        args: clone(row.args),
        revision: row.revision,
        dirty: false,
      }
      setSelected(row.id)
      setTool(row.tool)
      setArgs(clone(row.args))
      setRevision(row.revision)
      setDirty(false)
      onSelect(row.id)
    }
    const checkResult = (result: Row) => {
      setLastResult(result)
      if (result.isError)
        throw Error(
          result.structured?.code === 'TRAINING_RECIPE_PENDING'
            ? 'TRAINING_RECIPE_PENDING'
            : String(result.structured?.reason ?? '') || '训练准备失败，请查看返回原因。',
        )
      return result.structured ?? result
    }
    busyRef.current = true
    setBusy(true)
    setNotice('')
    trainingPhase('checking')
    try {
      let preparedTask: DraftTask
      if (edit.current.tool === 'posttrain_plan') {
        const {
            action: _action,
            expectedRevision: _revision,
            confirmation: _confirmation,
            ...input
          } = clone(edit.current.args),
          id = edit.current.selected
        const args = { ...input, action: _action === 'start' || !_action ? 'start' : 'update' }
        const preflight = async (action: 'validate' | 'prepare', details: Row) => {
          check()
          const operationId = crypto.randomUUID()
          if (trainingAttempt.current) trainingAttempt.current.operationId = operationId
          const output = unwrap(
            await localEffect(
              'posttrain.console.training',
              {
                workspaceId,
                taskId: id,
                expectedRevision: edit.current.revision,
                args,
                action,
                ...details,
              },
              { operationId },
              current,
            ),
          )
          check()
          if (output.error) throw Error(output.error)
          return output
        }
        const checked = await preflight('validate', { save: edit.current.dirty })
        const plan = checked.plan
        if (
          !plan ||
          checked.task?.id !== id ||
          checked.task.tool !== 'posttrain_plan' ||
          !Number.isSafeInteger(checked.task.revision)
        )
          throw Error('TRAINING_CONFIGURATION_CHANGED')
        adopt({ ...checked.task, args })
        planRevision.current = plan.revision
        setLastResult({ structured: plan })
        if (plan.phase !== 'draft-ready' || plan.blockers?.length || plan.missing?.length) {
          const checks = plan.checks ?? []
          const recipeUnavailable = checks.some(
            ({ failure }: Row) =>
              failure?.query === 'list_training_recipes' &&
              failure.status === 503 &&
              failure.code === 'recipe_observation_unavailable',
          )
          const unavailable = checks.some(
            (check: Row) =>
              ['identity', 'catalog', 'project'].includes(check.id ?? '') && check.state === 'error',
          )
          setTrainingSubmission({
            phase: 'checking',
            active: false,
            outcome: 'blocked',
            recipeUnavailable,
            unavailable,
          })
          setNotice(unavailable ? '' : operationMessage('posttrain_plan', { structured: plan }))
          return
        }
        assertTrainingDraft(plan, input)
        trainingPhase('preparing')
        const prepared = await preflight('prepare', { planId: plan.id, planRevision: plan.revision })
        const result = required(prepared.result, 'TRAINING_PREPARATION_NOT_CONFIRMED')
        if (result.isError && prepared.task?.id === id && prepared.task.tool === 'posttrain_plan') {
          adopt({ ...prepared.task, args })
          if (prepared.planRevision) planRevision.current = prepared.planRevision
        }
        const frozen = checkResult(result)
        assertPreparedTraining(frozen, input, required(plan.id, 'TRAINING_CONFIGURATION_CHANGED'))
        preparedTask = required(prepared.task, 'TRAINING_CONFIGURATION_CHANGED')
        if (
          preparedTask.tool !== 'posttrain_training_prepare' ||
          preparedTask.run?.runId !== frozen.id ||
          preparedTask.run?.specDigest !== frozen.digest
        )
          throw Error('TRAINING_CONFIGURATION_CHANGED')
        planRevision.current = required(prepared.planRevision, 'TRAINING_CONFIGURATION_CHANGED')
      } else {
        // Reopening an existing request has no fresh preflight receipt.
        const taskId = edit.current.selected
        const snapshot = unwrap(
          await ctx.profile.services.query('posttrain.console.read', { workspaceId, taskId }),
        )
        check()
        const row = snapshot.controls?.selectedTask
        if (
          row?.id !== taskId ||
          row.tool !== 'posttrain_training_prepare' ||
          !Number.isSafeInteger(row.revision)
        )
          throw Error('TRAINING_CONFIGURATION_CHANGED')
        preparedTask = row
      }
      check()
      if (!preparedTask.canExecute || preparedTask.run?.phase !== 'prepared')
        throw Error('原操作尚待核对，请继续核对原记录，勿重复提交。')
      adopt(preparedTask)
      trainingPhase('approval')
      const run = preparedTask.run,
        output = await command(
          'invoke',
          'posttrain_training_submit',
          { runId: run.runId, specDigest: run.specDigest, platformDefaults: run.platformDefaults ?? true },
          preparedTask.revision,
          { taskId: preparedTask.id, revision: preparedTask.revision },
          current,
        )
      check()
      const result = output.result ?? output
      const submitted = checkResult(result)
      setTrainingSubmission({
        phase: attempt.phase,
        active: false,
        runId: run.runId,
        outcome: queueFull(submitted, t)
          ? 'blocked'
          : submitted.remoteId ||
              ['accepted', 'pending', 'queued', 'running', 'starting', 'succeeded', 'completed'].includes(
                submitted.phase ?? '',
              )
            ? 'accepted'
            : 'uncertain',
      })
      if (!output.assistance && !output.assistancePending)
        setNotice(queueFull(submitted, t) || operationMessage('posttrain_training_submit', result))
    } catch (error) {
      if (pending.cancelled && valid() && !identity.current.failed) return
      if (mountedHere()) {
        const code = error instanceof Error ? error.message : ''
        if (['TRAINING_SUBMISSION_STOPPED', 'CONSOLE_WORKSPACE_CHANGED'].includes(code))
          console.warn('[posttrain] submission interrupted', {
            phase: attempt.phase,
            connectionFailed: identity.current.failed,
            attemptLive: attempt.live,
            mounted: mountedHere(),
            bindingChanged: !sameBinding(binding, ctx.availability.getSnapshot()),
          })
        if (code === 'TRAINING_RECIPE_PENDING') {
          setTrainingSubmission({
            phase: attempt.phase,
            active: false,
            outcome: 'blocked',
            recipeUnavailable: true,
          })
          setNotice('')
          return
        }
        const reason = [
          'POSTTRAIN_REVISION_CONFLICT',
          'UI_REVISION_CONFLICT',
          'TRAINING_CONFIGURATION_CHANGED',
          'TRAINING_PREPARATION_NOT_CONFIRMED',
        ].includes(code)
          ? '训练配置或请求状态已变化，请重新核对后提交。'
          : ['TRAINING_SUBMISSION_STOPPED', 'CONSOLE_WORKSPACE_CHANGED'].includes(code)
            ? '工作台连接或运行身份已变化，已停止后续步骤。请恢复连接后核对原请求。'
            : code || '操作未完成，请核对原记录。'
        setTrainingSubmission({
          phase: attempt.phase,
          active: false,
          outcome:
            code.includes('被拒绝') || code === '原生审批已结束；未执行操作。'
              ? 'stopped'
              : ['approval', 'submitting', 'handoff'].includes(attempt.phase)
                ? 'uncertain'
                : !attempt.live || code === 'CONSOLE_WORKSPACE_CHANGED'
                  ? 'stopped'
                  : 'blocked',
          reason,
        })
        setNotice(reason)
      }
    } finally {
      if (preparation.current === pending) preparation.current = undefined
      attempt.live = false
      busyRef.current = false
      if (mountedHere()) {
        setBusy(false)
        setTrainingSubmission((previous) =>
          previous?.active
            ? {
                ...previous,
                active: false,
                outcome: ['approval', 'submitting', 'handoff'].includes(attempt.phase)
                  ? 'uncertain'
                  : 'stopped',
              }
            : previous,
        )
      }
      if (valid()) refresh()
    }
  }
  async function refreshOptions(queries: string[], projectId?: string) {
    if (busyRef.current || catalogStatus !== 'ready') return
    busyRef.current = true
    setBusy(true)
    try {
      const read = shareReads(readQuery, valid)
      const results = await Promise.allSettled(
        queries.map((query) =>
          read(
            query,
            query === 'list_projects'
              ? {}
              : query === 'list_base_models'
                ? { availability: edit.current.tool === 'posttrain_plan' ? 'prepared' : 'deployable' }
                : projectId
                  ? { projectId }
                  : {},
          ),
        ),
      )
      if (results.some((r) => r.status === 'rejected')) throw Error('选项暂不可用，请刷新后重试。')
      if (valid()) setNotice('选项已刷新。')
    } catch (error) {
      report(error)
    } finally {
      busyRef.current = false
      if (valid()) setBusy(false)
      refresh()
    }
  }
  async function launch(name: string, input: Row) {
    const assistance = assistRef.current
    if (!(await start(name, undefined, input))) return
    assistRef.current = assistance
    setAgentAssist(assistance)
    if (!(await save())) return
    await invoke(name, input)
  }
  async function recordAction(name: string, input: Row, runId: string) {
    if (busyRef.current || catalogStatus !== 'ready') return
    const task = (state?.tasks ?? []).find((t: Row) => t.run?.runId === runId),
      target = {
        taskId: task?.id ?? crypto.randomUUID(),
        revision: task?.id === edit.current.selected ? edit.current.revision : (task?.revision ?? 0),
      }
    busyRef.current = true
    setBusy(true)
    try {
      const output = await command('invoke', name, input, 0, target)
      if (valid()) {
        setLastResult(output.result ?? output)
        setNotice(output.result?.isError ? '未完成，请查看原因。' : '记录已更新。')
      }
    } catch (error) {
      report(error)
    } finally {
      busyRef.current = false
      if (valid()) setBusy(false)
      refresh()
    }
  }
  function closeFileForm(keepNotice = false) {
    // Only local ingestion and preparation are invalidated. Never discard an approval or cloud receipt.
    fileGeneration.current++
    if (filePreparing.current) {
      filePreparing.current = false
      busyRef.current = false
      setBusy(false)
    }
    if (!busyRef.current && !keepNotice) setNotice('')
    clearFile()
  }
  function clearFile() {
    pendingFile.current = undefined
    setPickedFile(undefined)
    setFileError('')
  }
  function fileSelected(file: File) {
    clearFile()
    setNotice('')
    if (lastResult?.isError) setLastResult(undefined)
    const { path: oldPath, ...rest } = edit.current.args
    if (oldPath) change(rest)
    if (!file.size || file.size > LOCAL_FILE_MAX_BYTES) {
      setFileError('请选择不超过 4 MiB 的非空文件。')
      return
    }
    if (!/\.jsonl?$/i.test(file.name)) {
      setFileError('请选择 JSON 或 JSONL 文件。')
      return
    }
    pendingFile.current = file
    setPickedFile(file)
    setDirty(true)
    edit.current = { ...edit.current, dirty: true }
    if (edit.current.tool === 'posttrain_eval_prepare') {
      const base = file.name.replace(/\.[^.]+$/, '')
      change({
        ...edit.current.args,
        name: edit.current.args.name || base.slice(0, 128),
        inputFormat: 'benchmark-cases-v1',
      })
    }
  }
  async function materializeFile(file: File, isCurrent: () => boolean) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const result = await ingestFile({
        file,
        workspaceId,
        training: tool === 'posttrain_upload_prepare' && edit.current.args.purpose !== 'evaluation',
        isCurrent,
        localEffect,
        setNotice,
      })
      if (isCurrent() && result) {
        const { fileId, path } = result
        pendingFile.current = undefined
        const current = edit.current.args,
          base = file.name.replace(/\.[^.]+$/, '')
        change(
          tool === 'posttrain_cloud_prepare'
            ? { ...current, request: { ...current.request, path } }
            : {
                ...current,
                path,
                ...(tool === 'posttrain_eval_prepare' ? { name: current.name || base.slice(0, 128) } : {}),
                ...(tool === 'posttrain_eval_prepare' && !current.benchmarkId
                  ? {
                      benchmarkId:
                        base
                          .toLowerCase()
                          .replace(/[^a-z0-9._-]/g, '-')
                          .replace(/^[^a-z0-9]+/, '')
                          .slice(0, 55) || 'local-' + fileId.slice(0, 8),
                    }
                  : {}),
              },
        )
      }
    } catch (error) {
      if (isCurrent()) {
        setNotice('')
        setFileError(error instanceof SampleError ? sampleMessage(error, t) : fileFailure(error, 'ingest'))
      }
    } finally {
      if (isCurrent()) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }
  function resolveConflict(useLatest: boolean) {
    if (!conflict) return
    if (useLatest) {
      setArgs(clone(conflict.args))
      setDirty(false)
      edit.current = {
        ...edit.current,
        args: clone(conflict.args),
        dirty: false,
        revision: conflict.revision,
      }
    } else {
      setDirty(true)
      edit.current = { ...edit.current, revision: conflict.revision }
    }
    setRevision(conflict.revision)
    setConflict(null)
  }
  async function readQuery(query: string, input: Row = {}, target?: import('../task-target.js').TaskTarget) {
    await awaitConnection()
    if (!valid() || !loginEpoch) throw Error('CONSOLE_WORKSPACE_CHANGED')
    if (!transientReads.includes(query)) throw Error('UI_INPUT_INVALID')
    const output = unwrap(
      await ctx.profile.services.query('posttrain.console.lookup', {
        workspaceId,
        loginEpoch,
        query,
        args: input,
        ...(target ? { target } : {}),
        sentAtMs: Date.now(),
      }),
    )
    if (!valid()) throw Error('CONSOLE_WORKSPACE_CHANGED')
    const result = output.result ?? output
    if (result.isError) throw Error(result.structured?.code ?? 'QUERY_UNAVAILABLE')
    return (
      result.structured ??
      JSON.parse(
        (Array.isArray(result.content) ? result.content : [])
          .filter((v: Row) => v.type === 'text')
          .map((v: Row) => v.text)
          .join('\n'),
      )
    )
  }
  async function retryAssistance(row: Row) {
    if (busyRef.current || !valid() || !loginEpoch || !ctx.profile.handoffs || !row.assistanceId) return
    busyRef.current = true
    setBusy(true)
    noticeOwner.current = undefined
    setNotice('正在核对 Agent 会话…')
    try {
      const previous = await ctx.profile.handoffs.readOperation('assist', row.assistanceId)
      if (!valid()) return
      let id = row.assistanceId
      if (
        previous.state === 'refused' &&
        !previous.sessionId &&
        ['HANDOFF_TARGET_UNAVAILABLE', 'HANDOFF_NOT_FOUND', 'HANDOFF_PREPARATION_REFUSED'].includes(
          previous.code ?? '',
        )
      ) {
        const renewed = unwrap(
          await localEffect(
            'posttrain.assist.retry',
            { workspaceId, assistanceId: id, loginEpoch },
            { operationId: crypto.randomUUID() },
          ),
        )
        if (!valid() || !renewed?.id) throw Error('ASSIST_UNAVAILABLE')
        id = renewed.id
      }
      const receipt = await handoffAcceptedTask(ctx, workspaceId, { id, launchProtocol: 'host-v1' }, valid)
      if (!valid()) return
      if (receipt.state === 'completed') {
        setNotice('任务已提交，Agent 会话已创建，可从 AGH 侧边栏进入。')
        if (receipt.sessionId) setAssistSession(receipt.sessionId)
      } else
        setNotice(
          receipt.state === 'refused'
            ? '任务已提交，但未能启动 Agent 会话。请勿重复提交任务。'
            : '任务已提交，Agent 会话尚未确认。请核对原操作，勿重复提交任务。',
        )
    } catch {
      if (valid()) setNotice('无法确认 Agent 会话，请检查当前账号的任务访问权限后重试。')
    } finally {
      busyRef.current = false
      if (mountedHere()) setBusy(false)
      if (valid()) refresh()
    }
  }
  async function configureAssist(enabled: boolean) {
    if (busyRef.current) return
    if (enabled && !assistAvailable) {
      setNotice('当前宿主或界面模式不支持 Agent 协助；请使用支持任务交接的版本。')
      return
    }
    assistRef.current = enabled
    setAgentAssist(enabled)
    setNotice('')
  }
  const pendingById = new Map<string, Recovery>()
  for (const record of state?.pending ?? [])
    if (
      !resolved.current.has(record.operationId) &&
      catalog.some((q) => q.name === record.tool && q.approval)
    )
      pendingById.set(record.operationId, record)
  for (const record of recoverable)
    if (!resolved.current.has(record.operationId)) {
      const durable = pendingById.get(record.operationId)
      pendingById.set(record.operationId, { ...record, handoff: durable?.handoff ?? record.handoff })
    }
  const pending = [...pendingById.values()]
  const retrying = (id?: string) =>
    !!id && !!state?.pending?.some((row: Row) => row.operationId === id && row.retryingRecipe === true)
  return {
    loginEpoch,
    clearNotice: () => {
      if (!busyRef.current) setNotice('')
    },
    retryAssistance,
    retireVersion,
    downloadArtifact,
    downloads,
    dismissDownload,
    messageTaskId,
    recoveredTraining,
    assistSession,
    trainingSubmission: trainingSubmission?.active
      ? {
          ...trainingSubmission,
          paused: connection.failed,
          retryingRecipe: retrying(trainingAttempt.current?.operationId),
        }
      : trainingSubmission,
    submitTraining,
    cancelPreparation,
    connectionFailed: connection.failed,
    reconnect: connection.refresh,
    assistAvailable,
    agentAssist,
    configureAssist,
    nativeApproval,
    pickedFile,
    readQuery,
    catalog,
    catalogStatus,
    selected,
    tool,
    args,
    revision,
    planRevision: planRevision.current,
    dirty,
    conflict,
    busy: busy || connection.failed,
    message: t(message, messageVars),
    lastResult,
    importReceipts,
    form,
    pending,
    change,
    save,
    invoke,
    start,
    loadTask,
    launch,
    refreshOptions,
    recordAction,
    fileSelected,
    fileError,
    closeFileForm,
    resume,
    recover: () => void recheck.current?.(),
    resolveConflict,
  }
}
