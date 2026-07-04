import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

export type MusicMatch = {
  target: string
  status: 'feature-flag-disabled'
}

export function resolveMusicTarget(request: SerendipityVoiceRequest): MusicMatch {
  return {
    target: request.musicTarget ?? request.userIntent,
    status: 'feature-flag-disabled',
  }
}

export function handleMusicRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const match = resolveMusicTarget(request)

  return makeVoiceResponse({
    request,
    adapter: 'music',
    spokenText: `I recognized the music target ${match.target}, but local playback is still disabled in this scaffold.`,
    transcriptText: `Music request\nTarget: ${match.target}\nStatus: ${match.status}\nNo files were read, changed, or played.`,
    requiresConfirmation: true,
  })
}
