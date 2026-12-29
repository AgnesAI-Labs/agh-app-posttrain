import { isCptRecipe } from '../contracts/thinking-policy.js'
/** A custom label never substitutes for a project-advertised execution recipe. */
import type { Row } from './view-data.js'
export const trainingOptionKeys = [
  'learning_rate',
  'num_train_epochs',
  'per_device_train_batch_size',
  'max_steps',
  'lora_rank',
] as const
export function recipeDefaults(recipe: Row | undefined): Row {
  if (!recipe) return {}
  return Object.fromEntries(
    trainingOptionKeys
      .filter(
        (key) =>
          typeof recipe?.options?.[key]?.default === 'number' &&
          Number.isFinite(recipe?.options?.[key]?.default),
      )
      .map((key) => [key, recipe?.options?.[key]?.default]),
  )
}
export function recipeIsCustom(args: Row, recipe: Row | undefined): boolean {
  if (
    Object.hasOwn(args, 'recipeSourceId') &&
    (args.recipeSourceId === null || args.recipeSourceId !== args.recipeId)
  )
    return true
  if (
    recipe &&
    ((args.trainingObjective && args.trainingObjective !== recipe.trainingObjective) ||
      (args.updateMethod && args.updateMethod !== recipe.updateMethod))
  )
    return true
  const defaults = recipeDefaults(recipe),
    options = args.trainingOptions ?? {}
  return Object.keys(options).some((key) => options[key] !== undefined && options[key] !== defaults[key])
}
export function selectTrainingRecipe(args: Row, recipe: Row | undefined): Row {
  const next: Row = {
    ...args,
    recipeId: recipe?.recipeId ?? null,
    recipeSourceId: recipe?.recipeId ?? null,
    method: '',
    trainingObjective: recipe?.trainingObjective ?? '',
    updateMethod: recipe?.updateMethod ?? '',
    trainingOptions: recipeDefaults(recipe),
  }
  if (!recipe || isCptRecipe(recipe.recipeId, recipe.trainingObjective)) delete next.thinkingPolicy
  return next
}
export function matchingRecipes(args: Row, recipes: Row[]): Row[] {
  return args.trainingObjective && args.updateMethod
    ? recipes.filter(
        (r) => r.trainingObjective === args.trainingObjective && r.updateMethod === args.updateMethod,
      )
    : []
}
export function selectExecutionRecipe(args: Row, recipe: Row): Row {
  return {
    ...selectTrainingRecipe(args, recipe),
    recipeSourceId: Object.hasOwn(args, 'recipeSourceId') ? args.recipeSourceId : (args.recipeId ?? null),
  }
}
export function changeTrainingAxis(
  args: Row,
  recipes: Row[],
  key: 'trainingObjective' | 'updateMethod',
  value?: string,
): Row {
  const current = recipes.find((r) => r.recipeId === args.recipeId)
  const next: Row = {
    ...args,
    recipeSourceId: Object.hasOwn(args, 'recipeSourceId') ? args.recipeSourceId : (args.recipeId ?? null),
    method: '',
    trainingObjective: args.trainingObjective ?? current?.trainingObjective ?? '',
    updateMethod: args.updateMethod ?? current?.updateMethod ?? '',
    [key]: value ?? '',
  }
  if (
    key === 'trainingObjective' &&
    !recipes.some(
      (r) => r.trainingObjective === next.trainingObjective && r.updateMethod === next.updateMethod,
    )
  )
    next.updateMethod = ''
  const matches = matchingRecipes(next, recipes),
    recipe =
      matches.find((r) => r.recipeId === args.recipeId) ?? (matches.length === 1 ? matches[0] : undefined)
  next.recipeId = recipe?.recipeId ?? null
  if (isCptRecipe(next.recipeId, next.trainingObjective)) delete next.thinkingPolicy
  next.trainingOptions = recipe
    ? {
        ...recipeDefaults(recipe),
        ...Object.fromEntries(
          Object.entries(args.trainingOptions ?? {}).filter(
            ([k]) => trainingOptionKeys.some((key) => key === k) && recipe.options?.[k],
          ),
        ),
      }
    : {}
  return next
}
