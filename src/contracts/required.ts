/** Fail closed if a required record disappeared between validation and use. */
export function required<T>(value: T | null | undefined, code: string): T {
  if (value === null || value === undefined) throw Error(code)
  return value
}
