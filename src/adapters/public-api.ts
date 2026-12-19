export class IntegrationError extends Error {
  constructor(
    readonly code: string,
    readonly status?: number,
  ) {
    super(code)
  }
}
export type GetJson = (path: string, signal?: AbortSignal) => Promise<unknown>
