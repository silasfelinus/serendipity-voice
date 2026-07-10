# Serendipity runtime processes

The word **relay** currently refers to two unrelated seams. Do not run either process twice.

| PM2 process | Runs from | Purpose | Instances |
| --- | --- | --- | --- |
| `kr-relay` | `conductor/ops/home-server/relay_agent.py` | Claims Kind Robots ArtJobs, renders them with ComfyUI/A1111, uploads the image, and completes the job. | Exactly one |
| `serendipity-voice` | this repo, `src/dev-web-server.ts` | Serves the local UI and `/api/alexa`; owns the in-memory front-end command/message bus. | Exactly one |
| `serendipity-tunnel` | this repo, `src/dev-tunnel.ts` | Gives `serendipity-voice` a temporary public HTTPS `trycloudflare.com` address. | Exactly one when testing a physical Echo |

`npm run dev:web` is **not** another copy of `relay_agent.py`. It is the Serendipity HTTP runtime. You normally need one `kr-relay` and one `serendipity-voice`; add one `serendipity-tunnel` only when Alexa needs to reach the local runtime.

Do not manually run `npm run dev:web` while PM2 is already running `serendipity-voice` on the same port. The second copy will either fail with `EADDRINUSE` or create confusing split state if it uses another port.

## Windows: install and restore automatically after reboot

From PowerShell in the `serendipity-voice` folder:

```powershell
npm run setup:windows
```

The setup command is idempotent. It:

1. installs dependencies when needed;
2. verifies that PM2 and Cloudflared are available;
3. starts or refreshes `serendipity-voice` and `serendipity-tunnel` from `ecosystem.config.cjs`;
4. runs `pm2 save`, preserving the complete current PM2 list, including existing processes such as `comfyui`, `sd-webui`, and `kr-relay`;
5. registers a Windows Scheduled Task named `PM2 Resurrect` for the current user.

The Scheduled Task waits 20 seconds after Windows logon and runs `pm2 resurrect`. This restores every process saved in PM2's dump file. It does not create duplicate entries.

The task runs at user logon rather than before login. That is the appropriate behavior for an active Windows development computer where Node, PM2, Cloudflared, and the local GPU tools run in the user's environment.

Inspect the startup task and log:

```powershell
Get-ScheduledTask -TaskName 'PM2 Resurrect'
Get-Content "$HOME\.pm2\startup.log" -Tail 100
```

To replace the task later, rerun `npm run setup:windows`. To remove only the boot task:

```powershell
Unregister-ScheduledTask -TaskName 'PM2 Resurrect' -Confirm:$false
```

## PM2 setup without the Windows helper

From the `serendipity-voice` folder:

```bash
npm install
pm2 start ecosystem.config.cjs
pm2 save
```

This starts:

- `serendipity-voice` on `http://127.0.0.1:4173`
- `serendipity-tunnel`, forwarding public HTTPS traffic to port `4173`

The existing `kr-relay` process remains separate and should continue running from the conductor checkout.

Useful commands:

```bash
pm2 status
pm2 logs serendipity-voice --lines 100
pm2 logs serendipity-tunnel --lines 100
pm2 restart serendipity-voice
pm2 restart serendipity-tunnel
```

## Finding the assigned public URL

Cloudflare quick tunnels receive a new random hostname whenever the tunnel restarts. The tunnel launcher automatically writes the current Alexa endpoint to:

```text
.runtime/public-url.txt
```

It also writes structured details to:

```text
.runtime/public-url.json
```

PowerShell:

```powershell
Get-Content .runtime/public-url.txt
Get-Content .runtime/public-url.json
```

Bash:

```bash
cat .runtime/public-url.txt
cat .runtime/public-url.json
```

`public-url.txt` contains the complete endpoint to paste into the Alexa developer console, including `/api/alexa`:

```text
https://example-name.trycloudflare.com/api/alexa
```

The JSON file contains the public base URL, Alexa endpoint, local target, and assignment timestamp.

## Manual development

For local browser-only work, the tunnel is unnecessary:

```bash
npm run dev:web
```

For a physical Echo without PM2, use two terminals:

```bash
npm run dev:web
```

```bash
npm run dev:tunnel
```

The tunnel command requires `cloudflared` to be installed and available on `PATH`. Override its executable or local target in `.env` when needed:

```dotenv
CLOUDFLARED_BIN=cloudflared
SERENDIPITY_TUNNEL_TARGET=http://127.0.0.1:4173
SERENDIPITY_RUNTIME_DIR=.runtime
```
