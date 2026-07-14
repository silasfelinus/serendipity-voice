import assert from 'node:assert/strict'

import { loadRuntimeConfig } from './runtime-config.js'

const defaults = loadRuntimeConfig({})
assert.equal(defaults.mode, 'local')
assert.equal(defaults.enableArt, false)
assert.equal(defaults.enableChat, false)
assert.equal(defaults.enableMusic, false)
assert.equal(defaults.kindRobotsBaseUrl, 'http://localhost:3000')
assert.equal(defaults.conductorRepo, 'silasfelinus/conductor')
assert.equal(defaults.musicLibraryRoot, undefined)

const configured = loadRuntimeConfig({
  SERENDIPITY_RUNTIME_MODE: 'relay',
  SERENDIPITY_ENABLE_ART: 'true',
  SERENDIPITY_ENABLE_CHAT: 'true',
  SERENDIPITY_ENABLE_MUSIC: '1',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kind-robots.local',
  SERENDIPITY_CONDUCTOR_REPO: 'silasfelinus/conductor',
  SERENDIPITY_MUSIC_LIBRARY_ROOT: '/music',
})
assert.equal(configured.mode, 'relay')
assert.equal(configured.enableArt, true)
assert.equal(configured.enableChat, true)
assert.equal(configured.enableMusic, true)
assert.equal(configured.kindRobotsBaseUrl, 'https://kind-robots.local')
assert.equal(configured.musicLibraryRoot, '/music')

const unknownMode = loadRuntimeConfig({ SERENDIPITY_RUNTIME_MODE: 'moonbase' })
assert.equal(unknownMode.mode, 'local')

// Art submission config.
assert.equal(defaults.artSubmitMode, 'conductor')
assert.equal(defaults.krServiceToken, undefined)
assert.equal(defaults.artServerName, undefined)

const artConfig = loadRuntimeConfig({
  SERENDIPITY_ART_SUBMIT_MODE: 'generate',
  SERENDIPITY_KR_SERVICE_TOKEN: 'secret-token',
  SERENDIPITY_ART_SERVER_NAME: 'studio-a1111',
})
assert.equal(artConfig.artSubmitMode, 'generate')
assert.equal(artConfig.krServiceToken, 'secret-token')
assert.equal(artConfig.artServerName, 'studio-a1111')
assert.equal(loadRuntimeConfig({ SERENDIPITY_ART_SUBMIT_MODE: 'queue' }).artSubmitMode, 'queue')
assert.equal(loadRuntimeConfig({ SERENDIPITY_ART_SUBMIT_MODE: 'nonsense' }).artSubmitMode, 'conductor')

// Alexa signature-verification config.
assert.equal(defaults.alexaVerifySignature, false)
assert.equal(defaults.alexaSkillId, undefined)
const alexaCfg = loadRuntimeConfig({
  SERENDIPITY_ALEXA_VERIFY_SIGNATURE: 'true',
  SERENDIPITY_ALEXA_SKILL_ID: 'amzn1.ask.skill.abc',
})
assert.equal(alexaCfg.alexaVerifySignature, true)
assert.equal(alexaCfg.alexaSkillId, 'amzn1.ask.skill.abc')

// Personalization config: person map (full + shorthand) and default user.
assert.deepEqual(defaults.personMap, {})
assert.equal(defaults.defaultKrUserId, undefined)
const personCfg = loadRuntimeConfig({
  SERENDIPITY_PERSON_MAP: '{"p.a": {"userId": 5, "name": "Silas"}, "p.b": 9}',
  SERENDIPITY_DEFAULT_KR_USER_ID: '1',
})
assert.deepEqual(personCfg.personMap['p.a'], { userId: 5, name: 'Silas' })
assert.deepEqual(personCfg.personMap['p.b'], { userId: 9 })
assert.equal(personCfg.defaultKrUserId, 1)
assert.deepEqual(loadRuntimeConfig({ SERENDIPITY_PERSON_MAP: 'garbage{' }).personMap, {})

console.log('runtime-config: 19 checks passed')
