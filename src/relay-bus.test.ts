import assert from 'node:assert/strict'

import {
  publishCommand,
  publishMessage,
  commandsSince,
  messagesSince,
  busSnapshot,
  resetBus,
} from './relay-bus.js'

resetBus()

// Empty bus starts at cursor 0 with nothing to hand out.
assert.deepEqual(commandsSince(0).commands, [])
assert.equal(commandsSince(0).cursor, 0)

const first = publishCommand({
  target: 'animation',
  action: 'on',
  effect: 'butterflies',
  effectId: 'butterfly-animation',
  surface: 'page',
  spokenText: 'Turning butterflies on.',
  source: 'serendipity-voice',
})
assert.equal(first.id, 1)
assert.ok(first.at, 'published command should be timestamped')

const second = publishCommand({
  target: 'animation',
  action: 'off',
  effect: 'butterflies',
  spokenText: 'Turning butterflies off.',
  source: 'serendipity-voice',
})
assert.equal(second.id, 2)

// A consumer that has seen cursor 1 only gets the newer command.
const afterFirst = commandsSince(1)
assert.equal(afterFirst.commands.length, 1)
assert.equal(afterFirst.commands[0]?.id, 2)
assert.equal(afterFirst.cursor, 2)

// A fresh consumer (cursor 0) gets everything.
assert.equal(commandsSince(0).commands.length, 2)

// Messages track their own independent cursor.
const voiceMsg = publishMessage('voice', 'Turning butterflies on.')
assert.equal(voiceMsg.id, 1)
assert.equal(voiceMsg.role, 'voice')
const viewMsg = publishMessage('view', 'Serendipity view: butterflies are now on.')
assert.equal(viewMsg.id, 2)
assert.equal(messagesSince(1).messages.length, 1)
assert.equal(messagesSince(1).messages[0]?.role, 'view')

const snapshot = busSnapshot()
assert.equal(snapshot.commandCursor, 2)
assert.equal(snapshot.messageCursor, 2)
assert.equal(snapshot.commands.length, 2)
assert.equal(snapshot.messages.length, 2)

resetBus()
assert.equal(busSnapshot().commandCursor, 0)
assert.deepEqual(busSnapshot().commands, [])

console.log('relay-bus: 15 checks passed')
