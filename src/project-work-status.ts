// Read only the public, commit-stamped Kind Robots projection.
// The public route redacts gate/owner/private notes: never infer approvals.
import type { RuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

export type ConductorTaskSummary = { id: string; title: string; status: string }
export type DraftTodo = { category: 'AGENT' | 'HONEYDO'; title: string }
export type ProjectWorkStatus = {
  ok: boolean
  projectSlug: string
  goal?: string
  nextReadyTask?: ConductorTaskSummary
  pendingHumanGates: ConductorTaskSummary[]
  draftTodos: DraftTodo[]
  sourceCommitSha?: string
  syncedAt?: string
  progress?: number
  message: string
}

function record(data: unknown): Record<string, unknown> | undefined {
  return data && typeof data === 'object' && !Array.isArray(data)
    ? data as Record<string, unknown> : undefined
}

function tasks(value: unknown): ConductorTaskSummary[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    const t = record(item)
    return typeof t?.id === 'string' && typeof t.title === 'string' && typeof t.status === 'string'
      ? [{ id: t.id, title: t.title, status: t.status }] : []
  })
}

export async function fetchProjectWorkStatus(
  config: RuntimeConfig,
  projectSlug: string,
  fetchImpl?: FetchLike,
): Promise<ProjectWorkStatus> {
  const fail = (message: string): ProjectWorkStatus => ({
    ok: false, projectSlug, pendingHumanGates: [], draftTodos: [], message,
  })
  if (!config.enableProjectWork) return fail('Project reads are disabled.')
  try {
    const base = new URL(config.kindRobotsBaseUrl)
    if (base.username || base.password || (base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))) {
      return fail('Project reads require HTTPS or local HTTP.')
    }
    const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
    const res = await doFetch(new URL('/api/conductor/projects', base).href, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return fail(`Project status request failed (${res.status}).`)
    const data = record(await res.json())
    const projection = record(data?.projection)
    if (projection?.status !== 'ready' || typeof projection.sourceCommitSha !== 'string' ||
      !/^[a-f0-9]{40}$/i.test(projection.sourceCommitSha) ||
      typeof projection.syncedAt !== 'string' || !Number.isFinite(Date.parse(projection.syncedAt))) {
      return fail('The Conductor projection is missing or unverified.')
    }
    if (!Array.isArray(data?.projects)) return fail('Project data is unavailable.')
    const project = data.projects.map(record).find(p => typeof p?.slug === 'string' && p.slug.toLowerCase() === projectSlug.toLowerCase())
    if (!project) return fail(`No accessible project named ${projectSlug}.`)
    if (!Array.isArray(project.tasks)) return fail('Project task data is unavailable.')
    const next = tasks(project.tasks).find(t => t.status === 'ready')
    return {
      ok: true, projectSlug, pendingHumanGates: [], draftTodos: [],
      sourceCommitSha: projection.sourceCommitSha, syncedAt: projection.syncedAt,
      ...(typeof project.goal === 'string' && project.goal.trim() ? { goal: project.goal.trim() } : {}),
      ...(typeof project.progress === 'number' && Number.isFinite(project.progress) ? { progress: project.progress } : {}),
      ...(next ? { nextReadyTask: next } : {}),
      message: 'Public projection read; gate details unavailable.',
    }
  } catch {
    return fail('Project status is unavailable. No live state was inferred.')
  }
}
