// Canonical durable private ArtJob submission. Only a trusted confirmation
// workflow may call this adapter; a voice utterance or local bearer is not
// authorization to spend mana. Kind Robots resolves the credential's owner.
import type { RuntimeConfig } from './runtime-config.js'
import type { SerendipityCommand } from './commands.js'

export type FetchLike = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body?: string
    signal?: AbortSignal
    redirect?: 'error' | 'follow' | 'manual'
  },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

export type ConfirmedArtContext = {
  // Supplied by a server-side authenticated confirmation, never voice JSON.
  userCredential: string
  requestId: string
  confirmed: true
}

export type ArtSubmitOutcome =
  | { ok: true; jobId: number; state: 'queued' | 'running' | 'rendered'; deduplicated: boolean; message: string }
  | { ok: false; state: 'draft' | 'rejected' | 'unknown'; message: string; status?: number }

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined
}

function dimension(size: string | undefined) {
  const match = /^(\d{2,4})x(\d{2,4})$/i.exec(size?.replace(/\s/g, '') ?? '')
  const width = Number(match?.[1]), height = Number(match?.[2])
  if (![width, height].every(n => Number.isInteger(n) && n >= 256 && n <= 1536 && n % 8 === 0))
    return undefined
  return { width, height }
}

export async function submitConfirmedArt(
  config: RuntimeConfig,
  command: SerendipityCommand,
  approval?: ConfirmedArtContext,
  fetchImpl?: FetchLike,
): Promise<ArtSubmitOutcome> {
  const draft = (message: string): ArtSubmitOutcome => ({ ok: false, state: 'draft', message })
  if (!config.enableArt) return draft('Art generation is disabled.')
  if (config.artSubmitMode !== 'queue') return draft('Only durable ArtJob queue mode is supported.')
  if (!approval || approval.confirmed !== true || !approval.userCredential?.trim()
      || approval.userCredential === config.krServiceToken
      || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(approval.requestId)) {
    return draft('A trusted user confirmation and separate user or scoped art credential are required.')
  }
  if (command.target !== 'art' || command.action !== 'draft' || command.source !== 'serendipity-voice') {
    return draft('Only a reviewed art draft may be queued.')
  }
  const prompt = command.prompt?.trim()
  const style = command.style?.trim()
  const dimensions = dimension(command.size)
  // Gallery attachment is not inferred from a spoken label; a future
  // confirmation UI must resolve an owned collection ID before attaching.
  if (!prompt || !style || !dimensions || prompt.length > 2000 || style.length > 200)
    return draft('Review prompt, style and supported dimensions before queueing.')
  let endpoint: string
  try {
    const base = new URL(config.kindRobotsBaseUrl)
    if (base.username || base.password || (base.protocol !== 'https:' &&
        !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))))
      return draft('Art queue requires HTTPS or local HTTP.')
    endpoint = new URL('/api/art/enqueue', base).href
  } catch { return draft('Invalid Kind Robots base URL.') }

  // Same stable key for a confirmed request; never auto-retry an ambiguous
  // write. KR reuses pending/running/done jobs, not failed/cancelled jobs.
  const requestKey = 'serendipity:' + approval.requestId.toLowerCase()
  const body = {
    promptString: prompt + '\nStyle: ' + style,
    ...dimensions,
    isPublic: false,
    requestKey,
    ...(config.artServerName ? { serverName: config.artServerName } : {}),
  }
  try {
    const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
    const res = await doFetch(endpoint, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + approval.userCredential, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
    const data = record(await res.json().catch(() => undefined))
    if (!res.ok || data?.success === false) {
      // Do not relay arbitrary upstream messages or credentials.
      const status = res.status
      return { ok: false, state: status >= 500 || res.ok ? 'unknown' : 'rejected',
        status, message: 'Art submission did not return a successful receipt. Check the queue before retrying.' }
    }
    const receipt = record(data?.data)
    const jobId = receipt?.jobId
    const status = receipt?.status
    if (data?.success !== true || typeof jobId !== 'number' || !Number.isSafeInteger(jobId) || jobId <= 0 ||
        (status !== 'PENDING' && status !== 'RUNNING' && status !== 'DONE')) {
      return { ok: false, state: 'unknown', message: 'No valid ArtJob receipt. Check the queue before retrying.' }
    }
    const state = status === 'DONE' ? 'rendered' : status === 'RUNNING' ? 'running' : 'queued'
    return { ok: true, jobId, state, deduplicated: receipt?.deduplicated === true,
      message: state === 'rendered' ? 'ArtJob #' + jobId + ' reports rendered. Delivery is not verified.'
        : 'ArtJob #' + jobId + ' is ' + state + '. No image delivery is confirmed.' }
  } catch {
    return { ok: false, state: 'unknown', message: 'Art queue response unavailable. Check the queue before retrying.' }
  }
}
