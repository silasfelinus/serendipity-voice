import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

import { handleVoiceRequest } from './handle-voice-request.js'

const port = Number(process.env.PORT || 4173)
const publicDir = join(process.cwd(), 'public')

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload, null, 2))
}

function sendText(response: ServerResponse, statusCode: number, text: string): void {
  response.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' })
  response.end(text)
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }

  return Buffer.concat(chunks).toString('utf8')
}

async function handleApi(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST for /api/handle.' })
    return
  }

  const body = await readBody(request)
  const parsed = body ? JSON.parse(body) as { text?: unknown } : {}
  const text = typeof parsed.text === 'string' ? parsed.text : ''

  if (!text.trim()) {
    sendJson(response, 400, { error: 'Missing text.' })
    return
  }

  sendJson(response, 200, handleVoiceRequest(text))
}

async function handleStatic(urlPath: string, response: ServerResponse): Promise<void> {
  const requestedPath = urlPath === '/' ? '/index.html' : urlPath
  const safePath = normalize(requestedPath).replace(/^(\.\.(\/|\\|$))+/, '')
  const filePath = join(publicDir, safePath)

  try {
    const file = await readFile(filePath)
    const contentType = contentTypes[extname(filePath)] ?? 'application/octet-stream'
    response.writeHead(200, { 'content-type': contentType })
    response.end(file)
  } catch {
    sendText(response, 404, 'Not found')
  }
}

const server = createServer((request, response) => {
  void (async () => {
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)

      if (url.pathname === '/api/handle') {
        await handleApi(request, response)
        return
      }

      await handleStatic(url.pathname, response)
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
