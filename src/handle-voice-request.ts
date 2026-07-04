import { handleCharacterRequest } from './adapters/character-adapter.js'
import { handleChatRequest } from './adapters/chat-adapter.js'
import { parseSerendipityVoiceRequest } from './voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from './voice-response.js'

export function handleVoiceRequest(rawText: string): VoiceResponse {
  const request = parseSerendipityVoiceRequest(rawText)

  if (request.blockedReason) {
    return makeVoiceResponse({
      request,
      adapter: 'router',
      spokenText: request.clarification ?? 'That needs a safer review path first.',
      transcriptText: request.blockedReason,
      requiresConfirmation: true,
      blockedReason: request.blockedReason,
    })
  }

  if (request.requiresConfirmation) {
    return makeVoiceResponse({
      request,
      adapter: 'router',
      spokenText: request.clarification ?? 'Can you clarify what you want Serendipity to do?',
      requiresConfirmation: true,
    })
  }

  switch (request.domain) {
    case 'chat':
      return handleChatRequest(request)
    case 'character':
      return handleCharacterRequest(request)
    case 'art':
      return makeVoiceResponse({
        request,
        adapter: 'art',
        spokenText: 'Art requests are recognized. The art adapter is not wired yet.',
        transcriptText: `Stub art request: ${request.artPrompt ?? request.userIntent}`,
      })
    case 'dream':
      return makeVoiceResponse({
        request,
        adapter: 'dream',
        spokenText: 'Dream requests are recognized. The dream adapter is not wired yet.',
        transcriptText: `Stub dream request: ${request.userIntent}`,
      })
    case 'music':
      return makeVoiceResponse({
        request,
        adapter: 'music',
        spokenText: 'Music requests are recognized. The music adapter is not wired yet.',
        transcriptText: `Stub music request: ${request.musicTarget ?? request.userIntent}`,
      })
    case 'project':
      return makeVoiceResponse({
        request,
        adapter: 'project',
        spokenText: 'Project requests are recognized. The project adapter is not wired yet.',
        transcriptText: `Stub project request: ${request.projectSlug ?? 'unknown project'} — ${request.userIntent}`,
      })
    case 'unknown':
      return makeVoiceResponse({
        request,
        adapter: 'router',
        spokenText: request.clarification ?? 'Can you clarify what you want Serendipity to do?',
        requiresConfirmation: true,
      })
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rawText = process.argv.slice(2).join(' ')
  console.log(JSON.stringify(handleVoiceRequest(rawText), null, 2))
}
