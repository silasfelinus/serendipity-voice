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
