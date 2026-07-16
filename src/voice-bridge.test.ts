import assert from 'node:assert/strict'

import { runVoiceRequest, runAlexaEvent } from './voice-bridge.js'
import { busSnapshot, commandsSince, messagesSince, resetBus } from './relay-bus.js'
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

// The Alexa path publishes identically and returns an Alexa-shaped reply.
resetBus()
const alexa = await runAlexaEvent(
  {
    request: {
      type: 'IntentRequest',
      intent: {
        name: 'SerendipityRequestIntent',
        slots: { request: { name: 'request', value: 'turn butterflies on' } },
      },
    },
  },
  new Date(),
  baseConfig,
)
assert.equal(alexa.alexa.version, '1.0')
assert.match(alexa.alexa.response.outputSpeech.text, /Turning butterflies on/)
assert.equal(commandsSince(0).commands.length, 1)
assert.equal(commandsSince(0).commands[0]?.effectId, 'butterfly-animation')
assert.equal(messagesSince(0).messages.length, 1)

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

// Personalization: a mapped voice profile gets a named reply + userId on the job.
const personalizedConfig = loadRuntimeConfig({
  SERENDIPITY_ENABLE_ART: 'true',
  SERENDIPITY_KR_SERVICE_TOKEN: 'test-token',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
  SERENDIPITY_ART_SUBMIT_MODE: 'queue',
  SERENDIPITY_PERSON_MAP: '{"amzn1.ask.person.SILAS": {"userId": 5, "name": "Silas"}}',
})
let personalizedBody: unknown = null
const personalizedFetch: FetchLike = async (_url, init) => {
  personalizedBody = JSON.parse(init.body ?? '')
  return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 88 } }) }
}
const personalized = await runAlexaEvent(
  {
    request: {
      type: 'IntentRequest',
      intent: {
        name: 'SerendipityRequestIntent',
        slots: { request: { name: 'request', value: 'generate art of a fox' } },
      },
    },
    context: { System: { person: { personId: 'amzn1.ask.person.SILAS' } } },
  },
  new Date(),
  personalizedConfig,
  personalizedFetch,
)
assert.match(personalized.result.spokenText, /On it, Silas\. I queued a fox/)
assert.equal((personalizedBody as { payload: Record<string, unknown> }).payload.userId, 5)

// An unmapped voice surfaces a discovery message on the feed.
resetBus()
await runAlexaEvent(
  {
    request: {
      type: 'IntentRequest',
      intent: {
        name: 'SerendipityRequestIntent',
        slots: { request: { name: 'request', value: 'turn butterflies on' } },
      },
    },
    context: { System: { person: { personId: 'amzn1.ask.person.NEWBIE' } } },
  },
  new Date(),
  personalizedConfig,
)
assert.ok(
  messagesSince(0).messages.some(
    (m) => m.role === 'system' && /new voice \(personId amzn1\.ask\.person\.NEWBIE\)/.test(m.text),
  ),
)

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

// A plain project-status question (not a draft request) never fetches, even when enabled.
resetBus()
const projectWorkConfig = loadRuntimeConfig({
  SERENDIPITY_ENABLE_PROJECT_WORK: 'true',
  SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test',
})
const readoutFetch: FetchLike = async () => {
  throw new Error('should not fetch for a plain readout')
}
const readout = await runVoiceRequest(
  'Serendipity: what is next for Alexa Integration',
  new Date(),
  projectWorkConfig,
  readoutFetch,
)
assert.equal(readout.adapter, 'project')
assert.match(readout.transcriptText, /Conductor roadmap.yaml remains authoritative/)

// With project-work enabled, a draft request fetches real Conductor state and
// speaks the next ready task plus any pending human gates.
resetBus()
const projectFetch: FetchLike = async (url) => {
  assert.equal(url, 'https://kr.test/api/conductor/projects')
  return {
    ok: true,
    status: 200,
    json: async () => ({
      projects: [
        {
          slug: 'newsfeed',
          notesFromSilas: 'Aggregate the RSS feeds Silas already reads into one browsable stream.',
          tasks: [
            { id: 't-005', title: 'Build aggregation pipeline', status: 'ready', gateHuman: false, approvedByHuman: false },
            { id: 't-013', title: 'Batch-verify feed sources', status: 'ready', gateHuman: true, approvedByHuman: false },
          ],
        },
      ],
    }),
  }
}
const projectDraft = await runVoiceRequest(
  'Serendipity: draft a task for newsfeed to add feed retry logic',
  new Date(),
  projectWorkConfig,
  projectFetch,
)
assert.equal(projectDraft.adapter, 'project')
assert.equal(projectDraft.requiresConfirmation, true)
assert.match(projectDraft.spokenText, /Next ready task: Build aggregation pipeline/)
assert.match(projectDraft.spokenText, /1 task needs your approval/)
assert.match(projectDraft.transcriptText, /Drafted Todos \(not posted\)/)
assert.match(projectDraft.transcriptText, /No roadmap YAML was changed. No Todo was posted/)

resetBus()

console.log('voice-bridge: 30 checks passed')
