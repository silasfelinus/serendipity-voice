// Alexa request signature verification.
//
// Once POST /api/alexa is publicly reachable, anyone who learns the URL could
// POST a forged Alexa event and make Serendipity generate art or fire commands.
// Amazon signs every genuine request; this module verifies that signature so
// only real requests from Amazon (for our skill) are accepted.
//
// Checks (any failure rejects the request):
//   1. SignatureCertChainUrl is a legitimate Amazon URL (https, s3.amazonaws.com,
//      port 443, path under /echo.api/).
//   2. The fetched certificate is currently valid and its SAN includes
//      echo-api.amazon.com.
//   3. The request body signature verifies against the cert's public key.
//   4. request.timestamp is within a tolerance window (replay protection).
//   5. The skill's applicationId matches (when configured).
//
// The certificate-trust boundary (fetch + parse) is injectable so the logic is
// unit-testable with a generated key, without committing any secret material.

import { createVerify, X509Certificate, type KeyObject } from 'node:crypto'

export type AlexaVerifyConfig = {
  skillId?: string | undefined
  toleranceSeconds?: number
}

export type AlexaSignatureHeaders = {
  signatureCertChainUrl?: string | undefined
  signature?: string | undefined
  signature256?: string | undefined
}

export type ResolvedCert = { publicKey: KeyObject } | { error: string }
export type CertResolver = (pem: string, now: Date) => ResolvedCert

export type VerifyDeps = {
  now?: Date
  fetchCertChain?: (url: string) => Promise<string>
  certResolver?: CertResolver
  certCache?: Map<string, string>
}

export type VerifyResult = { valid: true } | { valid: false; reason: string }

const AMAZON_SAN = 'DNS:echo-api.amazon.com'
const moduleCertCache = new Map<string, string>()

export function validateCertChainUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; reason: string } {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, reason: 'cert url unparseable' }
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'cert url not https' }
  if (url.hostname.toLowerCase() !== 's3.amazonaws.com') {
    return { ok: false, reason: 'cert url host not s3.amazonaws.com' }
  }
  if (url.port && url.port !== '443') return { ok: false, reason: 'cert url port not 443' }
  // URL parsing already resolves ".." segments, so a traversal that escapes
  // /echo.api/ no longer starts with it and is rejected here.
  if (!url.pathname.toLowerCase().startsWith('/echo.api/')) {
    return { ok: false, reason: 'cert url path not under /echo.api/' }
  }
  return { ok: true, url: url.toString() }
}

function defaultCertResolver(pem: string, now: Date): ResolvedCert {
  let cert: X509Certificate
  try {
    cert = new X509Certificate(pem) // parses the leaf (first block)
  } catch {
    return { error: 'certificate parse failed' }
  }
  if (now < new Date(cert.validFrom) || now > new Date(cert.validTo)) {
    return { error: 'certificate not currently valid' }
  }
  const san = cert.subjectAltName ?? ''
  const hasAmazon = san
    .split(',')
    .map((entry) => entry.trim())
    .includes(AMAZON_SAN)
  if (!hasAmazon) return { error: 'certificate SAN missing echo-api.amazon.com' }
  return { publicKey: cert.publicKey }
}

async function defaultFetchCertChain(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`cert fetch ${res.status}`)
  return res.text()
}

function readTimestamp(parsed: unknown): string | undefined {
  const request = (parsed as { request?: { timestamp?: unknown } })?.request
  return typeof request?.timestamp === 'string' ? request.timestamp : undefined
}

function readApplicationId(parsed: unknown): string | undefined {
  const body = parsed as {
    session?: { application?: { applicationId?: unknown } }
    context?: { System?: { application?: { applicationId?: unknown } } }
  }
  const fromSession = body?.session?.application?.applicationId
  const fromContext = body?.context?.System?.application?.applicationId
  const id = fromSession ?? fromContext
  return typeof id === 'string' ? id : undefined
}

export async function verifyAlexaRequest(
  rawBody: string,
  headers: AlexaSignatureHeaders,
  config: AlexaVerifyConfig = {},
  deps: VerifyDeps = {},
): Promise<VerifyResult> {
  const now = deps.now ?? new Date()
  const toleranceMs = (config.toleranceSeconds ?? 150) * 1000

  // Prefer the SHA-256 signature header when present, else the legacy SHA-1 one.
  const signature = headers.signature256 || headers.signature
  const algorithm = headers.signature256 ? 'RSA-SHA256' : 'RSA-SHA1'

  if (!headers.signatureCertChainUrl) return { valid: false, reason: 'missing SignatureCertChainUrl' }
  if (!signature) return { valid: false, reason: 'missing Signature' }

  const urlCheck = validateCertChainUrl(headers.signatureCertChainUrl)
  if (!urlCheck.ok) return { valid: false, reason: urlCheck.reason }

  const cache = deps.certCache ?? moduleCertCache
  let pem = cache.get(urlCheck.url)
  if (!pem) {
    const fetchCert = deps.fetchCertChain ?? defaultFetchCertChain
    try {
      pem = await fetchCert(urlCheck.url)
    } catch {
      return { valid: false, reason: 'certificate fetch failed' }
    }
    cache.set(urlCheck.url, pem)
  }

  const resolved = (deps.certResolver ?? defaultCertResolver)(pem, now)
  if ('error' in resolved) return { valid: false, reason: resolved.error }

  let signatureOk = false
  try {
    const verifier = createVerify(algorithm)
    verifier.update(rawBody, 'utf8')
    verifier.end()
    signatureOk = verifier.verify(resolved.publicKey, signature, 'base64')
  } catch {
    return { valid: false, reason: 'signature verification error' }
  }
  if (!signatureOk) return { valid: false, reason: 'signature mismatch' }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { valid: false, reason: 'body is not valid JSON' }
  }

  const timestamp = readTimestamp(parsed)
  if (!timestamp) return { valid: false, reason: 'missing request.timestamp' }
  const timestampMs = Date.parse(timestamp)
  if (Number.isNaN(timestampMs)) return { valid: false, reason: 'unparseable request.timestamp' }
  if (Math.abs(now.getTime() - timestampMs) > toleranceMs) {
    return { valid: false, reason: 'request.timestamp outside tolerance' }
  }

  if (config.skillId) {
    const appId = readApplicationId(parsed)
    if (appId !== config.skillId) return { valid: false, reason: 'applicationId mismatch' }
  }

  return { valid: true }
}
