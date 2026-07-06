import type { SerendipityVoiceRequest, VoiceDomain } from './voice-router.js'
import type { SerendipityCommand } from './commands.js'

export type VoiceAdapterName = 'router' | VoiceDomain

export type VoiceResponse = {
  request: SerendipityVoiceRequest
  adapter: VoiceAdapterName
  spokenText: string
  transcriptText: string
  requiresConfirmation: boolean
  blockedReason?: string
  /** Structured front-end command, published to the relay bus when present. */
  command?: SerendipityCommand
}

export function makeVoiceResponse(input: {
  request: SerendipityVoiceRequest
  adapter: VoiceAdapterName
  spokenText: string
  transcriptText?: string
  requiresConfirmation?: boolean
  blockedReason?: string
  command?: SerendipityCommand
}): VoiceResponse {
  const response: VoiceResponse = {
    request: input.request,
    adapter: input.adapter,
    spokenText: input.spokenText,
    transcriptText: input.transcriptText ?? input.spokenText,
    requiresConfirmation: input.requiresConfirmation ?? input.request.requiresConfirmation,
  }

  if (input.blockedReason) response.blockedReason = input.blockedReason
  if (input.command) response.command = input.command

  return response
}
