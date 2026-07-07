// Home relay agent: claim → render → upload → complete.
//
// processOnce() runs a single cycle and is fully injectable (fetch is passed in)
// so it can be unit-tested without a network. runForever() is the thin loop.

import type { RelayConfig } from './config.js'

export type FetchLike = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body?: string
    signal?: AbortSignal
  },
) => Promise<{
  ok: boolean
  status: number
  json: () => Promise<unknown>
}>

export type ArtJob = {
  id: number
  engine: string
  payload: Record<string, unknown>
  userId?: number | undefined
}

export type CycleResult =
  | { outcome: 'idle' }
  | { outcome: 'done'; jobId: number; artImageId: number }
  | { outcome: 'failed'; jobId: number; error: string }
  | { outcome: 'error'; error: string }

function authHeaders(token: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'X-KR-API-Token': token,
    'x-admin-token': token,
    'x-api-key': token,
    authorization: `Bearer ${token}`,
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

// Map a KR ArtJob payload to the A1111 /sdapi/v1/txt2img body.
export function toA1111Body(payload: Record<string, unknown>): Record<string, unknown> {
  return {
    prompt: str(payload.promptString),
    negative_prompt: str(payload.negativePrompt),
    steps: num(payload.steps) ?? 20,
    cfg_scale: num(payload.cfg) ?? 7,
    width: num(payload.width) ?? 512,
    height: num(payload.height) ?? 512,
    sampler_index: str(payload.sampler, 'Euler a'),
    seed: num(payload.seed) ?? -1,
  }
}

export async function claimJob(
  config: RelayConfig,
  fetchImpl: FetchLike,
): Promise<ArtJob | null> {
  const res = await fetchImpl(`${config.kindRobotsBaseUrl}/api/art/queue/claim`, {
    method: 'POST',
    headers: authHeaders(config.serviceToken),
    body: JSON.stringify({ agentId: config.agentId, engines: config.engines }),
  })
  const data = asRecord(await res.json().catch(() => undefined))
  if (!res.ok || !data?.success) {
    throw new Error(`claim failed (${res.status}): ${str(data?.message, 'unknown')}`)
  }
  const job = asRecord(asRecord(data.data)?.job)
  if (!job || num(job.id) === undefined) return null
  return {
    id: num(job.id) as number,
    engine: str(job.engine, 'A1111'),
    payload: asRecord(job.payload) ?? {},
    ...(num(job.userId) !== undefined ? { userId: num(job.userId) } : {}),
  }
}

export async function renderA1111(
  config: RelayConfig,
  payload: Record<string, unknown>,
  fetchImpl: FetchLike,
): Promise<string> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
  const timer = controller ? setTimeout(() => controller.abort(), config.renderTimeoutMs) : undefined
  try {
    const res = await fetchImpl(`${config.a1111BaseUrl}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(toA1111Body(payload)),
      ...(controller ? { signal: controller.signal } : {}),
    })
    const data = asRecord(await res.json().catch(() => undefined))
    if (!res.ok) throw new Error(`A1111 render failed (${res.status})`)
    const images = data?.images
    const first = Array.isArray(images) ? images[0] : undefined
    if (typeof first !== 'string' || !first) throw new Error('A1111 returned no image')
    // A1111 sometimes prefixes a data URI; strip it to raw base64.
    return first.includes(',') ? first.slice(first.indexOf(',') + 1) : first
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function uploadImage(
  config: RelayConfig,
  job: ArtJob,
  imageBase64: string,
  fetchImpl: FetchLike,
): Promise<number> {
  const body: Record<string, unknown> = {
    imageBase64,
    promptString: str(job.payload.promptString),
    userId: config.krUserId,
  }
  const collection = job.payload.collection
  if (typeof collection === 'string' && collection) body.collection = collection
  if (config.artServerName) body.serverName = config.artServerName

  const res = await fetchImpl(`${config.kindRobotsBaseUrl}/api/art/save-generated`, {
    method: 'POST',
    headers: authHeaders(config.serviceToken),
    body: JSON.stringify(body),
  })
  const data = asRecord(await res.json().catch(() => undefined))
  if (!res.ok || !data?.success) {
    throw new Error(`upload failed (${res.status}): ${str(data?.message, 'unknown')}`)
  }
  const inner = asRecord(data.data)
  const artImageId = num(inner?.id) ?? num(asRecord(inner?.artImage)?.id) ?? num(data.id)
  if (artImageId === undefined) throw new Error('upload returned no ArtImage id')
  return artImageId
}

export async function completeJob(
  config: RelayConfig,
  jobId: number,
  result: { success: true; artImageId: number } | { success: false; error: string },
  fetchImpl: FetchLike,
): Promise<void> {
  const res = await fetchImpl(`${config.kindRobotsBaseUrl}/api/art/queue/${jobId}/complete`, {
    method: 'POST',
    headers: authHeaders(config.serviceToken),
    body: JSON.stringify(result),
  })
  if (!res.ok) {
    const data = asRecord(await res.json().catch(() => undefined))
    throw new Error(`complete failed (${res.status}): ${str(data?.message, 'unknown')}`)
  }
}

// One full cycle. Claims a job; if none, reports idle. Renders + uploads +
// completes; on a render/upload error, reports the failure back so KR can retry
// or fail the job (attempts are tracked server-side).
export async function processOnce(config: RelayConfig, fetchImpl: FetchLike): Promise<CycleResult> {
  let job: ArtJob | null
  try {
    job = await claimJob(config, fetchImpl)
  } catch (error) {
    return { outcome: 'error', error: error instanceof Error ? error.message : 'claim error' }
  }
  if (!job) return { outcome: 'idle' }

  if (job.engine.toUpperCase() !== 'A1111') {
    const error = `engine ${job.engine} not supported by this relay`
    await completeJob(config, job.id, { success: false, error }, fetchImpl).catch(() => {})
    return { outcome: 'failed', jobId: job.id, error }
  }

  try {
    const imageBase64 = await renderA1111(config, job.payload, fetchImpl)
    const artImageId = await uploadImage(config, job, imageBase64, fetchImpl)
    await completeJob(config, job.id, { success: true, artImageId }, fetchImpl)
    return { outcome: 'done', jobId: job.id, artImageId }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'render/upload error'
    await completeJob(config, job.id, { success: false, error: message }, fetchImpl).catch(() => {})
    return { outcome: 'failed', jobId: job.id, error: message }
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// The forever loop. Sleeps pollMs between idle polls; loops immediately after a
// job so a backlog drains fast. Logs one line per outcome.
export async function runForever(
  config: RelayConfig,
  fetchImpl: FetchLike,
  log: (message: string) => void = console.log,
): Promise<void> {
  log(`relay ${config.agentId} → ${config.kindRobotsBaseUrl} (engines: ${config.engines.join(', ')}, sd: ${config.a1111BaseUrl})`)
  for (;;) {
    const result = await processOnce(config, fetchImpl)
    if (result.outcome === 'done') log(`done job ${result.jobId} → ArtImage ${result.artImageId}`)
    else if (result.outcome === 'failed') log(`failed job ${result.jobId}: ${result.error}`)
    else if (result.outcome === 'error') log(`poll error: ${result.error}`)
    if (result.outcome !== 'done') await sleep(config.pollMs)
  }
}
