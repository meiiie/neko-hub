/**
 * Antigravity-inspired ultra-clean editorial Download page (`/download`).
 * - Pure Paper Light default (with Obsidian Dark & VI/EN toggles)
 * - Auto-detected platform selector pills: Windows | macOS | Linux | iPhone
 * - Single primary high-contrast CTA for zero-checkbox silent install (`NekoHubSetup.exe`)
 * - Zero walls of terminal commands — CLI one-liner tucked cleanly inside `<details>`
 */
export function renderDownloadHtml(origin: string, scriptNonce = ''): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');

  return `<!doctype html>
<html lang="vi" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="light dark" />
  <title>Download NekoHub</title>
  <style>
    :root,
    :root[data-theme="light"] {
      color-scheme: light;
      --bg: #ffffff;
      --surface: #f7f7f8;
      --surface-hover: #efeff2;
      --border: rgba(17, 24, 39, 0.11);
      --border-strong: rgba(17, 24, 39, 0.22);
      --ink: #111114;
      --ink-2: #4b5563;
      --muted: #6b7280;
      --cta: #141418;
      --cta-hover: #27272e;
      --cta-ink: #ffffff;
      --pill-bg: #eef4ff;
      --pill-ink: #2563eb;
      --code-bg: #f4f5f7;
      --neko-tail-back: #2a2928;
      --neko-tail-front: #454241;
    }
    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #0f0f12;
      --surface: #17171c;
      --surface-hover: #202028;
      --border: rgba(255, 255, 255, 0.10);
      --border-strong: rgba(255, 255, 255, 0.22);
      --ink: #f4f4f6;
      --ink-2: #c4c4d0;
      --muted: #8f8fa0;
      --cta: #f4f4f6;
      --cta-hover: #e2e2eb;
      --cta-ink: #0f0f12;
      --pill-bg: rgba(96, 165, 250, 0.14);
      --pill-ink: #60a5fa;
      --code-bg: #141419;
      --neko-tail-back: #666363;
      --neko-tail-front: #858080;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      min-height: 100dvh;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    a { color: inherit; text-decoration: none; }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: color-mix(in srgb, var(--bg) 88%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 14px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    .nav-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .ghost-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background 140ms ease, border-color 140ms ease;
    }
    .ghost-btn:hover { background: var(--surface); border-color: var(--border-strong); }
    .main {
      max-width: 1040px;
      margin: 0 auto;
      padding: 64px 24px 96px;
    }
    .hero-row {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 36px;
    }
    .hero-title {
      margin: 0;
      font-size: clamp(38px, 6vw, 56px);
      font-weight: 500;
      letter-spacing: -0.035em;
      line-height: 1.06;
    }
    .caret {
      display: inline-block;
      width: 3px;
      height: 0.86em;
      margin-left: 4px;
      vertical-align: -0.08em;
      border-radius: 3px;
      background: linear-gradient(180deg, #3b82f6 0%, #34d399 52%, #f59e0b 100%);
    }
    .os-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 48px;
    }
    .os-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 9px 18px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink-2);
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .os-pill:hover { background: var(--surface); color: var(--ink); }
    .os-pill[aria-selected="true"] {
      background: var(--cta);
      color: var(--cta-ink);
      border-color: var(--cta);
    }
    .panel { display: none; }
    .panel.active { display: block; }
    .app-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 22px;
    }
    .app-head h2 {
      margin: 0;
      font-size: 26px;
      font-weight: 500;
      letter-spacing: -0.02em;
    }
    .ver-badge {
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--pill-bg);
      color: var(--pill-ink);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
    }
    .cta-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 20px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 0 26px;
      border-radius: 999px;
      background: var(--cta);
      color: var(--cta-ink);
      font-size: 14.5px;
      font-weight: 500;
      transition: background 140ms ease, transform 140ms ease;
    }
    .btn-primary:hover { background: var(--cta-hover); }
    .btn-primary:active { transform: scale(0.985); }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 0 22px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
      font-size: 14px;
      font-weight: 500;
      transition: background 140ms ease, border-color 140ms ease;
    }
    .btn-secondary:hover { background: var(--surface-hover); border-color: var(--border-strong); }
    .req-title {
      margin: 0 0 4px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
    }
    .req-desc {
      margin: 0;
      font-size: 13px;
      color: var(--muted);
    }
    details.cli-box {
      margin-top: 28px;
      max-width: 620px;
      border-top: 1px solid var(--border);
      padding-top: 16px;
    }
    details.cli-box summary {
      cursor: pointer;
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      list-style: none;
    }
    details.cli-box summary:hover { color: var(--ink); }
    .code-row {
      margin-top: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--code-bg);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12.5px;
      overflow-x: auto;
    }
    .copy-btn {
      flex-shrink: 0;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <svg width="24" height="24" viewBox="0 0 256 256" fill="none" aria-hidden="true">
          <path fill="var(--neko-tail-back)" d="M28 148C20 104 43 70 82 57c38-13 91-10 125 16 28 22 37 60 25 94-14 42-53 62-105 61-54-1-91-30-99-80Z"/>
          <path fill="#F5F0E6" d="M61 133c-7-22-6-53 1-77 5-18 18-25 34-15 21-11 49-14 76-8 10-18 28-18 37 1 10 21 12 52 4 78-8 26-36 42-72 43-36 1-70-7-80-22Z"/>
          <path fill="var(--neko-tail-front)" d="M31 136c31 23 72 38 117 41 33 2 61-7 84-29 3 24-7 47-29 62-23 16-59 22-100 16-43-6-71-31-77-63-2-10 0-19 5-27Z"/>
          <ellipse cx="111" cy="103" rx="10" ry="15" fill="#2A2928"/>
          <ellipse cx="157" cy="100" rx="10" ry="15" fill="#2A2928"/>
        </svg>
        <span>NekoHub</span>
      </a>
      <div class="nav-actions">
        <button type="button" class="ghost-btn" id="themeBtn">Dark</button>
        <a class="ghost-btn" href="/">Open web app ↗</a>
      </div>
    </div>
  </header>

  <main class="main">
    <div class="hero-row">
      <h1 class="hero-title">Download<br/>NekoHub<span class="caret" aria-hidden="true"></span></h1>
      <a class="ghost-btn" href="https://github.com/meiiie/neko-hub/releases" target="_blank" rel="noreferrer">View previous releases</a>
    </div>

    <div class="os-pills" role="tablist" aria-label="Platforms">
      <button type="button" role="tab" class="os-pill" data-os="windows" aria-selected="true">Windows</button>
      <button type="button" role="tab" class="os-pill" data-os="macos" aria-selected="false">macOS</button>
      <button type="button" role="tab" class="os-pill" data-os="linux" aria-selected="false">Linux</button>
      <button type="button" role="tab" class="os-pill" data-os="ios" aria-selected="false">iPhone</button>
    </div>

    <!-- Windows -->
    <section class="panel active" data-panel="windows">
      <div class="app-head">
        <h2>NekoHub App</h2>
        <span class="ver-badge">v2.15.1</span>
      </div>
      <div class="cta-row">
        <a class="btn-primary" href="/dl/setup">Download for Windows (x64)</a>
        <a class="btn-secondary" href="/dl/windows">Standalone Binary (.exe)</a>
      </div>
      <p class="req-title">Minimum Requirements</p>
      <p class="req-desc">Windows 10 (64-bit) or later · Silent 1-click installer, auto-starts &amp; opens immediately</p>

      <details class="cli-box">
        <summary>Prefer PowerShell CLI?</summary>
        <div class="code-row">
          <code id="cmd-win">irm ${safeOrigin}/install.ps1 | iex</code>
          <button type="button" class="copy-btn" data-copy="cmd-win">Copy</button>
        </div>
      </details>
    </section>

    <!-- macOS -->
    <section class="panel" data-panel="macos">
      <div class="app-head">
        <h2>NekoHub for macOS</h2>
        <span class="ver-badge">v2.15.1</span>
      </div>
      <div class="cta-row">
        <a class="btn-primary" href="/dl/macos">Download for Apple Silicon</a>
      </div>
      <p class="req-title">Minimum Requirements</p>
      <p class="req-desc">macOS 13 Ventura or later (ARM64)</p>
      <details class="cli-box" open>
        <summary>1-line Terminal Installer</summary>
        <div class="code-row">
          <code id="cmd-mac">curl -fsSL ${safeOrigin}/install.sh | sh</code>
          <button type="button" class="copy-btn" data-copy="cmd-mac">Copy</button>
        </div>
      </details>
    </section>

    <!-- Linux -->
    <section class="panel" data-panel="linux">
      <div class="app-head">
        <h2>NekoHub for Linux</h2>
        <span class="ver-badge">v2.15.1</span>
      </div>
      <div class="cta-row">
        <a class="btn-primary" href="/dl/linux">Download for Linux (x64)</a>
      </div>
      <p class="req-title">Minimum Requirements</p>
      <p class="req-desc">Ubuntu 22.04+, Debian 12+, Fedora 39+ (x86_64)</p>
      <details class="cli-box" open>
        <summary>1-line Shell Installer</summary>
        <div class="code-row">
          <code id="cmd-lin">curl -fsSL ${safeOrigin}/install.sh | sh</code>
          <button type="button" class="copy-btn" data-copy="cmd-lin">Copy</button>
        </div>
      </details>
    </section>

    <!-- iPhone -->
    <section class="panel" data-panel="ios">
      <div class="app-head">
        <h2>NekoHub for iPhone</h2>
        <span class="ver-badge">v2.15.1</span>
      </div>
      <div class="cta-row">
        <a class="btn-primary" href="/dl/ios">Download iOS Package (.ipa)</a>
        <a class="btn-secondary" href="/">Open Web App (PWA)</a>
      </div>
      <p class="req-title">Minimum Requirements</p>
      <p class="req-desc">iOS 17 or later · Install directly from your PC via USB inside NekoHub Settings</p>
    </section>
  </main>

  <script nonce="${safeNonce}">
    (function () {
      const pills = Array.from(document.querySelectorAll('.os-pill'));
      const panels = Array.from(document.querySelectorAll('.panel'));
      function selectOs(os) {
        pills.forEach(p => p.setAttribute('aria-selected', String(p.dataset.os === os)));
        panels.forEach(s => s.classList.toggle('active', s.dataset.panel === os));
      }
      pills.forEach(p => p.addEventListener('click', () => selectOs(p.dataset.os)));
      const ua = navigator.userAgent || '';
      if (/iPhone|iPad|iPod/i.test(ua)) selectOs('ios');
      else if (/Macintosh|Mac OS X/i.test(ua)) selectOs('macos');
      else if (/Linux/i.test(ua) && !/Android/i.test(ua)) selectOs('linux');
      else selectOs('windows');

      const themeBtn = document.getElementById('themeBtn');
      themeBtn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') || 'light';
        const next = cur === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        themeBtn.textContent = next === 'light' ? 'Dark' : 'Light';
      });

      document.querySelectorAll('.copy-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const el = document.getElementById(btn.dataset.copy);
          if (!el) return;
          try {
            await navigator.clipboard.writeText(el.textContent || '');
            const prev = btn.textContent;
            btn.textContent = 'Copied ✓';
            setTimeout(() => { btn.textContent = prev; }, 1400);
          } catch {}
        });
      });
    })();
  </script>
</body>
</html>`;
}
