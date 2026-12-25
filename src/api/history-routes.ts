// OpenAPI 1.4.63. Project-scoped read-only workbench routes, independent of MCP.
export const historyRoutes = [
  {
    operation: 'read_training_checkpoints',
    path: '/v1/projects/{projectId}/training-jobs/{jobId}/checkpoints',
  },
  {
    operation: 'read_training_upload_progress',
    path: '/v1/projects/{projectId}/training-jobs/{jobId}/upload-progress',
  },
].map(
  (route) =>
    ({ ...route, method: 'GET', key: false, query: { round_id: 'string', attempt_id: 'string' } }) as const,
)
