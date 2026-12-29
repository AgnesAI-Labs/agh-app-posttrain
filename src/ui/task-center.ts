import { Notice } from './notice.js'
import { TrainingCanvas, canvasCss } from './canvas/index.js'
import { optionArgs } from './lookup.js'
import { directorySources, prerequisites } from './directory-sources.js'
import { serviceReply } from './view-data.js'
import { required } from '../contracts/required.js'
import { useLatestEvent, useReadScope } from './effect-scope.js'
import { ModuleStage } from './module-stage.js'
import { Loading, PendingSelect, Spinner } from './loading.js'
import insightsCss from './insights.css'
import { nextDataAction, scorerLabel, preparedBenchmark } from './data-workflow.js'
import { conversationHref } from './assist.js'
import { TaskPagination } from './task-pagination.js'
import { submissionTitles, type SubmissionPhase } from './training-submission.js'
import {
  createOptionCache,
  formReader,
  shareReads,
  refreshDirectory,
  appendDirectory,
} from './read-loading.js'
import { useTrainingOutputs } from './training-output-state.js'
import { modelShortId, trainingOutputId } from './model-identity.js'
import { createElement as h, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ClientContext } from '@agnes/web-client'
import { Icon } from '@agnes/web-ui'
import { useCopy } from './locale.js'
import { useVisualWorkspace } from './visual-controller.js'
import { ArtifactDialog } from './artifacts.js'
import { ProjectManagement } from './project-management.js'
import { ExperimentPanel } from './experiment-panel.js'
import { OperationForm } from './operation-form.js'
import { ComputePanel } from './compute-panel.js'
import { areas, workflows, statusLabel, cached, type Area, type Row } from './visual-model.js'
import type { TaskTarget } from '../task-target.js'
import {
  category,
  deploymentTitle,
  rowSummary,
  taskRows,
  remoteRows,
  retainTrainingResults,
  ended,
  listPage,
  activeStates,
  evaluationTitle,
  requestedRun,
} from './task-center-model.js'
import css from './task-center.css'
import projectCss from './project-management.css'
import computeCss from './compute.css'
import experimentCss from './experiment.css'
import { TaskDetail } from './task-detail.js'
import { unwrap } from './view-data.js'
import { TrainingSplit, TrainingTableMetrics, hasTrainingMetrics } from './training-split.js'
// Both training presentations share the same directory, policies and observation scope.
const destinations = [areas[0], { id: 'canvas', label: '可视化训练' } as const, ...areas.slice(1)]
export function TaskCenter({
  heading,
  ctx,
  state = {},
  workspaceId,
  onSelect,
  refresh,
  target,
  initialDirectory,
}: {
  heading: (projectControls?: React.ReactNode) => React.ReactNode
  ctx: ClientContext
  target?: TaskTarget | null
  initialDirectory?: () => Promise<Row | undefined> | undefined
  state?: Row
  workspaceId: string
  onSelect(id: string): void
  refresh(): void
}) {
  const t = useCopy(ctx),
    theme = useSyncExternalStore(ctx.theme.subscribe, ctx.theme.getSnapshot)
  const w = useVisualWorkspace({ ctx, state, onSelect, refresh, workspaceId }),
    read = useLatestEvent(w.readQuery)
  const [area, setArea] = useState<Area>(
      target?.kind === 'deployment' ? 'models' : (target?.kind ?? 'training'),
    ),
    [canvasMode, setCanvasMode] = useState(false),
    [canvasList, setCanvasList] = useState(false),
    [canvasSection, setCanvasSection] = useState<number>(),
    [draftRevision, setDraftRevision] = useState(0),
    [project, setProject] = useState(''),
    [projects, setProjects] = useState<Row[]>([]),
    [remote, setRemote] = useState<Record<string, Row>>({}),
    [catalogs, setCatalogs] = useState<(Row & { value?: Row })[]>([]),
    [selected, setSelected] = useState<string | undefined>(target === undefined ? undefined : 'navigation'),
    [monitor, setMonitor] = useState(false),
    [previewKey, setPreviewKey] = useState<string>(),
    [filter, setFilter] = useState('all'),
    [search, setSearch] = useState(''),
    [sort, setSort] = useState('default'),
    [kind, setKind] = useState('all'),
    [workflow, setWorkflow] = useState<string>(),
    [blocks, setBlocks] = useState<Record<string, string>>({}),
    [paging, setPaging] = useState<string>(),
    [error, setError] = useState(''),
    [generation, setGeneration] = useState(0)
  const [linkedRow, setLinkedRow] = useState<Row>(),
    [linkError, setLinkError] = useState('')
  const linked = selected === 'navigation' ? target : undefined
  // Account, workspace and task changes remount this view. Retain only the same
  // target during refresh and drop it on any failed access or identity check.
  const linkedView = useRef<string | null>(null)
  const [displayPage, setDisplayPage] = useState({ scope: '', index: 1 }),
    [pageSize, setPageSize] = useState(10),
    tableScroll = useRef<HTMLDivElement>(null),
    pageRead = useRef<object>(),
    navigation = useRef(0)
  const [outputRequests, setOutputRequests] = useState<Record<string, boolean>>({}),
    [outputRefresh, setOutputRefresh] = useState(0)
  const [scaleInfo, setScaleInfo] = useState<Row>()
  const [evaluationOptions, setEvaluationOptions] = useState<Record<string, string>>({})
  const optionCache = useMemo(() => createOptionCache(), [])
  const optionScope = { loginEpoch: w.loginEpoch, workspaceId, projectId: project, generation }
  useEffect(() => {
    if (w.lastResult || w.connectionFailed) optionCache.clear()
  }, [w.lastResult, w.connectionFailed, optionCache])
  const loading = Object.values(blocks).includes('loading') || !!paging
  const shared = useRef<{
      epoch: number
      read: ReturnType<typeof shareReads<Row>>
    }>(),
    paused = useRef(false),
    listRefresh = useRef<(name?: string) => void>(() => {})
  paused.current = !!selected || !!workflow
  const optionRequests = useRef<Record<string, number>>({}),
    catalogRef = useRef(catalogs)
  catalogRef.current = catalogs
  const live = useRef(true),
    epoch = useRef(0),
    formMemo = useRef<Record<string, Row>>({}),
    ready = w.catalogStatus === 'ready'
  const [directoryBusy, setDirectoryBusy] = useState(true)
  const initialReading =
    (!project && directoryBusy && w.catalogStatus !== 'unavailable') ||
    (ready &&
      !!project &&
      directorySources(area, kind).some((name) => !remote[name] && blocks[name] !== 'unavailable'))
  const activeProject = useRef(project)
  activeProject.current = project
  const preference = useRef<string | undefined>(state.lastProjectId)
  const saves = useRef(Promise.resolve())
  function rememberProject(id: string) {
    if (preference.current === id) return
    preference.current = id
    // Serialize rapid selections. The server verifies the workspace owner on every save.
    saves.current = saves.current
      .then(async () => {
        if (preference.current !== id) return
        const service = 'posttrain.console.selectproject',
          operationId = crypto.randomUUID()
        let result = serviceReply(
          await ctx.profile.services.effect(service, { workspaceId, projectId: id }, { operationId }),
        )
        for (let i = 0; result.state === 'running' && i < 20; i++) {
          await new Promise((resolve) => setTimeout(resolve, 250))
          result = serviceReply(await ctx.profile.services.readOperation(service, operationId))
        }
        if (result.state !== 'completed') throw Error('PROJECT_PREFERENCE_UNAVAILABLE')
      })
      .catch(() => {
        if (live.current && preference.current === id) setError('未能保存项目选择，请重新选择。')
      })
  }
  const [folded, setFolded] = useState<string[]>([])
  // Linked reads start before the action catalog. Catalog readiness never changes
  // the identity of an already authorized card or its pending tab requests.
  const scopeKey = JSON.stringify([
      w.loginEpoch,
      workspaceId,
      project,
      area,
      kind,
      linked ? linked.taskId : ready,
      generation,
    ]),
    scope = useRef(scopeKey)
  if (scope.current !== scopeKey) {
    scope.current = scopeKey
    epoch.current++
    pageRead.current = undefined
  }
  useEffect(() => {
    live.current = true
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(
      css +
        '\n' +
        experimentCss +
        '\n' +
        computeCss +
        '\n' +
        projectCss +
        '\n' +
        insightsCss +
        '\n' +
        canvasCss,
    )
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    return () => {
      live.current = false
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
    }
  }, [])
  const selectProject = useLatestEvent((id: string) => chooseProject(id))
  const remember = useLatestEvent(rememberProject)
  const translate = useLatestEvent(t)
  const directory = useReadScope(JSON.stringify([workspaceId, generation]))
  const [verifiedDirectory, setVerifiedDirectory] = useState<typeof directory>()
  const checkingAccess = !!linked && verifiedDirectory !== directory
  const sourceScope = useReadScope(scopeKey)
  const loadSource = useLatestEvent(query)
  useEffect(() => {
    const result = w.lastResult?.structured ?? w.lastResult
    if (result?.operation === 'project-create' && result.phase === 'succeeded') {
      let current = true
      void read('list_projects', {})
        .then((page: Row) => {
          if (!current || !live.current) return
          setProjects(page.items ?? [])
          const created = result.observation?.projectId
          if (created && page.items?.some((p: Row) => p.projectId === created)) {
            selectProject(created)
          }
        })
        .catch(() => {
          if (current && live.current) setError('项目目录暂不可用，请重试。')
        })
      return () => {
        current = false
      }
    }
  }, [w.lastResult, selectProject, read])
  function sharedRead(name: string, args: Row, fetch?: () => Promise<Row>) {
    const identity = epoch.current
    if (shared.current?.epoch !== identity) {
      const valid = () => live.current && identity === epoch.current
      shared.current = { epoch: identity, read: shareReads<Row>(read, valid) }
    }
    return shared.current.read(name, args, fetch)
  }
  // Share exactly one observation between card validation and the matching detail.
  // Either consumer can arrive first during refresh. Never retain it for future polls.
  const linkedRead = useRef<{ scope: typeof directory; consumer: 'card' | 'detail'; value: Promise<Row> }>()
  // The directory and both overview consumers can mount in either order.
  // Each may consume its projection once. Polls always use a fresh read.
  const cardRead = useMemo(() => {
    if (!linked || linked.kind === 'training' || !initialDirectory) return
    let pending: Promise<Row> | undefined
    const consumed = new Set<string>()
    const load = () =>
      (pending ??= (async () => {
        const initial = generation === 0 ? await initialDirectory() : undefined
        if (!directory.active) throw Error('READ_SCOPE_CHANGED')
        return initial ?? read('list_projects', {}, linked)
      })())
    return {
      load,
      take(name: string, args: Row) {
        if (args.projectId !== linked.projectId || consumed.has(name)) return
        const aggregate =
          name === 'read_workload_observation' &&
          args.kind === linked.kind &&
          args.workloadId === linked.taskId
        const detail =
          linked.kind === 'deployment'
            ? name === 'read_deployment' && args.deploymentId === linked.taskId
            : name === 'read_evaluation' && args.cloudJobId === linked.taskId
        if (!aggregate && !detail) return
        consumed.add(name)
        return load().then((result) => {
          if (!directory.active || !result.items?.some((p: Row) => p.projectId === linked.projectId))
            throw Error('PROJECT_ACCESS_UNAVAILABLE')
          return aggregate ? result.linkedObservation : result.linkedDetail
        })
      },
    }
  }, [linked, initialDirectory, directory, generation, read])
  const observeLink = useLatestEvent((consumer: 'card' | 'detail', args: Row) => {
    const existing = linkedRead.current
    if (existing?.scope === directory) {
      if (existing.consumer === consumer) return read('read_workload_observation', args)
      linkedRead.current = undefined
      return existing.value
    }
    const value = read('read_workload_observation', args)
    linkedRead.current = { scope: directory, consumer, value }
    return value
  })
  async function query(name: string, args: Row) {
    const identity = epoch.current
    // These APIs default to page one. A list refresh always hits the source,
    // but a form can use that same scoped first page or join its pending read.
    const shared =
      ['list_project_models', 'list_datasets', 'list_deployments', 'list_project_benchmarks'].includes(
        name,
      ) &&
      args.projectId === project &&
      Object.keys(args).length === 1
    const first = { projectId: project, page: 1 }
    const value = shared
      ? await optionCache.read(
          optionScope,
          name,
          first,
          () => sharedRead(name, first),
          name === 'list_project_models' ? 'background' : true,
        )
      : await sharedRead(name, args)
    if (
      live.current &&
      identity === epoch.current &&
      area === 'training' &&
      args.projectId === project &&
      name === 'read_training_observations' &&
      !args.round_id &&
      value.id &&
      value.id === args.jobId &&
      ended.has(value.state ?? '')
    ) {
      // Reflect a final job observation before returning from detail, without another request.
      setRemote((old) => {
        const jobs = old.list_training_jobs
        const match = jobs?.items?.find((job) => job.id === value.id)
        if (
          !match ||
          (match.state === value.state &&
            (!value.outputModelId || match.outputModelId === value.outputModelId))
        )
          return old
        return {
          ...old,
          list_training_jobs: {
            ...jobs,
            items: jobs.items?.map((job) =>
              job !== match
                ? job
                : {
                    ...job,
                    state: value.state,
                    phase: value.phase,
                    updated_at: value.updated_at ?? value.observed_at ?? job.updated_at,
                    outputModelId:
                      value.outputModelId ?? (job.state === value.state ? job.outputModelId : undefined),
                  },
            ),
          },
        }
      })
    }
    if (
      live.current &&
      identity === epoch.current &&
      (name.startsWith('list_') || Object.values(prerequisites).some((names) => names.includes(name)))
    )
      setCatalogs((old) =>
        [
          { query: name, args, value, observedAt: new Date().toISOString() },
          ...old.filter((r) => r.query !== name || JSON.stringify(r.args) !== JSON.stringify(args)),
        ].slice(0, 40),
      )
    return value
  }
  const directoryReady = ready || !!(linked && initialDirectory)
  useEffect(() => {
    if (!directoryReady) return
    let current = true
    const valid = () => current && directory.active && live.current
    const rejectLink = (message: string) => {
      setLinkedRow(undefined)
      setLinkError(message)
    }
    if (linked) setLinkError('')
    void (async () => {
      let result: Row
      setDirectoryBusy(true)
      try {
        const initial = linked === undefined && generation === 0 ? await initialDirectory?.() : undefined
        if (!valid()) return
        result = initial ?? (await (cardRead?.load() ?? read('list_projects', {})))
      } catch {
        if (valid()) (linked ? rejectLink : setError)('项目目录暂不可用，请重试。')
        return
      } finally {
        if (valid()) setDirectoryBusy(false)
      }
      if (!valid()) return
      const items: Row[] = result.items ?? []
      setProjects(items)
      // An invalid card stays visible until the user chooses a project or goes back.
      if (linked === null) return
      if (linked === undefined) {
        const preferred = preference.current
        const next =
          items.find((p) => p.projectId === preferred)?.projectId ??
          (items.length === 1 ? items[0].projectId : '')
        if (next !== activeProject.current) selectProject(next ?? '')
        return
      }
      if (!items.some((p) => p.projectId === linked.projectId)) {
        rejectLink('当前账号无法访问此项目，请核对登录账号和项目权限。')
        return
      }
      remember(linked.projectId)
      setProject(linked.projectId)
      // Resolve the exact remote task even when it is outside the first list page.
      const { kind, projectId, taskId } = linked
      try {
        const obs =
          result.linkedObservation ?? (await observeLink('card', { kind, projectId, workloadId: taskId }))
        if (!valid()) return
        if (
          obs.kind !== kind ||
          obs.workloadId !== taskId ||
          typeof obs.state !== 'string' ||
          (obs.projectId !== undefined && obs.projectId !== projectId)
        )
          throw Error('UPSTREAM_JOB_MISMATCH')
        const source = {
          training: 'list_training_jobs',
          deployment: 'list_deployments',
          evaluation: 'list_evaluations',
        }[kind]
        const label = kind === 'training' ? translate('训练任务') + ' · ' + taskId.slice(0, 8) : undefined
        setVerifiedDirectory(directory)
        setLinkedRow(
          remoteRows(
            source,
            {
              items: [
                {
                  id: taskId,
                  state: obs.state,
                  progress: obs.progress,
                  observedAt: obs.observedAt,
                  finishedAt: obs.finishedAt,
                  resourceReleasedAt: obs.resourceReleasedAt,
                  releasedAt: obs.releasedAt,
                  modelVersionId: obs.modelVersionId,
                  benchmarkVersionId: obs.benchmarkVersionId,
                  benchmarkName: obs.benchmarkName,
                  name: label,
                },
              ],
            },
            projectId,
          )[0],
        )
      } catch {
        if (valid()) rejectLink('任务详情读取失败，请重试。')
      }
    })()
    return () => {
      current = false
    }
  }, [
    directoryReady,
    cardRead,
    directory,
    linked,
    remember,
    selectProject,
    translate,
    read,
    observeLink,
    initialDirectory,
    generation,
  ])
  useEffect(() => {
    const id = epoch.current
    setError('')
    setBlocks({})
    setPaging(undefined)
    if (!ready || !project) return
    let current = true
    const sources = directorySources(area, kind)
    const timers = new Map<string, ReturnType<typeof setTimeout>>(),
      pending = new Set<string>(),
      valid = () => current && sourceScope.active && id === epoch.current && live.current
    const load = async (name: string) => {
      clearTimeout(timers.get(name))
      if (!valid() || pending.has(name)) return
      if (document.hidden || paused.current) {
        timers.set(
          name,
          setTimeout(() => void load(name), 15000),
        )
        return
      }
      pending.add(name)
      setBlocks((old) => ({ ...old, [name]: 'loading' }))
      try {
        const value = await loadSource(name, { projectId: project })
        if (valid()) {
          setRemote((old) => ({
            ...old,
            [name]: refreshDirectory(
              old[name],
              name === 'list_training_jobs' ? retainTrainingResults(old[name], value) : value,
            ),
          }))
          setBlocks((old) => ({ ...old, [name]: 'ready' }))
        }
      } catch {
        if (valid()) {
          setBlocks((old) => ({ ...old, [name]: 'unavailable' }))
          if (name === 'list_project_models')
            setEvaluationOptions((old) => ({ ...old, [name]: 'unavailable' }))
        }
      } finally {
        pending.delete(name)
        if (valid())
          timers.set(
            name,
            setTimeout(() => void load(name), 15000),
          )
      }
    }
    const refreshBlock = (name?: string) => {
      if (!document.hidden && !paused.current)
        for (const source of name ? [name] : sources) if (sources.includes(source)) void load(source)
    }
    const wake = () => refreshBlock()
    listRefresh.current = refreshBlock
    document.addEventListener('visibilitychange', wake)
    wake()
    return () => {
      current = false
      listRefresh.current = () => {}
      for (const timer of timers.values()) clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [project, area, kind, ready, sourceScope, loadSource])
  useEffect(() => {
    if (!selected && !workflow) listRefresh.current()
  }, [selected, workflow])
  const receipt = w.lastResult?.structured
  const retired = new Set(
    (state.refs?.cloud ?? [])
      .filter((r: Row) => r.operation === 'model-release' && r.phase === 'retired' && r.projectId === project)
      .map((r: Row) => r.remoteId),
  )
  const released =
    !w.lastResult?.isError &&
    receipt?.operation === 'model-release' &&
    receipt.phase === 'retired' &&
    receipt.projectId === project &&
    receipt.remoteId === receipt.review?.modelVersionId
      ? receipt.remoteId
      : undefined
  if (released) retired.add(released)
  useEffect(() => {
    if (released && selected === 'remote:' + project + ':model::' + released) setSelected(undefined)
  }, [released, selected, project])
  const baseRows = taskRows(
    state,
    project,
    area,
    linkedRow && linked
      ? [linkedRow]
      : Object.entries(remote).flatMap(([name, value]) => remoteRows(name, value, project)),
    w.importReceipts,
  )
    .filter((r) => r.kind !== 'model' || !retired.has(r.id))
    .filter(
      (r) =>
        kind === 'all' ||
        category(area, r) === kind ||
        (area === 'data' && kind === 'benchmark' && category(area, r) === 'cloud'),
    )
  const trainingJobs =
    area === 'training' && !workflow
      ? baseRows.filter((r) =>
          selected
            ? r.key === selected
            : outputRequests[JSON.stringify([project, r.remoteId])] &&
              (filter !== 'running' || activeStates.has(r.phase ?? '')) &&
              (filter !== 'attention' ||
                ['failed', 'unknown', 'rejected', 'blocked', 'invalid'].includes(r.phase ?? '')) &&
              (!search ||
                `${r.name ?? ''} ${r.remoteId ?? r.id} ${r.datasetName ?? ''}`
                  .toLowerCase()
                  .includes(search.toLowerCase()) ||
                trainingOutputId(r)?.includes(search)),
        )
      : []
  const trainingOutputs = useTrainingOutputs(
    workspaceId,
    project,
    trainingJobs,
    query,
    generation + outputRefresh,
  )
  const origins = new Map(
    [...(state.refs?.training ?? []), ...trainingOutputs]
      .filter((r: Row) => r.projectId === project && trainingOutputId(r) && r.remoteId)
      .map((r: Row) => [r.outputModelId, r.remoteId]),
  )
  const rows = baseRows.map((r) => {
    if (r.kind === 'model' && origins.has(r.id ?? '')) return { ...r, sourceJobId: origins.get(r.id) }
    const output =
      r.kind === 'training' &&
      trainingOutputs.find((o) => o.remoteId === r.remoteId && o.projectId === r.projectId)
    return output && !r.outputModelId
      ? { ...r, outputModelId: output.outputModelId, outputState: output.outputState }
      : r
  })
  const identityState = {
    ...state,
    trainingOutputs: [...trainingOutputs, ...baseRows.filter((r) => r.local && trainingOutputId(r))],
    catalogs: [...catalogs, ...(state.catalogs ?? [])],
  }
  const hidden = rows.filter((r) => r.phase === 'prepared' && folded.includes(r.key ?? ''))
  const linkedLocal =
    linked &&
    linkedRow &&
    rows.find(
      (r) =>
        r.projectId === linked.projectId &&
        r.remoteId === linked.taskId &&
        (r.operation ?? r.kind) === linked.kind,
    )
  const current = linked ? (linkedLocal ?? linkedRow) : rows.find((r) => r.key === selected),
    matching = rows.filter(
      (r) =>
        !hidden.includes(r) &&
        (!search ||
          `${r.name ?? ''} ${r.id} ${r.sourceJobId ?? ''} ${r.datasetId ?? ''} ${r.modelVersionId ?? ''} ${r.benchmarkVersionId ?? ''} ${r.benchmarkName ?? ''} ${r.targetId ?? ''} ${r.format ?? ''} ${r.datasetName ?? ''} ${trainingOutputId(r) ?? ''}`
            .toLowerCase()
            .includes(search.toLowerCase())),
    )
  const benchmarks = cached(identityState, 'list_project_benchmarks', project)?.items
  const services = cached(identityState, 'list_deployments', project)?.items
  const recordName = (r: Row) =>
    r.operation === 'evaluation'
      ? evaluationTitle(
          {
            ...r,
            benchmarkName:
              r.benchmarkName ??
              (r.benchmarkVersionId
                ? benchmarks?.find((b: Row) => b.benchmarkVersionId === r.benchmarkVersionId)?.name
                : undefined),
          },
          t,
        )
      : r.operation === 'deployment' && r.remoteId
        ? deploymentTitle(r, t)
        : r.name && r.name !== r.operation
          ? r.name
          : t(
              r.operation === 'artifact-sign'
                ? '产物签名'
                : r.operation === 'artifact-download'
                  ? '下载模型产物'
                  : r.operation === 'model-import'
                    ? '导入平台基模'
                    : r.operation === 'model-download'
                      ? '从地址下载'
                      : r.operation === 'deployment'
                        ? '模型服务'
                        : r.operation === 'benchmark-archive-retry'
                          ? '重试题集归档'
                          : r.operation === 'freeze-benchmark'
                            ? '云端题集'
                            : r.kind === 'benchmark'
                              ? '本地题集'
                              : r.kind === 'upload'
                                ? category('data', r) === 'benchmark'
                                  ? '评测数据'
                                  : '上传训练数据'
                                : r.kind === 'training'
                                  ? '模型训练'
                                  : r.operation === 'stop-deployment'
                                    ? '停止服务请求'
                                    : '模型资产',
            )
  const matchesFilter = (r: Row, id: string) =>
    id === 'all' ||
    (id === 'running' && activeStates.has(r.phase ?? '')) ||
    (id === 'done' &&
      ['ready', 'succeeded', 'completed', 'deleted', 'released', 'retired'].includes(r.phase ?? '')) ||
    (id === 'attention' && ['failed', 'unknown', 'rejected', 'blocked', 'invalid'].includes(r.phase ?? ''))
  const visible = matching.filter((row) => matchesFilter(row, filter))
  const updated = (row: Row) =>
    row.observedAt ?? row.updatedAt ?? (typeof row.updated_at === 'string' ? row.updated_at : row.createdAt)
  if (sort === 'updated')
    visible.sort((a, b) => (Date.parse(updated(b) ?? '') || 0) - (Date.parse(updated(a) ?? '') || 0))
  if (sort === 'name') {
    const collator = new Intl.Collator(ctx.locale.getSnapshot(), { numeric: true })
    visible.sort((a, b) => collator.compare(recordName(a), recordName(b)))
  }
  const pageScope = JSON.stringify([workspaceId, project, area, kind, filter, search, sort]),
    page = listPage(visible, displayPage.scope === pageScope ? displayPage.index : 1, pageSize)
  useEffect(() => {
    setDisplayPage((old) =>
      old.scope === pageScope && old.index === page.index ? old : { scope: pageScope, index: page.index },
    )
  }, [pageScope, page.index])
  const goToPage = (index: number) => {
    navigation.current++
    setDisplayPage({ scope: pageScope, index })
    tableScroll.current?.scrollTo({ top: 0 })
  }
  const moreSources = directorySources(area, kind).filter(
    (name) => remote[name]?.next_page != null || remote[name]?.nextOffset != null,
  )
  // Scale evidence stays in the UI and is never added to a prepared request.
  const detailAction = (flow: string, args?: Row, scale?: Row) => {
    setScaleInfo(scale)
    void open(flow, args)
  }
  const editingTraining = workflow === 'training' && w.tool === 'posttrain_plan'
  const selectedRecipe = editingTraining ? w.args.recipeId || undefined : undefined
  const recipeRequest = useRef<string | undefined>(undefined)
  const refreshInputs = useLatestEvent(() => {
    void loadEvaluationOptions('read_training_inputs', false, 'training')
  })
  useEffect(() => {
    if (editingTraining && recipeRequest.current !== selectedRecipe) refreshInputs()
  }, [editingTraining, selectedRecipe, refreshInputs])
  const formState = {
    ...identityState,
    workspaceId,
    evaluationOptions,
    scaleInfo,
  }
  async function loadEvaluationOptions(
    name: string,
    append = false,
    flow = workflow,
    force = false,
    load = sharedRead,
    recipeId: string | undefined = selectedRecipe,
  ) {
    if (!project && name !== 'list_base_models') return
    const identity = epoch.current,
      request = (optionRequests.current[name] ?? 0) + 1
    optionRequests.current[name] = request
    const previous =
        name === 'list_base_models'
          ? (catalogRef.current.find(
              (c) =>
                c.query === name &&
                c.args?.availability === (flow === 'training' ? 'prepared' : 'deployable'),
            )?.value as Row | undefined)
          : cached({ catalogs: catalogRef.current }, name, project),
      page = append ? previous?.next_page : 1
    if (page == null) return
    try {
      const args: Row = optionArgs(name, project, flow, page)
      if (name === 'read_training_inputs') {
        recipeRequest.current = recipeId
        if (recipeId) args.recipeId = recipeId
      }
      const result = optionCache.read(optionScope, name, args, () => load(name, args), force || append)
      if (result instanceof Promise) setEvaluationOptions((old) => ({ ...old, [name]: 'loading' }))
      const value = result instanceof Promise ? await result : result
      if (!live.current || identity !== epoch.current || optionRequests.current[name] !== request) return
      setCatalogs((old) => {
        const latest =
            name === 'list_base_models'
              ? (old.find((c) => c.query === name && c.args?.availability === args.availability)?.value as
                  | Row
                  | undefined)
              : cached({ catalogs: old }, name, project),
          items = append ? [...(latest?.items ?? []), ...(value.items ?? [])] : (value.items ?? [])
        return [
          { query: name, args, value: { ...value, items }, observedAt: new Date().toISOString() },
          ...old.filter(
            (c) =>
              c.query !== name ||
              (name === 'list_base_models'
                ? c.args?.availability !== args.availability
                : c.args?.projectId !== project),
          ),
        ]
      })
      setEvaluationOptions((old) => ({ ...old, [name]: 'ready' }))
    } catch (error) {
      if (live.current && identity === epoch.current && optionRequests.current[name] === request)
        setEvaluationOptions((old) => ({
          ...old,
          [name]:
            name === 'list_training_recipes' &&
            error instanceof Error &&
            error.message === 'TRAINING_RECIPE_PENDING'
              ? 'cold'
              : 'unavailable',
        }))
    }
  }
  function dataAction(row: Row) {
    const next = nextDataAction(row, project)
    return next
      ? h(
          'button',
          {
            type: 'button',
            className: 'pt-task-link',
            disabled: w.busy,
            onClick: () => void open(next.flow, next.args),
          },
          t(next.label),
        )
      : null
  }
  function chooseSource(source: string, initial?: Row) {
    if (w.busy || !project) return
    if (workflow && workflows[workflow].file) w.closeFileForm()
    if (source === 'file')
      return void open('upload', {
        projectId: project,
        purpose: 'evaluation',
        inputFormat: 'benchmark-cases-v1',
      })
    if (source === 'library') return void open('benchmark', { inputFormat: 'benchmark-cases-v1' })
    void open(
      'freeze',
      {
        request: {
          operation: 'freeze-benchmark',
          projectId: project,
          ...(source === 'url' ? { sourceFormat: 'benchmark-cases-v1' } : {}),
          ...initial,
        },
      },
      source,
    )
  }
  const [dataSource, setDataSource] = useState<string>()
  async function open(flow: string, initial?: Row, source?: string) {
    if (w.busy) return
    const view = ++navigation.current,
      identity = epoch.current
    setError('')
    if (flow === 'model-release') {
      const request = initial?.request
      if (
        !project ||
        request?.projectId !== project ||
        !request.modelVersionId ||
        !rows.some(
          (r) =>
            r.kind === 'model' &&
            r.projectId === project &&
            r.id === request.modelVersionId &&
            r.phase !== 'retired',
        )
      ) {
        setError('操作暂不可用。')
        return
      }
      const result = await w.retireVersion(project, request.modelVersionId)
      const value = result?.structured ?? result
      if (
        live.current &&
        identity === epoch.current &&
        view === navigation.current &&
        (value?.phase === 'retired' || value?.lastError === 'not_found')
      )
        listRefresh.current('list_project_models')
      return
    }
    const spec = workflows[flow]
    if (!spec) {
      setError('操作暂不可用。')
      return
    }
    if (flow === 'artifact-download' && initial?.request?.artifactId) {
      if (!w.downloadArtifact(initial.request)) setError('操作暂不可用。')
      return
    }
    const remembered = formMemo.current[flow]?.args
    const args =
      initial ??
      (remembered
        ? { ...remembered, ...(flow === 'training' ? { action: 'start' } : {}) }
        : flow === 'training'
          ? { action: 'start', projectId: project }
          : flow === 'benchmark'
            ? { inputFormat: 'benchmark-cases-v1' }
            : flow === 'upload'
              ? { projectId: project, purpose: 'training' }
              : flow === 'trainRequest'
                ? {}
                : {
                    request: {
                      operation: spec.operation,
                      ...(project ? { projectId: project } : {}),
                      ...(flow === 'deployment' ? { ttlSec: 1800 } : {}),
                    },
                  })
    if (spec.operation === 'project-create' && args.request) delete args.request.projectId
    if (spec.tool === 'posttrain_cloud_prepare') args.newAttempt = true
    if (!(await w.start(spec.tool, spec.operation, args))) return
    if (!initial && flow === 'training' && formMemo.current[flow]?.assist && w.assistAvailable)
      await w.configureAssist(true)
    if (!live.current || identity !== epoch.current || navigation.current !== view) return
    setDataSource(source)
    setWorkflow(flow)
    if (flow === 'upload' && args.purpose === 'evaluation')
      return loadEvaluationOptions('list_benchmark_catalog', false, flow)
    if (flow === 'freeze' && source === 'uploaded') {
      const active = () => live.current && view === navigation.current && identity === epoch.current
      const result = await w.invoke(spec.tool, args)
      if (!active()) return
      const ref = preparedBenchmark(result, args.request ?? {})
      if (ref) await w.invoke('posttrain_cloud_execute', ref)
      if (!active()) return
    }
    const sources = [...(prerequisites[flow] ?? [])]
    if (flow === 'training' && args.modelId) {
      const base = catalogRef.current.find(
        (c) => c.query === 'list_base_models' && c.args?.availability === 'prepared',
      )
      if (!base?.value?.items?.some((row) => row.id === args.modelId))
        sources.splice(1, 0, 'list_project_models', 'read_model_quota')
    }
    if (flow === 'evaluation' && args.request?.leaseId) sources.push('list_benchmark_leases')
    const load = formReader(flow, project, sharedRead)
    for (const name of sources) {
      // The shared first-page batch has no recipe parameter.
      const filtered = name === 'read_training_inputs' && flow === 'training' && args.recipeId
      void loadEvaluationOptions(
        name,
        false,
        flow,
        false,
        filtered ? sharedRead : load,
        filtered || undefined,
      )
    }
  }
  function close() {
    navigation.current++
    setDataSource(undefined)
    setCanvasSection(undefined)
    if (workflow && workflows[workflow].file) w.closeFileForm()
    w.cancelPreparation()
    if (workflow && w.tool === workflows[workflow].tool)
      formMemo.current[workflow] = {
        args: JSON.parse(JSON.stringify(w.args)),
        assist:
          workflow === 'training' &&
          w.agentAssist &&
          !w.trainingSubmission?.active &&
          !w.trainingSubmission?.outcome,
      }
    setWorkflow(undefined)
  }
  async function resumeRun(runId: string) {
    setDataSource(undefined)
    const summary = (state.tasks ?? []).find((task: Row) => task.run?.runId === runId)
    if (!summary) return
    const snapshot = unwrap(
        await ctx.profile.services.query('posttrain.console.read', { workspaceId, taskId: summary.id }),
      ),
      task = snapshot?.controls?.selectedTask
    if (task && (await w.loadTask(task)))
      setWorkflow(
        Object.keys(workflows).find(
          (key) =>
            workflows[key].tool === task.tool &&
            (!workflows[key].operation || workflows[key].operation === task.args?.request?.operation),
        ) ?? 'training',
      )
  }
  const requestLabel = (id: string) => {
    if (id === w.selected && w.args.request?.operation === 'model-release')
      return t('退役模型') + ' · ' + String(w.args.request.modelVersionId).slice(0, 8)
    const task = (state.tasks ?? []).find((row: Row) => row.id === id)
    return `${t(task?.title ?? '操作记录')} · ${String(task?.run?.remoteId ?? (w.selected === id ? (w.lastResult?.structured ?? w.lastResult)?.remoteId : null) ?? task?.run?.runId ?? id).slice(0, 8)}`
  }
  const action = (label: string, fn: () => void, primary = false, disabled = false) =>
    h(
      'button',
      {
        type: 'button',
        className: `pt-task-btn${primary ? ' is-primary' : ''}`,
        disabled: disabled || w.busy,
        onClick: fn,
      },
      t(label),
    )
  async function nextPage() {
    if (pageRead.current || w.busy) return
    if (page.index < page.pages) {
      goToPage(page.index + 1)
      return
    }
    if (!moreSources.length) return
    const token = {},
      identity = epoch.current,
      view = navigation.current,
      full = page.items.length === pageSize
    const valid = () => live.current && identity === epoch.current && pageRead.current === token
    pageRead.current = token
    setError('')
    setPaging(moreSources[0])
    try {
      const results = await Promise.allSettled(
        moreSources.map(async (name) => {
          const previous = remote[name],
            next = previous.next_page ?? previous.nextOffset
          if (next == null) return false
          const value = await query(name, {
            projectId: project,
            ...(name === 'list_evaluations' ? { offset: next } : { page: next }),
          })
          if (!valid()) return false
          const following = value.next_page ?? value.nextOffset
          if (following != null && (!Number.isSafeInteger(following) || following <= next))
            throw Error('PAGINATION_INVALID')
          setRemote((old) => ({
            ...old,
            [name]: appendDirectory(
              old[name] ?? previous,
              name === 'list_training_jobs' ? retainTrainingResults(old[name], value) : value,
            ),
          }))
          return true
        }),
      )
      if (!valid()) return
      if (results.some((result) => result.status === 'rejected')) setError('下一页读取失败，请重试。')
      // A short last page is filled first so new rows are not skipped by advancing its offset.
      if (
        full &&
        results.some((result) => result.status === 'fulfilled' && result.value) &&
        view === navigation.current &&
        !paused.current
      )
        goToPage(page.index + 1)
    } finally {
      if (pageRead.current === token) {
        if (valid()) setPaging(undefined)
        pageRead.current = undefined
      }
    }
  }
  const resetPage = useLatestEvent(() => goToPage(1))
  useEffect(() => {
    if (
      !['training', 'trainRequest'].includes(workflow ?? '') ||
      w.trainingSubmission?.outcome !== 'accepted'
    )
      return
    delete formMemo.current.training
    delete formMemo.current.trainRequest
    setWorkflow(undefined)
    const launched = canvasMode ? w.trainingSubmission.runId : undefined
    setCanvasList(canvasMode)
    setSelected(launched ? 'local:training::' + launched : undefined)
    resetPage()
    setFilter('all')
    setSearch('')
    setGeneration((n) => n + 1)
  }, [workflow, w.trainingSubmission?.outcome, w.trainingSubmission?.runId, resetPage, canvasMode])
  // A native approval may outlive the mounted form. Only follow its own project row
  // from an idle canvas, never replace an open task or a new draft.
  const followed = useRef<typeof w.recoveredTraining>()
  useEffect(() => {
    const receipt = w.recoveredTraining
    if (!receipt || followed.current === receipt) return
    if (!canvasMode || area !== 'training' || selected || workflow || formMemo.current.training) {
      followed.current = receipt
      return
    }
    const runId = receipt.runId ?? state.tasks?.find((item: Row) => item.id === receipt.taskId)?.run?.runId
    const row = baseRows.find(
      (item) =>
        item.kind === 'training' &&
        item.projectId === project &&
        ((runId && item.runId === runId) || (receipt.remoteId && item.remoteId === receipt.remoteId)),
    )
    if (!row) return
    followed.current = receipt
    setCanvasList(true)
    setSelected(row.key)
  }, [area, canvasMode, selected, workflow, project, baseRows, state.tasks, w.recoveredTraining])
  const requestOutput = (r: Row) => {
    setOutputRequests((old) => ({ ...old, [JSON.stringify([project, r.remoteId])]: true }))
    setOutputRefresh((n) => n + 1)
  }
  const blockLabels: Record<string, string> = {
    list_training_jobs: '训练任务',
    list_datasets: '训练数据',
    list_project_benchmarks: '评测题集',
    list_project_models: '模型版本',
    list_deployments: '推理服务',
    list_model_imports: '导入与下载',
    list_evaluations: '评测任务',
  }
  const activeDestination = area === 'training' && canvasMode ? 'canvas' : area
  const nav = (destination: Area | 'canvas') => {
    const next = destination === 'canvas' ? 'training' : destination
    setCanvasMode(destination === 'canvas')
    setCanvasList(false)
    setCanvasSection(undefined)
    goToPage(1)
    if (workflow && workflows[workflow].file) w.closeFileForm()
    w.cancelPreparation()
    if (workflow && w.tool === workflows[workflow].tool)
      formMemo.current[workflow] = {
        args: JSON.parse(JSON.stringify(w.args)),
        assist:
          workflow === 'training' &&
          w.agentAssist &&
          !w.trainingSubmission?.active &&
          !w.trainingSubmission?.outcome,
      }
    if (next !== area) {
      w.clearNotice()
      epoch.current++
      setRemote({})
    }
    setWorkflow(undefined)
    setArea(next)
    setSelected(undefined)
    setKind('all')
    setFilter('all')
    setSearch('')
  }
  const chooseProject = (nextProject: string) => {
    if (nextProject === activeProject.current) return
    if (workflow) close()
    if (activeProject.current) w.clearNotice()
    setPreviewKey(undefined)
    rememberProject(nextProject)
    goToPage(1)
    epoch.current++
    optionCache.clear()
    setProject(nextProject)
    setFolded([])
    setSelected(undefined)
    setRemote({})
    setCatalogs([])
    setEvaluationOptions({})
    formMemo.current = {}
    setCanvasList(false)
    setCanvasSection(undefined)
    setWorkflow(undefined)
  }
  const returnToCanvas = () => {
    if (workflow) close()
    navigation.current++
    setSelected(undefined)
    setCanvasList(false)
    setCanvasSection(undefined)
  }
  const editNode = (section: number) => {
    if (w.busy || w.trainingSubmission?.active) return
    setCanvasSection(section)
    if (workflow === 'training') {
      w.form.current?.scrollTo(0, 0)
      return
    }
    void open('training')
  }
  const firstDirectory = directoryBusy && !projects.length
  const projectPicker = h(
    'label',
    null,
    t('所属项目'),
    h(
      PendingSelect,
      { pending: directoryBusy },
      h(
        'select',
        {
          'aria-label': t('所属项目'),
          value: project,
          disabled: w.busy || firstDirectory,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
            chooseProject(e.target.value),
        },
        h('option', { value: '' }, t(firstDirectory ? '正在同步项目…' : '请选择')),
        ...projects.map((p) => h('option', { key: p.projectId, value: p.projectId }, p.name)),
      ),
    ),
  )
  const showTrainingMetrics = area === 'training' && page.items.some(hasTrainingMetrics)
  const openDetail = (row: Row) => {
    navigation.current++
    setSelected(row.key)
  }
  const refreshProjectList = () => {
    goToPage(1)
    setRemote((old) =>
      Object.fromEntries(Object.entries(old).map(([name, value]) => [name, { ...value, expanded: false }])),
    )
    setGeneration((n) => n + 1)
    refresh()
    w.recover()
  }
  const docked =
    canvasMode &&
    area === 'training' &&
    (current ? current.kind === 'training' : !canvasList && linked === undefined) &&
    workflow !== 'artifact-download' &&
    workflow !== 'artifact-sign'
  const operation =
    workflow === 'artifact-download' || workflow === 'artifact-sign'
      ? h(ArtifactDialog, { w, state: formState, query, t, onClose: close })
      : workflow
        ? h(OperationForm, {
            key: ['freeze', 'upload', 'benchmark'].includes(workflow) ? w.selected : undefined,
            ctx,
            w,
            state: formState,
            canvas: docked
              ? {
                  section: current ? undefined : canvasSection,
                  select: editNode,
                }
              : undefined,
            workflow,
            dataSource,
            onSource: chooseSource,
            onOptions: (name: string, append = false, ensure = false) =>
              void loadEvaluationOptions(name, append, workflow, !ensure),
            onClose: close,
            onViewRun: (id: string) => {
              const found = requestedRun(state, project, id)
              if (found) {
                goToPage(1)
                setWorkflow(undefined)
                setArea(found.area)
                if (found.area !== 'training') setCanvasMode(false)
                setCanvasList(true)
                setRemote({})
                setKind('all')
                setFilter('all')
                setSearch('')
                setSelected(found.row.key)
              } else {
                refresh()
                setError('请求详情正在同步，请稍后重试。')
              }
            },
          })
        : null
  const closeLabel = t('关闭提示')
  const pending = w.pending.filter(
    (p) => !((w.trainingSubmission?.active || w.nativeApproval) && p.taskId === w.selected),
  )
  return h(
    'div',
    { className: 'pt-task-center' },
    h(
      'div',
      { className: 'pt-notice-anchor' },
      h(
        'div',
        { className: 'pt-notice-stack' },
        w.connectionFailed
          ? h(
              Notice,
              { closeLabel, warning: true, reopenLabel: t('重试连接') },
              h(
                'span',
                null,
                t('与后训练服务的连接暂时中断，正在自动重连。当前配置已保留，恢复前暂停提交。'),
              ),
              action('重试连接', w.reconnect),
            )
          : null,
        w.downloads.length
          ? h(
              'div',
              { className: 'pt-download-notices' },
              ...w.downloads.map((item) =>
                h(
                  'div',
                  { key: item.id, className: 'pt-download-state', role: 'status' },
                  h(
                    'div',
                    null,
                    h('strong', null, t(item.sent ? '已向浏览器发起下载' : '下载链接已就绪')),
                    h('div', null, item.file),
                  ),
                  h(
                    'a',
                    {
                      className: 'pt-task-link',
                      href: item.url,
                      download: true,
                      rel: 'noopener noreferrer',
                      onClick: (event: React.MouseEvent<HTMLElement>) => {
                        if (Date.now() >= item.expires) {
                          event.preventDefault()
                          w.dismissDownload(item.id)
                        }
                      },
                    },
                    t('手动下载'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'pt-task-icon',
                      'aria-label': t('关闭'),
                      onClick: () => w.dismissDownload(item.id),
                    },
                    h(Icon, { name: 'x', size: 16 }),
                  ),
                ),
              ),
            )
          : null,
        (!workflow || w.nativeApproval) &&
          w.message &&
          !w.trainingSubmission?.active &&
          !pending.some((p) => p.taskId === w.messageTaskId)
          ? w.busy &&
            !w.nativeApproval &&
            !w.connectionFailed &&
            w.args.request?.operation === 'artifact-download'
            ? h(Loading, { t, shape: 'transfer', label: w.message })
            : h(
                Notice,
                {
                  key: JSON.stringify([w.messageTaskId, w.message]),
                  warning:
                    receipt?.operation === 'model-release' &&
                    ['rejected', 'failed', 'unknown'].includes(receipt.phase ?? ''),
                  closeLabel,
                  transient: !w.assistSession && !w.busy && !w.connectionFailed,
                },
                w.messageTaskId ? h('strong', null, requestLabel(w.messageTaskId), '：') : null,
                h('span', null, w.message),
                w.assistSession
                  ? h(
                      'a',
                      { className: 'pt-task-link', href: conversationHref(w.assistSession) },
                      t('打开跟踪会话'),
                    )
                  : null,
              )
          : null,
        w.trainingSubmission?.active &&
          ['approval', 'submitting', 'handoff'].includes(w.trainingSubmission.phase ?? '')
          ? h(
              Notice,
              { key: w.trainingSubmission.phase, closeLabel },
              h(
                'span',
                { className: 'pt-task-submit-inline' },
                w.trainingSubmission.phase === 'approval' ? null : h(Spinner),
                t(submissionTitles[w.trainingSubmission.phase as SubmissionPhase]),
              ),
            )
          : null,
        h(
          'div',
          { className: 'pt-task-load-status' },
          ...Object.entries(blocks)
            .filter(([, status]) => status === 'unavailable')
            .map(([name]) =>
              h(
                Notice,
                { key: name, closeLabel, warning: true },
                t(blockLabels[name]),
                ' · ',
                t('读取失败；已有数据保留。'),
                action('重试', () => listRefresh.current(name)),
              ),
            ),
        ),
        error ? h(Notice, { key: error, closeLabel, warning: true }, t(error)) : null,
        h(
          'div',
          { className: 'pt-pending-list' },
          ...pending.map((p) =>
            h(
              Notice,
              { key: p.operationId, closeLabel, reopenLabel: t('待核对') + ' · ' + requestLabel(p.taskId) },
              h('strong', null, requestLabel(p.taskId), '：'),
              h(
                'span',
                null,
                (w.messageTaskId === p.taskId && w.message) || t('有一项操作等待审批或结果核对'),
              ),
              action('继续核对原审批', () => void w.resume(p)),
            ),
          ),
        ),
      ),
    ),
    heading(
      area === 'management'
        ? null
        : h(
            'div',
            { className: 'pt-task-project' },
            projectPicker,
            action('刷新数据', refreshProjectList, false, directoryBusy),
          ),
    ),
    h(
      'nav',
      { 'aria-label': t('后训练功能分区'), className: 'pt-task-nav' },
      ...destinations.map((a) =>
        h(
          'button',
          {
            key: a.id,
            type: 'button',
            'data-area': a.id,
            'aria-current': activeDestination === a.id ? 'page' : undefined,
            onClick: () => nav(a.id),
          },
          a.id === 'canvas'
            ? h(
                'svg',
                {
                  width: 18,
                  height: 18,
                  viewBox: '0 0 24 24',
                  fill: 'none',
                  stroke: 'currentColor',
                  strokeWidth: 1.8,
                  strokeLinejoin: 'round',
                  'aria-hidden': true,
                },
                h('path', { d: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM6.5 10v7.5H14M17.5 10v4' }),
              )
            : h(Icon, { name: a.icon, size: 18 }),
          t(a.label),
          activeDestination === a.id ? h('span', { className: 'pt-nav-line', 'aria-hidden': true }) : null,
        ),
      ),
    ),
    h(
      ModuleStage,
      { area, project, detail: !!current || linked !== undefined },
      linked !== undefined && !current
        ? h(
            'section',
            { className: 'pt-task-notice' + (linked && !linkError ? '' : ' is-warning'), role: 'status' },
            linked && !linkError
              ? h(Loading, { shape: 'detail', t, label: t('正在读取任务详情…') })
              : h(
                  'span',
                  null,
                  t(
                    linked === null ? '任务入口无效，请返回列表选择任务。' : linkError || '正在读取任务详情…',
                  ),
                ),
            linkError ? action('重试', () => setGeneration((n) => n + 1)) : null,
            action('返回列表', () => setSelected(undefined)),
          )
        : area === 'compute'
          ? h(ComputePanel, {
              key: workspaceId + '-' + project,
              projectId: project,
              query: sharedRead,
              t,
              generation,
              evaluationName: (row: Row) => {
                const known = state.refs?.cloud?.find(
                  (r: Row) =>
                    row.workloadId &&
                    r.projectId === project &&
                    r.operation === 'evaluation' &&
                    r.remoteId === row.workloadId,
                )
                return recordName({
                  ...row,
                  operation: 'evaluation',
                  benchmarkVersionId: row.benchmarkVersionId ?? known?.benchmarkVersionId,
                  modelVersionId: row.modelVersionId ?? known?.modelVersionId,
                })
              },
              detail: (row: Row, onBack: () => void) =>
                h(TaskDetail, {
                  key: JSON.stringify([workspaceId, project, row.key]),
                  ctx,
                  benchmarks,
                  services,
                  row:
                    row.operation === 'deployment' || row.operation === 'evaluation'
                      ? (taskRows(state, project, row.operation === 'deployment' ? 'models' : 'evaluation', [
                          row,
                        ]).find(
                          (r) =>
                            r.operation === row.operation &&
                            r.remoteId === row.remoteId &&
                            r.projectId === project,
                        ) ?? row)
                      : row,
                  workspaceId,
                  readQuery: sharedRead,
                  theme,
                  t,
                  onBack,
                  onRefresh: () => {
                    refresh()
                    setGeneration((n) => n + 1)
                  },
                  onAction: detailAction,
                  busy: w.busy,
                  recordName,
                  generation,
                }),
            })
          : area === 'management'
            ? h(ProjectManagement, {
                ctx,
                workspaceId,
                projectId: project,
                projects,
                projectPicker,
                directoryBusy,
                chooseProject,
                refreshDirectory: refreshProjectList,
                generation,
                query: sharedRead,
                open,
                t,
                w,
                records: state.refs?.cloud ?? [],
                resume: resumeRun,
              })
            : area === 'experiments'
              ? h(ExperimentPanel, {
                  key: workspaceId + '-' + project,
                  ctx,
                  workspaceId,
                  projectId: project,
                  query,
                  open,
                  t,
                  refs: state.refs ?? {},
                  generation,
                })
              : current
                ? h(TaskDetail, {
                    generation,
                    visual:
                      canvasMode && area === 'training'
                        ? {
                            operation: docked ? operation : null,
                            onNew: returnToCanvas,
                            onEvaluate: () => nav('evaluation'),
                          }
                        : undefined,
                    entry: linked ? linkedView : undefined,
                    onResources: () => nav('compute'),
                    services,
                    benchmarks,
                    key: JSON.stringify([workspaceId, project, current.key]),
                    ctx,
                    row:
                      linked &&
                      current.local &&
                      state.detail?.runId === current.runId &&
                      state.detail?.projectId === linked.projectId &&
                      state.detail?.operation === linked.kind &&
                      state.detail?.remoteId === linked.taskId
                        ? { ...current, localSnapshot: state.detail }
                        : current,
                    retryAssistance: w.retryAssistance,
                    workspaceId,
                    readQuery: async (name: string, args: Row) => {
                      const seeded = cardRead?.take(name, args)
                      if (seeded) {
                        const result = await seeded
                        if (result) return result
                      }
                      return linked &&
                        name === 'read_workload_observation' &&
                        args.projectId === linked.projectId &&
                        args.workloadId === linked.taskId &&
                        args.kind === linked.kind
                        ? observeLink('detail', args)
                        : current.operation === 'deployment' || current.operation === 'evaluation'
                          ? // These reads already share a refresh-scoped request in the detail view.
                            read(name, args)
                          : query(name, args)
                    },
                    theme,
                    t,
                    onBack: () => {
                      if (workflow) close()
                      navigation.current++
                      setSelected(undefined)
                    },
                    onRefresh: () => {
                      if (
                        current.remoteId &&
                        (current.operation === 'evaluation' || current.operation === 'deployment')
                      ) {
                        if (linked) setGeneration((n) => n + 1)
                        return
                      }
                      refresh()
                      setGeneration((n) => n + 1)
                    },
                    onResume: async () => {
                      setDataSource(undefined)
                      const summary = (state.tasks ?? []).find(
                        (task: Row) => task.run?.runId === current.runId,
                      )
                      const snapshot = summary
                        ? unwrap(
                            await ctx.profile.services.query('posttrain.console.read', {
                              workspaceId,
                              taskId: summary.id,
                            }),
                          )
                        : null
                      const task = snapshot?.controls?.selectedTask
                      if (task && (await w.loadTask(task)))
                        setWorkflow(
                          task.tool === 'posttrain_training_prepare'
                            ? 'trainRequest'
                            : (Object.keys(workflows).find(
                                (key) =>
                                  workflows[key].tool === task.tool &&
                                  (!workflows[key].operation ||
                                    workflows[key].operation === task.args?.request?.operation),
                              ) ?? 'training'),
                        )
                    },
                    onAction: detailAction,
                    onRecordAction: (name: string, input: Row) =>
                      current.runId && void w.recordAction(name, input, current.runId),
                    busy: w.busy || checkingAccess,
                    checkingAccess,
                    recordName,
                  })
                : canvasMode && area === 'training' && !canvasList
                  ? h(TrainingCanvas, {
                      key: JSON.stringify([project, draftRevision]),
                      operation: docked ? operation : null,
                      dark: theme === 'dark',
                      english: ctx.locale.getSnapshot() === 'en',
                      t,
                      draft: {
                        state: formState,
                        args:
                          workflow === 'training' && w.tool === 'posttrain_plan'
                            ? w.args
                            : (formMemo.current.training?.args ?? { projectId: project }),
                        disabled: w.busy || !!w.trainingSubmission?.active || !project || !ready,
                        edit: editNode,
                        list: () => {
                          close()
                          setCanvasList(true)
                        },
                        reset: () => {
                          close()
                          delete formMemo.current.training
                          setDraftRevision((n) => n + 1)
                        },
                      },
                    })
                  : h(
                      'div',
                      { className: 'pt-directory' },
                      area === 'data'
                        ? h(
                            'header',
                            { className: 'pt-task-heading' },
                            h(
                              'div',
                              null,
                              h('h2', null, t('数据与题集')),
                              h('p', null, t('用训练数据微调模型，用独立的题集评测模型效果。')),
                            ),
                            h(
                              'div',
                              { className: 'pt-task-actions' },
                              action(
                                '上传训练数据',
                                () => void open('upload', { projectId: project, purpose: 'training' }),
                                false,
                                !project,
                              ),
                              action('创建评测题集', () => chooseSource('file'), true, !project),
                            ),
                          )
                        : h(
                            'header',
                            { className: 'pt-task-heading' },
                            h(
                              'div',
                              null,
                              h(
                                'h2',
                                null,
                                t(
                                  area === 'training'
                                    ? '训练任务'
                                    : area === 'models'
                                      ? '模型与服务'
                                      : '评测任务',
                                ),
                              ),
                              h('p', null, t('任务与资产按项目管理，点击记录查看详情。')),
                            ),
                            h(
                              'div',
                              { className: 'pt-work-actions' },
                              canvasMode && area === 'training' ? action('训练画布', returnToCanvas) : null,
                              area === 'training'
                                ? h(
                                    'div',
                                    {
                                      className: 'pt-view-switch',
                                      role: 'group',
                                      'aria-label': t('训练任务'),
                                    },
                                    ...['列表视图', '实时监控'].map((label, index) =>
                                      h(
                                        'button',
                                        {
                                          key: label,
                                          type: 'button',
                                          'aria-pressed': monitor === (index === 1),
                                          onClick: () => setMonitor(index === 1),
                                        },
                                        t(label),
                                      ),
                                    ),
                                  )
                                : null,
                              action(
                                area === 'training'
                                  ? '新建训练'
                                  : area === 'models'
                                    ? '部署模型'
                                    : '新建评测',
                                () =>
                                  canvasMode && area === 'training'
                                    ? returnToCanvas()
                                    : void open(
                                        area === 'training'
                                          ? 'training'
                                          : area === 'models'
                                            ? 'deployment'
                                            : 'evaluation',
                                      ),
                                true,
                                !project,
                              ),
                            ),
                          ),
                      h(
                        'div',
                        { className: 'pt-task-subnav' },
                        ...(area === 'data'
                          ? [
                              ['all', '全部数据'],
                              ['training', '训练数据'],
                              ['benchmark', '评测题集'],
                            ]
                          : area === 'models'
                            ? [
                                ['all', '全部'],
                                ['versions', '模型版本'],
                                ['services', '推理服务'],
                                ['imports', '导入与下载'],
                              ]
                            : []
                        ).map(([id, label]) =>
                          h(
                            'button',
                            {
                              key: id,
                              type: 'button',
                              'aria-pressed': kind === id,
                              onClick: () => {
                                goToPage(1)
                                setKind(id)
                              },
                            },
                            t(label),
                          ),
                        ),
                        area === 'models'
                          ? h(
                              'div',
                              { className: 'pt-task-actions' },
                              action('导入平台基模', () => void open('import')),
                              action('从地址下载', () => void open('download')),
                              action('申请评测资源', () => void open('resources')),
                            )
                          : null,
                      ),
                      h(
                        'section',
                        {
                          className: 'pt-task-list',
                          'aria-label': t('任务与资产列表'),
                          'aria-busy': loading || initialReading,
                        },
                        h(
                          'div',
                          { className: 'pt-task-filters' },
                          h(
                            'div',
                            { className: 'pt-task-segments' },
                            ...[
                              ['all', '全部'],
                              ['running', '进行中'],
                              ['done', '已完成或就绪'],
                              ['attention', '需处理'],
                            ].map(([id, label]) =>
                              h(
                                'button',
                                {
                                  key: id,
                                  type: 'button',
                                  'aria-pressed': filter === id,
                                  onClick: () => {
                                    goToPage(1)
                                    setFilter(id)
                                  },
                                },
                                t(label),
                                h(
                                  'small',
                                  { 'aria-hidden': true },
                                  matching.filter((row) => matchesFilter(row, id)).length,
                                ),
                              ),
                            ),
                          ),
                          h(
                            'div',
                            { className: 'pt-list-query' },
                            h('input', {
                              type: 'search',
                              value: search,
                              placeholder: t('搜索已加载记录'),
                              'aria-label': t('搜索任务'),
                              onChange: (
                                e: React.ChangeEvent<
                                  HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
                                >,
                              ) => {
                                goToPage(1)
                                setSearch(e.target.value)
                              },
                            }),
                            h(
                              'select',
                              {
                                'aria-label': t('排序方式'),
                                value: sort,
                                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                                  goToPage(1)
                                  setSort(e.target.value)
                                },
                              },
                              h('option', { value: 'default' }, t('默认排序')),
                              h('option', { value: 'updated' }, t('最近更新')),
                              h('option', { value: 'name' }, t('按名称')),
                            ),
                          ),
                        ),
                        hidden.length
                          ? h(
                              'div',
                              { className: 'pt-observation-note' },
                              t('已收起 {count} 项待确认记录，未取消操作。', { count: hidden.length }),
                              action('全部展开', () => setFolded([])),
                            )
                          : null,
                        initialReading && visible.length
                          ? h(Loading, { t, label: t('正在同步目录…') })
                          : null,
                        area === 'training' && monitor && page.items.length
                          ? h(TrainingSplit, {
                              key: JSON.stringify([workspaceId, w.loginEpoch, project]),
                              ctx,
                              workspaceId,
                              generation,
                              readQuery: query,
                              t,
                              rows: page.items,
                              recordName,
                              previewKey,
                              select: setPreviewKey,
                              openDetail,
                            })
                          : visible.length || initialReading
                            ? h(
                                'div',
                                {
                                  className: 'pt-task-table-scroll',
                                  ref: tableScroll,
                                  tabIndex: 0,
                                  role: 'region',
                                  'aria-label': t('任务表格'),
                                },
                                h(
                                  'table',
                                  null,
                                  h(
                                    'thead',
                                    null,
                                    h(
                                      'tr',
                                      null,
                                      ...[
                                        '名称',
                                        '状态',
                                        area === 'training'
                                          ? '训练数据与输出版本'
                                          : area === 'data'
                                            ? '用途、规模与评分'
                                            : area === 'models'
                                              ? '版本与来源'
                                              : '题集与结果',
                                        ...(showTrainingMetrics ? ['训练进度', '训练损失'] : []),
                                        '更新时间',
                                        '操作',
                                      ].map((k) => h('th', { key: k, scope: 'col' }, t(k))),
                                    ),
                                  ),
                                  h(
                                    'tbody',
                                    null,
                                    !visible.length
                                      ? h(Loading, { shape: 'table', rows: 4, t, label: t('正在同步目录…') })
                                      : null,
                                    ...page.items.map((r) =>
                                      h(
                                        'tr',
                                        { key: r.key, 'data-training-output-id': trainingOutputId(r) },
                                        h(
                                          'td',
                                          null,
                                          h(
                                            'button',
                                            {
                                              type: 'button',
                                              className: 'pt-task-name',
                                              onClick: () => openDetail(r),
                                            },
                                            recordName(r),
                                          ),
                                          h(
                                            'small',
                                            { title: r.remoteId ?? r.id },
                                            r.kind === 'training' ||
                                              ['evaluation', 'deployment'].includes(r.operation ?? '')
                                              ? t(
                                                  r.local && !r.remoteId
                                                    ? '本地请求 · {id}'
                                                    : '任务 ID · {id}',
                                                  {
                                                    id: String(r.remoteId ?? r.id).slice(0, 8),
                                                  },
                                                )
                                              : (r.datasetName ?? r.format ?? r.remoteId ?? r.id),
                                          ),
                                        ),
                                        h(
                                          'td',
                                          null,
                                          h(
                                            'span',
                                            { className: `pt-task-status is-${r.phase}` },
                                            t(statusLabel(r.phase ?? 'unknown')),
                                          ),
                                        ),
                                        h(
                                          'td',
                                          null,
                                          r.kind === 'training'
                                            ? h(
                                                'div',
                                                { className: 'pt-training-output' },
                                                h('span', null, r.datasetName ?? '—'),
                                                trainingOutputId(r)
                                                  ? h(
                                                      'details',
                                                      null,
                                                      h(
                                                        'summary',
                                                        null,
                                                        t('输出版本'),
                                                        ' · ',
                                                        h(
                                                          'code',
                                                          null,
                                                          modelShortId(
                                                            trainingOutputId(r) ?? '',
                                                            identityState,
                                                            project,
                                                          ),
                                                        ),
                                                      ),
                                                      h(
                                                        'code',
                                                        { className: 'pt-full-output-id' },
                                                        trainingOutputId(r),
                                                      ),
                                                    )
                                                  : h(
                                                      'div',
                                                      null,
                                                      r.outputState === 'loading'
                                                        ? h(Loading, { t, label: t('正在读取输出版本…') })
                                                        : h(
                                                            'small',
                                                            null,
                                                            t(
                                                              r.outputState === 'unavailable'
                                                                ? '输出版本读取失败，可刷新重试'
                                                                : '尚未取得输出版本',
                                                            ),
                                                          ),
                                                      ['succeeded', 'completed'].includes(r.phase ?? '')
                                                        ? h(
                                                            'button',
                                                            {
                                                              type: 'button',
                                                              className: 'pt-task-link',
                                                              disabled: r.outputState === 'loading',
                                                              onClick: () => requestOutput(r),
                                                            },
                                                            t('读取输出版本'),
                                                          )
                                                        : null,
                                                    ),
                                              )
                                            : rowSummary(r, t),
                                          area === 'data' && typeof r.scorer === 'string'
                                            ? h('small', null, scorerLabel(r.scorer, t))
                                            : null,
                                        ),
                                        showTrainingMetrics ? h(TrainingTableMetrics, { row: r }) : null,
                                        h(
                                          'td',
                                          null,
                                          updated(r)
                                            ? new Date(updated(r) ?? '').toLocaleString(
                                                ctx.locale.getSnapshot(),
                                              )
                                            : '—',
                                        ),
                                        h(
                                          'td',
                                          null,
                                          area === 'data' ? dataAction(r) : null,
                                          area === 'training' && r.remoteId
                                            ? h(
                                                'button',
                                                {
                                                  type: 'button',
                                                  className: 'pt-task-link',
                                                  onClick: () => {
                                                    setPreviewKey(r.key)
                                                    setMonitor(true)
                                                  },
                                                },
                                                t('查看监控'),
                                              )
                                            : null,
                                          h(
                                            'button',
                                            {
                                              type: 'button',
                                              className: 'pt-task-link',
                                              onClick: () => openDetail(r),
                                            },
                                            t('查看详情'),
                                          ),
                                          r.kind === 'model' && r.phase !== 'retired'
                                            ? h(
                                                'button',
                                                {
                                                  type: 'button',
                                                  className: 'pt-task-link',
                                                  disabled: w.busy,
                                                  onClick: () =>
                                                    detailAction('model-release', {
                                                      request: {
                                                        operation: 'model-release',
                                                        projectId: r.projectId,
                                                        modelVersionId: r.id,
                                                      },
                                                    }),
                                                },
                                                t('退役版本'),
                                              )
                                            : null,
                                          r.phase === 'prepared' &&
                                            ['data', 'models', 'evaluation'].includes(area)
                                            ? h(
                                                'button',
                                                {
                                                  type: 'button',
                                                  className: 'pt-task-link',
                                                  onClick: () => setFolded((old) => [...old, r.key ?? '']),
                                                },
                                                t('暂时收起'),
                                              )
                                            : null,
                                          trainingOutputId(r)
                                            ? h(
                                                'button',
                                                {
                                                  type: 'button',
                                                  className: 'pt-task-link',
                                                  disabled: w.busy,
                                                  onClick: () =>
                                                    void open('deployment', {
                                                      request: {
                                                        operation: 'deployment',
                                                        projectId: project,
                                                        modelVersionId: trainingOutputId(r),
                                                        ttlSec: 1800,
                                                      },
                                                    }),
                                                },
                                                t('部署此版本'),
                                              )
                                            : null,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              )
                            : Object.values(blocks).includes('unavailable') && !rows.length
                              ? null
                              : h(
                                  'div',
                                  { className: 'pt-task-empty', role: 'status' },
                                  h(Icon, {
                                    name: required(
                                      areas.find((a) => a.id === area),
                                      'MISSING_RECORD',
                                    ).icon,
                                    size: 48,
                                  }),
                                  h('h3', null, t(project ? '还没有匹配的任务或资产' : '选择项目以查看任务')),
                                  h('p', null, t('新建操作与已有任务分别管理，普通输入不会自动保存。')),
                                ),
                        initialReading && !visible.length
                          ? null
                          : h(TaskPagination, {
                              page,
                              count: visible.length,
                              loaded: rows.length,
                              size: pageSize,
                              hasMore: moreSources.length > 0,
                              loading: !!paging,
                              onNext: () => void nextPage(),
                              onPage: goToPage,
                              onSize: (size: number) => {
                                if ([10, 20, 50].includes(size)) {
                                  setPageSize(size)
                                  goToPage(1)
                                }
                              },
                              t,
                            }),
                      ),
                    ),
    ),
    docked ? null : operation,
  )
}
