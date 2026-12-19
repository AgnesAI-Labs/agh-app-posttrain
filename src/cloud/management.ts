import type { CloudInput, CloudRecord } from './contracts.js'
import { uuid } from '../training/contracts.js'
export const administration = new Set(['member-invite', 'member-role', 'member-remove', 'token-revoke'])
export const immediate = new Set([
  'project-create',
  'member-invite',
  'member-role',
  'member-remove',
  'invitation-answer',
  'token-revoke',
  'artifact-download',
  'artifact-sign',
  'evaluation-scale',
  'evaluation-cancel',
  'training-cancel',
])
export function managementRequest(input: CloudInput): CloudRecord['request'] | undefined {
  const base = `/v1/projects/${input.projectId}`
  switch (input.operation) {
    case 'project-create':
      return { path: '/v1/projects', method: 'POST', body: { name: input.name } }
    case 'member-invite':
      return { path: `${base}/members`, method: 'POST', body: { subject: input.subject, role: input.role } }
    case 'member-role':
      return { path: `${base}/members/${input.subject}`, method: 'PATCH', body: { role: input.role } }
    case 'member-remove':
      return { path: `${base}/members/${input.subject}`, method: 'DELETE' }
    case 'invitation-answer':
      return {
        path: `/v1/project-invitations/${input.projectId}`,
        method: 'POST',
        body: { accept: input.accept },
      }
    case 'token-revoke':
      return { path: `${base}/tokens/${input.tokenId}`, method: 'DELETE' }
    case 'artifact-download':
      return { path: `${base}/training-jobs/${uuid(input.jobId)}/results/${input.artifactId}`, method: 'GET' }
    case 'artifact-sign':
      return {
        path: `${base}/benchmark/v1/model-versions/${uuid(input.modelVersionId)}/artifacts/${input.artifactId}`,
        method: 'GET',
      }
    case 'evaluation-scale':
      return {
        path: `${base}/benchmark/v1/eval-jobs/${uuid(input.cloudJobId)}/scale`,
        method: 'POST',
        body: { desiredShards: input.desiredShards },
      }
    case 'evaluation-cancel':
      return { path: `${base}/benchmark/v1/eval-jobs/${uuid(input.cloudJobId)}/cancel`, method: 'POST' }
    case 'training-cancel':
      return { path: `${base}/training-jobs/${uuid(input.jobId)}/cancel`, method: 'POST' }
  }
}
