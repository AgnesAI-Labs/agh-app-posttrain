import { readFile } from 'node:fs/promises'

// Compile the exact prompt surfaces sent to the Host and check the budgets before bundling.
export async function compileSkills() {
  const catalog = JSON.parse(await readFile(new URL('../skills/catalog.json', import.meta.url), 'utf8'))
  const boundaries = await readFile(new URL('../skills/references/boundaries.md', import.meta.url), 'utf8')
  const responseStyle = await readFile(
    new URL('../skills/references/response-style.md', import.meta.url),
    'utf8',
  )
  const chartStyle = await readFile(
    new URL('../skills/references/chart-expression.md', import.meta.url),
    'utf8',
  )
  const skills = await Promise.all(
    catalog.map(async ({ name, description, references = [], replyGuide }) => {
      if (!/^posttrain-[a-z-]+$/.test(name)) throw Error('SKILL_NAME_INVALID')
      const source = await readFile(new URL(`../skills/${name}/SKILL.md`, import.meta.url), 'utf8')
      if (!source.startsWith(`---\nname: ${name}\ndescription: ${description}\n---\n`))
        throw Error('SKILL_CATALOG_MISMATCH: ' + name)
      if (replyGuide && !references.includes(replyGuide)) throw Error('SKILL_REPLY_GUIDE_UNPACKAGED: ' + name)
      if (
        new Set(references).size !== references.length ||
        references.some((r) => ['boundaries.md', 'response-style.md', 'chart-expression.md'].includes(r))
      )
        throw Error('DUPLICATE_SKILL_REFERENCE: ' + name)
      const resources = await Promise.all(
        references.map(async (reference) => {
          if (!/^[a-z-]+\.md$/.test(reference)) throw Error('SKILL_REFERENCE_INVALID')
          return readFile(new URL(`../skills/references/${reference}`, import.meta.url), 'utf8')
        }),
      )
      return {
        name,
        description,
        body: [
          source.replace(/^---\n[\s\S]*?\n---\n/, ''),
          ...resources,
          ...(['posttrain-monitor', 'posttrain-compare'].includes(name) ? [chartStyle] : []),
          ...(name === 'posttrain-assist' ? [] : [boundaries]),
        ].join('\n\n'),
      }
    }),
  )
  const replySections = [{ id: 'posttrain:reply-style', order: 182, content: responseStyle }]
  // Direct status reads can bypass skill_read. Supply only the selected task's
  // guidance there, never interpolate a tool argument into the system prompt.
  const watchGuides = { charts: chartStyle }
  for (const [kind, name] of Object.entries({
    monitoring: 'monitor',
    training: 'train',
    evaluation: 'evaluate',
    deployment: 'deploy',
    diagnostics: 'recover',
  })) {
    const guide = catalog.find((entry) => entry.name === 'posttrain-' + name)?.replyGuide
    if (!guide) throw Error('WATCH_GUIDE_MISSING: ' + kind)
    watchGuides[kind] = await readFile(new URL('../skills/references/' + guide, import.meta.url), 'utf8')
  }
  if (Buffer.byteLength(JSON.stringify(replySections)) > 1400) throw Error('REPLY_CONTEXT_TOO_LARGE')
  // Check the shipped prompt surfaces including inlined references, not the developer docs.
  for (const { name, text } of [
    ...skills.map((skill) => ({ name: skill.name, text: skill.description + '\n' + skill.body })),
    ...replySections.map((section) => ({ name: section.id, text: section.content })),
  ]) {
    if (
      /\b[vV]?\d+\.\d+\.\d+\b|(?:Eval|OpenAPI|协议包)\s*\d+\.\d+|^#+ .*(?:增补目录|变更记录|版本更新)/im.test(
        text,
      )
    )
      throw Error('PROMPT_RELEASE_NOTES: ' + name)
  }
  for (const skill of skills) {
    if (Buffer.byteLength(skill.body) > 32768) throw Error('SKILL_BODY_TOO_LARGE: ' + skill.name)
  }
  if (new Set(skills.map((s) => s.name)).size !== skills.length) throw Error('DUPLICATE_SKILL')
  return { skills, watchGuides, replySections }
}
