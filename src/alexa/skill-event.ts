import '../load-env.js' // populate process.env from .env before any config load
import { handleVoiceRequest } from '../handle-voice-request.js'
import type { VoiceResponse } from '../voice-response.js'

type AlexaIntentSlot = {
  name?: string
  value?: string
}

type AlexaRequest = {
  type?: string
  intent?: {
    name?: string
    slots?: Record<string, AlexaIntentSlot | undefined>
  }
}

export type AlexaSkillEvent = {
  request?: AlexaRequest
  // context.System.person carries the recognized speaker's voice-profile id
  // (personalization). context.System.application / session.application carry
  // the skill's applicationId.
  context?: {
    System?: {
      person?: { personId?: string } | null
      application?: { applicationId?: string }
    }
  }
  session?: {
    application?: { applicationId?: string }
  }
}

export type AlexaSkillResponse = {
  version: '1.0'
  response: {
    shouldEndSession: boolean
    outputSpeech: {
      type: 'PlainText'
      text: string
    }
    card?: {
      type: 'Simple'
      title: string
      content: string
    }
  }
}

export const CONNECTION_CHECK_PHRASE =
  'Serendipity connection confirmed. The skill reached the home voice server.'

export function extractRequestText(event: AlexaSkillEvent): string | undefined {
  const request = event.request

  if (request?.type === 'LaunchRequest') return ''

  const slots = request?.intent?.slots
  const possibleSlots = [
    slots?.request?.value,
    slots?.Request?.value,
    slots?.utterance?.value,
    slots?.Utterance?.value,
    slots?.query?.value,
    slots?.Query?.value,
  ]

  return possibleSlots.find((value): value is string => Boolean(value?.trim()))
}

export function isConnectionCheck(event: AlexaSkillEvent): boolean {
  if (event.request?.intent?.name === 'SerendipityConnectionTestIntent') {
    return true
  }

  const requestText = extractRequestText(event)?.trim().toLowerCase()
  if (!requestText) return false

  return /^(connection test|test connection|test the connection|run (a )?connection test|do a connection test|ping|return test phrase|say test phrase)$/.test(
    requestText,
  )
}

export function connectionCheckResponse(): AlexaSkillResponse {
  return {
    version: '1.0',
    response: {
      shouldEndSession: true,
      outputSpeech: {
        type: 'PlainText',
        text: CONNECTION_CHECK_PHRASE,
      },
      card: {
        type: 'Simple',
        title: 'Serendipity connection check',
        content: CONNECTION_CHECK_PHRASE,
      },
    },
  }
}

// The recognized speaker's voice-profile id, when personalization surfaced one.
export function extractPersonId(event: AlexaSkillEvent): string | undefined {
  const personId = event.context?.System?.person?.personId
  return personId?.trim() ? personId : undefined
}

// The skill's applicationId, handy for discovery/logging (it's what you'd put in
// SERENDIPITY_ALEXA_SKILL_ID). Present on both context and session.
export function extractApplicationId(event: AlexaSkillEvent): string | undefined {
  const appId =
    event.context?.System?.application?.applicationId ?? event.session?.application?.applicationId
  return appId?.trim() ? appId : undefined
}

// Convert an Alexa event into the raw "Serendipity: <request>" contract string
// the router understands. An empty/launch request becomes the bare summon word.
export function alexaEventToVoiceText(event: AlexaSkillEvent): string {
  const requestText = extractRequestText(event)
  return requestText ? `Serendipity: ${requestText}` : 'Serendipity'
}

export function toAlexaResponse(result: VoiceResponse): AlexaSkillResponse {
  return {
    version: '1.0',
    response: {
      shouldEndSession: !result.requiresConfirmation,
      outputSpeech: {
        type: 'PlainText',
        text: result.spokenText,
      },
      card: {
        type: 'Simple',
        title: `Serendipity ${result.adapter}`,
        content: result.transcriptText,
      },
    },
  }
}

export function handleAlexaSkillEvent(event: AlexaSkillEvent): AlexaSkillResponse {
  if (isConnectionCheck(event)) {
    return connectionCheckResponse()
  }

  return toAlexaResponse(handleVoiceRequest(alexaEventToVoiceText(event)))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const raw = process.argv.slice(2).join(' ')
  const event = raw ? JSON.parse(raw) as AlexaSkillEvent : { request: { type: 'LaunchRequest' } }
  console.log(JSON.stringify(handleAlexaSkillEvent(event), null, 2))
}
