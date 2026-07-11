import assert from 'node:assert/strict'

import {
  CONNECTION_CHECK_PHRASE,
  handleAlexaSkillEvent,
  extractPersonId,
  extractApplicationId,
} from './skill-event.js'

const launch = handleAlexaSkillEvent({ request: { type: 'LaunchRequest' } })
assert.equal(launch.version, '1.0')
assert.equal(launch.response.shouldEndSession, false)
assert.match(launch.response.outputSpeech.text, /What would you like Serendipity to do/)

const connectionCheck = handleAlexaSkillEvent({
  request: {
    type: 'IntentRequest',
    intent: {
      name: 'SerendipityRequestIntent',
      slots: {
        request: { name: 'request', value: 'connection test' },
      },
    },
  },
})
assert.equal(connectionCheck.response.shouldEndSession, true)
assert.equal(connectionCheck.response.outputSpeech.text, CONNECTION_CHECK_PHRASE)
assert.equal(connectionCheck.response.card?.content, CONNECTION_CHECK_PHRASE)

const dedicatedConnectionIntent = handleAlexaSkillEvent({
  request: {
    type: 'IntentRequest',
    intent: {
      name: 'SerendipityConnectionTestIntent',
    },
  },
})
assert.equal(dedicatedConnectionIntent.response.outputSpeech.text, CONNECTION_CHECK_PHRASE)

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

// Personalization + skill-id extraction from the event context/session.
assert.equal(
  extractPersonId({
    request: { type: 'IntentRequest' },
    context: { System: { person: { personId: 'amzn1.ask.person.SILAS' } } },
  }),
  'amzn1.ask.person.SILAS',
)
assert.equal(extractPersonId({ request: { type: 'LaunchRequest' } }), undefined)
assert.equal(extractPersonId({ request: {}, context: { System: { person: null } } }), undefined)

assert.equal(
  extractApplicationId({
    request: {},
    context: { System: { application: { applicationId: 'amzn1.ask.skill.ABC' } } },
  }),
  'amzn1.ask.skill.ABC',
)
assert.equal(
  extractApplicationId({ request: {}, session: { application: { applicationId: 'amzn1.ask.skill.XYZ' } } }),
  'amzn1.ask.skill.XYZ',
)
assert.equal(extractApplicationId({ request: {} }), undefined)

console.log('skill-event: 12 checks passed')
