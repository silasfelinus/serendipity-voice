import assert from 'node:assert/strict'
import { fetchProjectWorkStatus } from './project-work-status.js'
import { loadRuntimeConfig } from './runtime-config.js'
import type { FetchLike } from './art-submit.js'

const projection = { status: 'ready', sourceCommitSha: 'a'.repeat(40), syncedAt: '2026-12-10T08:00:00Z' }
const payload = {
  projection, projects: [{
    slug: 'newsfeed', goal: 'Build a readable feed', notesFromSilas: 'private notes must not be spoken',
    progress: 42,
    tasks: [{ id: 't-005', title: 'Build pipeline', status: 'ready', gateHuman: false },
      { id: 't-007', title: 'Approval', status: 'needs-human', gateHuman: false }],
  }],
}
const config = loadRuntimeConfig({ SERENDIPITY_ENABLE_PROJECT_WORK: 'true', SERENDIPITY_KIND_ROBOTS_BASE_URL: 'https://kr.test', SERENDIPITY_KR_SERVICE_TOKEN: 'test-privileged-token' })
const response = (data: unknown): FetchLike => async (url, init) => {
  assert.equal(url, 'https://kr.test/api/conductor/projects')
  assert.equal(init.method, 'GET')
  assert.deepEqual(init.headers, { accept: 'application/json' })
  assert.ok(init.signal)
  return { ok: true, status: 200, json: async () => data }
}
const status = await fetchProjectWorkStatus(config, 'Newsfeed', response(payload))
assert.equal(status.ok, true)
assert.equal(status.goal, 'Build a readable feed')
assert.equal(status.progress, 42)
assert.equal(status.nextReadyTask?.id, 't-005')
assert.deepEqual(status.pendingHumanGates, [])
assert.deepEqual(status.draftTodos, [])
assert.equal(status.sourceCommitSha, projection.sourceCommitSha)
assert.equal(status.syncedAt, projection.syncedAt)
assert.equal((await fetchProjectWorkStatus(config, 'unknown', response(payload))).ok, false)
assert.equal((await fetchProjectWorkStatus(config, 'newsfeed', response({ ...payload, projection: { status: 'missing' } }))).ok, false)
assert.equal((await fetchProjectWorkStatus(config, 'newsfeed', response({ projects: payload.projects }))).ok, false)
assert.equal((await fetchProjectWorkStatus(config, 'newsfeed', async () => { throw Error('offline') })).ok, false)
let calls = 0
const noFetch: FetchLike = async () => { calls++; throw Error('must not fetch') }
assert.equal((await fetchProjectWorkStatus(loadRuntimeConfig({}), 'newsfeed', noFetch)).ok, false)
assert.equal((await fetchProjectWorkStatus({ ...config, kindRobotsBaseUrl: 'http://external.example' }, 'newsfeed', noFetch)).ok, false)
assert.equal(calls, 0)
console.log('project status: public projection and degraded-mode checks passed')
