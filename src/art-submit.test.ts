import assert from 'node:assert/strict'
import { submitConfirmedArt, type FetchLike, type ConfirmedArtContext } from './art-submit.js'
import { loadRuntimeConfig } from './runtime-config.js'
import type { SerendipityCommand } from './commands.js'

const command: SerendipityCommand = { target: 'art', action: 'draft', prompt: 'a fox',
  style: 'painted cartoon', size: '768x512', gallery: 'critters', spokenText: 'Art draft', source: 'serendipity-voice' }
const approval: ConfirmedArtContext = { confirmed: true,
  userCredential: 'synthetic-user-art-credential', requestId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }
const config = loadRuntimeConfig({ SERENDIPITY_ENABLE_ART: 'true',
  SERENDIPITY_KR_SERVICE_TOKEN: 'synthetic-admin', SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test/' })
let calls = 0
let seenBody = ''
const fetchReceipt = (data: unknown, status = 201): FetchLike => async (url, init) => {
  calls++
  assert.equal(url, 'https://kr.test/api/art/enqueue')
  assert.equal(init.method, 'POST')
  assert.deepEqual(init.headers, { authorization: 'Bearer synthetic-user-art-credential', 'content-type': 'application/json' })
  assert.equal(init.redirect, 'error')
  assert.ok(init.signal)
  seenBody = init.body ?? ''
  assert.deepEqual(JSON.parse(seenBody), { promptString: 'a fox\nStyle: painted cartoon',
    width: 768, height: 512, isPublic: false, requestKey: 'serendipity:' + approval.requestId })
  return { ok: status >= 200 && status < 300, status, json: async () => data }
}
const good = fetchReceipt({ success: true, data: { jobId: 42, status: 'PENDING', deduplicated: false } })
assert.equal((await submitConfirmedArt({ ...config, enableArt: false }, command, approval, good)).state, 'draft')
assert.equal((await submitConfirmedArt(config, command, undefined, good)).state, 'draft')
assert.equal((await submitConfirmedArt(config, command, { ...approval, userCredential: 'synthetic-admin' }, good)).state, 'draft')
assert.equal((await submitConfirmedArt({ ...config, artSubmitMode: 'generate' }, command, approval, good)).state, 'draft')
assert.equal((await submitConfirmedArt({ ...config, artSubmitMode: 'conductor' }, command, approval, good)).state, 'draft')
assert.equal((await submitConfirmedArt(config, { ...command, size: '9999x9999' }, approval, good)).state, 'draft')
assert.equal((await submitConfirmedArt(config, { ...command, style: '' }, approval, good)).state, 'draft')
assert.equal((await submitConfirmedArt({ ...config, kindRobotsBaseUrl: 'http://external.example' }, command, approval, good)).state, 'draft')
assert.equal(calls, 0)
const queued = await submitConfirmedArt(config, command, approval, good)
assert.equal(queued.state, 'queued')
assert.ok(queued.ok && queued.jobId === 42 && !queued.deduplicated)
assert.match(queued.message, /No image delivery/)
const previous = seenBody
const reused = await submitConfirmedArt(config, command, approval,
  fetchReceipt({ success: true, data: { jobId: 42, status: 'RUNNING', deduplicated: true } }, 200))
assert.ok(reused.ok && reused.deduplicated && reused.state === 'running')
assert.equal(seenBody, previous)
const rendered = await submitConfirmedArt(config, command, approval,
  fetchReceipt({ success: true, data: { jobId: 42, status: 'DONE', deduplicated: true } }, 200))
assert.ok(rendered.ok && rendered.state === 'rendered')
assert.match(rendered.message, /Delivery is not verified/)
assert.equal((await submitConfirmedArt(config, command, approval, fetchReceipt({ success: true, data: { id: 42 } }))).state, 'unknown')
assert.equal((await submitConfirmedArt(config, command, approval, fetchReceipt({ success: false }, 200))).state, 'unknown')
assert.equal((await submitConfirmedArt(config, command, approval, fetchReceipt({ success: true, data: { jobId: 42, status: 'FAILED' } }))).state, 'unknown')
assert.equal((await submitConfirmedArt(config, command, approval, fetchReceipt({ success: false }, 402))).state, 'rejected')
const count = calls
assert.equal((await submitConfirmedArt(config, command, approval, async () => { calls++; throw Error('offline') })).state, 'unknown')
assert.equal(calls, count + 1, 'never auto-retry ambiguous queue submission')
console.log('confirmed art: durable private queue, receipt and authorization checks passed')
