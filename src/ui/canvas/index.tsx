import { History, Replay, v2Css } from './v2/index.js'
import { queueText } from '../queue.js'
import * as React from 'react'
import { statusLabel } from '../visual-model.js'
import type { Copy } from '../messages.js'
import { describe, numeric, type Draft, type Job } from './data.js'
import { Structure, structureCss } from './structure/index.js'
import { usePipeline, pipelineCss } from './pipeline/index.js'
import { artCss } from './art/index.js'
import { Stage, Glyph } from './stage.js'
import css from './studio.css'
export const canvasCss = [css, artCss, pipelineCss, structureCss, v2Css].join('\n')
type Props = {
  operation?: React.ReactNode
  dark: boolean
  english: boolean
  t: Copy
  draft?: Draft
  job?: Job
}
export function TrainingCanvas({ operation, dark, english, t, draft, job }: Props) {
  const tx = (cn: string, en: string) => (english ? en : cn)
  const [panel, show] = React.useState(''),
    [view, setView] = React.useState(''),
    [inspect, choose] = React.useState(0)
  const enter = (on: boolean) => setView(on ? 'model' : '')
  const [confirmReset, confirm] = React.useState(false)
  const drawer = React.useRef<HTMLElement>(null)
  const done = !!job && ['succeeded', 'completed'].includes(job.phase)
  const version = job?.resultVersion
  const running =
    !!job &&
    !job.terminal &&
    !job.stale &&
    ['running', 'training', 'delivering'].includes(job.phase) &&
    !['waiting_resources', 'checking_data', 'preparing_model', 'pending', 'queued'].includes(
      job.progress.phase ?? '',
    )
  const data = describe(draft, job, t)
  const {
    objective,
    method,
    model,
    modelId,
    dataset,
    dataId,
    format,
    recipe,
    rank,
    batch,
    accumulation,
    parameters,
    samples,
    gpu,
    site,
  } = data
  const delivering =
    !!job && !job.terminal && [job.phase, job.observation.phase, job.progress.phase].includes('delivering')
  const upload = job?.observation.delivery
  const percent = delivering
    ? upload
      ? (100 * Number(upload.bytes)) / Number(upload.total_bytes)
      : undefined
    : job?.progress.percent
  const queueMessage =
    job && !job.stale ? queueText({ ...job.observation, state: job.phase, terminal: job.terminal }, t) : ''
  const progressTitle = delivering ? tx('模型发布', 'Publishing') : t('训练进度')
  const progress = (percent ?? 0) / 100
  const step = numeric(job?.observation.progress?.global_step) ?? numeric(job?.progress.completed),
    total = numeric(job?.observation.progress?.total_steps) ?? numeric(job?.progress.total)
  const epoch = numeric(job?.observation.progress?.epoch ?? job?.trainer.epoch)
  const badge = job ? t(statusLabel(job.phase)) : tx('配置中', 'Draft')
  const phase = usePipeline({
    objective,
    method,
    running,
    done,
    dark,
    english,
    step,
    total,
    epoch,
    batch,
    samples,
    rank,
    accumulation,
    pending: !!job && !job.terminal,
    trace: job?.trace,
    snapshot: job?.snapshot,
    delivering,
    stage: job?.observation.phase ? t(statusLabel(job.observation.phase)) : badge,
  })
  const axes = [
    objective.toUpperCase(),
    method === 'lora' ? 'LoRA' : method === 'qlora' ? 'QLoRA' : method.toUpperCase(),
  ]
    .filter(Boolean)
    .join(' · ')
  const name = axes ? axes + tx(' 训练', ' training') : t('训练画布')

  const absent = tx('未提供', 'Not reported')
  const datasetInfo = [samples != null ? String(samples) + tx(' 条', ' samples') : '', format]
    .filter(Boolean)
    .join(' · ')
  const nodes = [
    [
      t('基础模型'),
      model || (job ? absent : t('选择基础模型')),
      modelId
        ? [data.base ? t('平台基础模型') : draft ? t('项目模型') : 'ID', modelId.slice(0, 8)].join(' · ')
        : draft
          ? tx('平台基础模型 · 项目模型', 'Platform · Project models')
          : tx('训练输入', 'Training input'),
    ],
    [
      tx('训练数据', 'Training data'),
      dataset || (job ? absent : tx('选择训练数据集', 'Select dataset')),
      datasetInfo ||
        dataId?.slice(0, 8) ||
        (job ? tx('项目数据集', 'Project dataset') : tx('从当前项目选择', 'Current project')),
    ],
    [
      t('训练配方'),
      recipe || axes || (job ? absent : tx('选择训练配方', 'Select recipe')),
      axes || tx('训练目标 · 参数更新方式', 'Objective · Update method'),
    ],
    running
      ? [tx('训练引擎', 'Training engine'), phase.label, '']
      : [
          t('算力配置'),
          gpu || (job ? tx('查看资源', 'Resources') : t('平台自动选择')),
          site || (job ? badge : tx('机房 · GPU 卡型 · 卡数', 'Site · GPU type · Count')),
        ],
    [
      tx('模型产物', 'Model output'),
      version
        ? version.slice(0, 8)
        : job?.terminal
          ? tx('暂无模型版本', 'No version')
          : tx('训练后自动生成', 'Created after training'),
      version ? t('模型版本') : job ? badge : tx('等待提交', 'Awaiting submission'),
    ],
  ]
  const tabs = [
    ['loop', tx('计算环节', 'Pipeline')],
    ['monitor', t('训练监控')],
    ['overview', t('概览')],
    ['logs', t('日志')],
  ]
  function open(id: string) {
    if (!job) return
    job.changeTab(!id || id === 'loop' || id === 'node' ? 'overview' : id)
    show(id)
  }
  function openNode(i: number) {
    if (draft) {
      draft.edit(i)
      return
    }
    if (i === 3 && running) {
      open('loop')
      return
    }
    if (i === 4 && done && version) {
      enter(true)
      return
    }
    choose(i)
    open('node')
  }
  React.useEffect(() => {
    if (!panel) return
    drawer.current?.focus({ preventScroll: true })
    drawer.current?.querySelector('.vc-panel-body')?.scrollTo(0, 0)
  }, [panel])
  const primary = (
    icon: React.ComponentProps<typeof Glyph>['name'],
    label: string,
    onClick: () => void,
    main = false,
    disabled = false,
  ) => (
    <button
      type="button"
      className={'vc-action' + (main ? ' vc-primary' : '')}
      onClick={onClick}
      disabled={disabled}
    >
      <Glyph name={icon} />
      {label}
    </button>
  )
  const hasDraft = !!draft && Object.keys(draft.args).some((k) => !['action', 'projectId'].includes(k))
  const facts = [
    [
      [t('基础模型'), model],
      ['ID', modelId],
      [t('参数更新方式'), method.toUpperCase()],
    ],
    [
      [t('训练数据集'), dataset],
      ['ID', dataId],
      [tx('样本数', 'Samples'), samples],
      [tx('格式', 'Format'), format],
    ],
    [
      [t('训练配方'), recipe],
      [t('训练目标'), objective.toUpperCase()],
      [t('参数更新方式'), method.toUpperCase()],
      ...Object.entries(parameters).filter(([, v]) => typeof v === 'number' || typeof v === 'string'),
    ],
    [
      [t('机房'), site],
      [tx('GPU 配置', 'GPU configuration'), gpu],
      [tx('状态', 'Status'), badge],
    ],
    [
      [t('模型版本'), version],
      [tx('最近检查点步数', 'Last checkpoint step'), job?.observation.checkpointStep],
      [tx('状态', 'Status'), badge],
    ],
  ]
  return (
    <section className="pt-vc" data-palette={dark ? 'dark' : 'light'} aria-label={t('训练画布')}>
      {view && job ? (
        <div className="v2-work" key={JSON.stringify([job.scope, version])}>
          <nav className="v2-nav" aria-label={tx('训练分析', 'Training analysis')}>
            <button type="button" onClick={() => enter(false)}>
              ‹ {tx('返回画布', 'Canvas')}
            </button>
            {done && version && (
              <button type="button" aria-pressed={view === 'graph'} onClick={() => setView('graph')}>
                {tx('计算图回放', 'Graph replay')}
              </button>
            )}
            {done && version && (
              <button type="button" aria-pressed={view === 'model'} onClick={() => setView('model')}>
                {tx('模型结构', 'Architecture')}
              </button>
            )}
            <button type="button" aria-pressed={view === 'history'} onClick={() => setView('history')}>
              {tx('训练记录', 'Training history')}
            </button>
          </nav>
          <div className="v2-frame">
            {view === 'model' && done && version ? (
              <Structure
                frozen={method === 'freeze'}
                model={model ?? job.title}
                key={JSON.stringify([job.row.projectId, version])}
                version={version}
                projectId={job.row.projectId}
                read={job.readQuery}
                dark={dark}
                english={english}
                onClose={() => enter(false)}
                onProduct={() => {
                  enter(false)
                  choose(4)
                  open('node')
                }}
                onEvaluate={job.onEvaluate}
              />
            ) : view === 'graph' && done && version ? (
              <Replay job={job} version={version} t={tx} />
            ) : (
              <History job={job} t={tx} />
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="vc-work" data-live={running}>
            <div className="vc-heading">
              <div className="vc-name">
                <h2>{name}</h2>
                <span data-ok={running || done}>{badge}</span>
              </div>
              <div className="vc-ops">
                {draft && primary('tasks', tx('训练任务', 'Training jobs'), draft.list)}
                {draft && hasDraft && primary('plus', tx('新建画布', 'New canvas'), () => confirm(true))}
                {draft &&
                  primary(
                    'play',
                    tx('开始训练', 'Start training'),
                    () => draft.edit(4),
                    true,
                    draft.disabled,
                  )}
                {job && primary('plus', tx('新建画布', 'New canvas'), job.onNew, false, job.busy)}
                {job &&
                  done &&
                  version &&
                  primary('box', tx('模型结构', 'Architecture'), () => enter(true), false, !!operation)}
                {job?.scope.jobId &&
                  primary(
                    'tasks',
                    tx('训练记录', 'Training history'),
                    () => setView('history'),
                    false,
                    !!operation,
                  )}
                {job && primary('monitor', t('训练监控'), () => open(panel ? '' : 'loop'), true, !!operation)}
              </div>
            </div>
            <Stage
              running={running}
              phase={phase}
              objective={objective}
              progress={progress}
              done={done}
              dark={dark}
              english={english}
              nodes={nodes}
              disabled={draft?.disabled ?? !!operation}
              onOpen={openNode}
            />
            {queueMessage ? (
              <div className="vc-progress vc-queue" role="status">
                <Glyph name="monitor" />
                <b>{queueMessage}</b>
              </div>
            ) : (
              job && (
                <div className="vc-progress">
                  <Glyph name="monitor" />
                  <span>{progressTitle}</span>
                  <strong>{percent == null ? '—' : Number(percent.toFixed(1)) + '%'}</strong>
                  <div
                    className="vc-rail"
                    role="progressbar"
                    aria-label={progressTitle}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent ?? undefined}
                  >
                    <div style={{ width: (percent ?? 0) + '%' }}>{running && percent != null && <i />}</div>
                  </div>
                  <span>
                    {delivering && typeof upload?.speed_bps === 'number'
                      ? (upload.speed_bps / 1e6).toFixed(1) + ' MB/s · '
                      : ''}
                    {step != null ? step + ' / ' + (total ?? '—') + tx(' 步', ' steps') : badge}
                  </span>
                </div>
              )
            )}
            <div className="vc-hint">{tx('拖动节点 · 滚轮缩放', 'Drag nodes · Scroll to zoom')}</div>
            <div className="vc-shortcuts">
              {nodes.map(([label, value], i) => (
                <button
                  key={label}
                  type="button"
                  disabled={draft?.disabled ?? !!operation}
                  onClick={() => openNode(i)}
                >
                  <span style={{ color: 'var(--vc-' + i + ')' }}>{label}</span>
                  <b>{value}</b>
                </button>
              ))}
            </div>
            {confirmReset && draft && (
              <div className="vc-reset">
                <strong>{tx('清空当前配置并新建画布？', 'Clear settings and start a new canvas?')}</strong>
                {primary('close', t('取消'), () => confirm(false))}
                {primary('plus', tx('新建画布', 'New canvas'), draft.reset, true)}
              </div>
            )}
          </div>
          {job && panel && !operation && (
            <aside
              className="vc-panel"
              aria-label={panel === 'node' ? nodes[inspect][0] : t('训练监控')}
              data-section={panel}
              ref={drawer}
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key === 'Escape') open('')
              }}
            >
              <div className="vc-panelhead">
                <Glyph name={panel === 'node' ? 'box' : 'monitor'} />
                <h3>{panel === 'node' ? nodes[inspect][0] : t('训练监控')}</h3>
                <button type="button" aria-label={t('关闭')} onClick={() => open('')}>
                  <Glyph name="close" />
                </button>
              </div>
              <div className="vc-tabs">
                {tabs.map(([id, title]) => (
                  <button type="button" key={id} onClick={() => open(id)} aria-pressed={id === panel}>
                    {title}
                  </button>
                ))}
              </div>
              <div className="vc-panel-body">
                {panel === 'loop' ? (
                  phase.panel
                ) : panel === 'node' ? (
                  <>
                    <dl className="vc-facts">
                      {facts[inspect].map(([k, v]) => (
                        <div key={String(k)}>
                          <dt>{String(k)}</dt>
                          <dd>{v != null && v !== '' ? String(v) : '—'}</dd>
                        </div>
                      ))}
                    </dl>
                    {done && version && inspect === 4 && (
                      <div className="vc-ops">
                        {primary(
                          'box',
                          tx('模型结构', 'Architecture'),
                          () => enter(true),
                          false,
                          !!operation,
                        )}
                        {primary(
                          'play',
                          t('部署此模型版本'),
                          () =>
                            job.onAction('deployment', {
                              request: {
                                operation: 'deployment',
                                projectId: job.row.projectId,
                                modelVersionId: version,
                                ttlSec: 1800,
                              },
                            }),
                          true,
                          job.busy,
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  job.content
                )}
              </div>
            </aside>
          )}
        </>
      )}
      {operation}
    </section>
  )
}
