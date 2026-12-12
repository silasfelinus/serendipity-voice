# Optional owner-approved per-user recovery hook; no shared startup mutation.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory = $true)][string]$Pm2Home,
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$homePath = (Resolve-Path -LiteralPath $Pm2Home).Path
$repo = Split-Path -Parent $PSScriptRoot
$setup = Join-Path $PSScriptRoot 'setup-windows-pm2.ps1'
$userName = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskName = 'KindRobots Serendipity Voice Recovery'
$exe = Join-Path $PSHOME 'powershell.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Run from Windows PowerShell 5.1.' }
# Reject characters that could alter the quoted command arguments.
if ($setup.Contains('"') -or $homePath.Contains('"')) { throw 'Invalid recovery path.' }
$arguments = '-NoProfile -NonInteractive -File "' + $setup + '" -Pm2Home "' + $homePath + '" -Apply -WaitSeconds 120'
$existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
if ($existing) {
    $actions = @($existing.Actions)
    $triggers = @($existing.Triggers)
    if ($actions.Count -ne 1 -or $actions[0].Execute -ne $exe -or
        $actions[0].Arguments -ne $arguments -or $actions[0].WorkingDirectory -ne $repo -or
        $existing.Principal.UserId -ne $userName -or
        $triggers.Count -ne 1 -or $triggers[0].UserId -ne $userName) {
        throw 'Existing recovery task differs; no overwrite. Review it explicitly.'
    }
    Write-Host 'Matching Serendipity recovery task already exists.'
    return
}
if (-not $Apply) {
    Write-Host 'No recovery task installed. Use -Apply only after verifying the existing PM2 startup owner.'
    return
}
# Verify the live owner and scoped setup before registering future recovery.
& $setup -Pm2Home $homePath
if (-not $PSCmdlet.ShouldProcess($taskName, 'Register only Serendipity logon recovery')) { return }
$action = New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $userName
$principal = New-ScheduledTaskPrincipal -UserId $userName -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
Write-Host 'Registered only Serendipity logon recovery. Existing PM2 startup and dump unchanged.'
