# Web cockpit

The local web cockpit is a dependency-free UI for inspecting the Serendipity voice runtime before any live Alexa integration exists.

## Goals

- Exercise the same `/api/handle` dispatcher path as the CLI.
- Make routing results easy to inspect without reading raw JSON first.
- Show safety state clearly: safe response, review needed, or blocked before adapter.
- Provide clickable sample prompts for each current domain.
- Stay local-only and framework-free until the runtime shape proves itself.

## Files

- `public/index.html` — cockpit markup.
- `public/styles.css` — visual styling and responsive layout.
- `public/app.js` — client-side interactions and request history.
- `src/dev-web-server.ts` — tiny local HTTP server and `/api/handle` endpoint.

## UX elements

- Hero panel with local-only runtime framing.
- Runtime status tiles: current mode, last domain, safety posture.
- Voice request textarea with Ctrl/Command + Enter routing.
- Sample prompt grid for Character, Art, Project, Project draft, Dream, Music, and blocked action.
- Spoken response card with domain/adapter/safety badges.
- Inspection tabs for transcript, parsed fields, and raw JSON.
- Session history that can restore previous request results.
- Copy buttons for spoken text and JSON.

## Run locally

```bash
npm run dev:web
```

Then open:

```text
http://localhost:4173
```

## Safety boundary

The cockpit must not bypass adapter safety. It should remain a presentation layer over `handleVoiceRequest()`.

Current adapter posture:

- Chat and Character are local stubs.
- Dream is a local story-thread stub.
- Project status uses local snapshots only.
- Project work is draft-only and does not write roadmap YAML.
- Art is draft-only and does not generate or publish images.
- Music is disabled and does not read, change, or play files.
