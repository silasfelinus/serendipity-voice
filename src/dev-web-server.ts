import './load-env.js' // must be first: populate process.env before config loads
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

import { runVoiceRequest, runAlexaEvent } from './voice-bridge.js'
import { commandsSince, messagesSince, publishMessage, busSnapshot } from './relay-bus.js'
import type { AlexaSkillEvent } from './alexa/skill-event.js'
import { verifyAlexaRequest } from './alexa/verify-request.js'
import { loadRuntimeConfig } from './runtime-config.js'

const runtimeConfig = loadRuntimeConfig()
const port = Number(process.env.PORT || 4173)
const publicDir = join(process.cwd(), 'public')

// Permissive CORS: the Kind Robots dev server (localhost:3000) polls this relay
// from a different origin. This is a local-only prototype seam, never exposed.
const corsHeaders: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8', ...corsHeaders })
  response.end(JSON.stringify(payload, null, 2))
}

function sendText(response: ServerResponse, statusCode: number, text: string): void {
  response.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8', ...corsHeaders })
  response.end(text)
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }

  return Buffer.concat(chunks).toString('utf8')
}

function summarizeAlexaEvent(event: AlexaSkillEvent): {
  requestType: string
  intent?: string
  slots?: Record<string, string | undefined>
} {
  const intent = event.request?.intent
  const slots = intent?.slots
    ? Object.fromEntries(Object.entries(intent.slots).map(([name, slot]) => [name, slot?.value]))
    : undefined

  const summary: {
    requestType: string
    intent?: string
    slots?: Record<string, string | undefined>
  } = {
    requestType: event.request?.type ?? 'unknown',
  }

  if (intent?.name) summary.intent = intent.name
  if (slots && Object.keys(slots).length > 0) summary.slots = slots
  return summary
}

// POST /api/handle — route a typed request (local cockpit) and publish results.
async function handleHandle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST for /api/handle.' })
    return
  }

  const body = await readBody(request)
  const parsed = body ? (JSON.parse(body) as { text?: unknown }) : {}
  const text = typeof parsed.text === 'string' ? parsed.text : ''

  if (!text.trim()) {
    sendJson(response, 400, { error: 'Missing text.' })
    return
  }

  sendJson(response, 200, await runVoiceRequest(text))
}

// POST /api/alexa — the endpoint a real Alexa skill (or Lambda) would call with
// the raw Alexa request JSON. Publishes to the bus and returns the Alexa reply.
async function handleAlexa(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST for /api/alexa.' })
    return
  }

  const body = await readBody(request)

  // Verify the Amazon signature when enabled (required before public exposure).
  // Local curl/simulation tests leave SERENDIPITY_ALEXA_VERIFY_SIGNATURE off.
  if (runtimeConfig.alexaVerifySignature) {
    const headerString = (name: string): string | undefined => {
      const value = request.headers[name]
      return Array.isArray(value) ? value[0] : value
    }
    const verdict = await verifyAlexaRequest(
      body,
      {
        signatureCertChainUrl: headerString('signaturecertchainurl'),
        signature: headerString('signature'),
        signature256: headerString('signature-256'),
      },
      { skillId: runtimeConfig.alexaSkillId },
    )
    if (!verdict.valid) {
      console.warn(`[alexa] rejected request: ${verdict.reason}`)
      sendJson(response, 400, { error: `Alexa signature rejected: ${verdict.reason}` })
      return
    }
  }

  const event = (body ? JSON.parse(body) : { request: { type: 'LaunchRequest' } }) as AlexaSkillEvent
  console.log(`[alexa] request ${JSON.stringify(summarizeAlexaEvent(event))}`)

  const { result, alexa } = await runAlexaEvent(event)
  console.log(
    `[alexa] response adapter=${result.adapter} speech=${JSON.stringify(alexa.response.outputSpeech.text)}`,
  )

  sendJson(response, 200, { ...alexa, result })
}

// GET /api/commands?since=N — front end polls for new front-end commands.
function handleCommands(url: URL, response: ServerResponse): void {
  const since = Number(url.searchParams.get('since') ?? 0)
  sendJson(response, 200, commandsSince(Number.isFinite(since) ? since : 0))
}

// GET /api/messages?since=N — front end polls for the shared message feed.
// POST /api/messages — front end posts an acknowledgement back to the feed.
async function handleMessages(
  request: IncomingMessage,
  url: URL,
  response: ServerResponse,
): Promise<void> {
  if (request.method === 'POST') {
    const body = await readBody(request)
    const parsed = body ? (JSON.parse(body) as { text?: unknown; role?: unknown }) : {}
    const text = typeof parsed.text === 'string' ? parsed.text.trim() : ''

    if (!text) {
      sendJson(response, 400, { error: 'Missing text.' })
      return
    }

    const role = parsed.role === 'system' ? 'system' : 'view'
    sendJson(response, 200, publishMessage(role, text))
    return
  }

  const since = Number(url.searchParams.get('since') ?? 0)
  sendJson(response, 200, messagesSince(Number.isFinite(since) ? since : 0))
}

async function handleStatic(urlPath: string, response: ServerResponse): Promise<void> {
  const requestedPath = urlPath === '/' ? '/index.html' : urlPath
  const safePath = normalize(requestedPath).replace(/^(\.\.(\/|\\|$))+/, '')
  const filePath = join(publicDir, safePath)

  try {
    const file = await readFile(filePath)
    const contentType = contentTypes[extname(filePath)] ?? 'application/octet-stream'
    response.writeHead(200, { 'content-type': contentType, ...corsHeaders })
    response.end(file)
  } catch {
    sendText(response, 404, 'Not found')
  }
}

const server = createServer((request, response) => {
  void (async () => {
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)

      if (request.method === 'OPTIONS') {
        response.writeHead(204, corsHeaders)
        response.end()
        return
      }

      switch (url.pathname) {
        case '/api/handle':
          await handleHandle(request, response)
          return
        case '/api/alexa':
          await handleAlexa(request, response)
          return
        case '/api/commands':
          handleCommands(url, response)
          return
        case '/api/messages':
          await handleMessages(request, url, response)
          return
        case '/api/bus':
          sendJson(response, 200, busSnapshot())
          return
        default:
          await handleStatic(url.pathname, response)
      }
    } catch (error) {
      sendJson(response, 500, {
        error: error instanceof Error ? error.message : 'Unknown server error.',
      })
    }
  })()
})

server.listen(port, () => {
  console.log(`Serendipity voice UI listening at http://localhost:${port}`)
})
