import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

export function displayCharacter(slug?: string): string {
  if (!slug) return 'a character'
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function handleCharacterRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const characterName = displayCharacter(request.characterSlug)

  return makeVoiceResponse({
    request,
    adapter: 'character',
    spokenText: `${characterName} says: I can help with that, but I am still running in stub mode.`,
    transcriptText: `Stub character request for ${characterName}: ${request.userIntent}`,
  })
}
