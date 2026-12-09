<#
.SYNOPSIS
    1-line installer for NekoHub on a second Windows laptop/PC (Peer Node).
.DESCRIPTION
    Downloads the latest prebuilt NekoHub binary & native zero-console supervisor from GitHub Releases,
    configures background auto-start bound to 0.0.0.0:7420 (accessible over Wi-Fi LAN or Tailscale),
    and prints + copies the ready-to-paste Pair URL for Laptop #1's Devices panel.
.EXAMPLE
    irm https://raw.githubusercontent.com/meiiie/neko-hub/main/tools/install-peer.ps1 | iex
#>
param(
    [int]$Port = 7420,
    [string]$Label = $env:COMPUTERNAME,
    [string]$Repo = "meiiie/neko-hub",
    [string]$DownloadUrl = "",
    [string]$ServiceDownloadUrl = ""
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
Write-Host "=== NekoHub Peer Installer (Laptop #2) ===" -ForegroundColor Cyan
Write-Host "Install folder : $HubRoot"
Write-Host "Node label     : $Label"
Write-Host "Bind address   : 0.0.0.0:$Port"
Write-Host ""

foreach ($t in @("NekoHub-Server", "GravityHub-Server")) {
    Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -Filter "Name='nekohub-service.exe'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='nekohub.exe' OR Name='gravity-hub.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -notlike "*sidecar-bridge*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 600

if ([string]::IsNullOrWhiteSpace($DownloadUrl)) {
    $DownloadUrl = "https://github.com/$Repo/releases/latest/download/nekohub-windows-x86_64.exe"
}
if ([string]::IsNullOrWhiteSpace($ServiceDownloadUrl)) {
    $ServiceDownloadUrl = "https://github.com/$Repo/releases/latest/download/NekoHubSetup.exe"
}
Write-Host "[1/4] Downloading nekohub.exe & native service supervisor..." -ForegroundColor Yellow
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -Uri $DownloadUrl -OutFile "$ExePath.tmp" -UseBasicParsing
if (-not (Test-Path "$ExePath.tmp") -or (Get-Item "$ExePath.tmp").Length -lt 1000000) {
    throw "Download failed or binary appears truncated at $ExePath"
}
Move-Item -Force "$ExePath.tmp" $ExePath

Invoke-WebRequest -Uri $ServiceDownloadUrl -OutFile "$ServiceExePath.tmp" -UseBasicParsing
if (-not (Test-Path "$ServiceExePath.tmp") -or (Get-Item "$ServiceExePath.tmp").Length -lt 100000) {
    throw "Download failed for native service supervisor at $ServiceExePath"
}
Move-Item -Force "$ServiceExePath.tmp" $ServiceExePath
Write-Host "      Saved ($([math]::Round((Get-Item $ExePath).Length / 1MB, 1)) MB)" -ForegroundColor Green

Write-Host "[2/4] Configuring native background service & auto-start..." -ForegroundColor Yellow
$safeLabel = $Label.Replace('"', '')
$svcArgs = "--supervise --port $Port --data-dir `"$HubRoot`" --profile-label `"$safeLabel`""

$action = New-ScheduledTaskAction -Execute $ServiceExePath -Argument $svcArgs
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "NekoHub-Server" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Unregister-ScheduledTask -TaskName "GravityHub-Server" -Confirm:$false -ErrorAction SilentlyContinue

Write-Host "[3/4] Starting NekoHub-Server & checking firewall..." -ForegroundColor Yellow
try {
    $existingRule = Get-NetFirewallRule -DisplayName "NekoHub Server ($Port)" -ErrorAction SilentlyContinue
    if (-not $existingRule) {
        New-NetFirewallRule -DisplayName "NekoHub Server ($Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -ErrorAction Stop | Out-Null
        Write-Host "      Windows Firewall TCP/$Port opened." -ForegroundColor Green
    }
} catch {
    Write-Host "      (Note) Run PowerShell as Admin once if Laptop #1 cannot reach port $Port over LAN:" -ForegroundColor DarkYellow
    Write-Host "      New-NetFirewallRule -DisplayName 'NekoHub Server' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow" -ForegroundColor DarkGray
}

Start-ScheduledTask -TaskName "NekoHub-Server"

$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 400
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/healthz" -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { $ready = $true; break }
    } catch {}
}
if (-not $ready) {
    throw "NekoHub-Server did not respond on http://127.0.0.1:$Port/healthz"
}

Write-Host "[4/4] Ready! Generating Pair URL..." -ForegroundColor Green
$token = (Get-Content $TokenPath -Raw).Trim()
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    Select-Object -ExpandProperty IPAddress -Unique

$tailscaleIp = $ips | Where-Object { $_ -like "100.*" } | Select-Object -First 1
$lanIp = $ips | Where-Object { $_ -notlike "100.*" } | Select-Object -First 1
$primaryIp = if ($tailscaleIp) { $tailscaleIp } elseif ($lanIp) { $lanIp } else { "127.0.0.1" }
$primaryUrl = "http://${primaryIp}:${Port}/#token=$token"

try { Set-Clipboard -Value $primaryUrl } catch {}

Write-Host ""
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " NekoHub Peer Node is LIVE on $Label!" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
if ($lanIp) {
    Write-Host " Same Wi-Fi (LAN) Pair URL : http://${lanIp}:${Port}/#token=$token"
}
if ($tailscaleIp) {
    Write-Host " Tailscale (Any Wi-Fi/4G)  : http://${tailscaleIp}:${Port}/#token=$token"
}
Write-Host ""
Write-Host " Copied to clipboard -> Paste into Laptop #1 > Da may & Tai khoan > Them vao Fleet!" -ForegroundColor Yellow
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host ""
