import type { SerendipityVoiceRequest } from '../voice-router.js'
import type { ProjectWorkStatus } from '../project-work-status.js'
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

// Public projection reads cannot certify whether a reported ready task is ungated.
export function composeProjectWorkResult(request: SerendipityVoiceRequest, status: ProjectWorkStatus, draft = false): VoiceResponse {
  const goal = status.goal ? `Goal: ${status.goal}` : 'Goal unavailable.'
  const next = status.nextReadyTask
    ? `Next reported ready task: ${status.nextReadyTask.title}.`
    : 'No ready task is reported.'
  const freshness = `Projection synced ${status.syncedAt}; source ${status.sourceCommitSha}.`
  const spokenText = `For ${status.projectSlug}: ${goal} ${next} Gate details are unavailable in this public view.`
  return makeVoiceResponse({
    request,
    adapter: 'project',
    spokenText,
    transcriptText: [
      spokenText,
      typeof status.progress === 'number' ? `Reported progress: ${status.progress}%.` : '',
      freshness,
      draft ? `Local draft (not posted): ${request.userIntent}` : '',
      'No roadmap or Todo was changed. Check authenticated Conductor for approvals.',
    ].filter(Boolean).join('\n'),
    requiresConfirmation: draft,
  })
}
