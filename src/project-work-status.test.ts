import assert from 'node:assert/strict'

import { fetchProjectWorkStatus } from './project-work-status.js'
import { loadRuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

const projectsPayload = {
  projects: [
    {
      slug: 'newsfeed',
      notesFromSilas: 'Aggregate the RSS feeds Silas already reads into one browsable stream.',
      tasks: [
        { id: 't-004', title: 'Build FEED_SOURCES registry', status: 'done', gateHuman: false, approvedByHuman: false },
        { id: 't-005', title: 'Build aggregation pipeline', status: 'ready', gateHuman: false, approvedByHuman: false },
        { id: 't-006', title: 'Wire the feed store into the page', status: 'waiting', gateHuman: false, approvedByHuman: false },
        { id: 't-013', title: 'Batch-verify feed sources', status: 'ready', gateHuman: true, approvedByHuman: false },
        { id: 't-002', title: 'Publish the RSS skill', status: 'needs-human', gateHuman: true, approvedByHuman: false },
      ],
    },
  ],
}

function config(env: Record<string, string> = {}) {
  return loadRuntimeConfig({
    SERENDIPITY_ENABLE_PROJECT_WORK: 'true',
    SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test/',
    ...env,
  })
}

// Disabled by default: no fetch happens.
const disabled = await fetchProjectWorkStatus(loadRuntimeConfig({}), 'newsfeed', async () => {
  throw new Error('should not fetch')
})
assert.equal(disabled.ok, false)
assert.match(disabled.message, /disabled/i)

// Fetches the public, unauthenticated conductor projects endpoint.
let seenUrl = ''
let seenMethod = ''
const okFetch: FetchLike = async (url, init) => {
  seenUrl = url
  seenMethod = init.method
  return { ok: true, status: 200, json: async () => projectsPayload }
}
const status = await fetchProjectWorkStatus(config(), 'newsfeed', okFetch)
assert.equal(seenUrl, 'https://kr.test/api/conductor/projects')
assert.equal(seenMethod, 'GET')
assert.equal(status.ok, true)
assert.match(status.goal ?? '', /Aggregate the RSS feeds/)

// The first 'ready' task wins, in task order.
assert.equal(status.nextReadyTask?.id, 't-005')

// Pending human gates exclude done tasks and already-approved tasks, regardless of status.
assert.deepEqual(
  status.pendingHumanGates.map((t) => t.id),
  ['t-013', 't-002'],
)

// Draft Todos cover both the next ready task (AGENT) and the gate summary (HONEYDO),
// and never get posted anywhere — this module only composes text.
assert.deepEqual(
  status.draftTodos.map((t) => t.category),
  ['AGENT', 'HONEYDO'],
)
assert.match(status.draftTodos[0]?.title ?? '', /t-005: Build aggregation pipeline/)
assert.match(status.draftTodos[1]?.title ?? '', /Review 2 gated tasks need approval in newsfeed/)

// Slug lookup is case-insensitive; an unknown project reports a clear miss.
const missing = await fetchProjectWorkStatus(config(), 'Newsfeed', okFetch)
assert.equal(missing.ok, true)
const notFound = await fetchProjectWorkStatus(config(), 'no-such-project', okFetch)
assert.equal(notFound.ok, false)
assert.match(notFound.message, /no-such-project/)

// A non-OK HTTP response is reported, not thrown.
const failFetch: FetchLike = async () => ({ ok: false, status: 503, json: async () => ({}) })
const failed = await fetchProjectWorkStatus(config(), 'newsfeed', failFetch)
assert.equal(failed.ok, false)
assert.match(failed.message, /503/)

// A project with no ready task and no gates yields empty drafts, not a crash.
const quietPayload = {
  projects: [{ slug: 'quiet', notesFromSilas: 'All caught up.', tasks: [{ id: 't-001', title: 'Done', status: 'done', gateHuman: false, approvedByHuman: false }] }],
}
const quietFetch: FetchLike = async () => ({ ok: true, status: 200, json: async () => quietPayload })
const quiet = await fetchProjectWorkStatus(config(), 'quiet', quietFetch)
assert.equal(quiet.ok, true)
assert.equal(quiet.nextReadyTask, undefined)
assert.equal(quiet.pendingHumanGates.length, 0)
assert.equal(quiet.draftTodos.length, 0)

console.log('project-work-status: 13 checks passed')
