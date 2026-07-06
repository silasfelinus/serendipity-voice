import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'
import type { CommandAction, SerendipityCommand } from '../commands.js'

function displayEffect(slug?: string): string {
  if (!slug) return 'that animation'
  return slug.split('-').filter(Boolean).join(' ')
}

function spokenForAction(action: CommandAction, effectName: string): string {
  switch (action) {
    case 'on':
      return `Turning ${effectName} on.`
    case 'off':
      return `Turning ${effectName} off.`
    case 'toggle':
      return `Toggling ${effectName}.`
    case 'clear':
      return 'Clearing the animations.'
  }
}

// Build a structured animation command from a parsed control request. The
// command is voice-safe and reversible: it only asks the front end to toggle a
// visual effect. It never writes data, publishes, or spends.
export function handleControlRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const action: CommandAction = request.controlAction ?? 'toggle'
  const effectName = displayEffect(request.controlEffect)

  const command: SerendipityCommand = {
    target: request.controlTarget ?? 'animation',
    action,
    spokenText: spokenForAction(action, effectName),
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
