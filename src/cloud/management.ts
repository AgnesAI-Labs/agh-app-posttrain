import { prepare } from '../api/client.js'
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
  switch (input.operation) {
    case 'project-create':
      return prepare('createProject', {}, { name: input.name })
    case 'member-invite':
      return prepare(
        'inviteProjectMember',
        { projectId: uuid(input.projectId) },
        { subject: input.subject, role: input.role },
      )
    case 'member-role':
      return prepare(
        'updateProjectRole',
        { projectId: uuid(input.projectId), subject: input.subject },
        { role: input.role },
      )
    case 'member-remove':
      return prepare('removeProjectMember', { projectId: uuid(input.projectId), subject: input.subject })
    case 'invitation-answer':
      return prepare(
        'answerProjectInvitation',
        { projectId: uuid(input.projectId) },
        { accept: input.accept },
      )
    case 'token-revoke':
      return prepare('revokeProjectToken', { projectId: uuid(input.projectId), tokenId: input.tokenId })
    case 'artifact-download':
      return prepare('readProjectTrainingArtifact', {
        projectId: uuid(input.projectId),
        jobId: uuid(input.jobId),
        artifactId: input.artifactId,
      })
    case 'artifact-sign':
      return prepare('signArtifactInProject', {
        projectId: uuid(input.projectId),
        versionId: uuid(input.modelVersionId),
        artifactId: input.artifactId,
      })
    case 'evaluation-scale':
      return prepare(
        'scaleEvaluationInProject',
        { projectId: uuid(input.projectId), cloudJobId: uuid(input.cloudJobId) },
        { desiredShards: input.desiredShards },
      )
    case 'evaluation-cancel':
      return prepare('cancelEvaluationInProject', {
        projectId: uuid(input.projectId),
        cloudJobId: uuid(input.cloudJobId),
      })
    case 'training-cancel':
      return prepare('cancelProjectTrainingJob', {
        projectId: uuid(input.projectId),
        jobId: uuid(input.jobId),
      })
  }
}
