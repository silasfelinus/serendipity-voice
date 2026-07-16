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

// Enriches the draft ack with real Conductor roadmap state (goal, next ready
// task, pending human gates) once fetchProjectWorkStatus() has read it. Still
// draft-only: it only speaks/transcribes suggested Todo lines, it never posts
// to /api/todos, sets approved_by_human, or edits roadmap YAML.
export function composeProjectWorkResult(request: SerendipityVoiceRequest, status: ProjectWorkStatus): VoiceResponse {
  const goalLine = status.goal ? ` Goal: ${status.goal}` : ''
  const nextLine = status.nextReadyTask
    ? `Next ready task: ${status.nextReadyTask.title}.`
    : 'No task is currently ready.'
  const gateCount = status.pendingHumanGates.length
  const gateLine =
    gateCount > 0 ? ` ${gateCount} task${gateCount === 1 ? '' : 's'} ${gateCount === 1 ? 'needs' : 'need'} your approval.` : ''

  const spokenText = `For ${status.projectSlug}: ${nextLine}${gateLine}`

  const gateList = status.pendingHumanGates.map((t) => `- ${t.id}: ${t.title} (${t.status})`).join('\n')
  const todoList = status.draftTodos.map((t) => `- [${t.category}] ${t.title}`).join('\n')

  const transcriptText = [
    `Project work status for ${status.projectSlug}`,
    goalLine.trim(),
    nextLine,
    gateCount > 0 ? `Pending human gates:\n${gateList}` : 'No pending human gates.',
    status.draftTodos.length > 0 ? `Drafted Todos (not posted):\n${todoList}` : 'No Todos drafted.',
    'No roadmap YAML was changed. No Todo was posted to Kind Robots.',
  ]
    .filter(Boolean)
    .join('\n')

  return makeVoiceResponse({
    request,
    adapter: 'project',
    spokenText,
    transcriptText,
    requiresConfirmation: true,
  })
}
