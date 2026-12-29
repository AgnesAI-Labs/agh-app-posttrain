import { isCptRecipe, thinkingPolicies, thinkingPolicyLabels } from '../contracts/thinking-policy.js'
import { PendingSelect } from './loading.js'
import { createElement as h } from 'react'
import { trainingSelection } from './visual-model.js'
import { recipeIsCustom, matchingRecipes } from './training-recipe.js'
import type { Row } from './view-data.js'
export function RecipeSelector({
  state,
  args,
  busy,
  onSelect,
  onAxis,
  onPolicy,
  onExecution,
  onRefresh,
  t,
}: {
  state: Row
  args: Row
  busy: boolean
  onSelect: (id?: string) => void
  onPolicy: (policy: string) => void
  onAxis: (key: string, value?: string) => void
  onExecution: (recipe?: Row) => void
  onRefresh: () => void
  t: import('./messages.js').Copy
}) {
  const { catalog, recipes, recipe } = trainingSelection(state, args),
    custom = (!args.recipeId || !!recipe) && recipeIsCustom(args, recipe),
    status = state.evaluationOptions?.list_training_recipes
  const source = recipes.find((r: Row) => r.recipeId === (args.recipeSourceId ?? args.recipeId)),
    name = source?.name ?? source?.recipeId ?? args.recipeSourceId
  const objective = args.trainingObjective ?? recipe?.trainingObjective ?? '',
    method = args.updateMethod ?? recipe?.updateMethod ?? ''
  const matches = matchingRecipes({ ...args, trainingObjective: objective, updateMethod: method }, recipes)
  if (['loading', 'unavailable', 'cold'].includes(status ?? '')) {
    const loading = status === 'loading'
    const message = status === 'cold' ? '平台暂未返回训练配方，配置已保留。请稍后重试。' : '读取失败，请重试'
    return h(
      'section',
      { 'aria-label': t('训练配方设置') },
      h(
        'div',
        { className: 'pt-studio-field' },
        h('label', { htmlFor: 'pt-training-recipe' }, t('训练配方')),
        h(
          PendingSelect,
          { pending: loading },
          h(
            'select',
            { id: 'pt-training-recipe', disabled: true },
            h('option', { value: '' }, t(loading ? '正在读取项目资源…' : '读取失败，请重试')),
          ),
        ),
        loading ? null : h('small', { role: 'status' }, t(message)),
        args.recipeId
          ? h('small', null, t('已保留上次选择 {name}，等待读取最新配方。', { name: name ?? args.recipeId }))
          : null,
      ),
      h(
        'button',
        { type: 'button', className: 'pt-task-link', disabled: busy || loading, onClick: onRefresh },
        t(loading ? '刷新配方' : '重试读取配方'),
      ),
    )
  }
  const placeholder = !recipes.length ? '暂无可用配方，请刷新' : '请选择训练配方'
  const option = (value: string, label: string, enabled: boolean) =>
    h(
      'option',
      { key: value, value, disabled: !enabled, className: enabled ? undefined : 'pt-locked-option' },
      enabled ? label : label + '  🔒',
    )
  const axis = (key: 'trainingObjective' | 'updateMethod', label: string, value: string, values: string[]) =>
    h(
      'div',
      { className: 'pt-studio-field', key },
      h('label', { htmlFor: `pt-recipe-${key}` }, t(label)),
      h(
        'select',
        {
          id: `pt-recipe-${key}`,
          value,
          disabled: busy || status === 'loading',
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
            onAxis(key, e.target.value || undefined),
        },
        h('option', { value: '' }, t('请选择')),
        ...values.map((v) =>
          option(
            v,
            v,
            recipes.some(
              (r) =>
                r[key] === v &&
                (key === 'trainingObjective' || !objective || r.trainingObjective === objective),
            ),
          ),
        ),
      ),
    )
  return h(
    'section',
    { 'aria-label': t('训练配方设置') },
    h(
      'div',
      { className: 'pt-studio-field' },
      h('label', { htmlFor: 'pt-training-recipe' }, t('训练配方')),
      h(
        'select',
        {
          id: 'pt-training-recipe',
          value: custom ? '__custom__' : (args.recipeId ?? ''),
          disabled: busy || status === 'loading',
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
            onSelect(e.target.value || undefined),
        },
        h('option', { value: '' }, t(placeholder)),
        custom
          ? h(
              'option',
              { value: '__custom__', disabled: true },
              name ? t('自定义（基于 {name}）', { name }) : t('自定义配置'),
            )
          : null,
        ...catalog.map((r) => option(r.recipeId, r.name ?? r.recipeId, recipes.includes(r))),
      ),
      h('small', null, t('配方会带入配置；训练目标、更新方式和参数均可调整，修改后显示自定义。')),
    ),
    h(
      'div',
      { className: 'pt-task-actions' },
      h(
        'button',
        {
          type: 'button',
          className: 'pt-task-link',
          disabled: busy || status === 'loading',
          onClick: onRefresh,
        },
        t('刷新配方'),
      ),
      source
        ? h(
            'button',
            {
              type: 'button',
              className: 'pt-task-link',
              disabled: busy || !custom,
              onClick: () => onSelect(source.recipeId ?? undefined),
            },
            t('重置为配方配置'),
          )
        : null,
    ),
    h(
      'div',
      { className: 'pt-task-form-grid' },
      axis('trainingObjective', '训练目标', objective, [
        ...new Set<string>(catalog.map((r: Row) => r.trainingObjective).filter((s): s is string => !!s)),
      ]),
      axis('updateMethod', '参数更新方式', method, [
        ...new Set<string>(
          catalog
            .filter((r: Row) => !objective || r.trainingObjective === objective)
            .map((r: Row) => r.updateMethod)
            .filter((s): s is string => !!s),
        ),
      ]),
    ),
    recipe && !isCptRecipe(recipe.recipeId, objective)
      ? h(
          'div',
          { className: 'pt-studio-field' },
          h('label', { htmlFor: 'pt-thinking-policy' }, t('思考策略')),
          h(
            'select',
            {
              id: 'pt-thinking-policy',
              value: args.thinkingPolicy ?? 'inherit',
              disabled: busy,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => onPolicy(event.target.value),
            },
            ...thinkingPolicies.map((policy) =>
              h('option', { key: policy, value: policy }, t(thinkingPolicyLabels[policy])),
            ),
          ),
        )
      : null,
    matches.length > 1
      ? h(
          'div',
          { className: 'pt-studio-field' },
          h('label', { htmlFor: 'pt-execution-recipe' }, t('执行配方')),
          h(
            'select',
            {
              id: 'pt-execution-recipe',
              value: args.recipeId ?? '',
              disabled: busy,
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
                onExecution(matches.find((r: Row) => r.recipeId === e.target.value)),
            },
            h('option', { value: '' }, t('多个配方符合此组合，请选择执行配方')),
            ...matches.map((r: Row) =>
              h('option', { key: r.recipeId, value: r.recipeId }, r.name ?? r.recipeId),
            ),
          ),
        )
      : null,
    h(
      'dl',
      { className: 'pt-recipe-summary' },
      h('div', null, h('dt', null, t('数据格式')), h('dd', null, recipe?.datasetFormat ?? '—')),
      custom && recipe ? h('div', null, h('dt', null, t('执行配方')), h('dd', null, recipe.recipeId)) : null,
    ),
    !recipe && objective && method
      ? h(
          'p',
          { role: 'status', className: 'pt-task-notice' },
          t(
            matches.length
              ? '多个配方符合此组合，请选择执行配方'
              : '当前项目没有此组合的可执行配方，请调整选择。',
          ),
        )
      : null,
    args.recipeId && !recipe
      ? h(
          'p',
          { role: 'alert', className: 'pt-task-notice' },
          t('所选训练配方当前不可用，请刷新或重新选择。'),
        )
      : null,
  )
}
