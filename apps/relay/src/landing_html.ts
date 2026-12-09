/**
 * Concept 3 ("Full-Page Blueprint") Public Landing Page for NekoHub (`https://nekohub.holilihu.online/`).
 * - Unified 1120px Swiss vertical rail, Paper Light default with Obsidian Dark toggle & VI/EN switcher
 * - Zero terminal walls on first load: OS-detected 1-click installer CTA (`NekoHubSetup.exe`)
 * - Interactive dual-device Desktop <-> iPhone preview (live clickable approval sync)
 * - 3-card flat hairline Bento (`Cục bộ 100%`, `Đa Harness`, `Cài ẩn 1 chạm` with live NekoHubSetup mini-window)
 * - Disciplined `#0E0F12` dark contrast Cloud Portal band (hydrates real devices if signed in)
 * - Poke.com x Devin Desktop warm alabaster footer with monumental debossed `NekoHub` wordmark & Neko Peek mascot
 */
export function renderLandingHtml(origin: string, scriptNonce = ''): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');

  return `<!doctype html>
<html lang="vi" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" id="metaThemeColor" content="#ffffff" />
  <meta name="description" content="Điều khiển Antigravity, Claude Code, Codex trên máy tính từ ngay điện thoại. Cục bộ 100%, cài ẩn 1 chạm." />
  <title>NekoHub — Điều khiển AI trên máy tính từ điện thoại</title>
  <link rel="icon" type="image/png" href="/neko-peek.png" />
  <script nonce="${safeNonce}">
    try {
      var savedTheme = localStorage.getItem('neko_web_theme');
      if (savedTheme === 'dark' || savedTheme === 'light') {
        document.documentElement.dataset.theme = savedTheme;
        var metaCs = document.querySelector('meta[name="color-scheme"]');
        if (metaCs) metaCs.setAttribute('content', savedTheme);
        var metaTc = document.getElementById('metaThemeColor');
        if (metaTc) metaTc.setAttribute('content', savedTheme === 'dark' ? '#0b0c0e' : '#ffffff');
      }
      var savedLang = localStorage.getItem('neko_web_lang');
      if (savedLang === 'en' || savedLang === 'vi') {
        document.documentElement.lang = savedLang;
      }
    } catch {}
  </script>
  <style>
    :root {
      color-scheme: light dark;
      --rail: 1120px;
      --gutter: clamp(20px, 4vw, 32px);
      --header-h: 64px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);

      /* Paper Light (Default) */
      --bg: #ffffff;
      --surface: #f7f7f8;
      --surface-2: #efeff2;
      --border: rgba(17, 24, 39, 0.09);
      --border-strong: rgba(17, 24, 39, 0.18);
      --ink: #111114;
      --ink-2: #3f3f46;
      --muted: #6b7280;
      --cta: #111114;
      --cta-hover: #27272e;
      --cta-ink: #ffffff;
      --accent: #2563eb;
      --accent-soft: #eef4ff;
      --ok: #059669;
      --ok-soft: rgba(5, 150, 105, 0.10);
      --footer-bg: #f5f4f0;
      --footer-deboss: rgba(17, 24, 39, 0.065);
      --footer-deboss-stroke: rgba(17, 24, 39, 0.09);
    }

    :root[data-theme="dark"],
    :root:has(> head > meta[name="color-scheme"][content="dark"]) {
      color-scheme: dark;
      --bg: #0b0c0e;
      --surface: #131418;
      --surface-2: #1c1d23;
      --border: rgba(255, 255, 255, 0.09);
      --border-strong: rgba(255, 255, 255, 0.18);
      --ink: #f4f4f6;
      --ink-2: #c8c8d4;
      --muted: #8f8fa0;
      --cta: #f4f4f6;
      --cta-hover: #e2e2ea;
      --cta-ink: #0b0c0e;
      --accent: #60a5fa;
      --accent-soft: rgba(96, 165, 250, 0.14);
      --ok: #34d399;
      --ok-soft: rgba(52, 211, 153, 0.12);
      --footer-bg: #0e0f12;
      --footer-deboss: rgba(255, 255, 255, 0.045);
      --footer-deboss-stroke: rgba(255, 255, 255, 0.07);
    }

    :root[data-theme="light"] {
      color-scheme: light;
    }

    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      min-height: 100dvh;
      background: var(--bg);
      color: var(--ink);
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      line-height: 1.5;
    }

    a { color: inherit; text-decoration: none; }
    button { font-family: inherit; cursor: pointer; }
    img { display: block; max-width: 100%; }
    button:focus-visible, a:focus-visible, summary:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    section[id] {
      scroll-margin-top: calc(var(--header-h) + 18px);
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
        scroll-behavior: auto !important;
      }
    }

    .rail {
      width: min(var(--rail), 100%);
      margin-inline: auto;
      padding-inline: var(--gutter);
    }

    /* ── Sticky Single-Rail Header ───────────────────────────────────────── */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 40;
      height: var(--header-h);
      background: color-mix(in srgb, var(--bg) 92%, transparent);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
    }
    .header-inner {
      height: 100%;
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
      font-weight: 650;
      letter-spacing: -0.025em;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .brand img {
      width: 28px;
      height: 28px;
      object-fit: contain;
    }

    .nav-links {
      display: flex;
      align-items: center;
      gap: 24px;
      list-style: none;
      margin: 0;
      padding: 0;
      font-size: 13.5px;
      color: var(--muted);
    }
    .nav-links a {
      transition: color 120ms var(--ease);
      white-space: nowrap;
    }
    .nav-links a:hover { color: var(--ink); }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 32px;
      min-width: 32px;
      padding: 0 9px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--ink-2);
      font-size: 12px;
      font-weight: 500;
      transition: border-color 120ms var(--ease), background-color 120ms var(--ease), color 120ms var(--ease);
    }
    .icon-btn:hover {
      border-color: var(--border-strong);
      background: var(--surface);
      color: var(--ink);
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      border-radius: 8px;
      font-weight: 550;
      letter-spacing: -0.01em;
      white-space: nowrap;
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease), color 120ms var(--ease);
    }
    .btn-sm {
      height: 34px;
      padding: 0 14px;
      font-size: 13px;
    }
    .btn-lg {
      height: 44px;
      padding: 0 22px;
      font-size: 14.5px;
    }
    .btn-primary {
      background: var(--cta);
      color: var(--cta-ink);
      border: 1px solid var(--cta);
    }
    .btn-primary:hover {
      background: var(--cta-hover);
      border-color: var(--cta-hover);
    }
    .btn-outline {
      background: var(--bg);
      color: var(--ink);
      border: 1px solid var(--border-strong);
    }
    .btn-outline:hover {
      background: var(--surface);
    }

    .mobile-menu-btn { display: none; }
    #mobile-nav[popover] {
      position: fixed;
      inset: calc(var(--header-h) + 8px) 16px auto 16px;
      margin: 0;
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border-strong);
      background: var(--bg);
      color: var(--ink);
      max-width: 360px;
      margin-inline: auto;
    }
    #mobile-nav ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 4px;
    }
    #mobile-nav a {
      display: block;
      padding: 10px 12px;
      border-radius: 6px;
      font-size: 14px;
      font-weight: 500;
    }
    #mobile-nav a:hover { background: var(--surface); }

    @media (max-width: 820px) {
      .nav-links { display: none; }
      .header-cta-desktop { display: none; }
      .mobile-menu-btn { display: inline-flex; }
    }

    /* ── Section 1: Hero + Dual-Device Interactive Showcase ──────────────── */
    .hero {
      padding: clamp(44px, 7vw, 76px) 0 clamp(36px, 5vw, 56px);
      text-align: center;
    }
    .hero h1 {
      margin: 0 auto;
      max-width: 780px;
      font-size: clamp(2.2rem, 5vw, 3.65rem);
      font-weight: 700;
      line-height: 1.08;
      letter-spacing: -0.04em;
      text-wrap: balance;
    }
    .hero-sub {
      margin: 16px auto 0;
      max-width: 560px;
      font-size: clamp(15px, 1.8vw, 17px);
      color: var(--muted);
      line-height: 1.55;
      text-wrap: pretty;
    }
    .hero-cta-row {
      margin-top: 26px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 10px;
    }
    .hero-meta {
      margin-top: 12px;
      font-size: 12.5px;
      color: var(--muted);
    }

    /* Interactive Product Stage (Desktop + iPhone synced live) */
    .stage-wrap {
      margin-top: clamp(32px, 5vw, 48px);
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface);
      padding: clamp(16px, 3vw, 28px);
      text-align: left;
    }
    .stage-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 18px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }
    .stage-tabs {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .stage-tab {
      height: 30px;
      padding: 0 11px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
      transition: border-color 120ms var(--ease), color 120ms var(--ease), background-color 120ms var(--ease);
    }
    .stage-tab:hover { color: var(--ink); border-color: var(--border-strong); }
    .stage-tab[aria-selected="true"] {
      background: var(--cta);
      color: var(--cta-ink);
      border-color: var(--cta);
    }
    .stage-relay-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      color: var(--muted);
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .dot-live {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--ok);
      flex-shrink: 0;
    }

    .devices-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) auto minmax(0, 0.78fr);
      align-items: stretch;
      gap: 16px;
    }
    .bridge-rail {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 0 2px;
    }
    .bridge-line {
      width: 36px;
      border-top: 1.5px dashed var(--border-strong);
    }
    .bridge-tag {
      font-size: 10.5px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      color: var(--muted);
      white-space: nowrap;
    }

    /* Desktop Mockup Window */
    .desk-win {
      border: 1px solid var(--border-strong);
      border-radius: 10px;
      background: var(--bg);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .desk-bar {
      min-height: 36px;
      padding: 6px 12px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    .win-dots { display: inline-flex; gap: 5px; flex-shrink: 0; }
    .win-dots span {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: var(--border-strong);
    }
    .desk-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      color: var(--ink);
      white-space: nowrap;
    }
    .desk-status {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 500;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--ok-soft);
      color: var(--ok);
      white-space: nowrap;
      flex-shrink: 0;
    }
    @media (max-width: 440px) {
      .win-dots { display: none; }
      .desk-title { font-size: 11.5px; }
    }
    .desk-body {
      display: grid;
      grid-template-columns: 158px minmax(0, 1fr);
      flex: 1;
      min-height: 296px;
    }
    .desk-side {
      border-right: 1px solid var(--border);
      background: var(--surface);
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
    }
    .desk-side-lbl {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      padding: 2px 8px 6px;
    }
    .desk-item {
      padding: 6px 8px;
      border-radius: 6px;
      color: var(--ink-2);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .desk-item.active {
      background: var(--bg);
      color: var(--ink);
      font-weight: 600;
      border: 1px solid var(--border);
    }
    .desk-main {
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 12px;
    }
    .desk-diff-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border);
    }
    .diff-nums {
      display: inline-flex;
      gap: 6px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
    }
    .diff-add { color: var(--ok); }
    .diff-del { color: #dc2626; }
    .code-box {
      border: 1px solid var(--border);
      border-radius: 7px;
      background: var(--surface);
      padding: 10px 12px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11.5px;
      line-height: 1.65;
      color: var(--ink-2);
      overflow-x: auto;
    }
    .code-line { display: block; white-space: pre; }
    .code-line.add { background: var(--ok-soft); color: var(--ink); margin: 0 -12px; padding: 0 12px; }
    .code-line.del { background: rgba(220, 38, 38, 0.08); color: var(--muted); margin: 0 -12px; padding: 0 12px; }
    .desk-composer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border: 1px solid var(--border);
      border-radius: 7px;
      background: var(--surface);
      font-size: 11.5px;
      color: var(--muted);
    }
    .model-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
      color: var(--ink);
    }

    /* iPhone Mockup */
    .phone-frame {
      border: 2px solid var(--border-strong);
      border-radius: 24px;
      background: var(--bg);
      padding: 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      min-height: 332px;
    }
    .phone-notch {
      width: 64px;
      height: 14px;
      border-radius: 999px;
      background: var(--ink);
      margin: 0 auto 4px;
      opacity: 0.85;
    }
    .phone-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 650;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border);
    }
    .phone-head-l {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .phone-msg {
      padding: 9px 10px;
      border-radius: 8px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 12px;
      color: var(--ink-2);
      line-height: 1.45;
    }
    .phone-approval {
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      background: var(--bg);
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .phone-approval-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--ink);
    }
    .phone-approval-cmd {
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11px;
      color: var(--muted);
      background: var(--surface);
      padding: 5px 7px;
      border-radius: 5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .phone-approve-btn {
      width: 100%;
      height: 32px;
      border-radius: 6px;
      border: 1px solid var(--cta);
      background: var(--cta);
      color: var(--cta-ink);
      font-size: 12px;
      font-weight: 600;
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease), color 120ms var(--ease);
    }
    .phone-approve-btn:hover { background: var(--cta-hover); }
    .phone-approve-btn[data-approved="true"] {
      background: var(--ok-soft);
      border-color: var(--ok);
      color: var(--ok);
    }
    .phone-pill {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 10px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      font-size: 11px;
      color: var(--ink-2);
      font-weight: 500;
    }

    @media (max-width: 900px) {
      .devices-grid { grid-template-columns: 1fr; }
      .bridge-rail { flex-direction: row; padding: 4px 0; }
      .bridge-line { width: 24px; }
      .desk-body { grid-template-columns: 1fr; }
      .desk-side { display: none; }
    }

    /* ── Section 2: 3-Column Flat Hairline Bento (Concept 3) ─────────────── */
    .bento-section {
      padding: clamp(20px, 3vw, 32px) 0 clamp(48px, 6vw, 72px);
    }
    .bento-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .bento-card {
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface);
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 18px;
      transition: border-color 120ms var(--ease);
    }
    .bento-card:hover { border-color: var(--border-strong); }
    .bento-card h2 {
      margin: 0;
      font-size: 16px;
      font-weight: 650;
      letter-spacing: -0.02em;
    }
    .bento-card p {
      margin: 4px 0 0;
      font-size: 13px;
      color: var(--muted);
    }

    /* Card 1: 3-node zero-trust flow */
    .flow-diagram {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 16px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .flow-node {
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .flow-arrow {
      color: var(--muted);
      font-size: 13px;
      font-family: ui-monospace, monospace;
    }

    /* Card 2: 5 Harnesses pills */
    .harness-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      padding: 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .harness-pill {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface);
      font-size: 12px;
      font-weight: 550;
      color: var(--ink-2);
    }

    /* Card 3: Miniature NekoHubSetup.exe GDI+ Window */
    .mini-setup {
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      background: #ffffff;
      color: #111114;
      color-scheme: only light;
      padding: 10px 12px 12px;
      position: relative;
      overflow: hidden;
    }
    .mini-setup::after {
      content: "";
      position: absolute;
      inset: auto 0 0 0;
      height: 5px;
      background: linear-gradient(90deg, rgba(254, 215, 170, 0.6), rgba(191, 219, 254, 0.55), rgba(167, 243, 208, 0.55));
    }
    .mini-setup-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 10.5px;
      color: #6b7280;
      margin-bottom: 10px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
    }
    .mini-setup-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .mini-setup-info {
      flex: 1;
      min-width: 0;
    }
    .mini-setup-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      color: #111114;
      margin-bottom: 6px;
      font-variant-numeric: tabular-nums;
    }
    .mini-track {
      height: 5px;
      border-radius: 999px;
      background: #e5e7eb;
      overflow: hidden;
    }
    .mini-fill {
      height: 100%;
      width: 84%;
      border-radius: 999px;
      background: #2563eb;
      transition: width 600ms var(--ease);
    }

    @media (max-width: 900px) {
      .bento-grid { grid-template-columns: 1fr; }
    }

    /* ── Section 3: Disciplined Dark Contrast Cloud Band (Concept 3) ─────── */
    .cloud-band {
      background: #0e0f12;
      color: #f4f4f6;
      color-scheme: only dark;
      padding: clamp(56px, 8vw, 88px) 0;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    .cloud-card {
      max-width: 520px;
      margin-inline: auto;
      border: 1px solid rgba(255, 255, 255, 0.11);
      border-radius: 12px;
      background: #14151a;
      padding: clamp(24px, 4vw, 34px);
      text-align: center;
    }
    .cloud-card-logo {
      margin: 0 auto 14px;
      width: 54px;
      height: 54px;
      object-fit: contain;
    }
    .cloud-card h2 {
      margin: 0;
      font-size: clamp(19px, 2.4vw, 22px);
      font-weight: 650;
      letter-spacing: -0.025em;
      color: #f4f4f6;
    }
    .cloud-card-sub {
      margin: 5px 0 22px;
      font-size: 13px;
      color: #8f8fa0;
    }
    .machine-list {
      display: grid;
      gap: 8px;
      text-align: left;
    }
    .machine-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.09);
      background: #1a1b22;
      transition: border-color 120ms var(--ease), background-color 120ms var(--ease);
      min-width: 0;
    }
    .machine-row:hover {
      border-color: rgba(255, 255, 255, 0.22);
      background: #20222b;
    }
    .machine-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 10px;
      min-width: 0;
    }
    @media (max-width: 480px) {
      .cloud-card { padding: 22px 16px; }
      .machine-row { padding: 10px 11px; }
      .machine-btn { padding: 0 10px; font-size: 11.5px; }
    }
    .machine-name {
      font-size: 13.5px;
      font-weight: 600;
      color: #f4f4f6;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .machine-state {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      color: #34d399;
      white-space: nowrap;
    }
    .machine-state.offline { color: #8f8fa0; }
    .machine-state-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: currentColor;
    }
    .machine-btn {
      height: 30px;
      padding: 0 12px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.06);
      color: #f4f4f6;
      font-size: 12px;
      font-weight: 550;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .machine-btn:hover {
      background: #f4f4f6;
      color: #0b0c0e;
      border-color: #f4f4f6;
    }
    .cloud-foot {
      margin-top: 18px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 16px;
      font-size: 12.5px;
      color: #9ca3af;
    }
    .cloud-foot a {
      color: #e5e7eb;
      text-decoration: underline;
      text-underline-offset: 3px;
      text-decoration-color: rgba(255, 255, 255, 0.25);
    }
    .cloud-foot a:hover { text-decoration-color: #ffffff; }

    /* ── Section 4: Poke.com x Devin Monumental Editorial Footer ─────────── */
    .site-footer {
      position: relative;
      background: var(--footer-bg);
      padding-top: clamp(48px, 6vw, 72px);
      overflow: hidden;
    }
    .footer-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 28px;
      position: relative;
      z-index: 2;
    }
    .footer-col h3 {
      margin: 0 0 12px;
      font-size: 13px;
      font-weight: 650;
      color: var(--ink);
    }
    .footer-col ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 8px;
      font-size: 13px;
      color: var(--muted);
    }
    .footer-col a:hover { color: var(--ink); }

    .made-by {
      margin-top: 36px;
      position: relative;
      z-index: 2;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--muted);
    }
    .made-by strong {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
      color: var(--ink-2);
    }

    .footer-monument {
      position: relative;
      margin-top: clamp(18px, 3vw, 28px);
      height: clamp(86px, 14vw, 178px);
      user-select: none;
      pointer-events: none;
    }
    .monument-word {
      position: absolute;
      left: 0;
      bottom: -0.18em;
      margin: 0;
      font-size: clamp(68px, 16.5vw, 214px);
      font-weight: 750;
      letter-spacing: -0.055em;
      line-height: 0.85;
      color: var(--footer-deboss);
      -webkit-text-stroke: 1px var(--footer-deboss-stroke);
      white-space: nowrap;
    }
    .monument-neko {
      position: absolute;
      right: clamp(4px, 2vw, 20px);
      bottom: -24px;
      width: clamp(112px, 15vw, 196px);
      height: clamp(112px, 15vw, 196px);
      object-fit: contain;
      z-index: 3;
    }

    @media (max-width: 720px) {
      .footer-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="rail header-inner">
      <a class="brand" href="/">
        <img src="/neko-peek.png" width="28" height="28" alt="" />
        <span>NekoHub</span>
      </a>

      <nav aria-label="Điều hướng chính">
        <ul class="nav-links">
          <li><a href="#features" data-i18n="navFeatures">Tính năng</a></li>
          <li><a href="/download" data-i18n="navDownload">Tải xuống</a></li>
          <li><a href="/app" id="navPortalLink" data-i18n="navSignIn">Đăng nhập</a></li>
        </ul>
      </nav>

      <div class="header-actions">
        <button type="button" class="icon-btn" id="langBtn" aria-label="Đổi ngôn ngữ">VI</button>
        <button type="button" class="icon-btn" id="themeBtn" aria-label="Đổi giao diện sáng tối">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4"></circle>
            <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"></path>
          </svg>
        </button>
        <a class="btn btn-sm btn-primary header-cta-desktop" id="headerCta" href="/dl/setup" data-i18n="ctaWindows">Tải cho Windows</a>
        <button type="button" class="icon-btn mobile-menu-btn" popovertarget="mobile-nav" aria-label="Mở menu">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16"></path>
          </svg>
        </button>
      </div>
    </div>

    <nav id="mobile-nav" popover="auto" aria-label="Menu di động">
      <ul>
        <li><a href="#features" data-i18n="navFeatures">Tính năng</a></li>
        <li><a href="/download" data-i18n="navDownload">Tải xuống</a></li>
        <li><a href="/app" data-i18n="navSignIn">Đăng nhập Cloud</a></li>
      </ul>
    </nav>
  </header>

  <main>
    <!-- ── Section 1: Paper Light Hero + Interactive Dual-Device Preview ── -->
    <section class="hero">
      <div class="rail">
        <h1 data-i18n="heroTitle">Điều khiển AI trên máy tính<br />từ điện thoại</h1>
        <p class="hero-sub" data-i18n="heroSub">
          Kết nối an toàn, mượt mà và trực tiếp từ iPhone của bạn đến Antigravity, Claude Code và Codex trên PC.
        </p>

        <div class="hero-cta-row">
          <a class="btn btn-lg btn-primary" id="heroPrimaryCta" href="/dl/setup">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" id="heroOsIcon">
              <path d="M3 5.5 10.8 4.4v7.2H3V5.5Zm8.9-1.25L21 3v8.6h-9.1V4.25ZM3 12.6h7.8v7.1L3 18.6v-6Zm8.9 0H21V21l-9.1-1.3V12.6Z"/>
            </svg>
            <span id="heroPrimaryLabel" data-i18n="ctaWindows">Tải cho Windows</span>
          </a>
          <a class="btn btn-lg btn-outline" href="/app" data-i18n="ctaPortal">Mở cổng Cloud</a>
        </div>
        <p class="hero-meta" data-i18n="heroMeta">
          Windows 10/11 · macOS · Linux · iPhone — Cài ẩn 15 giây, không cần dòng lệnh
        </p>

        <!-- Interactive Live Dual-Device Preview -->
        <div class="stage-wrap">
          <div class="stage-toolbar">
            <div class="stage-tabs" role="tablist" aria-label="Tình huống sử dụng">
              <button type="button" class="stage-tab" role="tab" aria-selected="true" data-scene="approve" data-i18n="tabApprove">1. Duyệt lệnh 1 chạm</button>
              <button type="button" class="stage-tab" role="tab" aria-selected="false" data-scene="models" data-i18n="tabModels">2. Đổi mô hình AI</button>
              <button type="button" class="stage-tab" role="tab" aria-selected="false" data-scene="sync" data-i18n="tabSync">3. Đồng bộ trực tiếp</button>
            </div>
            <div class="stage-relay-pill">
              <span class="dot-live" aria-hidden="true"></span>
              <span>Zero-Trust Relay · Live</span>
            </div>
          </div>

          <div class="devices-grid">
            <!-- Desktop Workspace -->
            <div class="desk-win">
              <div class="desk-bar">
                <div class="win-dots" aria-hidden="true"><span></span><span></span><span></span></div>
                <div class="desk-title">
                  <img src="/neko-peek.png" width="18" height="18" alt="" />
                  <span>NekoHub Desktop</span>
                </div>
                <span class="desk-status" id="deskStatusBadge">
                  <span class="dot-live" aria-hidden="true"></span>
                  <span id="deskStatusText">Đang đồng bộ</span>
                </span>
              </div>
              <div class="desk-body">
                <aside class="desk-side" aria-label="Danh sách Harness">
                  <span class="desk-side-lbl">Harness</span>
                  <div class="desk-item active"><span>Antigravity</span><span>●</span></div>
                  <div class="desk-item"><span>Claude Code</span></div>
                  <div class="desk-item"><span>Codex</span></div>
                  <div class="desk-item"><span>OpenCode</span></div>
                  <div class="desk-item"><span>Neko Core</span></div>
                </aside>
                <div class="desk-main">
                  <div>
                    <div class="desk-diff-head">
                      <span id="deskFileTitle">src/auth/verify.ts</span>
                      <span class="diff-nums">
                        <span class="diff-add">+42</span>
                        <span class="diff-del">-8</span>
                      </span>
                    </div>
                    <div class="code-box" id="deskCodeBox">
                      <span class="code-line del">- async function verify(token: string) {</span>
                      <span class="code-line add">+ async function verify(token: string) {</span>
                      <span class="code-line">    if (!token) return false;</span>
                      <span class="code-line add">+   return await relay.verify(token);</span>
                      <span class="code-line">  }</span>
                    </div>
                  </div>
                  <div class="desk-composer">
                    <span class="model-chip" id="deskModelChip">Gemini 4 Neon · Sâu</span>
                    <span id="deskRightHint">Toàn quyền (Turbo)</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Live Connector -->
            <div class="bridge-rail" aria-hidden="true">
              <span class="bridge-line"></span>
              <span class="bridge-tag">PC ↔ iPhone</span>
              <span class="bridge-line"></span>
            </div>

            <!-- iPhone NekoHub App -->
            <div class="phone-frame">
              <div>
                <div class="phone-notch" aria-hidden="true"></div>
                <div class="phone-head">
                  <span class="phone-head-l">
                    <img src="/neko-peek.png" width="18" height="18" alt="" />
                    <span>NekoHub</span>
                  </span>
                  <span style="font-size:11px;color:var(--ok);">● Online</span>
                </div>
              </div>

              <div class="phone-msg" id="phoneMsg">
                Đã sửa xong lỗi xác thực và cập nhật bộ kiểm thử.
              </div>

              <div class="phone-approval">
                <span class="phone-approval-title" id="phoneCardTitle">Duyệt chạy kiểm thử</span>
                <div class="phone-approval-cmd" id="phoneCardCmd">pnpm test -- auth.spec.ts</div>
                <button type="button" class="phone-approve-btn" id="phoneActionBtn" data-approved="false">
                  Cho phép
                </button>
              </div>

              <div class="phone-pill">
                <span id="phoneModelPill">Gemini 4 Neon · Sâu</span>
                <span>↑</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Section 2: 3-Column Flat Hairline Bento ──────────────────────── -->
    <section class="bento-section" id="features">
      <div class="rail">
        <div class="bento-grid">
          <article class="bento-card">
            <div>
              <h2 data-i18n="b1Title">Cục bộ 100%</h2>
              <p data-i18n="b1Sub">Mã nguồn và tài khoản AI không rời khỏi máy tính</p>
            </div>
            <div class="flow-diagram" aria-label="Kiến trúc Zero-Trust">
              <span class="flow-node">PC</span>
              <span class="flow-arrow">↔</span>
              <span class="flow-node">Relay</span>
              <span class="flow-arrow">↔</span>
              <span class="flow-node">iPhone</span>
            </div>
          </article>

          <article class="bento-card">
            <div>
              <h2 data-i18n="b2Title">Đa Harness</h2>
              <p data-i18n="b2Sub">Hợp nhất mọi AI Agent cài sẵn trên máy của bạn</p>
            </div>
            <div class="harness-pills">
              <span class="harness-pill">Antigravity</span>
              <span class="harness-pill">Claude Code</span>
              <span class="harness-pill">Codex</span>
              <span class="harness-pill">OpenCode</span>
              <span class="harness-pill">Neko Core</span>
            </div>
          </article>

          <article class="bento-card">
            <div>
              <h2 data-i18n="b3Title">Cài ẩn 1 chạm</h2>
              <p data-i18n="b3Sub">Nhanh chóng như Chrome, không checkbox phức tạp</p>
            </div>
            <div class="mini-setup" aria-label="Minh họa bộ cài NekoHubSetup.exe">
              <div class="mini-setup-bar">
                <span>NekoHubSetup.exe</span>
                <span>—  ×</span>
              </div>
              <div class="mini-setup-row">
                <img src="/neko-peek.png" width="36" height="36" alt="" />
                <div class="mini-setup-info">
                  <div class="mini-setup-label">
                    <span id="miniSetupText" data-i18n="setupInstalling">Đang cài đặt...</span>
                    <span id="miniSetupPct">84%</span>
                  </div>
                  <div class="mini-track">
                    <div class="mini-fill" id="miniSetupFill"></div>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- ── Section 3: Disciplined Dark Contrast Cloud Band ──────────────── -->
    <section class="cloud-band" id="cloud">
      <div class="rail">
        <div class="cloud-card">
          <img class="cloud-card-logo" src="/neko-peek.png" width="54" height="54" alt="NekoHub" />
          <h2 data-i18n="cloudTitle">Chào mừng đến với NekoHub</h2>
          <p class="cloud-card-sub" id="cloudSub" data-i18n="cloudSub">Thiết bị đang kết nối qua Zero-Trust Relay</p>

          <div class="machine-list" id="machineList">
            <div class="machine-row">
              <div class="machine-left">
                <span class="machine-name">desktop-pllo4hg</span>
                <span class="machine-state">
                  <span class="machine-state-dot" aria-hidden="true"></span>
                  <span data-i18n="online">Trực tuyến</span>
                </span>
              </div>
              <a class="machine-btn" href="/app" data-i18n="openWorkspace">Mở Workspace</a>
            </div>
            <div class="machine-row">
              <div class="machine-left">
                <span class="machine-name">macbook-pro</span>
                <span class="machine-state">
                  <span class="machine-state-dot" aria-hidden="true"></span>
                  <span data-i18n="online">Trực tuyến</span>
                </span>
              </div>
              <a class="machine-btn" href="/app" data-i18n="openWorkspace">Mở Workspace</a>
            </div>
          </div>

          <div class="cloud-foot">
            <a href="/app" id="cloudLoginLink" data-i18n="cloudCta">Đăng nhập vào máy của bạn →</a>
            <a href="/download" data-i18n="cloudDlLink">Tải cho mọi hệ điều hành</a>
          </div>
        </div>
      </div>
    </section>
  </main>

  <!-- ── Section 4: Poke.com x Devin Monumental Editorial Footer ────────── -->
  <footer class="site-footer">
    <div class="rail">
      <div class="footer-grid">
        <div class="footer-col">
          <h3 data-i18n="fProduct">Sản phẩm</h3>
          <ul>
            <li><a href="#features" data-i18n="navFeatures">Tính năng</a></li>
            <li><a href="/download" data-i18n="navDownload">Tải xuống</a></li>
            <li><a href="/app" data-i18n="fPortal">Cổng Cloud</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3 data-i18n="fPlatforms">Nền tảng</h3>
          <ul>
            <li><a href="/dl/setup">Windows (.exe)</a></li>
            <li><a href="/download#macos">macOS (Apple Silicon)</a></li>
            <li><a href="/download#ios">iPhone (.ipa / PWA)</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3 data-i18n="fResources">Tài nguyên</h3>
          <ul>
            <li><a href="/download" data-i18n="fInstallGuide">Hướng dẫn cài đặt</a></li>
            <li><a href="https://github.com/meiiie/neko-hub" target="_blank" rel="noopener">GitHub</a></li>
            <li><a href="https://github.com/meiiie/neko-hub/releases" target="_blank" rel="noopener" data-i18n="fReleases">Phiên bản phát hành</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Neko Core</h3>
          <ul>
            <li><a href="/app" data-i18n="navSignIn">Đăng nhập</a></li>
            <li><a href="/download" data-i18n="fCliOption">Cài qua CLI</a></li>
          </ul>
        </div>
      </div>

      <div class="made-by">
        <span>made by</span>
        <strong>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 10.6c-4.7 0-8.6 2.8-8.6 6.4 0 2.6 2.4 4.8 8.6 4.8s8.6-2.2 8.6-4.8c0-3.6-3.9-6.4-8.6-6.4Zm-4.9-5.8c-.4 0-.7.3-.8.7L5.6 10c1.7-1.1 3.9-1.7 6.4-1.7s4.7.6 6.4 1.7l-.7-4.5c-.1-.4-.4-.7-.8-.7-.3 0-.6.1-.8.3l-2.3 2c-.6-.1-1.2-.2-1.8-.2s-1.2.1-1.8.2l-2.3-2c-.2-.2-.5-.3-.8-.3Z"/>
          </svg>
          <span>Neko Core</span>
        </strong>
      </div>

      <div class="footer-monument" aria-hidden="true">
        <p class="monument-word">NekoHub</p>
        <img class="monument-neko" src="/neko-peek.png" width="196" height="196" alt="" />
      </div>
    </div>
  </footer>

  <script nonce="${safeNonce}">
    (function () {
      var ORIGIN = "${safeOrigin}";
      var COPY = {
        vi: {
          navFeatures: "Tính năng",
          navDownload: "Tải xuống",
          navSignIn: "Đăng nhập",
          navPortalAuthed: "Mở Cloud →",
          heroTitle: "Điều khiển AI trên máy tính<br />từ điện thoại",
          heroSub: "Kết nối an toàn, mượt mà và trực tiếp từ iPhone của bạn đến Antigravity, Claude Code và Codex trên PC.",
          ctaWindows: "Tải cho Windows",
          ctaMac: "Tải cho macOS",
          ctaLinux: "Tải cho Linux",
          ctaIos: "Mở trên iPhone",
          ctaPortal: "Mở cổng Cloud",
          heroMeta: "Windows 10/11 · macOS · Linux · iPhone — Cài ẩn 15 giây, không cần dòng lệnh",
          tabApprove: "1. Duyệt lệnh 1 chạm",
          tabModels: "2. Đổi mô hình AI",
          tabSync: "3. Đồng bộ trực tiếp",
          b1Title: "Cục bộ 100%",
          b1Sub: "Mã nguồn và tài khoản AI không rời khỏi máy tính",
          b2Title: "Đa Harness",
          b2Sub: "Hợp nhất mọi AI Agent cài sẵn trên máy của bạn",
          b3Title: "Cài ẩn 1 chạm",
          b3Sub: "Nhanh chóng như Chrome, không checkbox phức tạp",
          setupInstalling: "Đang cài đặt...",
          setupDone: "Đã sẵn sàng",
          cloudTitle: "Chào mừng đến với NekoHub",
          cloudSub: "Thiết bị đang kết nối qua Zero-Trust Relay",
          cloudSubLive: "Máy tính đã ghép với tài khoản của bạn",
          online: "Trực tuyến",
          offline: "Ngoại tuyến",
          openWorkspace: "Mở Workspace",
          cloudCta: "Đăng nhập vào máy của bạn →",
          cloudCtaAuthed: "Quản lý tất cả máy tính →",
          cloudDlLink: "Tải cho mọi hệ điều hành",
          fProduct: "Sản phẩm",
          fPortal: "Cổng Cloud",
          fPlatforms: "Nền tảng",
          fResources: "Tài nguyên",
          fInstallGuide: "Hướng dẫn cài đặt",
          fReleases: "Phiên bản phát hành",
          fCliOption: "Cài qua CLI",
        },
        en: {
          navFeatures: "Features",
          navDownload: "Download",
          navSignIn: "Sign in",
          navPortalAuthed: "Open Cloud →",
          heroTitle: "Control AI on your computer<br />from your phone",
          heroSub: "Connect securely and live from iPhone to Antigravity, Claude Code, and Codex running locally on your PC.",
          ctaWindows: "Download for Windows",
          ctaMac: "Download for macOS",
          ctaLinux: "Download for Linux",
          ctaIos: "Open on iPhone",
          ctaPortal: "Open Cloud Portal",
          heroMeta: "Windows 10/11 · macOS · Linux · iPhone — 15-second silent setup, zero terminal commands",
          tabApprove: "1. 1-Tap Approval",
          tabModels: "2. Switch AI Models",
          tabSync: "3. Live Sync",
          b1Title: "100% Local",
          b1Sub: "Source code and AI accounts never leave your machine",
          b2Title: "Multi-Harness",
          b2Sub: "Unified control across every coding agent you run",
          b3Title: "1-Click Silent Setup",
          b3Sub: "Chrome-fast install with zero wizard checkboxes",
          setupInstalling: "Installing NekoHub...",
          setupDone: "Ready to use",
          cloudTitle: "Welcome to NekoHub",
          cloudSub: "Connected devices over Zero-Trust Relay",
          cloudSubLive: "Computers linked to your account",
          online: "Online",
          offline: "Offline",
          openWorkspace: "Open Workspace",
          cloudCta: "Sign in to your computers →",
          cloudCtaAuthed: "Manage all computers →",
          cloudDlLink: "All platform downloads",
          fProduct: "Product",
          fPortal: "Cloud Portal",
          fPlatforms: "Platforms",
          fResources: "Resources",
          fInstallGuide: "Install guide",
          fReleases: "Releases",
          fCliOption: "CLI installer",
        }
      };

      var SCENES = {
        approve: {
          vi: {
            file: "src/auth/verify.ts",
            status: "Đang chờ duyệt",
            model: "Gemini 4 Neon · Sâu",
            hint: "Toàn quyền (Turbo)",
            msg: "Đã sửa xong lỗi xác thực và cập nhật bộ kiểm thử.",
            cardTitle: "Duyệt chạy kiểm thử",
            cardCmd: "pnpm test -- auth.spec.ts",
            btn: "Cho phép",
            btnDone: "✓ Đã duyệt · Đang chạy",
            statusDone: "Đã duyệt từ iPhone",
          },
          en: {
            file: "src/auth/verify.ts",
            status: "Awaiting approval",
            model: "Gemini 4 Neon · Deep",
            hint: "Turbo Mode",
            msg: "Fixed the session verification bug and updated unit tests.",
            cardTitle: "Approve test run",
            cardCmd: "pnpm test -- auth.spec.ts",
            btn: "Allow",
            btnDone: "✓ Approved · Running",
            statusDone: "Approved from iPhone",
          }
        },
        models: {
          vi: {
            file: "crates/gravity-core/src/sync.rs",
            status: "Đang đồng bộ",
            model: "Claude Opus 4.6 · Cao",
            hint: "Đổi trực tiếp 2 chiều",
            msg: "Đã chuyển sang Claude Opus 4.6 để rà soát kiến trúc Rust.",
            cardTitle: "Mô hình đang hoạt động",
            cardCmd: "Antigravity · Claude Code · Codex",
            btn: "Đổi sang Gemini 4 Neon",
            btnDone: "✓ Đã đổi sang Gemini 4 Neon",
            statusDone: "Đã đồng bộ mô hình",
          },
          en: {
            file: "crates/gravity-core/src/sync.rs",
            status: "Live synced",
            model: "Claude Opus 4.6 · High",
            hint: "2-way live switch",
            msg: "Switched to Claude Opus 4.6 to audit Rust concurrency safety.",
            cardTitle: "Active model & harness",
            cardCmd: "Antigravity · Claude Code · Codex",
            btn: "Switch to Gemini 4 Neon",
            btnDone: "✓ Switched to Gemini 4 Neon",
            statusDone: "Model synced live",
          }
        },
        sync: {
          vi: {
            file: "apps/relay/src/index.ts",
            status: "Trực tuyến · 18ms",
            model: "Gemini 4 Neon · Sâu",
            hint: "Khớp từng dòng chữ",
            msg: "Tác vụ nền đang build bản phát hành và sẽ tự báo khi hoàn tất.",
            cardTitle: "Tiến trình nền trên PC",
            cardCmd: "cargo build --release (2/2 xong)",
            btn: "Gửi lệnh tiếp theo",
            btnDone: "✓ Đã gửi thẳng vào Desktop",
            statusDone: "Đã nhận lệnh từ iPhone",
          },
          en: {
            file: "apps/relay/src/index.ts",
            status: "Live · 18ms",
            model: "Gemini 4 Neon · Deep",
            hint: "Token-level sync",
            msg: "Background build finished on your PC — ready to deploy.",
            cardTitle: "PC background task",
            cardCmd: "cargo build --release (2/2 passed)",
            btn: "Send follow-up",
            btnDone: "✓ Delivered straight to Desktop",
            statusDone: "Prompt synced to PC",
          }
        }
      };

      var lang = document.documentElement.lang === 'en' ? 'en' : 'vi';
      var activeScene = 'approve';
      var authed = false;

      function detectOs() {
        var ua = navigator.userAgent || '';
        if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
        if (/Mac OS X/i.test(ua)) return 'macos';
        if (/Linux/i.test(ua) && !/Android/i.test(ua)) return 'linux';
        return 'windows';
      }

      var os = detectOs();

      function applyOsCta() {
        var dict = COPY[lang];
        var label = dict.ctaWindows;
        var href = '/dl/setup';
        if (os === 'macos') { label = dict.ctaMac; href = '/download#macos'; }
        else if (os === 'linux') { label = dict.ctaLinux; href = '/download#linux'; }
        else if (os === 'ios') { label = dict.ctaIos; href = '/app'; }
        var heroCta = document.getElementById('heroPrimaryCta');
        var heroLbl = document.getElementById('heroPrimaryLabel');
        var headCta = document.getElementById('headerCta');
        if (heroCta) heroCta.setAttribute('href', href);
        if (heroLbl) heroLbl.textContent = label;
        if (headCta) {
          headCta.setAttribute('href', href);
          headCta.textContent = label;
        }
      }

      function renderScene(name) {
        activeScene = name;
        var s = SCENES[name][lang];
        document.querySelectorAll('.stage-tab').forEach(function (t) {
          t.setAttribute('aria-selected', t.getAttribute('data-scene') === name ? 'true' : 'false');
        });
        document.getElementById('deskFileTitle').textContent = s.file;
        document.getElementById('deskStatusText').textContent = s.status;
        document.getElementById('deskModelChip').textContent = s.model;
        document.getElementById('deskRightHint').textContent = s.hint;
        document.getElementById('phoneMsg').textContent = s.msg;
        document.getElementById('phoneCardTitle').textContent = s.cardTitle;
        document.getElementById('phoneCardCmd').textContent = s.cardCmd;
        document.getElementById('phoneModelPill').textContent = s.model;
        var btn = document.getElementById('phoneActionBtn');
        btn.setAttribute('data-approved', 'false');
        btn.textContent = s.btn;
      }

      function applyLanguage() {
        var dict = COPY[lang];
        document.documentElement.lang = lang;
        document.getElementById('langBtn').textContent = lang.toUpperCase();
        document.querySelectorAll('[data-i18n]').forEach(function (el) {
          var key = el.getAttribute('data-i18n');
          if (!key || !(key in dict)) return;
          if (key === 'heroTitle') el.innerHTML = dict[key];
          else el.textContent = dict[key];
        });
        if (authed) {
          document.getElementById('navPortalLink').textContent = dict.navPortalAuthed;
          document.getElementById('cloudSub').textContent = dict.cloudSubLive;
          document.getElementById('cloudLoginLink').textContent = dict.cloudCtaAuthed;
        }
        applyOsCta();
        renderScene(activeScene);
      }

      document.getElementById('langBtn').addEventListener('click', function () {
        lang = lang === 'vi' ? 'en' : 'vi';
        try { localStorage.setItem('neko_web_lang', lang); } catch {}
        applyLanguage();
      });

      document.getElementById('themeBtn').addEventListener('click', function () {
        var cur = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
        var next = cur === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        var metaCs = document.querySelector('meta[name="color-scheme"]');
        if (metaCs) metaCs.setAttribute('content', next);
        var metaTc = document.getElementById('metaThemeColor');
        if (metaTc) metaTc.setAttribute('content', next === 'dark' ? '#0b0c0e' : '#ffffff');
        try { localStorage.setItem('neko_web_theme', next); } catch {}
      });

      document.querySelectorAll('.stage-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          renderScene(btn.getAttribute('data-scene') || 'approve');
        });
      });

      document.getElementById('phoneActionBtn').addEventListener('click', function () {
        var btn = this;
        var s = SCENES[activeScene][lang];
        var done = btn.getAttribute('data-approved') === 'true';
        if (done) {
          btn.setAttribute('data-approved', 'false');
          btn.textContent = s.btn;
          document.getElementById('deskStatusText').textContent = s.status;
        } else {
          btn.setAttribute('data-approved', 'true');
          btn.textContent = s.btnDone;
          document.getElementById('deskStatusText').textContent = s.statusDone;
          if (activeScene === 'models') {
            document.getElementById('deskModelChip').textContent = lang === 'vi' ? 'Gemini 4 Neon · Sâu' : 'Gemini 4 Neon · Deep';
            document.getElementById('phoneModelPill').textContent = lang === 'vi' ? 'Gemini 4 Neon · Sâu' : 'Gemini 4 Neon · Deep';
          }
        }
      });

      // Subtle monotonic animation on miniature NekoHubSetup card (84% -> 100% -> Ready)
      var setupSteps = [62, 84, 100];
      var setupIdx = 1;
      setInterval(function () {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        setupIdx = (setupIdx + 1) % setupSteps.length;
        var pct = setupSteps[setupIdx];
        var fill = document.getElementById('miniSetupFill');
        var pctEl = document.getElementById('miniSetupPct');
        var txtEl = document.getElementById('miniSetupText');
        if (fill) fill.style.width = pct + '%';
        if (pctEl) pctEl.textContent = pct + '%';
        if (txtEl) txtEl.textContent = pct === 100 ? COPY[lang].setupDone : COPY[lang].setupInstalling;
      }, 2800);

      // Hydrate Cloud Contrast Band live if visitor is already authenticated
      function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
      }
      fetch(ORIGIN + '/api/relay/session', { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (sess) {
          if (!sess || !sess.authenticated) return;
          authed = true;
          applyLanguage();
          return fetch(ORIGIN + '/api/relay/devices', { credentials: 'include' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
              if (!data || !Array.isArray(data.devices) || data.devices.length === 0) return;
              var listEl = document.getElementById('machineList');
              var dict = COPY[lang];
              listEl.innerHTML = data.devices.slice(0, 4).map(function (d) {
                var online = Boolean(d.online);
                return '<div class="machine-row">' +
                  '<div class="machine-left">' +
                    '<span class="machine-name">' + esc(d.name || d.id) + '</span>' +
                    '<span class="machine-state' + (online ? '' : ' offline') + '">' +
                      '<span class="machine-state-dot" aria-hidden="true"></span>' +
                      '<span>' + esc(online ? dict.online : dict.offline) + '</span>' +
                    '</span>' +
                  '</div>' +
                  '<a class="machine-btn" href="/d/' + encodeURIComponent(d.id) + '/">' + esc(dict.openWorkspace) + '</a>' +
                '</div>';
              }).join('');
            });
        })
        .catch(function () {});

      applyLanguage();
    })();
  </script>
</body>
</html>`;
}
