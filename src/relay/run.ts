// Entrypoint for the home relay agent (npm run relay). Runs forever, claiming
// and rendering ArtJobs on the local Stable Diffusion server. Keep it under a
// supervisor (pm2 — see ecosystem.config.cjs) so it survives crashes/reboots.

import { loadRelayConfig } from './config.js'
import { runForever, type FetchLike } from './relay-agent.js'

const config = loadRelayConfig()

if (!config.serviceToken) {
  console.error('SERENDIPITY_KR_SERVICE_TOKEN is required to run the relay.')
  process.exit(1)
}

await runForever(config, globalThis.fetch as unknown as FetchLike)
