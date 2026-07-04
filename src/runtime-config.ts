export type RuntimeMode = 'local' | 'lambda' | 'relay'

export type RuntimeConfig = {
  mode: RuntimeMode
  enableArt: boolean
  enableMusic: boolean
  kindRobotsBaseUrl: string
  conductorRepo: string
  musicLibraryRoot?: string
}

type RuntimeEnv = Record<string, string | undefined>

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
}

function parseMode(value: string | undefined): RuntimeMode {
  if (value === 'lambda' || value === 'relay') return value
  return 'local'
}

function optionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

export function loadRuntimeConfig(env: RuntimeEnv = process.env): RuntimeConfig {
  const config: RuntimeConfig = {
    mode: parseMode(env.SERENDIPITY_RUNTIME_MODE),
    enableArt: parseBoolean(env.SERENDIPITY_ENABLE_ART, false),
    enableMusic: parseBoolean(env.SERENDIPITY_ENABLE_MUSIC, false),
    kindRobotsBaseUrl: env.SERENDIPITY_KIND_ROBOTS_BASE_URL?.trim() || 'http://localhost:3000',
    conductorRepo: env.SERENDIPITY_CONDUCTOR_REPO?.trim() || 'silasfelinus/conductor',
  }

  const musicLibraryRoot = optionalString(env.SERENDIPITY_MUSIC_LIBRARY_ROOT)
  if (musicLibraryRoot) config.musicLibraryRoot = musicLibraryRoot

  return config
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(loadRuntimeConfig(), null, 2))
}
