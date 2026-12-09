/**
 * Application-first NekoHub Cloud Portal served from Cloudflare Edge.
 * - Unified 1120px Swiss rail, flat hairline architectural surfaces (Obsidian Dark & Paper Light)
 * - Pre-login 2-column split: Interactive 3-step roadmap + architecture bar | Focused Auth card
 * - Smart iPhone detection: Web Share handoff to PC + Safari PWA + 1-click USB deep-link (?action=install-ios)
 * - Post-login Guided Live Onboarding Wizard (when 0 PCs) with Windows 1-click .cmd & 1-line CLI
 * - Native <dialog> for local-only install & manual raw binaries (.exe / arm64 / linux / .ipa)
 * - Full VI | EN bilingual switcher & Modern Web Guidance compliant forms
 */
export function renderPortalHtml(origin: string, prefillCode = '', scriptNonce = ''): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeCode = prefillCode.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');

  return `<!doctype html>
<html lang="vi" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="dark light" />
  <meta name="theme-color" id="metaThemeColor" content="#0f0f12" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-title" content="NekoHub" />
  <title>NekoHub — Điều khiển AI trên máy tính từ điện thoại</title>
  <style>
    :root,
    :root[data-theme="dark"] {
      color-scheme: dark;
      accent-color: #60a5fa;
      --bg: #0f0f12;
      --surface: #15151a;
      --surface-2: #1c1c23;
      --surface-code: #0b0b0e;
      --border: rgba(255,255,255,0.09);
      --border-strong: rgba(255,255,255,0.18);
      --border-focus: #60a5fa;
      --ink: #f4f4f6;
      --ink-2: #c8c8d4;
      --muted: #8f8fa0;
      --green: #34d399;
      --green-bg: rgba(52,211,153,0.11);
      --green-border: rgba(52,211,153,0.32);
      --blue: #60a5fa;
      --blue-bg: rgba(96,165,250,0.12);
      --blue-border: rgba(96,165,250,0.34);
      --amber: #fbbf24;
      --amber-bg: rgba(251,191,36,0.12);
      --red: #f87171;
      --red-bg: rgba(248,113,113,0.11);
      --red-border: rgba(248,113,113,0.32);
      --cta: #f4f4f6;
      --cta-hover: #e2e2eb;
      --cta-ink: #0f0f12;
      --autofill-bg: #151b26;
      --autofill-ring: rgba(96,165,250,0.55);
      --backdrop: rgba(0,0,0,0.68);
    }
    :root[data-theme="light"] {
      color-scheme: light;
      accent-color: #2563eb;
      --bg: #f6f6f4;
      --surface: #ffffff;
      --surface-2: #f1f1ee;
      --surface-code: #f4f5f7;
      --border: rgba(17,24,39,0.10);
      --border-strong: rgba(17,24,39,0.20);
      --border-focus: #2563eb;
      --ink: #141418;
      --ink-2: #3b3b46;
      --muted: #666676;
      --green: #059669;
      --green-bg: rgba(5,150,105,0.09);
      --green-border: rgba(5,150,105,0.30);
      --blue: #2563eb;
      --blue-bg: rgba(37,99,235,0.08);
      --blue-border: rgba(37,99,235,0.28);
      --amber: #b45309;
      --amber-bg: rgba(217,119,6,0.10);
      --red: #dc2626;
      --red-bg: rgba(220,38,38,0.08);
      --red-border: rgba(220,38,38,0.26);
      --cta: #141418;
      --cta-hover: #272731;
      --cta-ink: #ffffff;
      --autofill-bg: #eef4ff;
      --autofill-ring: rgba(37,99,235,0.45);
      --backdrop: rgba(15,23,42,0.42);
    }

    * { box-sizing: border-box; }
    button:focus-visible, a:focus-visible, input:focus-visible, summary:focus-visible {
      outline: 2px solid var(--border-focus);
      outline-offset: 2px;
    }
    input:user-invalid { border-color: var(--red); }
    ::selection { background: rgba(96,165,250,0.28); color: var(--ink); }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    }

    html, body {
      margin: 0;
      min-height: 100dvh;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      line-height: 1.48;
    }
    .sr-only {
      position: absolute;
      clip-path: inset(50%);
      overflow: hidden;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      border: 0;
      white-space: nowrap;
    }
    .hidden { display: none !important; }

    /* Unified Swiss Rail */
    .rail {
      width: min(1120px, 100%);
      margin: 0 auto;
      padding-inline: 20px;
    }
    @media (max-width: 640px) { .rail { padding-inline: 14px; } }

    .topbar {
      border-bottom: 1px solid var(--border);
      background: var(--bg);
      padding-top: max(12px, env(safe-area-inset-top));
      padding-bottom: 12px;
    }
    .topbar-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-weight: 650;
      font-size: 15.5px;
      letter-spacing: -0.02em;
      color: var(--ink);
      text-decoration: none;
    }
    .top-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 550;
      color: var(--muted);
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 2px 8px;
      border-radius: 6px;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .pill-ok { color: var(--green); background: var(--green-bg); border-color: var(--green-border); }
    .pill-blue { color: var(--blue); background: var(--blue-bg); border-color: var(--blue-border); }
    .pill-warn { color: var(--amber); background: var(--amber-bg); border-color: rgba(251,191,36,0.34); }
    .pill-err { color: var(--red); background: var(--red-bg); border-color: var(--red-border); }

    .lang-switch {
      display: inline-flex;
      align-items: center;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 2px;
      height: 34px;
    }
    .lang-switch button {
      border: 0;
      background: transparent;
      color: var(--muted);
      font-size: 11px;
      font-weight: 600;
      padding: 0 8px;
      height: 28px;
      border-radius: 6px;
      cursor: pointer;
      transition: background 120ms cubic-bezier(0.16, 1, 0.3, 1), color 120ms;
    }
    .lang-switch button[aria-pressed="true"] {
      background: var(--surface-2);
      color: var(--ink);
    }
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      cursor: pointer;
      transition: color 120ms, border-color 120ms, background 120ms;
    }
    .icon-btn:hover { color: var(--ink); border-color: var(--border-strong); background: var(--surface-2); }

    main {
      padding-top: 28px;
      padding-bottom: max(40px, env(safe-area-inset-bottom));
    }
    @media (max-width: 640px) { main { padding-top: 18px; } }

    /* Pre-Login 2-Column Split */
    .split-auth {
      display: grid;
      grid-template-columns: minmax(0, 1.24fr) minmax(340px, 420px);
      gap: 28px;
      align-items: start;
    }
    @media (max-width: 900px) {
      .split-auth {
        grid-template-columns: 1fr;
        gap: 18px;
      }
      .auth-col { order: -1; }
    }

    /* Post-Login 2-Column Workspace */
    .split-dash {
      display: grid;
      grid-template-columns: minmax(0, 1.32fr) minmax(300px, 390px);
      gap: 20px;
      align-items: start;
    }
    @media (max-width: 900px) {
      .split-dash { grid-template-columns: 1fr; }
    }
    .wizard-shell {
      max-width: 780px;
      margin: 0 auto;
    }

    /* Surfaces */
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }
    .panel-tight { padding: 16px; }
    .stack { display: flex; flex-direction: column; gap: 14px; }
    .row-between {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    h1 {
      margin: 0 0 10px;
      font-size: clamp(24px, 3.1vw, 32px);
      font-weight: 650;
      letter-spacing: -0.03em;
      line-height: 1.18;
    }
    h2 {
      margin: 0 0 6px;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: -0.015em;
    }
    p.lead {
      margin: 0 0 14px;
      color: var(--ink-2);
      font-size: 14.5px;
      line-height: 1.55;
      max-width: 56ch;
    }
    p.sub {
      margin: 0 0 12px;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.5;
    }

    /* Harness strip */
    .harness-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 18px;
    }
    .harness-chip {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--ink-2);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 3px 9px;
    }

    /* Interactive 3-Step Roadmap */
    .roadmap {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 16px;
    }
    .step-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      transition: border-color 120ms cubic-bezier(0.16, 1, 0.3, 1), background 120ms;
    }
    .step-card[data-active="true"] {
      border-color: var(--border-strong);
      background: var(--surface);
    }
    .step-head {
      width: 100%;
      border: 0;
      background: transparent;
      color: inherit;
      padding: 13px 15px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      text-align: left;
      cursor: pointer;
    }
    .step-head-left {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 0;
    }
    .step-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11px;
      font-weight: 650;
      color: var(--ink-2);
      flex-shrink: 0;
    }
    .step-card[data-active="true"] .step-num {
      background: var(--cta);
      color: var(--cta-ink);
      border-color: transparent;
    }
    .step-num.done {
      background: var(--green-bg);
      color: var(--green);
      border-color: var(--green-border);
    }
    .step-title { font-size: 14px; font-weight: 600; color: var(--ink); }
    .step-time {
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11px;
      color: var(--muted);
      white-space: nowrap;
    }
    .step-body {
      padding: 0 15px 14px 50px;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.55;
    }
    @media (max-width: 540px) { .step-body { padding-left: 15px; } }
    .step-card:not([data-active="true"]) .step-body { display: none; }

    /* Keycap + Terminal Preview */
    kbd {
      display: inline-block;
      padding: 1px 6px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 11.5px;
      color: var(--ink);
      background: var(--surface-2);
      border: 1px solid var(--border-strong);
      border-radius: 5px;
      line-height: 1.5;
    }
    .term-preview {
      margin-top: 10px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface-code);
      overflow: hidden;
    }
    .term-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-bottom: 1px solid var(--border);
      font-size: 11.5px;
      color: var(--muted);
    }
    .term-body {
      padding: 10px 12px;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 12px;
      line-height: 1.6;
      color: var(--ink-2);
      overflow-x: auto;
    }
    .term-ok { color: var(--green); }
    .term-dim { color: var(--muted); }

    /* Architecture Strip */
    .arch-strip {
      display: grid;
      grid-template-columns: 1fr auto 1fr auto 1fr;
      align-items: center;
      gap: 8px;
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface);
      font-size: 12px;
    }
    .arch-node strong { display: block; font-size: 12.5px; font-weight: 600; color: var(--ink); }
    .arch-node span { color: var(--muted); font-size: 11.5px; }
    .arch-arrow { color: var(--muted); font-family: ui-monospace, monospace; font-size: 13px; text-align: center; }
    @media (max-width: 600px) {
      .arch-strip { grid-template-columns: 1fr; gap: 6px; }
      .arch-arrow { display: none; }
    }

    /* Smart iPhone Banner */
    .ios-banner {
      border: 1px solid var(--blue-border);
      background: var(--blue-bg);
      border-radius: 10px;
      padding: 13px 14px;
      margin-bottom: 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ios-banner strong { font-size: 13.5px; color: var(--ink); }
    .ios-banner p { margin: 0; font-size: 12.5px; color: var(--ink-2); line-height: 1.48; }

    /* Two-Option mini grid inside Step 3 */
    .choice-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-top: 9px;
    }
    @media (max-width: 540px) { .choice-grid { grid-template-columns: 1fr; } }
    .choice-box {
      border: 1px solid var(--border);
      background: var(--bg);
      border-radius: 8px;
      padding: 10px 11px;
    }
    .choice-box strong { display: block; font-size: 12.5px; color: var(--ink); margin-bottom: 3px; }
    .choice-box span { display: block; font-size: 12px; color: var(--muted); line-height: 1.45; }

    /* Tabs & Forms */
    .tabs {
      display: inline-flex;
      align-self: flex-start;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 3px;
      max-width: 100%;
    }
    .tabs button {
      border: 0;
      background: transparent;
      color: var(--muted);
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background 120ms, color 120ms;
    }
    .tabs button[aria-selected="true"] {
      background: var(--surface-2);
      color: var(--ink);
      font-weight: 600;
    }
    .field { margin-bottom: 13px; }
    .field-label-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 5px;
    }
    label {
      display: inline-block;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-2);
      margin: 0;
    }
    .field-hint { font-size: 11.5px; color: var(--muted); margin: 0; }
    .field-hint.ok-hint { color: var(--green); font-weight: 550; }
    input {
      width: 100%;
      font: inherit;
      font-size: max(1rem, 14px);
      min-height: 44px;
      background: var(--bg);
      color: var(--ink);
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      padding: 9px 12px;
      outline: none;
      transition: border-color 120ms;
    }
    input:focus { border-color: var(--border-focus); }
    input[aria-invalid="true"] { border-color: var(--red); }
    input:is(:autofill, :-webkit-autofill) {
      box-shadow: inset 0 0 0 2px var(--autofill-ring), inset 0 0 0 100vmax var(--autofill-bg);
      -webkit-text-fill-color: var(--ink);
      caret-color: var(--ink);
      border-color: var(--autofill-ring);
    }
    .pw-wrap { position: relative; display: flex; align-items: center; }
    .pw-wrap input { padding-right: 44px; }
    .pw-toggle {
      position: absolute;
      right: 4px;
      top: 50%;
      transform: translateY(-50%);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .pw-toggle:hover { color: var(--ink); background: var(--surface-2); }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 9px 14px;
      min-height: 38px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      white-space: nowrap;
      transition: background 120ms, border-color 120ms, color 120ms, opacity 120ms;
    }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-primary { background: var(--cta); color: var(--cta-ink); min-height: 44px; font-size: 13.5px; }
    .btn-primary:hover:not(:disabled) { background: var(--cta-hover); }
    .btn-sm { min-height: 34px; padding: 6px 11px; font-size: 12.5px; }
    .btn-ghost {
      background: var(--surface-2);
      color: var(--ink);
      border-color: var(--border);
      font-weight: 500;
      font-size: 12.5px;
      padding: 6px 11px;
      min-height: 34px;
    }
    .btn-ghost:hover:not(:disabled) { border-color: var(--border-strong); }
    .btn-link {
      background: transparent;
      border: 0;
      padding: 0;
      min-height: 0;
      color: var(--muted);
      font-size: 12.5px;
      font-weight: 500;
      text-decoration: none;
    }
    .btn-link:hover { color: var(--ink); text-decoration: underline; }
    .btn-danger {
      background: transparent;
      color: var(--muted);
      border-color: var(--border);
      font-size: 12px;
      padding: 6px 10px;
      min-height: 34px;
    }
    .btn-danger:hover:not(:disabled) { color: var(--red); border-color: var(--red-border); background: var(--red-bg); }
    .btn-danger-solid { background: var(--red); color: #fff; font-size: 12px; padding: 6px 11px; min-height: 34px; }
    .btn-full { width: 100%; }

    .spinner {
      width: 14px;
      height: 14px;
      border: 2px solid currentColor;
      border-right-color: transparent;
      border-radius: 999px;
      animation: spin .65s linear infinite;
      flex-shrink: 0;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .alert {
      display: none;
      align-items: flex-start;
      gap: 8px;
      border-radius: 8px;
      padding: 9px 11px;
      font-size: 12.5px;
      line-height: 1.45;
      margin-bottom: 12px;
    }
    .alert.show { display: flex; }
    .alert-err { color: var(--red); background: var(--red-bg); border: 1px solid var(--red-border); }
    .alert-ok { color: var(--green); background: var(--green-bg); border: 1px solid var(--green-border); }

    .auth-foot {
      margin-top: 14px;
      padding-top: 13px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--muted);
    }

    /* Command Box & 1-Click Installer Box */
    .cmd-box {
      display: flex;
      align-items: center;
      gap: 8px;
      background: var(--surface-code);
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      padding: 7px 8px 7px 12px;
    }
    .cmd-box code {
      flex: 1;
      min-width: 0;
      overflow-x: auto;
      white-space: nowrap;
      font-family: ui-monospace, "JetBrains Mono", Consolas, monospace;
      font-size: 12px;
      color: var(--ink);
      padding: 3px 0;
    }
    .win-oneclick {
      border: 1px solid var(--green-border);
      background: var(--green-bg);
      border-radius: 8px;
      padding: 12px 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .win-oneclick-meta { min-width: 0; flex: 1; }
    .win-oneclick-meta strong { display: block; font-size: 13px; color: var(--ink); }
    .win-oneclick-meta span { display: block; font-size: 12px; color: var(--ink-2); margin-top: 2px; }

    .live-wait {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 10px 12px;
      border: 1px dashed var(--border-strong);
      border-radius: 8px;
      background: var(--bg);
      font-size: 12.5px;
      color: var(--ink-2);
    }

    /* Device List */
    .dev-list { display: flex; flex-direction: column; gap: 9px; }
    .dev {
      display: flex;
      flex-direction: column;
      gap: 10px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 13px 14px;
    }
    .dev.just-joined { border-color: var(--green-border); }
    .dev-main {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .dev-left { min-width: 0; flex: 1; }
    .dev-title { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; }
    .dot { width: 8px; height: 8px; border-radius: 99px; background: #6b7280; flex-shrink: 0; }
    .dot.on { background: var(--green); }
    .dev-meta { color: var(--muted); font-size: 12px; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .dev-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .dev-inline {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      border-top: 1px solid var(--border);
      padding-top: 10px;
    }
    .dev-inline input { min-height: 36px; padding: 6px 10px; font-size: 13px; flex: 1; min-width: 150px; }
    .dev-inline-msg { font-size: 12.5px; color: var(--ink-2); flex: 1; min-width: 150px; }

    .row { display: flex; gap: 8px; align-items: center; }
    .row input { font-family: ui-monospace, monospace; text-transform: uppercase; letter-spacing: 0.08em; }

    /* Wizard Progress Steps */
    .wiz-steps {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 14px;
    }
    @media (max-width: 640px) { .wiz-steps { grid-template-columns: 1fr; } }
    .wiz-pill {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
      font-size: 12.5px;
      color: var(--muted);
    }
    .wiz-pill.done { border-color: var(--green-border); color: var(--ink); }
    .wiz-pill.active { border-color: var(--border-strong); color: var(--ink); font-weight: 600; }

    /* Download Grid (inside Modal) */
    .dl-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 480px) { .dl-grid { grid-template-columns: 1fr; } }
    .dl-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 11px;
      border-radius: 8px;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--ink);
      text-decoration: none;
      transition: border-color 120ms, background 120ms;
    }
    .dl-item:hover { border-color: var(--border-strong); background: var(--surface-2); }
    .dl-item.rec { border-color: var(--green-border); }
    .dl-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border-radius: 6px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--ink-2);
      flex-shrink: 0;
    }
    .dl-item strong { display: block; font-size: 12.5px; font-weight: 600; }
    .dl-item span { display: block; font-size: 11px; color: var(--muted); }

    details.subtle {
      border-top: 1px solid var(--border);
      padding-top: 10px;
    }
    details.subtle summary {
      cursor: pointer;
      color: var(--muted);
      font-size: 12.5px;
      list-style: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    details.subtle summary:hover { color: var(--ink); }

    /* Native <dialog> */
    dialog.modal {
      width: min(560px, calc(100vw - 24px));
      max-height: 90dvh;
      overflow-y: auto;
      margin: auto;
      padding: 0;
      border: 1px solid var(--border-strong);
      border-radius: 12px;
      background: var(--surface);
      color: var(--ink);
    }
    dialog.modal::backdrop { background: var(--backdrop); }
    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 14px 18px;
      border-bottom: 1px solid var(--border);
    }
    .modal-body { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 14px; }

    .user-pill { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--muted); }
    @media (max-width: 640px) { #userEmail { display: none; } }
    @media (max-width: 540px) { #btnOpenDl { display: none; } }

    .foot {
      border-top: 1px solid var(--border);
      padding: 16px 0 max(20px, env(safe-area-inset-bottom));
      color: var(--muted);
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="rail topbar-inner">
      <a class="brand" href="/">
        <img src="/neko-peek.png" width="26" height="26" alt="" style="object-fit:contain;" />
        <span>NekoHub</span>
        <span class="pill">Cloud</span>
      </a>
      <div class="top-actions">
        <button class="btn btn-ghost" id="btnOpenDl" type="button">Cài cục bộ &amp; Tải tệp</button>
        <div class="lang-switch" role="group" aria-label="Ngôn ngữ / Language">
          <button id="langVi" type="button" aria-pressed="true">VI</button>
          <button id="langEn" type="button" aria-pressed="false">EN</button>
        </div>
        <button class="icon-btn" id="btnTheme" type="button" aria-label="Chuyển giao diện sáng / tối" title="Chuyển giao diện sáng / tối">
          <svg id="iconSun" class="hidden" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
          <svg id="iconMoon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        </button>
        <div id="userBar" class="user-pill hidden">
          <span id="userEmail"></span>
          <button class="btn btn-ghost" id="btnLogout" type="button">Đăng xuất</button>
        </div>
      </div>
    </div>
  </header>

  <main id="main-content" class="rail">
    <div id="liveAnnounce" class="sr-only" aria-live="polite" aria-atomic="true"></div>

    <!-- PRE-LOGIN SPLIT-SCREEN -->
    <div id="authView" class="split-auth hidden">
      <!-- Left Column: Product Clarity + 3-Step Roadmap -->
      <div>
        <h1 id="heroTitle">Điều khiển AI trên máy tính của bạn từ điện thoại</h1>
        <p id="heroLead" class="lead">Làm việc chung với mọi tác nhân lập trình đang cài sẵn trên máy tính cá nhân của bạn — mọi mã nguồn và tài khoản AI ở lại 100% trên máy bạn.</p>

        <div class="harness-row" aria-label="Supported harnesses">
          <span class="harness-chip">Antigravity</span>
          <span class="harness-chip">Claude Code</span>
          <span class="harness-chip">Codex</span>
          <span class="harness-chip">OpenCode</span>
          <span class="harness-chip">Neko Core</span>
        </div>

        <!-- Smart iPhone Handoff Banner (Only visible on iOS) -->
        <div id="iosHandoffBanner" class="ios-banner hidden">
          <strong id="iosBannerTitle">Đang mở trên iPhone</strong>
          <p id="iosBannerDesc">Đăng nhập ngay ở trên để điều khiển máy tính đã cài. Nếu máy tính chưa cài NekoHub, gửi liên kết này sang PC để cài tự động trong 1 chạm:</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" id="btnShareToPc" type="button">Gửi link sang máy tính</button>
          </div>
        </div>

        <!-- Interactive 3-Step Setup Roadmap -->
        <div class="roadmap" id="setupRoadmap">
          <div class="step-card" data-step="1" data-active="false">
            <button type="button" class="step-head" data-step-btn="1" aria-expanded="false">
              <span class="step-head-left">
                <span class="step-num">01</span>
                <span class="step-title" id="s1Title">Tạo tài khoản Cloud trước</span>
              </span>
              <span class="step-time" id="s1Time">15 giây</span>
            </button>
            <div class="step-body" id="s1Body">
              Tạo tài khoản ngay khung bên cạnh. Hệ thống sẽ tạo sẵn <strong>trình cài tự ghép nối một lần</strong> gắn đúng tài khoản của bạn — không cần nhớ hay gõ mã ghép nối.
            </div>
          </div>

          <div class="step-card" data-step="2" data-active="true">
            <button type="button" class="step-head" data-step-btn="2" aria-expanded="true">
              <span class="step-head-left">
                <span class="step-num">02</span>
                <span class="step-title" id="s2Title">Cài tự động lên máy tính (1 chạm hoặc 1 dòng)</span>
              </span>
              <span class="step-time" id="s2Time">~10 giây</span>
            </button>
            <div class="step-body">
              <div class="row-between" style="margin-bottom:8px">
                <span id="s2Hint">Trên Windows chỉ cần tải <strong>NekoHub-Setup.cmd</strong> rồi bấm đúp — hoặc mở <kbd>Win</kbd> + <kbd>X</kbd> → Terminal và dán 1 dòng:</span>
                <div class="tabs" role="tablist" aria-label="Preview OS">
                  <button id="prevOsWin" type="button" role="tab" aria-selected="true">Windows</button>
                  <button id="prevOsMac" type="button" role="tab" aria-selected="false">macOS</button>
                  <button id="prevOsLinux" type="button" role="tab" aria-selected="false">Linux</button>
                </div>
              </div>
              <div class="term-preview">
                <div class="term-bar">
                  <span id="prevTermTitle">Windows PowerShell · Sau khi đăng nhập sẽ có sẵn khóa tự nối</span>
                  <span class="pill pill-ok" id="prevOsTag">Máy này</span>
                </div>
                <div class="term-body" id="prevTermBody"></div>
              </div>
            </div>
          </div>

          <div class="step-card" data-step="3" data-active="false">
            <button type="button" class="step-head" data-step-btn="3" aria-expanded="false">
              <span class="step-head-left">
                <span class="step-num">03</span>
                <span class="step-title" id="s3Title">Mở trên điện thoại hoặc cài App iPhone qua USB</span>
              </span>
              <span class="step-time" id="s3Time">0 giây / USB</span>
            </button>
            <div class="step-body">
              <div class="choice-grid">
                <div class="choice-box">
                  <strong id="s3WebTitle">Trình duyệt / PWA (Dùng ngay)</strong>
                  <span id="s3WebDesc">Mở <code>nekohub.holilihu.online</code> trên Safari hoặc Chrome điện thoại, đăng nhập và chạm tên máy tính.</span>
                </div>
                <div class="choice-box">
                  <strong id="s3IosTitle">App iPhone Native (Tự cài qua USB · $0)</strong>
                  <span id="s3IosDesc">Không cần tải tệp <code>.ipa</code> thủ công — cắm cáp USB vào PC đang chạy NekoHub, nhập Apple ID là tự ký &amp; cài thẳng lên iPhone.</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Flat 1px Architecture Bar -->
        <div class="arch-strip" aria-label="Architecture">
          <div class="arch-node">
            <strong id="arch1Title">Máy tính của bạn</strong>
            <span id="arch1Sub">Code &amp; AI chạy 100% cục bộ</span>
          </div>
          <div class="arch-arrow" aria-hidden="true">⇄</div>
          <div class="arch-node">
            <strong id="arch2Title">Zero-Trust Relay</strong>
            <span id="arch2Sub">Chỉ chuyển tiếp phiên đã xác thực</span>
          </div>
          <div class="arch-arrow" aria-hidden="true">⇄</div>
          <div class="arch-node">
            <strong id="arch3Title">Điện thoại &amp; Web</strong>
            <span id="arch3Sub">Safari · Chrome · App iOS Native</span>
          </div>
        </div>
      </div>

      <!-- Right Column: Focused Auth Card -->
      <aside class="auth-col">
        <section class="panel" aria-labelledby="authCardHeading">
          <div class="row-between" style="margin-bottom:14px">
            <h2 id="authCardHeading" style="margin:0">Bắt đầu với NekoHub Cloud</h2>
          </div>

          <div class="tabs" role="tablist" aria-label="Chế độ tài khoản" style="margin-bottom:14px;width:100%">
            <button id="tabLogin" type="button" role="tab" aria-selected="true" aria-controls="authForm" style="flex:1">Đăng nhập</button>
            <button id="tabReg" type="button" role="tab" aria-selected="false" aria-controls="authForm" style="flex:1">Tạo tài khoản</button>
          </div>

          <div id="authErr" class="alert alert-err" role="alert" aria-live="assertive"></div>

          <form id="authForm" method="POST" action="/api/relay/auth/login" novalidate>
            <div id="nameField" class="field hidden">
              <div class="field-label-row">
                <label for="displayName">Tên hiển thị</label>
                <span class="field-hint" id="optHint">Tùy chọn</span>
              </div>
              <input id="displayName" name="displayName" type="text" placeholder="VD: Hùng" autocomplete="name" enterkeyhint="next" />
            </div>

            <div class="field">
              <div class="field-label-row">
                <label for="email">Email</label>
              </div>
              <input id="email" name="email" type="email" required placeholder="ban@example.com" autocomplete="username" spellcheck="false" autocapitalize="none" enterkeyhint="next" />
            </div>

            <div class="field">
              <div class="field-label-row">
                <label for="password">Mật khẩu</label>
                <span id="pwHint" class="field-hint">Tối thiểu 8 ký tự</span>
              </div>
              <div class="pw-wrap">
                <input id="password" name="password" type="password" required minlength="8" autocomplete="current-password" enterkeyhint="done" aria-describedby="pwHint authErr" />
                <button id="togglePw" type="button" class="pw-toggle" aria-pressed="false" aria-label="Hiện mật khẩu" title="Hiện mật khẩu">
                  <svg id="pwEye" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg id="pwEyeOff" class="hidden" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>
                </button>
              </div>
            </div>

            <button class="btn btn-primary btn-full" id="authSubmit" type="submit">
              <span id="authSpinner" class="spinner hidden" aria-hidden="true"></span>
              <span id="authSubmitText">Đăng nhập</span>
            </button>
          </form>

          <div class="auth-foot">
            <span id="localOnlyPrompt">Chỉ muốn cài cục bộ không cần Cloud?</span>
            <button class="btn btn-link" id="btnOpenDlInline" type="button" style="color:var(--blue)">Xem lệnh cài nhanh →</button>
          </div>
        </section>
      </aside>
    </div>

    <!-- POST-LOGIN DASHBOARD -->
    <div id="dashView" class="hidden">
      ${
        safeCode
          ? `<!-- Instant 1-Tap QR Approval Banner (when opened via iPhone Camera scanning PC QR!) -->
      <section id="qrApproveBanner" class="panel" style="margin-bottom:16px;border-color:var(--green-border);background:var(--green-bg)">
        <div class="row-between">
          <div>
            <h2 style="margin:0 0 3px">Xác nhận ghép máy tính qua mã QR</h2>
            <p class="sub" style="margin:0;color:var(--ink-2)">Mã từ màn hình máy tính: <strong>${safeCode}</strong></p>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <button class="btn btn-primary btn-sm" id="btnApproveQrTop" type="button" data-code="${safeCode}">Xác nhận ghép máy này</button>
          </div>
        </div>
        <div id="qrApproveMsg" class="alert" style="margin-top:10px;margin-bottom:0"></div>
      </section>`
          : ''
      }
      <!-- MODE A: Guided 3-Step Onboarding Wizard (when 0 computers paired) -->
      <div id="wizardView" class="wizard-shell hidden">
        <div class="wiz-steps">
          <div class="wiz-pill done">
            <span class="step-num done">✓</span>
            <span id="wizS1">1. Đã đăng nhập Cloud</span>
          </div>
          <div class="wiz-pill active">
            <span class="step-num">02</span>
            <span id="wizS2">2. Cài lên máy tính đầu tiên</span>
          </div>
          <div class="wiz-pill">
            <span class="step-num">03</span>
            <span id="wizS3">3. Mở trên điện thoại / iOS</span>
          </div>
        </div>

        <section class="panel stack" aria-labelledby="wizHeading">
          <div class="row-between">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2 id="wizHeading" style="margin:0">Cài &amp; tự ghép nối máy tính đầu tiên</h2>
              <span id="wizCountdown" class="pill pill-ok hidden"></span>
            </div>
            <button class="btn btn-ghost" id="btnWizNewKey" type="button">Tạo lệnh mới</button>
          </div>

          <div class="tabs" role="tablist" aria-label="Hệ điều hành cài đặt">
            <button id="wizOsWin" type="button" role="tab" aria-selected="true">Windows</button>
            <button id="wizOsUnix" type="button" role="tab" aria-selected="false">macOS / Linux</button>
          </div>

          <!-- Windows 1-Click .cmd Option -->
          <div id="wizWinOneClick" class="win-oneclick">
            <div class="win-oneclick-meta">
              <strong id="wizCmdTitle">Cách nhanh nhất (không cần mở PowerShell)</strong>
              <span id="wizCmdSub">Tải tệp cài đặt tự động rồi bấm đúp — tự tải nekohub, tự nối vào tài khoản này và tự chạy nền.</span>
            </div>
            <a class="btn btn-primary btn-sm" id="btnDownloadSetupCmd" href="/dl/setup.cmd">Tải NekoHub-Setup.cmd</a>
          </div>

          <!-- CLI 1-Line Option -->
          <div class="stack" style="gap:7px">
            <div class="row-between">
              <span id="wizCliHint" style="font-size:12.5px;color:var(--muted)">Hoặc nhấn <kbd>Win</kbd> + <kbd>R</kbd> → gõ <code>powershell</code> → dán lệnh:</span>
            </div>
            <div class="cmd-box">
              <code id="wizAutoCmd">Đang tạo lệnh một lần…</code>
              <button class="btn btn-primary btn-sm" id="btnCopyWiz" type="button">Chép lệnh</button>
            </div>
          </div>

          <div class="live-wait">
            <span class="spinner" aria-hidden="true" style="color:var(--green)"></span>
            <span id="wizWaitText">Đang tự động chờ máy tính của bạn kết nối… Máy sẽ tự xuất hiện sau ~10 giây.</span>
          </div>

          <details class="subtle" ${safeCode ? 'open' : ''}>
            <summary id="wizManualSum">Đã cài sẵn NekoHub trên máy tính? Nhập mã 6 ký tự (NEKO-XXXXXX) ▾</summary>
            <div style="margin-top:12px">
              <div id="wizPairErr" class="alert alert-err" role="alert"></div>
              <div id="wizPairOk" class="alert alert-ok" role="status"></div>
              <form id="wizPairForm">
                <label for="wizPairCode" style="margin-bottom:6px">Mã ghép nối 6 ký tự</label>
                <div class="row">
                  <input id="wizPairCode" name="code" type="text" placeholder="NEKO-XXXXXX" value="${safeCode}" spellcheck="false" autocapitalize="characters" enterkeyhint="done" required />
                  <button class="btn btn-primary btn-sm" id="wizPairSubmit" type="submit" style="min-height:44px;padding:0 16px">Xác nhận mã</button>
                </div>
              </form>
            </div>
          </details>
        </section>
      </div>

      <!-- MODE B: Active Computers Workspace (when >= 1 computer paired) -->
      <div id="fleetView" class="split-dash hidden">
        <div class="stack">
          <!-- Your Computers -->
          <section class="panel stack" aria-labelledby="devicesHeading">
            <div class="row-between">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h2 id="devicesHeading" style="margin:0">Máy tính của bạn</h2>
                <span id="onlineBadge" class="pill hidden"></span>
              </div>
              <button class="btn btn-ghost" id="btnRefresh" type="button">Làm mới</button>
            </div>
            <div id="devList" class="dev-list"></div>
          </section>

          <!-- Smart Native iPhone USB Installer Card (1-Click Deep-Link!) -->
          <section class="panel stack" aria-labelledby="iosCardHeading">
            <div class="row-between">
              <h2 id="iosCardHeading" style="margin:0">Cài App iPhone Native tự động qua USB ($0)</h2>
              <span class="pill pill-blue" id="iosAutoBadge">Tích hợp sẵn trong NekoHub</span>
            </div>
            <p id="iosCardDesc" class="sub" style="margin:0">Không cần tải tệp <code>.ipa</code> thủ công hay cài AltStore — chỉ cần cắm cáp USB iPhone vào máy tính, bấm nút dưới đây và nhập Apple ID, NekoHub tự tải bản mới nhất, tự ký và cài thẳng lên iPhone (gia hạn 7 ngày bằng 1 chạm).</p>
            <div class="row-between" style="gap:10px">
              <a class="btn btn-primary btn-sm" id="btnIosUsbDeepLink" href="#">Mở trình cài iOS qua USB →</a>
              <a class="btn btn-link" id="linkRawIpa" href="/dl/ios">Hoặc tải tệp .ipa thủ công (AltStore / SideStore)</a>
            </div>
          </section>
        </div>

        <!-- Side Column: Phone Access + Add Another Computer -->
        <div class="stack">
          <section class="panel panel-tight stack" aria-labelledby="phoneCardHeading">
            <h2 id="phoneCardHeading" style="margin:0">Mở ngay trên điện thoại (0 giây cài)</h2>
            <p id="phoneCardDesc" class="sub" style="margin:0">Mở địa chỉ dưới đây trên Safari (iPhone) hoặc Chrome (Android), đăng nhập cùng email này để điều khiển máy tính ngay lập tức. Chọn <strong>Chia sẻ → Thêm vào MH chính</strong> để dùng như app.</p>
            <div class="cmd-box">
              <code id="portalUrlCode">${safeOrigin}</code>
              <button class="btn btn-ghost" id="btnSharePortal" type="button">Chép link</button>
            </div>
          </section>

          <section class="panel panel-tight stack" aria-labelledby="addPcHeading">
            <div class="row-between">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h2 id="addPcHeading" style="margin:0">Thêm máy tính khác</h2>
                <span id="keyCountdown" class="pill pill-ok hidden"></span>
              </div>
              <button class="btn btn-ghost" id="btnNewKey" type="button">Tạo mới</button>
            </div>
            <div class="tabs" role="tablist" aria-label="Hệ điều hành máy mới">
              <button id="osWin" type="button" role="tab" aria-selected="true">Windows</button>
              <button id="osUnix" type="button" role="tab" aria-selected="false">macOS / Linux</button>
            </div>
            <div id="sideWinOneClick">
              <a class="btn btn-ghost btn-full" id="btnSideSetupCmd" href="/dl/setup.cmd">Tải NekoHub-Setup.cmd (Click đúp cài ngay)</a>
            </div>
            <div class="cmd-box">
              <code id="autoPairCmd">Đang tạo lệnh một lần…</code>
              <button class="btn btn-primary btn-sm" id="btnCopyAuto" type="button">Chép lệnh</button>
            </div>
            <details class="subtle" ${safeCode ? 'open' : ''}>
              <summary id="sideManualSum">Hoặc nhập mã 6 ký tự (NEKO-XXXXXX) ▾</summary>
              <div style="margin-top:10px">
                <div id="pairErr" class="alert alert-err" role="alert"></div>
                <div id="pairOk" class="alert alert-ok" role="status"></div>
                <form id="pairForm">
                  <label for="pairCode" style="margin-bottom:5px">Mã ghép nối 6 ký tự</label>
                  <div class="row">
                    <input id="pairCode" name="code" type="text" placeholder="NEKO-XXXXXX" value="${safeCode}" spellcheck="false" autocapitalize="characters" enterkeyhint="done" required />
                    <button class="btn btn-primary btn-sm" id="pairSubmit" type="submit" style="min-height:44px;padding:0 14px">Xác nhận</button>
                  </div>
                </form>
              </div>
            </details>
          </section>
        </div>
      </div>
    </div>
  </main>

  <footer class="rail foot">
    <span id="footLeft">NekoHub · Zero-Trust Relay · Mã nguồn &amp; AI chạy 100% cục bộ trên máy bạn</span>
    <span id="footRight">Windows · macOS · Linux · iOS</span>
  </footer>

  <!-- Native <dialog>: Local-Only Install & Raw Binaries -->
  <dialog id="dlDialog" class="modal" closedby="any" aria-labelledby="dlDialogTitle">
    <div class="modal-head">
      <h2 id="dlDialogTitle" style="margin:0">Cài cục bộ (không cần Cloud) &amp; Tải tệp</h2>
      <button class="icon-btn" id="btnCloseDl" type="button" aria-label="Đóng">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="modal-body">
      <p id="dlDialogSub" class="sub" style="margin:0">Dùng nếu bạn chỉ chạy NekoHub trên mạng Wi-Fi nội bộ hoặc tự cấu hình Tunnel riêng (muốn điều khiển từ xa 4G/5G dễ nhất nên đăng nhập Cloud trước).</p>

      <div class="win-oneclick">
        <div class="win-oneclick-meta">
          <strong id="dlWinCmdTitle">Windows · Trình cài click-đúp (.cmd)</strong>
          <span id="dlWinCmdSub">Tự tải nekohub.exe, bật chạy nền và mở giao diện cục bộ ngay.</span>
        </div>
        <a class="btn btn-primary btn-sm" href="/dl/setup.cmd" id="dlWinCmdBtn">Tải Setup.cmd</a>
      </div>

      <div class="stack" style="gap:8px">
        <div class="tabs" role="tablist" aria-label="Local CLI OS">
          <button id="pubOsWin" type="button" role="tab" aria-selected="true">Windows (PowerShell)</button>
          <button id="pubOsUnix" type="button" role="tab" aria-selected="false">macOS / Linux</button>
        </div>
        <div class="cmd-box">
          <code id="pubCmd">irm ${safeOrigin}/install.ps1 | iex</code>
          <button class="btn btn-ghost" id="btnCopyPub" type="button">Chép lệnh</button>
        </div>
      </div>

      <div class="stack" style="gap:8px">
        <span id="dlBinLabel" style="font-size:12px;font-weight:600;color:var(--ink-2)">Tệp thực thi trực tiếp (dành cho cài đặt thủ công)</span>
        <div class="dl-grid">
          <a class="dl-item" data-os="win" href="/dl/windows">
            <span class="dl-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.5 11 4.3V11H3V5.5Zm9-1.3L21 3v8h-9V4.2ZM3 12.9h8v6.8l-8-1.1v-5.7Zm9 0h9V21l-9-1.3v-6.8Z"/></svg></span>
            <span><strong>Windows (x64)</strong><span data-i18n-sub="win">nekohub.exe · CLI / Server</span></span>
          </a>
          <a class="dl-item" data-os="mac" href="/dl/macos">
            <span class="dl-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 12.6c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.7-1.3-.1-2.5.8-3.1.8-.6 0-1.6-.7-2.7-.7-1.4 0-2.7.8-3.4 2.1-1.5 2.5-.4 6.2 1 8.2.7 1 1.5 2.1 2.6 2 1 0 1.4-.7 2.7-.7s1.6.7 2.7.7c1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3-.1 0-2.2-.9-2.2-3.2ZM14.4 6.4c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2Z"/></svg></span>
            <span><strong>macOS (M1–M4)</strong><span>nekohub arm64</span></span>
          </a>
          <a class="dl-item" data-os="linux" href="/dl/linux">
            <span class="dl-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg></span>
            <span><strong>Linux (x64)</strong><span>nekohub linux</span></span>
          </a>
          <a class="dl-item" data-os="ios" href="/dl/ios">
            <span class="dl-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/></svg></span>
            <span><strong>iOS (.ipa thủ công)</strong><span data-i18n-sub="ios">Chỉ dùng nếu ký bằng AltStore</span></span>
          </a>
        </div>
      </div>
    </div>
  </dialog>

  <script${safeNonce ? ` nonce="${safeNonce}"` : ''}>
    const ORIGIN = "${safeOrigin}";
    const PUB_CMDS = {
      win: "irm " + ORIGIN + "/install.ps1 | iex",
      unix: "curl -fsSL " + ORIGIN + "/install.sh | sh",
    };
    const $ = (id) => document.getElementById(id);

    const I18N = {
      vi: {
        title: "NekoHub — Điều khiển AI trên máy tính từ điện thoại",
        btnOpenDl: "Cài cục bộ & Tải tệp",
        themeLabel: "Chuyển giao diện sáng / tối",
        logout: "Đăng xuất",
        heroTitle: "Điều khiển AI trên máy tính của bạn từ điện thoại",
        heroLead: "Làm việc chung với mọi tác nhân lập trình đang cài sẵn trên máy tính cá nhân của bạn — mọi mã nguồn và tài khoản AI ở lại 100% trên máy bạn.",
        iosBannerTitle: "Đang mở trên iPhone",
        iosBannerDesc: "Đăng nhập ngay ở trên để điều khiển máy tính đã cài. Nếu máy tính chưa cài NekoHub, gửi liên kết này sang PC để cài tự động trong 1 chạm:",
        shareToPc: "Gửi link sang máy tính",
        s1Title: "Tạo tài khoản Cloud trước",
        s1Time: "15 giây",
        s1Body: "Tạo tài khoản ngay khung bên cạnh. Hệ thống sẽ tạo sẵn trình cài tự ghép nối một lần gắn đúng tài khoản của bạn — không cần nhớ hay gõ mã ghép nối.",
        s2Title: "Cài tự động lên máy tính (1 chạm hoặc 1 dòng)",
        s2Time: "~10 giây",
        s2HintWin: "Trên Windows chỉ cần tải NekoHub-Setup.cmd rồi bấm đúp — hoặc mở Win + X → Terminal và dán 1 dòng:",
        s2HintMac: "Nhấn Cmd + Space → gõ Terminal → dán 1 dòng lệnh (tự bỏ chặn Gatekeeper & tự chạy nền LaunchAgent):",
        s2HintLinux: "Mở Terminal trên Linux và dán 1 dòng lệnh (tự đăng ký dịch vụ systemd --user):",
        prevTermWin: "Windows PowerShell · Sau khi đăng nhập sẽ có sẵn khóa tự nối",
        prevTermMac: "macOS Terminal · Tự cài LaunchAgent chạy khi bật máy",
        prevTermLinux: "Linux Shell · Tự cài systemd --user",
        thisDevice: "Máy này",
        s3Title: "Mở trên điện thoại hoặc cài App iPhone qua USB",
        s3Time: "0 giây / USB",
        s3WebTitle: "Trình duyệt / PWA (Dùng ngay)",
        s3WebDesc: "Mở nekohub.holilihu.online trên Safari hoặc Chrome điện thoại, đăng nhập và chạm tên máy tính.",
        s3IosTitle: "App iPhone Native (Tự cài qua USB · $0)",
        s3IosDesc: "Không cần tải tệp .ipa thủ công — cắm cáp USB vào PC đang chạy NekoHub, nhập Apple ID là tự ký & cài thẳng lên iPhone.",
        arch1Title: "Máy tính của bạn",
        arch1Sub: "Code & AI chạy 100% cục bộ",
        arch2Title: "Zero-Trust Relay",
        arch2Sub: "Chỉ chuyển tiếp phiên đã xác thực",
        arch3Title: "Điện thoại & Web",
        arch3Sub: "Safari · Chrome · App iOS Native",
        authCardHeading: "Bắt đầu với NekoHub Cloud",
        tabLogin: "Đăng nhập",
        tabReg: "Tạo tài khoản",
        lblName: "Tên hiển thị",
        optHint: "Tùy chọn",
        phName: "VD: Hùng",
        lblEmail: "Email",
        phEmail: "ban@example.com",
        lblPw: "Mật khẩu",
        pwMin: "Tối thiểu 8 ký tự",
        pwStrong: (n) => "Đủ mạnh ✓ (" + n + " ký tự)",
        showPw: "Hiện mật khẩu",
        hidePw: "Ẩn mật khẩu",
        submitLogin: "Đăng nhập",
        submitReg: "Tạo tài khoản & Lấy lệnh cài",
        localOnlyPrompt: "Chỉ muốn cài cục bộ không cần Cloud?",
        btnOpenDlInline: "Xem lệnh cài nhanh →",
        wizS1: "1. Đã đăng nhập Cloud",
        wizS2: "2. Cài lên máy tính đầu tiên",
        wizS3: "3. Mở trên điện thoại / iOS",
        wizHeading: "Cài & tự ghép nối máy tính đầu tiên",
        newKey: "Tạo lệnh mới",
        newKeyShort: "Tạo mới",
        wizCmdTitle: "Cách nhanh nhất (không cần mở PowerShell)",
        wizCmdSub: "Tải tệp cài đặt tự động rồi bấm đúp — tự tải nekohub, tự nối vào tài khoản này và tự chạy nền.",
        downloadSetupCmd: "Tải NekoHub-Setup.cmd",
        sideSetupCmd: "Tải NekoHub-Setup.cmd (Click đúp cài ngay)",
        wizCliWin: "Hoặc nhấn Win + R → gõ powershell → dán lệnh:",
        wizCliUnix: "Mở Terminal (macOS: Cmd + Space → Terminal) và dán lệnh:",
        copyCmd: "Chép lệnh",
        copied: "Đã chép ✓",
        copiedLink: "Đã chép link ✓",
        shareLink: "Gửi / Chép link",
        wizWaitText: "Đang tự động chờ máy tính của bạn kết nối… Máy sẽ tự xuất hiện sau ~10 giây.",
        wizManualSum: "Đã cài sẵn NekoHub trên máy tính? Nhập mã 6 ký tự (NEKO-XXXXXX) ▾",
        sideManualSum: "Hoặc nhập mã 6 ký tự (NEKO-XXXXXX) ▾",
        pairCodeLbl: "Mã ghép nối 6 ký tự",
        pairSubmit: "Xác nhận mã",
        devicesHeading: "Máy tính của bạn",
        refresh: "Làm mới",
        iosCardHeading: "Cài App iPhone Native tự động qua USB ($0)",
        iosAutoBadge: "Tích hợp sẵn trong NekoHub",
        iosCardDesc: "Không cần tải tệp .ipa thủ công hay cài AltStore — chỉ cần cắm cáp USB iPhone vào máy tính, bấm nút dưới đây và nhập Apple ID, NekoHub tự tải bản mới nhất, tự ký và cài thẳng lên iPhone (gia hạn 7 ngày bằng 1 chạm).",
        iosDeepBtn: (name) => "Mở trình cài iOS qua USB trên " + name + " →",
        iosNeedPcBtn: "Cần ít nhất 1 máy tính đang trực tuyến",
        linkRawIpa: "Hoặc tải tệp .ipa thủ công (AltStore / SideStore)",
        phoneCardHeading: "Mở ngay trên điện thoại (0 giây cài)",
        phoneCardDesc: "Mở địa chỉ dưới đây trên Safari (iPhone) hoặc Chrome (Android), đăng nhập cùng email này để điều khiển máy tính ngay. Chọn Chia sẻ → Thêm vào MH chính để dùng như app.",
        addPcHeading: "Thêm máy tính khác",
        dlDialogTitle: "Cài cục bộ (không cần Cloud) & Tải tệp",
        dlDialogSub: "Dùng nếu bạn chỉ chạy NekoHub trên mạng Wi-Fi nội bộ hoặc tự cấu hình Tunnel riêng (muốn điều khiển từ xa 4G/5G dễ nhất nên đăng nhập Cloud trước).",
        dlWinCmdTitle: "Windows · Trình cài click-đúp (.cmd)",
        dlWinCmdSub: "Tự tải nekohub.exe, bật chạy nền và mở giao diện cục bộ ngay.",
        dlWinCmdBtn: "Tải Setup.cmd",
        dlBinLabel: "Tệp thực thi trực tiếp (dành cho cài đặt thủ công)",
        dlWinSub: "nekohub.exe · CLI / Server",
        dlIosSub: "Chỉ dùng nếu ký bằng AltStore",
        footLeft: "NekoHub · Zero-Trust Relay · Mã nguồn & AI chạy 100% cục bộ trên máy bạn",
        errEmail: "Vui lòng nhập địa chỉ email hợp lệ.",
        errPw: "Mật khẩu cần tối thiểu 8 ký tự.",
        errAuth: "Không thể đăng nhập. Kiểm tra lại email và mật khẩu.",
        errNet: "Mất kết nối mạng. Vui lòng thử lại.",
        validFor: (mm, ss) => "Hiệu lực " + mm + ":" + ss,
        keyExpired: "Hết hạn · Bấm Tạo lệnh mới",
        onlineCount: (on, tot) => on + "/" + tot + " trực tuyến",
        online: "Trực tuyến",
        offline: "Ngoại tuyến",
        openHub: "Mở NekoHub →",
        rename: "Đổi tên",
        remove: "Gỡ",
        save: "Lưu",
        cancel: "Hủy",
        confirmRemove: "Xác nhận gỡ",
        confirmRemoveMsg: (name) => 'Gỡ "' + name + '" khỏi tài khoản này?',
      },
      en: {
        title: "NekoHub — Control AI on your computers from your phone",
        btnOpenDl: "Local install & Files",
        themeLabel: "Toggle light / dark theme",
        logout: "Sign out",
        heroTitle: "Control AI on your computers from your phone",
        heroLead: "Work seamlessly with every coding agent installed on your own computers — source code and AI accounts stay 100% local on your machine.",
        iosBannerTitle: "Viewing on iPhone",
        iosBannerDesc: "Sign in above to control an already paired computer. If your PC doesn't have NekoHub yet, send this link to your computer for 1-click setup:",
        shareToPc: "Send link to computer",
        s1Title: "Create your Cloud account first",
        s1Time: "15 sec",
        s1Body: "Sign up on the right. NekoHub automatically mints a one-time auto-pair installer bound to your account — no manual pairing codes needed.",
        s2Title: "Auto-install on your computer (1-click or 1-line)",
        s2Time: "~10 sec",
        s2HintWin: "On Windows, download NekoHub-Setup.cmd and double-click — or press Win + X → Terminal and paste 1 line:",
        s2HintMac: "Press Cmd + Space → Terminal → paste 1 line (removes Gatekeeper quarantine & installs LaunchAgent):",
        s2HintLinux: "Open Terminal on Linux and paste 1 line (installs systemd --user auto-start service):",
        prevTermWin: "Windows PowerShell · Auto-pair key is embedded after sign-in",
        prevTermMac: "macOS Terminal · Installs LaunchAgent auto-start",
        prevTermLinux: "Linux Shell · Installs systemd --user service",
        thisDevice: "This device",
        s3Title: "Open on your phone or install iPhone App via USB",
        s3Time: "0 sec / USB",
        s3WebTitle: "Mobile Web / PWA (Instant)",
        s3WebDesc: "Open nekohub.holilihu.online in Safari or Chrome on your phone, sign in, and tap your computer.",
        s3IosTitle: "Native iPhone App (Auto USB · $0)",
        s3IosDesc: "No manual .ipa sideloading — plug iPhone into your PC running NekoHub, enter Apple ID, and it downloads, signs & installs automatically.",
        arch1Title: "Your Computer",
        arch1Sub: "Code & AI run 100% locally",
        arch2Title: "Zero-Trust Relay",
        arch2Sub: "Forwards authenticated sessions only",
        arch3Title: "Phone & Web",
        arch3Sub: "Safari · Chrome · Native iOS App",
        authCardHeading: "Start with NekoHub Cloud",
        tabLogin: "Sign in",
        tabReg: "Create account",
        lblName: "Display name",
        optHint: "Optional",
        phName: "e.g. Alex",
        lblEmail: "Email",
        phEmail: "you@example.com",
        lblPw: "Password",
        pwMin: "At least 8 characters",
        pwStrong: (n) => "Looks good ✓ (" + n + " chars)",
        showPw: "Show password",
        hidePw: "Hide password",
        submitLogin: "Sign in",
        submitReg: "Create account & Get installer",
        localOnlyPrompt: "Only want local LAN without Cloud?",
        btnOpenDlInline: "Local install & files →",
        wizS1: "1. Signed in to Cloud",
        wizS2: "2. Install on first computer",
        wizS3: "3. Open on phone / iOS",
        wizHeading: "Install & auto-pair your first computer",
        newKey: "New command",
        newKeyShort: "Renew",
        wizCmdTitle: "Fastest way (no PowerShell needed)",
        wizCmdSub: "Download the auto-installer and double-click — installs nekohub, pairs to this account, and runs on startup.",
        downloadSetupCmd: "Download NekoHub-Setup.cmd",
        sideSetupCmd: "Download NekoHub-Setup.cmd (Double-click)",
        wizCliWin: "Or press Win + R → type powershell → paste:",
        wizCliUnix: "Open Terminal (macOS: Cmd + Space → Terminal) and paste:",
        copyCmd: "Copy command",
        copied: "Copied ✓",
        copiedLink: "Link copied ✓",
        shareLink: "Share / Copy link",
        wizWaitText: "Listening automatically for your computer to connect… It will appear here in ~10 seconds.",
        wizManualSum: "Already installed NekoHub? Enter 6-char code (NEKO-XXXXXX) ▾",
        sideManualSum: "Or enter 6-char code (NEKO-XXXXXX) ▾",
        pairCodeLbl: "6-character pairing code",
        pairSubmit: "Approve code",
        devicesHeading: "Your computers",
        refresh: "Refresh",
        iosCardHeading: "Auto-install Native iPhone App via USB ($0)",
        iosAutoBadge: "Built into NekoHub PC",
        iosCardDesc: "No manual .ipa downloads or AltStore required — plug your iPhone into your PC over USB, click below and sign in with Apple ID. NekoHub fetches the latest .ipa, signs, and installs straight to iPhone (1-tap 7-day renew).",
        iosDeepBtn: (name) => "Open USB iOS Installer on " + name + " →",
        iosNeedPcBtn: "Requires at least 1 online computer",
        linkRawIpa: "Or download raw .ipa manually (AltStore / SideStore)",
        phoneCardHeading: "Open on your phone (0 sec install)",
        phoneCardDesc: "Open the URL below in Safari (iPhone) or Chrome (Android) and sign in with this same email. Tap Share → Add to Home Screen for an app-like experience.",
        addPcHeading: "Add another computer",
        dlDialogTitle: "Local-only install & Direct binaries",
        dlDialogSub: "Use this if you only run NekoHub on local Wi-Fi or your own tunnel. For 4G/5G access from your phone, signing in to Cloud is fastest.",
        dlWinCmdTitle: "Windows · Double-click installer (.cmd)",
        dlWinCmdSub: "Downloads nekohub.exe, enables auto-start, and opens local UI immediately.",
        dlWinCmdBtn: "Download Setup.cmd",
        dlBinLabel: "Raw binaries (manual setup only)",
        dlWinSub: "nekohub.exe · CLI / Server",
        dlIosSub: "Only for AltStore / Sideloadly",
        footLeft: "NekoHub · Zero-Trust Relay · Source code & AI run 100% locally on your machines",
        errEmail: "Please enter a valid email address.",
        errPw: "Password must be at least 8 characters.",
        errAuth: "Sign in failed. Please check your email and password.",
        errNet: "Network error. Please try again.",
        validFor: (mm, ss) => "Valid " + mm + ":" + ss,
        keyExpired: "Expired · Click New command",
        onlineCount: (on, tot) => on + "/" + tot + " online",
        online: "Online",
        offline: "Offline",
        openHub: "Open NekoHub →",
        rename: "Rename",
        remove: "Remove",
        save: "Save",
        cancel: "Cancel",
        confirmRemove: "Confirm remove",
        confirmRemoveMsg: (name) => 'Remove "' + name + '" from this account?',
      },
    };

    let lang = "vi";
    const t = () => I18N[lang] || I18N.vi;
    let authMode = "login";
    let previewOs = "win";
    let osMode = "win";
    let pubOsMode = "win";
    let setupCmds = { win: "", unix: "", winCmdUrl: "/dl/setup.cmd" };
    let setupKeyExpiresAt = 0;
    let countdownTimer = null;
    let pollTimer = null;
    let knownDeviceIds = new Set();
    let activeEditId = null;
    let activeConfirmDeleteId = null;

    function announce(msg) {
      const el = $("liveAnnounce");
      if (el) el.textContent = msg;
    }

    function detectPlatform() {
      const plat = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "").toLowerCase();
      const ua = (navigator.userAgent || "").toLowerCase();
      if (/iphone|ipad|ipod/.test(ua) || (plat === "macintel" && navigator.maxTouchPoints > 1)) return "ios";
      if (plat.includes("mac") || ua.includes("mac os")) return "mac";
      if (plat.includes("linux") || ua.includes("linux")) return "linux";
      return "win";
    }

    const detectedPlatform = detectPlatform();
    const defaultShellMode = detectedPlatform === "mac" || detectedPlatform === "linux" ? "unix" : "win";
    osMode = defaultShellMode;
    pubOsMode = defaultShellMode;
    previewOs = detectedPlatform === "mac" ? "mac" : detectedPlatform === "linux" ? "linux" : "win";

    if (detectedPlatform === "ios") {
      $("iosHandoffBanner").classList.remove("hidden");
    }

    document.querySelectorAll(".dl-item[data-os]").forEach((el) => {
      if (el.dataset.os === detectedPlatform) el.classList.add("rec");
    });

    // Theme
    function applyTheme(theme) {
      document.documentElement.setAttribute("data-theme", theme);
      const isDark = theme === "dark";
      $("iconSun").classList.toggle("hidden", !isDark);
      $("iconMoon").classList.toggle("hidden", isDark);
      $("metaThemeColor").setAttribute("content", isDark ? "#0f0f12" : "#f6f6f4");
      try { localStorage.setItem("nekohub_portal_theme", theme); } catch {}
    }
    (() => {
      let saved = "dark";
      try { saved = localStorage.getItem("nekohub_portal_theme") || "dark"; } catch {}
      applyTheme(saved === "light" ? "light" : "dark");
    })();
    $("btnTheme").addEventListener("click", () => {
      applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
    });

    // Dialog open/close (with Safari backdrop fallback)
    const dlDialog = $("dlDialog");
    function openDlDialog() {
      if (typeof dlDialog.showModal === "function") dlDialog.showModal();
      else dlDialog.setAttribute("open", "");
    }
    function closeDlDialog() {
      if (typeof dlDialog.close === "function") dlDialog.close();
      else dlDialog.removeAttribute("open");
    }
    $("btnOpenDl").addEventListener("click", openDlDialog);
    $("btnOpenDlInline").addEventListener("click", openDlDialog);
    $("btnCloseDl").addEventListener("click", closeDlDialog);
    dlDialog.addEventListener("click", (e) => {
      if (e.target === dlDialog) closeDlDialog();
    });

    // Interactive 3-step roadmap
    function setActiveStep(num) {
      document.querySelectorAll("#setupRoadmap .step-card").forEach((card) => {
        const isAct = card.dataset.step === String(num);
        card.setAttribute("data-active", String(isAct));
        const btn = card.querySelector(".step-head");
        if (btn) btn.setAttribute("aria-expanded", String(isAct));
      });
      if (String(num) === "1") {
        setAuthMode("register");
        $("email").focus();
      }
    }
    document.querySelectorAll("[data-step-btn]").forEach((btn) => {
      btn.addEventListener("click", () => setActiveStep(btn.dataset.stepBtn));
    });

    function renderPreviewTerminal() {
      const s = t();
      const body = $("prevTermBody");
      const title = $("prevTermTitle");
      const hint = $("s2Hint");
      const isWin = previewOs === "win";
      const isMac = previewOs === "mac";
      $("prevOsWin").setAttribute("aria-selected", String(isWin));
      $("prevOsMac").setAttribute("aria-selected", String(isMac));
      $("prevOsLinux").setAttribute("aria-selected", String(!isWin && !isMac));
      $("prevOsTag").classList.toggle("hidden", previewOs !== detectedPlatform);
      $("prevOsTag").textContent = s.thisDevice;

      if (isWin) {
        hint.textContent = s.s2HintWin;
        title.textContent = s.prevTermWin;
        body.innerHTML =
          '<div><span class="term-dim">PS&gt;</span> irm "' + ORIGIN + '/install.ps1?key=&lt;auto&gt;" | iex</div>' +
          '<div class="term-dim">[1/4] Downloading latest nekohub.exe...</div>' +
          '<div class="term-dim">[2/4] Connecting this PC to your Cloud account...</div>' +
          '<div class="term-ok">[4/4] NekoHub is LIVE! Appears on your phone automatically.</div>';
      } else if (isMac) {
        hint.textContent = s.s2HintMac;
        title.textContent = s.prevTermMac;
        body.innerHTML =
          '<div><span class="term-dim">$</span> curl -fsSL "' + ORIGIN + '/install.sh?key=&lt;auto&gt;" | sh</div>' +
          '<div class="term-dim">[1/4] Downloading nekohub (arm64) + removing quarantine...</div>' +
          '<div class="term-dim">[3/4] Installing LaunchAgent auto-start...</div>' +
          '<div class="term-ok">[4/4] NekoHub is LIVE! Appears on your phone automatically.</div>';
      } else {
        hint.textContent = s.s2HintLinux;
        title.textContent = s.prevTermLinux;
        body.innerHTML =
          '<div><span class="term-dim">$</span> curl -fsSL "' + ORIGIN + '/install.sh?key=&lt;auto&gt;" | sh</div>' +
          '<div class="term-dim">[1/4] Downloading nekohub (linux-x86_64)...</div>' +
          '<div class="term-dim">[3/4] Enabling systemd --user nekohub.service...</div>' +
          '<div class="term-ok">[4/4] NekoHub is LIVE! Appears on your phone automatically.</div>';
      }
    }
    $("prevOsWin").addEventListener("click", () => { previewOs = "win"; renderPreviewTerminal(); });
    $("prevOsMac").addEventListener("click", () => { previewOs = "mac"; renderPreviewTerminal(); });
    $("prevOsLinux").addEventListener("click", () => { previewOs = "linux"; renderPreviewTerminal(); });

    function showAlert(el, msg) {
      el.textContent = msg || "";
      el.classList.toggle("show", Boolean(msg));
    }

    function updatePwHint() {
      const len = $("password").value.length;
      const hint = $("pwHint");
      const s = t();
      if (authMode === "register" && len >= 8) {
        hint.textContent = s.pwStrong(len);
        hint.classList.add("ok-hint");
      } else {
        hint.textContent = s.pwMin;
        hint.classList.remove("ok-hint");
      }
    }

    function setAuthMode(mode) {
      authMode = mode;
      const isReg = mode === "register";
      const s = t();
      $("tabLogin").setAttribute("aria-selected", String(!isReg));
      $("tabReg").setAttribute("aria-selected", String(isReg));
      $("nameField").classList.toggle("hidden", !isReg);
      $("authSubmitText").textContent = isReg ? s.submitReg : s.submitLogin;
      $("authForm").setAttribute("action", isReg ? "/api/relay/auth/register" : "/api/relay/auth/login");
      $("password").setAttribute("autocomplete", isReg ? "new-password" : "current-password");
      showAlert($("authErr"), "");
      $("email").removeAttribute("aria-invalid");
      $("password").removeAttribute("aria-invalid");
      updatePwHint();
    }
    $("tabLogin").addEventListener("click", () => setAuthMode("login"));
    $("tabReg").addEventListener("click", () => setAuthMode("register"));

    $("togglePw").addEventListener("click", () => {
      const pw = $("password");
      const showing = pw.type === "text";
      pw.type = showing ? "password" : "text";
      $("togglePw").setAttribute("aria-pressed", String(!showing));
      const lbl = showing ? t().showPw : t().hidePw;
      $("togglePw").setAttribute("aria-label", lbl);
      $("togglePw").setAttribute("title", lbl);
      $("pwEye").classList.toggle("hidden", !showing);
      $("pwEyeOff").classList.toggle("hidden", showing);
      pw.focus();
    });

    $("email").addEventListener("input", () => { $("email").removeAttribute("aria-invalid"); showAlert($("authErr"), ""); });
    $("password").addEventListener("input", () => { $("password").removeAttribute("aria-invalid"); showAlert($("authErr"), ""); updatePwHint(); });

    async function copyText(text, btn, doneText, restoreFn) {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      btn.textContent = doneText;
      announce(doneText);
      setTimeout(() => { btn.textContent = restoreFn(); }, 1600);
    }

    async function shareOrCopyUrl(btn, restoreFn) {
      if (navigator.share) {
        try {
          await navigator.share({ title: "NekoHub Cloud", url: ORIGIN });
          return;
        } catch {}
      }
      await copyText(ORIGIN, btn, t().copiedLink, restoreFn);
    }
    $("btnShareToPc").addEventListener("click", () => shareOrCopyUrl($("btnShareToPc"), () => t().shareToPc));
    $("btnSharePortal").addEventListener("click", () => shareOrCopyUrl($("btnSharePortal"), () => t().shareLink));

    // Local dialog OS switcher
    function setPubOsMode(mode) {
      pubOsMode = mode;
      $("pubOsWin").setAttribute("aria-selected", String(mode === "win"));
      $("pubOsUnix").setAttribute("aria-selected", String(mode === "unix"));
      $("pubCmd").textContent = PUB_CMDS[mode];
    }
    $("pubOsWin").addEventListener("click", () => setPubOsMode("win"));
    $("pubOsUnix").addEventListener("click", () => setPubOsMode("unix"));
    $("btnCopyPub").addEventListener("click", () => copyText($("pubCmd").textContent, $("btnCopyPub"), t().copied, () => t().copyCmd));

    // Dashboard OS switchers (sync Wizard + Side card)
    function renderSetupCmd() {
      const cmd = osMode === "win" ? setupCmds.win : setupCmds.unix;
      $("autoPairCmd").textContent = cmd;
      $("wizAutoCmd").textContent = cmd;
      $("btnDownloadSetupCmd").href = setupCmds.winCmdUrl;
      $("btnSideSetupCmd").href = setupCmds.winCmdUrl;
      $("wizWinOneClick").classList.toggle("hidden", osMode !== "win");
      $("sideWinOneClick").classList.toggle("hidden", osMode !== "win");
      $("wizCliHint").textContent = osMode === "win" ? t().wizCliWin : t().wizCliUnix;
    }
    function setDashOsMode(mode) {
      osMode = mode;
      $("osWin").setAttribute("aria-selected", String(mode === "win"));
      $("osUnix").setAttribute("aria-selected", String(mode === "unix"));
      $("wizOsWin").setAttribute("aria-selected", String(mode === "win"));
      $("wizOsUnix").setAttribute("aria-selected", String(mode === "unix"));
      renderSetupCmd();
    }
    $("osWin").addEventListener("click", () => setDashOsMode("win"));
    $("osUnix").addEventListener("click", () => setDashOsMode("unix"));
    $("wizOsWin").addEventListener("click", () => setDashOsMode("win"));
    $("wizOsUnix").addEventListener("click", () => setDashOsMode("unix"));

    function updateCountdownBadge() {
      const targets = [$("keyCountdown"), $("wizCountdown")];
      if (!setupKeyExpiresAt) {
        targets.forEach((el) => el.classList.add("hidden"));
        return;
      }
      const leftSec = Math.max(0, Math.floor((setupKeyExpiresAt - Date.now()) / 1000));
      const s = t();
      targets.forEach((el) => {
        el.classList.remove("hidden", "pill-ok", "pill-warn", "pill-err");
        if (leftSec === 0) {
          el.textContent = s.keyExpired;
          el.classList.add("pill-err");
        } else {
          const mm = String(Math.floor(leftSec / 60)).padStart(2, "0");
          const ss = String(leftSec % 60).padStart(2, "0");
          el.textContent = s.validFor(mm, ss);
          el.classList.add(leftSec <= 120 ? "pill-warn" : "pill-ok");
        }
      });
    }

    async function mintSetupKey() {
      $("btnNewKey").disabled = true;
      $("btnWizNewKey").disabled = true;
      try {
        const res = await fetch("/api/relay/setup-key", { method: "POST" });
        if (!res.ok) return;
        const data = await res.json();
        setupCmds.win = data.windowsCmd;
        setupCmds.unix = data.unixCmd;
        setupCmds.winCmdUrl = data.windowsSetupCmdUrl || ("/dl/setup.cmd?key=" + encodeURIComponent(data.key || ""));
        const rawExp = data.expiresAt;
        setupKeyExpiresAt = typeof rawExp === "number" && Number.isFinite(rawExp)
          ? rawExp
          : (typeof rawExp === "string" && Number.isFinite(Date.parse(rawExp)) ? Date.parse(rawExp) : Date.now() + 10 * 60 * 1000);
        renderSetupCmd();
        updateCountdownBadge();
        if (countdownTimer) clearInterval(countdownTimer);
        countdownTimer = setInterval(updateCountdownBadge, 1000);
      } finally {
        $("btnNewKey").disabled = false;
        $("btnWizNewKey").disabled = false;
      }
    }
    $("btnNewKey").addEventListener("click", mintSetupKey);
    $("btnWizNewKey").addEventListener("click", mintSetupKey);
    $("btnCopyAuto").addEventListener("click", () => copyText($("autoPairCmd").textContent, $("btnCopyAuto"), t().copied, () => t().copyCmd));
    $("btnCopyWiz").addEventListener("click", () => copyText($("wizAutoCmd").textContent, $("btnCopyWiz"), t().copied, () => t().copyCmd));

    // Auth submit
    $("authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      showAlert($("authErr"), "");
      const emailEl = $("email");
      const pwEl = $("password");
      const email = emailEl.value.trim();
      const pw = pwEl.value;
      if (!email || !emailEl.checkValidity()) {
        emailEl.setAttribute("aria-invalid", "true");
        showAlert($("authErr"), t().errEmail);
        emailEl.focus();
        return;
      }
      if (pw.length < 8) {
        pwEl.setAttribute("aria-invalid", "true");
        showAlert($("authErr"), t().errPw);
        pwEl.focus();
        return;
      }
      $("authSubmit").disabled = true;
      $("authSpinner").classList.remove("hidden");
      try {
        const endpoint = authMode === "register" ? "/api/relay/auth/register" : "/api/relay/auth/login";
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, displayName: $("displayName").value.trim(), password: pw }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showAlert($("authErr"), data.error || t().errAuth);
          pwEl.focus();
          return;
        }
        pwEl.value = "";
        await boot();
      } catch {
        showAlert($("authErr"), t().errNet);
      } finally {
        $("authSubmit").disabled = false;
        $("authSpinner").classList.add("hidden");
      }
    });

    $("btnLogout").addEventListener("click", async () => {
      await fetch("/api/relay/auth/logout", { method: "POST" });
      knownDeviceIds = new Set();
      await boot();
    });

    function wirePairForm(formId, inputId, btnId, errId, okId) {
      $(formId).addEventListener("submit", async (e) => {
        e.preventDefault();
        showAlert($(errId), "");
        showAlert($(okId), "");
        const code = $(inputId).value.trim().toUpperCase();
        if (!code) { $(inputId).focus(); return; }
        $(btnId).disabled = true;
        try {
          const res = await fetch("/api/relay/device-codes/approve", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            showAlert($(errId), data.error || "Invalid or expired code.");
            return;
          }
          $(inputId).value = "";
          showAlert($(okId), (data.device?.name || "PC") + " ✓");
          await loadDevices(true);
          setTimeout(() => loadDevices(false), 2500);
        } finally {
          $(btnId).disabled = false;
        }
      });
    }
    wirePairForm("pairForm", "pairCode", "pairSubmit", "pairErr", "pairOk");
    wirePairForm("wizPairForm", "wizPairCode", "wizPairSubmit", "wizPairErr", "wizPairOk");

    const btnApproveQrTop = $("btnApproveQrTop");
    if (btnApproveQrTop) {
      btnApproveQrTop.addEventListener("click", async () => {
        const code = btnApproveQrTop.dataset.code || "";
        if (!code) return;
        const msgEl = $("qrApproveMsg");
        msgEl.className = "alert";
        btnApproveQrTop.disabled = true;
        try {
          const res = await fetch("/api/relay/device-codes/approve", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            msgEl.className = "alert alert-err show";
            msgEl.textContent = data.error || "Mã QR đã hết hạn hoặc không hợp lệ.";
            btnApproveQrTop.disabled = false;
            return;
          }
          msgEl.className = "alert alert-ok show";
          msgEl.textContent = "Đã ghép máy " + (data.device?.name || "PC") + " ✓ — đang chờ máy tính kết nối trực tuyến…";
          if (window.history && window.history.replaceState) {
            window.history.replaceState(null, "", "/");
          }
          await loadDevices(true);
          setTimeout(() => loadDevices(true), 2000);
          setTimeout(() => loadDevices(true), 4000);
        } catch {
          msgEl.className = "alert alert-err show";
          msgEl.textContent = "Lỗi mạng. Vui lòng thử lại.";
          btnApproveQrTop.disabled = false;
        }
      });
    }

    $("btnRefresh").addEventListener("click", () => loadDevices(true));

    async function loadDevices(manual = false) {
      if (manual) $("btnRefresh").disabled = true;
      try {
        const res = await fetch("/api/relay/devices");
        if (!res.ok) return;
        const data = await res.json();
        const devices = Array.isArray(data.devices) ? data.devices : [];
        const s = t();

        if (devices.length === 0) {
          knownDeviceIds = new Set();
          $("wizardView").classList.remove("hidden");
          $("fleetView").classList.add("hidden");
          return;
        }

        $("wizardView").classList.add("hidden");
        $("fleetView").classList.remove("hidden");

        const onlineDevices = devices.filter((d) => d.online);
        const onlineCount = onlineDevices.length;
        const badge = $("onlineBadge");
        badge.textContent = s.onlineCount(onlineCount, devices.length);
        badge.classList.remove("hidden", "pill-ok");
        if (onlineCount > 0) badge.classList.add("pill-ok");

        // Update 1-Click iOS USB Deep-Link button!
        const iosBtn = $("btnIosUsbDeepLink");
        if (onlineDevices.length > 0) {
          const primaryPc = onlineDevices[0];
          iosBtn.href = "/d/" + encodeURIComponent(primaryPc.id) + "/?action=install-ios";
          iosBtn.textContent = s.iosDeepBtn(primaryPc.name);
          iosBtn.removeAttribute("aria-disabled");
          iosBtn.style.pointerEvents = "";
          iosBtn.style.opacity = "";
        } else {
          iosBtn.href = "#";
          iosBtn.textContent = s.iosNeedPcBtn;
          iosBtn.setAttribute("aria-disabled", "true");
          iosBtn.style.pointerEvents = "none";
          iosBtn.style.opacity = "0.5";
        }

        if (!manual && (activeEditId || activeConfirmDeleteId)) return;

        const nextIds = new Set(devices.map((d) => d.id));
        const hadPrev = knownDeviceIds.size > 0;
        const list = $("devList");
        list.innerHTML = "";

        for (const d of devices) {
          const isNew = hadPrev && !knownDeviceIds.has(d.id);
          const div = document.createElement("div");
          div.className = "dev" + (isNew ? " just-joined" : "");

          const mainRow = document.createElement("div");
          mainRow.className = "dev-main";

          const left = document.createElement("div");
          left.className = "dev-left";
          const title = document.createElement("div");
          title.className = "dev-title";
          const dot = document.createElement("span");
          dot.className = "dot " + (d.online ? "on" : "");
          dot.setAttribute("aria-hidden", "true");
          const nameSpan = document.createElement("span");
          nameSpan.textContent = d.name;
          title.append(dot, nameSpan);

          const meta = document.createElement("div");
          meta.className = "dev-meta";
          meta.textContent = (d.online ? s.online : s.offline) + " · " + d.os + " (" + d.arch + ") · v" + d.version;
          left.append(title, meta);

          const actions = document.createElement("div");
          actions.className = "dev-actions";

          if (d.online) {
            const openLink = document.createElement("a");
            openLink.className = "btn btn-primary btn-sm";
            openLink.href = "/d/" + encodeURIComponent(d.id) + "/";
            openLink.textContent = s.openHub;
            actions.appendChild(openLink);
          }

          const renameBtn = document.createElement("button");
          renameBtn.type = "button";
          renameBtn.className = "btn btn-ghost";
          renameBtn.textContent = s.rename;
          renameBtn.addEventListener("click", () => {
            activeConfirmDeleteId = null;
            activeEditId = activeEditId === d.id ? null : d.id;
            loadDevices(true);
          });
          actions.appendChild(renameBtn);

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "btn btn-danger";
          delBtn.textContent = s.remove;
          delBtn.addEventListener("click", () => {
            activeEditId = null;
            activeConfirmDeleteId = activeConfirmDeleteId === d.id ? null : d.id;
            loadDevices(true);
          });
          actions.appendChild(delBtn);

          mainRow.append(left, actions);
          div.appendChild(mainRow);

          if (activeEditId === d.id) {
            const form = document.createElement("form");
            form.className = "dev-inline";
            const inp = document.createElement("input");
            inp.type = "text";
            inp.value = d.name;
            inp.maxLength = 60;
            inp.required = true;
            const saveBtn = document.createElement("button");
            saveBtn.type = "submit";
            saveBtn.className = "btn btn-primary btn-sm";
            saveBtn.textContent = s.save;
            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "btn btn-ghost";
            cancelBtn.textContent = s.cancel;
            cancelBtn.addEventListener("click", () => { activeEditId = null; loadDevices(true); });
            inp.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { activeEditId = null; loadDevices(true); } });
            form.addEventListener("submit", async (ev) => {
              ev.preventDefault();
              const next = inp.value.trim();
              if (!next || next === d.name) { activeEditId = null; loadDevices(true); return; }
              saveBtn.disabled = true;
              const r = await fetch("/api/relay/devices/" + encodeURIComponent(d.id), {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: next }),
              });
              if (r.ok) { activeEditId = null; await loadDevices(true); }
              else saveBtn.disabled = false;
            });
            form.append(inp, saveBtn, cancelBtn);
            div.appendChild(form);
            setTimeout(() => inp.focus(), 0);
          }

          if (activeConfirmDeleteId === d.id) {
            const box = document.createElement("div");
            box.className = "dev-inline";
            const msg = document.createElement("span");
            msg.className = "dev-inline-msg";
            msg.textContent = s.confirmRemoveMsg(d.name);
            const confirmBtn = document.createElement("button");
            confirmBtn.type = "button";
            confirmBtn.className = "btn btn-danger-solid";
            confirmBtn.textContent = s.confirmRemove;
            confirmBtn.addEventListener("click", async () => {
              confirmBtn.disabled = true;
              await fetch("/api/relay/devices/" + encodeURIComponent(d.id), { method: "DELETE" });
              activeConfirmDeleteId = null;
              await loadDevices(true);
            });
            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "btn btn-ghost";
            cancelBtn.textContent = s.cancel;
            cancelBtn.addEventListener("click", () => { activeConfirmDeleteId = null; loadDevices(true); });
            box.append(msg, confirmBtn, cancelBtn);
            div.appendChild(box);
          }

          list.appendChild(div);
        }
        knownDeviceIds = nextIds;
      } finally {
        if (manual) $("btnRefresh").disabled = false;
      }
    }

    function applyLang(nextLang) {
      lang = nextLang === "en" ? "en" : "vi";
      const s = t();
      document.documentElement.lang = lang;
      document.title = s.title;
      $("langVi").setAttribute("aria-pressed", String(lang === "vi"));
      $("langEn").setAttribute("aria-pressed", String(lang === "en"));
      $("btnOpenDl").textContent = s.btnOpenDl;
      $("btnTheme").setAttribute("aria-label", s.themeLabel);
      $("btnTheme").setAttribute("title", s.themeLabel);
      $("btnLogout").textContent = s.logout;
      $("heroTitle").textContent = s.heroTitle;
      $("heroLead").textContent = s.heroLead;
      $("iosBannerTitle").textContent = s.iosBannerTitle;
      $("iosBannerDesc").textContent = s.iosBannerDesc;
      $("btnShareToPc").textContent = s.shareToPc;
      $("s1Title").textContent = s.s1Title;
      $("s1Time").textContent = s.s1Time;
      $("s1Body").textContent = s.s1Body;
      $("s2Title").textContent = s.s2Title;
      $("s2Time").textContent = s.s2Time;
      $("s3Title").textContent = s.s3Title;
      $("s3Time").textContent = s.s3Time;
      $("s3WebTitle").textContent = s.s3WebTitle;
      $("s3WebDesc").textContent = s.s3WebDesc;
      $("s3IosTitle").textContent = s.s3IosTitle;
      $("s3IosDesc").textContent = s.s3IosDesc;
      $("arch1Title").textContent = s.arch1Title;
      $("arch1Sub").textContent = s.arch1Sub;
      $("arch2Title").textContent = s.arch2Title;
      $("arch2Sub").textContent = s.arch2Sub;
      $("arch3Title").textContent = s.arch3Title;
      $("arch3Sub").textContent = s.arch3Sub;
      $("authCardHeading").textContent = s.authCardHeading;
      $("tabLogin").textContent = s.tabLogin;
      $("tabReg").textContent = s.tabReg;
      const nameLbl = document.querySelector('label[for="displayName"]');
      if (nameLbl) nameLbl.textContent = s.lblName;
      $("optHint").textContent = s.optHint;
      $("displayName").placeholder = s.phName;
      const emailLbl = document.querySelector('label[for="email"]');
      if (emailLbl) emailLbl.textContent = s.lblEmail;
      $("email").placeholder = s.phEmail;
      const pwLbl = document.querySelector('label[for="password"]');
      if (pwLbl) pwLbl.textContent = s.lblPw;
      $("authSubmitText").textContent = authMode === "register" ? s.submitReg : s.submitLogin;
      $("localOnlyPrompt").textContent = s.localOnlyPrompt;
      $("btnOpenDlInline").textContent = s.btnOpenDlInline;
      $("wizS1").textContent = s.wizS1;
      $("wizS2").textContent = s.wizS2;
      $("wizS3").textContent = s.wizS3;
      $("wizHeading").textContent = s.wizHeading;
      $("btnWizNewKey").textContent = s.newKey;
      $("btnNewKey").textContent = s.newKeyShort;
      $("wizCmdTitle").textContent = s.wizCmdTitle;
      $("wizCmdSub").textContent = s.wizCmdSub;
      $("btnDownloadSetupCmd").textContent = s.downloadSetupCmd;
      $("btnSideSetupCmd").textContent = s.sideSetupCmd;
      $("btnCopyWiz").textContent = s.copyCmd;
      $("btnCopyAuto").textContent = s.copyCmd;
      $("btnCopyPub").textContent = s.copyCmd;
      $("wizWaitText").textContent = s.wizWaitText;
      $("wizManualSum").textContent = s.wizManualSum;
      $("sideManualSum").textContent = s.sideManualSum;
      const wpl = document.querySelector('label[for="wizPairCode"]');
      if (wpl) wpl.textContent = s.pairCodeLbl;
      const spl = document.querySelector('label[for="pairCode"]');
      if (spl) spl.textContent = s.pairCodeLbl;
      $("wizPairSubmit").textContent = s.pairSubmit;
      $("pairSubmit").textContent = s.pairSubmit;
      $("devicesHeading").textContent = s.devicesHeading;
      $("btnRefresh").textContent = s.refresh;
      $("iosCardHeading").textContent = s.iosCardHeading;
      $("iosAutoBadge").textContent = s.iosAutoBadge;
      $("iosCardDesc").textContent = s.iosCardDesc;
      $("linkRawIpa").textContent = s.linkRawIpa;
      $("phoneCardHeading").textContent = s.phoneCardHeading;
      $("phoneCardDesc").textContent = s.phoneCardDesc;
      $("btnSharePortal").textContent = s.shareLink;
      $("addPcHeading").textContent = s.addPcHeading;
      $("dlDialogTitle").textContent = s.dlDialogTitle;
      $("dlDialogSub").textContent = s.dlDialogSub;
      $("dlWinCmdTitle").textContent = s.dlWinCmdTitle;
      $("dlWinCmdSub").textContent = s.dlWinCmdSub;
      $("dlWinCmdBtn").textContent = s.dlWinCmdBtn;
      $("dlBinLabel").textContent = s.dlBinLabel;
      const winSubEl = document.querySelector('[data-i18n-sub="win"]');
      if (winSubEl) winSubEl.textContent = s.dlWinSub;
      const iosSubEl = document.querySelector('[data-i18n-sub="ios"]');
      if (iosSubEl) iosSubEl.textContent = s.dlIosSub;
      $("footLeft").textContent = s.footLeft;
      renderPreviewTerminal();
      renderSetupCmd();
      updatePwHint();
      updateCountdownBadge();
      try { localStorage.setItem("nekohub_portal_lang", lang); } catch {}
    }

    $("langVi").addEventListener("click", () => { applyLang("vi"); if (!$("dashView").classList.contains("hidden")) loadDevices(false); });
    $("langEn").addEventListener("click", () => { applyLang("en"); if (!$("dashView").classList.contains("hidden")) loadDevices(false); });

    function startAutoPoll() {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (document.visibilityState === "visible" && !$("dashView").classList.contains("hidden")) {
          loadDevices(false);
        }
      }, 3000);
    }

    async function boot() {
      const res = await fetch("/api/relay/session");
      const data = res.ok ? await res.json().catch(() => ({ authenticated: false })) : { authenticated: false };
      if (!data.authenticated || !data.user) {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
        $("userBar").classList.add("hidden");
        $("dashView").classList.add("hidden");
        $("authView").classList.remove("hidden");
        return;
      }
      $("userEmail").textContent = data.user.displayName + " (" + data.user.email + ")";
      $("userBar").classList.remove("hidden");
      $("authView").classList.add("hidden");
      $("dashView").classList.remove("hidden");
      await Promise.all([loadDevices(true), mintSetupKey()]);
      startAutoPoll();
    }

    setPubOsMode(pubOsMode);
    setDashOsMode(osMode);
    (() => {
      let savedLang = "";
      try { savedLang = localStorage.getItem("nekohub_portal_lang") || ""; } catch {}
      if (!savedLang) savedLang = (navigator.language || "vi").toLowerCase().startsWith("en") ? "en" : "vi";
      applyLang(savedLang);
    })();
    boot();
  </script>
</body>
</html>`;
}
