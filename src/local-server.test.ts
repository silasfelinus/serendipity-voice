import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { resetBus, busSnapshot } from './relay-bus.js'
import { ListenerLease, LISTENER_TTL_MS } from './listener-lease.js'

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
console.log('local-server: HTTP authentication, limits and replay checks passed')
