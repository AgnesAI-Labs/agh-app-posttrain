import { randomUUID } from 'node:crypto'
import type { ToolDef } from '@agnes/plugin-runtime'
import { Value } from '@sinclair/typebox/value'
import { required } from '../contracts/required.js'
import { invokeOperation, type OperationContext } from '../operations/context.js'
import { getTask, hashValue, saveDraft, type OperationArgs } from '../operations/workspace.js'
import { keyFor, planArgs, read } from '../planning/state.js'
import { assertTrainingDraft } from './training-intent.js'

export type PreflightInput = {
  workspaceId: string
  taskId: string
  expectedRevision: number
  action: 'validate' | 'prepare'
  args: OperationArgs
  save?: boolean
  planId?: string
  planRevision?: number
}

const changed = 'TRAINING_CONFIGURATION_CHANGED'

// Local draft operations only. Submission stays on the native approval service.
export async function trainingPreflight(
  input: PreflightInput,
  op: OperationContext,
  lookup: (name: string) => ToolDef,
) {
  op.signal.throwIfAborted()
  const { taskId, expectedRevision, args } = input
  const store = required(op.store, 'UI_STORE_REQUIRED')
  const scope = keyFor(op)
  const draft = getTask(store, scope, taskId)
  if ((draft?.revision ?? 0) !== expectedRevision) throw Error('UI_REVISION_CONFLICT')
  const tool = lookup('posttrain_plan')
  if (draft && draft.tool !== tool.name) throw Error('UI_TASK_TYPE_CHANGED')
  if (
    !Value.Check(tool.parameters, args) ||
    !['start', 'update'].includes(String(args.action)) ||
    'confirmation' in args ||
    'expectedRevision' in args
  )
    throw Error('UI_INPUT_INVALID')
  if (input.save && input.action === 'validate')
    saveDraft(op, { taskId, expectedRevision, tool: tool.name, args })
  else if (!draft || input.save) throw Error(changed)
  let plan = read(op)
  if (plan) assertTrainingDraft({ id: plan.id, revision: plan.revision, args: planArgs(plan) }, args)
  const ready = plan?.phase === 'draft-ready' && !plan.blockers.length && !plan.missing.length
  if (input.action === 'validate') {
    if (!ready) {
      const checked = await invokeOperation(
        tool,
        plan ? { ...args, action: 'update', expectedRevision: plan.revision } : { ...args, action: 'start' },
        op,
      )
      plan = read(op)
      const version = checked.structured as { id?: string; revision?: number }
      if (checked.isError || !plan || plan.id !== version?.id || plan.revision !== version.revision)
        throw Error(changed)
    }
    if (!plan) throw Error(changed)
    const { id, revision, phase, blockers, missing, checks } = plan
    return {
      task: getTask(store, scope, taskId),
      plan: { id, revision, phase, blockers, missing, checks, args: planArgs(plan) },
    }
  }
  if (
    input.action !== 'prepare' ||
    !ready ||
    !plan ||
    plan.id !== input.planId ||
    plan.revision !== input.planRevision
  )
    throw Error(changed)
  const confirmation = await invokeOperation(
    tool,
    {
      action: 'confirm',
      expectedRevision: plan.revision,
      confirmation: '用户在独立工作台点击提交训练，请求按当前配置开始训练；云端提交仍需原生审批。',
    },
    op,
  )
  const confirmed = read(op)
  const version = confirmation.structured as { id?: string; revision?: number }
  if (
    confirmation.isError ||
    !confirmed ||
    confirmed.phase !== 'confirmed-draft' ||
    confirmed.id !== plan.id ||
    confirmed.id !== version?.id ||
    confirmed.revision !== version.revision ||
    confirmed.blockers.length ||
    confirmed.missing.length
  )
    throw Error(changed)
  op.signal.throwIfAborted()
  const id = randomUUID()
  const result = await invokeOperation(
    lookup('posttrain_training_prepare'),
    {},
    { ...op, workbenchTaskId: id },
  )
  const latest = read(op)
  if (latest?.id !== confirmed.id || latest.revision !== confirmed.revision) throw Error(changed)
  if (result.isError) return { result, task: getTask(store, scope, taskId), planRevision: confirmed.revision }
  const task = getTask(store, scope, id)
  if (!task?.run || task.tool !== 'posttrain_training_prepare') throw Error(changed)
  return {
    task: { ...task, canExecute: task.preparedArgsDigest === hashValue(task.args) },
    result,
    planRevision: confirmed.revision,
  }
}
