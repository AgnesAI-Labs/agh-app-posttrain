import { Type, type Static, type TObject, type TProperties } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { IntegrationError } from '../adapters/public-api.js'
import { Id } from '../cloud/contracts.js'

type Input<T extends TProperties> = { projectId: string } & Static<TObject<T>>
type Methods<F extends Record<string, TProperties>> = {
  [K in keyof F]: (args: Input<F[K]>, signal?: AbortSignal) => Promise<unknown>
}

// The validated name determines both the TypeBox schema and the client's parameter type.
export function projectQuery<F extends Record<string, TProperties>>(
  fields: F,
  name: string,
  input: unknown,
  signal?: AbortSignal,
) {
  if (!Object.hasOwn(fields, name)) throw new IntegrationError('INVALID_ARGUMENTS')
  const key = name as keyof F
  const schema = Type.Object({ projectId: Id, ...fields[key] }, { additionalProperties: false })
  const valid = (value: unknown): value is Input<F[typeof key]> => Value.Check(schema, value)
  if (!valid(input)) throw new IntegrationError('INVALID_ARGUMENTS')
  const args = input
  return (methods: Methods<F>) => methods[key](args, signal)
}
