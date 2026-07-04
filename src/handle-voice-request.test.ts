import assert from 'node:assert/strict'

import { handleVoiceRequest } from './handle-voice-request.js'

const character = handleVoiceRequest('Serendipity: ask AMI why my relay is cranky')
assert.equal(character.adapter, 'character')
assert.equal(character.request.domain, 'character')
assert.equal(character.request.characterSlug, 'ami')
assert.equal(character.requiresConfirmation, false)
assert.match(character.spokenText, /AMI says/)

const chat = handleVoiceRequest('Serendipity: what is my local relay doing')
assert.equal(chat.adapter, 'chat')
assert.equal(chat.request.domain, 'chat')
assert.equal(chat.requiresConfirmation, false)

const art = handleVoiceRequest('Serendipity: generate art of a robot fox painting a portal')
assert.equal(art.adapter, 'art')
assert.equal(art.request.domain, 'art')
assert.equal(art.request.artPrompt, 'a robot fox painting a portal')
assert.match(art.spokenText, /recognized/)

const unknown = handleVoiceRequest('Serendipity: waffles')
assert.equal(unknown.adapter, 'router')
assert.equal(unknown.request.domain, 'unknown')
assert.equal(unknown.requiresConfirmation, true)
assert.match(unknown.spokenText, /chat, a character, a dream story, art, music, or project work/)

const blocked = handleVoiceRequest('Serendipity: merge the Alexa Integration pull request')
assert.equal(blocked.adapter, 'router')
assert.equal(blocked.requiresConfirmation, true)
assert.match(blocked.spokenText, /safer review path/)
assert.ok(blocked.blockedReason)

console.log('handle-voice-request: 5 checks passed')
