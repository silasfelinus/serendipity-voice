import assert from 'node:assert/strict'

import { submitChatRequest } from './chat-submit.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { parseSerendipityVoiceRequest } from './voice-router.js'
import type { FetchLike } from './art-submit.js'

function done(text: string) {
  return { success: true, data: { job: { id: 7, provider: 'ollama', model: 'qwen3:4b', status: 'DONE', result: { text } } } }
}

function config(env: Record<string, string>) {
  return loadRuntimeConfig({
    SERENDIPITY_ENABLE_CHAT: 'true',
    SERENDIPITY_KR_SERVICE_TOKEN: 'svc-token',
    SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test/',
    ...env,
  })
}

const chatRequest = parseSerendipityVoiceRequest('Serendipity: why is the relay cranky')
assert.equal(chatRequest.domain, 'chat')

const characterRequest = parseSerendipityVoiceRequest(
  'Serendipity: have Professor Sparklebiscuit explain this as a dungeon quest',
)
assert.equal(characterRequest.domain, 'character')
assert.equal(characterRequest.characterSlug, 'professor-sparklebiscuit')

// Disabled chat never submits.
const disabled = await submitChatRequest(
  loadRuntimeConfig({ SERENDIPITY_KR_SERVICE_TOKEN: 'svc-token' }),
  chatRequest,
  async () => {
    throw new Error('should not fetch')
  },
)
assert.equal(disabled.ok, false)
assert.match(disabled.message, /disabled/i)

// No token never submits.
const noToken = await submitChatRequest(loadRuntimeConfig({ SERENDIPITY_ENABLE_CHAT: 'true' }), chatRequest, async () => {
  throw new Error('should not fetch')
})
assert.equal(noToken.ok, false)
assert.match(noToken.message, /token/i)

// A plain chat request posts a default AMI system prompt, no bot lookup.
let chatUrl = ''
let chatBody: Record<string, unknown> = {}
let chatHeaders: Record<string, string> = {}
const chatFetch: FetchLike = async (url, init) => {
  chatUrl = url
  chatBody = JSON.parse(init.body ?? '')
  chatHeaders = init.headers
  return {
    ok: true,
    status: 200,
    json: async () => (done('The relay just needs a snack.')),
  }
}
const chatOutcome = await submitChatRequest(config({}), chatRequest, chatFetch)
assert.equal(chatOutcome.ok, true)
assert.equal(chatOutcome.message, 'The relay just needs a snack.')
assert.equal(chatUrl, 'https://kr.test/api/text-jobs')
assert.equal(chatHeaders['X-KR-API-Token'], 'svc-token')
const chatMessages = chatBody.messages as Array<{ role: string; content: string }>
assert.equal(chatMessages[0]?.role, 'system')
assert.match(chatMessages[0]?.content ?? '', /You are AMI/)
assert.equal(chatMessages[1]?.content, 'why is the relay cranky')

// A character request looks up the bot by slug and uses its prompt.
let lookupUrl = ''
let postedMessages: Array<{ role: string; content: string }> = []
let calls = 0
const characterFetch: FetchLike = async (url, init) => {
  calls += 1
  if (init.method === 'GET') {
    lookupUrl = url
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: [{ id: 1, name: 'Professor Sparklebiscuit', slug: 'professor-sparklebiscuit', prompt: 'You are a whimsical dungeon master.' }],
      }),
    }
  }
  postedMessages = JSON.parse(init.body ?? '').messages
  return { ok: true, status: 200, json: async () => (done('Roll for initiative!')) }
}
const characterOutcome = await submitChatRequest(config({}), characterRequest, characterFetch)
assert.equal(characterOutcome.ok, true)
assert.equal(characterOutcome.characterName, 'Professor Sparklebiscuit')
assert.equal(characterOutcome.message, 'Roll for initiative!')
assert.equal(calls, 2)
assert.match(lookupUrl, /\/api\/bots\?pageSize=200$/)
assert.match(postedMessages[0]?.content ?? '', /whimsical dungeon master/)

// An unmatched character slug falls back to a generic named persona.
const unmatchedFetch: FetchLike = async (url, init) => {
  if (init.method === 'GET') {
    return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) }
  }
  postedMessages = JSON.parse(init.body ?? '').messages
  return { ok: true, status: 200, json: async () => (done('Hello, adventurer.')) }
}
const unmatched = await submitChatRequest(config({}), characterRequest, unmatchedFetch)
assert.equal(unmatched.ok, true)
assert.equal(unmatched.characterName, undefined)
assert.match(postedMessages[0]?.content ?? '', /You are Professor Sparklebiscuit/)

// A non-OK response surfaces the server message.
const failFetch: FetchLike = async () => ({
  ok: false,
  status: 402,
  json: async () => ({ message: 'Not enough mana' }),
})
const failed = await submitChatRequest(config({}), chatRequest, failFetch)
assert.equal(failed.ok, false)
assert.match(failed.message, /rejected.*402/)

// Empty content is treated as a failure, not a silent empty reply.
const emptyFetch: FetchLike = async () => ({
  ok: true,
  status: 200,
  json: async () => (done('   ')),
})
const empty = await submitChatRequest(config({}), chatRequest, emptyFetch)
assert.equal(empty.ok, false)
assert.match(empty.message, /no content/i)

assert.equal(chatBody.provider, 'ollama')
assert.equal(chatBody.priority, 100)
assert.match(String(chatBody.idempotencyKey), /^voice:/)
let queuedCalls = 0
const queued = await submitChatRequest(config({}), chatRequest, async (url, init) => {
  queuedCalls++
  assert.match(url, /\/api\/text-jobs(?:\/7)?$/)
  return { ok: true, status: 200, json: async () => ({
    success: true, data: { job: { id: 7, provider: 'ollama', model: 'qwen3:4b', status: 'PENDING' } },
  }) }
}, undefined, async () => {})
assert.equal(queued.state, 'queued')
assert.equal(queuedCalls, 5)
assert.equal(queued.jobId, 7)
assert.match(queued.message, /not ready/)
let delayedReads = 0
let delayedPosts = 0
const delayed = await submitChatRequest(config({}), chatRequest, async (_url, init) => {
  if (init.method === 'POST') delayedPosts++
  else delayedReads++
  return { ok: true, status: 200, json: async () => delayedReads === 2
    ? done('A delayed local reply.')
    : ({ success: true, data: { job: { id: 7, provider: 'ollama', model: 'qwen3:4b', status: 'CLAIMED' } } }) }
}, undefined, async () => {})
assert.equal(delayedPosts, 1)
assert.equal(delayedReads, 2)
assert.equal(delayed.state, 'done')
assert.equal(delayed.message, 'A delayed local reply.')
console.log('chat-submit: local queue checks passed')
