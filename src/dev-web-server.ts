import './load-env.js'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
import { krAdminSessionVerifier, type SessionVerifier } from './kr-session.js'
const port = Number(process.env.PORT || 4173)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
const config = loadRuntimeConfig()
// On by default: a signed-in Kind Robots admin page connects without the
// separate local credential. SERENDIPITY_KR_SESSION_AUTH=false turns it off.
let verifySession: SessionVerifier | undefined
if (!['0', 'false', 'no', 'off'].includes((process.env.SERENDIPITY_KR_SESSION_AUTH ?? '').trim().toLowerCase())) {
  try { verifySession = krAdminSessionVerifier(config.kindRobotsBaseUrl) }
  catch (error) { console.warn('Kind Robots sign-in disabled: ' + (error instanceof Error ? error.message : error)) }
}
const server = createLocalServer({
  token: process.env.SERENDIPITY_LOCAL_TOKEN ?? '',
  origins: (process.env.SERENDIPITY_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
  config,
  ...(verifySession ? { verifySession } : {}),
})
server.listen(port, '127.0.0.1', () => {
  console.log('Serendipity listening on loopback port ' + port +
    (verifySession ? ' (Kind Robots admin sign-in accepted via ' + new URL(config.kindRobotsBaseUrl).origin + ')' : ''))
})
