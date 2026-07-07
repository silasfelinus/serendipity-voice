// Home relay agent config.
//
// The relay is the "dumb" worker that closes the art loop: it polls the Kind
// Robots ArtJob queue OUTWARD (no inbound exposure of the home network), renders
// each claimed job on the local Stable Diffusion server, uploads the result, and
// reports completion. All policy (auth, mana, routing, retries) lives in Kind
// Robots; the relay just turns "queued" into "rendered".
//
// It shares the voice runtime's KR base URL + service token so one credential
// serves both. The token must authenticate as an admin/server user on KR
// (BETA_ADMIN_TOKEN / KR_API_TOKEN), which the claim/complete/save endpoints
// require.

export type RelayEngine = 'A1111' | 'COMFY'

export type RelayConfig = {
  kindRobotsBaseUrl: string
  serviceToken: string
  /** Local Stable Diffusion (AUTOMATIC1111 / Forge) base URL. */
  a1111BaseUrl: string
  /** Engines this relay will claim. Defaults to A1111 only (COMFY is a stub). */
  engines: RelayEngine[]
  agentId: string
  pollMs: number
  /** Seconds a single render may take before the relay gives up on a job. */
  renderTimeoutMs: number
  /**
   * KR user id the uploaded ArtImage is attributed to. Must equal the user the
   * service token authenticates as (the beta-admin user), because
   * /api/art/save-generated rejects a mismatched userId. Defaults to 1.
   */
  krUserId: number
  /** Optional A1111 Server name recorded on the upload. */
  artServerName?: string
}

type RelayEnv = Record<string, string | undefined>

function optionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function parseEngines(value: string | undefined): RelayEngine[] {
  const raw = (value || 'A1111')
    .split(',')
    .map((e) => e.trim().toUpperCase())
    .filter((e): e is RelayEngine => e === 'A1111' || e === 'COMFY')
  return raw.length ? raw : ['A1111']
}

function parseIntOr(value: string | undefined, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

export function loadRelayConfig(env: RelayEnv = process.env): RelayConfig {
  const config: RelayConfig = {
    kindRobotsBaseUrl:
      (env.SERENDIPITY_KIND_ROBOTS_BASE_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, ''),
    serviceToken: env.SERENDIPITY_KR_SERVICE_TOKEN?.trim() || '',
    a1111BaseUrl: (env.SERENDIPITY_A1111_URL?.trim() || 'http://127.0.0.1:7860').replace(/\/+$/, ''),
    engines: parseEngines(env.SERENDIPITY_RELAY_ENGINES),
    agentId: env.SERENDIPITY_RELAY_AGENT_ID?.trim() || 'serendipity-relay',
    pollMs: parseIntOr(env.SERENDIPITY_RELAY_POLL_MS, 5000),
    renderTimeoutMs: parseIntOr(env.SERENDIPITY_RELAY_RENDER_TIMEOUT_MS, 180000),
    krUserId: parseIntOr(env.SERENDIPITY_RELAY_USER_ID, 1),
  }

  const artServerName = optionalString(env.SERENDIPITY_ART_SERVER_NAME)
  if (artServerName) config.artServerName = artServerName

  return config
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadRelayConfig()
  // Never print the token.
  console.log(JSON.stringify({ ...config, serviceToken: config.serviceToken ? '(set)' : '(missing)' }, null, 2))
}
