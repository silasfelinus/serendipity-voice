import type { SerendipityVoiceRequest, VoiceDomain } from '../voice-router.js'
import type { VoiceResponse } from '../voice-response.js'
import type { RuntimeConfig } from '../runtime-config.js'

export type AdapterContext = {
  config: RuntimeConfig
  now: Date
}

export type VoiceAdapter = {
  domain: VoiceDomain
  handle: (request: SerendipityVoiceRequest, context: AdapterContext) => VoiceResponse | Promise<VoiceResponse>
}

export function createLocalAdapterContext(config: RuntimeConfig, now = new Date()): AdapterContext {
  return { config, now }
}
