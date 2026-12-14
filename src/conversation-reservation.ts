import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const CONVERSATION_TTL_MS = 30_000

export class ConversationError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export function conversationRequestPath() {
  return process.env.KR_CONVERSATION_REQUEST_FILE?.trim() || join(homedir(), '.kind-robots', 'conversation-request.json')
}

// This is only a request to the shared GPU scheduler, never an engine lock.
// The file contains no credential, prompt, origin or client identifier.
export class ConversationReservation {
  private owner: { clientId: string; origin: string; expiresAtMs: number } | null = null
  constructor(private readonly path: string, private readonly model: string,
    private readonly now: () => number = Date.now) {}

  status() {
    if (this.owner && this.owner.expiresAtMs <= this.now()) this.owner = null
    return { requested: this.owner !== null, model: this.model,
      remainingMs: this.owner ? Math.max(0, this.owner.expiresAtMs - this.now()) : 0 }
  }

  private write(expiresAtMs: number) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(this.model))
      throw new ConversationError(503, 'Configured text model is invalid')
    const temporary = this.path + '.' + randomUUID() + '.tmp'
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      writeFileSync(temporary, JSON.stringify({ version: 1, model: this.model, expiresAtMs }), { mode: 0o600, flag: 'wx' })
      renameSync(temporary, this.path)
    } catch {
      throw new ConversationError(503, 'Local conversation reservation unavailable')
    } finally { try { rmSync(temporary, { force: true }) } catch {} }
  }

  update(data: Record<string, unknown>, origin: string) {
    const { clientId, action } = data
    if (typeof clientId !== 'string' || !UUID.test(clientId) ||
        typeof action !== 'string' || !['acquire', 'renew', 'release'].includes(action) ||
        Object.keys(data).some(key => key !== 'clientId' && key !== 'action'))
      throw new ConversationError(400, 'Invalid conversation reservation request')
    this.status()
    const id = clientId.toLowerCase()
    const own = this.owner?.clientId === id && this.owner.origin === origin
    if (this.owner && !own) throw new ConversationError(409, 'Another conversation session is active')
    if (action === 'release') {
      if (own) {
        this.write(0)
        this.owner = null
      }
      return this.status()
    }
    if (action === 'renew' && !own) throw new ConversationError(409, 'Reservation expired; enable dedicated mode again')
    const expiresAtMs = this.now() + CONVERSATION_TTL_MS
    this.write(expiresAtMs)
    this.owner = { clientId: id, origin, expiresAtMs }
    return this.status()
  }
}
