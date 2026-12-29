import { thinkingConflictHint } from './operation-feedback.js'
import { useLatestEvent } from './effect-scope.js'
import { queueFull } from './queue.js'
import { PoolForecast } from './queue-forecast.js'
import { TrainingEstimate } from './training-estimate.js'
import { Notice } from './notice.js'
import { Loading, Spinner } from './loading.js'
import { evaluationOptions } from './evaluation-options.js'
import { sourceQuery } from './directory-sources.js'
import { sampleMessage } from '../contracts/file-check.js'
import { validRepository } from '../contracts/model-url.js'
import { PlacementSelector } from './placement-selector.js'
import { TrainingModelPicker } from './training-model-picker.js'
import { SubmissionProgress, submissionTitles } from './training-submission.js'
import { ModelSelection } from './model-selection.js'
import { Fragment, createElement as h, useEffect, useRef, useState } from 'react'
import { Icon } from '@agnes/web-ui'
import type { ClientContext } from '@agnes/web-client'
import {
  BenchmarkFormat,
  useBenchmarkCheck,
  SourcePicker,
  ScoringNote,
  scorerLabel,
  benchmarkFields,
  benchmarkHint,
} from './data-workflow.js'
import { conversationHref } from './assist.js'
import { capacityItems } from './compute-pools.js'
import { Info } from './compute-shared.js'
import { Field } from './visual.js'
import { RecipeSelector } from './recipe-selector.js'
import {
  recipeDefaults,
  selectTrainingRecipe,
  changeTrainingAxis,
  selectExecutionRecipe,
  trainingOptionKeys,
} from './training-recipe.js'
import {
  workflows,
  businessSchema,
  assetOptions,
  cached,
  trainingInputs,
  trainingSelection,
  changeReference,
  type Row,
} from './visual-model.js'
import { ChatNotice, Facts, ReceiptReveal } from './facts.js'
import { trainingReview } from './operation-feedback.js'
import { useCopy } from './locale.js'

function LocalPreview({ file, t }: { file: File; t: import('./messages.js').Copy }) {
  const [preview, setPreview] = useState<{ file: File; text: string }>()
  return h(
    'details',
    {
      onToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => {
        if (event.currentTarget.open)
          void file
            .slice(0, 2048)
            .text()
            .then((text) => setPreview({ file, text: text.slice(0, 600) }))
            .catch(() => setPreview({ file, text: t('无法预览此文件。') }))
      },
    },
    h('summary', null, t('预览文件开头（仅本机）'), ' · ', file.size, ' B'),
    h('pre', { className: 'pt-local-preview' }, preview?.file === file ? preview.text : '…'),
  )
}

export function OperationForm({
  canvas,
  ctx,
  w,
  state,
  workflow,
  onClose,
  onViewRun,
  onOptions,
  dataSource,
  onSource,
}: {
  canvas?: { section?: number; select: (section: number) => void }
  dataSource?: string
  onSource?(source: string, initial?: Row): void
  ctx: ClientContext
  w: ReturnType<typeof import('./visual-controller.js').useVisualWorkspace>
  state: Row
  workflow: string
  onClose(): void
  onViewRun?(runId: string): void
  onOptions?(query: string, append?: boolean, ensure?: boolean): void
}) {
  const t = useCopy(ctx),
    dialog = useRef<HTMLDialogElement>(null),
    spec = workflows[workflow],
    payload = w.tool === 'posttrain_cloud_prepare' ? (w.args.request ?? {}) : w.args,
    schema = businessSchema(w.catalog, w.tool, w.args)
  const trainingFlow =
    ['posttrain_plan', 'posttrain_training_prepare'].includes(w.tool) &&
    ['training', 'trainRequest'].includes(workflow)
  const section = canvas?.section
  const docked = !!canvas
  const canvasEdit = section !== undefined && workflow === 'training' && w.tool === 'posttrain_plan'
  const compact = canvasEdit && section !== 4
  const yieldsToApproval =
    trainingFlow &&
    (w.trainingSubmission?.outcome === 'accepted' ||
      (w.trainingSubmission?.active &&
        ['approval', 'submitting', 'handoff'].includes(w.trainingSubmission.phase ?? '')))
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (w.nativeApproval || yieldsToApproval) {
      el.close()
      return
    }
    if (!el.open) {
      if (docked) el.show()
      else el.showModal()
    }
    return () => el.close()
  }, [w.nativeApproval, yieldsToApproval, docked])
  const [chatMode, setChatMode] = useState(payload.messages ? 'messages' : 'prompt')
  const evaluationFile = workflow === 'upload' && payload.purpose === 'evaluation'
  const [pendingUpload, setPendingUpload] = useState<Row>()
  const [settings, setSettings] = useState<Row>({})
  const defaultName = String(w.pickedFile?.name || payload.path?.split(/[\\/]/).pop() || '')
    .replace(/\.jsonl?$/i, '')
    .slice(0, 128)
  const draft = { name: defaultName, ...settings }
  const draftField = (name: string) => evaluationFile && benchmarkFields.includes(name)
  const freezeSchema = evaluationFile
    ? businessSchema(w.catalog, 'posttrain_cloud_prepare', { request: { operation: 'freeze-benchmark' } })
    : schema
  const benchmarkFlow = evaluationFile || workflow === 'benchmark' || workflow === 'freeze'
  const benchmarkSource =
    workflow !== 'freeze'
      ? 'file'
      : dataSource === 'uploaded'
        ? 'dataset'
        : (dataSource ??
          (payload.sourceUrl || payload.sourceFormat
            ? 'url'
            : payload.catalogId
              ? 'catalog'
              : payload.datasetVersionId || payload.datasetRunId
                ? 'dataset'
                : 'local'))
  const projectId = payload.projectId
  const selectedCatalog = payload.catalogId
    ? cached(state, 'list_benchmark_catalog', projectId)?.items?.find(
        (r: Row) => r.catalogId === payload.catalogId,
      )
    : undefined
  const selectedBenchmark = payload.benchmarkVersionId
    ? cached(state, 'list_project_benchmarks', projectId)?.items?.find(
        (r: Row) => r.benchmarkVersionId === payload.benchmarkVersionId,
      )
    : undefined
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const change = (name: string, value: unknown) => {
    if (draftField(name)) {
      setSettings((old) => {
        const next = { ...old }
        if (name === 'name') next.name = String(value ?? '')
        else if (value === undefined) delete next[name]
        else next[name] = value
        return next
      })
      return
    }
    if (workflow === 'training') {
      if (name === 'recipeId') {
        w.change(
          selectTrainingRecipe(
            payload,
            trainingSelection(state, payload).recipes.find((r: Row) => r.recipeId === value),
          ),
        )
        return
      }
      if (name === 'trainingObjective' || name === 'updateMethod') {
        w.change(
          changeTrainingAxis(
            payload,
            trainingSelection(state, payload).recipes,
            name,
            typeof value === 'string' ? value : undefined,
          ),
        )
        return
      }
    }
    const next = changeReference(payload, name, value)
    if (['deploymentRunId', 'deploymentId'].includes(name) && payload[name] !== value) {
      delete next.enableThinking
      delete next.disableThinking
      delete next.preserveThinking
      if (workflow === 'chat' && payload[name]) {
        chatDraft.current = {}
        if (Array.isArray(next.messages)) next.messages = [{ role: 'user', content: '' }]
      }
    }
    if (name === 'enableThinking') {
      delete next.disableThinking
      if ((value ?? selectedService?.defaultThinkingEnabled) !== true) delete next.preserveThinking
    }
    if (
      ['site', 'framework', 'startupProfile', 'resourceProfile'].includes(name) &&
      workflow === 'deployment'
    ) {
      const profiles = cached(state, 'read_serving_profiles', payload.projectId)?.items ?? []
      for (const k of ['site', 'framework', 'startupProfile', 'resourceProfile'])
        if (k !== name && next[k] && !profiles.some((p: Row) => p[name] === value && p[k] === next[k]))
          delete next[k]
    }
    if (name === 'purpose') {
      if (value === 'training') delete next.inputFormat
      else {
        delete next.trainingFormat
        next.inputFormat = 'benchmark-cases-v1'
      }
    }
    if (name === 'benchmarkVersionId' && next.caseLimit && next.caseLimit > 0) {
      const n = cached(state, 'list_project_benchmarks', payload.projectId)?.items?.find(
        (r: Row) => r.benchmarkVersionId === value,
      )?.caseCount
      if (n) next.caseLimit = Math.min(next.caseLimit, n)
    }
    if (value === undefined) delete next[name]
    else next[name] = value
    w.change(w.tool === 'posttrain_cloud_prepare' ? { ...w.args, request: next } : next)
  }
  const {
    scale,
    profilePage,
    preferred,
    selectedProfile,
    capacityReason,
    expires,
    noService,
    evaluationBlocked,
    service,
    serviceId,
    serviceField,
    evaluationFields,
  } = evaluationOptions(workflow, payload, state, w.args, t, ctx.locale.getSnapshot())
  const readService = useLatestEvent(w.readQuery)
  const [capability, setCapability] = useState<Row>()
  const needsCapability =
    !!w.readQuery &&
    ['chat', 'evaluation'].includes(workflow) &&
    !!projectId &&
    !!serviceId &&
    (typeof service?.thinkingControlSupported !== 'boolean' ||
      (service.thinkingControlSupported === true && typeof service.preserveThinkingSupported !== 'boolean'))
  useEffect(() => {
    setCapability(undefined)
    if (!needsCapability) return
    let live = true
    readService('read_deployment', { projectId, deploymentId: serviceId })
      .then((data: Row) => {
        if (live && data.deploymentId === serviceId && (!data.projectId || data.projectId === projectId))
          setCapability({ ...data, projectId })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [needsCapability, projectId, serviceId, readService])
  const selectedService =
    needsCapability && capability?.projectId === projectId && capability?.deploymentId === serviceId
      ? { ...service, ...capability }
      : service
  const thinkingEnabled =
    (payload.enableThinking ??
      (payload.disableThinking ? false : selectedService?.defaultThinkingEnabled)) === true
  const canPreserve = selectedService?.preserveThinkingSupported === true && thinkingEnabled
  const profile = (cached(state, 'read_serving_profiles', payload.projectId)?.items ?? []).find((p: Row) =>
    ['site', 'framework', 'startupProfile', 'resourceProfile'].every(
      (k) => !payload[k] || payload[k] === 'auto' || p[k] === payload[k],
    ),
  )
  const fieldSchema = (name: string) => {
    const base = (draftField(name) ? freezeSchema : schema).properties?.[name] ?? {},
      limits = profile?.startupParameters?.context_length
    if (workflow === 'deployment') {
      if (name === 'contextLength' && limits)
        return { ...base, minimum: limits.minimum, maximum: limits.maximum }
      if (name === 'ttlSec' && profile?.maxTtlSec) return { ...base, maximum: profile.maxTtlSec }
      if (name === 'maxCompletionTokens' && profile?.maxCompletionTokens)
        return { ...base, maximum: Math.min(profile.maxCompletionTokens, payload.contextLength ?? Infinity) }
    }
    const capacity = cached(state, 'read_capacity', payload.projectId)?.available
    if (workflow === 'resources' && capacity && ['cpu', 'memoryGb', 'gpu'].includes(name))
      return { ...base, maximum: (capacity as Record<string, number>)[name] }
    return base
  }
  const [stopMode, setStopMode] = useState(
    payload.stopSequences === null || payload.stopSequences === undefined
      ? 'default'
      : payload.stopSequences.length
        ? 'custom'
        : 'none',
  )
  const chatDraft = useRef<Row>({})
  const field = (name: string) => {
    const values: Row = draftField(name) ? draft : payload
    if (name === 'enableThinking' || name === 'preserveThinking') {
      const preserve = name === 'preserveThinking'
      if (preserve ? !canPreserve : selectedService?.thinkingControlSupported !== true) return null
      const enabled = preserve
        ? selectedService?.defaultPreserveThinking
        : selectedService?.defaultThinkingEnabled
      return h(
        'div',
        { key: name, className: 'pt-studio-field' },
        h('label', { htmlFor: 'pt-field-' + name }, t(preserve ? '保留历史思考' : '深度思考')),
        h(
          'select',
          {
            id: 'pt-field-' + name,
            disabled: w.busy,
            value: String(values[name] ?? (!preserve && values.disableThinking ? 'false' : '')),
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
              change(name, event.target.value === '' ? undefined : event.target.value === 'true'),
          },
          h(
            'option',
            { value: '' },
            t(
              enabled === true
                ? '跟随模型（默认开启）'
                : enabled === false
                  ? '跟随模型（默认关闭）'
                  : '跟随模型',
            ),
          ),
          h('option', { value: 'false' }, t(preserve ? '关闭保留' : '关闭深度思考')),
          h('option', { value: 'true' }, t(preserve ? '开启保留' : '开启深度思考')),
        ),
      )
    }
    if (name === 'messages' && workflow === 'chat') {
      const turns: Row[] = Array.isArray(payload.messages) ? payload.messages : []
      const update = (index: number, patch: Row) =>
        change(
          'messages',
          turns.map((v, i) => {
            if (i !== index) return v
            const next = { ...v, ...patch }
            if (next.role !== 'assistant' || !next.reasoning_content) delete next.reasoning_content
            return next
          }),
        )
      return h(
        'section',
        { key: name, className: 'pt-task-form-section' },
        ...turns.map((turn, i) =>
          h(
            'div',
            { key: i, className: 'pt-studio-field' },
            h(
              'label',
              null,
              t('第 {n} 条消息', { n: i + 1 }),
              h(
                'select',
                {
                  disabled: w.busy,
                  value: turn.role,
                  onChange: (
                    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                  ) => update(i, { role: e.target.value }),
                },
                ...[
                  ['user', '用户'],
                  ['assistant', '助手'],
                  ['system', '系统'],
                ].map(([role, label]) => h('option', { key: role, value: role }, t(label))),
              ),
            ),
            h('textarea', {
              'aria-label': t('消息内容 {n}', { n: i + 1 }),
              disabled: w.busy,
              rows: 2,
              maxLength: 16000,
              value: turn.content,
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
                update(i, { content: e.target.value }),
            }),
            turn.role === 'assistant'
              ? h(
                  'details',
                  null,
                  h('summary', null, t('思考过程')),
                  h('textarea', {
                    'aria-label': t('助手思考内容 {n}', { n: i + 1 }),
                    disabled: w.busy,
                    rows: 3,
                    maxLength: 32000,
                    value: turn.reasoning_content ?? '',
                    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      update(i, { reasoning_content: e.target.value }),
                  }),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'pt-task-link',
                disabled: w.busy || turns.length === 1,
                onClick: () =>
                  change(
                    name,
                    turns.filter((_, j) => j !== i),
                  ),
              },
              t('移除消息'),
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'pt-task-link',
            disabled: w.busy || turns.length >= 32,
            onClick: () =>
              change(name, [
                ...turns,
                { role: turns.at(-1)?.role === 'user' ? 'assistant' : 'user', content: '' },
              ]),
          },
          t('添加消息'),
        ),
      )
    }
    if (name === 'stopSequences')
      return h(
        'div',
        { key: name, className: 'pt-studio-field' },
        h(
          'label',
          null,
          t('停止条件'),
          h(
            'select',
            {
              'aria-label': t('停止条件模式'),
              value: stopMode,
              disabled: w.busy,
              onChange: (
                e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
              ) => {
                setStopMode(e.target.value)
                change(
                  'stopSequences',
                  e.target.value === 'none'
                    ? []
                    : e.target.value === 'default'
                      ? workflow === 'benchmark-default'
                        ? null
                        : undefined
                      : undefined,
                )
              },
            },
            h('option', { value: 'default' }, t('使用平台默认')),
            h('option', { value: 'none' }, t('不使用自定义停止词')),
            h('option', { value: 'custom' }, t('自定义停止词')),
          ),
        ),
        stopMode === 'custom'
          ? h(Field, {
              t,
              name,
              value: values[name],
              schema: fieldSchema(name),
              state,
              args: w.args,
              disabled: w.busy,
              onChange: (v: unknown) => change(name, v),
            })
          : null,
      )
    if (name === 'modelId' && workflow === 'training')
      return h(TrainingModelPicker, {
        key: name,
        state,
        args: payload,
        busy: w.busy,
        onChange: (value: string | undefined) => change(name, value),
        onOptions,
        t,
      })
    const query =
        name === 'resourceProfile' && workflow === 'deployment' ? 'read_serving_profiles' : sourceQuery(name),
      directoryStatus = query ? state.evaluationOptions?.[query] : undefined,
      verifying =
        name === 'datasetId' &&
        workflow === 'training' &&
        state.evaluationOptions?.read_training_inputs === 'loading',
      status = verifying ? 'loading' : directoryStatus,
      source = query ? cached(state, query, payload.projectId) : undefined
    if (
      (['member-role', 'member-remove'].includes(workflow) && name === 'subject') ||
      (workflow === 'invitation-answer' && name === 'accept')
    ) {
      return h(
        'div',
        { key: name, className: 'pm-target' },
        h('strong', null, t(name === 'subject' ? '成员身份摘要' : '处理邀请')),
        h('code', null, name === 'accept' ? t(payload.accept ? '接受邀请' : '拒绝邀请') : payload[name]),
      )
    }
    return h(
      'div',
      { key: name },
      h(Field, {
        t,
        name,
        loading: status === 'loading',
        required: workflow === 'training' && ['goal', 'successCriteria'].includes(name),
        labelOverride: name === 'name' && workflow === 'project-create' ? t('项目名称') : undefined,
        value: values[name],
        defaultLabel:
          name === 'resourceProfile' && workflow === 'evaluation' && preferred
            ? t('默认规格') + ' · ' + preferred
            : undefined,
        schema: fieldSchema(name),
        state,
        args: w.args,
        disabled:
          w.busy ||
          status === 'unavailable' ||
          (status === 'loading' && !(name === 'modelVersionId' && workflow === 'deployment')),
        emptyLabel: !query
          ? undefined
          : status === 'loading'
            ? '正在读取项目资源…'
            : status === 'unavailable'
              ? '读取失败，请重试'
              : name === 'leaseId' && status === 'ready'
                ? '暂无可用租约，可留空'
                : name === 'deploymentId'
                  ? '当前项目尚无模型服务'
                  : name === 'benchmarkVersionId'
                    ? '当前页没有已冻结的评测题集'
                    : name === 'datasetId'
                      ? '当前页没有训练数据集'
                      : name === 'datasetVersionId'
                        ? '当前页没有已就绪的评测数据'
                        : name === 'modelId' || name === 'modelVersionId'
                          ? '当前项目尚无可用模型'
                          : '暂无可选项，请刷新或先准备资产',
        onChange: (value: unknown) => change(name, value),
      }),
      name === 'datasetId'
        ? h(
            'small',
            { role: 'status' },
            t(verifying ? '正在核验训练资格…' : '仅显示训练数据集。不可选的数据集已标注原因。'),
          )
        : null,
      name === 'modelVersionId' && workflow === 'deployment'
        ? h(ModelSelection, {
            state,
            loading: status === 'loading' || (!source && !status),
            projectId: payload.projectId,
            modelVersionId: payload.modelVersionId,
            t,
          })
        : null,
      query
        ? h(
            'div',
            { className: 'pt-task-actions' },
            status === 'loading' || ((workflow === 'freeze' || evaluationFile) && status === 'ready')
              ? null
              : h(
                  'span',
                  { role: 'status' },
                  t(
                    status === 'unavailable'
                      ? '资源读取失败，请重试。'
                      : name === 'deploymentId'
                        ? workflow === 'stop'
                          ? '可停止排队中、启动中或已就绪的服务。'
                          : '仅可使用已就绪且未到期的模型服务。'
                        : name === 'benchmarkVersionId'
                          ? '选择已冻结的云端题集版本。'
                          : '选项来自当前授权目录。',
                  ),
                ),
            h(
              'button',
              {
                type: 'button',
                className: 'pt-task-link',
                disabled: w.busy || status === 'loading',
                onClick: () => {
                  if (name === 'datasetId') onOptions?.('read_training_inputs')
                  onOptions?.(query)
                },
              },
              t(
                name === 'scorer'
                  ? '刷新评分器'
                  : name === 'deploymentId'
                    ? '刷新模型服务'
                    : name === 'benchmarkVersionId'
                      ? '刷新评测题集'
                      : '刷新选项',
              ),
            ),
            source?.next_page != null
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'pt-task-link',
                    disabled: w.busy || status === 'loading',
                    onClick: () => onOptions?.(query, true),
                  },
                  t(
                    name === 'deploymentId'
                      ? '加载更多服务'
                      : name === 'benchmarkVersionId'
                        ? '加载更多题集'
                        : '加载更多选项',
                  ),
                )
              : null,
          )
        : null,
    )
  }
  const button = (text: string, fn: () => void, primary = false, blocked = false) =>
    h(
      'button',
      {
        type: 'button',
        className: `pt-task-btn${primary ? ' is-primary' : ''}`,
        'aria-busy': primary && w.busy && !w.connectionFailed,
        disabled:
          text === '关闭' &&
          (w.trainingSubmission?.active ||
            (spec.file && !run) ||
            ['deployment', 'evaluation'].includes(workflow))
            ? false
            : w.busy || w.trainingSubmission?.active || blocked,
        onClick: fn,
      },
      primary &&
        w.busy &&
        !w.connectionFailed &&
        !w.nativeApproval &&
        w.trainingSubmission?.phase !== 'approval'
        ? h(Spinner)
        : null,
      t(
        primary && w.busy && !w.connectionFailed
          ? w.trainingSubmission?.active
            ? submissionTitles[w.trainingSubmission.phase as keyof typeof submissionTitles]
            : '正在处理，请稍候…'
          : text,
      ),
    )
  const task = state.selectedTask?.id === w.selected ? state.selectedTask : null,
    run = w.dirty ? null : task?.run
  const benchmarkFile = evaluationFile || workflow === 'benchmark'
  const check = useBenchmarkCheck(benchmarkFile && !run ? w.pickedFile : undefined)
  const issue = check && 'error' in check ? check.error : undefined
  const formatError = typeof issue === 'string' ? issue : issue && sampleMessage(issue, t)
  const fileHint =
    !spec.file || run
      ? ''
      : check && 'pending' in check
        ? '正在校验评测文件…'
        : formatError || (w.pickedFile ? '' : '请先选择本地文件。')
  const managementHint =
    workflow === 'project-create'
      ? !payload.name?.trim() || payload.name.length > 80
        ? '名称需填写 1 至 80 个字符。'
        : ''
      : workflow === 'member-invite' || workflow === 'member-role'
        ? !/^[a-f0-9]{64}$/.test(payload.subject ?? '')
          ? '请填写成员的 64 位小写十六进制身份摘要，不要填写邮箱或 Token。'
          : !payload.role
            ? '请选择项目角色。'
            : ''
        : ''
  const formHint =
    managementHint ||
    (workflow === 'evaluation' &&
    payload.enableThinking === true &&
    selectedBenchmark?.generation?.stopSequences?.includes('\n')
      ? thinkingConflictHint
      : '') ||
    (workflow === 'chat' &&
    Array.isArray(payload.stop) &&
    (payload.stop.length > 4 ||
      new Set(payload.stop).size !== payload.stop.length ||
      payload.stop.some((s: string) => !s || Array.from(s).length > 64))
      ? '最多填写 4 个不同的停止序列，每个 1 至 64 个字符。'
      : '') ||
    (evaluationFile
      ? benchmarkHint(draft, stopMode === 'custom') ||
        (state.evaluationOptions?.list_benchmark_catalog !== 'ready' ||
        !assetOptions('scorer', state, w.args, t).some((o) => o.value === settings.scorer)
          ? '请刷新并选择可用的评分器。'
          : '')
      : workflow === 'freeze'
        ? ![
            payload.localBenchmarkRunId,
            payload.catalogId,
            payload.datasetVersionId,
            payload.datasetRunId,
            payload.cases,
            payload.sourceUrl?.trim(),
          ].some(Boolean)
          ? benchmarkSource === 'local' && !assetOptions('localBenchmarkRunId', state, w.args, t).length
            ? '请先导入本地题集，或切换题集来源。'
            : '请选择题集或填写来源网址。'
          : benchmarkSource === 'url' && !/^https:\/\/[^\s@/?#]+\.[^\s@/?#]+\//i.test(payload.sourceUrl ?? '')
            ? '请输入有效的公共 HTTPS 网址。'
            : !payload.name?.trim()
              ? '请填写题集名称。'
              : !payload.catalogId && !payload.scorer
                ? '请选择评分器。'
                : ''
        : workflow === 'download' && !validRepository(payload.url ?? '')
          ? '请输入 Hugging Face 或 ModelScope 的 HTTPS 模型仓库地址，不含参数。'
          : workflow === 'chat' && !payload[serviceField]
            ? '请选择模型服务。'
            : workflow === 'chat' &&
                (chatMode === 'prompt'
                  ? !payload.prompt?.trim()
                  : !Array.isArray(payload.messages) ||
                    !payload.messages.length ||
                    payload.messages.some(
                      (m: Row) =>
                        !m.content?.trim() && !(m.role === 'assistant' && m.reasoning_content?.trim()),
                    ))
              ? '请填写消息内容。'
              : '')
  const completion =
    w.tool === 'posttrain_training_prepare'
      ? 'posttrain_training_submit'
      : w.tool === 'posttrain_upload_prepare'
        ? 'posttrain_upload_execute'
        : w.tool === 'posttrain_eval_prepare'
          ? 'posttrain_eval_import'
          : w.tool === 'posttrain_cloud_prepare'
            ? 'posttrain_cloud_execute'
            : undefined
  const review = trainingReview(state, w)
  const recipesUnavailable = ['loading', 'unavailable', 'cold'].includes(
    state.evaluationOptions?.list_training_recipes ?? '',
  )
  const recipe = trainingSelection(state, payload).recipe,
    options = recipesUnavailable ? {} : (recipe?.options ?? {}),
    defaults = recipeDefaults(recipe)
  const status = w.lastResult?.structured ?? w.lastResult
  const fullMessage = queueFull(status, t)
  const capacity = cached(state, 'read_capacity', payload.projectId)
  const submitted =
    !!status?.remoteId &&
    status.operation === spec.operation &&
    ['evaluation', 'deployment', 'stop'].includes(workflow) &&
    !w.dirty &&
    (!run?.runId || status.runId === run.runId) &&
    !status.lastError &&
    !['failed', 'rejected', 'unknown'].includes(status.phase ?? '')
  const frozen = status?.review ?? status?.spec ?? run?.configuration ?? status?.input
  const reviewService = status?.deploymentId ?? frozen?.deploymentId
  const reviewBook = status?.benchmarkVersionId ?? frozen?.benchmarkVersionId
  const serviceName =
    status?.serviceName ??
    (reviewService &&
      cached(state, 'list_deployments', payload.projectId)?.items?.find(
        (r) => r.deploymentId === reviewService,
      )?.name)
  const bookName =
    reviewBook &&
    cached(state, 'list_project_benchmarks', payload.projectId)?.items?.find(
      (r) => r.benchmarkVersionId === reviewBook,
    )?.name
  const missingRequirements =
    workflow === 'training' && w.tool === 'posttrain_plan'
      ? ['goal', 'successCriteria'].filter((key) => !String(payload[key] ?? '').trim())
      : []
  const directory = trainingInputs(state, payload)
  const incompatibleModel =
    workflow === 'training' &&
    w.tool === 'posttrain_plan' &&
    !!payload.modelId &&
    !!directory &&
    !directory.models?.some((id) => id === payload.modelId)
  const canSubmitTraining =
    w.trainingSubmission?.outcome === 'accepted' || w.trainingSubmission?.outcome === 'uncertain'
      ? false
      : w.tool === 'posttrain_plan'
        ? !missingRequirements.length &&
          !recipesUnavailable &&
          !['loading', 'unavailable'].includes(state.evaluationOptions?.read_training_inputs ?? '') &&
          !['loading', 'unavailable'].includes(state.evaluationOptions?.list_datasets ?? '') &&
          !!recipe &&
          !!payload.modelId &&
          !!directory &&
          !incompatibleModel &&
          assetOptions('datasetId', state, w.args, t).some(
            (o) => o.value === payload.datasetId && !o.disabled,
          )
        : run?.phase === 'prepared' && task?.canExecute === true
  const formRef = w.form
  const submissionActive = w.trainingSubmission?.active === true
  useEffect(() => {
    if (
      trainingFlow &&
      !submissionActive &&
      ['blocked', 'waiting-input'].includes(review?.phase ?? '') &&
      formRef.current
    )
      formRef.current.scrollTop = 0
  }, [trainingFlow, submissionActive, review?.phase, formRef])
  async function createFromFile() {
    if (fileHint || formHint || w.busy) return
    const output = await w.invoke(w.tool, w.args)
    const upload = output?.structured ?? output
    if (
      !mounted.current ||
      output?.isError ||
      !upload?.id ||
      !upload.digest ||
      upload.kind !== 'upload' ||
      upload.spec?.purpose !== 'evaluation' ||
      upload.spec.projectId !== projectId ||
      upload.spec.conversion?.inputFormat !== payload.inputFormat
    )
      return
    if (upload.phase === 'prepared') await confirmPrepared({ runId: upload.id, specDigest: upload.digest })
    else if (upload.phase === 'ready' || upload.phase === 'verifying')
      await continueUpload(upload, true, upload.id)
  }
  async function confirmPrepared(ref: Row | null | undefined = run) {
    if (!ref) return
    const output = await w.invoke(completion, { runId: ref.runId, specDigest: ref.specDigest })
    if (!mounted.current || !evaluationFile || !output || output.isError) return
    await continueUpload(output.structured ?? output, true, ref.runId)
  }
  async function continueUpload(receipt: Row, watch: boolean, runId = run?.runId) {
    if (
      !mounted.current ||
      !runId ||
      receipt.id !== runId ||
      receipt.kind !== 'upload' ||
      receipt.spec?.projectId !== projectId ||
      receipt.spec?.purpose !== 'evaluation'
    )
      return
    setPendingUpload(receipt.phase === 'verifying' ? receipt : undefined)
    if (receipt.phase === 'verifying' && watch) {
      const refreshed = await w.invoke('posttrain_execution_status', { runId: receipt.id, watchSeconds: 8 })
      if (refreshed && !refreshed.isError)
        await continueUpload(refreshed.structured ?? refreshed, false, runId)
      return
    }
    if (
      receipt.phase === 'ready' &&
      receipt.dataset?.format === 'benchmark-cases-v1' &&
      receipt.dataset?.id
    ) {
      const datasetVersionId = receipt.dataset.id
      if (formHint) onSource?.('dataset', { datasetVersionId, ...draft })
      else onSource?.('uploaded', { datasetVersionId, ...draft, name: draft.name.trim() })
    }
  }
  return h(
    'dialog',
    {
      className: docked ? 'pt-task-drawer pt-canvas-drawer' : 'pt-task-drawer',
      'data-node': canvasEdit ? section : undefined,
      'data-training': trainingFlow ? 'true' : undefined,
      ref: dialog,
      onKeyDown: (event: React.KeyboardEvent<HTMLDialogElement>) => {
        if (!docked || event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      },
      'aria-labelledby': 'pt-operation-title',
      onCancel: (event: React.SyntheticEvent<HTMLDialogElement>) => {
        event.preventDefault()
        onClose()
      },
    },
    h(
      'div',
      { className: 'pt-notice-anchor' },
      h(
        'div',
        { className: 'pt-notice-stack' },
        w.connectionFailed
          ? h(
              Notice,
              { closeLabel: t('关闭提示'), warning: true },
              t('连接暂时中断，正在自动重连。当前表单已保留。'),
              h('button', { type: 'button', className: 'pt-task-link', onClick: w.reconnect }, t('重试连接')),
            )
          : null,
        !submitted &&
          (!review || trainingFlow) &&
          !status?.reason &&
          !status?.lastError &&
          !submissionActive &&
          !w.trainingSubmission?.reason &&
          w.message
          ? h(Notice, { key: w.message, closeLabel: t('关闭提示'), transient: !w.busy }, w.message)
          : null,
      ),
    ),
    h(
      'header',
      null,
      h(
        'div',
        null,
        h(
          'h2',
          { id: 'pt-operation-title' },
          t(
            canvasEdit
              ? ['基础模型', '训练数据集', '训练配方', '算力配置', '确认训练'][section]
              : benchmarkFlow
                ? '创建评测题集'
                : w.tool === 'posttrain_training_prepare'
                  ? '提交训练请求'
                  : spec.title,
          ),
        ),
        evaluationFile || (workflow === 'freeze' && dataSource === 'uploaded')
          ? h(
              'strong',
              { className: 'pt-step-note' },
              t(evaluationFile ? '第 1 步，共 2 步 · 上传评测文件' : '第 2 步，共 2 步 · 登记题集'),
            )
          : null,
        h(
          'p',
          null,
          t(
            compact
              ? '应用配置后，可在画布中继续编辑。'
              : w.nativeApproval
                ? '等待原生审批；批准前不会执行。'
                : trainingFlow
                  ? '点击提交后自动校验和准备，仅需一次原生审批。'
                  : evaluationFile
                    ? '一次填写题集配置。上传文件和创建题集分别需要审批。'
                    : workflow === 'freeze' && dataSource === 'uploaded'
                      ? '文件已上传。创建题集时将使用以下配置，无需再次上传。'
                      : workflow === 'freeze'
                        ? '选择题目和评分规则。创建后可在「模型评测」中使用。'
                        : workflow === 'benchmark'
                          ? '导入本地题库后，可随时创建云端题集。'
                          : '检查本次配置，再单独确认操作。',
          ),
        ),
      ),
      h(
        'button',
        { type: 'button', className: 'pt-task-icon', 'aria-label': t('关闭操作面板'), onClick: onClose },
        h(Icon, { name: 'x', size: 18 }),
      ),
    ),
    fullMessage && !w.trainingSubmission?.active
      ? h(
          'div',
          { className: 'pt-task-submit-status' },
          h('p', { role: 'alert', className: 'pt-task-notice is-warning' }, fullMessage),
        )
      : trainingFlow && w.trainingSubmission
        ? h(
            'div',
            { className: 'pt-task-submit-status' },
            h(SubmissionProgress, { state: w.trainingSubmission, t }),
          )
        : null,
    h(
      'div',
      {
        className: evaluationFile ? 'pt-task-form pt-benchmark-upload' : 'pt-task-form',
        ref: w.form,
        'aria-busy': w.busy && !w.connectionFailed,
      },
      ['member-role', 'member-invite', 'member-remove', 'invitation-answer'].includes(workflow) &&
        payload.projectId
        ? h('small', { className: 'pm-scope' }, t('项目 ID'), ' · ', payload.projectId)
        : null,
      !trainingFlow && w.busy && !w.connectionFailed && !w.nativeApproval && spec.file
        ? h(Loading, { t, shape: 'transfer', label: t('正在处理，请稍候…') })
        : null,
      canvasEdit
        ? h(
            'div',
            { className: 'pt-canvas-steps' },
            ...['基础模型', '训练数据集', '训练配方', '算力配置', '确认训练'].map((label, i) =>
              h(
                'button',
                {
                  key: label,
                  type: 'button',
                  disabled: submissionActive,
                  'aria-pressed': i === section,
                  onClick: () => canvas?.select(i),
                },
                t(label),
              ),
            ),
          )
        : null,
      review && !submissionActive && !compact
        ? h(
            'section',
            {
              className: `pt-training-review is-${review.phase}`,
              'aria-label': t('训练配置校验结果'),
              role: review.phase === 'blocked' ? 'alert' : 'status',
            },
            h(
              'h3',
              null,
              h(Icon, {
                name: review.phase === 'draft-ready' || review.phase === 'confirmed-draft' ? 'check' : 'info',
                size: 18,
              }),
              t(
                review.unavailable
                  ? '未能完成训练校验'
                  : ((
                      {
                        blocked: '训练配置校验未通过',
                        'waiting-input': '请补全训练配置',
                        'draft-ready': '训练配置校验通过',
                        'confirmed-draft': '训练配置已确认',
                        changed: '配置已修改，请重新校验',
                        stale: '校验结果已过期，请重新校验',
                        syncing: '正在同步校验结果…',
                      } as Record<string, string>
                    )[review.phase ?? ''] ?? '已收到校验回执，正在核对结果。'),
              ),
            ),
            w.trainingSubmission?.recipeUnavailable
              ? null
              : h(
                  'p',
                  null,
                  t(
                    review.unavailable
                      ? '未能读取校验所需数据，输入已保留；请根据查询原因重试或检查权限。'
                      : review.phase === 'draft-ready'
                        ? '配置校验通过。点击“提交训练”后自动准备请求，原生审批通过后才会提交。'
                        : review.phase === 'confirmed-draft'
                          ? '配置已确认。点击“提交训练”后继续准备并申请原生审批。'
                          : review.phase === 'blocked'
                            ? '请按以下原因修正后重新校验；当前不会提交训练。'
                            : review.phase === 'waiting-input'
                              ? '请补全以下内容后重新校验。'
                              : '当前不能继续确认，请等待同步或重新校验。',
                  ),
                ),
            ['blocked', 'waiting-input'].includes(review.phase ?? '')
              ? h(
                  'ul',
                  null,
                  ...review.blockers.map((v: string, i: number) => h('li', { key: 'b' + i }, t(v))),
                  ...review.checks
                    .filter((check: Row) => check.failure)
                    .map((check: Row) =>
                      h(
                        'li',
                        { key: check.id },
                        t(
                          (
                            {
                              check_connection: '连接项目平台',
                              list_projects: '项目目录',
                              list_project_models: '项目模型',
                              list_base_models: '平台基础模型',
                              read_training_inputs: '训练输入',
                              list_training_recipes: '训练配方',
                              list_datasets: '训练数据',
                            } as Record<string, string>
                          )[check.failure?.query ?? ''] ??
                            check.label ??
                            '',
                        ),
                        ' · ',
                        h('code', null, check.failure?.code),
                        check.failure?.status ? ' · HTTP ' + check.failure?.status : null,
                      ),
                    ),
                  ...review.missing.map((v: string, i: number) =>
                    h(
                      'li',
                      { key: 'm' + i },
                      t('缺少：{field}', { field: t(v === '训练目标' ? '业务目标' : v) }),
                    ),
                  ),
                )
              : null,
            ['draft-ready', 'confirmed-draft', 'blocked', 'waiting-input'].includes(review.phase ?? '') &&
              review.checks.length
              ? h(
                  'dl',
                  null,
                  ...review.checks.map((c: Row) =>
                    h(
                      'div',
                      { key: c.id },
                      h('dt', null, t(c.label ?? '')),
                      h(
                        'dd',
                        null,
                        t(
                          c.state === 'done'
                            ? '已通过'
                            : c.state === 'error'
                              ? c.id === 'validate'
                                ? '未通过'
                                : '读取失败'
                              : '未完成',
                        ),
                      ),
                    ),
                  ),
                )
              : null,
          )
        : null,

      benchmarkFlow && onSource
        ? h(SourcePicker, {
            value: benchmarkSource,
            localOnly: workflow === 'benchmark',
            onChoose: onSource,
            disabled: w.busy || !!run,
            t,
          })
        : null,
      spec.file
        ? h(
            'label',
            { className: 'pt-task-file' },
            h(Icon, { name: 'upload', size: 20 }),
            h('strong', { 'aria-live': 'polite' }, w.pickedFile?.name ?? t('选择本地文件')),
            w.pickedFile ? h('span', { className: 'pt-task-link' }, t('更换文件')) : null,
            h('small', null, t('JSON / JSONL · 最多 4 MiB')),
            h('input', {
              type: 'file',
              accept: '.json,.jsonl',
              disabled: w.busy || !!pendingUpload,
              'aria-label': t('选择本地数据文件'),
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                if (e.target.files?.[0]) {
                  w.fileSelected(e.target.files[0])
                  e.target.value = ''
                }
              },
            }),
          )
        : null,
      ['resources', 'evaluation'].includes(workflow) && capacity
        ? h(
            'details',
            null,
            h('summary', null, t('当前评测容量')),
            h(Info, { items: capacityItems(capacity), t }),
            h('details', null, h('summary', null, t('容量技术详情')), h(Facts, { value: capacity, t })),
          )
        : null,
      spec.file && !run && w.pickedFile
        ? h(LocalPreview, { key: w.pickedFile.name + w.pickedFile.lastModified, file: w.pickedFile, t })
        : null,
      spec.file && !run && (w.fileError || fileHint)
        ? h(
            'p',
            {
              role: w.fileError || formatError ? 'alert' : 'status',
              className: w.fileError || formatError ? 'pt-task-notice is-warning' : 'pt-observation-note',
            },
            formatError ? t('评测文件格式有误。') + t(formatError) : t(w.fileError || fileHint),
          )
        : null,
      benchmarkFile && !run ? h(BenchmarkFormat, { t }) : null,
      scale
        ? h(
            'p',
            { className: 'pt-observation-note' },
            [
              Number.isInteger(scale.allocated) ? t('已分配分片') + ' ' + scale.allocated : null,
              Number.isInteger(scale.desired) ? t('目标分片并发') + ' ' + scale.desired : null,
              Number.isInteger(schema.properties?.desiredShards?.minimum)
                ? t('并发下限') + ' ' + schema.properties?.desiredShards?.minimum
                : null,
              Number.isInteger(scale.maximum) ? t('并发上限') + ' ' + scale.maximum : null,
            ]
              .filter(Boolean)
              .join(' · '),
          )
        : null,
      workflow === 'evaluation' && !run
        ? h(
            'aside',
            { className: 'pt-observation-note', role: 'status' },
            expires ? h('p', null, t('服务到期时间'), ' · ', expires) : null,
            !payload.resourceProfile && preferred ? h('p', null, t('默认规格'), ' · ', preferred) : null,
            selectedProfile?.available === false ||
              capacityReason ||
              (profilePage?.items?.length &&
                !profilePage.items.some((p: Row) => p.available === true && p.supported === true))
              ? h(
                  'p',
                  { className: 'pt-task-notice is-warning' },
                  t(
                    capacityReason === 'capacity_insufficient'
                      ? '当前规格容量不足，提交后可能排队。'
                      : '暂时无法确认可用容量，提交后可能排队。',
                  ),
                  capacityReason ? ' · ' + capacityReason : '',
                )
              : null,
          )
        : null,
      !run && noService
        ? h(
            'p',
            { role: 'status', className: 'pt-observation-note' },
            t('当前页没有可选服务，请加载更多或刷新服务。'),
          )
        : null,
      !run && !evaluationFile && formHint
        ? h('p', { role: 'status', className: 'pt-observation-note' }, t(formHint))
        : null,
      workflow === 'resources'
        ? h(
            'p',
            { className: 'pt-observation-note' },
            t(
              '规格来自接口协议枚举，不代表当前容量可用；插件默认申请 3600 秒，可在更多设置中调整，最终以平台受理为准。',
            ),
          )
        : null,
      evaluationFile && pendingUpload
        ? h(
            'p',
            { role: 'status', className: 'pt-observation-note' },
            t('平台正在校验文件。可刷新校验结果，或稍后在评测题集中继续创建。'),
          )
        : null,
      workflow === 'upload' && !evaluationFile
        ? h(
            'div',
            null,
            h(
              'label',
              null,
              t('训练文件格式'),
              h(
                'select',
                {
                  'aria-label': t('训练文件格式'),
                  disabled: w.busy || !!run,
                  value:
                    payload.trainingFormat === 'alpaca-pairwise-v1' ? 'alpaca-pairwise-v1' : 'alpaca-sft-v1',
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                    change('trainingFormat', e.target.value === 'alpaca-sft-v1' ? undefined : e.target.value),
                },
                h('option', { value: 'alpaca-sft-v1' }, 'SFT · alpaca-sft-v1'),
                h('option', { value: 'alpaca-pairwise-v1' }, 'DPO · alpaca-pairwise-v1'),
              ),
            ),
            h(
              'p',
              { className: 'pt-observation-note' },
              t(
                '支持 Alpaca JSON / JSONL 或多轮 messages JSONL。助手思考可写在 reasoning_content 或正文的 <think> 标签中。',
              ),
            ),
          )
        : null,
      workflow === 'deployment'
        ? h(PlacementSelector, {
            state,
            value: payload,
            mode: 'deployment',
            busy: w.busy,
            onChange: (v: Row) => w.change({ ...w.args, request: v }),
            onRefresh: () => onOptions?.('read_serving_profiles'),
            t,
          })
        : null,
      !run && ['deployment', 'evaluation'].includes(workflow)
        ? h(PoolForecast, { purpose: workflow, value: payload, read: w.readQuery, t })
        : null,
      workflow === 'deployment'
        ? h(
            'p',
            { className: 'pt-observation-note' },
            t('排队期间不消耗服务保留时间，获得资源后开始计时。权重准备完成后仍需等待服务就绪。'),
          )
        : null,
      ['stop', 'chat', 'evaluation'].includes(workflow) && payload.deploymentRunId
        ? h('p', { className: 'pt-observation-note' }, t('使用原本地服务记录；本次只操作此服务。'))
        : null,
      workflow === 'chat'
        ? h(
            'label',
            null,
            t('对话方式'),
            h(
              'select',
              {
                value: chatMode,
                'aria-label': t('对话方式'),
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) => {
                  const mode = e.target.value
                  chatDraft.current[chatMode] = payload[chatMode]
                  setChatMode(mode)
                  const next = { ...payload }
                  delete next.prompt
                  delete next.messages
                  next[mode] =
                    chatDraft.current[mode] ??
                    (mode === 'messages' ? [{ role: 'user', content: payload.prompt ?? '' }] : '')
                  w.change({ ...w.args, request: next })
                },
              },
              h('option', { value: 'prompt' }, t('单次试聊')),
              h('option', { value: 'messages' }, t('多轮消息')),
            ),
          )
        : null,
      evaluationFile
        ? h(
            'section',
            { className: 'pt-benchmark-settings' },
            h('div', { className: 'pt-benchmark-pair' }, field('name'), field('scorer')),
            h(ScoringNote, { id: settings.scorer, t }),
            !run && !fileHint && formHint
              ? h('p', { role: 'status', className: 'pt-observation-note' }, t(formHint))
              : null,
            h(
              'details',
              null,
              h('summary', null, t('更多设置')),
              h(
                'div',
                { className: 'pt-task-form-grid' },
                ...(workflows.freeze.advanced ?? []).filter((key: string) => key !== 'scorer').map(field),
              ),
            ),
          )
        : null,
      workflow === 'freeze'
        ? h(
            'div',
            null,
            benchmarkSource === 'url'
              ? h('div', null, field('sourceUrl'), field('sourceFormat'), field('sourceSha256'))
              : field(
                  benchmarkSource === 'catalog'
                    ? 'catalogId'
                    : benchmarkSource === 'dataset'
                      ? 'datasetVersionId'
                      : 'localBenchmarkRunId',
                ),
            benchmarkSource === 'catalog'
              ? selectedCatalog?.scorer
                ? h(
                    'p',
                    { className: 'pt-observation-note' },
                    t('评分器'),
                    ' · ',
                    scorerLabel(selectedCatalog.scorer, t),
                  )
                : null
              : h(
                  'div',
                  { className: 'pt-score-rule' },
                  field('scorer'),
                  h(ScoringNote, { id: payload.scorer, t }),
                ),
          )
        : null,
      workflow === 'evaluation' && selectedBenchmark?.scorer
        ? h(
            'p',
            { className: 'pt-observation-note' },
            t('评分器'),
            ' · ',
            scorerLabel(selectedBenchmark.scorer, t),
          )
        : null,
      workflow === 'training' && w.tool === 'posttrain_plan'
        ? h(
            'div',
            null,
            h(
              'section',
              { className: 'pt-task-form-section' },
              !compact ? h('h3', null, t('模型与数据')) : null,
              !compact || section === 0 ? field('modelId') : null,
              incompatibleModel
                ? h(
                    'p',
                    { className: 'pt-task-notice is-warning', role: 'status' },
                    t('当前配方不支持已选模型，请重新选择基础模型。'),
                  )
                : null,
              !compact || section === 1 ? field('datasetId') : null,
            ),
            h(
              'section',
              { className: 'pt-task-form-section' },
              !compact || section === 3
                ? h(PlacementSelector, {
                    state,
                    value: payload,
                    mode: 'training',
                    busy: w.busy,
                    onChange: (v: Row) => w.change(v),
                    onRefresh: () => onOptions?.('list_training_resources'),
                    t,
                  })
                : null,
              !compact ? h('h3', null, t('模型与训练设置')) : null,
              !compact || section === 2
                ? h(RecipeSelector, {
                    state,
                    args: payload,
                    busy: w.busy,
                    onSelect: (value: string | undefined) => change('recipeId', value),
                    onPolicy: (policy: string) =>
                      change('thinkingPolicy', policy === 'inherit' ? undefined : policy),
                    onAxis: (key: string, value: string | undefined) => change(key, value),
                    onExecution: (r: Row | undefined) => {
                      if (r) w.change(selectExecutionRecipe(payload, r))
                    },
                    onRefresh: () => onOptions?.('list_training_recipes'),
                    t,
                  })
                : null,
              !compact
                ? h('div', { className: 'pt-task-form-grid' }, field('goal'), field('successCriteria'))
                : null,
            ),
            !run && (!compact || section === 3) && (!recipe || !payload.datasetId || recipesUnavailable)
              ? h(PoolForecast, { purpose: 'training', value: payload, read: w.readQuery, t })
              : null,
            recipe && !recipesUnavailable && (!compact || section === 2 || section === 3)
              ? h(TrainingEstimate, {
                  value: payload,
                  defaults,
                  t,
                  read: w.readQuery,
                  english: ctx.locale.getSnapshot() === 'en',
                })
              : null,
            !compact || section === 2
              ? h(
                  'details',
                  compact ? { open: true } : null,
                  h('summary', null, t('训练参数与其他要求')),
                  h(
                    'div',
                    { className: 'pt-task-form-grid' },
                    ...trainingOptionKeys
                      .filter((k) => options[k])
                      .map((k) =>
                        h(Field, {
                          t,
                          key: k,
                          name: k,
                          value: payload.trainingOptions?.[k] ?? defaults[k],
                          schema: {
                            type: k === 'learning_rate' || k === 'num_train_epochs' ? 'number' : 'integer',
                            ...options[k],
                          },
                          state,
                          args: w.args,
                          disabled: w.busy,
                          onChange: (v: unknown) => {
                            const next = { ...(payload.trainingOptions ?? {}) }
                            if (v === undefined) delete next[k]
                            else next[k] = v
                            change('trainingOptions', next)
                          },
                        }),
                      ),
                  ),
                  h(
                    'p',
                    { className: 'pt-observation-note' },
                    t('仅显示执行配方允许调整的参数；没有公布默认值的项目留空，由平台处理。'),
                  ),
                  field('constraints'),
                )
              : null,
          )
        : w.tool === 'posttrain_training_prepare'
          ? fullMessage
            ? null
            : h('p', null, t('训练配置已固定；批准前不会提交训练。'))
          : h(
              'div',
              null,
              ...(workflow === 'evaluation'
                ? evaluationFields
                : workflow === 'chat'
                  ? [serviceField, chatMode]
                  : workflow === 'stop'
                    ? [serviceField]
                    : (spec.primary ?? [])
              ).map(field),
              (spec.advanced?.length ?? 0) > 0
                ? h(
                    'details',
                    {
                      onToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => {
                        if (workflow === 'evaluation' && event.currentTarget.open)
                          onOptions?.('list_benchmark_leases', false, true)
                      },
                    },
                    h('summary', null, t('更多设置')),
                    h(
                      'div',
                      { className: 'pt-task-form-grid' },
                      ...(spec.advanced ?? [])
                        .filter(
                          (k: string) =>
                            !(
                              workflow === 'freeze' &&
                              (k === 'scorer' ||
                                (benchmarkSource === 'catalog' && ['split', 'license'].includes(k)))
                            ) &&
                            (workflow !== 'chat' || k !== 'messages'),
                        )
                        .map(field),
                      workflow === 'deployment'
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'pt-task-link',
                              onClick: () => onOptions?.('list_base_models', true),
                            },
                            t('加载更多公共基模'),
                          )
                        : null,
                    ),
                  )
                : null,
            ),
      workflow === 'benchmark-default'
        ? h(
            'button',
            {
              type: 'button',
              className: 'pt-task-link',
              disabled: w.busy,
              onClick: () => {
                setStopMode('default')
                w.change({
                  ...w.args,
                  request: { ...payload, maxCompletionTokens: null, stopSequences: null },
                })
              },
            },
            t('恢复默认生成设置'),
          )
        : null,
      workflow === 'evaluation'
        ? h(
            'label',
            { className: 'pt-task-field' },
            h('span', null, t('评测范围')),
            h(
              'select',
              {
                'aria-label': t('评测范围'),
                value: payload.caseLimit && payload.caseLimit > 0 ? 'sample' : 'full',
                disabled: w.busy,
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
                ) =>
                  change(
                    'caseLimit',
                    e.target.value === 'sample'
                      ? Math.min(
                          10,
                          Number(
                            assetOptions('benchmarkVersionId', state, w.args, t).find(
                              (o) => o.value === payload.benchmarkVersionId,
                            )?.caseCount ??
                              cached(state, 'list_project_benchmarks', payload.projectId)?.items?.find(
                                (r: Row) => r.benchmarkVersionId === payload.benchmarkVersionId,
                              )?.caseCount ??
                              10,
                          ),
                        )
                      : undefined,
                  ),
              },
              h('option', { value: 'full' }, t('全量题集')),
              h('option', { value: 'sample' }, t('小样本验证 · 最多 10 题')),
            ),
          )
        : null,
      !compact && ['training', 'trainRequest', 'deployment', 'evaluation'].includes(workflow)
        ? h(
            'section',
            { className: 'pt-assist-opt-in' },
            h(
              'label',
              null,
              h('input', {
                type: 'checkbox',
                checked: !!w.agentAssist,
                disabled: w.busy || !w.assistAvailable,
                'aria-label': t('Agent 协助'),
                onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                  void w.configureAssist(event.target.checked),
              }),
              h('strong', null, t('Agent 协助')),
            ),
            h(
              'p',
              null,
              t(
                '任务提交后，在 Post-training 项目中新建普通会话，默认开始跟踪本任务。会话可自由处理其他任务，写操作仍需原生审批。',
              ),
            ),
            h(
              'small',
              null,
              t(
                w.assistAvailable
                  ? '使用 AGH 配置的模型，会产生模型用量。无需提前创建会话，工作台可独立使用。'
                  : '当前宿主或界面模式不支持 Agent 协助；请使用支持任务交接的版本。',
              ),
            ),
          )
        : null,
      status?.phase === 'prepared'
        ? h(
            'section',
            { className: 'pt-task-card' },
            h('h3', null, t('固定请求')),
            w.tool === 'posttrain_eval_prepare'
              ? h(Info, {
                  t,
                  items: [
                    ['题集名称', status.name ?? frozen?.name],
                    ['题数', status.caseCount ?? frozen?.caseCount],
                    ['写入范围', t('仅保存到本地题库')],
                  ],
                })
              : ['upload', 'freeze', 'evaluation', 'deployment', 'stop'].includes(workflow)
                ? h(
                    Fragment,
                    null,
                    h(Info, {
                      t,
                      items: [
                        ['所属项目', frozen?.projectName ?? frozen?.projectId ?? status.projectId],
                        ['名称', frozen?.name],
                        ['文件字节数', frozen?.size],
                        ['数据格式', frozen?.format ?? frozen?.trainingFormat],
                        ['评测数据版本', workflow === 'freeze' ? frozen?.datasetVersionId : undefined],
                        ['服务名称', serviceName],
                        ['服务 ID', reviewService],
                        ['模型版本', status.modelVersionId ?? frozen?.modelVersionId],
                        ['题集名称', bookName],
                        ['题集版本', reviewBook],
                        [
                          '评测范围',
                          workflow === 'evaluation'
                            ? frozen?.caseLimit
                              ? t('{count} 题', { count: frozen.caseLimit })
                              : t('全量题集')
                            : undefined,
                        ],
                        ['评分器', frozen?.scorer],
                        [
                          '资源规格',
                          status.resourceProfile ??
                            frozen?.resourceProfile ??
                            (workflow === 'evaluation' && preferred
                              ? t('默认规格') + ' · ' + preferred
                              : undefined),
                        ],
                        ['GPU 卡数', frozen?.gpuCount],
                        ['站点', frozen?.site],
                        ['推理框架', typeof frozen?.framework === 'string' ? frozen.framework : undefined],
                        ['保留时长（秒）', status.ttlSec ?? frozen?.ttlSec],
                      ],
                    }),
                    h('details', null, h('summary', null, t('请求技术详情')), h(Facts, { value: frozen, t })),
                  )
                : h(Facts, { value: frozen, t }),
          )
        : null,
      status?.observation
        ? h(
            'section',
            { className: 'pt-task-card' },
            h('h3', null, t('操作回执')),
            workflow === 'chat' ? h(ChatNotice, { observation: status.observation, t }) : null,
            h(Facts, { value: status.observation, t }),
            workflow === 'chat' &&
              status.operation === 'chat' &&
              status.phase === 'succeeded' &&
              !w.dirty &&
              status.runId === run?.runId &&
              status.projectId === projectId &&
              !status.observation.replyTruncated &&
              !status.observation.reasoningTruncated &&
              typeof status.observation.reply === 'string' &&
              (status.observation.reply || status.observation.reasoning_content) &&
              (!Array.isArray(payload.messages) || payload.messages.length <= 30)
              ? button('继续试聊', () => {
                  const { prompt, ...request } = payload
                  const history = Array.isArray(payload.messages)
                    ? payload.messages
                    : [{ role: 'user', content: prompt }]
                  const assistant = {
                    role: 'assistant',
                    content: status.observation?.reply,
                    ...(canPreserve &&
                      (payload.preserveThinking ?? selectedService?.defaultPreserveThinking) === true &&
                      status.observation?.reasoning_content && {
                        reasoning_content: status.observation.reasoning_content,
                      }),
                  }
                  setChatMode('messages')
                  chatDraft.current = {}
                  void w.start('posttrain_cloud_prepare', 'chat', {
                    newAttempt: true,
                    request: {
                      ...request,
                      messages: [...history, assistant, { role: 'user', content: '' }],
                    },
                  })
                })
              : null,
            h(ReceiptReveal, {
              key: status.observation.receiptRef ?? 'none',
              ctx,
              workspaceId: state.workspaceId ?? '',
              receipt: status.observation,
              t,
            }),
          )
        : null,
      fullMessage
        ? null
        : status?.reason || status?.lastError
          ? h(
              'div',
              { role: 'alert', className: 'pt-task-notice is-warning' },
              h(
                'p',
                null,
                status.lastError === 'thinking_stop_sequence_conflict' ||
                  status.code === 'thinking_stop_sequence_conflict'
                  ? t(thinkingConflictHint)
                  : typeof status.reason === 'string'
                    ? t(status.reason)
                    : t(status.lastError ?? ''),
              ),
              status.errorEvidence
                ? h(Facts, { value: status.errorEvidence, t })
                : status.code
                  ? h('small', null, status.code)
                  : typeof status.reason === 'object'
                    ? h(Facts, { value: status.reason, t })
                    : null,
            )
          : null,
    ),
    h(
      'footer',
      null,
      submitted
        ? h(
            'div',
            { role: 'status', className: 'pt-submit-receipt' },
            h('span', null, w.message || t('平台已受理，请查看任务进度；受理不代表完成。')),
            w.assistSession
              ? h(
                  'a',
                  { className: 'pt-task-link', href: conversationHref(w.assistSession) },
                  t('打开跟踪会话'),
                )
              : null,
          )
        : null,
      !compact && missingRequirements.length && !submissionActive
        ? h(
            'button',
            {
              type: 'button',
              className: 'pt-task-link pt-required-hint',
              onClick: () =>
                w.form.current?.querySelector<HTMLElement>('#pt-field-' + missingRequirements[0])?.focus(),
            },
            t('请填写') +
              ' ' +
              missingRequirements.map((key) => t(key === 'goal' ? '业务目标' : '验收条件')).join(' / '),
          )
        : null,
      compact ? button('应用到画布', onClose, true) : button('关闭', onClose),
      submitted && status?.runId && onViewRun
        ? button('查看任务详情', () => status.runId && onViewRun(status.runId), true)
        : run?.runId && onViewRun
          ? button(
              run.remoteId && ['deployment', 'evaluation', 'training'].includes(workflow)
                ? '查看任务详情'
                : '查看请求详情',
              () => run.runId && onViewRun(run.runId),
            )
          : null,
      submitted
        ? null
        : evaluationFile && pendingUpload
          ? button('刷新校验结果', () => void continueUpload(pendingUpload, true, pendingUpload.id), true)
          : compact
            ? null
            : trainingFlow
              ? h(
                  'div',
                  { className: 'pt-training-submit-actions' },
                  !['accepted', 'uncertain'].includes(w.trainingSubmission?.outcome ?? '')
                    ? button(
                        w.trainingSubmission?.recipeUnavailable ? '重试提交' : '提交训练',
                        () => void w.submitTraining(),
                        true,
                        !canSubmitTraining,
                      )
                    : null,
                )
              : run?.phase === 'prepared' && task?.canExecute && completion
                ? button('确认本次操作', () => void confirmPrepared(), true)
                : !run
                  ? button(
                      evaluationFile ? '创建评测题集' : spec.cta,
                      () => void (evaluationFile ? createFromFile() : w.invoke(w.tool, w.args)),
                      true,
                      !!evaluationBlocked || !!fileHint || !!formHint,
                    )
                  : null,
    ),
  )
}
