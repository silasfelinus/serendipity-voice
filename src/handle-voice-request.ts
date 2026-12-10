import './load-env.js' // populate process.env from .env before any config load
import { loadRuntimeConfig, type RuntimeConfig } from './runtime-config.js'
import { handleArtRequest } from './adapters/art-adapter.js'
import { handleCharacterRequest } from './adapters/character-adapter.js'
import { handleChatRequest } from './adapters/chat-adapter.js'
import { handleControlRequest } from './adapters/control-adapter.js'
import { handleDreamRequest, handleProjectDreamRequest } from './adapters/dream-adapter.js'
import { handleMusicRequest } from './adapters/music-adapter.js'
import { handleProjectWorkRequest } from './adapters/project-work-adapter.js'
import { parseSerendipityVoiceRequest } from './voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from './voice-response.js'

export function looksLikeProjectWorkDraft(userIntent: string): boolean {
  const lowered = userIntent.toLowerCase()
  return ['draft', 'create', 'add', 'make a task', 'todo', 'to do', 'work item'].some((term) => lowered.includes(term))
}

export function handleVoiceRequest(rawText: string, config: RuntimeConfig = loadRuntimeConfig()): VoiceResponse {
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
      return handleArtRequest(request)
    case 'dream':
      return handleDreamRequest(request)
    case 'music':
      return handleMusicRequest(request, config)
    case 'control':
      return handleControlRequest(request)
    case 'project':
      if (looksLikeProjectWorkDraft(request.userIntent)) return handleProjectWorkRequest(request)
      return handleProjectDreamRequest(request)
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
