import css from './workbench.css'
type Row = Record<string, any>
type DisplayApi = { readLocale(): 'en' | 'zh-CN'; readTheme(): 'light' | 'dark' }

/** Sandboxed, display-only module. All business strings remain text; there are no network or action calls. */
export const renderers = {
  '@agh/posttrain-plugin/workbench@1'(mount: HTMLElement, props: { components: Row[]; data: Row }, api: DisplayApi) {
    const doc = mount.ownerDocument, zh = api.readLocale() === 'zh-CN'
    const node = (tag: string, className = '', text?: unknown) => {
      const el = doc.createElement(tag); el.className = className
      if (text !== undefined) el.textContent = String(text)
      return el
    }
    const root = node('section', 'pt-workbench'); root.dataset.theme = api.readTheme()
    root.setAttribute('aria-label', zh ? '后训练流程与指标' : 'Post-training workflow and metrics')
    // Own a constructed sheet inside the opaque document; never inject style tags or touch the parent.
    const sheet = new doc.defaultView!.CSSStyleSheet(); sheet.replaceSync(css)
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
    const statusNames: Row = zh ? { completed: '已完成', failed: '失败', running: '进行中', queued: '等待中', unknown: '结果待确认', paused: '已暂停', cancelled: '已取消', pending: '未开始' }
      : { completed: 'Completed', failed: 'Failed', running: 'Running', queued: 'Waiting', unknown: 'Awaiting confirmation', paused: 'Paused', cancelled: 'Cancelled', pending: 'Pending' }
    const table = (headers: unknown[], rows: unknown[][]) => {
      const wrapper = node('div', 'pt-table'), table = node('table'), head = node('thead'), tr = node('tr')
      for (const label of headers) { const th = node('th', '', label); th.setAttribute('scope', 'col'); tr.append(th) }
      head.append(tr); table.append(head)
      const body = node('tbody')
      for (const values of rows) { const row = node('tr'); for (const value of values) row.append(node('td', '', value)); body.append(row) }
      table.append(body); wrapper.append(table); return wrapper
    }
    const svgNode = (tag: string, attributes: Row, text?: string) => {
      const el = doc.createElementNS('http://www.w3.org/2000/svg', tag)
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value))
      if (text !== undefined) el.textContent = text
      return el
    }
    for (const component of props.components) {
      const value = props.data[component.dataKey]
      if (component.title) root.append(node('h3', '', component.title))
      if (component.kind === 'status') {
        const state = node('div', 'pt-state'); state.append(node('span', 'pt-dot'), node('span', '', value)); root.append(state)
      } else if (component.kind === 'steps' && Array.isArray(value)) {
        root.append(node('p', 'pt-count', zh ? `${value.length} 条记录` : `${value.length} records`))
        const list = node('ol', 'pt-steps')
        for (const [index, step] of value.entries()) {
          const status = Object.hasOwn(statusNames, step.status) ? step.status : ({ done: 'completed', error: 'failed', active: 'running', pending: 'pending' } as Row)[step.state] ?? 'unknown'
          const item = node('li', 'pt-step'); item.dataset.status = status; item.dataset.stepId = step.id
          const details = step.details ? node('details') as HTMLDetailsElement : undefined
          if (details) details.dataset.key = `${component.id}/${step.id}`
          const row = node(details ? 'summary' : 'div', 'pt-row')
          const arrow = node('span', 'pt-arrow', details ? '›' : ''); arrow.setAttribute('aria-hidden', 'true')
          row.append(arrow, node('span', 'pt-index', zh ? `第 ${index + 1} 步` : `Step ${index + 1}`))
          const copy = node('span', 'pt-copy'); copy.append(node('span', 'pt-label', step.label))
          if (step.description) { const preview = node('span', 'pt-preview', step.description); preview.title = step.description; copy.append(preview) }
          const end = node('span', 'pt-end'), icon = node('span', 'pt-icon', ({ completed: '✓', failed: '!', queued: '◷', unknown: '?', paused: 'Ⅱ', cancelled: '−', pending: '◷' } as Row)[status] ?? '')
          icon.dataset.status = status; icon.setAttribute('role', 'img'); icon.setAttribute('aria-label', statusNames[status]); icon.title = statusNames[status]; end.append(icon)
          // Only show actual offset timestamps; missing time stays absent.
          if (typeof step.checkedAt === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(step.checkedAt) && Number.isFinite(Date.parse(step.checkedAt))) {
            const time = node('time', 'pt-time') as HTMLTimeElement; time.dateTime = step.checkedAt
            time.textContent = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en', { hour: '2-digit', minute: '2-digit' }).format(new Date(step.checkedAt))
            time.title = step.checkedAt; end.append(time)
          }
          row.append(copy, end)
          if (details) { details.append(row, node('p', 'pt-detail', step.details)); item.append(details) } else item.append(row)
          list.append(item)
        }
        root.append(list)
      } else if (component.kind === 'detail-card' && value) {
        const fields = node('dl', 'pt-fields')
        for (const field of component.fields ?? []) {
          const raw = value[field.key], text = typeof raw === 'number' ? new Intl.NumberFormat(zh ? 'zh-CN' : 'en', { maximumSignificantDigits: 6 }).format(raw) : raw ?? '—'
          const fieldNode = node('div', 'pt-field'); fieldNode.append(node('dt', '', field.label ?? field.key), node('dd', '', text)); fieldNode.title = String(raw ?? '')
          fields.append(fieldNode)
        }
        root.append(fields)
      } else if (component.kind === 'progress' && value) {
        const block = node('label', 'pt-progress'); block.append(node('span', '', value.label))
        if (Number.isFinite(value.value) && Number.isFinite(value.total) && value.total > 0) {
          const progress = doc.createElement('progress'); progress.max = value.total; progress.value = Math.min(value.total, Math.max(0, value.value)); progress.setAttribute('aria-label', String(value.label))
          block.append(progress, node('span', '', `${Math.round(progress.value / value.total * 100)}%`))
        }
        root.append(block)
      } else if (component.kind === 'chart' && Array.isArray(value)) {
        for (const series of component.series ?? []) {
          const points = value.filter(row => Number.isFinite(row[series.key]))
          if (!points.length) continue
          const figure = node('figure', 'pt-chart'), svg = svgNode('svg', { viewBox: '0 0 500 210', role: 'img', 'aria-label': `${component.title ?? series.label} · ${points.length} ${zh ? '个观测点' : 'observations'}` })
          const values = points.map(row => Number(row[series.key])), min = Math.min(...values), max = Math.max(...values), range = max - min || Math.max(Math.abs(max) * 0.1, 1)
          const positions = points.map(point => Number(point[component.categoryKey])), first = Math.min(...positions), last = Math.max(...positions)
          const numericAxis = positions.every(Number.isFinite) && last > first
          const low = min - range * 0.1, high = max + range * 0.1
          const x = (i: number) => 50 + (points.length === 1 ? 210 : (numericAxis ? (positions[i] - first) / (last - first) : i / (points.length - 1)) * 430)
          const y = (v: number) => 175 - (v - low) / (high - low) * 155
          for (const ratio of [0, 0.5, 1]) {
            const v = low + (high - low) * ratio, yy = y(v)
            svg.append(svgNode('line', { x1: 48, x2: 485, y1: yy, y2: yy, class: 'grid' }), svgNode('text', { x: 42, y: yy + 4, 'text-anchor': 'end', class: 'axis' }, String(Number(v.toPrecision(3)))))
          }
          svg.append(svgNode('polyline', { points: points.map((point, i) => `${x(i)},${y(point[series.key])}`).join(' '), class: 'line' }))
          for (const [i, point] of points.entries()) {
            const circle = svgNode('circle', { cx: x(i), cy: y(point[series.key]), r: 3 }); circle.append(svgNode('title', {}, `${point[component.categoryKey]} · ${series.label}: ${point[series.key]}`)); svg.append(circle)
          }
          for (const i of points.length === 1 ? [0] : [0, points.length - 1]) svg.append(svgNode('text', { x: x(i), y: 200, 'text-anchor': 'middle', class: 'axis' }, String(points[i][component.categoryKey])))
          figure.append(svg)
          const data = node('details'); data.dataset.key = `${component.id}/${series.key}`; data.append(node('summary', '', zh ? '查看观测数据' : 'View observations'), table([component.categoryKey, series.label], points.map(point => [point[component.categoryKey], point[series.key]]))); figure.append(data); root.append(figure)
        }
      } else if (component.kind === 'table' && Array.isArray(value)) root.append(table((component.columns ?? []).map((column: Row) => column.label), value.map(row => component.columns.map((column: Row) => row[column.key]))))
      else if (component.kind === 'text' && typeof value === 'string') root.append(node('p', '', value))
    }
    mount.replaceChildren(root)
    return () => { mount.replaceChildren(); doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(item => item !== sheet) }
  },
}
