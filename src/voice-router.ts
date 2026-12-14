export type VoiceDomain =
  | 'chat'
  | 'character'
  | 'dream'
  | 'art'
  | 'music'
  | 'project'
  | 'control'
  | 'unknown'

export type ControlAction = 'on' | 'off' | 'toggle' | 'clear' | 'set'

export type ControlTarget = 'animation' | 'theme'

export type SerendipityVoiceRequest = {
  rawText: string
  normalizedText: string
  domain: VoiceDomain
  userIntent: string
  requiresConfirmation: boolean
  clarification?: string
  blockedReason?: string
  projectSlug?: string
  dreamSlug?: string
  characterSlug?: string
  musicTarget?: string
  artPrompt?: string
  controlTarget?: ControlTarget
  controlAction?: ControlAction
  controlEffect?: string
  controlEffectId?: string
  controlSurface?: string
  controlTheme?: string
}

const blockedActions = [
  'approve',
  'merge',
  'publish',
  'release',
  'spend',
  'buy',
  'purchase',
  'delete',
  'rename',
  'force push',
  'force-push',
  'deploy',
  'expose',
  'dns',
]

const safeReads = [
  'pending approvals',
  'summarize approvals',
  'human gates',
  'approval gates',
]

const projectPatterns = [
  /\bgoal of (?<project>[a-z0-9][a-z0-9 _-]*)\b/i,
  /\bnext for (?<project>[a-z0-9][a-z0-9 _-]*)\b/i,
  /\bwork on (?<project>[a-z0-9][a-z0-9 _-]*)\b/i,
  /\bmove (?<project>[a-z0-9][a-z0-9 _-]*) forward\b/i,
  /\bdraft a task for (?<project>[a-z0-9][a-z0-9 _-]*) to (?<intent>.+)$/i,
]

const characterPatterns = [
  /\bask (?<character>[a-z0-9][a-z0-9_-]*) (?<intent>.+)$/i,
  /\bhave (?<character>.+?) (?<intent>(?:explain|tell|answer|describe|summarize|help)\b.+)$/i,
]

const dreamPatterns = [
  /\bstart (?:a |an )?(?<genre>[a-z0-9][a-z0-9 _-]*?)(?: story)? in (?<location>[a-z0-9][a-z0-9 _-]*)\b/i,
  /\bcontinue (?:the )?(?<dream>[a-z0-9][a-z0-9 _-]*) dream\b/i,
  /\btell (?:me )?(?:a |an )?(?<genre>[a-z0-9][a-z0-9 _-]*) story\b/i,
]

const musicPatterns = [
  /\bplay (?<music>[a-z0-9][a-z0-9 _'\-.]*)$/i,
  /\bput on (?<music>[a-z0-9][a-z0-9 _'\-.]*)$/i,
]

const artPatterns = [
  // "generate me an image of a fox", "make a picture of a dragon", "generate art of X"
  /\b(?:generate|make|create|render)(?:\s+me)?(?:\s+an?)?\s+(?:image|images|art|artwork|picture|pic|illustration|painting|drawing|photo|portrait)(?:\s+(?:of|for|showing|with))?\s+(?<prompt>.+)$/i,
  // "draw a fox", "paint me a sunset", "sketch a robot" — verb is unambiguous.
  // No article group here so the prompt keeps its own "a"/"an" ("draw a fox").
  /\b(?:draw|paint|sketch)(?:\s+me)?\s+(?<prompt>.+)$/i,
  /\bart prompt (?<prompt>.+)$/i,
]

// Front-end animation control. The spoken word is mapped to a best-effort Kind
// Robots effect id here; the Serendipity view page resolves the authoritative id
// against its own animation catalog, so an unknown word still travels safely.
const animationEffectIds: Record<string, string> = {
  butterfly: 'butterfly-animation',
  butterflies: 'butterfly-animation',
  'butterfly scouts': 'butterfly-animation',
  firefly: 'firefly-effect',
  fireflies: 'firefly-effect',
  aurora: 'aurora-effect',
  stars: 'starfield-effect',
  starfield: 'starfield-effect',
  warp: 'starfield-effect',
  'warp drive': 'starfield-effect',
  constellation: 'constellation-effect',
  'wishing stars': 'wishing-stars',
  orbit: 'orbit-effect',
  rain: 'rain-effect',
  snow: 'snow-effect',
  bubbles: 'fizzy-bubbles',
  'fizzy bubbles': 'fizzy-bubbles',
  hearts: 'floating-hearts',
  'floating hearts': 'floating-hearts',
  ripple: 'ripple-effect',
  fireworks: 'fireworks-effect',
  lightning: 'lightning-effect',
  fire: 'fire-effect',
  glitch: 'glitch-effect',
  kaleidoscope: 'kaleidoscope-effect',
  plasma: 'plasma-effect',
  nyan: 'nyan-trail',
  matrix: 'matrix-rain',
  'matrix rain': 'matrix-rain',
  'pixel rain': 'pixel-rain',
  toasters: 'toaster-effect',
  'flying toasters': 'toaster-effect',
  creatures: 'wandering-creatures',
  aquarium: 'ascii-aquarium',
}

const animationKeywords = ['animation', 'animations', 'effect', 'effects', 'screen fx']

function cleanEffectName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(the|a|an|my|some)\b/g, ' ')
    .replace(/\b(animation|animations|effect|effects|screen fx)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function resolveControl(rawName: string): { effect?: string; effectId?: string } {
  const name = cleanEffectName(rawName)
  if (!name) return {}
  const effect = slugify(name)
  const effectId = animationEffectIds[name]
  const control: { effect?: string; effectId?: string } = {}
  if (effect) control.effect = effect
  if (effectId) control.effectId = effectId
  return control
}

function isKnownAnimation(rawName: string): boolean {
  const name = cleanEffectName(rawName)
  return Boolean(animationEffectIds[name])
}

export type ParsedControl = {
  target: ControlTarget
  action: ControlAction
  effect?: string
  effectId?: string
  theme?: string
}

const themePatterns = [
  /\b(?:set|change|switch|make it|use) (?:the )?theme(?: (?:to |as )?(?<theme>[a-z0-9][a-z0-9 _-]*))?$/i,
  /\b(?:set|change|switch) (?:the theme )?to (?:the )?(?<theme>[a-z0-9][a-z0-9 _-]*) theme$/i,
  /\buse (?:the )?(?<theme>[a-z0-9][a-z0-9 _-]*) theme$/i,
  /\btheme (?<theme>[a-z0-9][a-z0-9 _-]*)$/i,
]

function parseTheme(lowered: string): ParsedControl | undefined {
  if (!lowered.includes('theme')) return undefined
  // Require an actual match against one of the theme-setting phrasings below,
  // not just the bare substring "theme" — otherwise phrases like "play the
  // fireflies theme" wrongly claim the control/theme domain instead of
  // falling through to music/chat/etc.
  let matchedThemePhrasing = false
  for (const pattern of themePatterns) {
    const match = pattern.exec(lowered)
    if (!match) continue
    matchedThemePhrasing = true
    const rawTheme = match.groups?.theme?.trim()
    const theme = slugify(rawTheme)
    if (theme) return { target: 'theme', action: 'set', theme }
  }
  if (!matchedThemePhrasing) return undefined
  // Matched a theme-setting phrasing but could not extract a name — still
  // claim the domain so the router can ask which theme, instead of falling
  // through to chat.
  return { target: 'theme', action: 'set' }
}

// Recognize front-end control phrasing (animations and themes). Returns
// undefined when the text is not clearly about the front-end surface, so other
// domains keep priority.
export function parseControl(text: string): ParsedControl | undefined {
  const lowered = text.toLowerCase().trim()

  const themeControl = parseTheme(lowered)
  if (themeControl) return themeControl

  const mentionsAnimation = animationKeywords.some((word) => lowered.includes(word))

  // "surprise me" / "random animation" — let the front end pick an effect.
  if (/\b(surprise me|random (?:animation|effect|screen fx)|surprise animation)\b/.test(lowered)) {
    return { target: 'animation', action: 'on', effect: 'surprise' }
  }

  // "clear/stop all animations", "turn off all effects"
  if (/\b(clear|reset|stop|turn off|hide)\b.*\b(all )?(animation|animations|effect|effects|screen fx)\b/.test(lowered)) {
    if (/\ball\b/.test(lowered) || /\banimations\b|\beffects\b/.test(lowered)) {
      return { target: 'animation', action: 'clear' }
    }
  }

  const patterns: Array<{ action: ControlAction; regex: RegExp }> = [
    { action: 'on', regex: /\b(?:turn on|show|enable|activate|switch on) (?<name>.+)$/i },
    { action: 'off', regex: /\b(?:turn off|hide|disable|deactivate|switch off|stop) (?<name>.+)$/i },
    { action: 'on', regex: /\bturn (?<name>.+?) on$/i },
    { action: 'off', regex: /\bturn (?<name>.+?) off$/i },
    { action: 'on', regex: /\b(?:set|change|switch) (?:the )?animation to (?<name>.+)$/i },
    { action: 'toggle', regex: /\btoggle (?<name>.+)$/i },
    { action: 'on', regex: /^(?<name>.+?) on$/i },
    { action: 'off', regex: /^(?<name>.+?) off$/i },
  ]

  for (const { action, regex } of patterns) {
    const match = regex.exec(lowered)
    const rawName = match?.groups?.name
    if (!rawName) continue

    // Only claim the control domain when we are confident it is animation talk:
    // either a known effect name, or an explicit animation keyword in the text.
    if (!isKnownAnimation(rawName) && !mentionsAnimation) continue

    const resolved = resolveControl(rawName)
    const control: ParsedControl = { target: 'animation', action }
    if (resolved.effect) control.effect = resolved.effect
    if (resolved.effectId) control.effectId = resolved.effectId
    return control
  }

  return undefined
}

export function slugify(value?: string): string | undefined {
  if (!value) return undefined
  const slug = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return slug || undefined
}

export function stripSerendipityPrefix(rawText: string): string {
  const text = rawText.trim().replace(/\s+/g, ' ')
  const lowered = text.toLowerCase()
  const prefixes = [
    'ask serendipity to ',
    'open serendipity and ',
    'serendipity: ',
    'serendipity, ',
    'serendipity ',
  ]

  for (const prefix of prefixes) {
    if (lowered.startsWith(prefix)) return text.slice(prefix.length).trim()
  }

  if (['serendipity', 'open serendipity'].includes(lowered)) {
    return ''
  }

  return text
}

function getBlockedReason(text: string): string | undefined {
  const lowered = text.toLowerCase()
  if (safeReads.some((phrase) => lowered.includes(phrase))) return undefined
  if (!blockedActions.some((action) => lowered.includes(action))) return undefined
  return 'That needs a safer review path. I can summarize or draft, but I cannot complete that by voice.'
}

function getDomainMatches(text: string): Set<VoiceDomain> {
  const lowered = text.toLowerCase()
  const matches = new Set<VoiceDomain>()

  // Animation control takes priority: it is an explicit, unambiguous command
  // ("turn butterflies on") and should not be diluted by loose keyword matches.
  if (parseControl(text)) return new Set<VoiceDomain>(['control'])

  if (artPatterns.some((pattern) => pattern.test(text)) || ['generate art', 'make art', 'create art', 'image prompt'].some((term) => lowered.includes(term))) {
    matches.add('art')
  }

  if (musicPatterns.some((pattern) => pattern.test(text))) matches.add('music')
  if (dreamPatterns.some((pattern) => pattern.test(text)) || lowered.includes('story') || lowered.includes('dream')) matches.add('dream')
  if (characterPatterns.some((pattern) => pattern.test(text)) || lowered.includes('character')) matches.add('character')
  if (projectPatterns.some((pattern) => pattern.test(text)) || ['project', 'waypoint', 'roadmap', 'task for', 'what is next', "what's next", 'goal of'].some((term) => lowered.includes(term))) matches.add('project')

  if (matches.size === 0 && ['ask ami', 'chat', 'talk to', 'question', 'explain', 'why', 'how do i', 'what is'].some((term) => lowered.includes(term))) {
    matches.add('chat')
  }

  return matches
}

function firstMatch(text: string, patterns: RegExp[]): RegExpExecArray | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) return match
  }
  return undefined
}

function withConfirmation(request: SerendipityVoiceRequest, clarification: string): SerendipityVoiceRequest {
  return { ...request, requiresConfirmation: true, clarification }
}

export function parseSerendipityVoiceRequest(rawText: string): SerendipityVoiceRequest {
  const normalizedText = stripSerendipityPrefix(rawText)

  if (!normalizedText) {
    return {
      rawText,
      normalizedText,
      domain: 'unknown',
      userIntent: '',
      requiresConfirmation: true,
      clarification: 'What would you like Serendipity to do?',
    }
  }

  const blockedReason = getBlockedReason(normalizedText)
  const explicitCharacter = /^ask (?<character>[a-z0-9][a-z0-9_-]{0,99}) (?<intent>.+)$/i.exec(normalizedText)
  const matches = explicitCharacter ? new Set<VoiceDomain>(['character']) : getDomainMatches(normalizedText)

  if (blockedReason) {
    const domain = matches.size === 1 ? [...matches][0] : 'unknown'
    return {
      rawText,
      normalizedText,
      domain: domain ?? 'unknown',
      userIntent: normalizedText,
      requiresConfirmation: true,
      clarification: 'I can draft or summarize that, but I need a safer review path before doing it.',
      blockedReason,
    }
  }

  if (matches.size > 1) {
    return {
      rawText,
      normalizedText,
      domain: 'unknown',
      userIntent: normalizedText,
      requiresConfirmation: true,
      clarification: 'Do you want chat, a character, a dream story, art, music, or project work?',
    }
  }

  const domain = matches.size === 1 ? [...matches][0] : 'unknown'
  const request: SerendipityVoiceRequest = {
    rawText,
    normalizedText,
    domain: domain ?? 'unknown',
    userIntent: normalizedText,
    requiresConfirmation: false,
  }

  if (request.domain === 'project') {
    const match = firstMatch(normalizedText, projectPatterns)
    const projectSlug = slugify(match?.groups?.project)
    if (projectSlug) request.projectSlug = projectSlug
    request.userIntent = match?.groups?.intent?.trim() || normalizedText
    if (!request.projectSlug) return withConfirmation(request, 'Which project should I use?')
  }

  if (request.domain === 'character') {
    const match = explicitCharacter ?? firstMatch(normalizedText, characterPatterns)
    const characterSlug = explicitCharacter?.groups?.character?.toLowerCase() ?? slugify(match?.groups?.character)
    if (characterSlug) request.characterSlug = characterSlug
    request.userIntent = match?.groups?.intent?.trim() || normalizedText
    if (!request.characterSlug) return withConfirmation(request, 'Which character should answer?')
  }

  if (request.domain === 'dream') {
    const match = firstMatch(normalizedText, dreamPatterns)
    const dreamParts = [match?.groups?.genre, match?.groups?.location].filter(Boolean).join(' ')
    const dreamSlug = slugify(match?.groups?.dream || dreamParts)
    if (dreamSlug) request.dreamSlug = dreamSlug
  }

  if (request.domain === 'music') {
    const match = firstMatch(normalizedText, musicPatterns)
    const musicTarget = match?.groups?.music?.trim()
    if (musicTarget) request.musicTarget = musicTarget
    if (!request.musicTarget) return withConfirmation(request, 'What should I play?')
  }

  if (request.domain === 'art') {
    const match = firstMatch(normalizedText, artPatterns)
    const artPrompt = match?.groups?.prompt?.trim()
    if (artPrompt) request.artPrompt = artPrompt
    if (!request.artPrompt) return withConfirmation(request, 'What should the art show?')
  }

  if (request.domain === 'control') {
    const control = parseControl(normalizedText)
    request.controlTarget = control?.target ?? 'animation'

    if (request.controlTarget === 'theme') {
      request.controlAction = 'set'
      if (control?.theme) request.controlTheme = control.theme
      if (!request.controlTheme) {
        return withConfirmation(request, 'Which theme should I switch to? For example, say set theme to synthwave.')
      }
    } else {
      request.controlSurface = 'page'
      if (control?.action) request.controlAction = control.action
      if (control?.effect) request.controlEffect = control.effect
      if (control?.effectId) request.controlEffectId = control.effectId
      if (control?.action !== 'clear' && !request.controlEffect) {
        return withConfirmation(request, 'Which animation should I change? For example, say butterflies on.')
      }
    }
  }

  if (request.domain === 'unknown') {
    return withConfirmation(request, 'Do you want chat, a character, a dream story, art, music, or project work?')
  }

  return request
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rawText = process.argv.slice(2).join(' ')
  console.log(JSON.stringify(parseSerendipityVoiceRequest(rawText), null, 2))
}
