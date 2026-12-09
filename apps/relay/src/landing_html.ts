/**
 * Concept 3 ("Full-Page Blueprint") Public Landing Page for NekoHub (`https://nekohub.holilihu.online/`).
 * Faithful 1:1 implementation of the approved Concept 3 visual system:
 * - Single-rail crisp header (`NekoHub` | `Tính năng · Tải xuống · Đăng nhập` | `Tải cho Windows`)
 * - Pure Paper Light Hero with singular high-contrast CTA & floating Desktop <-> iPhone synced showcase
 * - Full-bleed subtle `#F8F8FA` Bento band with 3 crisp `#FFFFFF` cards (`Cục bộ 100%`, `Đa Harness`, `Cài ẩn 1 chạm`)
 * - Disciplined `#0E0F12` dark contrast Cloud Portal band (hydrates real connected PCs when signed in)
 * - Poke.com x Devin warm alabaster `#F5F4F0` 4-column footer with full-width sculpted debossed `NekoHub`
 *   wordmark & large 3D Neko Peek mascot peeking from the bottom-right corner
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
      --rail: 1080px;
      --gutter: clamp(20px, 4vw, 32px);
      --header-h: 64px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);

      /* Paper Light (Default — faithful to Concept 3) */
      --bg: #ffffff;
      --band-bg: #f8f8f9;
      --card-bg: #ffffff;
      --surface: #f5f5f7;
      --surface-2: #ededf0;
      --border: rgba(17, 24, 39, 0.085);
      --border-strong: rgba(17, 24, 39, 0.16);
      --ink: #111114;
      --ink-2: #3b3b44;
      --muted: #6b7280;
      --cta: #111114;
      --cta-hover: #26262d;
      --cta-ink: #ffffff;
      --accent: #2563eb;
      --ok: #059669;
      --ok-soft: rgba(5, 150, 105, 0.10);
      --float-shadow: 0 24px 60px -22px rgba(17, 24, 39, 0.14), 0 4px 18px -4px rgba(17, 24, 39, 0.06);
      --phone-bezel: #16161a;
      --footer-bg: #f5f4f0;
      --footer-border: rgba(17, 24, 39, 0.07);
      --deboss-fill: #ebeae4;
      --deboss-stroke: rgba(17, 24, 39, 0.085);
      --deboss-hi: rgba(255, 255, 255, 0.92);
      --deboss-lo: rgba(17, 24, 39, 0.09);
    }

    :root[data-theme="dark"],
    :root:has(> head > meta[name="color-scheme"][content="dark"]) {
      color-scheme: dark;
      --bg: #0b0c0e;
      --band-bg: #101115;
      --card-bg: #15161c;
      --surface: #181920;
      --surface-2: #22232c;
      --border: rgba(255, 255, 255, 0.09);
      --border-strong: rgba(255, 255, 255, 0.18);
      --ink: #f4f4f6;
      --ink-2: #c8c8d4;
      --muted: #8f8fa0;
      --cta: #f4f4f6;
      --cta-hover: #e2e2ea;
      --cta-ink: #0b0c0e;
      --accent: #60a5fa;
      --ok: #34d399;
      --ok-soft: rgba(52, 211, 153, 0.12);
      --float-shadow: 0 28px 70px -24px rgba(0, 0, 0, 0.72), 0 4px 18px -4px rgba(0, 0, 0, 0.45);
      --phone-bezel: #272830;
      --footer-bg: #0e0f12;
      --footer-border: rgba(255, 255, 255, 0.07);
      --deboss-fill: #15161b;
      --deboss-stroke: rgba(255, 255, 255, 0.075);
      --deboss-hi: rgba(255, 255, 255, 0.05);
      --deboss-lo: rgba(0, 0, 0, 0.65);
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
    section[id] { scroll-margin-top: calc(var(--header-h) + 18px); }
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

    /* ── Header (Concept 3 single crisp rail) ────────────────────────────── */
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
    .brand img { width: 28px; height: 28px; object-fit: contain; }

    .nav-links {
      display: flex;
      align-items: center;
      gap: 10px;
      list-style: none;
      margin: 0;
      padding: 0;
      font-size: 13.5px;
      color: var(--ink-2);
    }
    .nav-dot { color: var(--muted); opacity: 0.45; user-select: none; }
    .nav-links a {
      padding: 4px 6px;
      border-radius: 6px;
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
      padding: 0 8px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--muted);
      font-size: 11.5px;
      font-weight: 550;
      transition: border-color 120ms var(--ease), color 120ms var(--ease), background-color 120ms var(--ease);
    }
    .icon-btn:hover {
      border-color: var(--border-strong);
      color: var(--ink);
      background: var(--surface);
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
    .btn-sm { height: 34px; padding: 0 14px; font-size: 13px; }
    .btn-lg { height: 42px; padding: 0 22px; font-size: 14px; }
    .btn-primary {
      background: var(--cta);
      color: var(--cta-ink);
      border: 1px solid var(--cta);
    }
    .btn-primary:hover {
      background: var(--cta-hover);
      border-color: var(--cta-hover);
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
    #mobile-nav ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    #mobile-nav a { display: block; padding: 10px 12px; border-radius: 6px; font-size: 14px; font-weight: 500; }
    #mobile-nav a:hover { background: var(--surface); }

    @media (max-width: 820px) {
      .nav-links, .header-cta-desktop { display: none; }
      .mobile-menu-btn { display: inline-flex; }
    }

    /* ── Section 1: Pure White Hero + Floating Desktop & iPhone (Concept 3) ─ */
    .hero {
      padding: clamp(46px, 7vw, 76px) 0 0;
      text-align: center;
      background: var(--bg);
      overflow: hidden;
    }
    .hero h1 {
      margin: 0 auto;
      max-width: 720px;
      font-size: clamp(2.15rem, 5vw, 3.5rem);
      font-weight: 700;
      line-height: 1.09;
      letter-spacing: -0.04em;
      text-wrap: balance;
    }
    .hero-sub {
      margin: 14px auto 0;
      max-width: 520px;
      font-size: clamp(14.5px, 1.7vw, 16px);
      color: var(--muted);
      line-height: 1.55;
      text-wrap: pretty;
    }
    .hero-cta-wrap {
      margin-top: 22px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .hero-secondary-link {
      font-size: 12.5px;
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .hero-secondary-link a {
      color: var(--ink-2);
      text-decoration: underline;
      text-underline-offset: 3px;
      text-decoration-color: var(--border-strong);
    }
    .hero-secondary-link a:hover { color: var(--ink); text-decoration-color: var(--ink); }

    /* Floating Dual-Device Composition (no outer box, bleeds smoothly onto Bento seam) */
    .hero-devices-wrap {
      margin-top: clamp(32px, 5vw, 48px);
      padding-bottom: clamp(28px, 4vw, 40px);
    }
    .devices-stage {
      display: grid;
      grid-template-columns: minmax(0, 1.72fr) 36px minmax(0, 0.72fr);
      align-items: end;
      gap: 0;
      text-align: left;
      max-width: 920px;
      margin-inline: auto;
    }
    .connector-dot-line {
      height: 1px;
      border-top: 1.5px dashed var(--border-strong);
      align-self: center;
      margin-bottom: 36px;
    }

    /* Desktop App Window */
    .desk-win {
      border: 1px solid var(--border-strong);
      border-radius: 12px;
      background: var(--card-bg);
      box-shadow: var(--float-shadow);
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
      font-size: 11.5px;
      color: var(--muted);
    }
    .mac-dots { display: inline-flex; gap: 5px; flex-shrink: 0; }
    .mac-dots span { width: 8px; height: 8px; border-radius: 999px; }
    .mac-dots span:nth-child(1) { background: #ef4444; opacity: 0.7; }
    .mac-dots span:nth-child(2) { background: #f59e0b; opacity: 0.7; }
    .mac-dots span:nth-child(3) { background: #22c55e; opacity: 0.7; }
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
      font-weight: 550;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--ok-soft);
      color: var(--ok);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .dot-live { width: 6px; height: 6px; border-radius: 999px; background: currentColor; }

    .desk-body {
      display: grid;
      grid-template-columns: 150px minmax(0, 1fr);
      min-height: 296px;
    }
    .desk-side {
      border-right: 1px solid var(--border);
      background: var(--surface);
      padding: 12px 9px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      font-size: 11.5px;
    }
    .desk-side-group { display: flex; flex-direction: column; gap: 3px; }
    .desk-side-lbl {
      font-size: 10px;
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
      background: var(--card-bg);
      color: var(--ink);
      font-weight: 600;
      border: 1px solid var(--border);
    }
    .desk-side-foot {
      padding: 8px 8px 2px;
      border-top: 1px solid var(--border);
      font-size: 11px;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .desk-main {
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
    }
    .desk-chat-flow {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .desk-user-bubble {
      align-self: flex-end;
      max-width: 82%;
      padding: 8px 11px;
      border-radius: 9px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 12px;
      color: var(--ink);
      line-height: 1.45;
    }
    .desk-ai-reply {
      display: flex;
      flex-direction: column;
      gap: 7px;
      font-size: 12px;
      color: var(--ink-2);
    }
    .desk-ai-head {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      color: var(--ink);
    }
    .code-box {
      border: 1px solid var(--border);
      border-radius: 7px;
      background: var(--surface);
      padding: 8px 10px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11px;
      line-height: 1.6;
      color: var(--ink-2);
      overflow-x: auto;
    }
    .code-line { display: block; white-space: pre; }
    .code-line.add { background: var(--ok-soft); color: var(--ink); margin: 0 -10px; padding: 0 10px; }
    .code-line.del { background: rgba(220, 38, 38, 0.08); color: var(--muted); margin: 0 -10px; padding: 0 10px; }

    .desk-composer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
      font-size: 11.5px;
      color: var(--muted);
    }
    .model-chip { font-weight: 600; color: var(--ink); }

    /* Sleek iPhone Mockup (Concept 3 crisp dark bezel) */
    .phone-frame {
      border: 4px solid var(--phone-bezel);
      border-radius: 26px;
      background: var(--card-bg);
      box-shadow: var(--float-shadow);
      padding: 10px 10px 11px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 9px;
      min-height: 318px;
    }
    .phone-notch {
      width: 56px;
      height: 13px;
      border-radius: 999px;
      background: var(--phone-bezel);
      margin: 0 auto 4px;
    }
    .phone-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 650;
      padding-bottom: 7px;
      border-bottom: 1px solid var(--border);
    }
    .phone-head-l { display: inline-flex; align-items: center; gap: 5px; }
    .phone-msg {
      padding: 8px 9px;
      border-radius: 8px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 11.5px;
      color: var(--ink-2);
      line-height: 1.45;
    }
    .phone-approval {
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      background: var(--card-bg);
      padding: 9px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .phone-approval-title { font-size: 11.5px; font-weight: 600; color: var(--ink); }
    .phone-approval-cmd {
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 10.5px;
      color: var(--muted);
      background: var(--surface);
      padding: 4px 7px;
      border-radius: 5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .phone-approve-btn {
      width: 100%;
      height: 30px;
      border-radius: 6px;
      border: 1px solid var(--cta);
      background: var(--cta);
      color: var(--cta-ink);
      font-size: 11.5px;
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
      padding: 5px 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      font-size: 10.5px;
      color: var(--ink-2);
      font-weight: 550;
    }

    /* Quiet Interactive Scenario Switcher below floating devices */
    .scene-switcher {
      margin-top: 20px;
      display: inline-flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
      padding: 4px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .stage-tab {
      height: 28px;
      padding: 0 11px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
      transition: background-color 120ms var(--ease), color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .stage-tab:hover { color: var(--ink); }
    .stage-tab[aria-selected="true"] {
      background: var(--card-bg);
      color: var(--ink);
      border-color: var(--border);
      font-weight: 600;
    }

    @media (max-width: 860px) {
      .devices-stage { grid-template-columns: 1fr; gap: 14px; max-width: 440px; }
      .connector-dot-line { display: none; }
      .desk-body { grid-template-columns: 1fr; }
      .desk-side { display: none; }
    }
    @media (max-width: 440px) {
      .mac-dots { display: none; }
      .desk-title { font-size: 11px; }
    }

    /* ── Section 2: Full-bleed Subtle Bento Band with Crisp White Cards ──── */
    .bento-section {
      background: var(--band-bg);
      border-top: 1px solid var(--border);
      padding: clamp(32px, 4.5vw, 48px) 0 clamp(44px, 6vw, 64px);
    }
    .bento-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .bento-card {
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--card-bg);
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

    .flow-diagram {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 16px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .flow-node {
      padding: 5px 12px;
      border-radius: 999px;
      border: 1px solid var(--border-strong);
      background: var(--card-bg);
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .flow-arrow { color: var(--muted); font-size: 12px; font-family: ui-monospace, monospace; }

    .harness-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      padding: 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .harness-pill {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--card-bg);
      font-size: 12px;
      font-weight: 550;
      color: var(--ink-2);
    }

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
      background: linear-gradient(90deg, rgba(254, 215, 170, 0.65), rgba(191, 219, 254, 0.55), rgba(167, 243, 208, 0.55));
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
    .mini-setup-row { display: flex; align-items: center; gap: 10px; }
    .mini-setup-info { flex: 1; min-width: 0; }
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
    .mini-track { height: 5px; border-radius: 999px; background: #e5e7eb; overflow: hidden; }
    .mini-fill {
      height: 100%;
      width: 84%;
      border-radius: 999px;
      background: #2563eb;
      transition: width 600ms var(--ease);
    }

    @media (max-width: 900px) { .bento-grid { grid-template-columns: 1fr; } }

    /* ── Section 3: Disciplined Dark Contrast Cloud Band (Concept 3) ─────── */
    .cloud-band {
      background: #0d0e11;
      color: #f4f4f6;
      color-scheme: only dark;
      padding: clamp(56px, 8vw, 84px) 0;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }
    .cloud-card {
      max-width: 500px;
      margin-inline: auto;
      border: 1px solid rgba(255, 255, 255, 0.10);
      border-radius: 12px;
      background: #14151a;
      padding: clamp(24px, 4vw, 34px);
      text-align: center;
    }
    .cloud-card-logo { margin: 0 auto 14px; width: 54px; height: 54px; object-fit: contain; }
    .cloud-card h2 {
      margin: 0;
      font-size: clamp(19px, 2.4vw, 22px);
      font-weight: 650;
      letter-spacing: -0.025em;
      color: #f4f4f6;
    }
    .cloud-card-sub { margin: 5px 0 22px; font-size: 13px; color: #8f8fa0; }
    .machine-list { display: grid; gap: 8px; text-align: left; }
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
    .machine-row:hover { border-color: rgba(255, 255, 255, 0.22); background: #20222b; }
    .machine-left { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; min-width: 0; }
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
    .machine-state-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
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
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease), color 120ms var(--ease);
    }
    .machine-btn:hover { background: #f4f4f6; color: #0b0c0e; border-color: #f4f4f6; }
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
    @media (max-width: 480px) {
      .cloud-card { padding: 22px 16px; }
      .machine-row { padding: 10px 11px; }
      .machine-btn { padding: 0 10px; font-size: 11.5px; }
    }

    /* ── Section 4: Poke.com x Devin Monumental Sunlit Footer (Exact Concept 3) ─ */
    .site-footer {
      position: relative;
      background: var(--footer-bg);
      border-top: 1px solid var(--footer-border);
      padding-top: clamp(56px, 7vw, 84px);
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
      margin: 0 0 14px;
      font-size: 13.5px;
      font-weight: 650;
      letter-spacing: -0.01em;
      color: var(--ink);
    }
    .footer-col ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 9px;
      font-size: 13px;
      color: var(--muted);
    }
    .footer-col a { transition: color 120ms var(--ease); }
    .footer-col a:hover { color: var(--ink); }

    .made-by {
      margin-top: clamp(36px, 5vw, 52px);
      position: relative;
      z-index: 2;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      color: var(--muted);
    }
    .made-by strong {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
      color: var(--ink-2);
    }

    /* Full-width Monumental Debossed Letterpress Stage + Corner Peeking Mascot */
    .footer-monument {
      position: relative;
      margin-top: clamp(18px, 3vw, 28px);
      width: 100%;
      user-select: none;
      pointer-events: none;
    }
    .monument-svg {
      display: block;
      width: min(var(--rail), 100%);
      margin-inline: auto;
      padding-inline: var(--gutter);
      height: auto;
      overflow: visible;
      transform: translateY(11%);
    }
    .monument-text {
      fill: var(--deboss-fill);
      stroke: var(--deboss-stroke);
      stroke-width: 1.6;
      filter: url(#nekoDebossLight);
    }
    :root[data-theme="dark"] .monument-text,
    :root:has(> head > meta[name="color-scheme"][content="dark"]) .monument-text {
      filter: url(#nekoDebossDark);
    }
    .monument-neko {
      position: absolute;
      right: clamp(-24px, -1vw, 0px);
      bottom: clamp(-42px, -3.5vw, -20px);
      width: clamp(136px, 19vw, 250px);
      height: clamp(136px, 19vw, 250px);
      object-fit: contain;
      z-index: 4;
      filter: drop-shadow(0 14px 28px rgba(17, 24, 39, 0.14));
    }

    @media (max-width: 720px) {
      .footer-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .monument-neko {
        right: -14px;
        bottom: -20px;
        width: 108px;
        height: 108px;
      }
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
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/download" data-i18n="navDownload">Tải xuống</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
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
    <!-- ── Section 1: Pure White Hero + Floating Desktop & iPhone (Concept 3) ── -->
    <section class="hero">
      <div class="rail">
        <h1 data-i18n="heroTitle">Điều khiển AI trên<br />máy tính từ điện thoại</h1>
        <p class="hero-sub" data-i18n="heroSub">
          Kết nối an toàn, mượt mà và trực tiếp từ iPhone của bạn đến PC.
        </p>

        <div class="hero-cta-wrap">
          <a class="btn btn-lg btn-primary" id="heroPrimaryCta" href="/dl/setup">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 5.5 10.8 4.4v7.2H3V5.5Zm8.9-1.25L21 3v8.6h-9.1V4.25ZM3 12.6h7.8v7.1L3 18.6v-6Zm8.9 0H21V21l-9.1-1.3V12.6Z"/>
            </svg>
            <span id="heroPrimaryLabel" data-i18n="ctaWindows">Tải cho Windows</span>
          </a>
          <div class="hero-secondary-link">
            <span data-i18n="heroMeta">macOS · Linux · iPhone</span>
            <span>·</span>
            <a href="/app" data-i18n="ctaPortal">Mở cổng Cloud →</a>
          </div>
        </div>

        <div class="hero-devices-wrap">
          <div class="devices-stage">
            <!-- Floating Desktop Window -->
            <div class="desk-win">
              <div class="desk-bar">
                <div class="mac-dots" aria-hidden="true"><span></span><span></span><span></span></div>
                <div class="desk-title">
                  <img src="/neko-peek.png" width="16" height="16" alt="" />
                  <span>NekoHub Desktop</span>
                </div>
                <span class="desk-status">
                  <span class="dot-live" aria-hidden="true"></span>
                  <span id="deskStatusText">Đang chờ duyệt</span>
                </span>
              </div>
              <div class="desk-body">
                <aside class="desk-side" aria-label="Danh sách Harness">
                  <div class="desk-side-group">
                    <span class="desk-side-lbl">Harness</span>
                    <div class="desk-item active"><span>Antigravity</span><span>●</span></div>
                    <div class="desk-item"><span>Claude Code</span></div>
                    <div class="desk-item"><span>Codex</span></div>
                    <div class="desk-item"><span>OpenCode</span></div>
                    <div class="desk-item"><span>Neko Core</span></div>
                  </div>
                  <div class="desk-side-foot">
                    <span class="dot-live" style="color:var(--ok);"></span>
                    <span>desktop-pllo4hg</span>
                  </div>
                </aside>
                <div class="desk-main">
                  <div class="desk-chat-flow">
                    <div class="desk-user-bubble" id="deskPrompt">
                      Kiểm tra lại xác thực phiên và chạy bộ test auth.spec.ts
                    </div>
                    <div class="desk-ai-reply">
                      <div class="desk-ai-head">
                        <img src="/neko-peek.png" width="16" height="16" alt="" />
                        <span id="deskFileTitle">src/auth/verify.ts</span>
                      </div>
                      <div class="code-box">
                        <span class="code-line del">- async function verify(token: string) {</span>
                        <span class="code-line add">+ async function verify(token: string) {</span>
                        <span class="code-line">    if (!token) return false;</span>
                        <span class="code-line add">+   return await relay.verify(token);</span>
                        <span class="code-line">  }</span>
                      </div>
                    </div>
                  </div>
                  <div class="desk-composer">
                    <span class="model-chip" id="deskModelChip">Gemini 4 Neon · Sâu</span>
                    <span id="deskRightHint">Toàn quyền (Turbo)</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Whisper-thin dotted connector -->
            <div class="connector-dot-line" aria-hidden="true"></div>

            <!-- Floating Sleek iPhone -->
            <div class="phone-frame">
              <div>
                <div class="phone-notch" aria-hidden="true"></div>
                <div class="phone-head">
                  <span class="phone-head-l">
                    <img src="/neko-peek.png" width="16" height="16" alt="" />
                    <span>Antigravity</span>
                  </span>
                  <span style="font-size:10.5px;color:var(--ok);">● Online</span>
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

          <div class="scene-switcher" role="tablist" aria-label="Chuyển tình huống tương tác">
            <button type="button" class="stage-tab" role="tab" aria-selected="true" data-scene="approve" data-i18n="tabApprove">1. Duyệt lệnh 1 chạm</button>
            <button type="button" class="stage-tab" role="tab" aria-selected="false" data-scene="models" data-i18n="tabModels">2. Đổi mô hình AI</button>
            <button type="button" class="stage-tab" role="tab" aria-selected="false" data-scene="sync" data-i18n="tabSync">3. Đồng bộ trực tiếp</button>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Section 2: Full-Bleed Subtle Band + 3 Crisp White Bento Cards ── -->
    <section class="bento-section" id="features">
      <div class="rail">
        <div class="bento-grid">
          <article class="bento-card">
            <div>
              <h2 data-i18n="b1Title">Cục bộ 100%</h2>
              <p data-i18n="b1Sub">Dữ liệu không qua cloud</p>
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
              <p data-i18n="b2Sub">Hỗ trợ nhiều mô hình</p>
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
              <p data-i18n="b3Sub">Nhanh chóng &amp; bảo mật</p>
            </div>
            <div class="mini-setup" aria-label="Minh họa bộ cài NekoHubSetup.exe">
              <div class="mini-setup-bar">
                <span>NekoHubSetup.exe</span>
                <span>×</span>
              </div>
              <div class="mini-setup-row">
                <img src="/neko-peek.png" width="34" height="34" alt="" />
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
          <p class="cloud-card-sub" id="cloudSub" data-i18n="cloudSub">Thiết bị đang kết nối</p>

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

  <!-- ── Section 4: Poke.com x Devin Monumental Sunlit Footer (Exact Concept 3) ─ -->
  <footer class="site-footer">
    <div class="rail">
      <div class="footer-grid">
        <div class="footer-col">
          <h3 data-i18n="fProduct">Sản phẩm</h3>
          <ul>
            <li><a href="#features" data-i18n="navFeatures">Tính năng</a></li>
            <li><a href="/download" data-i18n="navDownload">Tải xuống</a></li>
            <li><a href="/app" data-i18n="navSignIn">Đăng nhập</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3 data-i18n="navDownload">Tải xuống</h3>
          <ul>
            <li><a href="/dl/setup">Windows (.exe)</a></li>
            <li><a href="/download#macos">macOS · Linux</a></li>
            <li><a href="/download#ios">iPhone (.ipa)</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3 data-i18n="fResources">Tài nguyên</h3>
          <ul>
            <li><a href="/download" data-i18n="fInstallGuide">Tài liệu &amp; Hướng dẫn</a></li>
            <li><a href="https://github.com/meiiie/neko-hub" target="_blank" rel="noopener">GitHub</a></li>
            <li><a href="https://github.com/meiiie/neko-hub/releases" target="_blank" rel="noopener" data-i18n="fReleases">Phiên bản phát hành</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Neko Core</h3>
          <ul>
            <li><a href="/app" data-i18n="fPortal">Cổng Cloud</a></li>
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
    </div>

    <!-- Full-bleed sculpted letterpress NekoHub + oversized corner Neko Peek mascot -->
    <div class="footer-monument" aria-hidden="true">
      <svg class="monument-svg" viewBox="0 0 1120 236" preserveAspectRatio="xMinYMax meet">
        <defs>
          <filter id="nekoDebossLight" x="-4%" y="-10%" width="108%" height="125%">
            <feDropShadow dx="0" dy="2" stdDeviation="0.5" flood-color="#ffffff" flood-opacity="0.9" />
            <feDropShadow dx="0" dy="-1.5" stdDeviation="1.1" flood-color="#111114" flood-opacity="0.085" />
          </filter>
          <filter id="nekoDebossDark" x="-4%" y="-10%" width="108%" height="125%">
            <feDropShadow dx="0" dy="1.5" stdDeviation="0.6" flood-color="#ffffff" flood-opacity="0.05" />
            <feDropShadow dx="0" dy="-2" stdDeviation="1.4" flood-color="#000000" flood-opacity="0.65" />
          </filter>
        </defs>
        <text
          class="monument-text"
          x="0"
          y="214"
          font-family="Inter, -apple-system, BlinkMacSystemFont, Segoe UI, system-ui, sans-serif"
          font-size="226"
          font-weight="750"
          letter-spacing="-10"
        >NekoHub</text>
      </svg>
      <img class="monument-neko" src="/neko-peek.png" width="250" height="250" alt="" />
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
          heroTitle: "Điều khiển AI trên<br />máy tính từ điện thoại",
          heroSub: "Kết nối an toàn, mượt mà và trực tiếp từ iPhone của bạn đến PC.",
          ctaWindows: "Tải cho Windows",
          ctaMac: "Tải cho macOS",
          ctaLinux: "Tải cho Linux",
          ctaIos: "Mở trên iPhone",
          ctaPortal: "Mở cổng Cloud →",
          heroMeta: "macOS · Linux · iPhone",
          tabApprove: "1. Duyệt lệnh 1 chạm",
          tabModels: "2. Đổi mô hình AI",
          tabSync: "3. Đồng bộ trực tiếp",
          b1Title: "Cục bộ 100%",
          b1Sub: "Dữ liệu không qua cloud",
          b2Title: "Đa Harness",
          b2Sub: "Hỗ trợ nhiều mô hình",
          b3Title: "Cài ẩn 1 chạm",
          b3Sub: "Nhanh chóng & bảo mật",
          setupInstalling: "Đang cài đặt...",
          setupDone: "Đã sẵn sàng",
          cloudTitle: "Chào mừng đến với NekoHub",
          cloudSub: "Thiết bị đang kết nối",
          cloudSubLive: "Máy tính đã ghép với tài khoản của bạn",
          online: "Trực tuyến",
          offline: "Ngoại tuyến",
          openWorkspace: "Mở Workspace",
          cloudCta: "Đăng nhập vào máy của bạn →",
          cloudCtaAuthed: "Quản lý tất cả máy tính →",
          cloudDlLink: "Tải cho mọi hệ điều hành",
          fProduct: "Sản phẩm",
          fPortal: "Cổng Cloud",
          fResources: "Tài nguyên",
          fInstallGuide: "Tài liệu & Hướng dẫn",
          fReleases: "Phiên bản phát hành",
          fCliOption: "Cài qua CLI",
        },
        en: {
          navFeatures: "Features",
          navDownload: "Download",
          navSignIn: "Sign in",
          navPortalAuthed: "Open Cloud →",
          heroTitle: "Control AI on your<br />computer from your phone",
          heroSub: "Secure, smooth, direct sync from your iPhone to your PC.",
          ctaWindows: "Download for Windows",
          ctaMac: "Download for macOS",
          ctaLinux: "Download for Linux",
          ctaIos: "Open on iPhone",
          ctaPortal: "Open Cloud Portal →",
          heroMeta: "macOS · Linux · iPhone",
          tabApprove: "1. 1-Tap Approval",
          tabModels: "2. Switch AI Models",
          tabSync: "3. Live Sync",
          b1Title: "100% Local",
          b1Sub: "Code never leaves your PC",
          b2Title: "Multi-Harness",
          b2Sub: "Every AI coding agent unified",
          b3Title: "1-Click Silent Setup",
          b3Sub: "Chrome-fast & secure",
          setupInstalling: "Installing...",
          setupDone: "Ready",
          cloudTitle: "Welcome to NekoHub",
          cloudSub: "Connected devices",
          cloudSubLive: "Computers linked to your account",
          online: "Online",
          offline: "Offline",
          openWorkspace: "Open Workspace",
          cloudCta: "Sign in to your computers →",
          cloudCtaAuthed: "Manage all computers →",
          cloudDlLink: "All platform downloads",
          fProduct: "Product",
          fPortal: "Cloud Portal",
          fResources: "Resources",
          fInstallGuide: "Docs & Guide",
          fReleases: "Releases",
          fCliOption: "CLI installer",
        }
      };

      var SCENES = {
        approve: {
          vi: {
            prompt: "Kiểm tra lại xác thực phiên và chạy bộ test auth.spec.ts",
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
            prompt: "Audit session verification and run auth.spec.ts",
            file: "src/auth/verify.ts",
            status: "Awaiting approval",
            model: "Gemini 4 Neon · Deep",
            hint: "Turbo Mode",
            msg: "Fixed the session check and updated the test suite.",
            cardTitle: "Approve test run",
            cardCmd: "pnpm test -- auth.spec.ts",
            btn: "Allow",
            btnDone: "✓ Approved · Running",
            statusDone: "Approved from iPhone",
          }
        },
        models: {
          vi: {
            prompt: "Đổi sang Claude Opus 4.6 để rà soát kiến trúc Rust",
            file: "crates/gravity-core/src/sync.rs",
            status: "Đang đồng bộ",
            model: "Claude Opus 4.6 · Cao",
            hint: "Đổi trực tiếp 2 chiều",
            msg: "Đã chuyển sang Claude Opus 4.6 trên cả máy tính và iPhone.",
            cardTitle: "Mô hình đang hoạt động",
            cardCmd: "Antigravity · Claude Code · Codex",
            btn: "Đổi sang Gemini 4 Neon",
            btnDone: "✓ Đã đổi sang Gemini 4 Neon",
            statusDone: "Đã đồng bộ mô hình",
          },
          en: {
            prompt: "Switch to Claude Opus 4.6 to audit Rust concurrency",
            file: "crates/gravity-core/src/sync.rs",
            status: "Live synced",
            model: "Claude Opus 4.6 · High",
            hint: "2-way live switch",
            msg: "Switched to Claude Opus 4.6 on both Desktop and iPhone.",
            cardTitle: "Active model & harness",
            cardCmd: "Antigravity · Claude Code · Codex",
            btn: "Switch to Gemini 4 Neon",
            btnDone: "✓ Switched to Gemini 4 Neon",
            statusDone: "Model synced live",
          }
        },
        sync: {
          vi: {
            prompt: "Build bản phát hành và tự báo về iPhone khi xong",
            file: "apps/relay/src/index.ts",
            status: "Trực tuyến · 18ms",
            model: "Gemini 4 Neon · Sâu",
            hint: "Khớp từng dòng chữ",
            msg: "Tác vụ nền trên PC đã build xong — sẵn sàng phát hành.",
            cardTitle: "Tiến trình nền trên PC",
            cardCmd: "cargo build --release (2/2 xong)",
            btn: "Gửi lệnh tiếp theo",
            btnDone: "✓ Đã gửi thẳng vào Desktop",
            statusDone: "Đã nhận lệnh từ iPhone",
          },
          en: {
            prompt: "Build release binary and ping my iPhone when ready",
            file: "apps/relay/src/index.ts",
            status: "Live · 18ms",
            model: "Gemini 4 Neon · Deep",
            hint: "Token-level sync",
            msg: "Background build finished on your PC — ready to ship.",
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
        document.getElementById('deskPrompt').textContent = s.prompt;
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
