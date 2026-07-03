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

The first slice is intentionally boring and useful: parse a spoken request into a structured domain before any real adapter runs.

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

## Commands

```bash
npm install
npm test
npm run parse -- "Serendipity: generate art of a robot fox painting a portal"
```

## Conductor link

Project coordination lives in:

```text
silasfelinus/conductor/projects/alexa-integration
```
