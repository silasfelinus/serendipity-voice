[CmdletBinding()]
param(
  [string]$TaskName = 'PM2 Resurrect',
  [ValidateRange(0, 300)]
  [int]$DelaySeconds = 20
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$ecosystemPath = Join-Path $repoRoot 'ecosystem.config.cjs'
$tsxPath = Join-Path $repoRoot 'node_modules\tsx\dist\cli.mjs'
$pm2Home = Join-Path $env:USERPROFILE '.pm2'
$startupLog = Join-Path $pm2Home 'startup.log'

function Find-ExecutableCommand {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$Names
  )

  foreach ($name in $Names) {
    $command = Get-Command $name -ErrorAction SilentlyContinue
    if ($command) {
      return $command.Source
    }
  }

  return $null
}

function Get-ExecutableCommand {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$Names
  )

  $path = Find-ExecutableCommand -Names $Names
  if ($path) {
    return $path
  }

  throw "Could not find any of these commands on PATH: $($Names -join ', ')"
}

function Find-InstalledCloudflared {
  $path = Find-ExecutableCommand -Names @('cloudflared.exe', 'cloudflared')
  if ($path) {
    return $path
  }

  $candidatePaths = @(
    (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\cloudflared.exe'),
    (Join-Path $env:ProgramFiles 'cloudflared\cloudflared.exe')
  )

  if (${env:ProgramFiles(x86)}) {
    $candidatePaths += Join-Path ${env:ProgramFiles(x86)} 'cloudflared\cloudflared.exe'
  }

  foreach ($candidatePath in $candidatePaths) {
    if (Test-Path $candidatePath) {
      return (Resolve-Path $candidatePath).Path
    }
  }

  $wingetPackages = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  if (Test-Path $wingetPackages) {
    $packageExecutable = Get-ChildItem `
      -Path $wingetPackages `
      -Filter 'cloudflared.exe' `
      -File `
      -Recurse `
      -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match 'Cloudflare\.cloudflared' } |
      Select-Object -First 1

    if ($packageExecutable) {
      return $packageExecutable.FullName
    }
  }

  return $null
}

function Install-Cloudflared {
  $wingetPath = Find-ExecutableCommand -Names @('winget.exe', 'winget')
  if (-not $wingetPath) {
    throw @"
Cloudflared is not installed and WinGet is unavailable.
Install the Windows 64-bit cloudflared executable from Cloudflare, then rerun:
  npm run setup:windows
You can also set CLOUDFLARED_BIN in .env to the full cloudflared.exe path.
"@
  }

  Write-Host 'Cloudflared was not found. Installing Cloudflare.cloudflared with WinGet...'
  & $wingetPath install `
    --id Cloudflare.cloudflared `
    --exact `
    --source winget `
    --accept-source-agreements `
    --accept-package-agreements `
    --silent `
    --disable-interactivity

  if ($LASTEXITCODE -ne 0) {
    throw "WinGet could not install Cloudflare.cloudflared (exit code $LASTEXITCODE)."
  }

  $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = "$machinePath;$userPath"

  $installedPath = Find-InstalledCloudflared
  if (-not $installedPath) {
    throw @"
WinGet reported success, but cloudflared.exe could not be located.
Open a new PowerShell window and rerun:
  npm run setup:windows
"@
  }

  return $installedPath
}

function Get-ConfiguredCloudflared {
  $envPath = Join-Path $repoRoot '.env'

  if (Test-Path $envPath) {
    foreach ($line in Get-Content $envPath) {
      if ($line -match '^\s*CLOUDFLARED_BIN\s*=\s*(.+?)\s*$') {
        $value = $Matches[1].Trim().Trim('"').Trim("'")
        if ($value) {
          if (Test-Path $value) {
            return (Resolve-Path $value).Path
          }

          $configuredCommand = Find-ExecutableCommand -Names @($value)
          if ($configuredCommand) {
            return $configuredCommand
          }

          throw "CLOUDFLARED_BIN is set in .env, but it cannot be found: $value"
        }
      }
    }
  }

  $installedPath = Find-InstalledCloudflared
  if ($installedPath) {
    return $installedPath
  }

  return Install-Cloudflared
}

if (-not (Test-Path $ecosystemPath)) {
  throw "Missing PM2 ecosystem file: $ecosystemPath"
}

$pm2Path = Get-ExecutableCommand -Names @('pm2.cmd', 'pm2')
$npmPath = Get-ExecutableCommand -Names @('npm.cmd', 'npm')
$cloudflaredPath = Get-ConfiguredCloudflared

# Pin the absolute executable path into the PM2 environment. This avoids relying
# on a newly changed Windows PATH and survives `pm2 save` / `pm2 resurrect`.
$env:CLOUDFLARED_BIN = $cloudflaredPath

if (-not (Test-Path $tsxPath)) {
  Write-Host 'Installing serendipity-voice dependencies...'
  Push-Location $repoRoot
  try {
    & $npmPath install
    if ($LASTEXITCODE -ne 0) {
      throw "npm install failed with exit code $LASTEXITCODE"
    }
  }
  finally {
    Pop-Location
  }
}

Write-Host 'Starting or refreshing Serendipity PM2 processes...'
Push-Location $repoRoot
try {
  & $pm2Path startOrReload $ecosystemPath --update-env
  if ($LASTEXITCODE -ne 0) {
    throw "pm2 startOrReload failed with exit code $LASTEXITCODE"
  }

  & $pm2Path save
  if ($LASTEXITCODE -ne 0) {
    throw "pm2 save failed with exit code $LASTEXITCODE"
  }
}
finally {
  Pop-Location
}

New-Item -ItemType Directory -Path $pm2Home -Force | Out-Null

$escapedPm2Path = $pm2Path.Replace("'", "''")
$escapedStartupLog = $startupLog.Replace("'", "''")
$startupCommand = "Start-Sleep -Seconds $DelaySeconds; & '$escapedPm2Path' resurrect *>> '$escapedStartupLog'"
$encodedCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($startupCommand))
$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$powershellPath = Join-Path $PSHOME 'powershell.exe'

$action = New-ScheduledTaskAction `
  -Execute $powershellPath `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encodedCommand"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
$principal = New-ScheduledTaskPrincipal `
  -UserId $currentUser `
  -LogonType Interactive `
  -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Principal $principal `
  -Settings $settings `
  -Description 'Restore the saved PM2 process list after Windows logon.' `
  -Force | Out-Null

Write-Host ''
Write-Host "Windows startup task installed: $TaskName"
Write-Host "PM2 executable: $pm2Path"
Write-Host "Cloudflared executable: $cloudflaredPath"
Write-Host "Startup log: $startupLog"
Write-Host 'The task restores every process in the saved PM2 list after logon.'
Write-Host ''

& $pm2Path status
