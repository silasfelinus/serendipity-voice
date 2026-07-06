import assert from 'node:assert/strict'

import { handleAlexaSkillEvent } from './skill-event.js'

const launch = handleAlexaSkillEvent({ request: { type: 'LaunchRequest' } })
assert.equal(launch.version, '1.0')
assert.equal(launch.response.shouldEndSession, false)
assert.match(launch.response.outputSpeech.text, /What would you like Serendipity to do/)

const character = handleAlexaSkillEvent({
  request: {
    type: 'IntentRequest',
    intent: {
      name: 'SerendipityRequestIntent',
      slots: {
        request: { name: 'request', value: 'ask AMI why my relay is cranky' },
      },
    },
  },
})
assert.equal(character.response.shouldEndSession, true)
assert.match(character.response.outputSpeech.text, /Ami says/)
assert.match(character.response.card?.content ?? '', /Stub character request/)

const art = handleAlexaSkillEvent({
  request: {
    type: 'IntentRequest',
    intent: {
      name: 'SerendipityRequestIntent',
      slots: {
        utterance: { name: 'utterance', value: 'generate art of a robot fox painting a portal' },
      },
    },
  },
})
assert.equal(art.response.shouldEndSession, false)
assert.match(art.response.outputSpeech.text, /captured the art prompt as a draft/)
assert.match(art.response.card?.content ?? '', /No image was generated or published/)

const control = handleAlexaSkillEvent({
  request: {
    type: 'IntentRequest',
    intent: {
      name: 'SerendipityRequestIntent',
      slots: {
        request: { name: 'request', value: 'turn butterflies on' },
      },
    },
  },
})
assert.equal(control.response.shouldEndSession, true)
assert.match(control.response.outputSpeech.text, /Turning butterflies on/)
assert.match(control.response.card?.content ?? '', /Animation control/)

console.log('skill-event: 4 checks passed')
