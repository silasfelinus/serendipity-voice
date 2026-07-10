import './load-env.js'

import { spawn } from 'node:child_process'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const targetUrl = process.env.SERENDIPITY_TUNNEL_TARGET?.trim() || 'http://127.0.0.1:4173'
const runtimeDir = resolve(process.env.SERENDIPITY_RUNTIME_DIR?.trim() || '.runtime')
const cloudflaredBin = process.env.CLOUDFLARED_BIN?.trim() || 'cloudflared'
const publicUrlPattern = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/gi

const publicUrlTextPath = join(runtimeDir, 'public-url.txt')
const publicUrlJsonPath = join(runtimeDir, 'public-url.json')

let scanBuffer = ''
let lastPublicUrl = ''

async function writeAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.${process.pid}.tmp`
  await writeFile(temporaryPath, content, 'utf8')
  await rename(temporaryPath, path)
}

async function persistPublicUrl(publicUrl: string): Promise<void> {
  const assignedAt = new Date().toISOString()
  const alexaEndpoint = `${publicUrl}/api/alexa`

  await Promise.all([
    writeAtomic(publicUrlTextPath, `${alexaEndpoint}\n`),
    writeAtomic(
      publicUrlJsonPath,
      `${JSON.stringify({ publicUrl, alexaEndpoint, targetUrl, assignedAt }, null, 2)}\n`,
    ),
  ])

  console.log(`\nSerendipity public URL saved to ${publicUrlTextPath}`)
  console.log(`Alexa endpoint: ${alexaEndpoint}\n`)
}

function scanForPublicUrl(text: string): void {
  scanBuffer = `${scanBuffer}${text}`.slice(-8192)

  for (const match of scanBuffer.matchAll(publicUrlPattern)) {
    const publicUrl = match[0]

    if (publicUrl === lastPublicUrl) {
      continue
    }

    lastPublicUrl = publicUrl
    void persistPublicUrl(publicUrl).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`Could not save the Serendipity public URL: ${message}`)
    })
  }
}

console.log(`Starting Cloudflare quick tunnel for ${targetUrl}`)
console.log(`The assigned Alexa endpoint will be written to ${publicUrlTextPath}`)

const tunnel = spawn(cloudflaredBin, ['tunnel', '--url', targetUrl, '--no-autoupdate'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
})

tunnel.stdout.on('data', (chunk: Buffer) => {
  const text = chunk.toString('utf8')
  process.stdout.write(text)
  scanForPublicUrl(text)
})

tunnel.stderr.on('data', (chunk: Buffer) => {
  const text = chunk.toString('utf8')
  process.stderr.write(text)
  scanForPublicUrl(text)
})

tunnel.on('error', (error: Error) => {
  console.error(`Could not start ${cloudflaredBin}: ${error.message}`)
  process.exitCode = 1
})

tunnel.on('exit', (code, signal) => {
  if (signal) {
    console.log(`Cloudflare tunnel stopped by ${signal}`)
    return
  }

  if (code !== 0) {
    console.error(`Cloudflare tunnel exited with code ${code ?? 'unknown'}`)
    process.exitCode = code ?? 1
  }
})

function stopTunnel(signal: NodeJS.Signals): void {
  if (!tunnel.killed) {
    tunnel.kill(signal)
  }
}

process.once('SIGINT', () => stopTunnel('SIGINT'))
process.once('SIGTERM', () => stopTunnel('SIGTERM'))
