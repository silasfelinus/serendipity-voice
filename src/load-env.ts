// Minimal, zero-dependency .env loader.
//
// serendipity-voice reads process.env directly and had no loader, so vars set
// in one shell (e.g. `$env:SERENDIPITY_ENABLE_ART`) never reached a `dev:web`
// started in another window — art silently fell back to draft-only. Importing
// this module first pulls a local `.env` into process.env so config is reliable
// regardless of which shell launched the process.
//
// Contract:
// - real process.env always wins (never overrides an already-set var)
// - `.env` path defaults to <cwd>/.env; override with DOTENV_CONFIG_PATH
// - supports `KEY=value`, `export KEY=value`, `# comments`, blank lines,
//   and single/double-quoted values (quotes stripped; \n unescaped in "..." )
// - missing file is a no-op (this is optional convenience, not a requirement)

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

function parseEnv(contents: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line
    const eq = withoutExport.indexOf('=')
    if (eq === -1) continue

    const key = withoutExport.slice(0, eq).trim()
    if (!key) continue

    let value = withoutExport.slice(eq + 1).trim()
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[value.length - 1] === value[0]) {
      const quote = value[0]
      value = value.slice(1, -1)
      if (quote === '"') value = value.replace(/\\n/g, '\n')
    }
    out[key] = value
  }
  return out
}

export function loadDotEnv(path: string = process.env.DOTENV_CONFIG_PATH || resolve(process.cwd(), '.env')): void {
  let contents: string
  try {
    contents = readFileSync(path, 'utf8')
  } catch {
    return // no .env file — fine, real env or defaults take over
  }

  for (const [key, value] of Object.entries(parseEnv(contents))) {
    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadDotEnv()
