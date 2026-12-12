# Local verification

Run npm ci, npm run typecheck and npm test using Node 24. CI runs these on
Windows and Linux. HTTP tests use isolated loopback and synthetic credentials;
actual host and microphone verification remain on the Conductor roadmap.

HTTP integration tests use synthetic credentials and an injected upstream to
verify opt-in local text enqueue from both typed and leased microphone routes,
replay deduplication, public Dream draft generation, and the unchanged art
confirmation boundary. Actual inference is not performed by these fixtures.
The voice request budget includes lookup, enqueue and result reads; if a job
is accepted but unfinished, the reply reports the durable queue receipt.
