import { AccountsDO } from './accounts_do';
import { base64ToBytes, bytesToBase64 } from './crypto';
import { DeviceRelayDO } from './device_relay_do';
import { renderDocsHtml } from './docs_html';
import { renderDownloadHtml } from './download_html';
import { renderLandingHtml } from './landing_html';
import { NEKO_PEEK_PNG_BASE64 } from './neko_peek_asset';
import { renderPortalHtml } from './portal_html';
import { DEFAULT_SITE_META, type SiteMeta } from './shared_chrome';

export { AccountsDO, DeviceRelayDO };

export interface Env {
  ACCOUNTS: DurableObjectNamespace<AccountsDO>;
  DEVICE_RELAY: DurableObjectNamespace<DeviceRelayDO>;
}

const SESSION_COOKIE = 'neko_relay_session';
const GITHUB_REPO = 'meiiie/neko-hub';
const RELEASE_BASE = `https://github.com/${GITHUB_REPO}/releases/latest/download`;
const META_CACHE_URL = 'https://internal.nekohub.cache/github-meta-v1';

async function fetchGitHubMeta(ctx: ExecutionContext): Promise<SiteMeta> {
  const cache = caches.default;
  const cacheReq = new Request(META_CACHE_URL);
  try {
    const cached = await cache.match(cacheReq);
    if (cached) {
      const data = (await cached.json()) as Partial<SiteMeta>;
      if (data && typeof data.version === 'string') {
        return { ...DEFAULT_SITE_META, ...data };
      }
    }
  } catch {
    // ignore cache read errors
  }

  const ghHeaders = {
    'user-agent': 'NekoHub-Relay/2.19 (+https://nekohub.holilihu.online)',
    accept: 'application/vnd.github+json',
  };

  let version = DEFAULT_SITE_META.version;
  let stars: number | null = DEFAULT_SITE_META.stars;
  let setupSizeKb = DEFAULT_SITE_META.setupSizeKb;
  let releaseUrl = DEFAULT_SITE_META.releaseUrl;

  try {
    const [repoRes, relRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${GITHUB_REPO}`, {
        headers: ghHeaders,
        signal: AbortSignal.timeout(2500),
      }).catch(() => null),
      fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
        headers: ghHeaders,
        signal: AbortSignal.timeout(2500),
      }).catch(() => null),
    ]);

    if (repoRes && repoRes.ok) {
      const repoJson = (await repoRes.json().catch(() => null)) as { stargazers_count?: number } | null;
      if (repoJson && typeof repoJson.stargazers_count === 'number') {
        stars = repoJson.stargazers_count;
      }
    }

    if (relRes && relRes.ok) {
      const relJson = (await relRes.json().catch(() => null)) as {
        tag_name?: string;
        html_url?: string;
        assets?: Array<{ name?: string; size?: number }>;
      } | null;
      if (relJson?.tag_name && /^v?\d+\.\d+/i.test(relJson.tag_name)) {
        version = relJson.tag_name.startsWith('v') ? relJson.tag_name : `v${relJson.tag_name}`;
      }
      if (relJson?.html_url && relJson.html_url.startsWith('https://github.com/')) {
        releaseUrl = relJson.html_url;
      }
      const setupAsset = relJson?.assets?.find((a) => a.name === 'NekoHubSetup.exe');
      if (setupAsset && typeof setupAsset.size === 'number' && setupAsset.size > 0) {
        setupSizeKb = Math.max(1, Math.round(setupAsset.size / 1024));
      }
    }
  } catch {
    // Graceful fallback to DEFAULT_SITE_META
  }

  const meta: SiteMeta = {
    version,
    stars,
    setupSizeKb,
    repoUrl: DEFAULT_SITE_META.repoUrl,
    releaseUrl,
  };

  try {
    const resp = new Response(JSON.stringify(meta), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300, s-maxage=300',
      },
    });
    ctx.waitUntil(cache.put(cacheReq, resp));
  } catch {
    // ignore cache write errors
  }

  return meta;
}

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function makeSessionCookie(token: string, requestUrl: URL, maxAgeSeconds = 30 * 24 * 3600): string {
  const secure = requestUrl.protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

async function getAuthedUser(request: Request, env: Env) {
  let token = parseCookie(request.headers.get('Cookie'), SESSION_COOKIE);
  if (!token) {
    const auth = request.headers.get('Authorization') ?? '';
    if (auth.startsWith('Bearer ')) {
      token = auth.slice(7).trim();
    }
  }
  if (!token) return null;
  const accounts = env.ACCOUNTS.getByName('global');
  return accounts.verifySession(token);
}

/**
 * Rewrites NekoHub SPA HTML served through `/d/<deviceId>/` so all static assets,
 * REST API calls, and WebSocket upgrades transparently stay scoped under `/d/<deviceId>`.
 */
function rewriteIndexHtmlForRelay(html: string, basePath: string): string {
  const inject = `<script>window.__NEKO_BASE_PATH__=${JSON.stringify(basePath)};</script>`;
  let out = html.replace('<head>', `<head>\n    ${inject}`);
  out = out.replaceAll('href="/assets/', `href="${basePath}/assets/`);
  out = out.replaceAll('src="/assets/', `src="${basePath}/assets/`);
  out = out.replaceAll('href="/manifest.webmanifest"', `href="${basePath}/manifest.webmanifest"`);
  out = out.replaceAll('href="/icon.svg"', `href="${basePath}/icon.svg"`);
  out = out.replaceAll('href="/favicon.ico"', `href="${basePath}/favicon.ico"`);
  out = out.replaceAll('href="/icon-192.png"', `href="${basePath}/icon-192.png"`);
  out = out.replaceAll('href="/apple-touch-icon.png"', `href="${basePath}/apple-touch-icon.png"`);
  return out;
}

function renderWindowsInstallScript(origin: string, setupKey: string): string {
  const safeKey = setupKey.replace(/[^a-fA-F0-9]/g, '');
  const safeOrigin = origin.replace(/"/g, '');
  const connectBlock = safeKey
    ? `Write-Host "[2/4] Connecting this PC to NekoHub Cloud (${safeOrigin})..." -ForegroundColor Yellow
& $ExePath connect --key "${safeKey}" --relay "${safeOrigin}" --name $Label
if ($LASTEXITCODE -ne 0) { throw "Setup key expired or invalid. Copy a fresh command from ${safeOrigin}." }`
    : `Write-Host "[2/4] Configuring background auto-start..." -ForegroundColor Yellow`;

  const footerNote = safeKey
    ? `Write-Host " Cloud Portal : ${safeOrigin} (your PC is ONLINE now!)" -ForegroundColor Green`
    : `Write-Host " Local URL    : http://127.0.0.1:7420/#token=$token"
Write-Host " Cloud Relay  : Run 'nekohub login' anytime to access from your phone" -ForegroundColor Yellow`;

  const autoOpen = safeKey ? '' : `Start-Process "http://127.0.0.1:7420/#token=$token"`;

  return `$ErrorActionPreference = "Stop"
$Port = 7420
$Label = $env:COMPUTERNAME
$HubRoot = Join-Path $env:USERPROFILE ".gravity-hub"
$BinDir = Join-Path $HubRoot "bin"
$LogDir = Join-Path $HubRoot "logs"
$ExePath = Join-Path $BinDir "nekohub.exe"
$VbsPath = Join-Path $HubRoot "run-server.vbs"
$TokenPath = Join-Path $HubRoot "auth.token"

New-Item -ItemType Directory -Force -Path $BinDir, $LogDir | Out-Null
Write-Host ""
Write-Host "=== NekoHub Installer (Windows) ===" -ForegroundColor Cyan

foreach ($t in @("NekoHub-Server", "GravityHub-Server")) {
  Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
}
Get-CimInstance Win32_Process -Filter "Name='wscript.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*run-server.vbs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-Process -Name "nekohub", "gravity-hub" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 800

Write-Host "[1/4] Downloading latest nekohub.exe..." -ForegroundColor Yellow
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$TmpExe = "$ExePath.tmp"
$downloaded = $false
for ($try = 1; $try -le 3; $try++) {
  try {
    Remove-Item -Force -ErrorAction SilentlyContinue $TmpExe
    Invoke-WebRequest -Uri "${safeOrigin}/dl/windows" -OutFile $TmpExe -UseBasicParsing -TimeoutSec 120
    if ((Test-Path $TmpExe) -and (Get-Item $TmpExe).Length -ge 1000000) {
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
$cmdLine = "cmd.exe /c \`"\`"\`"$ExePath\`" serve --bind 0.0.0.0:$Port --profile-label \`"$safeLabel\`" >> \`"$logFile\`" 2>&1\`"\`""
Set-Content -Path $VbsPath -Encoding ASCII -Value ("Set sh = CreateObject(\`"WScript.Shell\`")\`r\`nsh.Run \`"" + $cmdLine.Replace('"', '""') + "\`", 0, True")

$action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "\`"$VbsPath\`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 365) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "NekoHub-Server" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Unregister-ScheduledTask -TaskName "GravityHub-Server" -Confirm:$false -ErrorAction SilentlyContinue

Write-Host "[3/4] Starting NekoHub-Server..." -ForegroundColor Yellow
Start-ScheduledTask -TaskName "NekoHub-Server"

$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  if ($i -eq 8) {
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

function renderUnixInstallScript(origin: string, setupKey: string): string {
  const safeKey = setupKey.replace(/[^a-fA-F0-9]/g, '');
  const safeOrigin = origin.replace(/"/g, '');
  return `#!/usr/bin/env sh
set -eu
PORT="\${NEKOHUB_PORT:-7420}"
HUB_ROOT="\${HOME}/.gravity-hub"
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
"\${BIN_PATH}" connect --key "${safeKey}" --relay "${safeOrigin}"`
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
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>\${HUB_ROOT}/logs/nekohub.log</string>
  <key>StandardErrorPath</key><string>\${HUB_ROOT}/logs/nekohub.log</string>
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
ExecStart=\${BIN_PATH} serve --bind 0.0.0.0:\${PORT}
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
  nohup "\${BIN_PATH}" serve --bind "0.0.0.0:\${PORT}" >"\${HUB_ROOT}/logs/nekohub.log" 2>&1 &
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
    : `echo " Local URL    : http://127.0.0.1:\${PORT}/#token=\${TOKEN}"
echo " Cloud Relay  : Run 'nekohub login' anytime for phone/4G access"`
}
echo "================================================================="
`;
}

function renderWindowsSetupCmd(origin: string, setupKey: string): string {
  const safeKey = setupKey.replace(/[^a-fA-F0-9]/g, '');
  const safeOrigin = origin.replace(/[^a-zA-Z0-9:/._-]/g, '');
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

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const accounts = env.ACCOUNTS.getByName('global');
    const isReadMethod = request.method === 'GET' || request.method === 'HEAD';
    const isHead = request.method === 'HEAD';

    if (isReadMethod && path === '/healthz') {
      const body = isHead ? null : JSON.stringify({ status: 'ok', service: 'nekohub-relay' });
      return new Response(body, {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (isReadMethod && path === '/api/relay/meta') {
      const meta = await fetchGitHubMeta(ctx);
      return Response.json(meta, {
        headers: { 'cache-control': 'public, max-age=300' },
      });
    }

    // ─── Branded 1-Line Installers & Direct Binary Downloads ────────────────
    if (isReadMethod && path === '/install.ps1') {
      const key = url.searchParams.get('key') ?? '';
      return new Response(isHead ? null : renderWindowsInstallScript(url.origin, key), {
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }

    if (isReadMethod && path === '/install.sh') {
      const key = url.searchParams.get('key') ?? '';
      return new Response(isHead ? null : renderUnixInstallScript(url.origin, key), {
        headers: {
          'content-type': 'text/x-shellscript; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }

    if (isReadMethod && path === '/dl/setup.cmd') {
      const key = url.searchParams.get('key') ?? '';
      return new Response(isHead ? null : renderWindowsSetupCmd(url.origin, key), {
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'content-disposition': 'attachment; filename="NekoHub-Setup.cmd"',
          'cache-control': 'no-store',
        },
      });
    }

    if (isReadMethod && path === '/dl/setup') {
      return Response.redirect(`${RELEASE_BASE}/NekoHubSetup.exe`, 302);
    }
    if (isReadMethod && path === '/dl/windows') {
      return Response.redirect(`${RELEASE_BASE}/nekohub-windows-x86_64.exe`, 302);
    }
    if (isReadMethod && path === '/dl/macos') {
      return Response.redirect(`${RELEASE_BASE}/nekohub-macos-arm64`, 302);
    }
    if (isReadMethod && path === '/dl/linux') {
      return Response.redirect(`${RELEASE_BASE}/nekohub-linux-x86_64`, 302);
    }
    if (isReadMethod && path === '/dl/ios') {
      return Response.redirect(`${RELEASE_BASE}/NekoHub-unsigned.ipa`, 302);
    }

    if (isReadMethod && path === '/neko-peek.png') {
      return new Response(isHead ? null : base64ToBytes(NEKO_PEEK_PNG_BASE64), {
        headers: {
          'content-type': 'image/png',
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    // Public Web (Landing `/`, Download `/download`, Docs `/docs` | `/guide` | `/blog`, Cloud Portal `/app` | `/login` | `/pair`)
    if (
      isReadMethod &&
      (path === '/' ||
        path === '/download' ||
        path === '/docs' ||
        path === '/guide' ||
        path === '/blog' ||
        path === '/app' ||
        path === '/login' ||
        path === '/pair')
    ) {
      const code = url.searchParams.get('code') ?? '';
      const nonceBytes = new Uint8Array(16);
      crypto.getRandomValues(nonceBytes);
      const nonce = bytesToBase64(nonceBytes);
      const csp = [
        `script-src 'nonce-${nonce}' 'strict-dynamic' 'report-sample'`,
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ].join('; ');
      const meta = await fetchGitHubMeta(ctx);
      const html =
        path === '/'
          ? renderLandingHtml(url.origin, nonce, meta)
          : path === '/download'
            ? renderDownloadHtml(url.origin, nonce, meta)
            : path === '/docs' || path === '/guide' || path === '/blog'
              ? renderDocsHtml(url.origin, nonce, meta)
              : renderPortalHtml(url.origin, code, nonce, meta);
      return new Response(isHead ? null : html, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-cache',
          'content-security-policy': csp,
          'strict-transport-security': 'max-age=31536000; includeSubDomains',
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'referrer-policy': 'strict-origin-when-cross-origin',
          'permissions-policy': 'camera=(), geolocation=(), payment=()',
          'cross-origin-opener-policy': 'same-origin-allow-popups',
          'cross-origin-resource-policy': 'same-origin',
        },
      });
    }

    // ─── Auth APIs ──────────────────────────────────────────────────────────
    const clientIp =
      request.headers.get('cf-connecting-ip') ??
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      'unknown';

    if (request.method === 'POST' && path === '/api/relay/auth/register') {
      const body = (await request.json().catch(() => ({}))) as {
        email?: string;
        displayName?: string;
        password?: string;
      };
      const res = await accounts.registerUser(
        body.email ?? '',
        body.displayName ?? '',
        body.password ?? '',
        clientIp
      );
      if (!res.ok) {
        return Response.json(
          { error: res.error },
          {
            status: res.rateLimited ? 429 : 400,
            headers: res.retryAfterSec ? { 'retry-after': String(res.retryAfterSec) } : undefined,
          }
        );
      }
      return Response.json(
        { ok: true, user: res.user, sessionToken: res.sessionToken },
        { headers: { 'set-cookie': makeSessionCookie(res.sessionToken, url) } }
      );
    }

    if (request.method === 'POST' && path === '/api/relay/auth/login') {
      const body = (await request.json().catch(() => ({}))) as {
        email?: string;
        password?: string;
      };
      const res = await accounts.loginUser(body.email ?? '', body.password ?? '', clientIp);
      if (!res.ok) {
        return Response.json(
          { error: res.error },
          {
            status: res.rateLimited ? 429 : 401,
            headers: res.retryAfterSec ? { 'retry-after': String(res.retryAfterSec) } : undefined,
          }
        );
      }
      return Response.json(
        { ok: true, user: res.user, sessionToken: res.sessionToken },
        { headers: { 'set-cookie': makeSessionCookie(res.sessionToken, url) } }
      );
    }

    if (request.method === 'POST' && path === '/api/relay/auth/logout') {
      let token = parseCookie(request.headers.get('Cookie'), SESSION_COOKIE);
      if (!token) {
        const auth = request.headers.get('Authorization') ?? '';
        if (auth.startsWith('Bearer ')) token = auth.slice(7).trim();
      }
      if (token) await accounts.deleteSession(token);
      return Response.json(
        { ok: true },
        {
          headers: {
            'set-cookie': makeSessionCookie('', url, 0),
            'clear-site-data': '"cookies", "storage", "cache"',
            'x-content-type-options': 'nosniff',
          },
        }
      );
    }

    if (request.method === 'GET' && path === '/api/relay/session') {
      const user = await getAuthedUser(request, env);
      return Response.json(
        { authenticated: Boolean(user), user },
        { headers: { 'cache-control': 'no-store' } }
      );
    }

    if (request.method === 'GET' && path === '/api/relay/me') {
      const user = await getAuthedUser(request, env);
      if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
      return Response.json({ user });
    }

    // ─── One-Time Setup Key Flow (1-Line Zero-Code Install + Auto-Pair) ─────
    if (request.method === 'POST' && path === '/api/relay/setup-key') {
      const user = await getAuthedUser(request, env);
      if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const issued = await accounts.createSetupKey(user.id);
      return Response.json({
        key: issued.key,
        expiresAt: issued.expiresAt,
        windowsCmd: `irm "${url.origin}/install.ps1?key=${issued.key}" | iex`,
        windowsSetupCmdUrl: `${url.origin}/dl/setup.cmd?key=${issued.key}`,
        unixCmd: `curl -fsSL "${url.origin}/install.sh?key=${issued.key}" | sh`,
      });
    }

    if (request.method === 'POST' && path === '/api/relay/setup-key/redeem') {
      const body = (await request.json().catch(() => ({}))) as {
        key?: string;
        deviceName?: string;
        os?: string;
        arch?: string;
        version?: string;
      };
      const res = await accounts.redeemSetupKey(body.key ?? '', {
        deviceName: body.deviceName ?? 'My Computer',
        os: body.os ?? 'unknown',
        arch: body.arch ?? 'unknown',
        version: body.version ?? '0.1.0',
      });
      if (!res.ok) return Response.json({ error: res.error }, { status: 400 });
      return Response.json({
        deviceId: res.deviceId,
        deviceToken: res.deviceToken,
        deviceName: res.deviceName,
      });
    }

    // ─── Device Code Pairing Flow (PC CLI <-> Browser Approval) ─────────────
    if (request.method === 'POST' && path === '/api/relay/device-codes') {
      const body = (await request.json().catch(() => ({}))) as {
        deviceName?: string;
        os?: string;
        arch?: string;
        version?: string;
      };
      const created = await accounts.createDeviceCode({
        deviceName: body.deviceName ?? 'My Computer',
        os: body.os ?? 'unknown',
        arch: body.arch ?? 'unknown',
        version: body.version ?? '0.1.0',
      });
      return Response.json({
        ...created,
        verificationUrl: `${url.origin}/pair?code=${encodeURIComponent(created.code)}`,
      });
    }

    if (request.method === 'POST' && path === '/api/relay/device-codes/poll') {
      const body = (await request.json().catch(() => ({}))) as {
        code?: string;
        pollSecret?: string;
      };
      const polled = await accounts.pollDeviceCode(body.code ?? '', body.pollSecret ?? '');
      return Response.json(polled);
    }

    if (request.method === 'POST' && path === '/api/relay/device-codes/approve') {
      const user = await getAuthedUser(request, env);
      if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const body = (await request.json().catch(() => ({}))) as {
        code?: string;
        name?: string;
      };
      const res = await accounts.approveDeviceCode(user.id, body.code ?? '', body.name);
      if (!res.ok) return Response.json({ error: res.error }, { status: 400 });
      return Response.json({ ok: true, device: res.device });
    }

    // ─── User Device Management ─────────────────────────────────────────────
    if (request.method === 'GET' && path === '/api/relay/devices') {
      const user = await getAuthedUser(request, env);
      if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const devices = await accounts.listDevices(user.id);
      const enriched = await Promise.all(
        devices.map(async (d) => {
          const relay = env.DEVICE_RELAY.getByName(d.id);
          const status = await relay.isOnline();
          return { ...d, online: status.online, clientCount: status.clientCount };
        })
      );
      return Response.json({ devices: enriched });
    }

    const devMatch = /^\/api\/relay\/devices\/([a-f0-9-]+)$/i.exec(path);
    if (request.method === 'PATCH' && devMatch) {
      const user = await getAuthedUser(request, env);
      if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const body = (await request.json().catch(() => ({}))) as { name?: string };
      const res = await accounts.renameDevice(user.id, devMatch[1], body.name ?? '');
      if (!res.ok) return Response.json({ error: res.error }, { status: 400 });
      return Response.json({ ok: true, name: res.name });
    }

    if (request.method === 'DELETE' && devMatch) {
      const user = await getAuthedUser(request, env);
      if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const deviceId = devMatch[1];
      const ok = await accounts.revokeDevice(user.id, deviceId);
      if (ok) {
        const relay = env.DEVICE_RELAY.getByName(deviceId);
        await relay.disconnectAll('Device revoked by owner');
      }
      return Response.json({ ok });
    }

    // ─── Outbound Agent WebSocket Endpoint (PC -> Cloudflare Relay) ─────────
    if (path === '/agent') {
      const deviceId =
        request.headers.get('X-Neko-Device-Id') ?? url.searchParams.get('device_id') ?? '';
      const authHeader = request.headers.get('Authorization') ?? '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const device = await accounts.verifyDeviceToken(deviceId, bearer);
      if (!device) {
        return Response.json({ error: 'invalid_device_credentials' }, { status: 401 });
      }
      const relay = env.DEVICE_RELAY.getByName(device.id);
      const doUrl = new URL(request.url);
      doUrl.searchParams.set('role', 'agent');
      return relay.fetch(new Request(doUrl.toString(), request));
    }

    // ─── Per-Device Multiplexed Proxy (/d/<device_id>/*) ────────────────────
    const deviceRoute = /^\/d\/([a-f0-9-]+)(\/.*)?$/i.exec(path);
    if (deviceRoute) {
      const deviceId = deviceRoute[1];
      const subPath = deviceRoute[2];
      if (!subPath) {
        return Response.redirect(`${url.origin}/d/${deviceId}/`, 302);
      }

      const user = await getAuthedUser(request, env);
      if (!user) {
        if (subPath.startsWith('/api/')) {
          return Response.json({ error: 'unauthorized' }, { status: 401 });
        }
        return Response.redirect(`${url.origin}/app`, 302);
      }

      const owned = await accounts.verifyDeviceOwner(user.id, deviceId);
      if (!owned) {
        return Response.json({ error: 'forbidden' }, { status: 403 });
      }

      const relay = env.DEVICE_RELAY.getByName(deviceId);

      if (
        subPath === '/ws' &&
        request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
      ) {
        // CSWSH defense: verify Origin matches relay origin on browser/cookie-authenticated WS upgrades
        const wsOrigin = request.headers.get('Origin');
        const hasBearer = (request.headers.get('Authorization') ?? '').startsWith('Bearer ');
        if (wsOrigin && wsOrigin !== url.origin) {
          return new Response('Forbidden: cross-origin WebSocket rejected', { status: 403 });
        }
        if (!wsOrigin && !hasBearer) {
          return new Response('Forbidden: missing Origin header', { status: 403 });
        }
        const doUrl = new URL(request.url);
        doUrl.searchParams.set('role', 'client');
        doUrl.searchParams.set('q', url.search.startsWith('?') ? url.search.slice(1) : '');
        return relay.fetch(new Request(doUrl.toString(), request));
      }

      const fwdHeaders: Record<string, string> = {};
      for (const [k, v] of request.headers.entries()) {
        const lk = k.toLowerCase();
        if (
          lk === 'host' ||
          lk === 'cookie' ||
          lk === 'authorization' ||
          lk === 'content-length' ||
          lk === 'accept-encoding' ||
          lk.startsWith('cf-') ||
          lk.startsWith('x-forwarded-')
        ) {
          continue;
        }
        fwdHeaders[lk] = v;
      }

      const bodyBuf =
        request.method === 'GET' || request.method === 'HEAD'
          ? new Uint8Array(0)
          : new Uint8Array(await request.arrayBuffer());

      const targetPath = `${subPath}${url.search}`;
      const res = await relay.proxyHttp({
        method: request.method,
        path: targetPath,
        headers: fwdHeaders,
        bodyB64: bodyBuf.byteLength > 0 ? bytesToBase64(bodyBuf) : '',
      });

      const outHeaders = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        const lk = k.toLowerCase();
        if (lk === 'content-length' || lk === 'content-encoding' || lk === 'transfer-encoding' || lk === 'set-cookie') {
          continue;
        }
        outHeaders.set(k, v);
      }

      const rawBytes = base64ToBytes(res.bodyB64);
      const contentType = outHeaders.get('content-type') ?? '';
      if (res.status === 200 && contentType.includes('text/html')) {
        const html = new TextDecoder().decode(rawBytes);
        const rewritten = rewriteIndexHtmlForRelay(html, `/d/${deviceId}`);
        return new Response(rewritten, { status: res.status, headers: outHeaders });
      }

      return new Response(rawBytes, { status: res.status, headers: outHeaders });
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
};
