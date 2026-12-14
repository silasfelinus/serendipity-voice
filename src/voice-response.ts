import type { SerendipityVoiceRequest, VoiceDomain } from './voice-router.js'
import type { SerendipityCommand } from './commands.js'

export type VoiceAdapterName = 'router' | VoiceDomain

export type MusicOffer = { title: string; relativePath: string; libraryRoot: string }

export type VoiceResponse = {
  request: SerendipityVoiceRequest
  adapter: VoiceAdapterName
  spokenText: string
  transcriptText: string
  requiresConfirmation: boolean
  blockedReason?: string
  /** Structured front-end command, published to the relay bus when present. */
  command?: SerendipityCommand
  music?: MusicOffer
  textJob?: { id: number; state: 'done' | 'queued' | 'unknown' | 'failed' }
}

export function makeVoiceResponse(input: {
  request: SerendipityVoiceRequest
  adapter: VoiceAdapterName
  spokenText: string
  transcriptText?: string
  requiresConfirmation?: boolean
  blockedReason?: string
  command?: SerendipityCommand
  music?: MusicOffer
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
  if (input.music) response.music = input.music

  return response
}
