# Per-user install. Copies only the published executable; no service, admin rights or auto-start.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$PublishedDirectory
)
$ErrorActionPreference = 'Stop'
$source = Join-Path $PublishedDirectory 'Serendipity.Windows.exe'
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Published Serendipity executable missing.' }
$target = Join-Path $env:LOCALAPPDATA 'KindRobots\Serendipity'
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$shortcut = Join-Path $programs 'Serendipity.lnk'
$installed = Join-Path $target 'Serendipity.Windows.exe'
if (Test-Path -LiteralPath $target) {
    $item = Get-Item -LiteralPath $target
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Install directory is not a normal directory.'
    }
}
New-Item -ItemType Directory -Path $target -Force | Out-Null
if (Test-Path -LiteralPath $installed) {
    if ((Get-Item -LiteralPath $installed).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Existing executable is a reparse point.'
    }
}
Copy-Item -LiteralPath $source -Destination $installed -Force
New-Item -ItemType Directory -Path $programs -Force | Out-Null
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
$link.TargetPath = $installed
$link.WorkingDirectory = $target
$link.Description = 'Private local Serendipity assistant'
$link.Save()
Write-Host 'Installed Serendipity for this Windows user. Start it from the Start menu.'
