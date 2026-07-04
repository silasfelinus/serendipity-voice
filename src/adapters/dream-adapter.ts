import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

type ProjectDreamSnapshot = {
  slug: string
  goal: string
  waypoints: string[]
}

const projectDreams: Record<string, ProjectDreamSnapshot> = {
  'alexa-integration': {
    slug: 'alexa-integration',
    goal: 'A local Serendipity voice surface can understand safe Echo requests and route them into drafts, stories, and project readouts without publishing or deploying anything.',
    waypoints: [
      'Keep the voice router local-first.',
      'Wire adapters one reversible path at a time.',
      'Capture a dry-run transcript before any real-world exposure.',
    ],
  },
  'kind-robots': {
    slug: 'kind-robots',
    goal: 'Kind Robots presents projects, dreams, tasks, and playful AI helpers through one coherent workspace.',
    waypoints: [
      'Use Dream.slug as the project identity key.',
      'Keep shared backend changes behind explicit review.',
      'Surface user-facing project progress without inventing a second source of truth.',
    ],
  },
}

function displaySlug(slug?: string): string {
  if (!slug) return 'the dream'
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function getProjectDream(slug?: string): ProjectDreamSnapshot | undefined {
  if (!slug) return undefined
  return projectDreams[slug]
}

function formatWaypoints(waypoints: string[]): string {
  if (waypoints.length === 0) return 'No friendly waypoints are loaded yet.'
  return waypoints.map((waypoint, index) => `${index + 1}. ${waypoint}`).join(' ')
}

export function handleDreamRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const dreamName = displaySlug(request.dreamSlug)

  return makeVoiceResponse({
    request,
    adapter: 'dream',
    spokenText: `Opening a story thread for ${dreamName}. I can start the scene locally, but I will not write to live Dreams from voice yet.`,
    transcriptText: `Dream story stub for ${dreamName}: ${request.userIntent}`,
  })
}

export function handleProjectDreamRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const project = getProjectDream(request.projectSlug)
  const projectName = displaySlug(request.projectSlug)

  if (!project) {
    return makeVoiceResponse({
      request,
      adapter: 'project',
      spokenText: `I know you mean ${projectName}, but I do not have its goal and waypoints loaded locally yet.`,
      transcriptText: `Missing local PROJECT Dream snapshot for ${request.projectSlug ?? 'unknown project'}. Conductor roadmaps remain authoritative.`,
      requiresConfirmation: true,
    })
  }

  const nextWaypoint = project.waypoints[0] ?? 'No next waypoint is loaded yet.'

  return makeVoiceResponse({
    request,
    adapter: 'project',
    spokenText: `${projectName} is aiming for: ${project.goal} Next waypoint: ${nextWaypoint}`,
    transcriptText: `PROJECT Dream ${project.slug}\nGoal: ${project.goal}\nWaypoints: ${formatWaypoints(project.waypoints)}\nConductor roadmap.yaml remains authoritative for agent task state.`,
  })
}
