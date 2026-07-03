import assert from 'node:assert/strict'

import { parseSerendipityVoiceRequest } from './voice-router.js'

function check(rawText: string, expected: Record<string, unknown>) {
  const parsed = parseSerendipityVoiceRequest(rawText)

  for (const [key, value] of Object.entries(expected)) {
    assert.equal(parsed[key as keyof typeof parsed], value, `${rawText}: ${key}`)
  }

  return parsed
}

check('Serendipity: what is the goal of Alexa Integration', {
  domain: 'project',
  projectSlug: 'alexa-integration',
  requiresConfirmation: false,
})

check('Alexa, ask Serendipity to what is next for kind robots', {
  domain: 'project',
  projectSlug: 'kind-robots',
  requiresConfirmation: false,
})

check('Serendipity: ask AMI why my relay is cranky', {
  domain: 'character',
  characterSlug: 'ami',
  userIntent: 'why my relay is cranky',
  requiresConfirmation: false,
})

check('Serendipity: have Professor Sparklebiscuit explain this as a dungeon quest', {
  domain: 'character',
  characterSlug: 'professor-sparklebiscuit',
  userIntent: 'explain this as a dungeon quest',
  requiresConfirmation: false,
})

check('Serendipity: start a cozy mystery story in the redwood library', {
  domain: 'dream',
  dreamSlug: 'cozy-mystery-the-redwood-library',
  requiresConfirmation: false,
})

check('Serendipity: draft a task for Alexa Integration to add account linking notes', {
  domain: 'project',
  projectSlug: 'alexa-integration',
  userIntent: 'add account linking notes',
  requiresConfirmation: false,
})

check('Serendipity: play rainy day coding playlist', {
  domain: 'music',
  musicTarget: 'rainy day coding playlist',
  requiresConfirmation: false,
})

check('Serendipity: generate art of a robot fox painting a portal', {
  domain: 'art',
  artPrompt: 'a robot fox painting a portal',
  requiresConfirmation: false,
})

check('Serendipity: waffles', {
  domain: 'unknown',
  requiresConfirmation: true,
})

console.log('voice-router: 9 checks passed')
