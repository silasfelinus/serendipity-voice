import assert from 'node:assert/strict'
import { runVoiceRequest } from './voice-bridge.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { resetBus } from './relay-bus.js'
import type { FetchLike } from './art-submit.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const config = loadRuntimeConfig({ SERENDIPITY_ENABLE_DREAM_READS: 'true',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test', SERENDIPITY_KR_SERVICE_TOKEN: 'synthetic-admin' })
const row = { slug: 'redwood-library', title: 'Redwood Library', description: 'A library in the woods.',
  isPublic: true, isActive: true, isMature: false }
let calls = 0
const fetchRows = (rows: unknown[], count = rows.length): FetchLike => async (url, init) => {
  calls++
  const u = new URL(url)
  assert.equal(u.origin + u.pathname, 'https://kr.test/api/dreams')
  assert.equal(u.searchParams.get('search'), 'redwood library')
  assert.equal(u.searchParams.get('take'), '48')
  assert.equal(u.searchParams.get('includeMature'), 'false')
  assert.equal(init.method, 'GET')
  assert.deepEqual(init.headers, { accept: 'application/json' })
  assert.equal(init.redirect, 'error')
  return { ok: true, status: 200, json: async () => ({ success: true, data: rows, count }) }
}
const command = 'Serendipity: continue the Redwood Library dream'
const found = await runVoiceRequest(command, new Date(), config, fetchRows([row]))
assert.match(found.spokenText, /Redwood Library/)
assert.match(found.spokenText, /still a draft/)
assert.equal(found.requiresConfirmation, true)
const secret = await runVoiceRequest(command, new Date(), config, fetchRows([{ ...row, isPublic: false, description: 'secret' }]))
assert.doesNotMatch(secret.transcriptText, /secret/)
assert.match(secret.spokenText, /could not resolve/)
for (const invalid of [{ ...row, isMature: true }, { ...row, isActive: false }]) {
  assert.match((await runVoiceRequest(command, new Date(), config, fetchRows([invalid]))).spokenText, /could not resolve/)
}
assert.match((await runVoiceRequest(command, new Date(), config, fetchRows([row, row]))).spokenText, /Several/)
assert.match((await runVoiceRequest(command, new Date(), config, fetchRows([row], 49))).spokenText, /could not resolve/)
assert.match((await runVoiceRequest(command, new Date(), config, async () => { throw Error('offline') })).spokenText, /unavailable/)
const before = calls
await runVoiceRequest(command, new Date(), { ...config, enableDreamReads: false }, fetchRows([row]))
await runVoiceRequest('Serendipity: tell a fantasy story', new Date(), config, fetchRows([row]))
await runVoiceRequest(command, new Date(), { ...config, kindRobotsBaseUrl: 'http://external.example' }, fetchRows([row]))
assert.equal(calls, before)
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'serendipity-bridge-music-'))
try {
  fs.writeFileSync(path.join(root, 'Robot Fox Anthem.mp3'), 'fixture')
  const music = await runVoiceRequest('Serendipity: play robot fox anthem', new Date(),
    { ...config, enableMusic: true, musicLibraryRoot: root })
  assert.match(music.spokenText, /I found Robot Fox Anthem/)
  assert.equal(music.requiresConfirmation, true)
  assert.match(music.transcriptText, /No playback process/)
  assert.equal(music.music?.relativePath, 'Robot Fox Anthem.mp3')
  assert.equal(music.music?.libraryRoot, fs.realpathSync(root))
} finally { fs.rmSync(root, { recursive: true, force: true }) }
resetBus()
console.log('Dream read and runtime-config music discovery checks passed')
