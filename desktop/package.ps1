# Build a private installable package from a published Windows executable.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PublishedDirectory,
    [Parameter(Mandatory = $true)][string]$OutputDirectory,
    [Parameter(Mandatory = $true)][ValidatePattern('^[a-f0-9]{40}$')][string]$SourceCommit
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw -LiteralPath (Join-Path $repo 'package.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+([.-][A-Za-z0-9.-]+)?$') { throw 'Invalid package version.' }
$sdk = (& dotnet --version | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or -not $sdk) { throw 'Cannot identify .NET SDK.' }
$exe = Join-Path $PublishedDirectory 'Serendipity.Windows.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Published executable missing.' }
$label = "Serendipity-$version-win-x64-$($SourceCommit.Substring(0,12))"
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$zip = Join-Path $OutputDirectory "$label.zip"
if (Test-Path -LiteralPath $zip) { throw 'Artifact already exists; use a clean output directory.' }
$stage = Join-Path ([IO.Path]::GetTempPath()) ("serendipity-package-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    Copy-Item -LiteralPath $exe -Destination $stage
    foreach ($file in @('install.ps1', 'uninstall.ps1', 'README.md')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $stage
    }
    $hashes = [ordered]@{}
    foreach ($file in @('Serendipity.Windows.exe', 'install.ps1', 'uninstall.ps1', 'README.md')) {
        $hashes[$file] = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $stage $file)).Hash.ToLowerInvariant()
    }
    [ordered]@{ schemaVersion = 1; version = $version; sourceCommit = $SourceCommit;
        runtime = 'win-x64'; dotnetSdk = $sdk; sha256 = $hashes } |
        ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $stage 'manifest.json') -Encoding UTF8
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
    "$digest  $label.zip" | Set-Content -LiteralPath "$zip.sha256" -Encoding ascii
    Write-Host "Packaged $label"
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
