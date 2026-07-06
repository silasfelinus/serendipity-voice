import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'
import type { SerendipityCommand } from '../commands.js'

export type ArtDraft = {
  prompt: string
  mode: 'draft'
  style?: string | undefined
  size?: string | undefined
  gallery?: string | undefined
  needsStyle: boolean
  needsSize: boolean
  needsGallery: boolean
  queue: {
    prompt: string
    mode: 'draft'
    style?: string | undefined
    size?: string | undefined
    gallery?: string | undefined
    source: 'serendipity-voice'
  }
}

const stylePattern = /\bstyle (?<style>[a-z0-9][a-z0-9 -]*)\b/i
const sizePattern = /\b(?<size>\d{2,4}\s*x\s*\d{2,4}|square|portrait|landscape|icon|card|hero)\b/i
const galleryPattern = /\b(?:gallery|album|collection) (?<gallery>[a-z0-9][a-z0-9 _-]*)\b/i

function normalizeSize(value?: string): string | undefined {
  if (!value) return undefined
  const lowered = value.trim().toLowerCase().replace(/\s+/g, '')
  const aliases: Record<string, string> = {
    square: '1024x1024',
    icon: '1024x1024',
    portrait: '1024x1536',
    card: '1024x1536',
    landscape: '1536x1024',
    hero: '1536x1024',
  }
  return aliases[lowered] ?? lowered
}

export function createArtDraft(request: SerendipityVoiceRequest): ArtDraft {
  const prompt = request.artPrompt ?? request.userIntent
  const style = stylePattern.exec(request.userIntent)?.groups?.style?.trim()
  const size = normalizeSize(sizePattern.exec(request.userIntent)?.groups?.size)
  const gallery = galleryPattern.exec(request.userIntent)?.groups?.gallery?.trim()
  const needsStyle = !style
  const needsSize = !size
  const needsGallery = !gallery

  return {
    prompt,
    mode: 'draft',
    style,
    size,
    gallery,
    needsStyle,
    needsSize,
    needsGallery,
    queue: {
      prompt,
      mode: 'draft',
      style,
      size,
      gallery,
      source: 'serendipity-voice',
    },
  }
}

function missingFields(draft: ArtDraft): string[] {
  const missing: string[] = []
  if (draft.needsStyle) missing.push('style')
  if (draft.needsSize) missing.push('size')
  if (draft.needsGallery) missing.push('gallery')
  return missing
}

// A draft-only front-end command so the Serendipity view can surface the art
// request (prompt, style, size, gallery) for review. It never triggers
// generation or publishing by itself.
function artDraftCommand(draft: ArtDraft, spokenText: string): SerendipityCommand {
  const command: SerendipityCommand = {
    target: 'art',
    action: 'draft',
    prompt: draft.prompt,
    spokenText,
    source: 'serendipity-voice',
  }
  if (draft.style) command.style = draft.style
  if (draft.size) command.size = draft.size
  if (draft.gallery) command.gallery = draft.gallery
  return command
}

export function handleArtRequest(request: SerendipityVoiceRequest): VoiceResponse {
  const draft = createArtDraft(request)
  const missing = missingFields(draft)

  if (missing.length > 0) {
    const spokenText = `I captured the art prompt as a draft. I still need ${missing.join(', ')} before I can queue it safely.`
    return makeVoiceResponse({
      request,
      adapter: 'art',
      spokenText,
      transcriptText: `Art draft\nPrompt: ${draft.prompt}\nMode: ${draft.mode}\nNeeds: ${missing.join(', ')}\nNo image was generated or published.`,
      requiresConfirmation: true,
      command: artDraftCommand(draft, `Art draft captured: ${draft.prompt}`),
    })
  }

  return makeVoiceResponse({
    request,
    adapter: 'art',
    spokenText: 'I prepared a draft art request for the Kind Robots queue. Review it before generation.',
    transcriptText: `Art request ready\nPrompt: ${draft.prompt}\nStyle: ${draft.style}\nSize: ${draft.size}\nGallery: ${draft.gallery}\nQueue: ${JSON.stringify(draft.queue)}\nNo image was generated or published by voice alone.`,
    requiresConfirmation: true,
    command: artDraftCommand(draft, `Art draft ready: ${draft.prompt}`),
  })
}
