import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'
import type { CommandAction, SerendipityCommand } from '../commands.js'

function displayEffect(slug?: string): string {
  if (!slug) return 'that animation'
  if (slug === 'surprise') return 'a surprise animation'
  return slug.split('-').filter(Boolean).join(' ')
}

function displayTheme(slug?: string): string {
  if (!slug) return 'that theme'
  return slug.split('-').filter(Boolean).join(' ')
}

function spokenForAnimation(action: CommandAction, effectName: string): string {
  switch (action) {
    case 'on':
      return `Turning ${effectName} on.`
    case 'off':
      return `Turning ${effectName} off.`
    case 'toggle':
      return `Toggling ${effectName}.`
    case 'clear':
      return 'Clearing the animations.'
    default:
      return `Updating ${effectName}.`
  }
}

// Build a structured theme command: ask the front end to switch the daisyUI
// theme. Reversible and client-side; the view validates the theme name.
function handleThemeControl(request: SerendipityVoiceRequest): VoiceResponse {
  const themeName = displayTheme(request.controlTheme)

  const command: SerendipityCommand = {
    target: 'theme',
    action: 'set',
    spokenText: `Switching the theme to ${themeName}.`,
    source: 'serendipity-voice',
  }
  if (request.controlTheme) command.theme = request.controlTheme

  const transcriptText = [
    'Theme control',
    `Theme: ${request.controlTheme ?? '(front end asks)'}`,
    `Command: ${JSON.stringify(command)}`,
    'Sent to the Serendipity view over the local relay. No data was written.',
  ].join('\n')

  return makeVoiceResponse({
    request,
    adapter: 'control',
    spokenText: command.spokenText,
    transcriptText,
    command,
  })
}

// Build a structured animation command: toggle a visual effect. Voice-safe and
// reversible; it never writes data, publishes, or spends.
function handleAnimationControl(request: SerendipityVoiceRequest): VoiceResponse {
  const action: CommandAction = request.controlAction ?? 'toggle'
  const effectName = displayEffect(request.controlEffect)

  const command: SerendipityCommand = {
    target: 'animation',
    action,
    spokenText: spokenForAnimation(action, effectName),
    source: 'serendipity-voice',
  }

  if (request.controlEffect) command.effect = request.controlEffect
  if (request.controlEffectId) command.effectId = request.controlEffectId
  if (request.controlSurface) command.surface = request.controlSurface

  const transcriptText = [
    'Animation control',
    `Action: ${action}`,
    `Effect: ${request.controlEffect ?? '(all)'}`,
    `Effect id: ${request.controlEffectId ?? '(front end resolves)'}`,
    `Surface: ${request.controlSurface ?? 'page'}`,
    `Command: ${JSON.stringify(command)}`,
    'Sent to the Serendipity view over the local relay. No data was written.',
  ].join('\n')

  return makeVoiceResponse({
    request,
    adapter: 'control',
    spokenText: command.spokenText,
    transcriptText,
    command,
  })
}

export function handleControlRequest(request: SerendipityVoiceRequest): VoiceResponse {
  if (request.controlTarget === 'theme') return handleThemeControl(request)
  return handleAnimationControl(request)
}
