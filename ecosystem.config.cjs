// pm2 process file for the Serendipity home relay agent.
//
// Run on the machine that sits next to your Stable Diffusion server (the box
// that can reach A1111 on localhost). pm2 keeps it alive across crashes and
// reboots so the art queue drains without hand-cranking.
//
//   npm install -g pm2        # once
//   npm install               # in this repo
//   cp .env.example .env      # then fill in the values below (or export them)
//   pm2 start ecosystem.config.cjs
//   pm2 save && pm2 startup   # persist across reboots (follow the printed cmd)
//   pm2 logs serendipity-relay
//
// Env the relay needs (see .env.example): SERENDIPITY_KR_SERVICE_TOKEN (admin
// token), SERENDIPITY_KIND_ROBOTS_BASE_URL, SERENDIPITY_A1111_URL,
// SERENDIPITY_RELAY_USER_ID (the service user's id on KR).

module.exports = {
  apps: [
    {
      name: 'serendipity-relay',
      script: 'npm',
      args: 'run relay',
      cwd: __dirname,
      autorestart: true,
      // Back off if it crash-loops (e.g. SD server not up yet).
      restart_delay: 5000,
      max_restarts: 50,
      env: {
        // Prefer a real .env / exported vars; these are inert placeholders.
        SERENDIPITY_RELAY_AGENT_ID: 'serendipity-relay',
        SERENDIPITY_A1111_URL: 'http://127.0.0.1:7860',
      },
    },
  ],
}
