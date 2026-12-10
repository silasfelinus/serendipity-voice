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
