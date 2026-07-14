// Real chat/character submission to Kind Robots.
//
// Turns a chat or character voice request into an authenticated call to
// kind_robots' bot-cafe text-completion endpoint (POST /api/botcafe/chat).
// Gated behind config.enableChat + a service token, exactly like art
// submission (art-submit.ts): with either missing, the runtime stays
// draft/stub-only (see adapters/chat-adapter.ts and
// adapters/character-adapter.ts). The service token authenticates as the KR
// beta-admin user via the same alias headers art-submit already sends.
//
// A character request first looks up the named Bot by slug/name (GET
// /api/bots) and uses its `prompt` field as the system prompt, so replies
// stay in that character's voice. An unmatched or missing character name
// falls back to a generic AMI assistant persona.

import type { RuntimeConfig } from './runtime-config.js'
import type { SerendipityVoiceRequest } from './voice-router.js'
import { krAuthHeaders } from './kind-robots-headers.js'
import type { FetchLike } from './art-submit.js'
import { displayCharacter } from './adapters/character-adapter.js'

export type ChatSubmitOutcome = {
  ok: boolean
  message: string
  characterName?: string | undefined
}

const SPEECH_STYLE_SUFFIX = 'Answer in 1-3 short, conversational sentences suitable for text-to-speech.'

const DEFAULT_SYSTEM_PROMPT = `You are AMI, the Serendipity voice assistant. ${SPEECH_STYLE_SUFFIX} Never mention that you are an AI language model.`

function record(data: unknown): Record<string, unknown> | undefined {
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined
}

function readMessage(data: unknown): string | undefined {
  const message = record(data)?.message
  return typeof message === 'string' ? message : undefined
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

type BotLookup = { name?: string | undefined; prompt?: string | undefined }

async function findBotBySlug(
  base: string,
  headers: Record<string, string>,
  slug: string,
  doFetch: FetchLike,
): Promise<BotLookup | undefined> {
  const res = await doFetch(`${base}/api/bots?pageSize=200`, { method: 'GET', headers })
  if (!res.ok) return undefined

  const data = await res.json().catch(() => undefined)
  const bots = record(data)?.data
  if (!Array.isArray(bots)) return undefined

  const target = slugify(slug)
  const match =
    bots.find((bot) => slugify(String(record(bot)?.slug ?? '')) === target) ??
    bots.find((bot) => slugify(String(record(bot)?.name ?? '')) === target)
  if (!match) return undefined

  const bot = record(match)
  const name = typeof bot?.name === 'string' ? bot.name : undefined
  const prompt = typeof bot?.prompt === 'string' && bot.prompt.trim() ? bot.prompt.trim() : undefined
  return { name, prompt }
}

async function resolveSystemPrompt(
  base: string,
  headers: Record<string, string>,
  request: SerendipityVoiceRequest,
  doFetch: FetchLike,
): Promise<{ systemPrompt: string; characterName?: string | undefined }> {
  if (request.domain !== 'character' || !request.characterSlug) {
    return { systemPrompt: DEFAULT_SYSTEM_PROMPT }
  }

  const bot = await findBotBySlug(base, headers, request.characterSlug, doFetch)
  const displayName = bot?.name ?? displayCharacter(request.characterSlug)

  const systemPrompt = bot?.prompt
    ? `${bot.prompt} ${SPEECH_STYLE_SUFFIX}`
    : `You are ${displayName}. ${SPEECH_STYLE_SUFFIX}`

  return { systemPrompt, characterName: bot?.name }
}

export async function submitChatRequest(
  config: RuntimeConfig,
  request: SerendipityVoiceRequest,
  fetchImpl?: FetchLike,
): Promise<ChatSubmitOutcome> {
  if (!config.enableChat) {
    return { ok: false, message: 'Chat is disabled (SERENDIPITY_ENABLE_CHAT).' }
  }
  if (!config.krServiceToken) {
    return { ok: false, message: 'No Kind Robots service token configured.' }
  }

  const prompt = request.userIntent.trim()
  if (!prompt) return { ok: false, message: 'No chat request to submit.' }

  const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  if (!doFetch) return { ok: false, message: 'No fetch implementation available.' }

  const base = config.kindRobotsBaseUrl.replace(/\/+$/, '')
  const headers = krAuthHeaders(config.krServiceToken)

  const { systemPrompt, characterName } = await resolveSystemPrompt(base, headers, request, doFetch)

  try {
    const res = await doFetch(`${base}/api/botcafe/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt },
        ],
      }),
    })
    const data = await res.json().catch(() => undefined)
    if (!res.ok) {
      return { ok: false, message: readMessage(data) ?? `Chat request failed (${res.status}).`, characterName }
    }

    const content = record(record(data)?.data)?.content
    if (typeof content !== 'string' || !content.trim()) {
      return { ok: false, message: 'Chat request returned no content.', characterName }
    }

    return { ok: true, message: content.trim(), characterName }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Chat submit failed.', characterName }
  }
}
