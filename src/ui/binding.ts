// Every public ContributionBinding field participates, including revocation and activation identity.
const fields = [
  'lifetime',
  'owner',
  'packageId',
  'integrity',
  'profileId',
  'activationId',
  'availability',
] as const
type Binding = Partial<Record<(typeof fields)[number], unknown>>
export const sameBinding = (a: Binding | undefined, b: Binding | undefined) =>
  a === b || (!!a && !!b && fields.every((key) => a[key] === b[key]))
