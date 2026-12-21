import { readClient } from '../api/client.js'
import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { Id } from '../cloud/contracts.js'
import { publicEvidence } from '../contracts/evidence.js'
import type { GetJson } from '../adapters/public-api.js'
const fields = {
  list_project_members: { projectId: Id },
  list_project_invitations: {},
  list_project_tokens: { projectId: Id },
}
export function administrationQueries() {
  return Object.entries(fields).map(([name, properties]) => ({
    name,
    description:
      'Read current authenticated project administration metadata; never returns credential plaintext.',
    inputSchema: Type.Object(properties, { additionalProperties: false }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  }))
}
export async function administrationQuery(name: string, input: unknown, get: GetJson, signal?: AbortSignal) {
  const tool = administrationQueries().find((t) => t.name === name)
  if (!tool || !Value.Check(tool.inputSchema, input)) throw Error('INVALID_ARGUMENTS')
  const a = input as { projectId: string }
  const { projects } = readClient(get)
  const raw = await (name === 'list_project_invitations'
    ? projects.invitations({}, signal)
    : name === 'list_project_members'
      ? projects.members(a, signal)
      : projects.tokens(a, signal))
  if (!raw || !Array.isArray(raw.items) || raw.items.length > 500) throw Error('UPSTREAM_CONTRACT_MISMATCH')
  return { ...publicEvidence(raw), items: raw.items.map((r: unknown) => publicEvidence(r)) }
}
