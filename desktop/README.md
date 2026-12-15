# Windows desktop client (t-015)

A WinForms .NET 10 Windows application using NAudio WinMM microphone enumeration
and capture, with local Windows SAPI speech recognition. A microphone must be
explicitly armed, then held or toggled to record (20 seconds maximum). Release
to transcribe locally, review the text, and send. Closing the window, muting or
stopping cancels capture; nothing is written to an audio file. The tray menu
can reopen, stop the microphone or quit. Wake listening is separately opt-in.
Arm the microphone and choose Listen for Serendipity. Speak the wake word and
a task, or pause briefly after the wake word (six-second follow-up window).
The listener stops before presenting the recognized command; optionally select
automatic routing before starting to send it immediately through the authenticated
local runtime. The server remains authoritative for drafts and confirmations.
Mute, stop or close cancels wake capture and invalidates pending recognition.
CPU-only installed Windows SAPI is used; bounded PCM segmentation filters short
transients and discards overlong utterances. At most one queued clip is held in
memory, and all buffers are cleared on completion or cancellation. No wake audio
is retained on disk or uploaded. The fixed confidence threshold is conservative;
real recognition and microphone noise tuning remain part of Ferngrotto testing.
Speech recognition depends on an installed Windows desktop speech language;
unsupported microphones or missing language packs fall back to typed input.
Recognition quality and permissions need real interactive hardware tests.

The credential is the separate local runtime token, held in the form for this
session only. The client cannot choose a remote endpoint, follow redirects or
use a system proxy. It uses port 4173, health protocol v1 and the existing
command envelope, retains the same request ID on ambiguous failure, and refuses
automatic replay after a runtime restart or timeout. No KR admin token, credential
persistence, cloud transcription, PM2 changes or audio publication.

## Spoken replies and turn-taking (t-017)

Enable Speak replies and select an installed Windows voice. Audio uses the
Windows default output device and local SAPI; speech is off by default to
avoid unexpected private audio on shared speakers. Only the receipt's spoken
text is read (480-character limit); the complete text stays in the transcript.
Review-required and blocked receipts have an audible status. Stop speech / turn
cancels playback and rearm, including from the tray. No response is spoken
when the request has no confirmed runtime receipt.

To keep listening between commands, explicitly enable both automatic routing
and Listen again after reply. The selected microphone is closed while the
request runs, while speech plays, and for a one-second quiet interval. It
reopens only after a successful playback and a receipt that needs no review.
Mute, stop, closing, missing voice, playback failure, cancellation, offline
runtime and review/blocked outcomes all prevent automatic rearm. This is
turn-taking with a new wake phrase for each turn, not persistent chat memory.
Physical speaker/microphone and echo behavior need t-022 hardware verification;
optional output device routing is t-023.

## Local music playback

Set SERENDIPITY_ENABLE_MUSIC=true and SERENDIPITY_MUSIC_LIBRARY_ROOT to a
local directory on the Windows runtime machine. In the desktop client choose
Approve music folder and select that same directory. Request a specific track
(e.g. Serendipity: play robot fox anthem). A complete, unique match becomes
a one-use playback offer; click Play matched track or opt in to Auto-play
matching music before requesting a track. No network stream or shell launch.
Local WAV/MP3/M4A/AAC/FLAC decoding depends on Windows installed codecs.
The approved library and auto-play preference are session-only; linked folders,
UNC paths, alternate streams, traversal and mismatched roots are refused.
Playback starts at half volume on the default audio device. Stop audio / turn,
mute, stop microphone or closing stops music. Wake and TTS are disabled during
music; explicitly restart listening afterward. Ambiguous or truncated searches
never auto-play. Actual sound and codecs remain Ferngrotto hardware tests.

## Private Conductor agent work queue

Connect a valid Kind Robots user session credential in the separate account
field. The Windows client sends it only to the fixed HTTPS Kind Robots
private queue endpoint, never the local relay. Server-returned account ID
binds the session. A mismatch or expired session disconnects it. The credential
is held only in memory, with no persistence, proxy, redirects or cookies.
Disconnect or close to clear the account and private display.

Say Serendipity: show agent queue (or ask what work is queued). The native
client intercepts exact read intents and displays up to 20 open work orders
in Conductor priority order. Only a generic acknowledgement can be spoken;
private titles never enter the general relay or message bus. Todos are AI
work orders for future Conductor Workers, not personal reminders. This is
read-only: confirmed work-order creation and durable deduplication follow.
The native read requires the Kind Robots API from PR #7118 to be deployed.

## Build and private installation

Run in Windows PowerShell after the .NET 10 SDK is available:

```powershell
dotnet run --project desktop/Serendipity.Windows.Tests -c Release
dotnet publish desktop/Serendipity.Windows -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -p:DebugSymbols=false -o desktop/publish
.\desktop\install.ps1 -PublishedDirectory .\desktop\publish
```

Quit from the tray before installing an update or uninstalling. Run
`.\desktop\uninstall.ps1` to remove only the application and its shortcut.
The install is per user, never launches PM2 or registers auto-start. Packaging
and approved Ferngrotto startup remain t-021. CI verifies build, protocol
contract, publish and install/uninstall in a runner-owned temporary profile.
A real microphone, installed language and speech quality cannot be asserted
by that runner; t-022 verifies the actual Ferngrotto setup.

## Native agent delegation

Say or type `Serendipity: delegate <instruction>` to prepare a private work order.
Even automatic wake routing only prepares the draft. Use Confirm agent work and
review the exact instruction before submission. The Windows client uses the
signed-in account's fixed private HTTPS endpoint, never the local relay. The
server availability flag must be enabled for a new dispatch. Retry preserves
the exact batch ID and receipt; reconnect the same account after auth failure.
Closing or disconnecting clears in-memory pending identity: check the queue
before resubmitting an unresolved instruction. Actual work remains for Conductor.

## Optional output-only Bluetooth speaker (t-023)

Windows default audio remains the initial destination. Use Refresh outputs and
select an active render endpoint explicitly to route local music and speech to
that device. If a compatible Echo is already paired as a Windows Bluetooth
speaker and appears as an active render endpoint, select it by name. Bluetooth
pairing and actual device availability are Windows/device operations, not an
Alexa skill or listener. Do not enter Amazon credentials or create a tunnel.
There is no cloud announcement API, remote microphone, or automatic pairing.

Changing or refreshing a destination disarms speech and music autoplay. Select
Speak replies or approved music playback again. The volume control changes only
our audio stream, not the system endpoint volume. Selected endpoints use their
exact Windows device ID, not an unstable ordinal. Missing/disconnected outputs
fail visibly; no automatic replay or fallback through another speaker. Choose
Windows default explicitly to return to local output. Stop audio / turn cancels
playback; existing microphone turn-taking and quiet interval remain in effect.
On explicitly selected speakers replies are generic unless non-private reply
text is opted in for that destination. Private account responses stay generic
regardless of that opt-in. Closing clears output choice and playback consent.

Implementation references: NAudio v2.2.1 WasapiOut and MMDeviceEnumerator
(source), Microsoft System.Speech SetOutputToWaveStream. Speech uses an
in-memory wave stream, not a saved file, for explicit output selection.
Real Echo pairing, audible playback, disconnect and acoustic behavior still
require Ferngrotto hardware evidence. Echo is optional and does not block the
core installer or local speech/music path.

## Shared native/browser microphone lease (protocol foundation)

The relay owns one exclusive expiring listening lease per runtime. Authenticated
GET /api/listening reports the active source (browser, windows or null) and
remaining milliseconds, never the lease secret. POST /api/listening/acquire
accepts a random per-client UUID and source; contention returns 409. Renew and
release require the exact client ID, source and lease ID. The authenticated
/api/listening/command route also requires the current lease and the existing
command UUID/timestamp; it rejects stale or competing speech before routing.
All grants include bootId. Lease TTL is 15 seconds, measured by a monotonic clock.
Clients must acquire before opening a microphone, renew at most every five
seconds, stop locally before expiry (including suspended/background tabs), and
release only after capture/recognition stops. No automatic takeover. Pause,
logout, role loss, transport failure or restart must stop capture and discard
late recognition. The existing typed route remains available; **this server
foundation alone does not enforce capture ownership until both clients adopt
it**. Browser capture must not silently use cloud speech recognition. No audio
payloads, cloud account, public relay or credentials added by this change.

Native Windows capture and wake now acquire the relay lease before opening a microphone. The heartbeat renews every four seconds, fails closed on network/identity errors, uses a conservative local deadline and discards recognition after ownership loss. Push-to-talk releases after recognition; explicitly reviewed text uses the typed command path. Automatically routed wake commands use the leased speech route; failed automatic dispatch is not replayed as typed input. The relay must be reachable for microphone capture, but typed input remains available. Browser adoption is still required for cross-client exclusivity.

## Saved account commands

With a Kind Robots account connected, "Serendipity: run <phrase>" reads the
account's saved commands fresh from Projects > Serendipity > Commands
(GET /api/serendipity/commands, same session credential and account binding as
the agent queue). Phrases are normalized exactly as Kind Robots saves them.
Only the allowlisted actions run: show the agent queue, open a delegate draft
for review and explicit confirmation, or send the matching butterflies or
animations command to the relay (through the speech lease when spoken). An
unknown, invalid or unreadable alias is reported on screen and never sent to
the relay. A foreign account or denied session disconnects the account link.

## Automatic delivery of queued local text replies

A confirmed queued TextJob is followed automatically through the original
request receipt. The client uses authenticated loopback GET requests only,
validates the matching job ID and confirmation status, and waits for up to
135 seconds after the initial receipt. The queue acknowledgement is not
spoken as an answer; only a completed reply is spoken if Speak replies is on.
Stop audio / turn, mute, closing, or microphone lease loss cancels delivery
and suppresses stale speech. No canceled or expired request is automatically
resubmitted; its durable TextJob remains in Kind Robots for inspection.
Automatically routed wake turns retain their renewable microphone lease while
capture is stopped, through the response and quiet interval. Typed replies
acquire the relay's exclusive playback lease before speaking; contention or
transport failure retains the transcript rather than playing over another
listener. Real microphone/audio and GPU latency remain hardware tests.
