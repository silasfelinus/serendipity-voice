import fs from 'node:fs'
import path from 'node:path'

import { loadRuntimeConfig, type RuntimeConfig } from '../runtime-config.js'
import type { SerendipityVoiceRequest } from '../voice-router.js'
import { makeVoiceResponse, type VoiceResponse } from '../voice-response.js'

const audioExtensions = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wav'])
const maxMatches = 6
const maxFilesScanned = 5000

export type MusicMatch = {
  title: string
  relativePath: string
  extension: string
}

export type MusicResolution =
  | {
      status: 'feature-flag-disabled'
      target: string
    }
  | {
      status: 'missing-library-root'
      target: string
    }
  | {
      status: 'no-match' | 'incomplete'
      target: string
      rootLabel: string
    }
  | {
      status: 'single-match'
      target: string
      rootLabel: string
      match: MusicMatch
      libraryRoot: string
    }
  | {
      status: 'multiple-matches'
      target: string
      rootLabel: string
      matches: MusicMatch[]
    }

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function isAudioFile(filePath: string): boolean {
  return audioExtensions.has(path.extname(filePath).toLowerCase())
}

function toMusicMatch(root: string, filePath: string): MusicMatch {
  const relativePath = path.relative(root, filePath)
  const extension = path.extname(filePath).toLowerCase()
  const title = path.basename(filePath, extension).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return { title, relativePath, extension }
}

function collectMatches(root: string, target: string): { matches: MusicMatch[]; complete: boolean } {
  const normalizedTarget = normalizeSearchText(target)
  const matches: MusicMatch[] = []
  if (!normalizedTarget) return { matches, complete: true }
  const stack = [root]
  let filesScanned = 0
  let complete = true

  while (stack.length > 0 && matches.length < maxMatches && filesScanned < maxFilesScanned) {
    const current = stack.pop()
    if (!current) continue

    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      complete = false
      continue
    }

    for (const entry of entries) {
      filesScanned += 1
      if (filesScanned > maxFilesScanned) { complete = false; break }
      if (entry.isSymbolicLink()) continue
      const entryPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(entryPath)
        continue
      }

      if (!entry.isFile() || !isAudioFile(entryPath)) continue

      const match = toMusicMatch(root, entryPath)
      const haystack = normalizeSearchText(`${match.title} ${match.relativePath}`)
      if (haystack.includes(normalizedTarget)) matches.push(match)
      if (matches.length >= maxMatches || filesScanned >= maxFilesScanned) break
    }
  }

  return { matches, complete: complete && stack.length === 0 && filesScanned < maxFilesScanned && matches.length < maxMatches }
}

function getRootLabel(root: string): string {
  return path.basename(root) || 'configured music library'
}

export function resolveMusicTarget(request: SerendipityVoiceRequest, config: RuntimeConfig = loadRuntimeConfig()): MusicResolution {
  const target = request.musicTarget ?? request.userIntent

  if (!config.enableMusic) {
    return { target, status: 'feature-flag-disabled' }
  }

  if (!config.musicLibraryRoot) {
    return { target, status: 'missing-library-root' }
  }

  let root: string
  try {
    root = fs.realpathSync(config.musicLibraryRoot)
    if (!fs.statSync(root).isDirectory()) return { target, status: 'missing-library-root' }
  } catch {
    return { target, status: 'missing-library-root' }
  }
  const rootLabel = getRootLabel(root)

  const { matches, complete } = collectMatches(root, target)
  const [firstMatch] = matches
  if (!complete && matches.length < 2) return { target, rootLabel, status: 'incomplete' }
  if (!firstMatch) return { target, rootLabel, status: 'no-match' }
  if (matches.length === 1) return { target, rootLabel, status: 'single-match', match: firstMatch, libraryRoot: root }
  return { target, rootLabel, status: 'multiple-matches', matches }
}

export function handleMusicRequest(request: SerendipityVoiceRequest, config: RuntimeConfig = loadRuntimeConfig()): VoiceResponse {
  const resolution = resolveMusicTarget(request, config)

  if (resolution.status === 'feature-flag-disabled') {
    return makeVoiceResponse({
      request,
      adapter: 'music',
      spokenText: `I recognized the music target ${resolution.target}, but local playback is disabled until you turn on the music feature flag.`,
      transcriptText: `Music request\nTarget: ${resolution.target}\nStatus: ${resolution.status}\nNo files were read, changed, or played.`,
      requiresConfirmation: true,
    })
  }

  if (resolution.status === 'missing-library-root') {
    return makeVoiceResponse({
      request,
      adapter: 'music',
      spokenText: 'Music is enabled, but I need a configured local music library root first.',
      transcriptText: `Music request\nTarget: ${resolution.target}\nStatus: ${resolution.status}\nSet SERENDIPITY_MUSIC_LIBRARY_ROOT to an approved local library root.`,
      requiresConfirmation: true,
    })
  }

  if (resolution.status === 'incomplete') {
    return makeVoiceResponse({ request, adapter: 'music', spokenText: 'The library search was incomplete. No unique track can be confirmed.', requiresConfirmation: true })
  }

  if (resolution.status === 'no-match') {
    return makeVoiceResponse({
      request,
      adapter: 'music',
      spokenText: `I could not find ${resolution.target} in the configured ${resolution.rootLabel} library.`,
      transcriptText: `Music request\nTarget: ${resolution.target}\nStatus: ${resolution.status}\nLibrary: ${resolution.rootLabel}`,
      requiresConfirmation: true,
    })
  }

  if (resolution.status === 'multiple-matches') {
    const choices = resolution.matches.map((match) => match.title).join(', ')
    return makeVoiceResponse({
      request,
      adapter: 'music',
      spokenText: `I found more than one match: ${choices}. Which one should I play?`,
      transcriptText: `Music request\nTarget: ${resolution.target}\nStatus: ${resolution.status}\nChoices:\n${resolution.matches.map((match) => `- ${match.title}`).join('\n')}`,
      requiresConfirmation: true,
    })
  }

  if (resolution.status !== 'single-match') throw new Error('Unexpected music resolution')
  return makeVoiceResponse({
    request,
    adapter: 'music',
    spokenText: `I found ${resolution.match.title}. ${['.wav', '.mp3', '.m4a', '.aac', '.flac'].includes(resolution.match.extension) ? 'Ready for playback in the Windows app.' : 'This format is not supported by the Windows player.'}`,
    ...(['.wav', '.mp3', '.m4a', '.aac', '.flac'].includes(resolution.match.extension)
      ? { music: { title: resolution.match.title, relativePath: resolution.match.relativePath, libraryRoot: resolution.libraryRoot } }
      : {}),
    transcriptText: `Music request\nTarget: ${resolution.target}\nStatus: ${resolution.status}\nLibrary: ${resolution.rootLabel}\nTrack: ${resolution.match.title}\nPlanned local path: ${resolution.match.relativePath}\nNo playback process was launched by this adapter. Confirm in the Windows app.`,
    requiresConfirmation: true,
  })
}
