import assert from 'node:assert/strict'

import { submitArtGeneration, type FetchLike } from './art-submit.js'
import { loadRuntimeConfig } from './runtime-config.js'
import type { SerendipityCommand } from './commands.js'

const command: SerendipityCommand = {
  target: 'art',
  action: 'draft',
  prompt: 'a fox',
  size: '768x512',
  gallery: 'critters',
  spokenText: 'Art draft ready: a fox',
  source: 'serendipity-voice',
}

function config(env: Record<string, string>) {
  return loadRuntimeConfig({
    SERENDIPITY_ENABLE_ART: 'true',
    SERENDIPITY_KR_SERVICE_TOKEN: 'svc-token',
    SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test/',
    ...env,
  })
}

// Disabled art never submits.
const disabled = await submitArtGeneration(
  loadRuntimeConfig({ SERENDIPITY_KR_SERVICE_TOKEN: 'svc-token' }),
  command,
  async () => {
    throw new Error('should not fetch')
  },
)
assert.equal(disabled.ok, false)
assert.match(disabled.message, /disabled/i)

// No token never submits.
const noToken = await submitArtGeneration(
  loadRuntimeConfig({ SERENDIPITY_ENABLE_ART: 'true' }),
  command,
  async () => {
    throw new Error('should not fetch')
  },
)
assert.equal(noToken.ok, false)
assert.match(noToken.message, /token/i)

// Conductor mode (default) posts to /api/conductor/art-request, request_art-style.
let condUrl = ''
let condBody: Record<string, unknown> = {}
let condHeaders: Record<string, string> = {}
const condFetch: FetchLike = async (url, init) => {
  condUrl = url
  condBody = JSON.parse(init.body ?? '')
  condHeaders = init.headers
  return { ok: true, status: 201, json: async () => ({ success: true, message: 'Art request added to Conductor.' }) }
}
const conductor = await submitArtGeneration(config({ SERENDIPITY_ART_SUBMIT_MODE: 'conductor' }), command, condFetch)
assert.equal(conductor.ok, true)
assert.equal(conductor.mode, 'conductor')
assert.equal(condUrl, 'https://kr.test/api/conductor/art-request')
assert.equal(condHeaders['X-KR-API-Token'], 'svc-token')
assert.equal(condBody.prompt, 'a fox')
assert.equal(condBody.variant, 'image')
assert.equal(condBody.src, '/images/critters/a-fox.webp')
assert.match(conductor.message, /Conductor/)

// The default mode is conductor when unspecified.
let defUrl = ''
const defFetch: FetchLike = async (url) => {
  defUrl = url
  return { ok: true, status: 201, json: async () => ({ success: true }) }
}
await submitArtGeneration(config({}), command, defFetch)
assert.match(defUrl, /\/api\/conductor\/art-request$/)

// Queue mode posts to /api/art/queue with the A1111 envelope + parsed size.
let seenUrl = ''
let seenBody: unknown = null
const queueFetch: FetchLike = async (url, init) => {
  seenUrl = url
  seenBody = JSON.parse(init.body ?? '')
  assert.equal(init.headers['x-admin-token'], 'svc-token')
  return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 42 } }) }
}
const queued = await submitArtGeneration(config({ SERENDIPITY_ART_SUBMIT_MODE: 'queue' }), command, queueFetch)
assert.equal(queued.ok, true)
assert.equal(queued.mode, 'queue')
assert.equal(queued.jobId, 42)
assert.equal(seenUrl, 'https://kr.test/api/art/queue')
assert.equal((seenBody as { engine: string }).engine, 'A1111')
const qPayload = (seenBody as { payload: Record<string, unknown> }).payload
assert.equal(qPayload.promptString, 'a fox')
assert.equal(qPayload.width, 768)
assert.equal(qPayload.height, 512)
assert.equal(qPayload.collectionLabel, 'critters')

// Generate mode posts to /api/art/generate with promptString at top level.
let genUrl = ''
let genBody: Record<string, unknown> = {}
const genFetch: FetchLike = async (url, init) => {
  genUrl = url
  genBody = JSON.parse(init.body ?? '')
  return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 9 } }) }
}
const generated = await submitArtGeneration(config({ SERENDIPITY_ART_SUBMIT_MODE: 'generate' }), command, genFetch)
assert.equal(generated.ok, true)
assert.equal(generated.mode, 'generate')
assert.equal(generated.imageId, 9)
assert.equal(genUrl, 'https://kr.test/api/art/generate')
assert.equal(genBody.promptString, 'a fox')

// A resolved voice identity attaches its Kind Robots userId to the payload.
let ownedQueueBody: unknown = null
const ownedQueueFetch: FetchLike = async (url, init) => {
  ownedQueueBody = JSON.parse(init.body ?? '')
  return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 51 } }) }
}
await submitArtGeneration(config({ SERENDIPITY_ART_SUBMIT_MODE: 'queue' }), command, ownedQueueFetch, {
  personId: 'amzn1.ask.person.SILAS',
  userId: 5,
  name: 'Silas',
  known: true,
})
assert.equal((ownedQueueBody as { payload: Record<string, unknown> }).payload.userId, 5)

let ownedCondBody: Record<string, unknown> = {}
const ownedCondFetch: FetchLike = async (url, init) => {
  ownedCondBody = JSON.parse(init.body ?? '')
  return { ok: true, status: 201, json: async () => ({ success: true }) }
}
await submitArtGeneration(config({ SERENDIPITY_ART_SUBMIT_MODE: 'conductor' }), command, ownedCondFetch, {
  userId: 7,
  known: false,
})
assert.equal(ownedCondBody.userId, 7)

// With no identity, no userId is added (unchanged behavior).
let anonBody: unknown = null
const anonFetch: FetchLike = async (url, init) => {
  anonBody = JSON.parse(init.body ?? '')
  return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 1 } }) }
}
await submitArtGeneration(config({ SERENDIPITY_ART_SUBMIT_MODE: 'queue' }), command, anonFetch)
assert.equal((anonBody as { payload: Record<string, unknown> }).payload.userId, undefined)

// A non-OK response surfaces the server message.
const failFetch: FetchLike = async () => ({
  ok: false,
  status: 402,
  json: async () => ({ message: 'Not enough mana' }),
})
const failed = await submitArtGeneration(config({}), command, failFetch)
assert.equal(failed.ok, false)
assert.equal(failed.status, 402)
assert.match(failed.message, /Not enough mana/)

console.log('art-submit: 33 checks passed')
