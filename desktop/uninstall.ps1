# Removes only the installed app executable and its Start menu shortcut.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$target = Join-Path $env:LOCALAPPDATA 'KindRobots\Serendipity'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Serendipity.lnk'
if (Test-Path -LiteralPath $target) {
    $item = Get-Item -LiteralPath $target
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Install directory is not a normal directory.'
    }
    $installed = Join-Path $target 'Serendipity.Windows.exe'
    if (Test-Path -LiteralPath $installed) {
        if ((Get-Item -LiteralPath $installed).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Existing executable is a reparse point.'
        }
        Remove-Item -LiteralPath $installed
    }
    if (@(Get-ChildItem -LiteralPath $target -Force).Count -eq 0) {
        Remove-Item -LiteralPath $target
    }
}
if (Test-Path -LiteralPath $shortcut) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($shortcut)
    if ($link.TargetPath -eq (Join-Path $target 'Serendipity.Windows.exe')) {
        Remove-Item -LiteralPath $shortcut
    }
}
Write-Host 'Serendipity application removed. Unrelated files and PM2 services were left alone.'
