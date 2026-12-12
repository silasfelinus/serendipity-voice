import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { resetBus } from './relay-bus.js'

const token = 'test-only-project-credential-32-characters'
let calls = 0
const server = createLocalServer({
  token,
  config: loadRuntimeConfig({ SERENDIPITY_ENABLE_PROJECT_WORK: 'true',
    SERENDIPITY_ENABLE_ART: 'true', SERENDIPITY_ENABLE_CHAT: 'false',
    SERENDIPITY_KR_SERVICE_TOKEN: 'synthetic-test-admin', SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test' }),
  fetchImpl: async (url, init) => {
    calls++
    assert.equal(url, 'https://kr.test/api/conductor/projects')
    assert.equal(init.method, 'GET')
    assert.deepEqual(init.headers, { accept: 'application/json' })
    return { ok: true, status: 200, json: async () => ({
      projection: { status: 'ready', sourceCommitSha: 'a'.repeat(40), syncedAt: '2026-12-10T08:00:00Z' },
      projects: [{ slug: 'serendipity', goal: 'Private voice assistant', tasks: [] }],
    }) }
  },
})
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
assert.ok(address && typeof address !== 'string')
const base = 'http://127.0.0.1:' + address.port
const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' }
const packet = (text: string) => ({ text, requestId: randomUUID(), createdAt: Date.now() })
const post = (data: unknown, auth = headers) => fetch(base + '/api/handle', { method: 'POST', headers: auth, body: JSON.stringify(data) })
try {
  resetBus()
  const command = packet('Serendipity: what is next for serendipity')
  assert.equal((await post(command, { ...headers, authorization: 'Bearer bad' })).status, 401)
  assert.equal(calls, 0)
  const [a, b] = await Promise.all([post(command), post(command)])
  assert.equal(a.status, 200)
  assert.equal(b.status, 200)
  const reply = await a.json() as { spokenText: string }
  assert.match(reply.spokenText, /Private voice assistant/)
  assert.deepEqual(reply, await b.json())
  assert.equal(calls, 1)
  assert.equal((await post(packet('Serendipity: generate art of a fox'))).status, 200)
  const disabledChat = await post(packet('Serendipity: why is the relay cranky'))
  assert.equal(disabledChat.status, 200)
  assert.match((await disabledChat.json() as { spokenText: string }).spokenText, /stub mode/i)
  assert.equal(calls, 1)
} finally {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
  resetBus()
}
console.log('project HTTP: authenticated reads, deduplication and disabled writes passed')
