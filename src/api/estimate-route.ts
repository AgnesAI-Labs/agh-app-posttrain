// OpenAPI marks this side-effect-free POST as read-only and excludes it from MCP.
export const estimateRoute = {
  method: 'POST',
  path: '/v1/projects/{projectId}/training-jobs/estimate',
  operation: 'estimateTrainingSteps',
  key: false,
  query: {},
} as const
