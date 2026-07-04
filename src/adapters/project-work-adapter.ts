import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

export type ProjectWorkDraft = {
  projectSlug: string
  requestedAction: string
  mode: 'draft'
}

export function createProjectWorkDraft(request: SerendipityVoiceRequest): ProjectWorkDraft | undefined {
  if (!request.projectSlug) return undefined

  return {
    projectSlug: request.projectSlug,
    requestedAction: request.userIntent,
    mode: 'draft',
  }
}

export function handleProjectWorkRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const draft = createProjectWorkDraft(request)

  if (!draft) {
    return makeVoiceResponse({
      request,
      adapter: 'project',
      spokenText: 'I can draft project work, but I need to know which project first.',
      requiresConfirmation: true,
    })
  }

  return makeVoiceResponse({
    request,
    adapter: 'project',
    spokenText: `I drafted a local project-work request for ${draft.projectSlug}. Nothing was written to Conductor.`,
    transcriptText: `Project work draft\nProject: ${draft.projectSlug}\nRequest: ${draft.requestedAction}\nMode: ${draft.mode}\nNo roadmap YAML was changed.`,
    requiresConfirmation: true,
  })
}
