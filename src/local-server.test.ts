import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConversationReservation } from './conversation-reservation.js'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { resetBus, busSnapshot } from './relay-bus.js'
import { ListenerLease, LISTENER_TTL_MS, PLAYBACK_TTL_MS } from './listener-lease.js'

const token = 'test-only-local-credential-32-characters'
const config = loadRuntimeConfig({})
const server = createLocalServer({ token, config, origins: ['https://kindrobots.org'] })
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
assert.ok(addr && typeof addr !== 'string')
const base = 'http://127.0.0.1:' + addr.port
const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' }
const packet = { text: 'Serendipity: turn butterflies on', requestId: randomUUID(), createdAt: Date.now() }
const post = (data: unknown, extra = {}) => fetch(base + '/api/handle', { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(data) })
try {
  resetBus()
  assert.equal((await fetch(base + '/api/bus')).status, 401)
  assert.equal((await fetch(base + '/api/characters')).status, 401)
  assert.equal((await fetch(base + '/api/conversation')).status, 401)
  assert.equal((await fetch(base + '/api/conversation', { headers })).status, 503)
  assert.equal((await fetch(base + '/api/characters', { headers })).status, 503)
  assert.equal((await post(packet, { authorization: 'Bearer incorrect' })).status, 401)
  assert.equal((await post(packet, { origin: 'https://untrusted.example' })).status, 403)
  // Fetch/Undici can overwrite Host; use Node HTTP so the actual wire header is tested.
  const wrongHostStatus = await new Promise<number | undefined>((resolve, reject) => {
    const req = request(base + '/api/health', { headers: { ...headers, host: 'untrusted.example' } }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
  assert.equal(wrongHostStatus, 403)
  assert.equal((await fetch(base + '/api/alexa', { method: 'POST', headers })).status, 404)
  assert.equal((await post({ ...packet, text: 'turn butterflies on' })).status, 400)
  assert.equal((await post({ ...packet, createdAt: Date.now() - 600_000 })).status, 400)
  assert.equal((await post({ ...packet, text: 'x'.repeat(17_000) })).status, 413)
  assert.equal((await fetch(base + '/api/handle', { method: 'POST', headers, body: '{' })).status, 400)
  assert.equal((await fetch(base + '/api/commands', { method: 'POST', headers })).status, 405)
  assert.equal(busSnapshot().commands.length, 0)
  const [first, retry] = await Promise.all([post(packet), post(packet)])
  assert.equal(first.status, 200)
  assert.equal(retry.status, 200)
  assert.deepEqual(await first.json(), await retry.json())
  assert.equal(busSnapshot().commands.length, 1)
  const routingHealth = await (await fetch(base + '/api/health', { headers })).json() as { characterQuestionRouting: boolean }
  assert.equal(routingHealth.characterQuestionRouting, true)
  const question = await post({ ...packet, requestId: randomUUID(), text: 'Serendipity: ask ami turn butterflies on' })
  assert.equal(question.status, 200)
  assert.equal((await question.json() as { adapter: string }).adapter, 'character')
  assert.equal(busSnapshot().commands.length, 1)
  assert.equal((await post({ ...packet, text: 'Serendipity: turn butterflies off' })).status, 409)
  const feed = await fetch(base + '/api/commands?since=0', { headers })
  const data = await feed.json() as { commands: unknown[]; bootId: string }
  assert.equal(data.commands.length, 1)
  assert.ok(data.bootId)
  assert.equal((await post({ ...packet, requestId: randomUUID(), text: 'Serendipity:generate art of a fox' })).status, 200)
  const leasePost = (operation: string, payload: unknown, extra = {}) =>
    fetch(base + '/api/listening/' + operation, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(payload) })
  const browser = { clientId: randomUUID(), source: 'browser' }
  const windows = { clientId: randomUUID(), source: 'windows' }
  assert.equal((await leasePost('acquire', browser, { authorization: 'Bearer wrong' })).status, 401)
  const preflight = await fetch(base + '/api/listening/acquire', {
    method: 'OPTIONS', headers: { origin: 'https://kindrobots.org', 'access-control-request-private-network': 'true' }
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-private-network'), 'true')
  const [browserResponse, windowsResponse] = await Promise.all([leasePost('acquire', browser), leasePost('acquire', windows)])
  assert.deepEqual([browserResponse.status, windowsResponse.status].sort(), [200, 409])
  const owner = browserResponse.ok ? browser : windows
  const other = browserResponse.ok ? windows : browser
  const grant = await (browserResponse.ok ? browserResponse : windowsResponse).json() as { leaseId: string; bootId: string }
  const held = { ...owner, leaseId: grant.leaseId }
  const status = await (await fetch(base + '/api/listening', { headers })).json() as Record<string, unknown>
  assert.equal(status.source, owner.source)
  assert.equal(status.leaseId, undefined)
  const speech = { ...packet, requestId: randomUUID(), ...held }
  assert.equal((await leasePost('command', { ...speech, ...other })).status, 409)
  assert.equal((await leasePost('renew', { ...other, leaseId: grant.leaseId })).status, 409)
  const accepted = await leasePost('command', speech)
  assert.equal(accepted.status, 200)
  const before = busSnapshot().commands.length
  assert.equal((await leasePost('command', speech)).status, 200)
  assert.equal(busSnapshot().commands.length, before)
  assert.equal((await leasePost('renew', held)).status, 200)
  assert.equal((await leasePost('release', held)).status, 200)
  assert.equal((await leasePost('command', speech)).status, 409)
  assert.equal((await leasePost('acquire', other)).status, 200)
  assert.equal((await leasePost('release', held)).status, 409)
  const playbackClient = { clientId: randomUUID() }
  const playbackPost = (action: string, data: unknown, extra = {}) => fetch(base + '/api/playback/' + action, {
    method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(data),
  })
  assert.equal((await playbackPost('acquire', playbackClient, { authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await playbackPost('acquire', playbackClient, { origin: 'https://untrusted.example' })).status, 403)
  const mic = await (await leasePost('acquire', other)).json() as { leaseId: string }
  assert.equal((await playbackPost('acquire', playbackClient)).status, 409)
  assert.equal((await leasePost('release', { ...other, leaseId: mic.leaseId })).status, 200)
  const playing = await playbackPost('acquire', playbackClient)
  assert.equal(playing.status, 200)
  const playback = await playing.json() as { leaseId: string; remainingMs: number }
  assert.equal(playback.remainingMs, PLAYBACK_TTL_MS)
  assert.equal((await leasePost('acquire', browser)).status, 409)
  assert.equal((await leasePost('acquire', windows)).status, 409)
  assert.equal((await playbackPost('acquire', playbackClient)).status, 409)
  assert.equal((await playbackPost('release', { clientId: randomUUID(), leaseId: playback.leaseId })).status, 409)
  assert.equal((await playbackPost('release', { ...playbackClient, leaseId: playback.leaseId })).status, 200)
  let playbackClock = 0
  const playbackLease = new ListenerLease(() => playbackClock)
  playbackLease.acquirePlayback(playbackClient)
  assert.throws(() => playbackLease.acquire(windows))
  playbackClock += PLAYBACK_TTL_MS
  assert.ok(playbackLease.acquire(windows).leaseId)
  let clock = 0
  const lease = new ListenerLease(() => clock)
  const firstLease = lease.acquire(browser)
  clock += 5000
  assert.equal(lease.acquire(browser).remainingMs, LISTENER_TTL_MS - 5000)
  clock += LISTENER_TTL_MS
  const replacement = lease.acquire(windows)
  assert.notEqual(replacement.leaseId, firstLease.leaseId)
  assert.throws(() => lease.renew({ ...browser, leaseId: firstLease.leaseId }))
  assert.throws(() => lease.release({ ...browser, leaseId: firstLease.leaseId }))
  assert.equal(lease.status().source, 'windows')
  const health = await fetch(base + '/api/health', { headers })
  assert.equal((await health.json() as { mode: string }).mode, 'draft-only')
} finally {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
  resetBus()
}
// Exercise the actual authenticated HTTP entry, not just the adapter.
let textPosts = 0
let upstreamReads = 0
let queueNextChat = false
let resultReads = 0
const enabledConfig = loadRuntimeConfig({
  SERENDIPITY_ENABLE_CHAT: 'true',
  SERENDIPITY_ENABLE_ART: 'true',
  SERENDIPITY_ENABLE_DREAM_READS: 'true',
  SERENDIPITY_KR_SERVICE_TOKEN: 'synthetic-service-token',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
})
const reservationDir = mkdtempSync(join(tmpdir(), 'serendipity-conversation-'))
const reservationPath = join(reservationDir, 'request.json')
const enabledServer = createLocalServer({
  token, config: enabledConfig, conversationPath: reservationPath,
  fetchImpl: async (url, init) => {
    if (init.method === 'GET') {
      if (new URL(url).pathname.startsWith('/api/text-jobs/')) {
        resultReads++
        if (resultReads === 1) return { ok: false, status: 503, json: async () => ({}) }
        return { ok: true, status: 200, json: async () => ({ success: true, data: { job: {
          id: textPosts, provider: 'ollama', model: 'qwen3:4b', status: 'DONE', result: { text: 'Delayed fixture reply.' },
        } } }) }
      }
      if (new URL(url).pathname === '/api/bots') {
        assert.deepEqual(init.headers, {})
        return { ok: true, status: 200, json: async () => ({
          success: true, data: [
            { slug: 'ami', name: 'AMI', isPublic: true, isMature: false, prompt: 'not returned' },
            { slug: 'private', name: 'Private', isPublic: false, isMature: false },
            { slug: 'mature', name: 'Mature', isPublic: true, isMature: true },
          ],
        }) }
      }
      upstreamReads++
      assert.equal(new URL(url).pathname, '/api/dreams')
      assert.equal(init.headers['x-admin-token'], undefined)
      return { ok: true, status: 200, json: async () => ({
        success: true, count: 1, data: [{ title: 'Redwood Library',
          slug: 'redwood-library', description: 'A library in the woods.',
          isPublic: true, isActive: true, isMature: false }],
      }) }
    }
    textPosts++
    assert.equal(url, 'https://kr.test/api/text-jobs')
    assert.equal(init.headers['x-admin-token'], 'synthetic-service-token')
    const job = JSON.parse(init.body ?? '{}')
    assert.equal(job.provider, 'ollama')
    if (queueNextChat) {
      queueNextChat = false
      return { ok: true, status: 201, json: async () => ({ success: true, data: { job: {
        id: textPosts, provider: 'ollama', model: 'qwen3:4b', status: 'PENDING',
      } } }) }
    }
    return { ok: true, status: 201, json: async () => ({
      success: true, data: { job: { id: textPosts, provider: 'ollama',
        model: 'qwen3:4b', status: 'DONE', result: { text: 'Local fixture reply.' } } },
    }) }
  },
})
await new Promise<void>(resolve => enabledServer.listen(0, '127.0.0.1', resolve))
const enabledAddr = enabledServer.address()
assert.ok(enabledAddr && typeof enabledAddr !== 'string')
const enabledBase = 'http://127.0.0.1:' + enabledAddr.port
const sendEnabled = (path: string, data: unknown, authorized = true) =>
  fetch(enabledBase + path, { method: 'POST',
    headers: authorized ? headers : { 'content-type': 'application/json' },
    body: JSON.stringify(data) })
const fresh = (text: string) => ({ text, requestId: randomUUID(), createdAt: Date.now() })
try {
  const health = await fetch(enabledBase + '/api/health', { headers })
  assert.equal((await health.json() as { mode: string }).mode, 'local-text')
  const reservationUrl = enabledBase + '/api/conversation'
  const clientId = randomUUID()
  const reserve = (action: string, id = clientId) => sendEnabled('/api/conversation', { action, clientId: id })
  assert.equal((await fetch(reservationUrl)).status, 401)
  assert.equal((await sendEnabled('/api/conversation', { action: 'acquire', clientId }, false)).status, 401)
  assert.equal((await reserve('renew')).status, 409)
  assert.equal((await reserve('acquire')).status, 200)
  assert.equal((await reserve('acquire', randomUUID())).status, 409)
  assert.equal((await reserve('renew')).status, 200)
  const requestFile = JSON.parse(readFileSync(reservationPath, 'utf8'))
  assert.deepEqual(Object.keys(requestFile).sort(), ['expiresAtMs', 'model', 'version'])
  assert.equal(requestFile.model, 'qwen3:4b')
  assert.ok(requestFile.expiresAtMs > Date.now())
  assert.equal((await reserve('release', randomUUID())).status, 409)
  assert.equal((await reserve('release')).status, 200)
  assert.equal(JSON.parse(readFileSync(reservationPath, 'utf8')).expiresAtMs, 0)
  let clock = 1000
  const lease = new ConversationReservation(reservationPath, 'qwen3:4b', () => clock)
  lease.update({ action: 'acquire', clientId }, 'local')
  clock += 30_001
  assert.equal(lease.status().requested, false)
  assert.throws(() => lease.update({ action: 'renew', clientId }, 'local'))
  lease.update({ action: 'acquire', clientId: randomUUID() }, 'local')
  assert.equal(lease.status().requested, true)
  assert.equal((await fetch(enabledBase + '/api/characters')).status, 401)
  const catalog = await fetch(enabledBase + '/api/characters', { headers })
  assert.equal(catalog.status, 200)
  assert.deepEqual(await catalog.json(), { characters: [{ slug: 'ami', name: 'AMI' }] })
  const chat = fresh('Serendipity: why is the relay cranky')
  assert.equal((await sendEnabled('/api/handle', chat, false)).status, 401)
  assert.equal(textPosts, 0)
  const responses = await Promise.all([
    sendEnabled('/api/handle', chat), sendEnabled('/api/handle', chat),
  ])
  for (const res of responses) {
    assert.equal(res.status, 200)
    assert.equal((await res.json() as { spokenText: string }).spokenText, 'Local fixture reply.')
  }
  assert.equal(textPosts, 1, 'replay must not create a second TextJob')
  const native = { clientId: randomUUID(), source: 'windows' }
  const grant = await (await sendEnabled('/api/listening/acquire', native)).json() as { leaseId: string }
  const leased = { ...fresh('Serendipity: why is the relay cranky'), ...native, leaseId: grant.leaseId }
  const speech = await sendEnabled('/api/listening/command', leased)
  assert.equal(speech.status, 200)
  assert.equal((await speech.json() as { spokenText: string }).spokenText, 'Local fixture reply.')
  assert.equal(textPosts, 2)
  assert.equal((await sendEnabled('/api/listening/release', { ...native, leaseId: grant.leaseId })).status, 200)
  assert.equal((await sendEnabled('/api/listening/command', leased)).status, 409)
  const dream = await sendEnabled('/api/handle', fresh('Serendipity: continue the Redwood Library dream'))
  const story = await dream.json() as { spokenText: string; requiresConfirmation: boolean }
  assert.match(story.spokenText, /Story draft: Local fixture reply/)
  assert.equal(story.requiresConfirmation, true)
  assert.equal(textPosts, 3)
  assert.equal(upstreamReads, 1)
  const art = await sendEnabled('/api/handle', fresh('Serendipity: generate art of a fox'))
  assert.equal((await art.json() as { requiresConfirmation: boolean }).requiresConfirmation, true)
  assert.equal(textPosts, 3, 'art remains a draft')
  queueNextChat = true
  const queuedPacket = fresh('Serendipity: why is the relay cranky')
  const queued = await (await sendEnabled('/api/handle', queuedPacket)).json() as { textJob: { id: number; state: string } }
  assert.deepEqual(queued.textJob, { id: 4, state: 'queued' })
  const receiptUrl = enabledBase + '/api/replies/' + queuedPacket.requestId
  assert.equal((await fetch(receiptUrl)).status, 401)
  assert.equal((await fetch(receiptUrl, { headers: { ...headers, origin: 'https://kindrobots.org' } })).status, 403)
  assert.equal((await fetch(enabledBase + '/api/replies/' + randomUUID(), { headers })).status, 404)
  const followups = await Promise.all([fetch(receiptUrl, { headers }), fetch(receiptUrl, { headers })])
  for (const response of followups) {
    assert.equal(response.status, 200)
    const reply = await response.json() as { spokenText: string; textJob: { state: string } }
    assert.equal(reply.textJob.state, 'done')
    assert.equal(reply.spokenText, 'Delayed fixture reply.')
  }
  assert.equal(resultReads, 2, 'coalesce reads and cache terminal receipt')
  assert.equal(textPosts, 4, 'followup must not enqueue twice')
  assert.equal((await fetch(receiptUrl, { headers })).status, 200)
  assert.equal(resultReads, 2)
} finally {
  rmSync(reservationDir, { recursive: true, force: true })
  enabledServer.closeAllConnections()
  await new Promise<void>(resolve => enabledServer.close(() => resolve()))
  resetBus()
}
console.log('local-server: HTTP authentication, limits, replay and opt-in local text checks passed')
