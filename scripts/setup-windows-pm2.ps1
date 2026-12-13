# Scoped owner-run cutover. Never start PM2 intentionally, save its dump,
# replace its startup owner, stop a tunnel, or touch neighboring apps.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory = $true)][string]$Pm2Home,
    [switch]$Apply,
    [switch]$RestartVoice,
    [ValidateRange(0, 180)][int]$WaitSeconds = 0
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$homePath = (Resolve-Path -LiteralPath $Pm2Home).Path
$pidFile = Join-Path $homePath 'pm2.pid'
function Get-DaemonId {
    $number = 0
    if (-not (Test-Path -LiteralPath $pidFile -PathType Leaf)) { return 0 }
    if (-not [int]::TryParse((Get-Content -LiteralPath $pidFile -TotalCount 1).Trim(), [ref]$number)) { return 0 }
    if ($number -le 0) { return 0 }
    $process = Get-Process -Id $number -ErrorAction SilentlyContinue
    if (-not $process -or $process.ProcessName -ne 'node') { return 0 }
    return $number
}
$until = [DateTime]::UtcNow.AddSeconds($WaitSeconds)
do {
    $daemonId = Get-DaemonId
    if ($daemonId -gt 0) { break }
    if ([DateTime]::UtcNow -ge $until) { throw 'Existing PM2 daemon unavailable. Start it through its established owner, not this script.' }
    Start-Sleep -Seconds 2
} while ($true)
$pm2 = (Get-Command pm2.cmd -ErrorAction Stop).Source
$node = (Get-Command node.exe -ErrorAction Stop).Source
$oldHome = $env:PM2_HOME
$env:PM2_HOME = $homePath
function Assert-Daemon {
    if ((Get-DaemonId) -ne $daemonId) { throw 'Existing PM2 daemon changed; aborting.' }
}
function Get-Apps {
    Assert-Daemon
    # The raw inventory can contain secrets; never emit it or parse errors.
    $raw = & $pm2 jlist 2>$null | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'PM2 inventory unavailable.' }
    Assert-Daemon
    # Node accepts case-distinct environment keys that PowerShell 5.1 rejects.
    # Only pass the process metadata needed for safety checks to PowerShell.
    $previousEncoding = $OutputEncoding
    try {
        $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
        $safe = $raw | & $node (Join-Path $PSScriptRoot 'pm2-inventory.cjs') 2>$null | Out-String
        if ($LASTEXITCODE -ne 0) { throw 'PM2 inventory invalid.' }
        $apps = @($safe | ConvertFrom-Json)
    } catch { throw 'PM2 inventory invalid.' }
    finally { $OutputEncoding = $previousEncoding }
    Assert-Daemon
    return $apps
}
function Assert-Neighbors($apps) {
    foreach ($name in @('kr-relay','kr-download','kr-ollama','comfyui')) {
        if (@($apps | Where-Object { $_.name -eq $name }).Count -ne 1) {
            throw "Expected shared PM2 app not uniquely identified: $name"
        }
    }
}
# tsx may launch the actual Node listener as a child of its PM2 PID.
function Test-VoiceProcess([int]$candidate, [int]$root) {
    if ($candidate -le 0 -or $root -le 0) { return $false }
    $seen = @{}
    for ($depth = 0; $depth -lt 8; $depth++) {
        if ($candidate -eq $root) { return $true }
        if ($candidate -le 0 -or $seen.ContainsKey($candidate)) { return $false }
        $seen[$candidate] = $true
        $child = Get-CimInstance Win32_Process -Filter "ProcessId = $candidate" -ErrorAction Stop
        if (-not $child -or $child.Name -ne 'node.exe') { return $false }
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($child.ParentProcessId)" -ErrorAction Stop
        if (-not $parent -or $parent.CreationDate -gt $child.CreationDate) { return $false }
        $candidate = [int]$parent.ProcessId
    }
    return $false
}
function Assert-Port($voices) {
    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -eq 4173 })
    foreach ($listener in $listeners) {
        $address = $null
        if (-not [Net.IPAddress]::TryParse($listener.LocalAddress, [ref]$address) -or
            -not [Net.IPAddress]::IsLoopback($address) -or
            $voices.Count -ne 1 -or -not (Test-VoiceProcess $listener.OwningProcess $voices[0].pid)) {
            throw 'Port 4173 is occupied by a non-loopback or unverified listener.'
        }
    }
}
function Assert-Config($voice) {
    $expected = Join-Path $repo 'node_modules\tsx\dist\cli.mjs'
    if ($voice.pm2_env.pm_cwd -ne $repo -or $voice.pm2_env.pm_exec_path -ne $expected) {
        throw 'Existing voice process has a different checkout or executable. Inspect before cutover.'
    }
}
try {
    $before = @(Get-Apps)
    Assert-Neighbors $before
    $voices = @($before | Where-Object { $_.name -eq 'serendipity-voice' })
    if ($voices.Count -gt 1) { throw 'Duplicate voice processes; inspect before cutover.' }
    if (@($before | Where-Object { $_.name -eq 'serendipity-tunnel' -and $_.pm2_env.status -eq 'online' }).Count) {
        throw 'Legacy tunnel is online; separately authorized cutover required.'
    }
    if ($voices.Count -eq 1) { Assert-Config $voices[0] }
    Assert-Port $voices
    if (-not $Apply) {
        Write-Host 'Shared PM2 inventory and listener preflight passed. No changes made.'
        return
    }
    if (-not (Test-Path -LiteralPath (Join-Path $repo 'node_modules\tsx\dist\cli.mjs'))) {
        throw 'Install locked Windows Node dependencies first (npm ci).'
    }
    # Check effective credential length and the fixed desktop port, not values.
    # The runtime's own dotenv loader is used in an isolated child.
    Push-Location $repo
    try {
        & $node --import tsx --input-type=module -e "import './src/load-env.ts'; process.exit((process.env.SERENDIPITY_LOCAL_TOKEN || '').trim().length >= 32 && Number(process.env.PORT || 4173) === 4173 ? 0 : 1)" *> $null
        if ($LASTEXITCODE -ne 0) { throw 'Local credential or port configuration invalid.' }
        if ($voices.Count -eq 1 -and $voices[0].pm2_env.status -eq 'online' -and -not $RestartVoice) {
            Write-Host 'Voice already online in this checkout. No restart performed.'
            return
        }
        if (-not $PSCmdlet.ShouldProcess('serendipity-voice', 'Start or restart only voice')) { return }
        Assert-Daemon
        if ($voices.Count -eq 0) {
            & $pm2 start ecosystem.config.cjs --only serendipity-voice *> $null
        } else {
            & $pm2 restart serendipity-voice *> $null
        }
        if ($LASTEXITCODE -ne 0) { throw 'Scoped PM2 command failed.' }
    } finally { Pop-Location }
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        $after = @(Get-Apps)
        $voiceAfter = @($after | Where-Object { $_.name -eq 'serendipity-voice' })
        if ($voiceAfter.Count -eq 1 -and $voiceAfter[0].pm2_env.status -eq 'online') {
            Assert-Config $voiceAfter[0]
            Assert-Port $voiceAfter
            $bound = @(Get-NetTCPConnection -State Listen -ErrorAction Stop |
                Where-Object { $_.LocalPort -eq 4173 -and $_.LocalAddress -eq '127.0.0.1' -and (Test-VoiceProcess $_.OwningProcess $voiceAfter[0].pid) })
            if ($bound.Count -eq 1) { break }
        }
        if ([DateTime]::UtcNow -ge $deadline) { throw 'Voice loopback listener not verified.' }
        Start-Sleep -Seconds 2
    } while ($true)
    foreach ($app in @($before | Where-Object { $_.name -ne 'serendipity-voice' })) {
        $match = @($after | Where-Object { $_.pm_id -eq $app.pm_id -and $_.name -eq $app.name })
        if ($match.Count -ne 1 -or $match[0].pid -ne $app.pid -or $match[0].pm2_env.status -ne $app.pm2_env.status) {
            throw "Neighbor changed during cutover: $($app.name)"
        }
    }
    Write-Host 'One voice process and loopback port verified. Neighbor PID/status receipts unchanged. Shared dump untouched.'
} finally { $env:PM2_HOME = $oldHome }
