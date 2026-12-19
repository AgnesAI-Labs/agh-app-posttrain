import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { object } from './queries.js'

export const TrainingOptions = Type.Object(
  {
    learning_rate: Type.Optional(Type.Number({ minimum: 1e-8, maximum: 0.01 })),
    num_train_epochs: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 2147483647 })),
    per_device_train_batch_size: Type.Optional(Type.Integer({ minimum: 1, maximum: 2147483647 })),
    max_steps: Type.Optional(Type.Integer({ minimum: 1, maximum: 2147483647 })),
    lora_rank: Type.Optional(Type.Integer({ minimum: 1, maximum: 2147483647 })),
  },
  { additionalProperties: false },
)

export function recipeOptionBounds(value: unknown) {
  const source = object(value),
    result: Record<string, unknown> = {}
  for (const key of [
    'type',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'multipleOf',
    'default',
  ])
    if (source[key] !== undefined) {
      const value = source[key]
      if (
        !(
          value === null ||
          typeof value === 'boolean' ||
          (typeof value === 'number' && Number.isFinite(value)) ||
          (typeof value === 'string' && value.length <= 128)
        )
      )
        throw Error('TRAINING_OPTIONS_NOT_ADVERTISED')
      result[key] = value
    }
  for (const [flag, bound] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ]) {
    if (typeof result[flag] === 'boolean') {
      if (result[flag] && typeof result[bound] === 'number') {
        result[flag] = result[bound]
        delete result[bound]
      } else if (!result[flag]) delete result[flag]
      else throw Error('TRAINING_OPTIONS_NOT_ADVERTISED')
    }
  }
  if (
    Array.isArray(source.enum) &&
    source.enum.length <= 128 &&
    source.enum.every((v) => typeof v === 'number' && Number.isFinite(v))
  )
    result.enum = source.enum
  return result
}

/** Intersect the published public contract with the current project's recipe; never invent defaults. */
export function validateTrainingOptions(value: unknown, advertised: unknown) {
  const options = object(value),
    limits = object(advertised)
  if (
    Object.keys(options).some(
      (key) => !Object.hasOwn(TrainingOptions.properties, key) || !Object.hasOwn(limits, key),
    )
  )
    throw Error('TRAINING_OPTIONS_NOT_ADVERTISED')
  if (!Value.Check(TrainingOptions, options)) throw Error('TRAINING_OPTIONS_INVALID')
  for (const [key, item] of Object.entries(options)) {
    if (!limits[key] || typeof limits[key] !== 'object' || Array.isArray(limits[key]))
      throw Error('TRAINING_OPTIONS_NOT_ADVERTISED')
    const n = Number(item),
      bounds = recipeOptionBounds(limits[key])
    if (bounds.type !== undefined && !['integer', 'number'].includes(String(bounds.type)))
      throw Error('TRAINING_OPTIONS_NOT_ADVERTISED')
    if (bounds.type === 'integer' && !Number.isSafeInteger(n)) throw Error('TRAINING_OPTIONS_INVALID')
    for (const field of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'])
      if (
        bounds[field] !== undefined &&
        (typeof bounds[field] !== 'number' || !Number.isFinite(bounds[field]))
      )
        throw Error('TRAINING_OPTIONS_NOT_ADVERTISED')
    if (
      (typeof bounds.minimum === 'number' && n < bounds.minimum) ||
      (typeof bounds.maximum === 'number' && n > bounds.maximum) ||
      (typeof bounds.exclusiveMinimum === 'number' && n <= bounds.exclusiveMinimum) ||
      (typeof bounds.exclusiveMaximum === 'number' && n >= bounds.exclusiveMaximum) ||
      (typeof bounds.multipleOf === 'number' &&
        (bounds.multipleOf <= 0 ||
          Math.abs(n / bounds.multipleOf - Math.round(n / bounds.multipleOf)) > 1e-9)) ||
      (Array.isArray(bounds.enum) && !bounds.enum.includes(n))
    )
      throw Error('TRAINING_OPTIONS_INVALID')
  }
}
