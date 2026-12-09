<#
.SYNOPSIS
    1-line installer for NekoHub on Windows (`nekohub.exe` + native zero-console `nekohub-service.exe`).
.DESCRIPTION
    Downloads the latest prebuilt `nekohub.exe` and zero-console native supervisor from GitHub Releases,
    adds `%USERPROFILE%\.nekohub\bin` to User PATH, optionally pairs directly to NekoHub Cloud Relay,
    configures Windows Task Scheduler auto-start without VBScript, and opens NekoHub.
.EXAMPLE
    irm https://nekohub.holilihu.online/install.ps1 | iex
#>
param(
    [int]$Port = 7420,
    [string]$Label = $env:COMPUTERNAME,
    [string]$Repo = "meiiie/neko-hub",
    [string]$DownloadUrl = "",
    [string]$ServiceDownloadUrl = "",
    [string]$RelayUrl = "https://nekohub.holilihu.online",
    [string]$SetupKey = "",
    [switch]$NoOpenBrowser
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$HubRoot = Join-Path $env:USERPROFILE ".nekohub"
$BinDir = Join-Path $HubRoot "bin"
$LogDir = Join-Path $HubRoot "logs"
$ExePath = Join-Path $BinDir "nekohub.exe"
$ServiceExePath = Join-Path $BinDir "nekohub-service.exe"
$TokenPath = Join-Path $HubRoot "auth.token"

New-Item -ItemType Directory -Force -Path $BinDir, $LogDir | Out-Null

Write-Host ""
Write-Host "=== NekoHub Installer (Windows) ===" -ForegroundColor Cyan
Write-Host "Install folder : $BinDir"
Write-Host "Computer name  : $Label"
Write-Host "Local endpoint : http://127.0.0.1:$Port"
Write-Host ""

# 1. Stop any previous NekoHub / legacy GravityHub instance cleanly (never touch sidecar-bridge)
foreach ($t in @("NekoHub-Server", "GravityHub-Server")) {
    Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -Filter "Name='nekohub-service.exe'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='nekohub.exe' OR Name='gravity-hub.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -notlike "*sidecar-bridge*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 600

# 2. Download prebuilt nekohub.exe & native zero-console supervisor from GitHub Releases
if ([string]::IsNullOrWhiteSpace($DownloadUrl)) {
    $DownloadUrl = "https://github.com/$Repo/releases/latest/download/nekohub-windows-x86_64.exe"
}
if ([string]::IsNullOrWhiteSpace($ServiceDownloadUrl)) {
    $ServiceDownloadUrl = "https://github.com/$Repo/releases/latest/download/NekoHubSetup.exe"
}
Write-Host "[1/4] Downloading latest nekohub.exe & native service supervisor..." -ForegroundColor Yellow
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$TmpExe = "$ExePath.tmp"
Remove-Item -Force -ErrorAction SilentlyContinue $TmpExe
Invoke-WebRequest -Uri $DownloadUrl -OutFile $TmpExe -UseBasicParsing
if (-not (Test-Path $TmpExe) -or (Get-Item $TmpExe).Length -lt 1000000) {
    throw "Download failed or binary appears truncated at $TmpExe"
}
if (Test-Path $ExePath) {
    $old = Join-Path $BinDir "nekohub.old.exe"
    Remove-Item -Force -ErrorAction SilentlyContinue $old
    Move-Item -Force $ExePath $old -ErrorAction SilentlyContinue
}
Move-Item -Force $TmpExe $ExePath

$TmpSvc = "$ServiceExePath.tmp"
Remove-Item -Force -ErrorAction SilentlyContinue $TmpSvc
Invoke-WebRequest -Uri $ServiceDownloadUrl -OutFile $TmpSvc -UseBasicParsing
if (-not (Test-Path $TmpSvc) -or (Get-Item $TmpSvc).Length -lt 100000) {
    throw "Download failed for native service supervisor at $TmpSvc"
}
if (Test-Path $ServiceExePath) {
    $oldSvc = Join-Path $BinDir "nekohub-service.old.exe"
    Remove-Item -Force -ErrorAction SilentlyContinue $oldSvc
    Move-Item -Force $ServiceExePath $oldSvc -ErrorAction SilentlyContinue
}
Move-Item -Force $TmpSvc $ServiceExePath
Write-Host "      Saved ($([math]::Round((Get-Item $ExePath).Length / 1MB, 1)) MB)" -ForegroundColor Green

# Add $BinDir to User PATH so `nekohub` works in any terminal
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$BinDir*") {
    $newPath = if ([string]::IsNullOrWhiteSpace($userPath)) { $BinDir } else { "$userPath;$BinDir" }
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    $env:Path = "$env:Path;$BinDir"
}

# 3. Optional zero-code Cloud Relay auto-pairing when invoked with a one-time SetupKey
if (-not [string]::IsNullOrWhiteSpace($SetupKey)) {
    Write-Host "[2/4] Connecting this computer to NekoHub Cloud ($RelayUrl)..." -ForegroundColor Yellow
    & $ExePath connect --key $SetupKey --relay $RelayUrl --name $Label --data-dir $HubRoot
    if ($LASTEXITCODE -ne 0) {
        throw "Cloud Relay setup key pairing failed. Request a fresh command from $RelayUrl."
    }
} else {
    Write-Host "[2/4] Configuring native background service & logon auto-start..." -ForegroundColor Yellow
}

# 4. Register native zero-console Scheduled Task (zero VBScript)
$safeLabel = $Label.Replace('"', '')
$logFile = Join-Path $LogDir "nekohub.log"
$svcArgs = "--supervise --port $Port --data-dir `"$HubRoot`" --profile-label `"$safeLabel`""

$action = New-ScheduledTaskAction -Execute $ServiceExePath -Argument $svcArgs
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "NekoHub-Server" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Unregister-ScheduledTask -TaskName "GravityHub-Server" -Confirm:$false -ErrorAction SilentlyContinue

Write-Host "[3/4] Starting NekoHub-Server..." -ForegroundColor Yellow
try {
    $existingRule = Get-NetFirewallRule -DisplayName "NekoHub Server ($Port)" -ErrorAction SilentlyContinue
    if (-not $existingRule) {
        New-NetFirewallRule -DisplayName "NekoHub Server ($Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -ErrorAction Stop | Out-Null
    }
} catch {}

Start-ScheduledTask -TaskName "NekoHub-Server"

$ready = $false
for ($i = 0; $i -lt 35; $i++) {
    Start-Sleep -Milliseconds 400
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/healthz" -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { $ready = $true; break }
    } catch {}
}
if (-not $ready) {
    throw "NekoHub did not respond on http://127.0.0.1:$Port/healthz — check $logFile"
}

Write-Host "[4/4] NekoHub is LIVE!" -ForegroundColor Green
$token = (Get-Content $TokenPath -Raw).Trim()
$localUrl = "http://127.0.0.1:${Port}/?welcome=1#token=$token"

Write-Host ""
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " NekoHub is LIVE on $Label!" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " Local URL   : $localUrl"
if (-not [string]::IsNullOrWhiteSpace($SetupKey)) {
    Write-Host " Cloud URL   : $RelayUrl (online now — open from phone/4G!)" -ForegroundColor Green
} else {
    Write-Host " Cloud Relay : Run `nekohub login` anytime for 4G/phone access" -ForegroundColor Yellow
}
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host ""

if (-not $NoOpenBrowser -and [string]::IsNullOrWhiteSpace($SetupKey)) {
    Start-Process $localUrl
}
