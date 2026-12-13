import assert from 'node:assert/strict'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { inspectRuntime } from './verify-local-runtime.js'

const token = 'test-only-verify-credential-at-least-32'
const server = createLocalServer({ token, config: loadRuntimeConfig({}),
  origins: ['https://kindrobots.org'] })
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
assert.ok(addr && typeof addr !== 'string')
try {
  const input = { token, port: addr.port, origin: 'https://kindrobots.org' }
  const good = await inspectRuntime(input)
  assert.equal(good.passed, true, JSON.stringify(good))
  assert.equal(good.mode, 'draft-only')
  assert.equal(good.listener, 'idle')
  assert.equal(good.microphoneTested, false)
  assert.equal(good.inferenceTested, false)
  assert.ok(!JSON.stringify(good).includes(token))
  assert.equal((await inspectRuntime({ ...input, requireLocalText: true })).passed, false)
  const badOrigin = await inspectRuntime({ ...input, origin: 'https://unapproved.invalid' })
  assert.equal(badOrigin.checks.approvedOrigin, false)
  assert.equal(badOrigin.passed, false)
  const badToken = await inspectRuntime({ ...input, token: 'wrong-credential-at-least-32-chars' })
  assert.equal(badToken.checks.authenticatedHealth, false)
  assert.equal(badToken.passed, false)
} finally {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
}
console.log('runtime host probe: read-only loopback verification passed')
