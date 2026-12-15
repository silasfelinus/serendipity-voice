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

check('Serendipity: what is next for kind robots', {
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

// rollout-safety-checklist.md's own canonical sample line omits "story" --
// t-017 (alexa-integration): dreamPatterns[0] must still route this to dream.
check('Serendipity: start a cozy mystery in the redwood library', {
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

// The natural physical-Echo phrasing must resolve to an art prompt.
check('Serendipity: generate me an image of a fox', {
  domain: 'art',
  artPrompt: 'a fox',
  requiresConfirmation: false,
})

check('Serendipity: make me a picture of a dragon', {
  domain: 'art',
  artPrompt: 'a dragon',
  requiresConfirmation: false,
})

check('Serendipity: draw a fox', {
  domain: 'art',
  artPrompt: 'a fox',
  requiresConfirmation: false,
})

check('Serendipity: waffles', {
  domain: 'unknown',
  requiresConfirmation: true,
})

// Animation control (the Echo-to-Kind-Robots front-end path).
check('Serendipity: turn butterflies on', {
  domain: 'control',
  controlTarget: 'animation',
  controlAction: 'on',
  controlEffect: 'butterflies',
  controlEffectId: 'butterfly-animation',
  controlSurface: 'page',
  requiresConfirmation: false,
})

check('Serendipity: butterflies on', {
  domain: 'control',
  controlAction: 'on',
  controlEffect: 'butterflies',
  controlEffectId: 'butterfly-animation',
  requiresConfirmation: false,
})

check('Serendipity: turn off the butterflies', {
  domain: 'control',
  controlAction: 'off',
  controlEffect: 'butterflies',
  controlEffectId: 'butterfly-animation',
  requiresConfirmation: false,
})

check('Serendipity: change the animation to fireflies', {
  domain: 'control',
  controlAction: 'on',
  controlEffect: 'fireflies',
  controlEffectId: 'firefly-effect',
  requiresConfirmation: false,
})

check('Serendipity: turn off all animations', {
  domain: 'control',
  controlAction: 'clear',
  requiresConfirmation: false,
})

// Control asks for clarification when no effect and not a clear-all command.
check('Serendipity: turn on the animation', {
  domain: 'control',
  requiresConfirmation: true,
})

// Story requests must NOT be captured by control, even though they use "start".
check('Serendipity: start a cozy mystery story in the redwood library', {
  domain: 'dream',
  requiresConfirmation: false,
})

// Theme control.
check('Serendipity: set theme to synthwave', {
  domain: 'control',
  controlTarget: 'theme',
  controlAction: 'set',
  controlTheme: 'synthwave',
  requiresConfirmation: false,
})

check('Serendipity: use the retro theme', {
  domain: 'control',
  controlTarget: 'theme',
  controlTheme: 'retro',
  requiresConfirmation: false,
})

// Theme with no name asks which theme.
check('Serendipity: change the theme', {
  domain: 'control',
  controlTarget: 'theme',
  requiresConfirmation: true,
})

// A "play X theme"-style music request must not be swallowed by the
// control/theme domain just because it contains the word "theme".
check('Serendipity: play the fireflies theme', {
  domain: 'music',
  musicTarget: 'the fireflies theme',
  requiresConfirmation: false,
})

// Surprise-me picks a random animation on the front end.
check('Serendipity: surprise me', {
  domain: 'control',
  controlTarget: 'animation',
  controlAction: 'on',
  controlEffect: 'surprise',
  requiresConfirmation: false,
})

// t-018 (alexa-integration): rollout-safety-checklist.md's Blocked-mode table
// (§3) names "deploy" and "change DNS" alongside approve/merge/publish/etc. --
// blockedActions must name the specific blocked action, not fall through to
// the generic router clarification.
check('Serendipity: deploy the relay', {
  domain: 'unknown',
  requiresConfirmation: true,
  blockedReason: 'That needs a safer review path. I can summarize or draft, but I cannot complete that by voice.',
})

check('Serendipity: change DNS', {
  domain: 'unknown',
  requiresConfirmation: true,
  blockedReason: 'That needs a safer review path. I can summarize or draft, but I cannot complete that by voice.',
})

for (const question of ['turn butterflies on', 'tell me a dream story', 'what is next for the project', 'play the fireflies theme']) {
  const result = check('Serendipity: ask ami ' + question, {
    domain: 'character', characterSlug: 'ami', userIntent: question, requiresConfirmation: false,
  })
  assert.equal(result.controlTarget, undefined)
}
check('Serendipity: ask sample_bot what is your name', {
  domain: 'character', characterSlug: 'sample_bot', requiresConfirmation: false,
})
check('Serendipity: ask ami deploy the relay', {
  domain: 'character', requiresConfirmation: true,
  blockedReason: 'That needs a safer review path. I can summarize or draft, but I cannot complete that by voice.',
})
console.log('voice-router: explicit character routing and command checks passed')


// Speech punctuation, prepositions and explicit grammar are normalized once.
for (const [phrase, theme] of [
  ['switch the theme to cyberpunk.', 'cyberpunk'],
  ['change the theme to lemonade!', 'lemonade'],
  ['theme to lemonade', 'lemonade'],
  ['set theme as synthwave', 'synthwave'],
  ['switch the theme to the cyberpunk theme', 'cyberpunk'],
  ['set theme to to-the-moon', 'to-the-moon'],
  ['use the retro theme', 'retro'],
]) {
  check('Serendipity: ' + phrase, {
    domain: 'control', controlTarget: 'theme', controlAction: 'set',
    controlTheme: theme, requiresConfirmation: false,
  })
}
for (const phrase of ['set theme to', 'switch the theme as', 'theme']) {
  check('Serendipity: ' + phrase, {
    domain: 'control', controlTarget: 'theme',
    controlTheme: undefined, requiresConfirmation: true,
  })
}
check('Serendipity: play a song about theme park', {
  domain: 'music', musicTarget: 'a song about theme park',
})
