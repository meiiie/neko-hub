import {
  DEFAULT_SITE_META,
  SHARED_CHROME_CSS,
  SHARED_FONT_LINKS,
  type SiteMeta,
  formatStarCount,
  renderGitHubStarPill,
  renderMotionChrome,
} from './shared_chrome';

/**
 * Editorial 3-Column Documentation & Technical Playbooks Hub (`/docs`)
 * combining the crisp clarity of `claude.dev` (category tabs, reading time, `[S]`/`Ctrl+K`
 * instant keyboard search, calm technical writing) with our locked Concept 3 Paper Light
 * design system (`docs_page_concept`).
 */
export function renderDocsHtml(
  origin: string,
  scriptNonce = '',
  meta: SiteMeta = DEFAULT_SITE_META
): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');
  const ver = meta.version;
  const sizeKb = meta.setupSizeKb;
  const mobStars = formatStarCount(meta.stars);

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="light" />
  <meta name="theme-color" content="#ffffff" />
  <meta name="description" content="Tài liệu chính thức và hướng dẫn vận hành NekoHub ${ver}: cài đặt, Antigravity, Claude Code, Codex, Zero-Trust Relay và khắc phục sự cố." />
  <title>Tài liệu &amp; Hướng dẫn — NekoHub</title>
  ${SHARED_FONT_LINKS}
  <style>
    ${SHARED_CHROME_CSS}

    :root {
      --docs-header-h: 64px;
      --sidebar-w: 248px;
      --toc-w: 204px;
    }

    /* ── Sticky 64px Docs Header (exact docs_page_concept) ───────────────── */
    .docs-header {
      position: sticky;
      top: 0;
      z-index: 45;
      height: var(--docs-header-h);
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid #efefef;
      view-transition-name: neko-topbar;
      transition: background-color 200ms var(--ease), border-color 200ms var(--ease), box-shadow 240ms var(--ease);
    }
    .docs-progress {
      position: absolute;
      left: 0;
      right: 0;
      bottom: -1px;
      height: 2px;
      background: #141418;
      transform-origin: 0 50%;
      transform: scaleX(0);
      pointer-events: none;
    }
    @supports (animation-timeline: scroll()) {
      @media (prefers-reduced-motion: no-preference) {
        .docs-progress {
          animation: docsReadProgress linear both;
          animation-timeline: scroll(root block);
        }
        @keyframes docsReadProgress {
          from { transform: scaleX(0); }
          to { transform: scaleX(1); }
        }
      }
    }
    .docs-mob-pills {
      display: none;
      gap: 7px;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 10px 16px;
      background: #fafafb;
      border-bottom: 1px solid #efefef;
      -webkit-overflow-scrolling: touch;
    }
    .docs-mob-pills::-webkit-scrollbar { display: none; }
    .docs-mob-pill {
      flex-shrink: 0;
      height: 32px;
      padding: 0 13px;
      border-radius: 999px;
      border: 1px solid #e4e6ec;
      background: #ffffff;
      color: #4b4d5a;
      font-size: 12.5px;
      font-weight: 550;
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      transition: background-color 140ms var(--ease), color 140ms var(--ease), border-color 140ms var(--ease);
    }
    .docs-mob-pill.active {
      background: #141418;
      border-color: #141418;
      color: #ffffff;
    }
    @media (prefers-reduced-motion: no-preference) {
      .doc-section.target-pulse {
        animation: targetPulse 950ms var(--ease-power);
      }
      @keyframes targetPulse {
        0% { background-color: rgba(37, 99, 235, 0.08); border-radius: 10px; }
        100% { background-color: transparent; }
      }
    }
    .docs-header-inner {
      height: 100%;
      max-width: 1440px;
      margin-inline: auto;
      padding-inline: clamp(16px, 2.5vw, 28px);
      display: grid;
      grid-template-columns: 1fr minmax(200px, 380px) 1fr;
      align-items: center;
      gap: 16px;
    }
    .docs-brand-row {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      justify-self: start;
    }
    .docs-badge {
      padding: 2px 9px;
      border-radius: 999px;
      border: 1px solid #e5e6ec;
      background: #f8f8fa;
      font-size: 12px;
      font-weight: 550;
      color: #4b4d5a;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .search-trigger {
      justify-self: center;
      width: 100%;
      height: 36px;
      padding: 0 10px 0 12px;
      border-radius: 9px;
      border: 1px solid #e4e6ec;
      background: #f8f8fa;
      color: #7c7e8c;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 13px;
      transition: border-color 140ms var(--ease), background-color 140ms var(--ease);
    }
    .search-trigger:hover {
      border-color: #cfd2dc;
      background: #f3f4f7;
      color: #3f3f46;
    }
    .search-trigger-l {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .kbd-chip {
      padding: 2px 6px;
      border-radius: 5px;
      border: 1px solid #dfe1e8;
      background: #ffffff;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11px;
      font-weight: 500;
      color: #6b6d7a;
      flex-shrink: 0;
    }

    .docs-header-right {
      justify-self: end;
      display: inline-flex;
      align-items: center;
      gap: 14px;
      font-size: 13.5px;
      font-weight: 500;
      color: #4b4d58;
      white-space: nowrap;
    }
    .docs-header-right a { white-space: nowrap; }
    .docs-header-right a:not(.btn):hover { color: #111114; }
    .docs-mob-nav-btn { display: none; }

    /* ── 3-Column Documentation Shell ────────────────────────────────────── */
    .docs-shell {
      max-width: 1440px;
      margin-inline: auto;
      display: grid;
      grid-template-columns: var(--sidebar-w) minmax(0, 1fr) var(--toc-w);
      min-height: calc(100dvh - var(--docs-header-h));
    }

    /* Left Sticky Sidebar */
    .docs-sidebar {
      position: sticky;
      top: var(--docs-header-h);
      height: calc(100dvh - var(--docs-header-h));
      overflow-y: auto;
      background: #fafafb;
      border-right: 1px solid #efefef;
      padding: 24px 14px 36px;
    }
    .side-group { margin-bottom: 22px; }
    .side-group-title {
      padding: 0 10px 7px;
      font-size: 11px;
      font-weight: 650;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #8a8c99;
    }
    .side-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 2px;
    }
    .side-link {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding: 7px 10px;
      border-radius: 7px;
      border: 0;
      background: transparent;
      text-align: left;
      font-size: 13.5px;
      font-weight: 500;
      color: #4b4d5a;
      transition: background-color 110ms var(--ease), color 110ms var(--ease);
    }
    .side-link:hover {
      background: #f0f1f5;
      color: #111114;
    }
    .side-link[aria-current="page"] {
      background: #eceef3;
      color: #111114;
      font-weight: 650;
    }

    /* Center Editorial Reading Pane */
    .docs-content {
      padding: clamp(28px, 4vw, 48px) clamp(18px, 5vw, 64px) 72px;
      max-width: 820px;
      width: 100%;
      min-width: 0;
      margin-inline: auto;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      margin: 14px 0 18px;
    }
    .table-wrap .doc-table { margin: 0; min-width: 480px; }
    .doc-section {
      padding-bottom: 44px;
      margin-bottom: 44px;
      border-bottom: 1px solid #f0f1f4;
      scroll-margin-top: calc(var(--docs-header-h) + 24px);
    }
    .doc-section:last-of-type { border-bottom: 0; margin-bottom: 12px; }

    .breadcrumb {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      color: #7c7e8c;
      margin-bottom: 10px;
    }
    .docs-content h1 {
      margin: 0;
      font-size: clamp(1.9rem, 3.2vw, 2.5rem);
      font-weight: 700;
      letter-spacing: -0.04em;
      line-height: 1.12;
      color: #111114;
    }
    .docs-lead {
      margin: 12px 0 0;
      font-size: 15.5px;
      color: #5c5e6b;
      line-height: 1.62;
    }
    .docs-content h2 {
      margin: 0 0 12px;
      font-size: 21px;
      font-weight: 700;
      letter-spacing: -0.028em;
      color: #111114;
      scroll-margin-top: calc(var(--docs-header-h) + 22px);
    }
    .docs-content h3 {
      margin: 22px 0 8px;
      font-size: 15.5px;
      font-weight: 650;
      letter-spacing: -0.018em;
      color: #18181b;
    }
    .docs-content p {
      margin: 0 0 14px;
      font-size: 14.5px;
      color: #3f404c;
      line-height: 1.68;
    }
    .docs-content ul, .docs-content ol {
      margin: 0 0 16px;
      padding-left: 20px;
      font-size: 14.5px;
      color: #3f404c;
      line-height: 1.7;
    }
    .docs-content li { margin-bottom: 5px; }
    .inline-code {
      padding: 1.5px 6px;
      border-radius: 5px;
      background: #f3f4f7;
      border: 1px solid #e8eaef;
      font-size: 12.5px;
      color: #18181b;
    }

    /* Quick-start 3-Card Row (exact docs_page_concept) */
    .qs-grid {
      margin: 26px 0 34px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .qs-card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 16px 16px 18px;
      border-radius: 11px;
      background: #f9f9fb;
      border: 1px solid #e9eaee;
      transition: border-color 140ms var(--ease), background-color 140ms var(--ease);
    }
    .qs-card:hover {
      border-color: #cfd2dc;
      background: #f4f5f8;
    }
    .qs-icon {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: #ffffff;
      border: 1px solid #e5e6ec;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: #27272a;
    }
    .qs-card strong { font-size: 14px; font-weight: 650; color: #111114; letter-spacing: -0.015em; }
    .qs-card span { font-size: 12.5px; color: #6e707c; }

    /* OS Tabs + Code Card */
    .os-tabs {
      display: flex;
      align-items: center;
      gap: 20px;
      border-bottom: 1px solid #eceef2;
      margin: 14px 0 12px;
    }
    .os-tab {
      padding: 8px 2px;
      border: 0;
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;
      background: transparent;
      font-size: 13.5px;
      font-weight: 550;
      color: #7c7e8c;
      transition: color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .os-tab:hover { color: #111114; }
    .os-tab[aria-selected="true"] {
      color: #111114;
      border-bottom-color: #111114;
      font-weight: 650;
    }
    .os-pane { display: none; }
    .os-pane.active { display: block; }

    .code-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 13px 14px 13px 16px;
      border-radius: 10px;
      border: 1px solid #e5e6ec;
      background: #f8f8fa;
      font-size: 13px;
      color: #18181b;
      overflow-x: auto;
      margin: 12px 0 16px;
    }
    .code-card code { white-space: pre; }
    .code-copy {
      flex-shrink: 0;
      height: 30px;
      padding: 0 11px;
      border-radius: 7px;
      border: 1px solid #dfe1e8;
      background: #ffffff;
      color: #27272a;
      font-size: 12px;
      font-weight: 550;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .code-copy:hover { background: #f2f3f6; border-color: #cfd2dc; }

    /* Warm editorial tip callout (exact docs_page_concept) */
    .callout {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 13px 16px;
      border-radius: 10px;
      background: var(--warm-tip-bg);
      border: 1px solid var(--warm-tip-border);
      font-size: 13.5px;
      color: #3f3b32;
      margin: 14px 0 18px;
      line-height: 1.55;
    }
    .callout svg { flex-shrink: 0; margin-top: 2px; color: #8c6d3f; }

    /* Harness matrix table */
    .doc-table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0 20px;
      font-size: 13.5px;
    }
    .doc-table th, .doc-table td {
      padding: 10px 12px;
      border-bottom: 1px solid #eceef2;
      text-align: left;
    }
    .doc-table th {
      font-size: 12px;
      font-weight: 650;
      color: #7c7e8c;
      background: #fafafb;
    }
    .status-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--ok-soft);
      color: #059669;
      font-size: 11.5px;
      font-weight: 600;
    }

    /* claude.dev-inspired Technical Playbooks & Engineering Articles Index */
    .blog-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 12px;
      border-bottom: 1px solid #eceef2;
      margin: 16px 0 12px;
    }
    .blog-cats {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .blog-cat {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11.5px;
      font-weight: 500;
      color: #7c7e8c;
      transition: background-color 110ms var(--ease), color 110ms var(--ease);
    }
    .blog-cat:hover { color: #111114; background: #f3f4f7; }
    .blog-cat[aria-pressed="true"] {
      background: #141418;
      color: #ffffff;
    }
    .playbook-list {
      display: grid;
      gap: 0;
    }
    .playbook-row {
      display: grid;
      grid-template-columns: 96px minmax(0, 1fr) auto;
      align-items: baseline;
      gap: 14px;
      padding: 13px 10px;
      border-bottom: 1px solid #f0f1f4;
      border-radius: 7px;
      transition: background-color 110ms var(--ease);
    }
    .playbook-row:hover { background: #f9f9fb; }
    .pb-cat {
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11px;
      font-weight: 500;
      color: #828492;
      text-transform: uppercase;
    }
    .pb-title {
      font-size: 14px;
      font-weight: 600;
      color: #111114;
      letter-spacing: -0.015em;
    }
    .pb-sub {
      display: block;
      margin-top: 2px;
      font-size: 12.5px;
      font-weight: 400;
      color: #6e707c;
    }
    .pb-time {
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11.5px;
      color: #8b8d9a;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    /* Right Sticky On-This-Page TOC */
    .docs-toc {
      position: sticky;
      top: var(--docs-header-h);
      height: calc(100dvh - var(--docs-header-h));
      overflow-y: auto;
      padding: 28px 18px 36px;
    }
    .toc-title {
      font-size: 12px;
      font-weight: 650;
      color: #18181b;
      margin: 0 0 12px;
    }
    .toc-list {
      list-style: none;
      margin: 0;
      padding: 0;
      border-left: 1px solid #eceef2;
    }
    .toc-list a {
      display: block;
      padding: 5px 0 5px 14px;
      margin-left: -1px;
      border-left: 2px solid transparent;
      font-size: 12.5px;
      color: #7c7e8c;
      transition: color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .toc-list a:hover { color: #111114; }
    .toc-list a.active {
      color: #111114;
      font-weight: 600;
      border-left-color: #111114;
    }

    /* Native <dialog> Ctrl+K Command Search */
    dialog.search-modal {
      width: min(560px, calc(100vw - 28px));
      padding: 0;
      border: 1px solid #e2e4ec;
      border-radius: 14px;
      background: #ffffff;
      box-shadow: 0 28px 70px -16px rgba(17, 24, 39, 0.28);
      overflow: hidden;
      margin-top: min(11vh, 96px);
      opacity: 0;
      transition-property: opacity, transform, display, overlay;
      transition-duration: 200ms;
      transition-timing-function: var(--ease-power);
      transition-behavior: allow-discrete;
    }
    @media (prefers-reduced-motion: no-preference) {
      dialog.search-modal { transform: translateY(-10px) scale(0.975); }
    }
    dialog.search-modal[open] {
      opacity: 1;
      @starting-style { opacity: 0; }
    }
    @media (prefers-reduced-motion: no-preference) {
      dialog.search-modal[open] {
        transform: translateY(0) scale(1);
        @starting-style { transform: translateY(-10px) scale(0.975); }
      }
    }
    dialog.search-modal::backdrop {
      background: rgba(15, 16, 20, 0);
      backdrop-filter: blur(0px);
      transition-property: background-color, backdrop-filter, display, overlay;
      transition-duration: 200ms;
      transition-timing-function: var(--ease-power);
      transition-behavior: allow-discrete;
    }
    dialog.search-modal[open]::backdrop {
      background: rgba(15, 16, 20, 0.42);
      backdrop-filter: blur(2px);
      @starting-style { background: rgba(15, 16, 20, 0); backdrop-filter: blur(0px); }
    }
    @media (prefers-reduced-motion: reduce) {
      dialog.search-modal, dialog.search-modal::backdrop { transition-duration: 80ms; }
    }
    .sm-head {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 13px 16px;
      border-bottom: 1px solid #eceef2;
      transition: border-color 140ms var(--ease);
    }
    .sm-head:focus-within { border-bottom-color: #141418; }
    .sm-input {
      flex: 1;
      border: 0;
      outline: none;
      font-size: 14.5px;
      font-family: inherit;
      color: #111114;
      background: transparent;
    }
    .sm-input:focus-visible { outline: none; }
    .sm-results {
      max-height: 340px;
      overflow-y: auto;
      padding: 8px;
      display: grid;
      gap: 3px;
    }
    .sm-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 8px;
      text-align: left;
      border: 0;
      background: transparent;
      width: 100%;
    }
    .sm-item:hover, .sm-item:focus-visible, .sm-item.is-active { background: #f2f4f8; }
    .sm-item strong { display: block; font-size: 13.5px; color: #111114; }
    .sm-item span { font-size: 12px; color: #70727e; }
    .sm-empty { padding: 24px 12px; text-align: center; font-size: 13px; color: #7c7e8c; }

    .docs-foot-note {
      margin-top: 16px;
      padding-top: 20px;
      border-top: 1px solid #efefef;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 12.5px;
      color: #828492;
    }

    @media (max-width: 1120px) {
      :root { --sidebar-w: 224px; }
      .docs-header-inner { grid-template-columns: auto minmax(180px, 320px) auto; justify-content: space-between; }
      .docs-header-right .gh-star-pill { display: none; }
      .docs-shell { grid-template-columns: var(--sidebar-w) minmax(0, 1fr); }
      .docs-toc { display: none; }
    }
    @media (max-width: 820px) {
      .docs-header-inner {
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 10px;
      }
      .docs-badge, .kbd-chip, .docs-header-right > a, .docs-header-right > .nav-dot { display: none; }
      .docs-header-right .mobile-menu-btn { display: inline-flex; }
      .docs-mob-pills { display: flex; }
      .docs-shell { grid-template-columns: minmax(0, 1fr); }
      .docs-sidebar { display: none; }
      .qs-grid { grid-template-columns: 1fr; }
      .playbook-row { grid-template-columns: 1fr; gap: 4px; }
    }
    @media (max-width: 400px) {
      .docs-content { padding: 22px 15px 56px; }
      .code-card { padding: 10px 10px 10px 12px; font-size: 12px; }
    }
  </style>
</head>
<body>
  <header class="docs-header">
    <div class="docs-header-inner">
      <div class="docs-brand-row">
        <a class="brand" href="/">
          <img src="/neko-peek.png" width="30" height="30" alt="" />
          <span>NekoHub</span>
        </a>
        <span class="docs-badge">Tài liệu</span>
      </div>

      <button type="button" class="search-trigger" id="openSearchBtn" aria-label="Tìm kiếm tài liệu (Ctrl+K)">
        <span class="search-trigger-l">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <span>Tìm kiếm tài liệu...</span>
        </span>
        <span class="kbd-chip">Ctrl K</span>
      </button>

      <div class="docs-header-right">
        <a href="/">Trang chủ</a>
        <span class="nav-dot" aria-hidden="true">·</span>
        <a href="/download">Tải xuống</a>
        ${renderGitHubStarPill(meta)}
        <a class="btn btn-primary btn-header" href="/app">Mở cổng Cloud</a>
        <button type="button" class="mobile-menu-btn" popovertarget="docs-mobile-nav" aria-label="Mở menu tài liệu">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16"></path>
          </svg>
        </button>
      </div>
    </div>
    <nav id="docs-mobile-nav" popover="auto" aria-label="Điều hướng tài liệu di động" style="margin:0;inset:64px 16px auto 16px;width:auto;padding:12px;border-radius:14px;border:1px solid #e7e8ec;background:#fff;box-shadow:0 24px 50px -14px rgba(17,24,39,.18);">
      <ul style="list-style:none;margin:0;padding:0;display:grid;gap:4px;">
        <li><a href="/" style="display:flex;padding:9px 12px;border-radius:8px;font-size:14px;font-weight:500;">Trang chủ</a></li>
        <li><a href="/download" style="display:flex;padding:9px 12px;border-radius:8px;font-size:14px;font-weight:500;">Tải xuống (${ver})</a></li>
        <li><a href="#install" style="display:flex;padding:9px 12px;border-radius:8px;font-size:14px;font-weight:500;">Cài đặt nhanh</a></li>
        <li><a href="#harnesses" style="display:flex;padding:9px 12px;border-radius:8px;font-size:14px;font-weight:500;">AI Harnesses</a></li>
        <li><a href="#blog" style="display:flex;padding:9px 12px;border-radius:8px;font-size:14px;font-weight:500;">Playbooks &amp; Blog</a></li>
        <li><a href="${meta.repoUrl}" target="_blank" rel="noopener" style="display:flex;padding:9px 12px;border-radius:8px;font-size:14px;font-weight:500;">★ GitHub (${mobStars ? `${mobStars} sao` : 'meiiie/neko-hub'})</a></li>
        <li style="margin-top:6px;"><a class="btn btn-primary" href="/app" style="width:100%;height:38px;">Mở cổng Cloud</a></li>
      </ul>
    </nav>
    <div class="docs-progress" id="docsProgress" aria-hidden="true"></div>
  </header>

  <nav class="docs-mob-pills" aria-label="Chuyển nhanh mục tài liệu">
    <a class="docs-mob-pill active" href="#overview">Tổng quan</a>
    <a class="docs-mob-pill" href="#install">Cài đặt</a>
    <a class="docs-mob-pill" href="#iphone">iPhone</a>
    <a class="docs-mob-pill" href="#harnesses">Harnesses</a>
    <a class="docs-mob-pill" href="#security">Zero-Trust</a>
    <a class="docs-mob-pill" href="#troubleshooting">Sự cố</a>
    <a class="docs-mob-pill" href="#blog">Playbooks</a>
  </nav>

  <div class="docs-shell">
    <!-- Left Sticky Navigation Tree -->
    <aside class="docs-sidebar" aria-label="Mục lục tài liệu">
      <div class="side-group">
        <div class="side-group-title">Bắt đầu</div>
        <ul class="side-list">
          <li><a class="side-link" href="#overview" aria-current="page">Tổng quan</a></li>
          <li><a class="side-link" href="#install">Cài đặt nhanh</a></li>
          <li><a class="side-link" href="#iphone">Ghép nối iPhone</a></li>
        </ul>
      </div>

      <div class="side-group">
        <div class="side-group-title">AI Harnesses</div>
        <ul class="side-list">
          <li><a class="side-link" href="#harnesses">Antigravity (agy)</a></li>
          <li><a class="side-link" href="#claude-codex">Claude Code &amp; Codex</a></li>
        </ul>
      </div>

      <div class="side-group">
        <div class="side-group-title">Kiến trúc &amp; Bảo mật</div>
        <ul class="side-list">
          <li><a class="side-link" href="#security">Zero-Trust Relay</a></li>
          <li><a class="side-link" href="#permissions">Chế độ duyệt lệnh</a></li>
        </ul>
      </div>

      <div class="side-group">
        <div class="side-group-title">Khắc phục sự cố</div>
        <ul class="side-list">
          <li><a class="side-link" href="#troubleshooting">Lỗi tải mô hình &amp; Dịch vụ nền</a></li>
          <li><a class="side-link" href="#blog">Playbooks &amp; Kỹ thuật</a></li>
        </ul>
      </div>
    </aside>

    <!-- Center Editorial Reading Pane -->
    <main class="docs-content">
      <section class="doc-section" id="overview">
        <div class="breadcrumb">Bắt đầu <span>›</span> Tổng quan</div>
        <h1>Bắt đầu với NekoHub</h1>
        <p class="docs-lead">
          Kết nối trực tiếp iPhone của bạn với các AI coding agent chạy cục bộ trên PC qua đường truyền Zero-Trust mã hóa và kiểm soát duyệt lệnh an toàn.
        </p>

        <div class="qs-grid">
          <a class="qs-card" href="#install">
            <span class="qs-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
            </span>
            <strong>Cài trên Windows (15 giây)</strong>
            <span>Tải NekoHubSetup.exe cài ẩn →</span>
          </a>
          <a class="qs-card" href="#iphone">
            <span class="qs-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
            </span>
            <strong>Ghép nối iPhone</strong>
            <span>Quét mã QR hoặc cài .ipa qua USB →</span>
          </a>
          <a class="qs-card" href="#harnesses">
            <span class="qs-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            </span>
            <strong>Kết nối Antigravity</strong>
            <span>Đồng bộ phiên &amp; 20 mô hình live →</span>
          </a>
        </div>
      </section>

      <section class="doc-section" id="install">
        <h2>Cài đặt nhanh</h2>
        <p>
          Chọn hệ điều hành trên máy tính của bạn. Trình cài đặt tự động tải nhị phân mới nhất (${ver}), đăng ký dịch vụ chạy nền khi khởi động máy và mở sẵn bảng điều khiển tại <code class="inline-code">http://127.0.0.1:7420</code>.
        </p>

        <div class="os-tabs" role="tablist" aria-label="Hệ điều hành cài đặt">
          <button type="button" class="os-tab" role="tab" data-tab="win" aria-selected="true">Windows</button>
          <button type="button" class="os-tab" role="tab" data-tab="mac" aria-selected="false">macOS</button>
          <button type="button" class="os-tab" role="tab" data-tab="lin" aria-selected="false">Linux</button>
        </div>

        <div class="os-pane active" data-pane="win">
          <div class="code-card">
            <code id="doc-cmd-win">&gt; irm ${safeOrigin}/install.ps1 | iex</code>
            <button type="button" class="code-copy" data-copy="doc-cmd-win">Sao chép</button>
          </div>
          <div class="callout">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>
            <div><strong>Mẹo:</strong> Khuyên dùng <a href="/dl/setup" style="text-decoration:underline;font-weight:600;">NekoHubSetup.exe</a> (${sizeKb} KB) để cài ẩn 1 chạm không cần mở PowerShell.</div>
          </div>
        </div>

        <div class="os-pane" data-pane="mac">
          <div class="code-card">
            <code id="doc-cmd-mac">$ curl -fsSL ${safeOrigin}/install.sh | sh</code>
            <button type="button" class="code-copy" data-copy="doc-cmd-mac">Sao chép</button>
          </div>
          <p>Hỗ trợ Apple Silicon (M1–M4), tự đăng ký LaunchAgent <code class="inline-code">online.holilihu.nekohub.plist</code>.</p>
        </div>

        <div class="os-pane" data-pane="lin">
          <div class="code-card">
            <code id="doc-cmd-lin">$ curl -fsSL ${safeOrigin}/install.sh | sh</code>
            <button type="button" class="code-copy" data-copy="doc-cmd-lin">Sao chép</button>
          </div>
          <p>Tự cấu hình <code class="inline-code">nekohub.service</code> trong <code class="inline-code">~/.config/systemd/user</code> với chế độ <code class="inline-code">Restart=always</code>.</p>
        </div>
      </section>

      <section class="doc-section" id="iphone">
        <h2>Ghép nối iPhone</h2>
        <p>Bạn có 2 cách điều khiển máy tính từ iPhone — đều đồng bộ thời gian thực qua mạng 4G/5G hoặc Wi-Fi nội bộ:</p>
        <ol>
          <li><strong>Zero-Trust Cloud (Khuyên dùng)</strong>: Đăng nhập tại <a href="/app" style="text-decoration:underline;font-weight:600;">${safeOrigin}/app</a> trên Safari iPhone, nhấn nút <em>Chia sẻ → Thêm vào Màn hình chính</em> để dùng toàn màn hình như app gốc.</li>
          <li><strong>Cài ứng dụng iOS gốc (.ipa) qua USB</strong>: Cắm iPhone vào PC, mở <strong>Cài đặt → Cài App iPhone</strong> ngay trong giao diện NekoHub trên máy tính để ký và cài đặt 1 chạm không cần Xcode.</li>
        </ol>
      </section>

      <section class="doc-section" id="harnesses">
        <h2>Kết nối AI Harnesses</h2>
        <p>NekoHub tự phát hiện toàn bộ AI coding agent đã cài sẵn trên máy tính và hợp nhất vào chung một không gian hội thoại:</p>
        <div class="table-wrap"><table class="doc-table">
          <thead>
            <tr>
              <th>Harness</th>
              <th>Nhị phân cục bộ</th>
              <th>Đồng bộ trực tiếp</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Antigravity</strong></td>
              <td><code class="inline-code">agy.exe</code> (ACP + Vault)</td>
              <td><span class="status-chip">2 chiều + 20 mô hình</span></td>
            </tr>
            <tr>
              <td><strong>Claude Code</strong></td>
              <td><code class="inline-code">claude.exe</code></td>
              <td><span class="status-chip">Stream JSON + Duyệt lệnh</span></td>
            </tr>
            <tr>
              <td><strong>Codex</strong></td>
              <td><code class="inline-code">codex</code></td>
              <td><span class="status-chip">App-server + Diff</span></td>
            </tr>
            <tr>
              <td><strong>OpenCode &amp; Neko Core</strong></td>
              <td><code class="inline-code">opencode</code> / <code class="inline-code">neko</code></td>
              <td><span class="status-chip">Tự động nhận diện</span></td>
            </tr>
          </tbody>
        </table></div>
      </section>

      <section class="doc-section" id="claude-codex">
        <h2>Cài Antigravity CLI (<code class="inline-code">agy</code>) &amp; Claude Code</h2>
        <p>Nếu NekoHub báo chế độ chỉ đọc (<em>Vault read-only</em>) hoặc không hiện danh sách mô hình Antigravity, cài chính thức <code class="inline-code">agy</code> CLI bằng 1 dòng PowerShell rồi khởi động lại NekoHub:</p>
        <div class="code-card">
          <code id="doc-cmd-agy">&gt; irm https://antigravity.google/cli/install.ps1 | iex</code>
          <button type="button" class="code-copy" data-copy="doc-cmd-agy">Sao chép</button>
        </div>
      </section>

      <section class="doc-section" id="security">
        <h2>Kiến trúc Zero-Trust Relay</h2>
        <p>
          Toàn bộ mã nguồn, tệp dự án, khóa API và phiên đăng nhập AI của bạn <strong>không bao giờ rời khỏi ổ đĩa máy tính</strong>. Khi bật chế độ Cloud Relay (<code class="inline-code">nekohub login</code>), máy tính mở một kết nối WebSocket đi ra tới Cloudflare Durable Object được xác thực bằng token riêng của thiết bị — không cần mở port router hay lộ IP nhà riêng.
        </p>
      </section>

      <section class="doc-section" id="permissions">
        <h2>Chế độ duyệt lệnh (Ask &amp; Turbo)</h2>
        <ul>
          <li><strong>Hỏi trước khi chạy (Ask)</strong>: Mọi lệnh shell nhạy cảm hoặc thay đổi tệp quan trọng đều đẩy thẻ duyệt trực tiếp về iPhone kèm nút <em>Cho phép / Từ chối</em>.</li>
          <li><strong>Toàn quyền (Turbo)</strong>: Tự động duyệt các thao tác phát triển chuẩn trong workspace hiện tại, vẫn giữ nút <em>Dừng</em> tức thì từ điện thoại.</li>
        </ul>
      </section>

      <section class="doc-section" id="troubleshooting">
        <h2>Khắc phục sự cố thường gặp</h2>
        <h3>1. Ô chọn mô hình đứng mãi ở "Đang tải mô hình..."</h3>
        <p>Kiểm tra <code class="inline-code">agy --version</code> trong Terminal. Nếu thiếu <code class="inline-code">agy.exe</code>, chạy lệnh cài Antigravity CLI ở mục trên rồi khởi động lại tác vụ <code class="inline-code">NekoHub-Server</code>.</p>
        <h3>2. Điện thoại báo mất kết nối sau khi ngủ máy</h3>
        <p>Từ bản ${ver}, tác vụ nền <code class="inline-code">NekoHub-Server</code> trên Windows được cấu hình tự động khởi động lại (<code class="inline-code">RestartCount = 999</code>) và không dừng khi chuyển sang dùng pin.</p>
      </section>

      <!-- claude.dev-inspired Technical Playbooks & Engineering Articles Index -->
      <section class="doc-section" id="blog">
        <h2>Playbooks &amp; Bài viết kỹ thuật</h2>
        <p>Tổng hợp ghi chú kỹ thuật, kiến trúc đồng bộ và kinh nghiệm vận hành đa agent từ đội ngũ Neko Core.</p>

        <div class="blog-bar">
          <div class="blog-cats" role="group" aria-label="Lọc theo chủ đề">
            <button type="button" class="blog-cat" data-cat="all" aria-pressed="true">TẤT CẢ</button>
            <button type="button" class="blog-cat" data-cat="setup" aria-pressed="false">CÀI ĐẶT</button>
            <button type="button" class="blog-cat" data-cat="harness" aria-pressed="false">HARNESS</button>
            <button type="button" class="blog-cat" data-cat="architecture" aria-pressed="false">KIẾN TRÚC</button>
          </div>
          <span style="font-size:12px;color:#8a8c99;font-family:'JetBrains Mono',monospace;">Nhấn [Ctrl+K] để tìm nhanh</span>
        </div>

        <div class="playbook-list" id="playbookList">
          <a class="playbook-row" href="#install" data-cat="setup">
            <span class="pb-cat">CÀI ĐẶT</span>
            <span class="pb-title">Thiết kế trình cài ẩn 1 chạm GDI+ không checkbox (333 KB)<span class="pb-sub">Cách NekoHubSetup.exe tải, tráo nhị phân nguyên tử và mở sẵn trình duyệt trong 15 giây.</span></span>
            <span class="pb-time">4 phút</span>
          </a>
          <a class="playbook-row" href="#harnesses" data-cat="harness">
            <span class="pb-cat">HARNESS</span>
            <span class="pb-title">Đồng bộ đa bước ACP ↔ Vault JSONL không lặp phản hồi<span class="pb-sub">Cơ chế đối chiếu đa mảnh live_item_covered_by_disk và hội tụ ETag khi hoàn tất lượt.</span></span>
            <span class="pb-time">7 phút</span>
          </a>
          <a class="playbook-row" href="#security" data-cat="architecture">
            <span class="pb-cat">KIẾN TRÚC</span>
            <span class="pb-title">Kiến trúc Zero-Trust Relay trên Cloudflare Durable Objects<span class="pb-sub">Định tuyến HTTP + WebSocket hai chiều qua kết nối outbound mà không mở port LAN.</span></span>
            <span class="pb-time">6 phút</span>
          </a>
          <a class="playbook-row" href="#troubleshooting" data-cat="setup">
            <span class="pb-cat">CÀI ĐẶT</span>
            <span class="pb-title">Giữ dịch vụ nền Windows &amp; Cloudflare Tunnel bền bỉ 24/7<span class="pb-sub">Cấu hình Task Scheduler tự phục hồi và tự phát hiện mất kết nối trên mạng di động.</span></span>
            <span class="pb-time">5 phút</span>
          </a>
        </div>
      </section>

      <div class="docs-foot-note">
        <span>made by Neko Core · NekoHub ${ver}</span>
        <span style="display:inline-flex;align-items:center;gap:10px;">
          <a href="${meta.repoUrl}" target="_blank" rel="noopener" style="text-decoration:underline;">GitHub${mobStars ? ` ★ ${mobStars}` : ''}</a> ·
          <a href="/download" style="text-decoration:underline;">Tải xuống</a> ·
          <a href="/app" style="text-decoration:underline;">Cổng Cloud</a>
        </span>
      </div>
    </main>

    <!-- Right Sticky On-This-Page TOC -->
    <aside class="docs-toc" aria-label="Trên trang này">
      <div class="toc-title">Trên trang này</div>
      <ul class="toc-list" id="tocList">
        <li><a href="#overview" class="active">Tổng quan</a></li>
        <li><a href="#install">Cài đặt nhanh</a></li>
        <li><a href="#iphone">Ghép nối iPhone</a></li>
        <li><a href="#harnesses">AI Harnesses</a></li>
        <li><a href="#claude-codex">Cài agy &amp; Claude</a></li>
        <li><a href="#security">Kiến trúc Zero-Trust</a></li>
        <li><a href="#permissions">Chế độ duyệt lệnh</a></li>
        <li><a href="#troubleshooting">Khắc phục sự cố</a></li>
        <li><a href="#blog">Playbooks &amp; Bài viết</a></li>
      </ul>
    </aside>
  </div>

  <!-- Native <dialog> Command Search (Ctrl+K) -->
  <dialog class="search-modal" id="searchDialog" aria-label="Tìm kiếm tài liệu">
    <div class="sm-head">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7c7e8c" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input type="search" class="sm-input" id="searchInput" placeholder="Gõ từ khóa (ví dụ: agy, iPhone, cài đặt, Zero-Trust)..." autocomplete="off" />
      <span class="kbd-chip">Esc</span>
    </div>
    <div class="sm-results" id="searchResults"></div>
  </dialog>

  <script nonce="${safeNonce}">
    (function () {
      // OS tabs
      document.querySelectorAll('.os-tab').forEach(function (tab) {
        tab.addEventListener('click', function () {
          var target = tab.getAttribute('data-tab');
          document.querySelectorAll('.os-tab').forEach(function (t) {
            t.setAttribute('aria-selected', String(t === tab));
          });
          document.querySelectorAll('.os-pane').forEach(function (p) {
            p.classList.toggle('active', p.getAttribute('data-pane') === target);
          });
        });
      });

      // Copy buttons
      document.querySelectorAll('.code-copy').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-copy');
          var el = id ? document.getElementById(id) : null;
          if (!el) return;
          var clean = (el.textContent || '').replace(/^[>$]\\s*/, '');
          navigator.clipboard.writeText(clean).then(function () {
            var prev = btn.textContent;
            btn.textContent = 'Đã chép ✓';
            if (window.__nekoToast) window.__nekoToast('Đã sao chép lệnh ✓');
            setTimeout(function () { btn.textContent = prev; }, 1400);
          }).catch(function () {});
        });
      });

      // Playbook category filter (claude.dev style)
      document.querySelectorAll('.blog-cat').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var cat = btn.getAttribute('data-cat') || 'all';
          document.querySelectorAll('.blog-cat').forEach(function (b) {
            b.setAttribute('aria-pressed', String(b === btn));
          });
          document.querySelectorAll('.playbook-row').forEach(function (row) {
            var show = cat === 'all' || row.getAttribute('data-cat') === cat;
            row.style.display = show ? '' : 'none';
          });
        });
      });

      // Scroll-spy for TOC + Left Sidebar + Mobile Quick-Jump Pills
      var sections = Array.from(document.querySelectorAll('.doc-section[id]'));
      var tocLinks = Array.from(document.querySelectorAll('#tocList a'));
      var sideLinks = Array.from(document.querySelectorAll('.side-link'));
      var mobPills = Array.from(document.querySelectorAll('.docs-mob-pill'));
      if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            var id = '#' + entry.target.id;
            tocLinks.forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === id); });
            mobPills.forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === id); });
            sideLinks.forEach(function (a) {
              if (a.getAttribute('href') === id) a.setAttribute('aria-current', 'page');
              else a.removeAttribute('aria-current');
            });
          });
        }, { rootMargin: '-18% 0px -68% 0px' });
        sections.forEach(function (s) { io.observe(s); });
      }

      // Reading progress fallback when CSS animation-timeline: scroll() is unsupported
      var progEl = document.getElementById('docsProgress');
      var hasScrollTimeline = window.CSS && CSS.supports && CSS.supports('animation-timeline', 'scroll()');
      if (progEl && !hasScrollTimeline) {
        var pTick = false;
        window.addEventListener('scroll', function () {
          if (pTick) return;
          pTick = true;
          requestAnimationFrame(function () {
            pTick = false;
            var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
            progEl.style.transform = 'scaleX(' + Math.min(1, Math.max(0, (window.scrollY || 0) / max)).toFixed(4) + ')';
          });
        }, { passive: true });
      }

      function jumpAndPulse(href) {
        if (!href) return;
        location.hash = href;
        var el = document.querySelector(href);
        if (el) {
          el.classList.remove('target-pulse');
          void el.offsetWidth;
          el.classList.add('target-pulse');
        }
      }

      // Instant Ctrl+K / S search modal
      var INDEX = [
        { href: '#overview', title: 'Tổng quan NekoHub', desc: 'Bắt đầu điều khiển AI trên PC từ iPhone' },
        { href: '#install', title: 'Cài đặt nhanh (Windows / macOS / Linux)', desc: 'NekoHubSetup.exe 1 chạm hoặc lệnh cài 1 dòng' },
        { href: '#iphone', title: 'Ghép nối iPhone (PWA & .ipa)', desc: 'Safari Web App hoặc cài app gốc qua cáp USB' },
        { href: '#harnesses', title: 'AI Harnesses được hỗ trợ', desc: 'Antigravity, Claude Code, Codex, OpenCode, Neko Core' },
        { href: '#claude-codex', title: 'Cài đặt Antigravity CLI (agy)', desc: 'Lệnh cài agy.exe chính thức trên Windows' },
        { href: '#security', title: 'Kiến trúc Zero-Trust Relay', desc: 'Mã nguồn 100% cục bộ, kết nối outbound qua Cloudflare' },
        { href: '#permissions', title: 'Chế độ duyệt lệnh (Ask & Turbo)', desc: 'Kiểm soát thao tác shell và nút Dừng từ xa' },
        { href: '#troubleshooting', title: 'Khắc phục lỗi tải mô hình & dịch vụ nền', desc: 'Sửa lỗi Đang tải mô hình... và cấu hình tự khởi động lại' },
        { href: '#blog', title: 'Playbooks & Bài viết kỹ thuật', desc: 'Ghi chú kiến trúc ACP, GDI+ Setup và vận hành 24/7' },
      ];
      var dlg = document.getElementById('searchDialog');
      var inp = document.getElementById('searchInput');
      var resEl = document.getElementById('searchResults');

      var activeHitIdx = 0;

      function syncActiveHit() {
        var items = resEl.querySelectorAll('.sm-item');
        items.forEach(function (it, idx) {
          it.classList.toggle('is-active', idx === activeHitIdx);
        });
      }

      function renderResults(q) {
        var norm = (q || '').trim().toLowerCase();
        var hits = INDEX.filter(function (item) {
          return !norm || (item.title + ' ' + item.desc).toLowerCase().indexOf(norm) !== -1;
        });
        activeHitIdx = 0;
        if (!hits.length) {
          resEl.innerHTML = '<div class="sm-empty">Không tìm thấy mục phù hợp.</div>';
          return;
        }
        resEl.innerHTML = hits.map(function (h, i) {
          return '<button type="button" class="sm-item' + (i === 0 ? ' is-active' : '') + '" data-href="' + h.href + '">' +
            '<div><strong>' + h.title + '</strong><span>' + h.desc + '</span></div>' +
            '<span style="color:#9ca3af;">↵</span>' +
          '</button>';
        }).join('');
        resEl.querySelectorAll('.sm-item').forEach(function (b, idx) {
          b.addEventListener('mouseenter', function () { activeHitIdx = idx; syncActiveHit(); });
          b.addEventListener('click', function () {
            var target = b.getAttribute('data-href');
            dlg.close();
            jumpAndPulse(target);
          });
        });
      }

      function openSearch() {
        renderResults('');
        dlg.showModal();
        inp.value = '';
        setTimeout(function () { inp.focus(); }, 20);
      }

      document.getElementById('openSearchBtn').addEventListener('click', openSearch);
      inp.addEventListener('input', function () { renderResults(inp.value); });
      inp.addEventListener('keydown', function (e) {
        var items = resEl.querySelectorAll('.sm-item');
        if (!items.length) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          activeHitIdx = (activeHitIdx + 1) % items.length;
          syncActiveHit();
          items[activeHitIdx].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          activeHitIdx = (activeHitIdx - 1 + items.length) % items.length;
          syncActiveHit();
          items[activeHitIdx].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          e.preventDefault();
          items[activeHitIdx].click();
        }
      });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
      document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          openSearch();
        } else if (e.key === '/' && !dlg.open && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement && document.activeElement.tagName) || '')) {
          e.preventDefault();
          openSearch();
        }
      });
    })();
  </script>
  ${renderMotionChrome(safeNonce, true)}
</body>
</html>`;
}
