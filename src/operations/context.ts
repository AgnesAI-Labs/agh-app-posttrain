import {
  defineTool as defineHostTool,
  type ToolContext,
  type ToolDef,
  type ToolResult,
} from '@agnes/plugin-runtime'
import type { Static, TSchema } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { keyFor, sessionScope } from '../planning/state.js'
import { overlayFiles } from './files.js'
import { observeOperation, workspaceState } from './workspace.js'

/** Domain port shared by genuine ToolContext and approved ServiceContext adapters. No fabricated tool invocation. */
export type OperationContext = Pick<
  ToolContext,
  'store' | 'signal' | 'timeoutMs' | 'fs' | 'wake' | 'approval'
> & {
  session?: Pick<ToolContext['session'], 'key' | 'lane' | 'workspaceRoot'> &
    Pick<Partial<ToolContext['session']>, 'readAttachment'>
  operationScope?: string
  tools: Pick<ToolContext['tools'], 'invoke'>
  workbenchTaskId?: string
  beforeCloudDispatch?: () => void
  recipeProgress?: (waiting: boolean) => void
  onAccepted?: () => void
  origin?: 'conversation' | 'visual'
}
type Operation = (input: unknown, context: OperationContext) => Promise<ToolResult>
const handlers = new WeakMap<object, Operation>()
export function defineOperation<P extends TSchema>(
  definition: Omit<ToolDef<P>, 'execute'> & {
    execute(input: Static<P>, context: OperationContext): Promise<ToolResult>
  },
): ToolDef<P> {
  const run: Operation = async (input, context) => {
    if (definition.meta.requiresApproval === 'always' && !context.approval)
      throw Error('NATIVE_APPROVAL_REQUIRED')
    const scoped =
      context.store && (context.session || context.operationScope)
        ? { ...context, operationScope: keyFor(context) }
        : context
    if (context.store && context.session && !definition.meta.isReadOnly)
      context.store.set(`console-scope-used:${sessionScope(context.session.key, context.session.lane)}`, true)
    const bound =
      scoped.store && (scoped.session || scoped.operationScope)
        ? { ...scoped, fs: overlayFiles(scoped) }
        : scoped
    const startedTask =
      context.store && (context.session || context.operationScope)
        ? workspaceState(bound).selectedTask
        : undefined
    const result = await definition.execute(input, bound)
    context.signal.throwIfAborted()
    if (!result.isError && context.store && (context.session || context.operationScope))
      observeOperation(bound, definition.name, input, result.structured, startedTask ?? undefined)
    return result
  }
  const tool = defineHostTool({ ...definition, execute: (input, context) => run(input, context) })
  handlers.set(tool, run)
  return tool
}
export async function invokeOperation(tool: ToolDef, input: unknown, context: OperationContext) {
  const run = handlers.get(tool)
  if (!run || !Value.Check(tool.parameters, input)) throw Error('UI_INPUT_INVALID')
  if (tool.meta.requiresApproval === 'always' && !context.approval) throw Error('NATIVE_APPROVAL_REQUIRED')
  return run(input, context)
}
