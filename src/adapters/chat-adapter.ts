import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

export function handleChatRequest(request: SerendipityVoiceRequest): VoiceResponse {
  return makeVoiceResponse({
    request,
    adapter: 'chat',
    spokenText: 'Serendipity heard your chat request. Chat is wired in stub mode for now.',
    transcriptText: `Stub chat request: ${request.userIntent}`,
  })
}
