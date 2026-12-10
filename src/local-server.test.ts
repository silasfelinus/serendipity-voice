import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { resetBus, busSnapshot } from './relay-bus.js'

const token = 'test-only-local-credential-32-characters'
const config = loadRuntimeConfig({})
const server = createLocalServer({ token, config })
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
  const health = await fetch(base + '/api/health', { headers })
  assert.equal((await health.json() as { mode: string }).mode, 'draft-only')
} finally {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
  resetBus()
}
console.log('local-server: HTTP authentication, limits and replay checks passed')
