import assert from 'node:assert/strict'
import { listPublicCharacters } from './character-catalog.js'
import { loadRuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

const config = loadRuntimeConfig({ SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test' })
const bot = (id: number, slug: string, name: string) => ({
  id, slug, name, isPublic: true, isMature: false, isActive: true, prompt: 'must not be returned',
})
const first = Array.from({ length: 200 }, (_, i) => bot(i + 1, 'bot-' + i, 'Bot ' + i))
first[0]!.isPublic = false
first[1]!.isMature = true
first[2]!.isActive = false
const second = [
  bot(200, 'bot-199', 'Bot 199'),
  bot(201, 'zulu', 'Zulu'),
  bot(202, 'bad slug', 'Invalid'),
]
const calls: number[] = []
const fetchPages: FetchLike = async (url, init) => {
  const target = new URL(url)
  assert.equal(target.origin, 'https://kr.test')
  assert.equal(target.pathname, '/api/bots')
  assert.equal(target.searchParams.get('pageSize'), '200')
  assert.equal(init.method, 'GET')
  assert.deepEqual(init.headers, {})
  assert.equal(init.redirect, 'error')
  const page = Number(target.searchParams.get('page'))
  calls.push(page)
  return { ok: true, status: 200, json: async () => ({ success: true, data: page === 1 ? first : second }) }
}
const catalog = await listPublicCharacters(config, fetchPages)
assert.deepEqual(calls, [1, 2])
assert.equal(catalog.length, 198)
assert.deepEqual(catalog.at(-1), { slug: 'zulu', name: 'Zulu' })
assert.ok(catalog.every(item => Object.keys(item).length === 2))
assert.ok(!catalog.some(item => ['bot-0', 'bot-1', 'bot-2', 'bad slug'].includes(item.slug)))

let count = 0
const exact: FetchLike = async () => ({
  ok: true, status: 200, json: async () => ({ success: true, data: ++count === 1 ? first : [] }),
})
assert.equal((await listPublicCharacters(config, exact)).length, 197)
assert.equal(count, 2)

await assert.rejects(listPublicCharacters(config, async () => ({
  ok: true, status: 200, json: async () => ({ success: true, data: first }),
})), /pagination did not advance/)

let request = 0
await assert.rejects(listPublicCharacters(config, async () => {
  if (++request === 1) return { ok: true, status: 200, json: async () => ({ success: true, data: first }) }
  return { ok: false, status: 503, json: async () => ({}) }
}), /Catalog unavailable/)
assert.equal(request, 2)

await assert.rejects(listPublicCharacters(config, async () => ({
  ok: true, status: 200, json: async () => ({ success: true, data: [...first, ...second] }),
})), /Invalid catalog page/)

console.log('public character catalog pagination and privacy checks passed')
