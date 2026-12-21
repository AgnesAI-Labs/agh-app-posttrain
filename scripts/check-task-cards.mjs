import { hostRoot } from './sdk.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { parseNavigationCardPayload } from '@agnes/protocol'
import { taskCard } from '../src/task-navigation.ts'
import descriptor from '../client/task-card/agnes.client.json' with { type: 'json' }

const host = hostRoot
const { chromium } = createRequire(join(host, 'package.json'))('@playwright/test')
const output = await mkdtemp(join(tmpdir(), 'posttrain-navigation-'))
const archive = process.argv[2]
const fromArchive = (path) =>
  execFileSync('tar', ['-xOzf', archive, 'package/client/task-card/' + path], { encoding: 'utf8' })
if (archive) assert.deepEqual(JSON.parse(fromArchive('agnes.client.json')), descriptor)
const renderer = archive
  ? fromArchive('renderer.mjs')
  : await readFile(new URL('../client/task-card/renderer.mjs', import.meta.url), 'utf8')
const tokens = await readFile(join(host, 'packages/web/public/styles/01-tokens.css'), 'utf8')
const defs = descriptor.client.intelligentComponents
const projectId = 'd2824b71-1234-4123-8234-567890123456'
// Optional trusted local replay file. Use field-selected observations with no identifiers.
const cases = process.argv[3]
  ? JSON.parse(await readFile(process.argv[3], 'utf8'))
  : [
      [
        'training',
        'tracking',
        'running',
        {
          progress: { unit: 'steps', completed: 14, total: 40 },
          metricSummaries: [{ metric: 'Loss', latest: { step: 14, value: 0.33 } }],
        },
        '14 / 40 步 · Loss 0.33',
        'zh-CN',
        35,
        '训练步数',
      ],
      [
        'deployment',
        'tracking',
        'preparing',
        { phase: 'preparing', gpuModel: 'A100', gpuCount: 2, progress: { unit: 'bytes', percent: 42 } },
        'A100 × 2',
        'zh-CN',
        42,
        '权重传输',
      ],
      [
        'evaluation',
        'tracking',
        'queued',
        { progress: { unit: 'cases', completed: 0, total: 30 } },
        '0 / 30 题',
        'zh-CN',
        0,
        '评测进度',
      ],
      ['training', 'tracking', 'running', {}, 'Tracking'],
      [
        'training',
        'finished',
        'succeeded',
        { trainer_summary: { global_step: 120, last_loss: 0.8421 } },
        '第 120 步 · Loss 0.8421',
        'zh-CN',
      ],
      ['deployment', 'finished', 'ready', { gpuCount: 2 }, '2 张 GPU', 'zh-CN'],
      [
        'evaluation',
        'finished',
        'completed',
        { summaryMetrics: { score: 87.5, caseCount: 80 } },
        '得分 87.5 · 80 题',
        'zh-CN',
      ],
      ['deployment', 'finished', 'failed', {}, 'Failed'],
      ['evaluation', 'finished', 'cancelled', {}, 'Cancelled', 'en'],
    ]
const cards = cases.map(([kind, event, state, facts, , locale], i) => {
  const taskId = 'a7890e' + i.toString(16).padStart(2, '0') + '-1234-4123-8234-567890123456'
  const card = taskCard({ kind, projectId, taskId }, event, state, locale, facts)(true)
  assert.equal(parseNavigationCardPayload(card, { declarations: defs }).ok, true)
  return card
})
// Exercise the public host shell with the plugin's actual module in isolated, read-only frames.
const bundle = await build({
  absWorkingDir: host,
  stdin: {
    resolveDir: join(host, 'packages/web-client'),
    loader: 'jsx',
    contents: `
import React from 'react'
import {createAntdRoot as createRoot,NavigationDetailCard} from '@agnes/web-ui'
import '@agnes/web-ui/components.css'
import '@agnes/web-ui/intelligent-ui.css'
function Frame({component,surface}) {
  const srcDoc = window.makeFrame(component.kind,surface.data[component.dataKey])
  return <iframe sandbox="allow-scripts" className="agnes-custom-ui-frame" tabIndex={-1} inert="" srcDoc={srcDoc}/>
}
window.opened=[]
createRoot(document.querySelector('main')).render(window.cards.map(({surface,navigation})=>
  <NavigationDetailCard key={surface.id} surface={surface} navigationLabel={navigation.label}
   renderCustom={Frame} onOpen={()=>window.opened.push(navigation.selection)}/>))
`,
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  external: ['/brand-mark.png'],
  outdir: 'out',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
const browser = await chromium.launch({ headless: true })
try {
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 }, colorScheme: theme })
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    await page.setContent(
      '<!doctype html><html lang="zh-CN" class="' + theme + '"><body><main></main></body></html>',
    )
    await page.addStyleTag({
      content:
        tokens +
        '\n' +
        bundle.outputFiles.find((f) => f.path.endsWith('.css')).text +
        'body{background:var(--agnes-bg-surface);font-family:system-ui;margin:0}main{display:grid;gap:14px;max-width:850px;margin:auto;padding:20px}*{box-sizing:border-box}',
    })
    await page.evaluate(
      ({ cards, renderer, theme }) => {
        window.cards = cards
        window.makeFrame = (kind, props) =>
          '<!doctype html><html style="color-scheme:' +
          theme +
          '"><body style="color-scheme:light dark;background:Canvas"><div id="mount"></div><script type="module">' +
          renderer +
          '\nrenderers[' +
          JSON.stringify(kind) +
          '](document.querySelector("#mount"),' +
          JSON.stringify(props).replaceAll('<', '\\u003c') +
          ',{readTheme:()=>' +
          JSON.stringify(theme) +
          '})</script>'
      },
      { cards, renderer, theme },
    )
    await page.addScriptTag({
      type: 'module',
      content: bundle.outputFiles.find((f) => f.path.endsWith('.js')).text,
    })
    const frames = page.locator('iframe')
    for (const [i, card] of cards.entries()) {
      const component = card.surface.components[0]
      assert.equal(
        component.kind,
        cases[i][5] === 'zh-CN'
          ? '@agh/posttrain-plugin/task-card-zh@1'
          : '@agh/posttrain-plugin/task-card-en@1',
      )
      assert.equal(
        component.fallback,
        cases[i][5] === 'zh-CN' ? '请打开工作台查看任务详情。' : 'Open the workbench for task details.',
      )
      const frame = frames.nth(i).contentFrame()
      await frame.getByText(cases[i][4], { exact: true }).waitFor({ timeout: 5000 })
      const [, , , , , , percent, secondary] = cases[i]
      const summary = card.surface.data.summary
      assert.equal(summary.progress, percent ?? undefined)
      if (percent != null) await frame.getByText(percent + '%', { exact: true }).waitFor({ timeout: 2000 })
      if (secondary) await frame.getByText(secondary, { exact: true }).waitFor({ timeout: 2000 })
      assert.equal(
        await frame
          .locator('body')
          .evaluate((b) =>
            [...b.querySelectorAll('span,div')].some(
              (e) => e.style.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth,
            ),
          ),
        false,
      )
      assert.deepEqual(
        await frame
          .locator('body')
          .evaluate((body) => [
            getComputedStyle(body).backgroundColor,
            getComputedStyle(document.documentElement).colorScheme,
          ]),
        ['rgba(0, 0, 0, 0)', theme],
      )
      const size = await frame
        .locator('body')
        .evaluate((body) => [
          innerHeight,
          body.scrollHeight,
          body.scrollWidth <= innerWidth,
          body.querySelectorAll('button,input,a').length,
        ])
      assert.deepEqual(size, [72, 72, true, 0])
      await frames.nth(i).scrollIntoViewIfNeeded()
      const box = await frames.nth(i).boundingBox()
      const hit = await page.evaluate(
        ({ x, y, width }) => document.elementFromPoint(x + width / 2, y + 36)?.closest('button')?.className,
        { ...box },
      )
      assert.match(hit ?? '', /agnes-navigation-card-trigger/)
      await page.mouse.click(box.x + box.width / 2, box.y + 36)
    }
    assert.deepEqual(
      await page.evaluate(() => window.opened),
      cards.map((card) => card.navigation.selection),
    )
    assert.deepEqual(errors, [])
    // Off-screen sandboxed frames may not be painted in a full-page capture.
    await page.mouse.move(0, 0)
    await page.setViewportSize({
      width: 1440,
      height: await page.locator('main').evaluate((el) => el.scrollHeight),
    })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await page.locator('main').screenshot({ path: join(output, theme + '.png') })
    await page.close()
  }
  console.log({ output, themes: 2, cases: cards.length })
} finally {
  await browser.close()
}
