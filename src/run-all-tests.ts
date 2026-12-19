import './load-env.test.js'
import './runtime-config.test.js'
import './voice-router.test.js'
import './adapters/music-adapter.test.js'
import './handle-voice-request.test.js'
import './relay-bus.test.js'
import './art-submit.test.js'
import './chat-submit.test.js'
import './project-work-status.test.js'
import './voice-bridge.test.js'

await import('./character-catalog.test.js')
await import('./local-server.test.js')
await import('./kr-session.test.js')
await import('./project-http.test.js')
await import('./dream-context.test.js')

await import('./verify-local-runtime.test.js')

console.log('all tests imported successfully')
