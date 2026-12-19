import assert from 'node:assert/strict'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { isAdminSession, krAdminSessionVerifier } from './kr-session.js'
import type { FetchLike } from './art-submit.js'

const admin = { success: true, data: { id: 1, authKind: 'jwt', isServerKey: false, isActive: true, isAdmin: true, roles: ['ADMIN'] } }
assert.equal(isAdminSession(admin), true)
for (const change of [{ isAdmin: false }, { roles: ['FAMILY'] }, { isServerKey: true }, { authKind: 'api-token' }, { isActive: false }, { id: 0 }])
  assert.equal(isAdminSession({ success: true, data: { ...admin.data, ...change } }), false)
assert.equal(isAdminSession({ success: false, data: admin.data }), false)
assert.equal(isAdminSession(null), false)
assert.throws(() => krAdminSessionVerifier('http://kr.example'))

const adminJwt = 'aaaaaaaaaa.bbbbbbbbbbbb.cccccccccccc'
const familyJwt = 'dddddddddd.eeeeeeeeeeee.ffffffffffff'
let calls = 0
let time = 1_000
const seen: string[] = []
const fetchImpl: FetchLike = async (url, init) => {
  calls++
  seen.push(url)
  assert.equal(init.redirect, 'error')
  const bearer = init.headers.authorization
  const body = bearer === 'Bearer ' + adminJwt ? admin : { success: true, data: { ...admin.data, isAdmin: false, roles: ['FAMILY'] } }
  return { ok: true, status: 200, json: async () => body }
}
const verify = krAdminSessionVerifier('https://kr.test/', fetchImpl, () => time)
assert.equal(await verify('not-a-jwt'), false)
assert.equal(calls, 0)
const [a, b] = await Promise.all([verify(adminJwt), verify(adminJwt)])
assert.equal(a && b, true)
assert.equal(calls, 1, 'concurrent checks coalesce')
assert.deepEqual(seen, ['https://kr.test/api/users/me'])
assert.equal(await verify(adminJwt), true)
assert.equal(calls, 1, 'cached')
time += 61_000
assert.equal(await verify(adminJwt), true)
assert.equal(calls, 2, 'cache expires')
assert.equal(await verify(familyJwt), false)

const failing: FetchLike = async () => { throw new Error('offline') }
assert.equal(await krAdminSessionVerifier('https://kr.test', failing)(adminJwt), false)

// The relay accepts the local key or an admin session; nothing else.
const token = 'test-only-local-credential-32-characters'
const server = createLocalServer({ token, config: loadRuntimeConfig({}), origins: ['https://kindrobots.org'], verifySession: verify })
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
assert.ok(addr && typeof addr !== 'string')
const health = (bearer: string, origin = 'https://kindrobots.org') =>
  fetch('http://127.0.0.1:' + addr.port + '/api/health', { headers: { authorization: 'Bearer ' + bearer, origin } }).then(r => r.status)
try {
  assert.equal(await health(token), 200)
  assert.equal(await health(adminJwt), 200)
  assert.equal(await health(familyJwt), 401)
  assert.equal(await health('aaaaaaaaaa.bbbbbbbbbbbb.zzzzzzzzzzzz'), 401)
  assert.equal(await health(adminJwt, 'https://untrusted.example'), 403)
} finally {
  await new Promise(resolve => server.close(resolve))
}

// Without a local key, the session path alone keeps the relay usable.
const keyless = createLocalServer({ token: '', config: loadRuntimeConfig({}), verifySession: verify })
await new Promise<void>(resolve => keyless.listen(0, '127.0.0.1', resolve))
const keylessAddr = keyless.address()
assert.ok(keylessAddr && typeof keylessAddr !== 'string')
try {
  const status = (bearer: string) => fetch('http://127.0.0.1:' + keylessAddr.port + '/api/health', { headers: { authorization: 'Bearer ' + bearer } }).then(r => r.status)
  assert.equal(await status(adminJwt), 200)
  assert.equal(await status(''), 401)
} finally {
  await new Promise(resolve => keyless.close(resolve))
}
console.log('kr-session tests passed')
