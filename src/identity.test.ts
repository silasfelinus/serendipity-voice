import assert from 'node:assert/strict'

import { resolvePersonIdentity } from './identity.js'
import { loadRuntimeConfig } from './runtime-config.js'

const config = loadRuntimeConfig({
  SERENDIPITY_PERSON_MAP: '{"amzn1.ask.person.SILAS": {"userId": 5, "name": "Silas"}, "amzn1.ask.person.SHORT": 9}',
  SERENDIPITY_DEFAULT_KR_USER_ID: '1',
})

// A mapped personId resolves to its Kind Robots user + name.
const silas = resolvePersonIdentity(config, 'amzn1.ask.person.SILAS')
assert.equal(silas.known, true)
assert.equal(silas.userId, 5)
assert.equal(silas.name, 'Silas')
assert.equal(silas.personId, 'amzn1.ask.person.SILAS')

// Shorthand "personId: userId" form works too (no name).
const short = resolvePersonIdentity(config, 'amzn1.ask.person.SHORT')
assert.equal(short.known, true)
assert.equal(short.userId, 9)
assert.equal(short.name, undefined)

// An unknown voice is not "known" but still falls back to the default user.
const stranger = resolvePersonIdentity(config, 'amzn1.ask.person.UNKNOWN')
assert.equal(stranger.known, false)
assert.equal(stranger.userId, 1)
assert.equal(stranger.personId, 'amzn1.ask.person.UNKNOWN')

// No personId at all → not known, default user, no personId echoed.
const anon = resolvePersonIdentity(config, undefined)
assert.equal(anon.known, false)
assert.equal(anon.userId, 1)
assert.equal(anon.personId, undefined)

// With no default configured and an unknown voice, userId stays undefined.
const noDefault = loadRuntimeConfig({})
const noOne = resolvePersonIdentity(noDefault, 'amzn1.ask.person.X')
assert.equal(noOne.known, false)
assert.equal(noOne.userId, undefined)

// A malformed person map degrades to empty (no crash, no matches).
const bad = loadRuntimeConfig({ SERENDIPITY_PERSON_MAP: 'not json {' })
assert.deepEqual(bad.personMap, {})
assert.equal(resolvePersonIdentity(bad, 'amzn1.ask.person.SILAS').known, false)

console.log('identity: 15 checks passed')
