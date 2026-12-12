import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'
import type { RuntimeConfig } from '../runtime-config.js'
import type { FetchLike } from '../art-submit.js'
import { submitChatRequest } from '../chat-submit.js'

function displaySlug(slug?: string): string {
  return slug?.replace(/-/g, ' ') || 'the dream'
}

export function handleDreamRequest(request: SerendipityVoiceRequest): VoiceResponse {
  return makeVoiceResponse({
    request, adapter: 'dream',
    spokenText: 'I captured your story idea as a draft. No Dream or story thread has been opened.',
    transcriptText: 'Dream story draft for ' + displaySlug(request.dreamSlug) + ': ' + request.userIntent,
    requiresConfirmation: true,
  })
}

export function handleProjectDreamRequest(request: SerendipityVoiceRequest): VoiceResponse {
  return makeVoiceResponse({
    request, adapter: 'project',
    spokenText: 'Live project readout is disabled or unavailable for ' + displaySlug(request.projectSlug) + '.',
    transcriptText: 'No cached project goal is assumed. Conductor roadmaps remain authoritative.',
    requiresConfirmation: true,
  })
}

function record(data: unknown): Record<string, unknown> | undefined {
  return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : undefined
}

function slug(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : ''
}

function clean(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) : ''
}

// A named existing Dream can supply public story context, never a live run.
// Reads stay anonymous; optional draft generation uses only the shared local queue.
export async function readDreamContext(
  request: SerendipityVoiceRequest,
  config: RuntimeConfig,
  fetchImpl?: FetchLike,
): Promise<VoiceResponse> {
  const draft = handleDreamRequest(request)
  if (!config.enableDreamReads || !request.dreamSlug ||
    !/^continue\s+(?:the\s+)?[a-z0-9][a-z0-9 _-]*\s+dream[.!?]?$/i.test(request.normalizedText)) return draft
  const unavailable = (message: string) => makeVoiceResponse({
    request, adapter: 'dream', spokenText: message,
    transcriptText: message + ' No Dream or story run was modified.', requiresConfirmation: true,
  })
  try {
    const base = new URL(config.kindRobotsBaseUrl)
    if (base.username || base.password || (base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))))
      return unavailable('Dream reads require HTTPS or local HTTP.')
    const url = new URL('/api/dreams', base)
    url.searchParams.set('search', request.dreamSlug.replace(/-/g, ' '))
    url.searchParams.set('take', '48')
    url.searchParams.set('includeMature', 'false')
    const res = await (fetchImpl ?? (globalThis.fetch as unknown as FetchLike))(url.href, {
      method: 'GET', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(2000), redirect: 'error',
    })
    const data = record(await res.json())
    if (!res.ok || data?.success !== true || !Array.isArray(data.data))
      return unavailable('The public Dream lookup is unavailable.')
    const matches = data.data.map(record).filter(d => d?.isPublic === true && d.isActive === true &&
      d.isMature === false && (slug(d.slug) === request.dreamSlug || slug(d.title) === request.dreamSlug))
    if (matches.length !== 1 || (typeof data.count === 'number' && data.count > 48))
      return unavailable(matches.length > 1 ? 'Several public Dreams match. Choose one in Kind Robots.' :
        'I could not resolve a unique public Dream. Choose it in Kind Robots.')
    const dream = matches[0]
    const title = clean(dream?.title, 100)
    const description = clean(dream?.description, 300)
    if (!title) return unavailable('The Dream response did not contain a title.')
    if (config.enableChat && config.krServiceToken) {
      const generated = await submitChatRequest(config, request, fetchImpl, { title, description })
      const message = generated.ok ? 'Story draft: ' + generated.message : generated.message
      return makeVoiceResponse({
        request, adapter: 'dream', spokenText: message,
        transcriptText: 'Public Dream context: ' + title + '\n' + description +
          '\n' + message + '\nDraft only. No Dream or story run was modified.',
        requiresConfirmation: true,
      })
    }
    return makeVoiceResponse({
      request, adapter: 'dream',
      spokenText: 'I found the public Dream ' + title + '. ' + (description || 'No description is available.') +
        ' A story continuation is still a draft.',
      transcriptText: 'Public Dream context: ' + title + '\n' + description +
        '\nDraft only. No story thread, Dream mutation or text generation occurred.',
      requiresConfirmation: true,
    })
  } catch { return unavailable('The public Dream lookup is unavailable.') }
}
