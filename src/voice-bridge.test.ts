import assert from 'node:assert/strict'

import { runVoiceRequest, runAlexaEvent } from './voice-bridge.js'
import { busSnapshot, commandsSince, messagesSince, resetBus } from './relay-bus.js'

resetBus()

// A control request publishes both a message and a command onto the bus.
const result = runVoiceRequest('Serendipity: turn butterflies on')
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
runVoiceRequest('Serendipity: ask AMI why my relay is cranky')
assert.equal(busSnapshot().commands.length, 1)
assert.equal(busSnapshot().messages.length, 2)

// The Alexa path publishes identically and returns an Alexa-shaped reply.
resetBus()
const alexa = runAlexaEvent({
  request: {
    type: 'IntentRequest',
    intent: {
      name: 'SerendipityRequestIntent',
      slots: { request: { name: 'request', value: 'turn butterflies on' } },
    },
  },
})
assert.equal(alexa.alexa.version, '1.0')
assert.match(alexa.alexa.response.outputSpeech.text, /Turning butterflies on/)
assert.equal(commandsSince(0).commands.length, 1)
assert.equal(commandsSince(0).commands[0]?.effectId, 'butterfly-animation')
assert.equal(messagesSince(0).messages.length, 1)

resetBus()

console.log('voice-bridge: 12 checks passed')
