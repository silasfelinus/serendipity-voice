import type { RuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

export type CharacterChoice = { slug: string; name: string }

// A client credential is not a Kind Robots admin session. Fetch the public
// catalog anonymously and project identity only, never prompts or private data.
export async function listPublicCharacters(config: RuntimeConfig, fetchImpl?: FetchLike): Promise<CharacterChoice[]> {
  const origin = new URL(config.kindRobotsBaseUrl)
  if (origin.username || origin.password || origin.search || origin.hash ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) throw Error('Invalid catalog origin')
  const fetcher = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  const response = await fetcher(origin.origin + '/api/bots?pageSize=200', {
    method: 'GET', headers: {}, redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw Error('Catalog unavailable')
  const data = await response.json() as { success?: boolean; data?: unknown }
  if (data?.success !== true || !Array.isArray(data.data)) throw Error('Invalid catalog')
  const choices = new Map<string, CharacterChoice>()
  for (const item of data.data.slice(0, 200)) {
    if (!item || typeof item !== 'object' || item.isPublic !== true ||
      item.isMature !== false || item.isActive === false ||
      typeof item.slug !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(item.slug) ||
      typeof item.name !== 'string' || !item.name.trim() || item.name.length > 200) continue
    choices.set(item.slug, { slug: item.slug, name: item.name.trim() })
  }
  return [...choices.values()].sort((a, b) => a.name.localeCompare(b.name))
}
