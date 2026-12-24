import { createElement as h } from 'react'
import type { Row } from './visual-model.js'
import { activeStates } from './task-center-model.js'
type Props = {
  row: Row
  detail: Row
  observation: Row
  phase: string
  resultVersion?: string
  deliveryWaiting: boolean
  button: (text: string, action: () => void, primary?: boolean) => React.ReactElement
  onAction: (flow: string, args?: Row, scale?: Row) => void
  onRecordAction?: (operation: string, input: Row) => void
  onRefresh: () => void
  onResume?: () => void
  setReload: React.Dispatch<React.SetStateAction<number>>
}
export function TaskActions({
  row,
  detail,
  observation,
  phase,
  resultVersion,
  deliveryWaiting,
  button,
  onAction,
  onRecordAction,
  onRefresh,
  onResume,
  setReload,
}: Props) {
  return h(
    'div',
    { className: 'pt-task-actions' },
    row.kind === 'model' && row.phase !== 'retired'
      ? button('退役版本', () =>
          onAction('model-release', {
            request: { operation: 'model-release', projectId: row.projectId, modelVersionId: row.id },
          }),
        )
      : null,
    row.kind === 'model'
      ? button('下载产物', () =>
          onAction('artifact-sign', {
            request: { operation: 'artifact-sign', projectId: row.projectId, modelVersionId: row.id },
          }),
        )
      : null,
    !row.local && !row.retired && row.kind === 'training' && activeStates.has(phase)
      ? button('取消项目训练', () =>
          onAction('training-cancel', {
            request: { operation: 'training-cancel', projectId: row.projectId, jobId: row.remoteId },
          }),
        )
      : null,
    !row.local &&
      !row.retired &&
      row.operation === 'evaluation' &&
      phase !== 'checking' &&
      activeStates.has(phase)
      ? button('取消项目评测', () =>
          onAction('evaluation-cancel', {
            request: { operation: 'evaluation-cancel', projectId: row.projectId, cloudJobId: row.remoteId },
          }),
        )
      : null,
    row.operation === 'evaluation' && phase !== 'checking' && activeStates.has(phase)
      ? button('调整并发', () =>
          onAction(
            'evaluation-scale',
            {
              request: { operation: 'evaluation-scale', projectId: row.projectId, cloudJobId: row.remoteId },
            },
            {
              projectId: row.projectId,
              jobId: row.remoteId,
              allocated: observation.shards?.allocatedShards ?? observation.allocatedShards,
              desired: observation.shards?.desiredShards ?? observation.desiredShards,
              maximum: observation.shards?.maxShards ?? observation.maxShards,
            },
          ),
        )
      : null,
    !row.local &&
      !row.retired &&
      row.operation === 'deployment' &&
      [
        'pending',
        'accepted',
        'queued',
        'allocating',
        'starting',
        'running',
        'preparing',
        'failed',
        'ready',
      ].includes(phase)
      ? button('停止服务', () =>
          onAction('stop', {
            request: { operation: 'stop-deployment', projectId: row.projectId, deploymentId: row.remoteId },
          }),
        )
      : null,
    !row.local && !row.retired && row.operation === 'deployment' && phase === 'ready'
      ? button('试聊', () =>
          onAction('chat', {
            request: { operation: 'chat', projectId: row.projectId, deploymentId: row.remoteId },
          }),
        )
      : null,
    row.kind === 'training' && ['succeeded', 'completed'].includes(phase) && resultVersion
      ? button(
          '部署此模型版本',
          () =>
            onAction('deployment', {
              request: {
                operation: 'deployment',
                projectId: row.projectId,
                modelVersionId: resultVersion,
                ttlSec: 1800,
              },
            }),
          true,
        )
      : null,
    row.operation === 'deployment' && phase === 'ready'
      ? button(
          '评测此服务',
          () =>
            onAction('evaluation', {
              request: {
                operation: 'evaluation',
                projectId: row.projectId,
                ...(row.local ? { deploymentRunId: row.runId } : { deploymentId: row.remoteId }),
              },
            }),
          true,
        )
      : null,
    row.kind === 'upload' && phase === 'ready' && detail.dataset?.format === 'benchmark-cases-v1'
      ? button(
          '创建评测题集',
          () =>
            onAction('freeze', {
              request: {
                operation: 'freeze-benchmark',
                projectId: row.projectId,
                datasetVersionId: detail.dataset?.id,
                name: detail.name,
              },
            }),
          true,
        )
      : null,
    button('刷新状态', () => {
      onRefresh()
      setReload((n) => n + 1)
    }),
    onResume && phase === 'prepared' && row.local && !row.retired ? button('继续确认', onResume, true) : null,
    row.kind === 'model'
      ? button(
          '部署',
          () =>
            onAction('deployment', {
              request: { operation: 'deployment', projectId: row.projectId, modelVersionId: row.id },
            }),
          true,
        )
      : null,
    row.kind === 'benchmark' && row.phase === 'ready'
      ? button(
          '创建评测题集',
          () =>
            onAction('freeze', {
              request: {
                operation: 'freeze-benchmark',
                projectId: row.projectId,
                localBenchmarkRunId: row.runId,
                name: row.name,
              },
            }),
          true,
        )
      : null,
    onRecordAction &&
      row.local &&
      !row.retired &&
      phase === 'unknown' &&
      !deliveryWaiting &&
      ['training', 'cloud'].includes(row.kind ?? '')
      ? button('核对原提交', () =>
          onRecordAction(
            row.kind === 'training' ? 'posttrain_training_reconcile' : 'posttrain_cloud_execute',
            {
              runId: row.runId,
              specDigest: row.specDigest,
              ...(row.kind === 'training'
                ? { platformDefaults: row.platformDefaults ?? true }
                : { reconcile: true }),
            },
          ),
        )
      : null,
    onRecordAction &&
      row.local &&
      !row.retired &&
      row.operation === 'evaluation' &&
      ['queued', 'running', 'accepted'].includes(phase)
      ? button('取消评测', () =>
          onRecordAction('posttrain_cloud_cancel', { runId: row.runId, specDigest: row.specDigest }),
        )
      : null,
    onRecordAction &&
      row.local &&
      !row.retired &&
      ['unknown', 'accepted', 'queued', 'running', 'uploading', 'verifying', 'starting'].includes(phase)
      ? button('核对任务', () =>
          onRecordAction(
            ['training', 'upload'].includes(row.kind ?? '')
              ? 'posttrain_execution_status'
              : 'posttrain_cloud_status',
            { runId: row.runId },
          ),
        )
      : null,
    onRecordAction &&
      row.local &&
      !row.retired &&
      row.kind === 'training' &&
      ['accepted', 'queued', 'running'].includes(phase)
      ? button('取消任务', () =>
          onRecordAction('posttrain_training_cancel', {
            runId: row.runId,
            specDigest: row.specDigest,
            platformDefaults: row.platformDefaults ?? true,
          }),
        )
      : null,
    onRecordAction &&
      row.local &&
      !row.retired &&
      row.operation === 'deployment' &&
      [
        'pending',
        'accepted',
        'queued',
        'allocating',
        'ready',
        'running',
        'starting',
        'preparing',
        'failed',
      ].includes(phase)
      ? button('停止服务', () =>
          onAction('stop', {
            request: { operation: 'stop-deployment', projectId: row.projectId, deploymentRunId: row.runId },
          }),
        )
      : null,
    row.local && !row.retired && row.operation === 'lease-acquire' && phase === 'active'
      ? button('释放资源', () =>
          onAction('release', {
            request: { operation: 'lease-release', projectId: row.projectId, leaseRunId: row.runId },
          }),
        )
      : null,
    row.local && !row.retired && row.operation === 'deployment' && phase === 'ready'
      ? button('试聊', () =>
          onAction('chat', {
            request: { operation: 'chat', projectId: row.projectId, deploymentRunId: row.runId },
          }),
        )
      : null,
  )
}
