export type RuntimeMode = 'local' | 'relay'

// How the runtime submits a real art request to Kind Robots:
// - 'conductor' (default) → POST /api/conductor/art-request. The documented
//                preferred conductor→KR path (scripts/request_art.py): queues the
//                request into the conductor art YAML for a worker to generate.
// - 'queue'    → POST /api/art/queue (durable ArtJob DB queue; home relay claims).
// - 'generate' → POST /api/art/generate (synchronous A1111). Use only with explicit authorization.
export type ArtSubmitMode = 'conductor' | 'queue' | 'generate'

export type RuntimeConfig = {
  mode: RuntimeMode
  enableArt: boolean
  enableChat: boolean
  enableMusic: boolean
  enableProjectWork: boolean
  kindRobotsBaseUrl: string
  conductorRepo: string
  musicLibraryRoot?: string
  artSubmitMode: ArtSubmitMode
  /** Kind Robots service/beta-admin token, sent as x-admin-token. */
  krServiceToken?: string
  /** Optional A1111 Server name to target (else KR picks the default). */
  artServerName?: string
}

type RuntimeEnv = Record<string, string | undefined>

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
}

function parseMode(value: string | undefined): RuntimeMode {
  if (value === 'relay') return value
  return 'local'
}

function parseArtSubmitMode(value: string | undefined): ArtSubmitMode {
  const mode = value?.trim().toLowerCase()
  if (mode === 'generate' || mode === 'queue') return mode
  return 'conductor'
}

function optionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

export function loadRuntimeConfig(env: RuntimeEnv = process.env): RuntimeConfig {
  const config: RuntimeConfig = {
    mode: parseMode(env.SERENDIPITY_RUNTIME_MODE),
    enableArt: parseBoolean(env.SERENDIPITY_ENABLE_ART, false),
    enableChat: parseBoolean(env.SERENDIPITY_ENABLE_CHAT, false),
    enableMusic: parseBoolean(env.SERENDIPITY_ENABLE_MUSIC, false),
    enableProjectWork: parseBoolean(env.SERENDIPITY_ENABLE_PROJECT_WORK, false),
    kindRobotsBaseUrl: env.SERENDIPITY_KIND_ROBOTS_BASE_URL?.trim() || 'http://localhost:3000',
    conductorRepo: env.SERENDIPITY_CONDUCTOR_REPO?.trim() || 'silasfelinus/conductor',
    artSubmitMode: parseArtSubmitMode(env.SERENDIPITY_ART_SUBMIT_MODE),
  }

  const musicLibraryRoot = optionalString(env.SERENDIPITY_MUSIC_LIBRARY_ROOT)
  if (musicLibraryRoot) config.musicLibraryRoot = musicLibraryRoot

  const krServiceToken = optionalString(env.SERENDIPITY_KR_SERVICE_TOKEN)
  if (krServiceToken) config.krServiceToken = krServiceToken

  const artServerName = optionalString(env.SERENDIPITY_ART_SERVER_NAME)
  if (artServerName) config.artServerName = artServerName

  return config
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Reflect .env when run as the `config` verify command, so operators see the
  // same config the server will load. Dynamic import keeps this module pure for
  // library/test imports (which pass explicit env to loadRuntimeConfig).
  await import('./load-env.js')
  const { krServiceToken, ...safe } = loadRuntimeConfig()
  console.log(JSON.stringify({ ...safe, krServiceTokenConfigured: Boolean(krServiceToken) }, null, 2))
}
