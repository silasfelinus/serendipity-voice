import '../load-env.js' // populate process.env from .env before any config load
import { readFileSync } from 'node:fs'

import { handleAlexaSkillEvent, type AlexaSkillEvent } from './skill-event.js'

function usage(): never {
  console.error('Usage: npm run alexa:fixture -- fixtures/alexa-character-request.json')
  process.exit(1)
}

const fixturePath = process.argv[2]
if (!fixturePath) usage()

const raw = readFileSync(fixturePath, 'utf8')
const event = JSON.parse(raw) as AlexaSkillEvent
console.log(JSON.stringify(handleAlexaSkillEvent(event), null, 2))
