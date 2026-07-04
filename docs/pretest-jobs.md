# Pre-test jobs

These are safe jobs that can be done before Silas can run the local test suite again.

## Done in this batch

- Add runtime configuration defaults for local-only scaffolding.
- Add `.env.example` without secrets.
- Add adapter contract types so real adapters can be swapped in later without changing the dispatcher shape.
- Add Alexa request fixtures for local harness checks.
- Add sample npm scripts for common local commands.
- Document exactly what to run when local testing is available.

## Still useful before live integration

- Replace stub chat adapter with a config-driven Kind Robots chat client.
- Replace stub Character adapter with a Character resolver plus chat context wrapper.
- Replace local PROJECT Dream snapshots with a read-only Conductor/Kind Robots data source.
- Convert art draft output into the approved Kind Robots draft-or-queue endpoint once that endpoint boundary is confirmed.
- Add a feature-flagged local music indexer that reads only configured library roots.
- Add a Lambda-compatible export after local harness tests are green.
- Add CI after the first local `npm test` and `npm run typecheck` pass on Silas's machine.

## Local verification checklist

Run these when a local machine is available:

```bash
git pull --rebase origin main
npm install
npm test
npm run typecheck
npm run config
npm run handle -- "Serendipity: ask AMI why my relay is cranky"
npm run handle -- "Serendipity: generate art of a robot fox painting a portal"
npm run alexa:sample:character
npm run alexa:sample:art
```

Expected safety posture:

- Chat and Character return local stub responses.
- Dream returns a local story-thread stub.
- Project readout uses local PROJECT Dream snapshots only.
- Project-work requests produce local drafts only.
- Art captures a draft prompt only.
- Music remains disabled.
- Blocked voice actions never reach adapters.
