import { isThinkingPolicy, type ThinkingPolicy } from '../contracts/thinking-policy.js'
import { required } from '../contracts/required.js'
import { useLatestEvent, useReadScope } from './effect-scope.js'
import { serviceMetrics } from './observation-board.js'
import { archivePending } from '../contracts/benchmark-import.js'
import { monitorTrainingGpu, type GpuBudget, type GpuSnapshot } from './training-gpu-state.js'
import { mergeTrainingObservation, trainingStreamKey } from '../training/live-observation.js'
import { createTaskReads } from './task-reads.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ClientContext } from '@agnes/web-client'
import { pollDelay, pendingEvidence } from '../contracts/evidence.js'
import type { Row } from './visual-model.js'
import { activeStates, observedProgress, workloadPhase, taskTimes } from './task-center-model.js'
import { unwrap } from './view-data.js'
import { mergePoints, useTrainingStreams, type Snapshot } from './training-streams.js'
type ObservationOptions = {
  visual?: boolean
  ctx: ClientContext
  row: Row
  workspaceId: string
  readQuery: (name: string, args: Row) => Promise<Row>
  generation: number
  tab: string
  offset: number
  round: string
  attempt: string
  reload: number
  windowMinutes: number
  stepSeconds: number
  metricFilter: string
}

export function useTaskObservation({
  ctx,
  visual,
  row,
  workspaceId,
  readQuery,
  generation,
  tab,
  offset,
  round,
  attempt,
  reload,
  windowMinutes,
  stepSeconds,
  metricFilter,
}: ObservationOptions) {
  const [trainerRead, setTrainerRead] = useState<{
    scope: object
    round: string
    attempt: string
    count: number | '尚未上报' | '读取失败'
  }>()
  const [probe, setProbe] = useState<Row>()
  const [pendingDetail, setPendingDetail] = useState(true)
  const [overviewReady, setOverviewReady] = useState(false)
  const localDetail = useRef<{ scope: object; data: Row }>()
  const [evidence, setEvidence] = useState<Row>(),
    [extra, setExtra] = useState<Row>(),
    [failed, setFailed] = useState(false)
  const read = useLatestEvent(readQuery)
  const history = useRef(new Map<string, Row>()),
    lastObservation = useRef<Row>()
  const gpuCache = useRef(new Map<string, { budget: GpuBudget; snapshot: GpuSnapshot }>()),
    [gpuSnapshot, setGpuSnapshot] = useState<{ key: string; state: GpuSnapshot }>(),
    [gpuReload, setGpuReload] = useState(0)
  // Parent renders can rebuild the display row. Restart only when the read target or input changes.
  const snapshotRow = useLatestEvent(() => row)
  const snapshotDetail = useLatestEvent(() => evidence)
  const scope = useReadScope(
    JSON.stringify([
      workspaceId,
      generation,
      reload,
      row.key,
      row.phase,
      row.local,
      row.retired,
      row.kind,
      row.operation,
      row.runId,
      row.remoteId,
      row.projectId,
      row.modelVersionId,
      row.projectName,
      row.datasetName,
      row.modelName,
      row.model_name,
    ]),
  )
  const taskRead = useMemo(() => createTaskReads(read, () => scope.active), [read, scope])
  useEffect(() => {
    const row = snapshotRow()
    if (row.remoteId && (row.operation === 'evaluation' || row.operation === 'deployment'))
      setPendingDetail(true)
    let live = true,
      timer: ReturnType<typeof setTimeout>,
      logsPending = false,
      trainingPolling = false
    const trainingTimers = new Set<ReturnType<typeof setTimeout>>()
    // Coalesce adjacent first paints, but don't let a slow secondary source hide valid data.
    const arrived = new Set<string>()
    let preview: ReturnType<typeof setTimeout> | undefined
    const present = () => {
      if (!live || !scope.active) return
      setOverviewReady(true)
      setPendingDetail(arrived.size < 2)
    }
    const settleOverview = (source: string) => {
      if (tab !== 'overview' || !['aggregate', 'detail'].includes(source)) return
      arrived.add(source)
      if (arrived.size === 2) {
        clearTimeout(preview)
        present()
      } else if (!preview) preview = setTimeout(present, 400)
    }
    const pageKey = JSON.stringify([tab, offset, round, attempt])
    setExtra((prev) =>
      (tab === 'monitor' && row.operation === 'deployment' && (prev?.series || prev?.devices)) ||
      (prev?.pageKey === pageKey && prev.items)
        ? { ...prev, unavailable: false, refreshing: true }
        : undefined,
    )
    setFailed(false)
    // A slow optional log read must not hold back state, counters or Trainer samples.
    const enrichLogs = (target: Row & { key: string }) => {
      if (logsPending) return
      logsPending = true
      void read('read_training_logs', {
        projectId: target.projectId,
        jobId: target.id,
        ...(target.round ? { round_id: target.round } : {}),
      })
        .then((logs: Row) => {
          if (!(live && scope.active)) return
          if (tab === 'logs') setExtra(logs)
          const latest = lastObservation.current
          if (!latest || trainingStreamKey(latest) !== target.key) return
          const merged = mergeTrainingObservation(latest, latest, logs)
          lastObservation.current = merged
          history.current.set(target.key, merged)
          setEvidence((previous) => (previous ? { ...previous, observation: merged } : previous))
        })
        .catch(() => {
          if (live && scope.active && tab === 'logs') setExtra({ unavailable: true })
        })
        .finally(() => {
          logsPending = false
        })
    }
    // Each source has its own cadence: a slow Trainer read cannot stall fresh aggregate progress (or vice versa).
    const watchTraining = (initial: Row, id: string, projectId: string) => {
      trainingPolling = true
      let aggregate: Row | undefined, observed: Row | undefined
      const failures = new Set<string>(),
        finalReads = { aggregate: 0, trainer: 0 }
      const schedule = (source: 'aggregate' | 'trainer', delay: number) => {
        const handle = setTimeout(() => {
          trainingTimers.delete(handle)
          void poll(source)
        }, delay)
        trainingTimers.add(handle)
      }
      const poll = async (source: 'aggregate' | 'trainer') => {
        if (!(live && scope.active)) return
        if (document.hidden) {
          schedule(source, 2000)
          return
        }
        const started = Date.now(),
          startedStream = observed ? trainingStreamKey(observed) : undefined
        try {
          const value = await read(
            source === 'aggregate' ? 'read_workload_observation' : 'read_training_observations',
            source === 'aggregate'
              ? { projectId, kind: 'training', workloadId: id }
              : { projectId, jobId: id, ...(round ? { round_id: round } : {}) },
          )
          if (!(live && scope.active)) return
          if (source === 'aggregate') {
            if (startedStream && observed && startedStream !== trainingStreamKey(observed)) return
            aggregate = value
          } else {
            if (observed && trainingStreamKey(observed) !== trainingStreamKey(value)) aggregate = undefined
            observed = value
          }
          failures.delete(source)
          const retained =
            lastObservation.current && (!round || lastObservation.current.round_id === round)
              ? lastObservation.current
              : initial.observation
          const incoming = {
              id,
              ...(observed ?? retained ?? {}),
              aggregateCurrent: !round && !attempt,
              aggregate: aggregate,
            },
            key = trainingStreamKey(incoming)
          const observation = mergeTrainingObservation(history.current.get(key) ?? retained, incoming)
          if (source === 'trainer') {
            // The merged chart also includes aggregate Loss points, which are not Trainer samples.
            const summary = attempt
              ? value.attempts?.find((item) => item.attempt_id === attempt)?.trainer_summary
              : value.trainer_summary
            setTrainerRead({ scope, round, attempt, count: summary?.trend?.length ?? '尚未上报' })
          }
          lastObservation.current = observation
          history.current.set(key, observation)
          if (history.current.size > 8)
            history.current.delete(required(history.current.keys().next().value, 'MISSING_RECORD'))
          setPendingDetail(false)
          setEvidence({
            ...initial,
            observation,
            phase: incoming.aggregate?.state ?? incoming.state ?? initial.phase,
            receivedAt: new Date().toISOString(),
          })
          setFailed(false)
          if (tab !== 'preview') enrichLogs({ id, projectId, key, round: incoming.round_id ?? round })
        } catch {
          if (live && scope.active) {
            if (source === 'trainer') setTrainerRead({ scope, round, attempt, count: '读取失败' })
            failures.add(source)
            setFailed(failures.size === 2)
          }
        } finally {
          if (live && scope.active) {
            const phase = aggregate?.state ?? observed?.state ?? initial.phase,
              terminal = aggregate?.terminal === true || !activeStates.has(phase ?? '')
            // The final aggregate Loss can precede the full Trainer window; allow bounded follow-up reads.
            const needsFinal =
              terminal && !observed?.trainer_summary?.trend?.length && finalReads[source]++ < 3
            if (!terminal || needsFinal || pendingEvidence(aggregate)) {
              const interval = pollDelay(source === 'aggregate' ? aggregate : observed)
              schedule(source, Math.max(0, interval - (Date.now() - started)))
            }
          }
        }
      }
      void poll('aggregate')
      void poll('trainer')
    }
    const watchEvaluation = (initial: Row, id: string, projectId: string) => {
      trainingPolling = true
      let aggregate: Row | undefined, detail: Row | undefined
      const failures = new Set<string>(),
        finalReads = { aggregate: 0, detail: 0 }
      const poll = async (source: 'aggregate' | 'detail') => {
        if (!(live && scope.active)) return
        if (document.hidden) {
          schedule(source, 2000)
          return
        }
        try {
          const { value, receivedAt } = await taskRead(
            source === 'aggregate' ? 'read_workload_observation' : 'read_evaluation',
            source === 'aggregate'
              ? { projectId, kind: 'evaluation', workloadId: id }
              : { projectId, cloudJobId: id },
          )
          if (!(live && scope.active)) return
          if (source === 'aggregate') aggregate = value
          else detail = value
          failures.delete(source)
          const previous = snapshotDetail()?.observation
          const observation = {
            ...initial.observation,
            ...previous,
            ...detail,
            aggregate: aggregate ?? previous?.aggregate ?? initial.observation?.aggregate,
            evaluationState: ['completed', 'failed', 'cancelled', 'canceled'].includes(detail?.state ?? '')
              ? detail?.state
              : aggregate?.terminal
                ? aggregate.state
                : (detail?.state ?? aggregate?.state),
            evaluationObservedAt: value.observedAt ?? previous?.evaluationObservedAt,
          }
          setEvidence({
            ...initial,
            lastError: undefined,
            phase: workloadPhase(
              'evaluation',
              observation.evaluationState,
              snapshotDetail()?.phase,
              initial.phase,
              row.phase,
            ),
            observation,
            receivedAt,
          })
          setFailed(false)
        } catch {
          if (live && scope.active) {
            failures.add(source)
            setFailed(failures.size === 2)
          }
        } finally {
          if (live && scope.active) {
            if (detail || aggregate) settleOverview(source)
            else arrived.add(source)
            const terminal =
              aggregate?.terminal === true ||
              (detail && ['completed', 'failed', 'cancelled', 'canceled'].includes(detail.state ?? ''))
            if (
              !terminal ||
              (source === 'detail' &&
                !['completed', 'failed', 'cancelled', 'canceled'].includes(detail?.state ?? '') &&
                finalReads.detail++ < 3) ||
              pendingEvidence(aggregate)
            )
              schedule(source, pollDelay(source === 'aggregate' ? aggregate : detail))
          }
        }
      }
      const schedule = (source: 'aggregate' | 'detail', delay: number) => {
        const handle = setTimeout(() => {
          trainingTimers.delete(handle)
          void poll(source)
        }, delay)
        trainingTimers.add(handle)
      }
      void poll('aggregate')
      void poll('detail')
    }
    const watchRemote = (initial: Row, id: string, projectId: string, kind: string) => {
      trainingPolling = true
      let aggregate: Row | undefined, detail: Row | undefined
      const failures = new Set<string>()
      const current = snapshotDetail() ?? initial
      const initialTimes = taskTimes(
        row,
        current.observation ?? {},
        workloadPhase(kind, current.phase, row.phase) ?? '',
      )
      let anchor = initialTimes.finish ?? initialTimes.release ?? initialTimes.observed
      let metricsRevision = 0
      const sources = [
        'aggregate',
        ...(tab === 'overview' || tab === 'cases' ? ['detail'] : []),
        ...(tab === 'logs' ? ['logs'] : []),
        ...(tab === 'monitor' && kind === 'deployment' ? ['metrics'] : []),
        ...(tab === 'cases' ? ['cases'] : []),
      ]
      const poll = async (source: string) => {
        if (!(live && scope.active)) return
        const schedule = (delay: number) => {
          const handle = setTimeout(() => {
            trainingTimers.delete(handle)
            void poll(source)
          }, delay)
          trainingTimers.add(handle)
        }
        if (document.hidden) {
          schedule(2000)
          return
        }
        const revision = metricsRevision
        try {
          const query =
            source === 'aggregate'
              ? 'read_workload_observation'
              : source === 'detail'
                ? kind === 'evaluation'
                  ? 'read_evaluation'
                  : 'read_deployment'
                : source === 'logs'
                  ? kind === 'evaluation'
                    ? 'read_evaluation_logs'
                    : 'read_deployment_logs'
                  : source === 'metrics'
                    ? 'read_deployment_metrics'
                    : 'read_evaluation_cases'
          const target = kind === 'evaluation' ? { cloudJobId: id } : { deploymentId: id },
            now = new Date(
              source === 'metrics' && anchor ? Math.min(Date.now(), Date.parse(anchor)) : Date.now(),
            )
          const args = {
            projectId,
            ...(source === 'aggregate' ? { kind, workloadId: id } : target),
            ...(['logs', 'cases'].includes(source) ? { offset, limit: source === 'cases' ? 20 : 50 } : {}),
            ...(source === 'metrics'
              ? {
                  stepSeconds,
                  from: new Date(now.getTime() - windowMinutes * 60000).toISOString(),
                  to: now.toISOString(),
                  metric: metricFilter ? [metricFilter] : serviceMetrics,
                }
              : {}),
          }
          const { value, receivedAt } = await taskRead(query, args)
          if (!(live && scope.active) || (source === 'metrics' && revision !== metricsRevision)) return
          failures.delete(source)
          if (source === 'aggregate') {
            aggregate = value
            if (tab === 'monitor' && kind === 'deployment') {
              const times = taskTimes(row, { aggregate }, aggregate.state ?? '')
              const end =
                times.finish ??
                initialTimes.finish ??
                times.release ??
                initialTimes.release ??
                anchor ??
                times.observed
              if (end && end !== anchor) {
                anchor = end
                metricsRevision++
                void poll('metrics')
              }
            }
          }
          if (source === 'detail') detail = value
          if (tab !== 'overview' && source === 'aggregate') setPendingDetail(false)
          if (source === 'metrics') setProbe(value.readinessProbe)
          if (['logs', 'metrics', 'cases'].includes(source))
            setExtra(
              source === 'metrics'
                ? { ...value, rangeEnd: anchor ? args.to : undefined }
                : { ...value, pageKey },
            )
          else
            setEvidence((previous) => ({
              ...initial,
              ...previous,
              ...(source === 'detail' || source === 'aggregate' ? { lastError: undefined } : {}),
              phase: workloadPhase(
                initial.operation,
                aggregate?.state,
                detail?.state,
                previous?.phase,
                initial.phase,
                row.phase,
              ),
              observation: {
                ...initial.observation,
                ...previous?.observation,
                ...(source === 'aggregate' ? { aggregate } : value),
                ...(kind === 'deployment' &&
                source === 'aggregate' &&
                !Number.isFinite(aggregate?.progress?.percent) &&
                aggregate?.progress?.completed == null &&
                previous?.observation?.aggregate?.progress
                  ? { aggregate: { ...aggregate, progress: previous.observation.aggregate.progress } }
                  : {}),
              },
              receivedAt,
            }))
          setFailed(failures.has('aggregate') && (tab !== 'overview' || failures.has('detail')))
        } catch {
          if (live && scope.active && (source !== 'metrics' || revision === metricsRevision)) {
            failures.add(source)
            if (['logs', 'metrics', 'cases'].includes(source))
              setExtra((previous) => ({ ...previous, refreshing: false, unavailable: true }))
            else setFailed(failures.has('aggregate') && (tab !== 'overview' || failures.has('detail')))
          }
        } finally {
          if (live && scope.active && (source !== 'metrics' || revision === metricsRevision)) {
            if (detail || aggregate) settleOverview(source)
            else arrived.add(source)
            const phase = workloadPhase(
              initial.operation,
              aggregate?.state,
              detail?.state,
              initial.phase,
              row.phase,
            )
            if (
              phase === 'deleting' ||
              (activeStates.has(phase ?? '') && aggregate?.terminal !== true) ||
              pendingEvidence(aggregate) ||
              pendingEvidence(detail)
            )
              schedule(pollDelay(aggregate ?? detail))
          }
        }
      }
      // A short grace period drops superseded tabs before they enter the Host queue.
      for (const source of sources) {
        if (tab === 'overview' || source === 'aggregate') void poll(source)
        else timer = setTimeout(() => void poll(source), 80)
      }
    }
    const load = async () => {
      if (!(live && scope.active)) return
      if (document.hidden) {
        timer = setTimeout(load, 2000)
        return
      }
      let data: Row | undefined
      try {
        if (row.local) {
          const cloud = !!row.remoteId && (row.operation === 'deployment' || row.operation === 'evaluation')
          if (cloud && row.localSnapshot) data = row.localSnapshot
          else if (cloud && localDetail.current?.scope === scope) data = localDetail.current.data
          else {
            const raw = unwrap(
              await ctx.profile.services.query('posttrain.console.read', {
                workspaceId,
                runId: row.runId,
                ...(cloud ? { cloudDetailOnly: true } : {}),
              }),
            )
            data = raw.controls?.detail
            if (!data) throw Error('RECORD_UNAVAILABLE')
            if (cloud && live && scope.active) localDetail.current = { scope, data }
          }
        } else
          data = {
            ...row,
            configuration: {
              projectId: row.projectId,
              projectName: row.projectName,
              modelName: row.model_name ?? row.modelName,
              datasetName: row.datasetName,
              modelVersionId: row.modelVersionId,
            },
            observation: row,
          }
        if (!(live && scope.active)) return
        setEvidence((previous) => previous ?? data)
        const id = data.remoteId ?? row.remoteId,
          projectId = data.projectId ?? row.projectId,
          kind =
            row.kind === 'training'
              ? 'training'
              : row.operation === 'deployment'
                ? 'deployment'
                : row.operation === 'evaluation'
                  ? 'evaluation'
                  : undefined
        if (id && projectId && kind) {
          if (kind === 'evaluation' && tab === 'overview') {
            watchEvaluation(data, id, projectId)
            return
          }
          if (kind === 'training') {
            watchTraining(data, id, projectId)
            return
          }
          watchRemote(data, id, projectId, kind)
          return
        } else if (data.benchmarkImportId && projectId) {
          const value = await read('read_benchmark_import', {
            projectId,
            importId: data.benchmarkImportId,
          })
          data.observation = value
          data.phase =
            row.operation === 'benchmark-archive-retry'
              ? value.archive?.state === 'archived'
                ? 'succeeded'
                : value.archive?.state === 'failed'
                  ? 'failed'
                  : 'running'
              : value.state
        } else if (id && projectId && ['model-import', 'model-download'].includes(row.operation ?? '')) {
          data.observation = await read('read_model_import', { projectId, importId: id })
        }
        if (live && scope.active) {
          setPendingDetail(false)
          data.receivedAt = new Date().toISOString()
          setEvidence(data)
          setFailed(false)
        }
      } catch {
        if (live && scope.active) setFailed(true)
      } finally {
        if (live && scope.active && !trainingPolling && !row.retired && !data?.retired) {
          const aggregate = data?.observation?.aggregate,
            phase = aggregate?.state ?? data?.phase ?? row.phase
          if (
            (activeStates.has(phase ?? '') && aggregate?.terminal !== true) ||
            archivePending(data?.observation) ||
            pendingEvidence(aggregate) ||
            pendingEvidence(data?.observation)
          )
            timer = setTimeout(load, pollDelay(aggregate ?? data?.observation))
        }
      }
    }
    void load()
    return () => {
      live = false
      clearTimeout(timer)
      clearTimeout(preview)
      for (const handle of trainingTimers) clearTimeout(handle)
    }
  }, [
    scope,
    snapshotRow,
    snapshotDetail,
    taskRead,
    read,
    ctx,
    workspaceId,
    tab,
    offset,
    round,
    attempt,
    windowMinutes,
    stepSeconds,
    metricFilter,
  ])
  const detail = evidence ?? row,
    base = detail.observation ?? {},
    aggregate = base.aggregate ?? {},
    progress = observedProgress(
      row.operation === 'deployment' && !detail.progress ? { ...detail, progress: row.progress } : detail,
    ),
    phase =
      row.retired || detail.retired
        ? 'history'
        : row.phase === 'invalid'
          ? 'invalid'
          : row.kind === 'training'
            ? (workloadPhase('training', aggregate.state, base.state, detail.phase, row.phase) ?? '')
            : row.operation === 'deployment' || row.operation === 'evaluation'
              ? (workloadPhase(
                  row.operation,
                  base.evaluationState,
                  aggregate.state,
                  detail.phase,
                  row.phase,
                ) ?? '')
              : (aggregate.state ?? detail.phase ?? ''),
    lastAt =
      row.kind === 'dataset' || row.kind === 'model' || row.kind === 'benchmark'
        ? (row.createdAt ?? row.updatedAt)
        : (base.evaluationObservedAt ??
          aggregate.observedAt ??
          base.observed_at ??
          detail.observedAt ??
          row.observedAt ??
          detail.receivedAt),
    stale = failed || (!!lastAt && Date.now() - Date.parse(lastAt) > 120000 && activeStates.has(phase ?? '')),
    rawReason = aggregate.reason ?? base.reason,
    reason = typeof rawReason === 'string' ? { message: rawReason } : rawReason,
    original =
      (attempt
        ? base.attempts?.find((a) => a.attempt_id === attempt)?.trainer_summary
        : base.trainer_summary) ?? {}
  const terminal =
      phase === 'history' ||
      aggregate.terminal === true ||
      [
        'succeeded',
        'completed',
        'failed',
        'cancelled',
        'canceled',
        'expired',
        'stopped',
        'released',
        'deleted',
        'rejected',
      ].includes(phase),
    gpuJob = detail.remoteId ?? row.remoteId,
    gpuProject = detail.projectId ?? row.projectId,
    gpuKey = JSON.stringify([gpuProject, gpuJob, round, attempt]),
    gpuEnabled = row.kind === 'training' && tab === 'monitor' && !!gpuJob && !!gpuProject

  // The job endpoint can expose a policy even when the Trainer stream does not.
  // Read it once per detail scope, independently from progress and log polling.
  const [jobPolicy, setJobPolicy] = useState<{ scope: object; policy: ThinkingPolicy }>()
  useEffect(() => {
    if (row.kind !== 'training' || !row.projectId || !row.remoteId || row.retired) return
    const jobId = row.remoteId
    void read('read_training_job', { projectId: row.projectId, jobId })
      .then((job) => {
        if (scope.active && job.id === jobId && isThinkingPolicy(job.thinkingPolicy))
          setJobPolicy({ scope, policy: job.thinkingPolicy })
      })
      .catch(() => {})
  }, [read, scope, row.kind, row.remoteId, row.projectId, row.retired])

  const matching = (!round || round === base.round_id) && (!attempt || attempt === base.attempt_id)
  const targetRound = round || base.round_id,
    targetAttempt = attempt || (matching ? base.attempt_id : undefined)
  const streams = useTrainingStreams(
    read,
    gpuJob && gpuProject
      ? {
          projectId: gpuProject,
          jobId: gpuJob,
          ...(targetRound ? { round_id: targetRound } : {}),
          ...(targetAttempt ? { attempt_id: targetAttempt } : {}),
        }
      : undefined,
    terminal,
    Number(base.poll_after_seconds),
    row.kind === 'training' &&
      !row.retired &&
      tab !== 'preview' &&
      gpuJob === base.id &&
      (!round || round === base.round_id),
    JSON.stringify([workspaceId, generation, reload]),
    !!visual,
  )
  const historyPoints = streams?.history
  const trainer: Row = historyPoints
    ? {
        ...original,
        downsampled: historyPoints.downsampled,
        trainWindow: historyPoints.trainWindow,
        evaluationWindow: historyPoints.evaluationWindow,
        trend: mergePoints(historyPoints.train, original.trend),
        evaluation: mergePoints(historyPoints.evaluation, original.evaluation),
      }
    : original
  const observation: Row = attempt
    ? {
        ...base,
        attempts: base.attempts?.map((a) =>
          a.attempt_id === attempt ? { ...a, trainer_summary: trainer } : a,
        ),
      }
    : { ...base, trainer_summary: trainer }
  if (jobPolicy?.scope === scope) observation.thinkingPolicy = jobPolicy.policy
  const currentSnapshot = matching ? (base.compute_snapshot as Snapshot | undefined) : undefined
  const snapshot =
    streams?.snapshot &&
    streams.snapshot.coverage !== 'unavailable' &&
    (!currentSnapshot ||
      currentSnapshot.coverage === 'unavailable' ||
      String(streams.snapshot.updated_at) > String(currentSnapshot.updated_at))
      ? streams.snapshot
      : currentSnapshot
  const gpuScope = useReadScope(JSON.stringify([gpuKey, gpuReload]))
  useEffect(() => {
    if (!gpuEnabled) return
    let entry = gpuCache.current.get(gpuKey)
    if (!entry) {
      entry = { budget: { reads: 0 }, snapshot: { loading: false, retrying: false, exhausted: false } }
      gpuCache.current.set(gpuKey, entry)
      if (gpuCache.current.size > 8)
        gpuCache.current.delete(required(gpuCache.current.keys().next().value, 'MISSING_RECORD'))
    }
    const current = entry
    return monitorTrainingGpu({
      terminal,
      budget: current.budget,
      initial: current.snapshot.value,
      request: () =>
        read('read_training_gpu_metrics', {
          projectId: gpuProject,
          jobId: gpuJob,
          ...(round ? { round_id: round } : {}),
          ...(attempt ? { attempt_id: attempt } : {}),
        }),
      publish: (state) => {
        if (!gpuScope.active) return
        current.snapshot = state
        setGpuSnapshot({ key: gpuKey, state })
      },
    })
  }, [read, gpuEnabled, gpuKey, terminal, gpuScope, gpuJob, gpuProject, round, attempt])
  const gpuState = gpuSnapshot?.key === gpuKey ? gpuSnapshot.state : undefined
  const refreshGpu = () => {
    const entry = gpuCache.current.get(gpuKey)
    if (entry) entry.budget = { reads: 0 }
    setGpuReload((n) => n + 1)
  }
  const trainerSamples = historyPoints?.train?.length
    ? (trainer.trend?.length ?? 0)
    : trainerRead?.scope === scope && trainerRead.round === round && trainerRead.attempt === attempt
      ? trainerRead.count
      : '正在读取…'
  return {
    trainerSamples,
    trace: streams?.trace,
    snapshot,
    probe,
    overviewReady,
    pendingDetail,
    extra,
    failed,
    evidence,
    detail,
    observation,
    aggregate,
    progress,
    phase,
    lastAt,
    stale,
    reason,
    trainer,
    terminal,
    gpuState,
    refreshGpu,
    clearExtra: () => setExtra(undefined),
  }
}
