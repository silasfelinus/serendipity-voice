import assert from 'node:assert/strict'

import { loadRelayConfig } from './config.js'
import {
  toA1111Body,
  processOnce,
  type FetchLike,
  type ArtJob,
} from './relay-agent.js'

const config = loadRelayConfig({
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
  SERENDIPITY_KR_SERVICE_TOKEN: 'svc',
  SERENDIPITY_A1111_URL: 'http://127.0.0.1:7860',
  SERENDIPITY_RELAY_USER_ID: '1',
})

// --- config defaults ---
assert.deepEqual(config.engines, ['A1111'])
assert.equal(config.krUserId, 1)
assert.equal(config.agentId, 'serendipity-relay')
assert.deepEqual(loadRelayConfig({ SERENDIPITY_RELAY_ENGINES: 'a1111,comfy' }).engines, ['A1111', 'COMFY'])
assert.deepEqual(loadRelayConfig({ SERENDIPITY_RELAY_ENGINES: 'junk' }).engines, ['A1111'])

// --- payload mapping ---
const body = toA1111Body({ promptString: 'a fox', cfg: 5, steps: 25, width: 768, height: 512, seed: 7 })
assert.equal(body.prompt, 'a fox')
assert.equal(body.cfg_scale, 5)
assert.equal(body.steps, 25)
assert.equal(body.width, 768)
assert.equal(body.sampler_index, 'Euler a')
assert.equal(body.seed, 7)
assert.equal(toA1111Body({}).steps, 20) // defaults

// --- idle when the queue is empty ---
const idleFetch: FetchLike = async (url) => {
  assert.match(url, /\/api\/art\/queue\/claim$/)
  return { ok: true, status: 200, json: async () => ({ success: true, data: { job: null } }) }
}
assert.deepEqual(await processOnce(config, idleFetch), { outcome: 'idle' })

// --- happy path: claim → render → upload → complete ---
const job: ArtJob = { id: 42, engine: 'A1111', payload: { promptString: 'a fox', collection: 'serendipity' }, userId: 9 }
const calls: string[] = []
const bodies: Record<string, unknown> = {}
const happyFetch: FetchLike = async (url, init) => {
  calls.push(url)
  const payload = init.body ? JSON.parse(init.body) : {}
  if (url.endsWith('/api/art/queue/claim')) {
    assert.equal(init.headers['X-KR-API-Token'], 'svc')
    return { ok: true, status: 200, json: async () => ({ success: true, data: { job } }) }
  }
  if (url.endsWith('/sdapi/v1/txt2img')) {
    assert.equal(payload.prompt, 'a fox')
    return { ok: true, status: 200, json: async () => ({ images: ['ZmFrZS1wbmc='] }) }
  }
  if (url.endsWith('/api/art/save-generated')) {
    bodies.upload = payload
    return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 555 } }) }
  }
  if (url.endsWith('/api/art/queue/42/complete')) {
    bodies.complete = payload
    return { ok: true, status: 200, json: async () => ({ success: true }) }
  }
  throw new Error(`unexpected url ${url}`)
}

const done = await processOnce(config, happyFetch)
assert.deepEqual(done, { outcome: 'done', jobId: 42, artImageId: 555 })
// upload attributed to the service user (not the job's requester), prompt carried, collection preserved
assert.equal((bodies.upload as Record<string, unknown>).userId, 1)
assert.equal((bodies.upload as Record<string, unknown>).promptString, 'a fox')
assert.equal((bodies.upload as Record<string, unknown>).collection, 'serendipity')
assert.equal((bodies.upload as Record<string, unknown>).imageBase64, 'ZmFrZS1wbmc=')
// complete reported success with the artImageId
assert.deepEqual(bodies.complete, { success: true, artImageId: 555 })
assert.ok(calls.some((u) => u.endsWith('/sdapi/v1/txt2img')))

// --- a render failure is reported back as a job failure (KR retries) ---
let completedFail: Record<string, unknown> | null = null
const failFetch: FetchLike = async (url, init) => {
  if (url.endsWith('/claim')) return { ok: true, status: 200, json: async () => ({ success: true, data: { job } }) }
  if (url.endsWith('/sdapi/v1/txt2img')) return { ok: false, status: 500, json: async () => ({}) }
  if (url.endsWith('/complete')) {
    completedFail = init.body ? JSON.parse(init.body) : {}
    return { ok: true, status: 200, json: async () => ({ success: true }) }
  }
  throw new Error(`unexpected ${url}`)
}
const failed = await processOnce(config, failFetch)
assert.equal(failed.outcome, 'failed')
assert.equal((completedFail as unknown as { success: boolean }).success, false)

// --- a non-A1111 job is declined (fails fast, does not render) ---
const comfyJob: ArtJob = { id: 7, engine: 'COMFY', payload: {} }
let comfyRendered = false
const comfyFetch: FetchLike = async (url, init) => {
  if (url.endsWith('/claim')) return { ok: true, status: 200, json: async () => ({ success: true, data: { job: comfyJob } }) }
  if (url.endsWith('/sdapi/v1/txt2img')) { comfyRendered = true; return { ok: true, status: 200, json: async () => ({ images: ['x'] }) } }
  if (url.endsWith('/complete')) return { ok: true, status: 200, json: async () => ({ success: true }) }
  throw new Error(`unexpected ${url}`)
}
const declined = await processOnce(config, comfyFetch)
assert.equal(declined.outcome, 'failed')
assert.equal(comfyRendered, false)

console.log('relay-agent: 22 checks passed')
