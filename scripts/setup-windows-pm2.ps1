# Legacy automatic startup retired; t-021 owns the scoped host cutover.
[CmdletBinding()]
param([string]$TaskName = 'PM2 Resurrect', [int]$DelaySeconds = 20)
Write-Host 'Legacy automatic startup retired. Use npm run dev:web for local testing.'
exit 1
