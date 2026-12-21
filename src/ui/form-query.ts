import { UUID } from '../contracts/queries.js'
import { coldRecipe, readFailure, retryRecipe } from '../queries/read-batch.js'
import { optionArgs, type FormLookup } from './lookup.js'

type Read = (
  name: string,
  params: unknown,
  signal: AbortSignal,
) => Promise<{ structured?: unknown; isError?: boolean }>

// This query only initializes the first page of a supported drawer. The client
// selects missing directories, never arbitrary operations, URLs or arguments.
export async function readForm(form: FormLookup, input: unknown, invoke: Read, parent: AbortSignal) {
  if (
    !input ||
    typeof input !== 'object' ||
    Object.keys(input).some((k) => k !== 'projectId' && k !== 'sources')
  )
    throw Error('UI_INPUT_INVALID')
  const { projectId, sources } = input as Record<string, unknown>
  if (
    typeof projectId !== 'string' ||
    !UUID.test(projectId) ||
    !Array.isArray(sources) ||
    !sources.length ||
    sources.length > form.sources.length ||
    new Set(sources).size !== sources.length ||
    !sources.every((s): s is string => typeof s === 'string' && form.sources.includes(s))
  )
    throw Error('UI_INPUT_INVALID')

  // Keep a slow directory or a cold recipe retry from holding the whole drawer
  // for the host's full 30 second query timeout. A manual retry remains independent.
  const signal = AbortSignal.any([parent, AbortSignal.timeout(6000)])
  const results = await Promise.allSettled(
    sources.map(async (name) => {
      const args = optionArgs(name, projectId, form.flow)
      const read = () => invoke(name, args, signal)
      if (name !== 'list_training_recipes') return read()
      const started = Date.now()
      return read().catch(async (error) => {
        if (!coldRecipe(readFailure(name, error))) throw error
        try {
          return await retryRecipe(error, read, signal, started)
        } catch (failure) {
          throw signal.aborted ? error : failure
        }
      })
    }),
  )
  parent.throwIfAborted()
  // Reserve room for the envelope. An oversized directory can still be fetched
  // separately and should not make the host reject all the other results.
  let remaining = 1000000
  const structured = Object.fromEntries(
    results.map((item, i) => {
      const name = sources[i]
      if (item.status === 'fulfilled' && !item.value.isError && item.value.structured != null) {
        const value = item.value.structured
        const size = Buffer.byteLength(JSON.stringify(value))
        if (size <= remaining) {
          remaining -= size
          return [name, { value }]
        }
      }
      const cold = item.status === 'rejected' && coldRecipe(readFailure(name, item.reason))
      return [name, { code: cold ? 'TRAINING_RECIPE_PENDING' : 'QUERY_UNAVAILABLE' }]
    }),
  )
  return { structured, isError: false }
}
