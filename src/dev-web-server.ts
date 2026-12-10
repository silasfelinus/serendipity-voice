import './load-env.js'
import { createLocalServer } from './local-server.js'
import { loadRuntimeConfig } from './runtime-config.js'
const port = Number(process.env.PORT || 4173)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
const server = createLocalServer({
  token: process.env.SERENDIPITY_LOCAL_TOKEN ?? '',
  origins: (process.env.SERENDIPITY_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
  config: loadRuntimeConfig(),
})
server.listen(port, '127.0.0.1', () => {
  console.log('Serendipity listening on loopback port ' + port)
})
