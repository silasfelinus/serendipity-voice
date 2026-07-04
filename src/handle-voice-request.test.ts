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

const dream = handleVoiceRequest('Serendipity: start a cozy mystery story in the redwood library')
assert.equal(dream.adapter, 'dream')
assert.equal(dream.request.domain, 'dream')
assert.equal(dream.request.dreamSlug, 'cozy-mystery-the-redwood-library')
assert.match(dream.spokenText, /Opening a story thread/)
assert.match(dream.transcriptText, /Dream story stub/)

const project = handleVoiceRequest('Serendipity: what is next for Alexa Integration')
assert.equal(project.adapter, 'project')
assert.equal(project.request.domain, 'project')
assert.equal(project.request.projectSlug, 'alexa-integration')
assert.equal(project.requiresConfirmation, false)
assert.match(project.spokenText, /Next waypoint/)
assert.match(project.transcriptText, /Goal:/)
assert.match(project.transcriptText, /Waypoints:/)
assert.match(project.transcriptText, /Conductor roadmap.yaml remains authoritative/)

const missingProject = handleVoiceRequest('Serendipity: what is next for recipe box')
assert.equal(missingProject.adapter, 'project')
assert.equal(missingProject.request.domain, 'project')
assert.equal(missingProject.request.projectSlug, 'recipe-box')
assert.equal(missingProject.requiresConfirmation, true)
assert.match(missingProject.spokenText, /goal and waypoints loaded locally/)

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

const blocked = handleVoiceRequest('Serendipity: publish the Alexa Integration update')
assert.equal(blocked.adapter, 'router')
assert.equal(blocked.requiresConfirmation, true)
assert.match(blocked.spokenText, /safer review path/)
assert.ok(blocked.blockedReason)

console.log('handle-voice-request: 8 checks passed')
