export type RuntimeMode = 'local' | 'lambda' | 'relay'

// How the runtime submits a real art request to Kind Robots:
// - 'conductor' (default) → POST /api/conductor/art-request. The documented
//                preferred conductor→KR path (scripts/request_art.py): queues the
//                request into the conductor art YAML for a worker to generate.
// - 'queue'    → POST /api/art/queue (durable ArtJob DB queue; home relay claims).
// - 'generate' → POST /api/art/generate (synchronous A1111). Can exceed Alexa's
//                ~8s timeout; use only when KR + the SD server are fast/local.
export type ArtSubmitMode = 'conductor' | 'queue' | 'generate'

/** Links one Alexa voice profile (personId) to a Kind Robots user. */
export type PersonMapping = {
  userId: number
  name?: string
}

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
  /** Verify the Amazon signature on POST /api/alexa (enable before public exposure). */
  alexaVerifySignature: boolean
  /** Skill applicationId to require on Alexa requests (when verifying). */
  alexaSkillId?: string
  /**
   * Maps an Alexa voice-profile personId → a Kind Robots user, so different
   * household members' requests are attributed to their own KR user. Populated
   * from SERENDIPITY_PERSON_MAP (JSON). Empty by default.
   */
  personMap: Record<string, PersonMapping>
  /** Kind Robots user to attribute requests to when no voice profile matches. */
  defaultKrUserId?: number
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

function parseArtSubmitMode(value: string | undefined): ArtSubmitMode {
  const mode = value?.trim().toLowerCase()
  if (mode === 'generate' || mode === 'queue') return mode
  return 'conductor'
}

function optionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function optionalNumber(value: string | undefined): number | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : undefined
}

// Parse SERENDIPITY_PERSON_MAP. Accepts either shorthand
//   {"amzn1.ask.person.ABC": 5}                       (personId → userId)
// or full form
//   {"amzn1.ask.person.ABC": {"userId": 5, "name": "Silas"}}
// Malformed JSON or entries are skipped rather than throwing — a bad map should
// degrade to "no personalization", never crash the runtime.
function parsePersonMap(value: string | undefined): Record<string, PersonMapping> {
  const raw = value?.trim()
  if (!raw) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object') return {}

  const out: Record<string, PersonMapping> = {}
  for (const [personId, entry] of Object.entries(parsed as Record<string, unknown>)) {
    if (!personId.trim()) continue
    if (typeof entry === 'number' && Number.isFinite(entry)) {
      out[personId] = { userId: entry }
      continue
    }
    if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>
      const userId = typeof rec.userId === 'number' ? rec.userId : Number(rec.userId)
      if (!Number.isFinite(userId)) continue
      const mapping: PersonMapping = { userId }
      if (typeof rec.name === 'string' && rec.name.trim()) mapping.name = rec.name.trim()
      out[personId] = mapping
    }
  }
  return out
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
    alexaVerifySignature: parseBoolean(env.SERENDIPITY_ALEXA_VERIFY_SIGNATURE, false),
    personMap: parsePersonMap(env.SERENDIPITY_PERSON_MAP),
  }

  const defaultKrUserId = optionalNumber(env.SERENDIPITY_DEFAULT_KR_USER_ID)
  if (defaultKrUserId !== undefined) config.defaultKrUserId = defaultKrUserId

  const alexaSkillId = optionalString(env.SERENDIPITY_ALEXA_SKILL_ID)
  if (alexaSkillId) config.alexaSkillId = alexaSkillId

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
  console.log(JSON.stringify(loadRuntimeConfig(), null, 2))
}
