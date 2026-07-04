import assert from 'node:assert/strict'

import { loadRuntimeConfig } from './runtime-config.js'

const defaults = loadRuntimeConfig({})
assert.equal(defaults.mode, 'local')
assert.equal(defaults.enableArt, false)
assert.equal(defaults.enableMusic, false)
assert.equal(defaults.kindRobotsBaseUrl, 'http://localhost:3000')
assert.equal(defaults.conductorRepo, 'silasfelinus/conductor')
assert.equal(defaults.musicLibraryRoot, undefined)

const configured = loadRuntimeConfig({
  SERENDIPITY_RUNTIME_MODE: 'relay',
  SERENDIPITY_ENABLE_ART: 'true',
  SERENDIPITY_ENABLE_MUSIC: '1',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kind-robots.local',
  SERENDIPITY_CONDUCTOR_REPO: 'silasfelinus/conductor',
  SERENDIPITY_MUSIC_LIBRARY_ROOT: '/music',
})
assert.equal(configured.mode, 'relay')
assert.equal(configured.enableArt, true)
assert.equal(configured.enableMusic, true)
assert.equal(configured.kindRobotsBaseUrl, 'https://kind-robots.local')
assert.equal(configured.musicLibraryRoot, '/music')

const unknownMode = loadRuntimeConfig({ SERENDIPITY_RUNTIME_MODE: 'moonbase' })
assert.equal(unknownMode.mode, 'local')

console.log('runtime-config: 3 checks passed')
