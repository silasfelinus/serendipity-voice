# Runtime ownership

Ferngrotto's existing PM2 daemon is shared with kr-relay, kr-download,
kr-ollama and ComfyUI. This repository defines only serendipity-voice in
ecosystem.config.cjs. Do not start a new daemon, save the shared list or
replace startup tasks as part of development. npm run setup:windows prepares
local Node dependencies. Use npm run dev:web to test in an isolated checkout.
A running legacy tunnel must be handled in a separately authorized host cutover.

See Conductor projects/serendipity/WINDOWS-RUNTIME-AUDIT.md for the read-only
preflight, t-021 for installation and t-022 for actual mic-to-task-to-speech
tests. No live host results are claimed.

## Versioned Windows package

Desktop CI publishes a self-contained win-x64 executable, tests the installer,
assembles a versioned ZIP with install/uninstall scripts and a source manifest,
verifies the extracted file hashes, then tests installation from that ZIP.
Download the artifact from the successful Actions run. It is unsigned and
intended for private testing; no public release is created. The SHA-256
sidecar verifies the ZIP. The manifest records the SDK and source commit
rather than claiming byte-identical builds across SDK patches.

Scoped PM2 cutover and logon recovery are separate from the desktop installer.
Do not modify the shared PM2 dump or start another daemon.

## Scoped PM2 cutover and logon recovery

Run Conductor's read-only serendipity-preflight.ps1 first. Confirm the actual
shared PM2_HOME and owner session; the path below is illustrative, not a host
receipt. Use Windows PowerShell 5.1 in the voice checkout.

```powershell
npm ci
.\scripts\setup-windows-pm2.ps1 -Pm2Home C:\ProgramData\pm2\home
# After explicit host approval:
.\scripts\setup-windows-pm2.ps1 -Pm2Home C:\ProgramData\pm2\home -Apply
# Optional, after confirming the existing PM2 startup owner:
.\scripts\register-serendipity-logon.ps1 -Pm2Home C:\ProgramData\pm2\home -Apply
```

Signed-in Kind Robots admins connect without the local token: the relay
checks the page's own Kind Robots session against
`SERENDIPITY_KIND_ROBOTS_BASE_URL` `/api/users/me` and accepts only an active
human ADMIN session (cached 60 s by digest, never stored or logged). Point that
URL at the Kind Robots the browser signs in to (https://kindrobots.org, or the
loopback instance on the same host) and keep that origin in
`SERENDIPITY_ALLOWED_ORIGINS`. `SERENDIPITY_KR_SESSION_AUTH=false` turns it off;
the local token keeps working either way, for the desktop client and Family.

Configure the local token in the runtime's private .env before applying; no
credential values are printed. Port 4173 is required for the desktop client.
The script refuses absent/stale daemon PID, missing shared neighbors,
duplicate voice entries, a running legacy tunnel or foreign listener.
It starts only voice or restarts the existing matching entry if stopped
(or if -RestartVoice is explicitly requested). An online matching entry is
left alone. The script verifies loopback binding and unchanged neighbor
PID/status after a change. A legacy tunnel must be stopped separately only
after explicit approval. A PID precheck cannot eliminate a daemon crash race
in the PM2 CLI itself; run only in the verified existing daemon owner session.

Recovery registers only a separately named per-user task, not a PM2 startup
replacement. It waits up to 120 seconds for the existing daemon, refuses
missing neighbors, and never intentionally launches a new daemon. Repeat
registration is a no-op for the same definition, otherwise refuses overwrite.
The interactive desktop microphone app is not automatically launched.

For rollback, disable the named Serendipity recovery task (if registered)
and stop only serendipity-voice in the confirmed shared daemon. Keep the
existing startup owner, dump, neighboring processes and unrelated tasks.
Check authenticated /api/health in the desktop client and verify a new bootId
after an explicit restart; do not paste the token into a URL or log.
Actual host install, logon recovery and physical input/output remain untested.

## Read-only live runtime receipt

From the actual voice checkout on Ferngrotto after the authorized setup,
run `npm run verify:runtime -- --require-local-text`. This reads the existing
local credential via the runtime's env loader, checks the fixed loopback
health endpoint and both rejected-auth cases, approved browser origin and
private-network preflight, listener status and retired Alexa input. It outputs
only booleans, mode, listener source and UTC timestamp; never a credential,
boot ID, command, transcript or lease identifier. Set
SERENDIPITY_VERIFY_ORIGIN to the exact configured HTTPS origin if different
from https://kindrobots.org. No audio opens, no lease is acquired and no
generation or Todo is requested. Save the JSON result alongside the separate
Conductor read-only host inventory. A green result is a protocol prerequisite,
not microphone, live inference, GPU, PM2 or end-to-end acceptance.

For the physical trial, use a private test account and synthetic prompt;
verify native pause before starting the browser listener, rejected takeover
while either is listening, browser permission denial and offline stop.
Check a spoken response and a confirmed private work-order receipt; do not
record the voice or send private transcripts. Compare neighboring PM2 PIDs
and status across restart using the existing scoped setup and preflight.
