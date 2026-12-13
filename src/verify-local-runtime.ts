// Read-only host acceptance probe. No capture, lease acquisition, commands,
// upstream calls, credentials, transcript or production mutations.
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

type Check = boolean
type Options = { token: string; origin: string; port?: number; requireLocalText?: boolean }
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {}

export async function inspectRuntime(options: Options) {
  const checks: Record<string, Check> = {}
  const port = options.port ?? 4173
  const report = { schemaVersion: 1, capturedAt: new Date().toISOString(),
    checks, mode: 'unknown', listener: 'unknown', passed: false,
    microphoneTested: false, inferenceTested: false, pm2Tested: false }
  checks.localCredentialConfigured = options.token.trim().length >= 32
  checks.portValid = Number.isInteger(port) && port >= 1 && port <= 65535
  let origin: URL | undefined
  try { origin = new URL(options.origin) } catch {}
  checks.originValid = Boolean(origin && origin.protocol === 'https:' &&
    origin.origin === options.origin && !origin.username && !origin.password)
  if (!Object.values(checks).every(Boolean)) return report
  const base = 'http://127.0.0.1:' + port
  async function request(path: string, method = 'GET', headers: Record<string, string> = {}) {
    try {
      const response = await fetch(base + path, { method, headers,
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3000) })
      const body = await response.json().catch(() => undefined)
      return { status: response.status, headers: response.headers, data: record(body) }
    } catch {
      return { status: 0, headers: new Headers(), data: {} as Record<string, unknown> }
    }
  }
  const auth = { authorization: 'Bearer ' + options.token }
  const denied = await request('/api/health')
  checks.anonymousRejected = denied.status === 401
  const wrong = await request('/api/health', 'GET', { authorization: 'Bearer ' + randomUUID() })
  checks.invalidCredentialRejected = wrong.status === 401
  const health = await request('/api/health', 'GET', auth)
  const bootId = health.data.bootId
  checks.authenticatedHealth = health.status === 200 &&
    health.data.protocolVersion === 1 && typeof bootId === 'string' && bootId.length > 0 &&
    ['local-text', 'draft-only'].includes(String(health.data.mode))
  if (checks.authenticatedHealth) report.mode = String(health.data.mode)
  checks.requestedTextMode = !options.requireLocalText || report.mode === 'local-text'
  const preflight = await request('/api/listening/acquire', 'OPTIONS', {
    origin: options.origin, 'access-control-request-private-network': 'true',
    'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type',
  })
  checks.approvedOrigin = preflight.status === 204 &&
    preflight.headers.get('access-control-allow-origin') === options.origin &&
    preflight.headers.get('access-control-allow-private-network') === 'true'
  const unexpected = 'https://' + randomUUID() + '.invalid'
  checks.unapprovedOriginRejected = (await request('/api/health', 'GET', { ...auth, origin: unexpected })).status === 403
  const listen = await request('/api/listening', 'GET', auth)
  const { source, remainingMs } = listen.data
  checks.listenerStatus = listen.status === 200 && checks.authenticatedHealth &&
    listen.data.bootId === bootId && typeof remainingMs === 'number' &&
    Number.isFinite(remainingMs) && remainingMs >= 0 && remainingMs <= 15000 &&
    ((source === null && remainingMs === 0) || source === 'windows' || source === 'browser') &&
    !('leaseId' in listen.data) && !('clientId' in listen.data)
  if (checks.listenerStatus) report.listener = source === null ? 'idle' : String(source)
  checks.alexaInputAbsent = (await request('/api/alexa', 'POST', auth)).status === 404
  const last = await request('/api/health', 'GET', auth)
  checks.sameRuntime = checks.authenticatedHealth && last.status === 200 && last.data.bootId === bootId
  report.passed = Object.values(checks).every(Boolean)
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await import('./load-env.js')
  const report = await inspectRuntime({
    token: process.env.SERENDIPITY_LOCAL_TOKEN ?? '',
    origin: process.env.SERENDIPITY_VERIFY_ORIGIN ?? 'https://kindrobots.org',
    requireLocalText: process.argv.includes('--require-local-text'),
  })
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.passed ? 0 : 1
}
