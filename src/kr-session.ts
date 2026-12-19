// Kind Robots admin sign-in for the loopback relay. A signed-in Kind Robots
// admin page can present its own session (a JWT) instead of the separate local
// credential, so the owner does not paste a key on every browser. The relay
// asks the configured Kind Robots origin who the bearer is and accepts only an
// active human admin session: never a server key, never a FAMILY or ordinary
// account. Answers are cached briefly by digest; the bearer is not stored,
// logged or forwarded anywhere else.
import { createHash } from 'node:crypto'
import type { FetchLike } from './art-submit.js'

export type SessionVerifier = (bearer: string) => Promise<boolean>

const ACCEPT_MS = 60_000
const REJECT_MS = 15_000
const MAX_ENTRIES = 64
const JWT = /^[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}$/

/** Strict reading of GET /api/users/me: an active, human, ADMIN session. */
export function isAdminSession(payload: unknown): boolean {
  const body = payload as { success?: unknown; data?: Record<string, unknown> } | null
  const user = body?.data
  return body?.success === true && !!user &&
    user.authKind === 'jwt' && user.isServerKey === false && user.isActive === true &&
    user.isAdmin === true && Number.isSafeInteger(user.id) && (user.id as number) > 0 &&
    Array.isArray(user.roles) && user.roles.includes('ADMIN')
}

export function krAdminSessionVerifier(baseUrl: string, fetchImpl?: FetchLike, now: () => number = Date.now): SessionVerifier {
  const origin = new URL(baseUrl)
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))
    throw new Error('Kind Robots sign-in needs an HTTPS or loopback Kind Robots origin')
  const meUrl = new URL('/api/users/me', origin).toString()
  const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  const cache = new Map<string, { ok: boolean; until: number }>()
  const inFlight = new Map<string, Promise<boolean>>()

  async function ask(bearer: string): Promise<boolean> {
    try {
      const response = await doFetch(meUrl, {
        method: 'GET',
        headers: { authorization: 'Bearer ' + bearer, accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) return false
      return isAdminSession(await response.json())
    } catch { return false }
  }

  return async bearer => {
    if (!JWT.test(bearer) || bearer.length > 8192) return false
    const key = createHash('sha256').update(bearer).digest('hex')
    const time = now()
    const hit = cache.get(key)
    if (hit && hit.until > time) return hit.ok
    const pending = inFlight.get(key)
    if (pending) return pending
    const result = ask(bearer).then(ok => {
      for (const [k, v] of cache) if (v.until <= now()) cache.delete(k)
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!)
      cache.set(key, { ok, until: now() + (ok ? ACCEPT_MS : REJECT_MS) })
      return ok
    }).finally(() => inFlight.delete(key))
    inFlight.set(key, result)
    return result
  }
}
