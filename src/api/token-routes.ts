// REST-only credential operations must never enter the MCP tool discovery catalog.
export const tokenRoutes = [
  {
    method: 'GET',
    operation: 'listProjectTokens',
    path: '/v1/projects/{projectId}/tokens',
    query: {},
    key: false,
  },
  {
    method: 'DELETE',
    operation: 'revokeProjectToken',
    path: '/v1/projects/{projectId}/tokens/{tokenId}',
    query: {},
    key: false,
  },
] as const
