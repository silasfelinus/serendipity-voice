// In-memory relay bus.
//
// The bus is the seam between the voice runtime and any connected Serendipity
// view page. The runtime publishes commands and messages; the front end polls
// for anything newer than a cursor it holds. Keeping the bus in memory is the
// right shape for a local-first prototype: no database, no external service, and
// it resets cleanly when the dev server restarts.
//
// A real deployment would swap this module for a small shared store (for
// example a Redis list or a durable queue) without changing the endpoint shape.

import type { SerendipityCommand } from './commands.js'

export type BusCommand = SerendipityCommand & {
  id: number
  at: string
}

export type BusMessageRole = 'voice' | 'view' | 'system'

export type BusMessage = {
  id: number
  role: BusMessageRole
  text: string
  at: string
}

const MAX_ITEMS = 200

const commands: BusCommand[] = []
const messages: BusMessage[] = []

let commandSeq = 0
let messageSeq = 0

function trim<T>(items: T[]): void {
  if (items.length > MAX_ITEMS) items.splice(0, items.length - MAX_ITEMS)
}

export function publishCommand(command: SerendipityCommand, now: Date = new Date()): BusCommand {
  const entry: BusCommand = { ...command, id: ++commandSeq, at: now.toISOString() }
  commands.push(entry)
  trim(commands)
  return entry
}

export function publishMessage(
  role: BusMessageRole,
  text: string,
  now: Date = new Date(),
): BusMessage {
  const entry: BusMessage = { id: ++messageSeq, role, text, at: now.toISOString() }
  messages.push(entry)
  trim(messages)
  return entry
}

export function commandsSince(cursor = 0): { commands: BusCommand[]; cursor: number } {
  const fresh = commands.filter((command) => command.id > cursor)
  return { commands: fresh, cursor: commandSeq }
}

export function messagesSince(cursor = 0): { messages: BusMessage[]; cursor: number } {
  const fresh = messages.filter((message) => message.id > cursor)
  return { messages: fresh, cursor: messageSeq }
}

export function busSnapshot(): {
  commandCursor: number
  messageCursor: number
  commands: BusCommand[]
  messages: BusMessage[]
} {
  return {
    commandCursor: commandSeq,
    messageCursor: messageSeq,
    commands: [...commands],
    messages: [...messages],
  }
}

// Test-only helper so suites can start from a known-empty bus.
export function resetBus(): void {
  commands.length = 0
  messages.length = 0
  commandSeq = 0
  messageSeq = 0
}
