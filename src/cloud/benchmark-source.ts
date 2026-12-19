import { hasControl } from '../contracts/control-characters.js'
import { isIP } from 'node:net'
/** The plugin sends a public reference to the fixed platform; it never fetches that URL itself.
 * The platform remains responsible for DNS, redirect and downloaded-content validation. */
export function validateBenchmarkSource(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048 || hasControl(value, false) || /\s/.test(value))
    throw Error('BENCHMARK_SOURCE_URL_INVALID')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw Error('BENCHMARK_SOURCE_URL_INVALID')
  }
  const host = url.hostname.toLowerCase(),
    ip = isIP(host.replace(/^\[|\]$/g, ''))
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    url.port ||
    !host.includes('.') ||
    host.endsWith('.') ||
    /(^|\.)(localhost|local|internal|test|invalid)$/.test(host) ||
    ip === 6 ||
    (ip === 4 &&
      (/^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(
        host,
      ) ||
        Number(host.split('.')[0]) >= 224)) ||
    [...url.searchParams].some(
      ([key, val]) => !['download', 'raw'].includes(key) || !['1', 'true', 'false', '0'].includes(val),
    )
  )
    throw Error('BENCHMARK_SOURCE_URL_INVALID')
  return value
}
