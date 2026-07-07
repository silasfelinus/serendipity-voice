// Voice identity: turn an Alexa voice-profile personId into a Kind Robots user.
//
// Alexa personalization: when a household member with a configured voice profile
// speaks, the request carries a stable `context.System.person.personId`. We map
// that to a Kind Robots user (via SERENDIPITY_PERSON_MAP) so each person's
// requests are attributed to their own KR account. Unknown / profile-less voices
// fall back to the configured default user (if any) and are flagged so the
// operator can add them to the map.

import type { RuntimeConfig } from './runtime-config.js'

export type VoiceIdentity = {
  /** The Alexa voice-profile id, when the request carried one. */
  personId?: string
  /** The resolved Kind Robots user id, when known (mapped or default). */
  userId?: number
  /** The friendly name from the map, when known. */
  name?: string
  /** True only when personId matched an entry in SERENDIPITY_PERSON_MAP. */
  known: boolean
}

export function resolvePersonIdentity(config: RuntimeConfig, personId?: string): VoiceIdentity {
  const trimmed = personId?.trim()

  if (trimmed) {
    const mapping = config.personMap[trimmed]
    if (mapping) {
      const identity: VoiceIdentity = { personId: trimmed, userId: mapping.userId, known: true }
      if (mapping.name) identity.name = mapping.name
      return identity
    }
  }

  // Unknown voice (or no profile): fall back to the default user if configured.
  const identity: VoiceIdentity = { known: false }
  if (trimmed) identity.personId = trimmed
  if (config.defaultKrUserId !== undefined) identity.userId = config.defaultKrUserId
  return identity
}
