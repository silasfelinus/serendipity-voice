// Read PM2's private inventory; emit only the allowlisted safety metadata.
async function main() {
  try {
    let input = ''
    process.stdin.setEncoding('utf8')
    for await (const chunk of process.stdin) input += chunk
    const rows = JSON.parse(input.replace(/^\uFEFF/, ''))
    if (!Array.isArray(rows)) throw new Error()
    const safe = rows.map((row) => {
      const env = row?.pm2_env
      if (
        typeof row?.name !== 'string' ||
        !Number.isSafeInteger(row.pm_id) || row.pm_id < 0 ||
        !Number.isSafeInteger(row.pid) || row.pid < 0 ||
        typeof env?.status !== 'string' ||
        typeof env.pm_cwd !== 'string' ||
        typeof env.pm_exec_path !== 'string'
      ) throw new Error()
      return {
        name: row.name,
        pm_id: row.pm_id,
        pid: row.pid,
        pm2_env: {
          status: env.status,
          pm_cwd: env.pm_cwd,
          pm_exec_path: env.pm_exec_path,
        },
      }
    })
    // ASCII JSON avoids Windows PowerShell's native stdout encoding ambiguity.
    process.stdout.write(JSON.stringify(safe).replace(/[\u007f-\uffff]/g,
      (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')))
  } catch {
    // Never print the raw PM2 JSON or parser errors: both can contain secrets.
    process.exitCode = 1
  }
}
void main()
