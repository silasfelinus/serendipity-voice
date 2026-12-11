import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'

export type ListenerSource = 'browser' | 'windows'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const LISTENER_TTL_MS = 15_000
type Holder = { clientId: string; source: ListenerSource; leaseId: string; expiresAt: number }
export class ListenerError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export class ListenerLease {
  private holder: Holder | null = null
  constructor(private readonly now: () => number = () => performance.now()) {}

  private current() {
    if (this.holder && this.holder.expiresAt <= this.now()) this.holder = null
    return this.holder
  }

  status() {
    const holder = this.current()
    return { source: holder?.source ?? null, remainingMs: holder ? Math.max(0, Math.floor(holder.expiresAt - this.now())) : 0 }
  }

  private credentials(data: Record<string, unknown>, withLease: boolean): { clientId: string; source: ListenerSource; leaseId: unknown } {
    const { clientId, source, leaseId } = data
    if (typeof clientId !== 'string' || !UUID.test(clientId) ||
      (source !== 'browser' && source !== 'windows') ||
      (withLease && (typeof leaseId !== 'string' || !UUID.test(leaseId))) ||
      Object.keys(data).some(key => !['clientId', 'source', ...(withLease ? ['leaseId'] : [])].includes(key)))
      throw new ListenerError(400, 'Invalid listener identity')
    return { clientId: clientId.toLowerCase(), source, leaseId }
  }

  acquire(data: Record<string, unknown>) {
    const client = this.credentials(data, false)
    const holder = this.current()
    if (holder) {
      // Retrying acquire must not silently extend an existing lease.
      if (holder.clientId !== client.clientId || holder.source !== client.source)
        throw new ListenerError(409, 'Another microphone is listening')
      return { leaseId: holder.leaseId, source: holder.source, remainingMs: this.status().remainingMs }
    }
    const granted: Holder = { clientId: client.clientId, source: client.source, leaseId: randomUUID(), expiresAt: this.now() + LISTENER_TTL_MS }
    this.holder = granted
    return { leaseId: granted.leaseId, source: granted.source, remainingMs: LISTENER_TTL_MS }
  }

  assertOwner(data: Record<string, unknown>) {
    const client = this.credentials(data, true)
    const holder = this.current()
    if (!holder || holder.clientId !== client.clientId || holder.source !== client.source || holder.leaseId !== client.leaseId)
      throw new ListenerError(409, 'Microphone lease lost; pause listening')
    return holder
  }

  renew(data: Record<string, unknown>) {
    const holder = this.assertOwner(data)
    holder.expiresAt = this.now() + LISTENER_TTL_MS
    return { leaseId: holder.leaseId, source: holder.source, remainingMs: LISTENER_TTL_MS }
  }

  release(data: Record<string, unknown>) {
    this.credentials(data, true)
    if (!this.current()) return { released: true }
    this.assertOwner(data)
    this.holder = null
    return { released: true }
  }
}
