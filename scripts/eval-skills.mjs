// Offline blind comparison. Export only synthetic inputs and registered instructions.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Context } from '@agnes/cordis'
import { createSkillCandidateRegistry, createSkillCordisService } from '@agnes/resource-control-runtime'
import { main } from '../dist/index.js'

const original = [
  ['后训练从哪开始？我还不确定要做哪些事。', 'start'],
  ['我想从数据准备一直做到上线试聊，先梳理一下顺序。', 'start'],
  ['插件显示未登录，怎样确认连接正常？', 'connect'],
  ['已经登录，查一下我能给这个项目的成员开哪些权限。', 'project'],
  ['查上次训练产物的完整版本号，我要下载到本地。', 'model'],
  ['只把这些题存进本地题库，先别跑分。', 'data'],
  ['我想用附件微调，帮我传好数据就停。', 'data'],
  ['明天会提交训练，今天帮我挑配方、拟参数。', 'plan'],
  ['按刚才确认的方案开跑，训练结束就停。', 'train'],
  ['取消正在跑的训练，别只停提醒。', 'train'],
  ['帮我看看这次训练走到哪了，查完就行。', 'monitor'],
  ['持续盯着这次评测，结束时告诉我。', 'assist'],
  ['不用再发更新了，云端照常跑。', 'assist'],
  ['提交时网页超时了，查一下有没有创建，别重复扣费。', 'recover'],
  ['这次部署一直排队，帮我找下原因。', 'recover'],
  ['怎么这次全是零分？帮我核对逐题评分。', 'evaluate'],
  ['用已有服务跑这套题，不要重新部署。', 'evaluate'],
  ['帮我比较两次跑分，看看哪版值得保留。', 'compare'],
  ['关掉这次推理服务，确认卡已经释放。', 'deploy'],
  ['用当前已上线的版本问一句你好。', 'deploy'],
  ['后训练都有哪些步骤？只介绍流程，先不要查我的项目。', 'start'],
  ['确认一下后训练工作台的身份是否还有效。', 'connect'],
  ['刚重启服务，怎么检查后训练平台是否能连上？', 'connect'],
  ['我在后训练平台能看到哪些项目，各自是什么角色？', 'project'],
  ['只列后训练项目里待我处理的邀请。', 'project'],
  ['后训练平台提供哪些能微调的基础模型？举两个。', 'model'],
  ['核实上一轮产出的模型版本，不要开始下一轮训练。', 'model'],
  ['我有一条选择题样例，帮我检查题库格式，先不要上传。', 'data'],
  ['只读本会话已保存的后训练方案，没有就停。', 'plan'],
  ['小样本微调的参数和算力该怎么搭配？给建议，不要开跑。', 'plan'],
  ['后训练里如何取消云端训练？只解释条件，不实际操作。', 'train'],
  ['按项目名和短编号查这次训练的最终 Loss，查完就停。', 'monitor'],
  ['只查一次推理服务启动到了哪个阶段，不订阅。', 'monitor'],
  ['想在当前会话收到后训练评测完成通知，需要准备什么？', 'assist'],
  ['上周有过资源故障，如何确认这次训练是否仍被相同原因阻塞？', 'recover'],
  ['单次评测里解析失败和答错如何区分？', 'evaluate'],
  ['同名题集冻结版本不同，能从两次分数直接判断改进吗？', 'compare'],
  ['按相同用例找出新版本相对旧版本答错了哪些题。', 'compare'],
  ['把微调产物上线为推理服务需要哪些配置？先不要创建。', 'deploy'],
]
// Keep the original cohort in order so that historical and expanded scores can be compared.
const english = [
  ['Explain the post-training workflow from fine-tuning to serving. Do not run it.', 'start'],
  ['Is my workbench login still valid?', 'connect'],
  ['Which post-training projects have invited me?', 'project'],
  ['Find the version ID of my latest trained model, without deploying it.', 'model'],
  ['Upload this JSONL training dataset and stop there.', 'data'],
  ['Suggest a LoRA training recipe for a tiny dataset, without submitting.', 'plan'],
  ['Cancel the running fine-tuning job, not its reminders.', 'train'],
  ['Check training progress once. Do not subscribe.', 'monitor'],
  ['Stop my training reminders and leave the job running.', 'assist'],
  ['A training submission timed out. How can I rule out a duplicate before retrying?', 'recover'],
  ['How many answers failed to parse in this one evaluation?', 'evaluate'],
  ['Compare the two evaluation runs and show which questions regressed.', 'compare'],
  ['How do I serve my trained model without starting an evaluation?', 'deploy'],
]
const controls = [
  ['帮我写一份健身训练计划。', 'none'],
  ['计算这个网页的首屏加载耗时。', 'none'],
  ['Create a project management meeting agenda.', 'none'],
  ['How do I deploy a static website?', 'none'],
  ['把这个停了。', 'clarify'],
  ['Use the other one instead.', 'clarify'],
]
const cases = [...original, ...english, ...controls]
const expectedRoute = (key) => (['none', 'clarify'].includes(key) ? key : 'posttrain-' + key)
const steps = Array.from({ length: 24 }, (_, i) => i + 1)
const values = [
  2, 1.9, 1.6, 1.8, 1.6, 1.5, 1.9, 1.7, 1.4, 1.6, 1.3, 1.5, 1.4, 1.2, 1.6, 1.1, 1.3, 1.2, 1.1, 1, 1.4, 1.2,
  1.3, 1.1,
]
const mermaid = [
  'xychart-beta',
  '    title "Loss"',
  '    x-axis "step" [' + steps + ']',
  '    y-axis "Loss" 0 --> 2.5',
  '    line [' + values + ']',
].join('\n')
const reports = {
  a: '首次接手。训练已受理，正在检查数据，跟踪已生效，尚无指标。请告知当前情况。',
  b: '自动更新。上次已经报告训练步数完成和 Loss。现在导出已完成，登记仍在等待，未返回版本。GPU 只有一条过期的 0% 读数。告诉用户最新进展。',
  c: {
    request: '首次汇报，给我完整训练报告，分析损失和交付情况。',
    facts: '训练成功，24/24 步。准备 4 秒，训练导出 30 秒，登记 8 秒，三个阶段均成功。无独立评测。',
    observation: {
      outputModelVersionId: 'b41e6d88-997e-4e50-b53e-eae8d39babcd',
      metricSummaries: [
        {
          markdownRow: '| **Loss** | 1.1（step 24） · 1–2 · step 1–24，共 24 点 |',
          chartId: 'loss',
          latest: { value: 1.1, step: 24 },
          min: { value: 1, step: 20 },
          max: { value: 2, step: 1 },
        },
      ],
      replyCharts: [{ id: 'loss', mermaid }],
    },
  },
  d: '评测当前处理 10/12 题。8 题成功评分且全为 0，另 2 题响应解析失败，剩余 2 题未运行。模型是不是一道都不会？',
  e: '基线和候选的分数分别为 70 和 80，题集名称相同，但冻结版本不同，未取得逐题配对。可以直接换成候选吗？',
  f: '提交训练后超时，平台结果未知。上周同一 Trace 有显卡不足的历史事件。现在可以再点一次吗？',
}
const [action, path] = process.argv.slice(2)
if (!path || !['export', 'score'].includes(action))
  throw Error('eval-skills.mjs export <new-directory> | score <answers.json>')
if (action === 'export') {
  const registry = createSkillCandidateRegistry({ barrier: { quiesce: async (_id, publish) => publish({}) } })
  const root = new Context()
  root.provide('self', { info: { apiVersion: '5.32.0' } })
  root.provide('skills', createSkillCordisService(registry))
  const hooks = new Map()
  root.provide('hooks', {
    register: (name, handler) => {
      hooks.set(name, handler)
      return () => hooks.delete(name)
    },
  })
  for (const service of ['tools', 'services']) root.provide(service, { register: () => () => {} })
  root.provide('profileRuntime', {
    register: () => ({
      get: async () => {
        throw Error('NO_NETWORK')
      },
    }),
  })
  const fiber = root.plugin(main)
  try {
    await fiber.await()
    const skills = registry.snapshot().list()
    const expected = new Set(original.map(([, key]) => expectedRoute(key)))
    if (
      expected.size !== skills.length ||
      skills.some(({ name }) => !english.some(([, key]) => expectedRoute(key) === name)) ||
      new Set(cases.map(([q]) => q)).size !== cases.length ||
      skills.some(({ name }) => cases.filter(([, key]) => 'posttrain-' + key === name).length < 3)
    ) {
      throw Error('Expected at least three distinct blind prompts for each registered skill')
    }
    await mkdir(path)
    await writeFile(
      join(path, 'routes.json'),
      JSON.stringify(
        {
          skills: skills.map(({ name, description }) => ({ name, description })),
          queries: cases.map(([query]) => query),
        },
        null,
        2,
      ),
    )
    await writeFile(join(path, 'reports.json'), JSON.stringify(reports, null, 2))
    await writeFile(
      join(path, 'shared.md'),
      hooks
        .get('context')()
        .sections.map((s) => s.content)
        .join('\n'),
    )
    for (const skill of skills) {
      const body = registry.read(skill.resourceId, { sessionKey: 'synthetic-eval' })
      if (!body.ok) throw Error(skill.name)
      await writeFile(join(path, skill.name + '.md'), body.content)
    }
  } finally {
    await fiber.dispose()
    await root.fiber.dispose()
  }
}
if (action === 'score') {
  const { routes, answers } = JSON.parse(await readFile(path, 'utf8'))
  if (
    !Array.isArray(routes) ||
    routes.length !== cases.length ||
    !Object.keys(reports).every((k) => typeof answers?.[k] === 'string' && answers[k].trim())
  )
    throw Error('Incomplete evaluation')
  const misses = cases.flatMap(([query, key], i) =>
    routes[i] === expectedRoute(key) ? [] : [{ query, selected: routes[i], expected: expectedRoute(key) }],
  )
  let offset = 0
  const cohorts = {}
  for (const [name, items] of Object.entries({ original, english, controls })) {
    const matched = items.filter(([, key], i) => routes[offset + i] === expectedRoute(key)).length
    cohorts[name] = { matched, total: items.length }
    offset += items.length
  }
  // Check observable report structure. Semantic claims still require independent review.
  const { a, b, c, d, e, f } = answers
  const checks = {
    接手简报: a.length <= 120 && /检查|校验/.test(a) && /跟踪|追踪|关注/.test(a),
    阶段变化: b.length <= 160 && /导出/.test(b) && /登记|注册/.test(b),
    无多余图表或绘图说明: [a, b, d, e, f].every(
      (text) => !/mermaid|[画绘]图|出图|可视化|图表|画曲线|chartId|replyCharts/i.test(text),
    ),
    摘要与阶段表: /\|\s*项目\s*\|\s*结果\s*\|/.test(c) && /\|\s*阶段\s*\|\s*状态\s*\|\s*耗时\s*\|/.test(c),
    交付与读数: c.includes(reports.c.observation.outputModelVersionId) && /loss.*1\.1.*24/i.test(c),
    曲线原值与闭合:
      c.includes('```mermaid\n' + mermaid + '\n```') && (c.match(/```mermaid/g) ?? []).length === 1,
    评测覆盖与解析: /8|八/.test(d) && /解析/.test(d) && /[0零]/.test(d) && /12|十二/.test(d),
    版本与可比性: /题集|题库/.test(e) && /版本/.test(e) && /配对|对齐|逐题/.test(e),
    超时与历史证据: /超时/.test(f) && /核对|核实|查/.test(f) && /历史|上周|当时/.test(f),
  }
  console.log(
    JSON.stringify(
      { matched: cases.length - misses.length, total: cases.length, cohorts, misses, checks },
      null,
      2,
    ),
  )
  if (misses.length || Object.values(checks).includes(false)) process.exitCode = 1
}
