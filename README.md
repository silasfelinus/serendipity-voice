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
- `unknown`

The router should ask a short clarification when the request is unknown or ambiguous.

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

## Commands

```bash
npm install
npm test
npm run typecheck
npm run config
npm run parse -- "Serendipity: generate art of a robot fox painting a portal"
npm run handle -- "Serendipity: ask AMI why my relay is cranky"
npm run handle -- "Serendipity: generate art of a robot fox painting a portal"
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
