// The voice bridge is the one place that both handles a request and publishes
// its results to the relay bus. Every entry point (local web cockpit, Alexa
// endpoint) funnels through here so the Serendipity view always sees the same
// message feed and command stream, no matter how the request arrived.

import { handleVoiceRequest } from './handle-voice-request.js'
import { publishCommand, publishMessage } from './relay-bus.js'
import {
  alexaEventToVoiceText,
  toAlexaResponse,
  type AlexaSkillEvent,
  type AlexaSkillResponse,
} from './alexa/skill-event.js'
import type { VoiceResponse } from './voice-response.js'

// Handle one request and mirror it onto the relay bus: the spoken response
// becomes a "voice" message, and any structured command is enqueued for the
// front end. Returns the plain VoiceResponse for the caller to render.
export function runVoiceRequest(rawText: string, now: Date = new Date()): VoiceResponse {
  const result = handleVoiceRequest(rawText)

  publishMessage('voice', result.spokenText, now)
  if (result.command) publishCommand(result.command, now)

  return result
}

// Same as runVoiceRequest but for an Alexa skill event: extracts the utterance,
// runs it, publishes to the bus, and returns the Alexa-shaped response the
// skill endpoint must reply with.
export function runAlexaEvent(
  event: AlexaSkillEvent,
  now: Date = new Date(),
): { result: VoiceResponse; alexa: AlexaSkillResponse } {
  const result = runVoiceRequest(alexaEventToVoiceText(event), now)
  return { result, alexa: toAlexaResponse(result) }
}
