# Serendipity voice runtime

Private Windows-first assistant; input is `Serendipity: <task>`, typed or
from the future Windows microphone client. Echo devices are optional audio
outputs, never listeners. Canonical roadmap: [Conductor Serendipity](https://github.com/silasfelinus/conductor/tree/main/projects/serendipity).

Use Node 24, npm ci, npm run typecheck, npm test. Configure a separate random
local client credential of at least 32 characters in the untracked .env file
(see .env.example); never reuse the KR service token. Start with npm run dev:web
and visit http://127.0.0.1:4173. Enter the local credential into the cockpit;
it is held only in the page, not persisted. No public endpoint, Alexa skill,
or Cloudflared installation is required or supported.

POST /api/handle requires Bearer authentication, JSON text with Serendipity:
prefix, UUID requestId and createdAt epoch milliseconds. Retry the same payload
and ID within five minutes to receive the same result. Other payloads using
that ID are rejected. All command/message/bus reads require the same auth.
GET /api/health provides protocol version and bootId. GET /api/commands and
GET /api/messages return cursor and bootId; POST /api/messages accepts
authenticated view acknowledgements with the same replay envelope.

The server binds to 127.0.0.1 only. Explicit browser origins are optional.
The HTTP boundary is draft-only until scoped real adapters and confirmed
task writes are implemented. Replay protection is bounded and in-memory,
not durable write idempotency. No microphone capture or audio playback yet.
See RUNTIME.md for the migration boundary.

Optional project reads: set SERENDIPITY_ENABLE_PROJECT_WORK=true and configure
SERENDIPITY_KIND_ROBOTS_BASE_URL to the intended HTTPS Kind Robots instance (or
local HTTP). Requests use the public commit-stamped projection without sending
any service credential. Readouts include sync/source evidence and never claim
that redacted gates are cleared. Drafts remain local; chat/art writes remain disabled.

Art requests remain drafts at the HTTP and voice bridge boundaries. The
server-side submitConfirmedArt adapter implements the current /api/art/enqueue
contract with a separate user/scoped art credential, reviewed prompt/style/size,
private visibility and stable requestKey. It never uses the admin service token,
legacy direct generation or public Conductor art paths. A job receipt is not
verified delivery. Do not automatically retry ambiguous results; check the queue.
A trusted user confirmation workflow must be connected before the adapter is
reachable from a desktop client (t-019). No gallery label is treated as ownership.

Optional Dream context: SERENDIPITY_ENABLE_DREAM_READS=true enables exact
public Dream lookup for `continue the <name> dream`; it excludes private,
mature and inactive entries, uses no service credential, and returns a draft,
not a story continuation. New stories remain drafts. Project readouts no
longer use historical hardcoded snapshots. Music discovery honors the explicit
runtime configuration and remains confirmation-only until playback is wired.
