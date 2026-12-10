// Only a trusted server-side session can assert a KR account identity.
export type VoiceIdentity = {
  userId?: number
  name?: string
  known: boolean
}
