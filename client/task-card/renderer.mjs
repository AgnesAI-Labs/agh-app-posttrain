const tasks = {
  training: {
    zh: '训练',
    en: 'Training',
    path: 'M12 3 2.5 8 12 13l9.5-5L12 3Zm-9.5 9.2 9.5 5 9.5-5m-19 4.3 9.5 5 9.5-5',
    light: ['#0f766e', '#def3ee'],
    dark: ['#70e1ca', '#143d39'],
  },
  deployment: {
    zh: '部署',
    en: 'Deployment',
    path: 'M12 15V3m-4 4 4-4 4 4M6 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1M7 17h.1m3.4 0h.1',
    light: ['#345dc2', '#e6edff'],
    dark: ['#a3c4ff', '#20375a'],
  },
  evaluation: {
    zh: '评测',
    en: 'Evaluation',
    path: 'M9 4H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3M9 2h6v4H9zM8 13l3 3 5-6',
    light: ['#7144b8', '#efe7ff'],
    dark: ['#ccb1ff', '#402e5b'],
  },
}

const tones = {
  active: { zh: '任务', en: 'task', light: ['#1759a2', '#e4efff'], dark: ['#a3cdff', '#173453'] },
  success: { zh: '结果', en: 'result', light: ['#0f714e', '#ddf5e9'], dark: ['#88e9bd', '#133e33'] },
  failure: { zh: '异常', en: 'issue', light: ['#b12f40', '#ffeaeb'], dark: ['#ffabb2', '#52252e'] },
  neutral: { zh: '状态', en: 'status', light: ['#515968', '#e9ebef'], dark: ['#c6cbd4', '#363b44'] },
}

function element(tag, styles, text) {
  const node = document.createElement(tag)
  Object.assign(node.style, styles)
  if (text !== undefined) node.textContent = text
  return node
}

function taskIcon(task, theme) {
  const [color, background] = task[theme]
  const tile = element('div', {
    color,
    background,
    width: '42px',
    height: '42px',
    borderRadius: '12px',
    display: 'grid',
    placeItems: 'center',
    flexShrink: '0',
  })
  tile.setAttribute('aria-hidden', 'true')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '23')
  svg.setAttribute('height', '23')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', task.path)
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '1.8')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  tile.append(svg)
  return tile
}

const truncate = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }

function taskMeta({ secondary, progress, project }, theme, accent, zh) {
  const meta = element('div', {
    display: 'flex',
    flexWrap: 'wrap',
    alignContent: 'start',
    columnGap: '14px',
    height: '18px',
    overflow: 'hidden',
    marginTop: '3px',
    fontSize: '12px',
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
    color: theme === 'dark' ? '#afb9c7' : '#586375',
  })
  const hasProgress = Number.isFinite(progress) && progress >= 0 && progress <= 100
  if (secondary || hasProgress) {
    // Keep the stage and percentage together. The project drops out first on narrow cards.
    const stage = element('div', {
      display: 'flex',
      alignItems: 'center',
      gap: '7px',
      minWidth: '0',
      maxWidth: '100%',
      color: theme === 'dark' ? '#d5dde8' : '#394657',
    })
    if (secondary) stage.append(element('span', truncate, secondary))
    if (hasProgress) {
      const track = element('span', {
        width: 'clamp(32px, 16vw, 128px)',
        minWidth: '20px',
        height: '5px',
        borderRadius: '5px',
        background: theme === 'dark' ? '#3b4656' : '#e1e7ee',
      })
      track.setAttribute('aria-hidden', 'true')
      track.append(
        element('span', {
          display: 'block',
          width: progress + '%',
          height: '100%',
          borderRadius: 'inherit',
          background: accent,
        }),
      )
      stage.append(
        track,
        element(
          'span',
          {
            color: accent,
            flexShrink: '0',
            fontWeight: '600',
          },
          progress + '%',
        ),
      )
    }
    meta.append(stage)
  }
  meta.append(element('span', truncate, (zh ? '项目 · ' : 'Project · ') + project))
  return meta
}

function renderTask(mount, props, api) {
  const theme = api.readTheme() === 'dark' ? 'dark' : 'light'
  const zh = props.locale === 'zh-CN'
  const task = tasks[props.kind]
  const tone = tones[props.tone]
  const [color, background] = tone[theme]
  for (const node of [document.documentElement, document.body]) {
    Object.assign(node.style, { margin: '0', padding: '0', background: 'transparent', overflow: 'hidden' })
  }

  const row = element('div', {
    height: '72px',
    boxSizing: 'border-box',
    padding: '0 2px',
    display: 'flex',
    alignItems: 'center',
    gap: 'clamp(6px, 3vw, 12px)',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    overflow: 'hidden',
  })
  row.lang = props.locale
  const summary = element('div', { flex: '1', minWidth: '0' })
  const title = props.detail || (zh ? task.zh + tone.zh : task.en + ' ' + tone.en)
  summary.append(
    element(
      'div',
      {
        ...truncate,
        color: theme === 'dark' ? '#f1f5f9' : '#19202b',
        fontSize: '14px',
        lineHeight: '21px',
        fontWeight: '600',
      },
      title,
    ),
    taskMeta(props, theme, task[theme][0], zh),
  )
  const badge = element('div', {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    color,
    background,
    maxWidth: '40%',
    boxSizing: 'border-box',
    flexShrink: '0',
    borderRadius: '999px',
    padding: '4px 10px',
    fontSize: '12px',
    lineHeight: '17px',
    fontWeight: '600',
  })
  badge.append(
    element('span', {
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      background: 'currentColor',
      flexShrink: '0',
    }),
    element('span', truncate, props.status),
  )
  row.append(taskIcon(task, theme), summary, badge)
  mount.replaceChildren(row)
  return () => mount.replaceChildren()
}

export const renderers = {
  '@agh/posttrain-plugin/task-card-zh@1': renderTask,
  '@agh/posttrain-plugin/task-card-en@1': renderTask,
  '@agh/posttrain-plugin/task-card@2': renderTask,
  '@agh/posttrain-plugin/task-card@1': renderTask,
}
