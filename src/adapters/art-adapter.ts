import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

export type ArtDraft = {
  prompt: string
  mode: 'draft'
  needsStyle: boolean
  needsSize: boolean
  needsGallery: boolean
}

export function createArtDraft(request: SerendipityVoiceRequest): ArtDraft {
  return {
    prompt: request.artPrompt ?? request.userIntent,
    mode: 'draft',
    needsStyle: true,
    needsSize: true,
    needsGallery: true,
  }
}

export function handleArtRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const draft = createArtDraft(request)

  return makeVoiceResponse({
    request,
    adapter: 'art',
    spokenText: 'I captured the art prompt as a draft. I still need style, size, and gallery before generation is wired.',
    transcriptText: `Art draft\nPrompt: ${draft.prompt}\nMode: ${draft.mode}\nNeeds: style, size, gallery\nNo image was generated or published.`,
    requiresConfirmation: true,
  })
}
