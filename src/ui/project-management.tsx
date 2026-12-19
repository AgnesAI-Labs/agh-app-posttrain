import { serviceReply } from './view-data.js'
import { useLatestEvent, useReadScope } from './effect-scope.js'
import { Loading, Spinner } from './loading.js'
import * as React from 'react'
import type { ClientContext } from '@agnes/web-client'
import { Icon } from '@agnes/web-ui'
import { managementOperations, managementReceipt, statusLabel, workflows, type Row } from './visual-model.js'
import { useLogin } from './login.js'
import { Facts, ReceiptReveal } from './facts.js'
import type { Copy } from './messages.js'

const sections = {
  members: { title: '成员', icon: 'user', query: 'list_project_members', empty: '当前项目暂无成员。' },
  invitations: {
    title: '待处理邀请',
    icon: 'send',
    query: 'list_project_invitations',
    empty: '当前账号没有待处理的邀请。',
  },
} as const
type Section = keyof typeof sections
const roles: Record<string, string> = { owner: '所有者', admin: '管理员', editor: '编辑者', viewer: '查看者' }
const errors: Record<string, string> = {
  PROJECT_READ_FORBIDDEN: '当前账号无权查看，请联系项目所有者。',
  PROJECT_READ_NOT_FOUND: '未找到项目，请刷新项目列表。',
  PROJECT_READ_RATE_LIMITED: '查询过于频繁，请稍后重试。',
}
type Props = {
  ctx: ClientContext
  workspaceId: string
  projectId: string
  projects: Row[]
  projectPicker: React.ReactNode
  chooseProject(id: string): void
  refreshDirectory(): void
  directoryBusy: boolean
  generation: number
  query(name: string, args: Row): Promise<Row>
  open(flow: string, args: Row): void
  t: Copy
  w: { busy: boolean; lastResult?: Row | null }
  records: Row[]
  resume(id: string): void
}
const roleName = (role = '', t: Copy) => (Object.hasOwn(roles, role) ? t(roles[role]) : role || '—')
const short = (id = '') => (id?.length > 22 ? id.slice(0, 10) + '…' + id.slice(-6) : id)
const operation = (result?: Row | null) => result?.operation ?? result?.input?.operation

export function ProjectManagement(props: Props) {
  const { t, w, projectPicker, projectId, projects, refreshDirectory, directoryBusy, open } = props
  const [tab, setTab] = React.useState<Section>('members')
  const project = projects.find((p) => p.projectId === projectId)
  const account = tab === 'invitations'
  const [revision, update] = React.useReducer((n: number) => n + 1, 0)
  const last = React.useRef(w.lastResult)
  React.useEffect(() => {
    if (last.current === w.lastResult) return
    last.current = w.lastResult
    const result = w.lastResult?.structured ?? w.lastResult
    if (result?.phase !== 'succeeded' || !managementOperations.includes(operation(result) ?? '')) return
    if (operation(result) === 'invitation-answer') refreshDirectory()
    else if (operation(result) !== 'project-create') update()
  }, [w.lastResult, refreshDirectory])
  return (
    <div className="pm-shell">
      <header className="pm-row pm-heading">
        <h2>{t('项目管理')}</h2>
        <nav className="pm-tabs" aria-label={t('项目管理分区')}>
          {(Object.keys(sections) as Section[]).map((id) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
              <Icon name={sections[id].icon} size={16} />
              {t(sections[id].title)}
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="pt-task-btn"
          disabled={w.busy}
          onClick={() => open('project-create', { request: { operation: 'project-create' } })}
        >
          <Icon name="plus" size={16} />
          {t('创建项目')}
        </button>
      </header>
      {!account && (
        <div className="pm-row pm-project">
          {projectPicker}
          {project?.role && (
            <span className="pm-badge">
              {t('我的角色')} · {roleName(project.role, t)}
            </span>
          )}
          <button
            type="button"
            className="pt-task-link"
            disabled={w.busy || directoryBusy}
            onClick={refreshDirectory}
          >
            {directoryBusy ? <Spinner /> : <Icon name="refresh-cw" size={16} />}
            {t(directoryBusy ? '正在同步项目…' : '刷新项目列表')}
          </button>
        </div>
      )}
      {!account && !project ? (
        <div className="pm-picker">
          <h3>
            {t(
              projects.length
                ? '选择要管理的项目'
                : directoryBusy
                  ? '正在同步项目…'
                  : '请选择项目或创建新项目。',
            )}
          </h3>
          {projects.map((p) => (
            <button
              key={p.projectId}
              type="button"
              disabled={w.busy}
              onClick={() => p.projectId && props.chooseProject(p.projectId)}
            >
              <Icon name="folder-open" size={18} />
              <span>
                <strong>{p.name}</strong>
                <small>{short(p.projectId)}</small>
              </span>
              {roleName(p.role, t)}
              <Icon name="chevron-right" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <Directory
          key={JSON.stringify([props.workspaceId, projectId, tab, project?.role])}
          {...props}
          tab={tab}
          role={project?.role}
          revision={revision}
        />
      )}
      <History key={JSON.stringify([props.workspaceId, projectId, tab])} {...props} tab={tab} />
    </div>
  )
}

function Directory({
  ctx,
  tab,
  projectId,
  t,
  w,
  query,
  role,
  open,
  revision,
  generation,
}: Props & { tab: Section; role?: string; revision: number }) {
  const [rows, setRows] = React.useState<Row[]>([])
  const [search, setSearch] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(true)
  const [version, reload] = React.useReducer((n: number) => n + 1, 0)
  const { title, query: name, empty, icon } = sections[tab]
  const members = tab === 'members',
    inbox = tab === 'invitations'
  const { status, failed } = useLogin(ctx)
  const subject = members && !failed && status?.authenticated ? status.subject : null
  const self = subject && /^[a-f0-9]{64}$/.test(subject) ? rows.find((r) => r.subject === subject) : undefined
  const manage = role === 'admin' || role === 'owner'
  const read = useLatestEvent(query)
  const scope = useReadScope(JSON.stringify([projectId, name, generation, revision, version]))
  React.useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    read(name, inbox ? {} : { projectId })
      .then((result) => {
        if (!Array.isArray(result?.items)) throw Error('INVALID_RESPONSE')
        if (scope.active && live) setRows(result.items)
      })
      .catch((e) => {
        if (!live || !scope.active) return
        setRows([])
        setError(Object.hasOwn(errors, e?.message) ? errors[e.message] : '暂时无法读取，请重试。')
      })
      .finally(() => {
        if (live && scope.active) setBusy(false)
      })
    return () => {
      live = false
    }
  }, [scope, read, inbox, projectId, name])
  const key = search.trim().toLowerCase()
  const filtered = rows.filter(
    (r) =>
      !key ||
      [r.name, r.subject, r.projectId, r.role, roleName(r.role, t), r === self ? t('我') : undefined].some(
        (v) => v?.toLowerCase().includes(key),
      ),
  )
  function action(flow: string, args: Row = {}, style = 'pt-task-link', label = workflows[flow].title) {
    return (
      <button
        type="button"
        className={style}
        disabled={w.busy || busy}
        onClick={() => open(flow, { request: { operation: flow, projectId, ...args } })}
      >
        {t(label)}
      </button>
    )
  }
  const hint = inbox
    ? '显示当前账号收到的所有项目邀请。'
    : !manage
      ? '仅项目所有者和管理员可以管理成员。'
      : '展开成员身份摘要可核对完整标识。'
  return (
    <section className="pm-list" aria-label={t(title)} aria-busy={busy}>
      <div className="pm-row pm-tools">
        <h3>
          {t(title)}
          {!error && (!busy || rows.length > 0) && (
            <span>
              {key ? filtered.length + ' / ' : ''}
              {rows.length}
            </span>
          )}
        </h3>
        {rows.length > 0 && !inbox && (
          <input
            type="search"
            aria-label={t('搜索当前列表')}
            placeholder={t('搜索身份摘要或角色')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        <button type="button" className="pt-task-btn" disabled={busy} onClick={reload}>
          <Icon name="refresh-cw" size={16} />
          {t('刷新')}
        </button>
        {members && manage && !error && action('member-invite', {}, 'pt-task-btn is-primary')}
      </div>
      <p className="pm-note">{t(hint)}</p>
      {busy && (
        <Loading
          t={t}
          shape={rows.length ? 'inline' : 'list'}
          label={t('正在加载{section}…', { section: t(title) })}
        />
      )}
      {error ? (
        <div role="alert" className="pm-feedback pm-error">
          <Icon name="circle-alert" size={18} />
          {t(error)}
          <button type="button" className="pt-task-btn" onClick={reload}>
            {t('重试')}
          </button>
        </div>
      ) : !busy && !filtered.length ? (
        <div role="status" className="pm-feedback">
          <Icon name={icon} size={20} />
          {t(key ? '没有匹配的记录。' : empty)}
          {key && (
            <button type="button" className="pt-task-link" onClick={() => setSearch('')}>
              {t('清除搜索')}
            </button>
          )}
        </div>
      ) : (
        filtered.length > 0 && (
          <table>
            <thead>
              <tr>
                {[members ? '成员身份摘要' : '项目', '项目角色', members ? '邀请状态' : '邀请人', '操作'].map(
                  (label) => (
                    <th scope="col" key={label}>
                      {t(label)}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => {
                const id = members ? r.subject : r.projectId
                const roleLabel = roleName(r.role, t)
                const canEdit = manage && id && ['admin', 'editor', 'viewer'].includes(r.role ?? '')
                const label = members ? short(id) : r.name || short(id)
                return (
                  <tr key={id ?? i}>
                    <td>
                      <div className="pm-identity">
                        <span className="pm-symbol">
                          <Icon name={members && r.role === 'owner' ? 'shield-check' : icon} size={16} />
                        </span>
                        <details>
                          <summary>{label || '—'}</summary>
                          <code>{id}</code>
                          {inbox && r.createdAt && <Facts value={{ createdAt: r.createdAt }} t={t} />}
                        </details>
                        {r === self && <span className="pm-badge pm-self">{t('我')}</span>}
                      </div>
                    </td>
                    <td>
                      <span className="pm-badge">{roleLabel}</span>
                    </td>
                    <td>
                      {members ? (
                        <span
                          className={
                            r.accepted === true ? 'pm-accepted' : r.accepted === false ? 'pm-pending' : ''
                          }
                        >
                          {r.accepted === true ? t('已接受') : r.accepted === false ? t('待接受') : '—'}
                        </span>
                      ) : r.invitedBy ? (
                        <details>
                          <summary>{short(r.invitedBy)}</summary>
                          <code>{r.invitedBy}</code>
                        </details>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <div className="pm-actions">
                        {members ? (
                          canEdit ? (
                            <>
                              {action('member-role', { subject: id }, 'pt-task-link', '修改角色')}
                              {action('member-remove', { subject: id }, 'pt-task-link pm-danger')}
                            </>
                          ) : (
                            '—'
                          )
                        ) : id ? (
                          <>
                            {action(
                              'invitation-answer',
                              { projectId: id, accept: true },
                              'pt-task-link',
                              '接受邀请',
                            )}
                            {action(
                              'invitation-answer',
                              { projectId: id, accept: false },
                              'pt-task-link pm-danger',
                              '拒绝邀请',
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )
      )}
    </section>
  )
}

function History({ tab, projectId, ctx, workspaceId, records, resume, w, t }: Props & { tab: Section }) {
  const [shown, setShown] = React.useState<Row>()
  const result = React.useRef(w.lastResult)
  React.useEffect(() => {
    if (result.current === w.lastResult) return
    result.current = w.lastResult
    setShown(undefined)
    setFailed('')
  }, [w.lastResult])
  const sameSection = (r: Row) =>
    tab === 'invitations'
      ? r.operation === 'invitation-answer'
      : r.projectId === projectId && r.operation?.startsWith('member-')
  const [reading, setReading] = React.useState('')
  const [failed, setFailed] = React.useState('')
  const scoped = records.filter((r) => {
    if (!managementOperations.includes(r.operation ?? '')) return false
    if (r.operation === 'project-create') {
      const created = r.projectId ?? r.observation?.projectId
      return !created || !projectId || created === projectId
    }
    return sameSection(r)
  })
  const receipt = managementReceipt(projectId, w.lastResult, shown)
  async function read(runId: string) {
    setReading(runId)
    setFailed('')
    setShown(undefined)
    try {
      const response = serviceReply(
        await ctx.profile.services.query('posttrain.console.read', { workspaceId, runId }),
      )
      const observation = (response.output ?? response).controls?.detail?.observation
      if (!observation) throw Error('NO_RECEIPT')
      setShown({ projectId, observation, runId })
    } catch {
      setFailed(runId)
    } finally {
      setReading('')
    }
  }
  return (
    <>
      {scoped.length > 0 && (
        <details className="pm-history" open={scoped.some((r) => r.phase === 'prepared') || undefined}>
          <summary>
            <Icon name="history" size={16} />
            {t('管理操作记录')} · {scoped.length}
          </summary>
          {scoped.map((r) => (
            <article key={r.runId}>
              <div className="pm-row">
                <strong>
                  {t(workflows[r.operation ?? ''].title)}
                  {r.name && r.name !== r.operation ? ' · ' + r.name : ''}
                </strong>
                <span>{t(statusLabel(r.phase))}</span>
                {r.phase === 'prepared' ? (
                  <button
                    type="button"
                    disabled={w.busy}
                    className="pt-task-btn"
                    onClick={() => r.runId && resume(r.runId)}
                  >
                    {t('继续确认')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!!reading}
                    className="pt-task-link"
                    onClick={() =>
                      shown?.runId === r.runId ? setShown(undefined) : r.runId && void read(r.runId)
                    }
                  >
                    {reading === r.runId && <Spinner />}
                    {t(
                      reading === r.runId
                        ? '加载回执中…'
                        : shown?.runId === r.runId
                          ? '收起回执'
                          : '查看回执',
                    )}
                  </button>
                )}
              </div>
              {failed === r.runId && (
                <p className="pm-error" role="alert">
                  {t('暂时无法读取回执，请重试。')}
                </p>
              )}
              {shown?.runId === r.runId && (
                <>
                  <Facts value={shown?.observation} t={t} />
                  {r.operation === 'project-create' && (
                    <ReceiptReveal
                      key={r.runId}
                      ctx={ctx}
                      workspaceId={workspaceId}
                      receipt={shown?.observation ?? {}}
                      t={t}
                    />
                  )}
                </>
              )}
            </article>
          ))}
        </details>
      )}
      {receipt &&
        !shown &&
        scoped.some((r) => r.operation === operation(w.lastResult?.structured ?? w.lastResult)) && (
          <Facts value={receipt} t={t} />
        )}
    </>
  )
}
