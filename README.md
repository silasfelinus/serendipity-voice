# serendipity-voice

Runtime home for the Serendipity voice surface used by the Alexa Integration project.

This repo owns the deployable voice runtime code: Alexa skill handler glue, request routing, relay/adapters, local harnesses, and tests. Conductor remains the project-management and roadmap source of truth at `silasfelinus/conductor/projects/alexa-integration`.

## Naming boundary

`Serendipity` means the Alexa summon phrase and voice persona here:

```text
Serendipity: <request>
```

This is not the separate Serendipity story/task-weaving project. They may integrate later, but this repo should stay focused on the voice runtime.

## Current slice

The first slice is intentionally boring and useful: parse a spoken request into a structured domain, dispatch it to a named adapter, and return a short voice-safe response.

Supported domains:

- `chat`
- `character`
- `dream`
- `art`
- `music`
- `project`
- `control`
- `unknown`

The router should ask a short clarification when the request is unknown or ambiguous.

## Front-end control (Serendipity view on Kind Robots)

The `control` domain turns spoken commands into structured, reversible front-end
commands and relays them to the Serendipity Voice view page in Kind Robots
(`/serendipity-voice`). The first surface is screen animations:

```text
Serendipity: turn butterflies on
Serendipity: turn off the butterflies
Serendipity: change the animation to fireflies
Serendipity: turn off all animations
```

Flow:

```text
Echo ──Alexa skill──▶ serendipity-voice (parse → control adapter)
                         │ publishes a command + message
                         ▼
                    relay bus (in-memory, in dev-web-server)
                         ▲ polled over CORS
             Kind Robots /serendipity-voice page ──▶ animationStore (butterflies on)
```

The relay bus is a local, in-memory dev seam — no database, no external service.
It resets when `dev:web` restarts. Endpoints (all CORS-enabled for localhost):

- `POST /api/handle` — route a typed request (local cockpit); publishes results.
- `POST /api/alexa` — the endpoint a real Alexa skill/Lambda calls with the raw
  Alexa event JSON; publishes results and returns the Alexa reply.
- `GET  /api/commands?since=N` — front end polls for new front-end commands.
- `GET  /api/messages?since=N` — front end polls the shared message feed.
- `POST /api/messages` — front end posts an acknowledgement back to the feed.
- `GET  /api/bus` — full snapshot (debug).

### Local end-to-end demo

```bash
# 1. Start the voice relay
npm run dev:web           # http://localhost:4173

# 2. Start Kind Robots and open /serendipity-voice (click Connect)
#    (in the kind_robots repo) npm run dev

# 3. Simulate the Echo utterance (what a real skill endpoint POSTs):
curl -s -X POST http://localhost:4173/api/alexa \
  -H 'content-type: application/json' \
  --data @fixtures/alexa-control-request.json

# 4. Watch the butterflies turn on in the Kind Robots page.
```

Connecting a physical Echo is the human-gated step (alexa-integration t-010):
it needs an Amazon custom skill pointed at a publicly reachable copy of
`POST /api/alexa`. Nothing here publishes a skill or exposes an endpoint.

## Runtime shape

Alexa devices invoke an Alexa custom skill through Amazon's skill path. This repo should provide the code we own around that path:

- skill handler entrypoint
- local/dev request harness
- policy router
- Kind Robots adapters
- Conductor/project adapters
- local music adapter
- art generation adapter

Start local-first. Do not wire real external exposure, publishing, billing, or production writes until the conductor roadmap explicitly approves that step.

## Adapter status

| Adapter | Status | Notes |
| --- | --- | --- |
| `chat` | stubbed | Returns a local response; no API call yet. |
| `character` | stubbed | Resolves the parsed character slug and returns a local role response. |
| `dream` | stubbed | Starts a local story-thread response; does not write Dreams. |
| `project` | stubbed | Reads local PROJECT Dream snapshots or drafts project-work text; does not edit roadmap YAML. |
| `art` | draft-only | Captures prompt and asks for style, size, and gallery; does not generate or publish images. |
| `music` | disabled scaffold | Recognizes target but does not read, change, or play files. |
| `control` | live (local relay) | Turns spoken animation commands into reversible front-end commands relayed to the Kind Robots Serendipity view. Toggles visual effects only; writes no data. |

## Commands

```bash
npm install
npm test
npm run typecheck
npm run config
npm run parse -- "Serendipity: generate art of a robot fox painting a portal"
npm run handle -- "Serendipity: ask AMI why my relay is cranky"
npm run handle -- "Serendipity: generate art of a robot fox painting a portal"
npm run handle -- "Serendipity: turn butterflies on"
npm run alexa:sample:control
```

Local web UI:

```bash
npm run dev:web
# then open http://localhost:4173
```

The UI posts to `/api/handle`, so it exercises the same dispatcher path as `npm run handle`.

Alexa-style local harness:

```bash
npm run alexa:sample:launch
npm run alexa:sample:character
npm run alexa:sample:art
npm run alexa:fixture -- fixtures/alexa-character-request.json
```

Direct inline Alexa event:

```bash
npm run alexa:event -- '{"request":{"type":"IntentRequest","intent":{"name":"SerendipityRequestIntent","slots":{"request":{"name":"request","value":"ask AMI why my relay is cranky"}}}}}'
```

## Pre-test work list

See `docs/pretest-jobs.md` for the safe work list and local verification checklist.

## Conductor link

Project coordination lives in:

```text
silasfelinus/conductor/projects/alexa-integration
```
