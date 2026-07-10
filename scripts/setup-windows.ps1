[CmdletBinding()]
param(
  [string]$TaskName = 'PM2 Resurrect',
  [ValidateRange(0, 300)]
  [int]$DelaySeconds = 20
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$nodeModulesPath = Join-Path $repoRoot 'node_modules'
$tsxPath = Join-Path $nodeModulesPath 'tsx\dist\cli.mjs'
$innerSetupPath = Join-Path $PSScriptRoot 'setup-windows-pm2.ps1'

function Get-ExecutableCommand {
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

  throw "Could not find any of these commands on PATH: $($Names -join ', ')"
}

$nodePath = Get-ExecutableCommand -Names @('node.exe', 'node')
$npmPath = Get-ExecutableCommand -Names @('npm.cmd', 'npm')
$powershellPath = Join-Path $PSHOME 'powershell.exe'

function Test-WindowsNodeModules {
  if (-not (Test-Path $tsxPath)) {
    return $false
  }

  Push-Location $repoRoot
  try {
    & $nodePath -e "require('esbuild').transformSync('const value = 1', { loader: 'js' })" *> $null
    return $LASTEXITCODE -eq 0
  }
  catch {
    return $false
  }
  finally {
    Pop-Location
  }
}

if (-not (Test-WindowsNodeModules)) {
  Write-Host 'Node dependencies are missing or were installed for another operating system.'
  Write-Host 'Rebuilding node_modules for Windows...'

  if (Test-Path $nodeModulesPath) {
    Remove-Item -Path $nodeModulesPath -Recurse -Force
  }

  Push-Location $repoRoot
  try {
    if (Test-Path (Join-Path $repoRoot 'package-lock.json')) {
      & $npmPath ci
    }
    else {
      & $npmPath install
    }

    if ($LASTEXITCODE -ne 0) {
      throw "Dependency installation failed with exit code $LASTEXITCODE"
    }
  }
  finally {
    Pop-Location
  }
}

if (-not (Test-WindowsNodeModules)) {
  throw 'Windows Node dependency verification still fails after reinstalling node_modules.'
}

& $powershellPath `
  -NoProfile `
  -ExecutionPolicy Bypass `
  -File $innerSetupPath `
  -TaskName $TaskName `
  -DelaySeconds $DelaySeconds

exit $LASTEXITCODE
