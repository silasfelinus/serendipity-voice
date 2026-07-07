// Real art submission to Kind Robots.
//
// Turns a draft art command into an authenticated request to Kind Robots. Per
// the art-generator-connect routing policy, requests go THROUGH kind_robots
// (it owns tokens, users, mana, persistence). Three modes (RuntimeConfig):
//   - 'conductor' (default) → POST /api/conductor/art-request
//       The documented "preferred conductor→kind_robots path" (the one
//       scripts/request_art.py wraps). Fire-and-forget: kind_robots appends the
//       request to the conductor art queue (projects/art-prompts.yaml) and a
//       worker/relay generates it. This is the "add it to the queue file → a
//       worker action generates it" flow — we produce the request, the worker
//       consumes it.
//   - 'queue'     → POST /api/art/queue    (durable ArtJob DB queue; home relay claims it)
//   - 'generate'  → POST /api/art/generate (synchronous A1111; slower, Alexa-timeout risk)
//
// Auth is the Kind Robots admin/service token. We send it under every alias the
// KR guards accept (X-KR-API-Token, x-admin-token, x-api-key, Bearer) so one
// token works across endpoints. Gated behind config.enableArt + a token: with
// no token nothing is ever submitted and the runtime stays draft-only.

import type { RuntimeConfig, ArtSubmitMode } from './runtime-config.js'
import type { SerendipityCommand } from './commands.js'
import type { VoiceIdentity } from './identity.js'

export type FetchLike = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body: string
    signal?: AbortSignal
  },
) => Promise<{
  ok: boolean
  status: number
  json: () => Promise<unknown>
}>

export type ArtSubmitOutcome = {
  ok: boolean
  mode: ArtSubmitMode
  status?: number | undefined
  jobId?: number | undefined
  imageId?: number | undefined
  imagePath?: string | undefined
  message: string
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

function sizeToWH(size?: string): { width?: number; height?: number } {
  if (!size) return {}
  const match = /^(\d{2,4})\s*x\s*(\d{2,4})$/i.exec(size.trim())
  if (!match) return {}
  return { width: Number(match[1]), height: Number(match[2]) }
}

function authHeaders(token: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'X-KR-API-Token': token,
    'x-admin-token': token,
    'x-api-key': token,
    authorization: `Bearer ${token}`,
  }
}

function record(data: unknown): Record<string, unknown> | undefined {
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined
}

function readId(data: unknown): number | undefined {
  const top = record(data)
  const inner = record(top?.data)
  const candidate = inner?.id ?? top?.id
  return typeof candidate === 'number' ? candidate : undefined
}

function readMessage(data: unknown): string | undefined {
  const message = record(data)?.message
  return typeof message === 'string' ? message : undefined
}

export async function submitArtGeneration(
  config: RuntimeConfig,
  command: SerendipityCommand,
  fetchImpl?: FetchLike,
  identity?: VoiceIdentity,
): Promise<ArtSubmitOutcome> {
  const mode = config.artSubmitMode
  // When a voice profile (or default) resolves to a Kind Robots user, attach it
  // so KR can attribute ownership to that household member. Forward-compatible:
  // KR ignores it until it honors owner-on-behalf-of; the token still authorizes.
  const ownerUserId = identity?.userId

  if (!config.enableArt) {
    return { ok: false, mode, message: 'Art generation is disabled (SERENDIPITY_ENABLE_ART).' }
  }
  if (!config.krServiceToken) {
    return { ok: false, mode, message: 'No Kind Robots service token configured.' }
  }

  const prompt = (command.prompt ?? '').trim()
  if (!prompt) return { ok: false, mode, message: 'No art prompt to submit.' }

  const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  if (!doFetch) return { ok: false, mode, message: 'No fetch implementation available.' }

  const base = config.kindRobotsBaseUrl.replace(/\/+$/, '')
  const headers = authHeaders(config.krServiceToken)
  const { width, height } = sizeToWH(command.size)

  try {
    if (mode === 'conductor') {
      // Mirror scripts/request_art.py: queue the request into the conductor art
      // YAML via kind_robots, which commits it for a worker to generate.
      const gallery = command.gallery ? slugify(command.gallery) : 'serendipity'
      const imagePath = `/images/${gallery}/${slugify(prompt) || 'art'}.webp`
      const body: Record<string, unknown> = {
        src: imagePath,
        prompt,
        label: prompt,
        variant: 'image',
        pageUrl: `/${gallery}`,
      }
      if (ownerUserId !== undefined) body.userId = ownerUserId
      const res = await doFetch(`${base}/api/conductor/art-request`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => undefined)
      if (!res.ok) {
        return { ok: false, mode, status: res.status, message: readMessage(data) ?? `Request failed (${res.status}).` }
      }
      return {
        ok: true,
        mode,
        status: res.status,
        imagePath,
        message: readMessage(data) ?? `Queued art request for "${prompt}".`,
      }
    }

    const params: Record<string, unknown> = { promptString: prompt }
    if (width && height) {
      params.width = width
      params.height = height
    }
    if (command.gallery) params.collectionLabel = command.gallery
    if (config.artServerName) params.serverName = config.artServerName
    if (ownerUserId !== undefined) params.userId = ownerUserId

    if (mode === 'generate') {
      const res = await doFetch(`${base}/api/art/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      })
      const data = await res.json().catch(() => undefined)
      if (!res.ok) {
        return { ok: false, mode, status: res.status, message: readMessage(data) ?? `Generate failed (${res.status}).` }
      }
      const imageId = readId(data)
      return { ok: true, mode, status: res.status, imageId, message: `Generated image #${imageId ?? '?'}.` }
    }

    // mode === 'queue'
    const res = await doFetch(`${base}/api/art/queue`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ engine: 'A1111', payload: params }),
    })
    const data = await res.json().catch(() => undefined)
    if (!res.ok) {
      return { ok: false, mode, status: res.status, message: readMessage(data) ?? `Queue failed (${res.status}).` }
    }
    const jobId = readId(data)
    return { ok: true, mode, status: res.status, jobId, message: `Queued art job #${jobId ?? '?'}.` }
  } catch (error) {
    return { ok: false, mode, message: error instanceof Error ? error.message : 'Art submit failed.' }
  }
}
