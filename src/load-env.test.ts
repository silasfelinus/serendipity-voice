import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { loadDotEnv } from './load-env.js'

const dir = mkdtempSync(join(tmpdir(), 'serendipity-env-'))
const envPath = join(dir, '.env')

writeFileSync(
  envPath,
  [
    '# a comment',
    '',
    'SERENDIPITY_TEST_PLAIN=hello',
    'export SERENDIPITY_TEST_EXPORT=world',
    'SERENDIPITY_TEST_DQUOTE="quoted value"',
    "SERENDIPITY_TEST_SQUOTE='single quoted'",
    'SERENDIPITY_TEST_NEWLINE="line1\\nline2"',
    'SERENDIPITY_TEST_EQUALS=a=b=c',
    'SERENDIPITY_TEST_REALENV=from-file',
  ].join('\n'),
)

// Real env must win over the file.
process.env.SERENDIPITY_TEST_REALENV = 'from-env'
delete process.env.SERENDIPITY_TEST_PLAIN
delete process.env.SERENDIPITY_TEST_EXPORT
delete process.env.SERENDIPITY_TEST_DQUOTE
delete process.env.SERENDIPITY_TEST_SQUOTE
delete process.env.SERENDIPITY_TEST_NEWLINE
delete process.env.SERENDIPITY_TEST_EQUALS

loadDotEnv(envPath)

assert.equal(process.env.SERENDIPITY_TEST_PLAIN, 'hello')
assert.equal(process.env.SERENDIPITY_TEST_EXPORT, 'world', 'export prefix is stripped')
assert.equal(process.env.SERENDIPITY_TEST_DQUOTE, 'quoted value', 'double quotes stripped')
assert.equal(process.env.SERENDIPITY_TEST_SQUOTE, 'single quoted', 'single quotes stripped')
assert.equal(process.env.SERENDIPITY_TEST_NEWLINE, 'line1\nline2', 'escaped \\n unescaped in double quotes')
assert.equal(process.env.SERENDIPITY_TEST_EQUALS, 'a=b=c', 'only first = splits key/value')
assert.equal(process.env.SERENDIPITY_TEST_REALENV, 'from-env', 'real env is never overridden')

// Missing file is a silent no-op.
loadDotEnv(join(dir, 'does-not-exist.env'))

console.log('load-env tests passed')
