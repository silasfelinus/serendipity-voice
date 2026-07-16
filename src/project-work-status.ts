// Real (read-only) project status for the `project` domain's work-draft path.
//
// alexa-integration/t-009: a voice request like "draft a task for newsfeed to
// fix the feed sort" should read the real Conductor roadmap state — project
// goal, the next ready task, and any pending human-approval gates — instead of
// the hardcoded PROJECT Dream snapshot in adapters/dream-adapter.ts. It never
// writes: GET /api/conductor/projects is public and unauthenticated (it reads
// GitHub), and this module only composes a locally spoken/drafted summary plus
// suggested AGENT/HONEYDO Todo lines. Nothing is POSTed to /api/todos (that
// route requires a user JWT the relay does not have — see
// conductor/docs/kr-api-for-voice.md) and no roadmap YAML is touched.

import type { RuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

export type ConductorTaskSummary = {
  id: string
  title: string
  status: string
  gateHuman: boolean
  approvedByHuman: boolean
}

export type DraftTodo = {
  category: 'AGENT' | 'HONEYDO'
  title: string
}

export type ProjectWorkStatus = {
  ok: boolean
  projectSlug: string
  goal?: string
  nextReadyTask?: ConductorTaskSummary
  pendingHumanGates: ConductorTaskSummary[]
  draftTodos: DraftTodo[]
  message: string
}

function record(data: unknown): Record<string, unknown> | undefined {
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined
}

function readProjects(data: unknown): Record<string, unknown>[] {
  const list = record(data)?.projects
  return Array.isArray(list) ? (list.filter((p) => p && typeof p === 'object') as Record<string, unknown>[]) : []
}

function readTasks(project: Record<string, unknown>): Record<string, unknown>[] {
  const list = project.tasks
  return Array.isArray(list) ? (list.filter((t) => t && typeof t === 'object') as Record<string, unknown>[]) : []
}

function toTaskSummary(task: Record<string, unknown>): ConductorTaskSummary {
  return {
    id: typeof task.id === 'string' ? task.id : '',
    title: typeof task.title === 'string' ? task.title : 'Untitled task',
    status: typeof task.status === 'string' ? task.status : 'unknown',
    gateHuman: task.gateHuman === true,
    approvedByHuman: task.approvedByHuman === true,
  }
}

function findProject(projects: Record<string, unknown>[], slug: string): Record<string, unknown> | undefined {
  return projects.find((p) => typeof p.slug === 'string' && p.slug.toLowerCase() === slug.toLowerCase())
}

function buildDraftTodos(
  projectSlug: string,
  nextReadyTask: ConductorTaskSummary | undefined,
  pendingHumanGates: ConductorTaskSummary[],
): DraftTodo[] {
  const drafts: DraftTodo[] = []
  if (nextReadyTask) {
    drafts.push({ category: 'AGENT', title: `${projectSlug}/${nextReadyTask.id}: ${nextReadyTask.title}` })
  }
  if (pendingHumanGates.length > 0) {
    const noun = pendingHumanGates.length === 1 ? 'task needs' : 'tasks need'
    drafts.push({
      category: 'HONEYDO',
      title: `Review ${pendingHumanGates.length} gated ${noun} approval in ${projectSlug}`,
    })
  }
  return drafts
}

export async function fetchProjectWorkStatus(
  config: RuntimeConfig,
  projectSlug: string,
  fetchImpl?: FetchLike,
): Promise<ProjectWorkStatus> {
  const empty = { pendingHumanGates: [] as ConductorTaskSummary[], draftTodos: [] as DraftTodo[] }

  if (!config.enableProjectWork) {
    return { ok: false, projectSlug, ...empty, message: 'Project work status is disabled (SERENDIPITY_ENABLE_PROJECT_WORK).' }
  }

  const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  if (!doFetch) return { ok: false, projectSlug, ...empty, message: 'No fetch implementation available.' }

  const base = config.kindRobotsBaseUrl.replace(/\/+$/, '')

  try {
    const res = await doFetch(`${base}/api/conductor/projects`, {
      method: 'GET',
      headers: { 'content-type': 'application/json' },
    })
    if (!res.ok) {
      return { ok: false, projectSlug, ...empty, message: `Project status request failed (${res.status}).` }
    }
    const data = await res.json().catch(() => undefined)
    const project = findProject(readProjects(data), projectSlug)
    if (!project) {
      return { ok: false, projectSlug, ...empty, message: `I don't have a Conductor project named ${projectSlug}.` }
    }

    const tasks = readTasks(project).map(toTaskSummary)
    const nextReadyTask = tasks.find((t) => t.status === 'ready')
    const pendingHumanGates = tasks.filter((t) => t.gateHuman && !t.approvedByHuman && t.status !== 'done')
    const goal = typeof project.notesFromSilas === 'string' ? project.notesFromSilas.trim() : undefined

    const result: ProjectWorkStatus = {
      ok: true,
      projectSlug,
      pendingHumanGates,
      draftTodos: buildDraftTodos(projectSlug, nextReadyTask, pendingHumanGates),
      message: 'Project status loaded.',
    }
    if (goal) result.goal = goal
    if (nextReadyTask) result.nextReadyTask = nextReadyTask
    return result
  } catch (error) {
    return { ok: false, projectSlug, ...empty, message: error instanceof Error ? error.message : 'Project status fetch failed.' }
  }
}
