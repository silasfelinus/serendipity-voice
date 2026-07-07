import assert from 'node:assert/strict'
import { createSign, generateKeyPairSync } from 'node:crypto'

import {
  verifyAlexaRequest,
  validateCertChainUrl,
  type CertResolver,
} from './verify-request.js'

// --- validateCertChainUrl (pure) ---
assert.equal(validateCertChainUrl('https://s3.amazonaws.com/echo.api/cert.pem').ok, true)
assert.equal(validateCertChainUrl('https://s3.amazonaws.com:443/echo.api/cert.pem').ok, true)
assert.equal(validateCertChainUrl('http://s3.amazonaws.com/echo.api/cert.pem').ok, false) // not https
assert.equal(validateCertChainUrl('https://evil.com/echo.api/cert.pem').ok, false) // wrong host
assert.equal(validateCertChainUrl('https://s3.amazonaws.com/notecho/cert.pem').ok, false) // wrong path
assert.equal(validateCertChainUrl('https://s3.amazonaws.com:8080/echo.api/cert.pem').ok, false) // bad port
// path traversal that escapes /echo.api/ is normalized away and rejected
assert.equal(validateCertChainUrl('https://s3.amazonaws.com/echo.api/../secret').ok, false)
assert.equal(validateCertChainUrl('not a url').ok, false)

// --- full verify with a generated key injected via certResolver ---
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const certResolver: CertResolver = () => ({ publicKey })
const CERT_URL = 'https://s3.amazonaws.com/echo.api/echo-api-cert.pem'
const SKILL_ID = 'amzn1.ask.skill.test-serendipity'
const now = new Date('2026-07-07T00:00:00Z')

function makeBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: '1.0',
    session: { application: { applicationId: SKILL_ID } },
    request: {
      type: 'IntentRequest',
      timestamp: now.toISOString(),
      intent: { name: 'SerendipityRequestIntent', slots: { request: { name: 'request', value: 'generate me an image of a fox' } } },
    },
    ...overrides,
  })
}

function sign(body: string): string {
  const s = createSign('RSA-SHA256')
  s.update(body, 'utf8')
  s.end()
  return s.sign(privateKey, 'base64')
}

function headersFor(body: string) {
  return { signatureCertChainUrl: CERT_URL, signature256: sign(body) }
}

const deps = { now, certResolver, fetchCertChain: async () => 'unused-pem', certCache: new Map<string, string>() }

// happy path
{
  const body = makeBody()
  const r = await verifyAlexaRequest(body, headersFor(body), { skillId: SKILL_ID }, deps)
  assert.equal(r.valid, true, r.valid ? '' : (r as { reason: string }).reason)
}

// tampered body → signature mismatch (sign original, then change the body)
{
  const original = makeBody()
  const headers = headersFor(original)
  const tampered = makeBody({ request: { type: 'IntentRequest', timestamp: now.toISOString(), intent: { name: 'evil' } } })
  const r = await verifyAlexaRequest(tampered, headers, { skillId: SKILL_ID }, deps)
  assert.equal(r.valid, false)
  assert.match((r as { reason: string }).reason, /signature mismatch/)
}

// missing signature header
{
  const body = makeBody()
  const r = await verifyAlexaRequest(body, { signatureCertChainUrl: CERT_URL }, {}, deps)
  assert.equal(r.valid, false)
  assert.match((r as { reason: string }).reason, /missing Signature/)
}

// bad cert chain url (wrong host) → rejected before crypto
{
  const body = makeBody()
  const r = await verifyAlexaRequest(body, { signatureCertChainUrl: 'https://evil.com/echo.api/c.pem', signature256: sign(body) }, {}, deps)
  assert.equal(r.valid, false)
  assert.match((r as { reason: string }).reason, /host/)
}

// timestamp outside tolerance
{
  const stale = new Date('2026-07-06T00:00:00Z') // 24h earlier
  const body = JSON.stringify({ session: { application: { applicationId: SKILL_ID } }, request: { type: 'IntentRequest', timestamp: stale.toISOString() } })
  const r = await verifyAlexaRequest(body, headersFor(body), { skillId: SKILL_ID }, deps)
  assert.equal(r.valid, false)
  assert.match((r as { reason: string }).reason, /timestamp outside tolerance/)
}

// applicationId mismatch
{
  const body = JSON.stringify({ session: { application: { applicationId: 'amzn1.ask.skill.someone-else' } }, request: { type: 'IntentRequest', timestamp: now.toISOString() } })
  const r = await verifyAlexaRequest(body, headersFor(body), { skillId: SKILL_ID }, deps)
  assert.equal(r.valid, false)
  assert.match((r as { reason: string }).reason, /applicationId mismatch/)
}

// applicationId not enforced when skillId is not configured
{
  const body = JSON.stringify({ session: { application: { applicationId: 'anything' } }, request: { type: 'IntentRequest', timestamp: now.toISOString() } })
  const r = await verifyAlexaRequest(body, headersFor(body), {}, deps)
  assert.equal(r.valid, true)
}

// a bad certificate (resolver error) → rejected
{
  const body = makeBody()
  const r = await verifyAlexaRequest(body, headersFor(body), {}, { ...deps, certResolver: () => ({ error: 'certificate not currently valid' }) })
  assert.equal(r.valid, false)
  assert.match((r as { reason: string }).reason, /not currently valid/)
}

console.log('verify-request: 15 checks passed')
