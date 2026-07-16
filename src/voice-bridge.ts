// The voice bridge is the one place that both handles a request and publishes
// its results to the relay bus. Every entry point (local web cockpit, Alexa
// endpoint) funnels through here so the Serendipity view always sees the same
// message feed and command stream, no matter how the request arrived.
//
// It is also where a real art or chat/character request is actually submitted
// to Kind Robots — but only when the relevant feature is explicitly enabled
// and a service token is configured. Otherwise art stays a draft surfaced on
// the view, and chat/character stay in stub mode.

import { handleVoiceRequest, looksLikeProjectWorkDraft } from './handle-voice-request.js'
import { publishCommand, publishMessage } from './relay-bus.js'
import {
  alexaEventToVoiceText,
  extractPersonId,
  toAlexaResponse,
  type AlexaSkillEvent,
  type AlexaSkillResponse,
} from './alexa/skill-event.js'
import { loadRuntimeConfig, type RuntimeConfig } from './runtime-config.js'
import { resolvePersonIdentity, type VoiceIdentity } from './identity.js'
import { submitArtGeneration, type FetchLike } from './art-submit.js'
import { submitChatRequest } from './chat-submit.js'
import { fetchProjectWorkStatus } from './project-work-status.js'
import { composeProjectWorkResult } from './adapters/project-work-adapter.js'
import type { VoiceResponse } from './voice-response.js'

// Handle one request and mirror it onto the relay bus: the spoken response
// becomes a "voice" message, and any structured command is enqueued for the
// front end. When the command is an art draft and generation is enabled, submit
// it to Kind Robots and speak the real outcome. Returns the VoiceResponse.
export async function runVoiceRequest(
  rawText: string,
  now: Date = new Date(),
  config: RuntimeConfig = loadRuntimeConfig(),
  fetchImpl?: FetchLike,
  identity?: VoiceIdentity,
): Promise<VoiceResponse> {
  let result = handleVoiceRequest(rawText)

  if (result.command?.target === 'art' && config.enableArt && config.krServiceToken) {
    const outcome = await submitArtGeneration(config, result.command, fetchImpl, identity)
    const prompt = result.command.prompt ?? 'your image'
    const who = identity?.name ? `, ${identity.name}` : ''

    if (outcome.ok) {
      const spokenText =
        outcome.mode === 'generate'
          ? `Done${who}. I generated ${prompt}. Check your gallery.`
          : `On it${who}. I queued ${prompt}. It will appear in your gallery once it renders.`
      result = {
        ...result,
        spokenText,
        transcriptText: `${result.transcriptText}\n\n${outcome.message}`,
        requiresConfirmation: false,
      }
    } else {
      result = {
        ...result,
        transcriptText: `${result.transcriptText}\n\nArt submit error: ${outcome.message}`,
      }
      publishMessage('system', `Art submit error: ${outcome.message}`, now)
    }
  }

  if ((result.adapter === 'chat' || result.adapter === 'character') && config.enableChat && config.krServiceToken) {
    const outcome = await submitChatRequest(config, result.request, fetchImpl)

    if (outcome.ok) {
      result = {
        ...result,
        spokenText: outcome.message,
        transcriptText: `${result.transcriptText}\n\n${outcome.message}`,
      }
    } else {
      result = {
        ...result,
        transcriptText: `${result.transcriptText}\n\nChat submit error: ${outcome.message}`,
      }
      publishMessage('system', `Chat submit error: ${outcome.message}`, now)
    }
  }

  if (
    result.adapter === 'project' &&
    result.request.projectSlug &&
    looksLikeProjectWorkDraft(result.request.userIntent) &&
    config.enableProjectWork
  ) {
    const status = await fetchProjectWorkStatus(config, result.request.projectSlug, fetchImpl)

    if (status.ok) {
      result = composeProjectWorkResult(result.request, status)
    } else {
      result = {
        ...result,
        transcriptText: `${result.transcriptText}\n\nProject status error: ${status.message}`,
      }
      publishMessage('system', `Project status error: ${status.message}`, now)
    }
  }

  publishMessage('voice', result.spokenText, now)
  if (result.command) publishCommand(result.command, now)

  return result
}

// Same as runVoiceRequest but for an Alexa skill event: extracts the utterance,
// runs it, publishes to the bus, and returns the Alexa-shaped response the
// skill endpoint must reply with.
export async function runAlexaEvent(
  event: AlexaSkillEvent,
  now: Date = new Date(),
  config: RuntimeConfig = loadRuntimeConfig(),
  fetchImpl?: FetchLike,
): Promise<{ result: VoiceResponse; alexa: AlexaSkillResponse }> {
  const identity = resolvePersonIdentity(config, extractPersonId(event))

  // First time an unmapped voice is heard, surface its personId on the feed so
  // the operator can link it to a Kind Robots user in SERENDIPITY_PERSON_MAP.
  if (identity.personId && !identity.known) {
    publishMessage(
      'system',
      `Heard a new voice (personId ${identity.personId}). Add it to SERENDIPITY_PERSON_MAP to link a Kind Robots user.`,
      now,
    )
  }

  const result = await runVoiceRequest(alexaEventToVoiceText(event), now, config, fetchImpl, identity)
  return { result, alexa: toAlexaResponse(result) }
}
