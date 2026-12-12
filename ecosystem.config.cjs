const path = require('node:path')

const tsxCli = path.join(__dirname, 'node_modules', 'tsx', 'dist', 'cli.mjs')

module.exports = {
  apps: [
    {
      name: 'serendipity-voice',
      cwd: __dirname,
      script: tsxCli,
      args: 'src/dev-web-server.ts',
      interpreter: process.execPath,
      instances: 1,
      exec_mode: 'fork',
      windowsHide: true,
      autorestart: true,
      restart_delay: 2000,
      max_restarts: 10,
      time: true,
    },
  ],
}
