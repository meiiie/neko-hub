/**
 * Pure installer script generators for Windows, macOS, and Linux.
 * Kept free of Cloudflare runtime imports so they run under `node --test` directly.
 */

const FALLBACK_ORIGIN = 'https://nekohub.holilihu.online';

function sanitizeOrigin(raw: string): string {
  const firstToken = raw.trim().split(/[\s"'`;|&$<>\\]/)[0] ?? '';
  try {
    const parsed = new URL(firstToken);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // fall through to safe canonical origin
  }
  return FALLBACK_ORIGIN;
}

function sanitizeSetupKey(raw: string): string {
  const match = raw.trim().match(/^[a-fA-F0-9]{1,128}/);
  return match ? match[0] : '';
}

export function renderWindowsInstallScript(origin: string, setupKey: string): string {
  const safeKey = sanitizeSetupKey(setupKey);
  const safeOrigin = sanitizeOrigin(origin);
  const connectBlock = safeKey
    ? `Write-Host "[2/4] Connecting this PC to NekoHub Cloud (${safeOrigin})..." -ForegroundColor Yellow
& $ExePath connect --key "${safeKey}" --relay "${safeOrigin}" --name $Label --data-dir $HubRoot
if ($LASTEXITCODE -ne 0) { throw "Setup key expired or invalid. Copy a fresh command from ${safeOrigin}." }`
    : `Write-Host "[2/4] Configuring native background auto-start..." -ForegroundColor Yellow`;

  const footerNote = safeKey
    ? `Write-Host " Cloud Portal : ${safeOrigin} (your PC is ONLINE now!)" -ForegroundColor Green`
    : `Write-Host " Local URL    : http://127.0.0.1:7420/?welcome=1#token=$token"
Write-Host " Cloud Relay  : Run 'nekohub login' anytime to access from your phone" -ForegroundColor Yellow`;

  const autoOpen = safeKey ? '' : `Start-Process "http://127.0.0.1:7420/?welcome=1#token=$token"`;

  return `$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$Port = 7420
$Label = $env:COMPUTERNAME
$HubRoot = Join-Path $env:USERPROFILE ".nekohub"
$BinDir = Join-Path $HubRoot "bin"
$LogDir = Join-Path $HubRoot "logs"
$ExePath = Join-Path $BinDir "nekohub.exe"
$ServiceExePath = Join-Path $BinDir "nekohub-service.exe"
$TokenPath = Join-Path $HubRoot "auth.token"

New-Item -ItemType Directory -Force -Path $BinDir, $LogDir | Out-Null
Write-Host ""
Write-Host "=== NekoHub Installer (Windows) ===" -ForegroundColor Cyan

foreach ($t in @("NekoHub-Server", "GravityHub-Server")) {
  Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -Filter "Name='nekohub-service.exe'" -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='nekohub.exe' OR Name='gravity-hub.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -notlike "*sidecar-bridge*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 600

Write-Host "[1/4] Downloading latest nekohub.exe & native service supervisor..." -ForegroundColor Yellow
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$TmpExe = "$ExePath.tmp"
$downloaded = $false
for ($try = 1; $try -le 3; $try++) {
  try {
    Remove-Item -Force -ErrorAction SilentlyContinue $TmpExe
    Invoke-WebRequest -Uri "${safeOrigin}/dl/windows" -OutFile $TmpExe -UseBasicParsing -TimeoutSec 120
    if ((Test-Path $TmpExe) -and (Get-Item $TmpExe).Length -ge 1000000) {
      if (Test-Path $ExePath) {
        $old = Join-Path $BinDir "nekohub.old.exe"
        Remove-Item -Force -ErrorAction SilentlyContinue $old
        Move-Item -Force $ExePath $old -ErrorAction SilentlyContinue
      }
      Move-Item -Force $TmpExe $ExePath
      $downloaded = $true
      break
    }
  } catch {
    if ($try -lt 3) {
      Write-Host "      Retry $try/3 after transient download error..." -ForegroundColor DarkYellow
      Start-Sleep -Seconds (2 * $try)
    } else {
      throw
    }
  }
}
if (-not $downloaded -or -not (Test-Path $ExePath)) {
  throw "Download failed at $ExePath"
}
$TmpSvc = "$ServiceExePath.tmp"
Remove-Item -Force -ErrorAction SilentlyContinue $TmpSvc
Invoke-WebRequest -Uri "${safeOrigin}/dl/setup" -OutFile $TmpSvc -UseBasicParsing -TimeoutSec 60
if ((Test-Path $TmpSvc) -and (Get-Item $TmpSvc).Length -ge 100000) {
  if (Test-Path $ServiceExePath) {
    $oldSvc = Join-Path $BinDir "nekohub-service.old.exe"
    Remove-Item -Force -ErrorAction SilentlyContinue $oldSvc
    Move-Item -Force $ServiceExePath $oldSvc -ErrorAction SilentlyContinue
  }
  Move-Item -Force $TmpSvc $ServiceExePath
} else {
  throw "Failed to download native service launcher at $ServiceExePath"
}
Write-Host "      Saved ($([math]::Round((Get-Item $ExePath).Length / 1MB, 1)) MB)" -ForegroundColor Green

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$BinDir*") {
  $newPath = if ([string]::IsNullOrWhiteSpace($userPath)) { $BinDir } else { "$userPath;$BinDir" }
  [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
  $env:Path = "$env:Path;$BinDir"
}

${connectBlock}

$safeLabel = $Label.Replace('"', '')
$logFile = Join-Path $LogDir "nekohub.log"
$svcArgs = "--supervise --port $Port --data-dir \`"$HubRoot\`" --profile-label \`"$safeLabel\`""

$action = New-ScheduledTaskAction -Execute $ServiceExePath -Argument $svcArgs
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "NekoHub-Server" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Unregister-ScheduledTask -TaskName "GravityHub-Server" -Confirm:$false -ErrorAction SilentlyContinue

Write-Host "[3/4] Starting NekoHub-Server..." -ForegroundColor Yellow
Start-ScheduledTask -TaskName "NekoHub-Server"

$ready = $false
for ($i = 0; $i -lt 35; $i++) {
  if ($i -eq 10) {
    Start-ScheduledTask -TaskName "NekoHub-Server" -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 400
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/healthz" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { $ready = $true; break }
  } catch {}
}
if (-not $ready) { throw "NekoHub did not start on :$Port — check $logFile" }

Write-Host "[4/4] NekoHub is LIVE!" -ForegroundColor Green
$token = (Get-Content $TokenPath -Raw).Trim()
Write-Host ""
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host " NekoHub is LIVE on $Label!" -ForegroundColor Green
${footerNote}
Write-Host "=================================================================" -ForegroundColor Cyan
${autoOpen}
`;
}

export function renderUnixInstallScript(origin: string, setupKey: string): string {
  const safeKey = sanitizeSetupKey(setupKey);
  const safeOrigin = sanitizeOrigin(origin);
  return `#!/usr/bin/env sh
set -eu
PORT="\${NEKOHUB_PORT:-7420}"
HUB_ROOT="\${HOME}/.nekohub"
BIN_DIR="\${HUB_ROOT}/bin"
BIN_PATH="\${BIN_DIR}/nekohub"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

case "\${OS}/\${ARCH}" in
  darwin/arm64|darwin/aarch64) DL="${safeOrigin}/dl/macos" ;;
  linux/x86_64|linux/amd64)    DL="${safeOrigin}/dl/linux" ;;
  *) echo "Unsupported platform: \${OS}/\${ARCH}" >&2; exit 1 ;;
esac

mkdir -p "\${BIN_DIR}" "\${HUB_ROOT}/logs"
echo "=== NekoHub Installer (\${OS}/\${ARCH}) ==="
echo "[1/4] Downloading latest nekohub..."
TMP_BIN="\${BIN_PATH}.tmp"
rm -f "\${TMP_BIN}"
curl -fL --retry 3 --retry-delay 2 --progress-bar "\${DL}" -o "\${TMP_BIN}"
mv -f "\${TMP_BIN}" "\${BIN_PATH}"
chmod +x "\${BIN_PATH}"
if [ "\${OS}" = "darwin" ] && command -v xattr >/dev/null 2>&1; then
  xattr -d com.apple.quarantine "\${BIN_PATH}" 2>/dev/null || true
fi

if [ -d "/usr/local/bin" ] && [ -w "/usr/local/bin" ]; then
  ln -sf "\${BIN_PATH}" /usr/local/bin/nekohub
elif [ -d "\${HOME}/.local/bin" ] || mkdir -p "\${HOME}/.local/bin" 2>/dev/null; then
  ln -sf "\${BIN_PATH}" "\${HOME}/.local/bin/nekohub"
fi

${
  safeKey
    ? `echo "[2/4] Connecting to NekoHub Cloud (${safeOrigin})..."
"\${BIN_PATH}" connect --key "${safeKey}" --relay "${safeOrigin}" --data-dir "\${HUB_ROOT}"`
    : `echo "[2/4] Configuring background auto-start..."`
}

echo "[3/4] Starting NekoHub background service..."
STARTED_MANAGED=0
if [ "\${OS}" = "darwin" ]; then
  PLIST_DIR="\${HOME}/Library/LaunchAgents"
  PLIST_PATH="\${PLIST_DIR}/online.holilihu.nekohub.plist"
  mkdir -p "\${PLIST_DIR}"
  cat > "\${PLIST_PATH}" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>online.holilihu.nekohub</string>
  <key>ProgramArguments</key>
  <array>
    <string>\${BIN_PATH}</string>
    <string>serve</string>
    <string>--bind</string>
    <string>0.0.0.0:\${PORT}</string>
    <string>--data-dir</string>
    <string>\${HUB_ROOT}</string>
    <string>--log-file</string>
    <string>\${HUB_ROOT}/logs/nekohub.log</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
PLIST
  UID_NUM="$(id -u)"
  launchctl bootout "gui/\${UID_NUM}/online.holilihu.nekohub" 2>/dev/null || true
  if launchctl bootstrap "gui/\${UID_NUM}" "\${PLIST_PATH}" 2>/dev/null || launchctl load -w "\${PLIST_PATH}" 2>/dev/null; then
    STARTED_MANAGED=1
  fi
elif [ "\${OS}" = "linux" ] && command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
  UNIT_DIR="\${HOME}/.config/systemd/user"
  mkdir -p "\${UNIT_DIR}"
  cat > "\${UNIT_DIR}/nekohub.service" <<UNIT
[Unit]
Description=NekoHub Remote AI Control Plane
After=network-online.target

[Service]
ExecStart=\${BIN_PATH} serve --bind 0.0.0.0:\${PORT} --data-dir \${HUB_ROOT} --log-file \${HUB_ROOT}/logs/nekohub.log
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
UNIT
  if systemctl --user daemon-reload && systemctl --user enable --now nekohub.service; then
    STARTED_MANAGED=1
  fi
fi

if [ "\${STARTED_MANAGED}" -eq 0 ]; then
  pkill -f "\${BIN_PATH} serve" 2>/dev/null || true
  nohup "\${BIN_PATH}" serve --bind "0.0.0.0:\${PORT}" --data-dir "\${HUB_ROOT}" --log-file "\${HUB_ROOT}/logs/nekohub.log" >/dev/null 2>&1 &
fi

READY=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -fsS "http://127.0.0.1:\${PORT}/healthz" >/dev/null 2>&1; then READY=1; break; fi
  sleep 0.4
done
[ "\${READY}" -eq 1 ] || { echo "Failed to start NekoHub — check \${HUB_ROOT}/logs/nekohub.log" >&2; exit 1; }
echo "[4/4] NekoHub is LIVE!"

TOKEN="$(tr -d '\\r\\n' < "\${HUB_ROOT}/auth.token")"
echo ""
echo "================================================================="
echo " NekoHub is LIVE!"
${
  safeKey
    ? `echo " Cloud Portal : ${safeOrigin} (your computer is ONLINE now!)"`
    : `echo " Local URL    : http://127.0.0.1:\${PORT}/?welcome=1#token=\${TOKEN}"
echo " Cloud Relay  : Run 'nekohub login' anytime for phone/4G access"`
}
echo "================================================================="
`;
}

export function renderWindowsSetupCmd(origin: string, setupKey: string): string {
  const safeKey = sanitizeSetupKey(setupKey);
  const safeOrigin = sanitizeOrigin(origin);
  const scriptUrl = safeKey
    ? `${safeOrigin}/install.ps1?key=${safeKey}`
    : `${safeOrigin}/install.ps1`;
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'title NekoHub Auto Installer',
    'echo.',
    'echo ===================================================',
    'echo   NekoHub Auto Installer (Windows)',
    'echo ===================================================',
    'echo.',
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; irm '${scriptUrl}' | iex"`,
    'if errorlevel 1 (',
    '  echo.',
    '  echo [!] Cai dat gap loi. Nhan phim bat ky de dong cua so nay.',
    '  pause >nul',
    '  exit /b 1',
    ')',
    'echo.',
    'echo [OK] Hoan tat! Cua so nay se tu dong dong sau 5 giay...',
    'timeout /t 5 /nobreak >nul',
    '',
  ];
  return lines.join('\r\n');
}
