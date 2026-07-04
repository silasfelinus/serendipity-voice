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

function extractRequestText(event: AlexaSkillEvent): string | undefined {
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
  const requestText = extractRequestText(event)

  if (!requestText) {
    return toAlexaResponse(handleVoiceRequest('Serendipity'))
  }

  return toAlexaResponse(handleVoiceRequest(`Serendipity: ${requestText}`))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const raw = process.argv.slice(2).join(' ')
  const event = raw ? JSON.parse(raw) as AlexaSkillEvent : { request: { type: 'LaunchRequest' } }
  console.log(JSON.stringify(handleAlexaSkillEvent(event), null, 2))
}
