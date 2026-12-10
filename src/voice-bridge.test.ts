import assert from 'node:assert/strict'

import { runVoiceRequest } from './voice-bridge.js'
import { busSnapshot, messagesSince, resetBus } from './relay-bus.js'
import { loadRuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

const baseConfig = loadRuntimeConfig({})

resetBus()

// A control request publishes both a message and a command onto the bus.
const result = await runVoiceRequest('Serendipity: turn butterflies on', new Date(), baseConfig)
assert.equal(result.adapter, 'control')
assert.ok(result.command)

const afterControl = busSnapshot()
assert.equal(afterControl.commands.length, 1)
assert.equal(afterControl.commands[0]?.effectId, 'butterfly-animation')
assert.equal(afterControl.commands[0]?.action, 'on')
assert.equal(afterControl.messages.length, 1)
assert.equal(afterControl.messages[0]?.role, 'voice')
assert.match(afterControl.messages[0]?.text ?? '', /Turning butterflies on/)

// A non-command request still logs a message but enqueues no command.
await runVoiceRequest('Serendipity: ask AMI why my relay is cranky', new Date(), baseConfig)
assert.equal(busSnapshot().commands.length, 1)
assert.equal(busSnapshot().messages.length, 2)

// With art disabled, an art request stays a draft (no real submission).
resetBus()
const draft = await runVoiceRequest(
  'Serendipity: generate art of a fox',
  new Date(),
  baseConfig,
)
assert.equal(draft.adapter, 'art')
assert.match(draft.spokenText, /draft/i)
assert.equal(draft.requiresConfirmation, true)

// With art enabled + a token, the bridge submits and speaks the real outcome.
resetBus()
const enabledConfig = loadRuntimeConfig({
  SERENDIPITY_ENABLE_ART: 'true',
  SERENDIPITY_KR_SERVICE_TOKEN: 'test-token',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
  SERENDIPITY_ART_SUBMIT_MODE: 'queue',
})
const calls: string[] = []
const stubFetch: FetchLike = async (url, init) => {
  calls.push(url)
  assert.equal(init.headers['x-admin-token'], 'test-token')
  return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 77 } }) }
}
const generated = await runVoiceRequest(
  'Serendipity: generate art of a fox',
  new Date(),
  enabledConfig,
  stubFetch,
)
assert.equal(generated.requiresConfirmation, false)
assert.match(generated.spokenText, /queued a fox/i)
assert.equal(calls.length, 1)
assert.match(calls[0] ?? '', /\/api\/art\/queue$/)
assert.match(generated.transcriptText, /Queued art job #77/)

resetBus()

// With chat disabled, a chat request stays a stub reply (no real submission).
const chatStub = await runVoiceRequest('Serendipity: why is the relay cranky', new Date(), baseConfig)
assert.equal(chatStub.adapter, 'chat')
assert.match(chatStub.spokenText, /stub mode/i)

// With chat enabled + a token, the bridge submits and speaks the real reply.
resetBus()
const chatConfig = loadRuntimeConfig({
  SERENDIPITY_ENABLE_CHAT: 'true',
  SERENDIPITY_KR_SERVICE_TOKEN: 'test-token',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
})
const chatFetch: FetchLike = async (_url, init) => {
  assert.equal(init.headers['x-admin-token'], 'test-token')
  return { ok: true, status: 200, json: async () => ({ success: true, data: { content: 'The relay just needs a snack.' } }) }
}
const chatReal = await runVoiceRequest(
  'Serendipity: why is the relay cranky',
  new Date(),
  chatConfig,
  chatFetch,
)
assert.equal(chatReal.spokenText, 'The relay just needs a snack.')
assert.match(messagesSince(0).messages[0]?.text ?? '', /relay just needs a snack/)

resetBus()

// With project-work status disabled, a project-work draft stays the local stub.
const projectStub = await runVoiceRequest(
  'Serendipity: draft a task for newsfeed to add feed retry logic',
  new Date(),
  baseConfig,
)
assert.equal(projectStub.adapter, 'project')
assert.match(projectStub.spokenText, /drafted a local project-work request/)

// Enabled project reads and drafts use the current public projection.
resetBus()
const projectWorkConfig = loadRuntimeConfig({
  SERENDIPITY_ENABLE_PROJECT_WORK: 'true',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
})
const projectFetch: FetchLike = async (url, init) => {
  assert.equal(url, 'https://kr.test/api/conductor/projects')
  assert.equal(init.method, 'GET')
  return { ok: true, status: 200, json: async () => ({
    projection: { status: 'ready', sourceCommitSha: 'a'.repeat(40), syncedAt: '2026-12-10T08:00:00Z' },
    projects: [{ slug: 'newsfeed', goal: 'Aggregate the feeds', tasks: [
      { id: 't-005', title: 'Build aggregation pipeline', status: 'ready', gateHuman: false },
    ] }],
  }) }
}
const readout = await runVoiceRequest('Serendipity: what is next for newsfeed', new Date(), projectWorkConfig, projectFetch)
assert.equal(readout.adapter, 'project')
assert.equal(readout.requiresConfirmation, false)
assert.match(readout.spokenText, /Next reported ready task: Build aggregation pipeline/)
assert.match(readout.spokenText, /Gate details are unavailable/)
assert.match(readout.transcriptText, /Projection synced/)
const projectDraft = await runVoiceRequest('Serendipity: draft a task for newsfeed to add feed retry logic', new Date(), projectWorkConfig, projectFetch)
assert.equal(projectDraft.requiresConfirmation, true)
assert.match(projectDraft.transcriptText, /Local draft \(not posted\): add feed retry logic/)
assert.match(projectDraft.transcriptText, /No roadmap or Todo was changed/)
const offline = await runVoiceRequest('Serendipity: what is next for newsfeed', new Date(), projectWorkConfig, async () => { throw Error('offline') })
assert.match(offline.spokenText, /unavailable/)
assert.equal(offline.requiresConfirmation, true)

resetBus()

console.log('voice-bridge: local regression checks passed')
