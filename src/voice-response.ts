import type { SerendipityVoiceRequest, VoiceDomain } from './voice-router.js'

export type VoiceAdapterName = 'router' | VoiceDomain

export type VoiceResponse = {
  request: SerendipityVoiceRequest
  adapter: VoiceAdapterName
  spokenText: string
  transcriptText: string
  requiresConfirmation: boolean
  blockedReason?: string
}

export function makeVoiceResponse(input: {
  request: SerendipityVoiceRequest
  adapter: VoiceAdapterName
  spokenText: string
  transcriptText?: string
  requiresConfirmation?: boolean
  blockedReason?: string
}): VoiceResponse {
  const response: VoiceResponse = {
    request: input.request,
    adapter: input.adapter,
    spokenText: input.spokenText,
    transcriptText: input.transcriptText ?? input.spokenText,
    requiresConfirmation: input.requiresConfirmation ?? input.request.requiresConfirmation,
  }

  if (input.blockedReason) response.blockedReason = input.blockedReason

  return response
}
