import { createHash, timingSafeEqual, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runVoiceRequest } from './voice-bridge.js'
import { commandsSince, messagesSince, publishMessage, busSnapshot } from './relay-bus.js'
import type { FetchLike } from './art-submit.js'
import type { RuntimeConfig } from './runtime-config.js'
import { ListenerLease, ListenerError } from './listener-lease.js'
import { listPublicCharacters } from './character-catalog.js'
import { readQueuedChatReply } from './chat-submit.js'
import { ConversationReservation, ConversationError, conversationRequestPath } from './conversation-reservation.js'
import type { VoiceResponse } from './voice-response.js'
import type { SessionVerifier } from './kr-session.js'

const MAX_BODY = 16 * 1024
const WINDOW_MS = 5 * 60_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hash = (s: string) => createHash('sha256').update(s).digest()
class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
    throw new HttpError(415, 'Expected application/json')
  }
  if (Number(req.headers['content-length']) > MAX_BODY) throw new HttpError(413, 'Body too large')
  const chunks: Buffer[] = []
  let size = 0
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part)
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'Body too large')
    chunks.push(chunk)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error()
    return parsed as Record<string, unknown>
  } catch { throw new HttpError(400, 'Invalid JSON object') }
}
function send(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}
function cursor(url: URL): number {
  const n = Number(url.searchParams.get('since') ?? '0')
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(400, 'Invalid cursor')
  return n
}

type Options = {
  token: string; origins?: string[]; config: RuntimeConfig; fetchImpl?: FetchLike; conversationPath?: string
  /** Optional: also accept a signed-in Kind Robots admin session as the bearer. */
  verifySession?: SessionVerifier
}
type Receipt = {
  fingerprint: string; expires: number; result: Promise<unknown>; origin: string | undefined
  followup?: Promise<VoiceResponse>; nextRead?: number; terminal?: VoiceResponse
}

export function createLocalServer(options: Options) {
  const tokenEnabled = options.token.length >= 32 && options.token !== options.config.krServiceToken
  const enabled = tokenEnabled || Boolean(options.verifySession)
  const digest = hash(options.token)
  const bootId = randomUUID()
  const listener = new ListenerLease()
  const conversation = new ConversationReservation(options.conversationPath ?? conversationRequestPath(), options.config.textModel ?? 'qwen3:4b')
  const receipts = new Map<string, Receipt>()
  const allowed = new Set(options.origins ?? [])
  // Only explicitly enabled local TextJobs may generate a response. Art stays
  // draft-only; private Todo confirmation stays on the signed-in account path.
  const config = { ...options.config, enableArt: false,
    enableChat: options.config.enableChat && Boolean(options.config.krServiceToken) }

  async function once(data: Record<string, unknown>, fingerprint: string, run: () => Promise<unknown>, origin?: string) {
    const id = data.requestId
    const created = data.createdAt
    const now = Date.now()
    if (typeof id !== 'string' || !UUID.test(id) || typeof created !== 'number' ||
        !Number.isSafeInteger(created) || Math.abs(now - created) >= WINDOW_MS) {
      throw new HttpError(400, 'Invalid or expired request ID/timestamp')
    }
    const key = id.toLowerCase()
    for (const [k, value] of receipts) if (value.expires <= now) receipts.delete(k)
    const prior = receipts.get(key)
    if (prior) {
      if (prior.fingerprint !== fingerprint || prior.origin !== origin) throw new HttpError(409, 'Request ID already used')
      return prior.result
    }
    if (receipts.size >= 512) throw new HttpError(429, 'Request capacity reached')
    const result = Promise.resolve().then(run)
    receipts.set(key, { fingerprint, expires: created + WINDOW_MS, result, origin })
    return result
  }

  async function followReply(id: string, origin: string): Promise<VoiceResponse> {
    const receipt = receipts.get(id.toLowerCase())
    if (!receipt || receipt.expires <= Date.now() || receipt.origin !== origin)
      throw new HttpError(404, 'Reply receipt expired or not found')
    const initial = await receipt.result as VoiceResponse
    if (!initial.textJob || initial.textJob.state !== 'queued')
      throw new HttpError(404, 'No queued reply for this request')
    if (receipt.terminal) return receipt.terminal
    if (receipt.followup && Date.now() < (receipt.nextRead ?? 0)) return receipt.followup
    // Coalesce concurrent polls and enforce a one-second per-receipt interval.
    receipt.nextRead = Number.POSITIVE_INFINITY
    receipt.followup = (async () => {
      const reply = await readQueuedChatReply(config, initial.textJob!.id, options.fetchImpl)
      const updated: VoiceResponse = {
        ...initial, spokenText: reply.message, transcriptText: reply.message,
        textJob: { id: initial.textJob!.id, state: reply.state ?? 'failed' },
      }
      if (updated.textJob?.state !== 'queued') receipt.terminal = updated
      return updated
    })().finally(() => { receipt.nextRead = Date.now() + 1000 })
    return receipt.followup
  }

  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (req, res) => {
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    void (async () => {
      const port = req.socket.localPort
      const hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port])
      const host = req.headers.host ?? ''
      if (!hosts.has(host) || req.socket.remoteAddress !== '127.0.0.1') throw new HttpError(403, 'Local host required')
      const origin = req.headers.origin
      if (origin) {
        if (origin !== 'http://' + host && !allowed.has(origin)) throw new HttpError(403, 'Origin not allowed')
        res.setHeader('access-control-allow-origin', origin)
        res.setHeader('vary', 'Origin')
        res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
        res.setHeader('access-control-allow-headers', 'authorization, content-type')
        if (req.headers['access-control-request-private-network'] === 'true')
          res.setHeader('access-control-allow-private-network', 'true')
      }
      const url = new URL(req.url ?? '/', 'http://' + host)
      if (url.origin !== 'http://' + host) throw new HttpError(400, 'Invalid request target')
      const path = url.pathname
      const methods: Record<string, string> = {
        '/api/handle': 'POST', '/api/commands': 'GET', '/api/messages': 'GET, POST',
        '/api/bus': 'GET', '/api/health': 'GET', '/api/characters': 'GET',
        '/api/conversation': 'GET, POST',
        '/api/listening': 'GET', '/api/listening/acquire': 'POST',
        '/api/listening/renew': 'POST', '/api/listening/release': 'POST',
        '/api/listening/command': 'POST',
        '/api/playback/acquire': 'POST', '/api/playback/release': 'POST',
      }
      const replyId = path.startsWith('/api/replies/') ? path.slice('/api/replies/'.length) : ''
      if (path.startsWith('/api/')) {
        const method = UUID.test(replyId) ? 'GET' : Object.hasOwn(methods, path) ? methods[path] : undefined
        if (!method) throw new HttpError(404, 'Not found')
        if (req.method === 'OPTIONS' && origin) { res.writeHead(204); res.end(); return }
        if (!method.split(', ').includes(req.method ?? '')) {
          res.setHeader('allow', method)
          throw new HttpError(405, 'Method not allowed')
        }
        if (!enabled) throw new HttpError(503, 'Local authentication is not configured')
        const auth = req.headers.authorization ?? ''
        const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : ''
        const localKey = tokenEnabled && !!bearer && timingSafeEqual(hash(bearer), digest)
        // The KR session path is for the approved browser page only: a request
        // from an unlisted origin was already refused above.
        if (!localKey && !(bearer && options.verifySession && await options.verifySession(bearer)))
          throw new HttpError(401, 'Authentication required')
        if (UUID.test(replyId)) return send(res, 200, await followReply(replyId, origin ?? 'http://' + host))
        if (path === '/api/health') return send(res, 200, { protocolVersion: 1, bootId, characterQuestionRouting: true, mode: config.enableChat ? 'local-text' : 'draft-only' })
        if (path === '/api/characters') {
          if (!config.enableChat) throw new HttpError(503, 'Local chat is disabled')
          try { return send(res, 200, { characters: await listPublicCharacters(config, options.fetchImpl) }) }
          catch { throw new HttpError(502, 'Character catalog unavailable') }
        }
        if (path === '/api/conversation') {
          if (!config.enableChat) throw new HttpError(503, 'Local chat is disabled')
          if (req.method === 'GET') return send(res, 200, conversation.status())
          return send(res, 200, conversation.update(await body(req), origin ?? 'http://' + host))
        }
        if (path === '/api/listening') return send(res, 200, { ...listener.status(), bootId })
        if (path === '/api/bus') return send(res, 200, { ...busSnapshot(), bootId })
        if (path === '/api/commands') return send(res, 200, { ...commandsSince(cursor(url)), bootId })
        if (path === '/api/messages' && req.method === 'GET') return send(res, 200, { ...messagesSince(cursor(url)), bootId })
        const data = await body(req)
        if (path === '/api/playback/acquire') return send(res, 200, listener.acquirePlayback(data))
        if (path === '/api/playback/release') return send(res, 200, listener.releasePlayback(data))
        if (path === '/api/listening/acquire') return send(res, 200, { ...listener.acquire(data), bootId })
        if (path === '/api/listening/renew') return send(res, 200, { ...listener.renew(data), bootId })
        if (path === '/api/listening/release') return send(res, 200, { ...listener.release(data), bootId })
        if (path === '/api/listening/command') {
          listener.assertOwner({ clientId: data.clientId, source: data.source, leaseId: data.leaseId })
        }
        if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 2000) throw new HttpError(400, 'Missing or oversized text')
        const text = data.text.trim()
        if (path === '/api/handle' || path === '/api/listening/command') {
          if (!/^serendipity\s*:\s*\S/i.test(text)) throw new HttpError(400, 'Use Serendipity: task')
          const normalized = text.replace(/^serendipity\s*:\s*/i, 'Serendipity: ')
          return send(res, 200, await once(data, JSON.stringify([path, text, data.createdAt, data.leaseId]), () => {
            if (path === '/api/listening/command') listener.assertOwner({ clientId: data.clientId, source: data.source, leaseId: data.leaseId })
            return runVoiceRequest(normalized, new Date(), config, options.fetchImpl)
          }, origin ?? 'http://' + host))
        }
        return send(res, 200, await once(data, JSON.stringify([path, text, data.createdAt]), async () => publishMessage('view', text)))
      }
      if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed')
      const assets: Record<string, [string, string]> = {
        '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'],
        '/app.js': ['app.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'],
      }
      const asset = Object.hasOwn(assets, path) ? assets[path] : undefined
      if (!asset) throw new HttpError(404, 'Not found')
      const file = await readFile(join(process.cwd(), 'public', asset[0]))
      res.writeHead(200, { 'content-type': asset[1] + '; charset=utf-8' })
      res.end(file)
    })().catch((error: unknown) => {
      if (res.headersSent || res.destroyed) return
      const status = error instanceof HttpError || error instanceof ListenerError || error instanceof ConversationError ? error.status : 500
      if (status === 413) res.setHeader('connection', 'close')
      send(res, status, { error: error instanceof HttpError || error instanceof ListenerError || error instanceof ConversationError ? error.message : 'Request failed' })
    })
  })
}
