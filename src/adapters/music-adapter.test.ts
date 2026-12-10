import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { resolveMusicTarget } from './music-adapter.js'
import { loadRuntimeConfig } from '../runtime-config.js'
import { parseSerendipityVoiceRequest } from '../voice-router.js'

function makeRequest(text: string) {
  return parseSerendipityVoiceRequest(text)
}

const disabled = resolveMusicTarget(
  makeRequest('Serendipity: play rainy day coding playlist'),
  loadRuntimeConfig({ SERENDIPITY_ENABLE_MUSIC: 'false' }),
)
assert.equal(disabled.status, 'feature-flag-disabled')

const missingRoot = resolveMusicTarget(
  makeRequest('Serendipity: play rainy day coding playlist'),
  loadRuntimeConfig({ SERENDIPITY_ENABLE_MUSIC: 'true' }),
)
assert.equal(missingRoot.status, 'missing-library-root')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'serendipity-music-'))
fs.mkdirSync(path.join(root, 'playlists'))
fs.writeFileSync(path.join(root, 'playlists', 'Rainy Day Coding Playlist.mp3'), 'fake audio')
fs.writeFileSync(path.join(root, 'playlists', 'Rainy Day Coding Playlist live.flac'), 'fake audio')
fs.writeFileSync(path.join(root, 'playlists', 'notes.txt'), 'not audio')
fs.mkdirSync(path.join(root, 'albums'))
fs.writeFileSync(path.join(root, 'albums', 'Robot Fox Anthem.ogg'), 'fake audio')

const multiple = resolveMusicTarget(
  makeRequest('Serendipity: play rainy day coding playlist'),
  loadRuntimeConfig({ SERENDIPITY_ENABLE_MUSIC: 'true', SERENDIPITY_MUSIC_LIBRARY_ROOT: root }),
)
assert.equal(multiple.status, 'multiple-matches')
if (multiple.status === 'multiple-matches') {
  assert.equal(multiple.matches.length, 2)
  assert.deepEqual(
    multiple.matches.map((match) => match.title).sort(),
    ['Rainy Day Coding Playlist', 'Rainy Day Coding Playlist live'],
  )
}

const single = resolveMusicTarget(
  makeRequest('Serendipity: play robot fox anthem'),
  loadRuntimeConfig({ SERENDIPITY_ENABLE_MUSIC: 'true', SERENDIPITY_MUSIC_LIBRARY_ROOT: root }),
)
assert.equal(single.status, 'single-match')
if (single.status === 'single-match') {
  assert.equal(single.match.title, 'Robot Fox Anthem')
  assert.equal(single.match.relativePath, path.join('albums', 'Robot Fox Anthem.ogg'))
}

const noMatch = resolveMusicTarget(
  makeRequest('Serendipity: play ocean jazz'),
  loadRuntimeConfig({ SERENDIPITY_ENABLE_MUSIC: 'true', SERENDIPITY_MUSIC_LIBRARY_ROOT: root }),
)
assert.equal(noMatch.status, 'no-match')

// Incomplete bounded searches must never offer an apparently unique file.
for (let i = 0; i < 5001; i++) fs.writeFileSync(path.join(root, 'filler-' + i + '.txt'), '')
const incomplete = resolveMusicTarget(makeRequest('Serendipity: play robot fox anthem'),
  loadRuntimeConfig({ SERENDIPITY_ENABLE_MUSIC: 'true', SERENDIPITY_MUSIC_LIBRARY_ROOT: root }))
assert.equal(incomplete.status, 'incomplete')
fs.rmSync(root, { recursive: true, force: true })

console.log('music-adapter: 5 checks passed')
