import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { IntegrationError } from './public-api.js'
import { PUBLIC_API, PROVIDERS, type Provider } from '../providers.js'

/** Local deployment file only. Never bundled, copied to resources or returned to the model. */
export function loadCredential(provider: Provider, root: URL, environment: Record<string, string | undefined> = process.env) {
  const override = environment[PROVIDERS[provider].tokenEnv]
  if (override) return override
  let descriptor: number
  try {
    descriptor = openSync(new URL('.env.local', root), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw new IntegrationError('CREDENTIAL_CONFIG_UNREADABLE')
  }
  try {
    const stat = fstatSync(descriptor)
    if (!stat.isFile() || stat.size > 32 * 1024 || stat.nlink !== 1)
      throw new IntegrationError('CREDENTIAL_CONFIG_INVALID')
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
      throw new IntegrationError('CREDENTIAL_CONFIG_PERMISSIONS')
    const config = parseEnv(readFileSync(descriptor, 'utf8'))
    if (config.AGH_API_BASE_URL && config.AGH_API_BASE_URL.replace(/\/$/, '') !== PUBLIC_API.baseUrl)
      throw new IntegrationError('CREDENTIAL_CONFIG_BASE_MISMATCH')
    // Exact variable references only: no shell expansion, execution, or ambient-variable lookup.
    const resolve = (value: string | undefined, seen = new Set<string>()): string | undefined => {
      if (!value) return undefined
      const match = /^(?:\$\{([A-Z_][A-Z0-9_]*)\}|env:([A-Z_][A-Z0-9_]*))$/.exec(value)
      if (!match) {
        if (value.includes('${') || /[\r\n]/.test(value)) throw new IntegrationError('CREDENTIAL_CONFIG_INVALID')
        return value
      }
      const name = match[1] ?? match[2]!
      if (seen.has(name) || seen.size >= 8) throw new IntegrationError('CREDENTIAL_CONFIG_INVALID')
      seen.add(name)
      return resolve(config[name], seen)
    }
    return resolve(config[PROVIDERS[provider].tokenEnv] ||
      (provider === 'ops' ? config.EVAL_OPS_RESOURCE_TOKEN : undefined) || config.AGH_BENCHMARK_TOKEN)
  } catch (error) {
    if (error instanceof IntegrationError) throw error
    throw new IntegrationError('CREDENTIAL_CONFIG_INVALID')
  } finally { closeSync(descriptor) }
}
