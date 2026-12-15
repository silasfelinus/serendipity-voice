import type { RuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

export type CharacterChoice = { slug: string; name: string }

const PAGE_SIZE = 200
const MAX_PAGES = 100
const LOAD_BUDGET_MS = 30_000

// A client credential is not a Kind Robots admin session. Fetch the public
// catalog anonymously and project identity only, never prompts or private data.
export async function listPublicCharacters(config: RuntimeConfig, fetchImpl?: FetchLike): Promise<CharacterChoice[]> {
  const origin = new URL(config.kindRobotsBaseUrl)
  if (origin.username || origin.password || origin.search || origin.hash ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) throw Error('Invalid catalog origin')
  const fetcher = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  const choices = new Map<string, CharacterChoice>()
  const seenPages = new Set<string>()
  const deadline = performance.now() + LOAD_BUDGET_MS
  for (let page = 1; page <= MAX_PAGES; page++) {
    const remaining = Math.floor(deadline - performance.now())
    if (remaining <= 0) throw Error('Catalog load timed out')
    const response = await fetcher(origin.origin + '/api/bots?pageSize=' + PAGE_SIZE + '&page=' + page, {
      method: 'GET', headers: {}, redirect: 'error', signal: AbortSignal.timeout(Math.min(5000, remaining)),
    })
    if (!response.ok) throw Error('Catalog unavailable')
    const data = await response.json() as { success?: boolean; data?: unknown }
    if (data?.success !== true || !Array.isArray(data.data) || data.data.length > PAGE_SIZE)
      throw Error('Invalid catalog page')
    // A server ignoring page numbers must not return a silently truncated list.
    const fingerprint = JSON.stringify(data.data.map(item =>
      item && typeof item === 'object' ? [item.id, item.slug, item.name] : null))
    if (data.data.length && seenPages.has(fingerprint)) throw Error('Catalog pagination did not advance')
    seenPages.add(fingerprint)
    for (const item of data.data) {
      if (!item || typeof item !== 'object' || item.isPublic !== true ||
        item.isMature !== false || item.isActive === false ||
        typeof item.slug !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(item.slug) ||
        typeof item.name !== 'string' || !item.name.trim() || item.name.length > 200) continue
      choices.set(item.slug, { slug: item.slug, name: item.name.trim() })
    }
    if (data.data.length < PAGE_SIZE)
      return [...choices.values()].sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug))
  }
  throw Error('Catalog page limit reached before completion')
}
