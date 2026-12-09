import {
  DEFAULT_SITE_META,
  type SiteMeta,
  formatStarCount,
  renderGitHubStarPill,
  renderMotionChrome,
} from './shared_chrome';

/**
 * High-craft 1:1 optical implementation of Concept 3 ("Full-Page Blueprint")
 * for NekoHub (`https://nekohub.holilihu.online/`).
 *
 * Craft details distilled from 4x micro-detail optical inspection:
 * - Real `Inter` webfont (400/500/600/700, full Vietnamese diacritics) for Apple/Linear geometry
 * - Header: crisp 72px rail, Neko Peek 36px, exact dot-separated nav, high-contrast black CTA
 * - Hero: floating 2-column Desktop workspace (far-left icon rail + harness sidebar + bordered
 *   response card + 2-row toolbar composer) wired by dotted hairline to titanium-bezel iPhone
 *   with genuine SVG iOS status bar (signal/Wi-Fi/battery) & interactive 1-tap approval sync
 * - Bento: pure #FFFFFF band, 3 refined #F9F9FB cards with full capsule pills (`999px`),
 *   hairline SVG double-headed arrows, and elevated `NekoHubSetup.exe` GDI+ mini-window
 * - Dark Contrast Band: `#0f1014` ambient backdrop + top-lit `#17181e` card (hydrates real PCs)
 * - Footer: tactile warm sunlit `#F4F3EF` paper texture, 4-column rail, true SVG inner-shadow
 *   carved letterpress `NekoHub` wordmark, and corner-peeking 3D Neko Peek mascot
 */
export function renderLandingHtml(
  origin: string,
  scriptNonce = '',
  meta: SiteMeta = DEFAULT_SITE_META
): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');
  const mobStars = formatStarCount(meta.stars);

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="light" />
  <meta name="theme-color" content="#ffffff" />
  <meta name="description" content="Điều khiển AI trên máy tính từ điện thoại — Kết nối an toàn, mượt mà và trực tiếp từ iPhone của bạn đến PC." />
  <title>NekoHub — Điều khiển AI trên máy tính từ điện thoại</title>
  <link rel="icon" type="image/png" href="/neko-peek.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" />
  <style>
    :root {
      color-scheme: light;
      --rail: min(1080px, calc(100vw - clamp(28px, 6vw, 128px)));
      --header-h: 72px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);
      --ease-power: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);

      --bg: #ffffff;
      --card-bg: #f9f9fb;
      --card-border: #e9eaee;
      --pill-bg: #ffffff;
      --pill-border: #e5e6ec;
      --seam: #efefef;
      --ink: #111114;
      --ink-2: #383842;
      --muted: #6e707c;
      --cta: #141418;
      --cta-hover: #25252d;
      --cta-ink: #ffffff;
      --ok: #22c55e;
      --ok-soft: rgba(34, 197, 94, 0.11);
      --blue: #2563eb;

      --dark-band: #0f1014;
      --dark-card: #17181e;
      --dark-row: #1d1e26;
      --dark-btn: #252630;
      --dark-border: rgba(255, 255, 255, 0.085);

      --footer-bg: #f4f3ef;
      --deboss-fill: #eae9e3;
    }

    @media (prefers-reduced-motion: no-preference) {
      @view-transition { navigation: auto; }
      html { scroll-behavior: smooth; }
    }
    ::view-transition-old(root),
    ::view-transition-new(root) {
      animation-duration: 210ms;
      animation-timing-function: var(--ease-power);
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      background: var(--bg);
      color: var(--ink);
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      font-size-adjust: from-font;
      font-feature-settings: "cv02", "cv03", "cv04", "cv11";
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
      line-height: 1.48;
      overflow-x: hidden;
    }

    a { color: inherit; text-decoration: none; }
    button { font-family: inherit; cursor: pointer; }
    img { display: block; max-width: 100%; }
    button:focus-visible, a:focus-visible {
      outline: 2px solid var(--blue);
      outline-offset: 2px;
    }
    section[id] { scroll-margin-top: calc(var(--header-h) + 16px); }

    .rail {
      width: var(--rail);
      max-width: calc(100% - 28px);
      margin-inline: auto;
    }

    /* ── 1. Header (72px, ultra-clean Swiss rail) ────────────────────────── */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 40;
      height: var(--header-h);
      background: rgba(255, 255, 255, 0.90);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid #f0f0f2;
      view-transition-name: neko-topbar;
      transition: background-color 200ms var(--ease), border-color 200ms var(--ease), box-shadow 240ms var(--ease);
    }
    .site-header.is-scrolled {
      background: rgba(255, 255, 255, 0.96);
      border-bottom-color: #e6e7ec;
      box-shadow: 0 6px 24px -14px rgba(17, 24, 39, 0.14);
    }
    .header-inner {
      height: 100%;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 16px;
    }
    .brand {
      justify-self: start;
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: var(--ink);
      white-space: nowrap;
    }
    .brand img {
      width: 34px;
      height: 34px;
      object-fit: contain;
      transition: transform 260ms var(--ease-spring);
    }
    @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
      .brand:hover img { transform: rotate(-7deg) scale(1.07); }
    }

    .nav-links {
      justify-self: center;
      display: flex;
      align-items: center;
      gap: 10px;
      list-style: none;
      margin: 0;
      padding: 0;
      font-size: 13.5px;
      font-weight: 500;
      color: #2f3038;
    }
    .nav-dot { color: #b0b2bc; user-select: none; }
    .nav-links a {
      padding: 4px 6px;
      border-radius: 6px;
      transition: color 120ms var(--ease);
      white-space: nowrap;
    }
    .nav-links a:hover { color: #000000; }

    .header-right {
      justify-self: end;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      border-radius: 8px;
      font-weight: 550;
      letter-spacing: -0.012em;
      white-space: nowrap;
      transition: background-color 140ms var(--ease), box-shadow 140ms var(--ease);
    }
    .btn-primary {
      background: var(--cta);
      color: var(--cta-ink);
      border: 1px solid rgba(0, 0, 0, 0.9);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 1px 2px rgba(17, 24, 39, 0.14);
    }
    .btn-primary:hover { background: var(--cta-hover); }
    .btn-header { height: 36px; padding: 0 16px; font-size: 13px; }
    .btn-hero {
      height: 40px;
      padding: 0 20px;
      font-size: 13.5px;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15), 0 4px 12px -2px rgba(17, 24, 39, 0.22);
    }

    .mobile-menu-btn {
      display: none;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 7px;
      border: 1px solid var(--card-border);
      background: #ffffff;
      color: var(--ink);
    }
    #mobile-nav[popover] {
      position: fixed;
      inset: calc(var(--header-h) + 8px) 16px auto 16px;
      margin: 0 auto;
      padding: 10px;
      border-radius: 10px;
      border: 1px solid var(--card-border);
      background: #ffffff;
      max-width: 360px;
      box-shadow: 0 16px 40px rgba(17, 24, 39, 0.12);
    }
    #mobile-nav ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    #mobile-nav a { display: block; padding: 10px 12px; border-radius: 7px; font-size: 14px; font-weight: 500; }
    #mobile-nav a:hover { background: var(--card-bg); }

    @media (max-width: 820px) {
      .header-inner { grid-template-columns: auto 1fr auto; }
      .nav-links, .btn-header { display: none; }
      .mobile-menu-btn { display: inline-flex; }
    }

    /* ── 2. Hero (Pure white, crisp Inter display, refined floating devices) ─ */
    .hero {
      background: var(--bg);
      padding-top: clamp(44px, 4.8vw, 66px);
      text-align: center;
      border-bottom: 1px solid var(--seam);
      overflow: hidden;
    }
    .hero h1 {
      margin: 0 auto;
      max-width: 720px;
      font-size: clamp(2.1rem, 4.3vw, 3.7rem);
      font-weight: 700;
      line-height: 1.11;
      letter-spacing: -0.042em;
      color: #111114;
    }
    .hero-sub {
      margin: 13px auto 0;
      max-width: 540px;
      font-size: clamp(14px, 1.18vw, 16px);
      font-weight: 450;
      letter-spacing: -0.01em;
      color: #6b6d79;
    }
    .hero-cta-row {
      margin-top: 22px;
      display: flex;
      justify-content: center;
    }

    /* Compact 51% floating Desktop + iPhone composition cropped flush on floor */
    .hero-devices {
      width: min(742px, 51.5vw);
      max-width: calc(100% - 32px);
      margin: clamp(32px, 3.3vw, 46px) auto 0;
      display: grid;
      grid-template-columns: minmax(0, 1.85fr) 36px minmax(0, 0.76fr);
      align-items: end;
      text-align: left;
    }
    .hero-connector {
      align-self: center;
      height: 1px;
      border-top: 1.5px dotted #c9cbd4;
      margin-bottom: 6px;
    }

    /* Desktop App Window (faithful 2-column icon rail + sidebar + clean chat canvas) */
    .desk-win {
      border: 1px solid rgba(17, 24, 39, 0.11);
      border-bottom: 0;
      border-radius: 11px 11px 0 0;
      background: #ffffff;
      box-shadow:
        0 22px 54px -14px rgba(17, 24, 39, 0.14),
        0 6px 18px -4px rgba(17, 24, 39, 0.06),
        0 0 0 0.5px rgba(17, 24, 39, 0.04);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      min-height: 308px;
    }
    .desk-top {
      height: 27px;
      padding: 0 10px;
      border-bottom: 1px solid #f0f1f4;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      font-size: 9.5px;
      color: #6b7280;
      background: linear-gradient(180deg, #fcfcfd 0%, #f8f8fa 100%);
    }
    .mac-dots { display: inline-flex; gap: 4.5px; }
    .mac-dots span { width: 7px; height: 7px; border-radius: 999px; }
    .mac-dots span:nth-child(1) { background: #ff5f57; }
    .mac-dots span:nth-child(2) { background: #febc2e; }
    .mac-dots span:nth-child(3) { background: #28c840; }
    .desk-top-title { font-weight: 600; color: #4b5563; letter-spacing: -0.01em; }

    .desk-split {
      display: grid;
      grid-template-columns: 32px 132px minmax(0, 1fr);
      flex: 1;
    }

    /* Far-left narrow icon rail (matching crop_02_devices.png!) */
    .desk-rail {
      border-right: 1px solid #f1f2f5;
      background: #fafafb;
      padding: 8px 0 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      color: #7c7f8c;
    }
    .desk-rail-group {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 7px;
      width: 100%;
    }
    .rail-ico {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
    }
    .rail-ico.active {
      background: #eceef3;
      color: #18181b;
    }
    .rail-ico.active::before {
      content: "";
      position: absolute;
      left: -5px;
      top: 4px;
      bottom: 4px;
      width: 2px;
      border-radius: 2px;
      background: #18181b;
    }

    /* Inner harness sidebar */
    .desk-sidebar {
      border-right: 1px solid #f0f1f4;
      background: #fbfbfc;
      padding: 9px 7px 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      font-size: 10px;
      color: #525461;
    }
    .desk-side-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 6px 8px;
      font-weight: 650;
      color: #18181b;
      font-size: 10.5px;
    }
    .desk-side-sub {
      padding: 3px 6px 3px;
      font-size: 8.5px;
      font-weight: 600;
      color: #9ca3af;
      letter-spacing: 0.03em;
    }
    .desk-side-list { display: flex; flex-direction: column; gap: 2px; }
    .desk-nav-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4.5px 6px;
      border-radius: 5px;
      color: #4b5563;
      border: 0;
      background: transparent;
      text-align: left;
      width: 100%;
      font-size: 10px;
      font-weight: 500;
      transition: background-color 110ms var(--ease), color 110ms var(--ease);
    }
    .desk-nav-row svg { flex-shrink: 0; opacity: 0.72; }
    .desk-nav-row:hover { background: #f1f2f6; color: #18181b; }
    .desk-nav-row[data-active="true"] {
      background: #eceef3;
      color: #111114;
      font-weight: 600;
    }
    .desk-nav-row[data-active="true"] svg { opacity: 1; }
    .desk-side-bottom {
      padding-top: 7px;
      border-top: 1px solid #f0f1f4;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 9.5px;
      color: #6b7280;
    }
    .desk-side-foot-row {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 5px;
    }

    /* Main chat canvas inside Desktop window */
    .desk-chat {
      padding: 9px 13px 11px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 9px;
      background: #ffffff;
    }
    .desk-chat-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      border-bottom: 1px solid #f3f4f6;
    }
    .desk-chat-title-wrap {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .desk-chat-title-wrap strong { font-size: 10.5px; font-weight: 650; color: #111114; line-height: 1.2; }
    .desk-chat-title-wrap span { font-size: 8.5px; color: #9ca3af; }
    .desk-chat-tools {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: #9ca3af;
    }

    .desk-bubbles {
      display: flex;
      flex-direction: column;
      gap: 9px;
      flex: 1;
    }
    .desk-user-msg {
      align-self: flex-end;
      max-width: 74%;
      padding: 7px 10px;
      border-radius: 8px;
      background: #f5f6f8;
      border: 1px solid #eceef2;
      font-size: 9.5px;
      color: #27272a;
      line-height: 1.48;
    }
    .desk-bot-wrap {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .desk-bot-head {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 650;
      color: #111114;
      font-size: 10px;
    }
    .desk-bot-card {
      margin-left: 20px;
      padding: 8px 10px;
      border-radius: 8px;
      background: #ffffff;
      border: 1px solid #eceef2;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.025);
      font-size: 9.5px;
      color: #3f3f46;
      line-height: 1.5;
    }
    .desk-bot-steps {
      margin: 5px 0 0;
      padding-left: 15px;
      color: #52525b;
      font-size: 9px;
      line-height: 1.55;
    }

    /* 2-row subtle composer matching crop_02_devices.png */
    .desk-composer-box {
      border: 1px solid #e6e7ec;
      border-radius: 8px;
      background: #ffffff;
      padding: 6px 8px 5px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .desk-composer-ph { font-size: 9.5px; color: #a1a1aa; }
    .desk-composer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .desk-composer-icons {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: #9ca3af;
    }
    .desk-send-dot {
      width: 17px;
      height: 17px;
      border-radius: 999px;
      background: #e5e7eb;
      color: #52525b;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    /* Titanium-bezel iPhone Mockup matching crop_02_devices.png */
    .phone-win {
      border: 4px solid #17171b;
      border-bottom: 0;
      border-radius: 26px 26px 0 0;
      background: #ffffff;
      box-shadow:
        0 20px 50px -12px rgba(17, 24, 39, 0.22),
        0 0 0 1px rgba(17, 24, 39, 0.14);
      padding: 7px 9px 0;
      min-height: 298px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      overflow: hidden;
    }
    .phone-status-bar {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      font-size: 8.5px;
      font-weight: 700;
      color: #111114;
      padding: 0 3px;
    }
    .phone-island {
      width: 50px;
      height: 12.5px;
      border-radius: 999px;
      background: #111114;
    }
    .phone-sys-icons {
      justify-self: end;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: #111114;
    }
    .phone-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1px 1px 5px;
      border-bottom: 1px solid #f1f2f5;
      color: #52525b;
    }
    .phone-nav-center {
      text-align: center;
      line-height: 1.15;
    }
    .phone-nav-center strong { display: block; font-size: 9px; font-weight: 650; color: #111114; }
    .phone-nav-center span { font-size: 7.5px; color: #9ca3af; }

    .phone-agent-row {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 9.5px;
      font-weight: 650;
      color: #111114;
    }
    .phone-bubble {
      padding: 6.5px 8px;
      border-radius: 8px;
      background: #f5f6f8;
      border: 1px solid #eceef2;
      font-size: 8.8px;
      color: #3f3f46;
      line-height: 1.46;
    }
    .phone-bubble.right {
      margin-left: 16px;
    }
    .phone-bubble.interactive {
      cursor: pointer;
      transition: border-color 120ms var(--ease), background-color 120ms var(--ease);
    }
    .phone-bubble.interactive:hover {
      border-color: #d4d6df;
      background: #f0f2f6;
    }
    .phone-bubble.interactive[data-approved="true"] {
      border-color: rgba(34, 197, 94, 0.45);
      background: rgba(34, 197, 94, 0.08);
      color: #166534;
    }

    @media (max-width: 960px) {
      .hero-devices { width: min(710px, calc(100% - 32px)); }
    }
    @media (max-width: 720px) {
      .hero-devices {
        grid-template-columns: 1fr;
        gap: 16px;
        width: min(420px, calc(100% - 32px));
      }
      .hero-connector { display: none; }
      .desk-win { border-bottom: 1px solid rgba(17, 24, 39, 0.11); border-radius: 11px; }
      .phone-win { border-bottom: 4px solid #17171b; border-radius: 26px; padding-bottom: 10px; margin-bottom: 24px; }
      .desk-split { grid-template-columns: 1fr; }
      .desk-rail, .desk-sidebar { display: none; }
    }

    /* ── 3. Bento Band (Pure #FFFFFF bg, 3 #F9F9FB cards, capsule pills) ─── */
    .bento-section {
      background: #ffffff;
      padding: clamp(30px, 3.2vw, 44px) 0 clamp(36px, 3.9vw, 54px);
    }
    .bento-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: clamp(14px, 1.5vw, 20px);
    }
    .bento-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 20px 22px 22px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 20px;
      min-height: 202px;
      transition: border-color 140ms var(--ease);
    }
    .bento-card:hover { border-color: #d7d9e2; }
    .bento-card h2 {
      margin: 0;
      font-size: 17.5px;
      font-weight: 700;
      letter-spacing: -0.028em;
      color: #111114;
    }
    .bento-card p {
      margin: 4px 0 0;
      font-size: 13px;
      color: #747682;
    }

    /* Card 1: Full capsule pills + crisp SVG double-headed arrows */
    .flow-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-top: auto;
      padding-bottom: 6px;
    }
    .flow-pill {
      padding: 8px 18px;
      border-radius: 999px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      font-size: 13.5px;
      font-weight: 550;
      color: #18181b;
      white-space: nowrap;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.03);
    }
    .flow-arrow-svg {
      color: #b4b7c2;
      flex-shrink: 0;
    }

    /* Card 2: Soft capsule pills matching crop_03_bento.png */
    .harness-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: auto;
      padding-bottom: 2px;
    }
    .harness-chip {
      padding: 7px 14px;
      border-radius: 999px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      font-size: 12.5px;
      font-weight: 550;
      color: #27272a;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.025);
    }

    /* Card 3: Elevated miniature white NekoHubSetup.exe window */
    .mini-setup {
      background: #ffffff;
      border: 1px solid #e4e6ec;
      border-radius: 10px;
      overflow: hidden;
      box-shadow:
        0 8px 22px -6px rgba(17, 24, 39, 0.10),
        0 1px 3px rgba(17, 24, 39, 0.04);
      margin-top: auto;
    }
    .mini-setup-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 11px;
      background: #fafbfc;
      border-bottom: 1px solid #f0f1f5;
      font-size: 10.5px;
      font-weight: 600;
      color: #4b5563;
    }
    .mini-setup-body {
      padding: 11px 12px 13px;
      display: flex;
      align-items: center;
      gap: 11px;
    }
    .mini-setup-info { flex: 1; min-width: 0; }
    .mini-setup-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 650;
      color: #111114;
      margin-bottom: 7px;
      font-variant-numeric: tabular-nums;
    }
    .mini-setup-top span:last-child { color: #717380; font-weight: 500; }
    .mini-track {
      height: 5.5px;
      border-radius: 999px;
      background: #e7e9ee;
      overflow: hidden;
    }
    .mini-fill {
      height: 100%;
      width: 84%;
      border-radius: 999px;
      background: linear-gradient(90deg, #2563eb 0%, #3b82f6 100%);
      transition: width 550ms var(--ease);
    }

    @media (max-width: 960px) {
      .bento-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .bento-card:last-child { grid-column: 1 / -1; }
      .bento-card { min-height: auto; }
    }
    @media (max-width: 640px) {
      .bento-grid { grid-template-columns: 1fr; }
      .bento-card:last-child { grid-column: auto; }
    }
    @media (max-width: 400px) {
      .flow-pill { padding: 7px 12px; font-size: 12.5px; }
      .bento-card { padding: 18px 16px 20px; }
    }

    /* ── 4. Dark Contrast Band (#0F1014 ambient + top-lit #17181E card) ──── */
    .cloud-band {
      background:
        radial-gradient(ellipse 56% 52% at 50% 44%, rgba(255, 255, 255, 0.032), transparent 72%),
        var(--dark-band);
      color: #f4f4f6;
      color-scheme: only dark;
      padding: clamp(36px, 3.6vw, 50px) 0;
    }
    .cloud-card {
      width: min(554px, 38.5vw);
      max-width: calc(100% - 32px);
      margin-inline: auto;
      background: linear-gradient(180deg, #191a21 0%, #15161c 100%);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 14px;
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.06),
        0 24px 60px -16px rgba(0, 0, 0, 0.55);
      padding: clamp(22px, 2.2vw, 30px) clamp(20px, 2.2vw, 30px) clamp(20px, 2vw, 26px);
      text-align: center;
    }
    .cloud-mascot {
      width: 68px;
      height: 68px;
      margin: 0 auto 10px;
      object-fit: contain;
      filter: drop-shadow(0 10px 22px rgba(0, 0, 0, 0.52));
    }
    .cloud-card h2 {
      margin: 0;
      font-size: clamp(18px, 1.55vw, 22px);
      font-weight: 650;
      letter-spacing: -0.028em;
      color: #f5f5f7;
    }
    .cloud-sub {
      margin: 5px 0 22px;
      font-size: 13px;
      color: #8b8d9b;
    }
    .machine-list { display: grid; gap: 10px; text-align: left; }
    .machine-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.025);
      border: 1px solid rgba(255, 255, 255, 0.075);
      transition: border-color 140ms var(--ease), background-color 140ms var(--ease);
    }
    .machine-row:hover {
      border-color: rgba(255, 255, 255, 0.18);
      background: rgba(255, 255, 255, 0.045);
    }
    .machine-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 12px;
      min-width: 0;
    }
    .machine-name {
      font-size: 13.5px;
      font-weight: 600;
      color: #f4f4f6;
      letter-spacing: -0.015em;
    }
    .machine-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #9ea0af;
      white-space: nowrap;
    }
    .status-dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 999px;
      background: #34d399;
      box-shadow: 0 0 6px rgba(52, 211, 153, 0.5);
    }
    .status-dot.offline { background: #6b7280; box-shadow: none; }
    .machine-btn {
      height: 29px;
      padding: 0 13px;
      border-radius: 7px;
      background: #23242d;
      border: 1px solid rgba(255, 255, 255, 0.09);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
      color: #d8dae4;
      font-size: 12px;
      font-weight: 550;
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      transition: background-color 140ms var(--ease), color 140ms var(--ease), border-color 140ms var(--ease);
    }
    .machine-btn:hover {
      background: #f4f4f6;
      color: #111114;
      border-color: #f4f4f6;
    }

    @media (max-width: 960px) {
      .cloud-card { width: min(520px, calc(100% - 32px)); }
    }

    /* ── 5. Sunlit Paper Footer + True Carved Inner-Shadow Letterpress ───── */
    .site-footer {
      position: relative;
      background:
        radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255, 255, 255, 0.55), transparent 70%),
        var(--footer-bg);
      padding-top: clamp(40px, 3.9vw, 54px);
      overflow: hidden;
    }
    /* Ultra-subtle sunlit paper tactile noise (Poke.com editorial surface feel) */
    .site-footer::before {
      content: "";
      position: absolute;
      inset: 0;
      pointer-events: none;
      opacity: 0.028;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    }

    .footer-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 24px;
      position: relative;
      z-index: 2;
    }
    .footer-col h3 {
      margin: 0 0 11px;
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: -0.015em;
      color: #18181b;
    }
    .footer-col ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 8px;
      font-size: 13px;
      color: #6b6c75;
    }
    .footer-col a { transition: color 120ms var(--ease); }
    .footer-col a:hover { color: #111114; }

    .made-by {
      margin-top: clamp(22px, 2.4vw, 34px);
      font-size: 12.5px;
      font-weight: 450;
      color: #7d7e87;
      position: relative;
      z-index: 2;
    }

    /* Carved letterpress stage + oversized bottom-right peeking Neko Peek */
    .footer-monument {
      position: relative;
      width: 100%;
      margin-top: clamp(10px, 1.3vw, 20px);
      height: clamp(100px, 15.8vw, 228px);
      user-select: none;
      pointer-events: none;
    }
    .monument-rail {
      width: var(--rail);
      max-width: calc(100% - 36px);
      height: 100%;
      margin-inline: auto;
      position: relative;
    }
    .monument-svg {
      position: absolute;
      left: -0.5%;
      bottom: -15%;
      width: 101%;
      height: auto;
      overflow: visible;
    }
    .monument-neko {
      position: absolute;
      right: clamp(-86px, -5.6vw, -24px);
      bottom: clamp(-172px, -11.7vw, -50px);
      width: clamp(168px, 27.6vw, 398px);
      height: clamp(168px, 27.6vw, 398px);
      object-fit: contain;
      z-index: 5;
      transform: rotate(-3deg);
      filter: drop-shadow(0 12px 26px rgba(17, 24, 39, 0.16));
      pointer-events: auto;
      transition: transform 340ms var(--ease-spring);
    }
    @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
      .monument-neko:hover { transform: rotate(-5.5deg) translateY(-6px) scale(1.02); }
      .btn:active, .machine-btn:active { transform: scale(0.975); }
      .bento-card:hover { transform: translateY(-2px); box-shadow: 0 12px 30px -16px rgba(17, 24, 39, 0.12); }
    }
    .bento-card { transition: border-color 160ms var(--ease), transform 220ms var(--ease-power), box-shadow 220ms var(--ease); }
    .harness-chip {
      cursor: pointer;
      transition: border-color 140ms var(--ease), background-color 140ms var(--ease), transform 160ms var(--ease-spring), color 140ms var(--ease);
    }
    @media (hover: hover) and (pointer: fine) {
      .harness-chip:hover { border-color: #141418; color: #111114; transform: translateY(-1px); }
    }
    .mini-setup { cursor: pointer; }

    /* Shared GSAP-caliber compositor scroll-reveal, spotlight, toast & back-to-top */
    @media (prefers-reduced-motion: no-preference) {
      html.neko-motion [data-reveal] {
        opacity: 0;
        transform: translate3d(0, 18px, 0) scale(0.988);
        will-change: opacity, transform;
      }
      html.neko-motion [data-reveal].is-revealed {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
        transition:
          opacity 540ms var(--ease-power) calc(var(--stagger, 0) * 70ms),
          transform 620ms var(--ease-power) calc(var(--stagger, 0) * 70ms);
        will-change: auto;
      }
      #mobile-nav[popover] {
        opacity: 0;
        transform: translateY(-8px) scale(0.975);
        transition-property: opacity, transform, display, overlay;
        transition-duration: 210ms;
        transition-timing-function: var(--ease-power);
        transition-behavior: allow-discrete;
      }
      #mobile-nav[popover]:popover-open {
        opacity: 1;
        transform: translateY(0) scale(1);
        @starting-style { opacity: 0; transform: translateY(-8px) scale(0.975); }
      }
    }
    [data-spotlight] { position: relative; isolation: isolate; }
    @media (hover: hover) and (pointer: fine) {
      [data-spotlight]::after {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: inherit;
        pointer-events: none;
        opacity: 0;
        background: radial-gradient(280px circle at var(--mx, 50%) var(--my, 50%), rgba(17, 24, 39, 0.042), transparent 72%);
        transition: opacity 220ms var(--ease);
        z-index: 0;
      }
      [data-spotlight]:hover::after { opacity: 1; }
    }
    .neko-toast {
      position: fixed;
      left: 50%;
      bottom: max(22px, env(safe-area-inset-bottom, 22px));
      transform: translate(-50%, 16px) scale(0.96);
      z-index: 90;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      border-radius: 999px;
      background: #141418;
      color: #ffffff;
      font-size: 13px;
      font-weight: 550;
      box-shadow: 0 14px 36px -8px rgba(17, 24, 39, 0.36);
      opacity: 0;
      pointer-events: none;
      transition: opacity 200ms var(--ease-power), transform 260ms var(--ease-spring);
    }
    .neko-toast.show { opacity: 1; transform: translate(-50%, 0) scale(1); }
    .neko-toast-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--ok); box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.22); }
    .neko-top-btn {
      position: fixed;
      right: max(18px, env(safe-area-inset-right, 18px));
      bottom: max(20px, env(safe-area-inset-bottom, 20px));
      z-index: 50;
      width: 40px;
      height: 40px;
      border-radius: 999px;
      border: 1px solid #e3e5ec;
      background: rgba(255, 255, 255, 0.94);
      backdrop-filter: blur(10px);
      color: #18181b;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 8px 24px -8px rgba(17, 24, 39, 0.18);
      opacity: 0;
      pointer-events: none;
      transform: translateY(10px) scale(0.94);
      transition: opacity 200ms var(--ease), transform 240ms var(--ease-spring), border-color 140ms var(--ease);
    }
    .neko-top-btn.show { opacity: 1; pointer-events: auto; transform: translateY(0) scale(1); }

    .gh-star-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 11px;
      border-radius: 8px;
      border: 1px solid #e2e4eb;
      background: #ffffff;
      color: #27272a;
      font-size: 12.5px;
      font-weight: 550;
      white-space: nowrap;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.03);
      transition: border-color 150ms var(--ease), background-color 150ms var(--ease), box-shadow 180ms var(--ease), transform 140ms var(--ease-spring);
    }
    .gh-star-ic { color: #eab308; transition: transform 240ms var(--ease-spring); }
    .gh-star-count {
      padding: 1px 6px;
      border-radius: 999px;
      background: #f4f4f7;
      border: 1px solid #e9eaef;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11px;
      font-weight: 600;
      color: #3f404c;
      font-variant-numeric: tabular-nums;
    }
    @media (hover: hover) and (pointer: fine) {
      .gh-star-pill:hover { border-color: #d0d3de; background: #fafafc; box-shadow: 0 4px 12px -6px rgba(17, 24, 39, 0.14); }
      .gh-star-pill:hover .gh-star-ic { transform: scale(1.2) rotate(-12deg); }
    }
    @media (max-width: 960px) { .header-right .gh-star-pill { display: none; } }

    @media (max-width: 720px) {
      .footer-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .footer-monument { height: 104px; }
      .monument-neko {
        right: -28px;
        bottom: -56px;
        width: 148px;
        height: 148px;
      }
    }
    @media (max-width: 400px) {
      .footer-grid { gap: 18px 14px; }
      .footer-monument { height: 88px; }
      .monument-neko { right: -24px; bottom: -48px; width: 128px; height: 128px; }
      .machine-row { flex-wrap: wrap; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="rail header-inner">
      <a class="brand" href="/">
        <img src="/neko-peek.png" width="34" height="34" alt="" />
        <span>NekoHub</span>
      </a>

      <nav aria-label="Điều hướng chính">
        <ul class="nav-links">
          <li><a href="#features">Tính năng</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/download">Tải xuống</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/app" id="navPortalLink">Đăng nhập</a></li>
        </ul>
      </nav>

      <div class="header-right">
        ${renderGitHubStarPill(meta)}
        <a class="btn btn-primary btn-header" id="headerCta" href="/dl/setup">Tải cho Windows</a>
        <button type="button" class="mobile-menu-btn" popovertarget="mobile-nav" aria-label="Mở menu">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16"></path>
          </svg>
        </button>
      </div>
    </div>

    <nav id="mobile-nav" popover="auto" aria-label="Menu di động">
      <ul>
        <li><a href="#features">Tính năng</a></li>
        <li><a href="/download">Tải xuống</a></li>
        <li><a href="/app">Đăng nhập</a></li>
      </ul>
    </nav>
  </header>

  <main>
    <!-- ── Section 1: Pure White Hero + Floating Desktop & iPhone ──────── -->
    <section class="hero">
      <div class="rail">
        <h1>Điều khiển AI trên<br />máy tính từ điện thoại</h1>
        <p class="hero-sub">Kết nối an toàn, mượt mà và trực tiếp từ iPhone của bạn đến PC</p>
        <div class="hero-cta-row">
          <a class="btn btn-primary btn-hero" id="heroPrimaryCta" href="/dl/setup">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 5.5 10.8 4.4v7.2H3V5.5Zm8.9-1.25L21 3v8.6h-9.1V4.25ZM3 12.6h7.8v7.1L3 18.6v-6Zm8.9 0H21V21l-9.1-1.3V12.6Z"/>
            </svg>
            <span id="heroPrimaryLabel">Tải cho Windows</span>
          </a>
        </div>
      </div>

      <!-- Compact floating Desktop (with icon rail) + Titanium iPhone resting flush on bottom seam -->
      <div class="hero-devices">
        <div class="desk-win">
          <div class="desk-top">
            <div class="mac-dots" aria-hidden="true"><span></span><span></span><span></span></div>
            <span class="desk-top-title">NekoHub Desktop</span>
            <span></span>
          </div>
          <div class="desk-split">
            <!-- Narrow far-left icon rail -->
            <div class="desk-rail" aria-hidden="true">
              <div class="desk-rail-group">
                <span class="rail-ico active">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
                </span>
                <span class="rail-ico">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </span>
                <span class="rail-ico">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                </span>
                <span class="rail-ico">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/></svg>
                </span>
              </div>
              <div class="desk-rail-group">
                <span class="rail-ico">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>
                </span>
                <span class="rail-ico">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>
                </span>
              </div>
            </div>

            <!-- Harness sidebar -->
            <aside class="desk-sidebar" aria-label="AI Harnesses">
              <div>
                <div class="desk-side-head">
                  <span>NekoHub</span>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </div>
                <div class="desk-side-sub">Phiên chạy</div>
                <div class="desk-side-list">
                  <button type="button" class="desk-nav-row" data-harness="antigravity" data-active="true">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9 9h6v6H9z"/></svg>
                    <span>NekoHub</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="antigravity" data-active="false">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 4 21h4l4-9 4 9h4L12 3z"/></svg>
                    <span>Antigravity</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="claude" data-active="false">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M2 12h20m-4.9-7.1-10.2 10.2m0-10.2 10.2 10.2"/></svg>
                    <span>Claude Code</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="codex" data-active="false">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
                    <span>Codex</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="opencode" data-active="false">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
                    <span>OpenCode</span>
                  </button>
                </div>
              </div>
              <div class="desk-side-bottom">
                <span class="desk-side-foot-row">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>
                  <span>Cài đặt</span>
                </span>
                <span class="desk-side-foot-row">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  <span>Trợ giúp</span>
                </span>
              </div>
            </aside>

            <!-- Chat canvas -->
            <div class="desk-chat">
              <div class="desk-chat-head">
                <div class="desk-chat-title-wrap">
                  <strong>NekoHub Desktop</strong>
                  <span id="deskModelTag">Antigravity · Gemini 4 Neon</span>
                </div>
                <div class="desk-chat-tools" aria-hidden="true">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-9-9"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                </div>
              </div>

              <div class="desk-bubbles">
                <div class="desk-user-msg" id="deskUserMsg">
                  Kiểm tra lại xác thực phiên trên máy chủ và chạy toàn bộ kiểm thử tự động giúp mình nhé.
                </div>
                <div class="desk-bot-wrap">
                  <div class="desk-bot-head">
                    <img src="/neko-peek.png" width="15" height="15" alt="" />
                    <span>NekoHub Desktop</span>
                  </div>
                  <div class="desk-bot-card">
                    <div id="deskBotIntro">Đã kiểm tra luồng xác thực và chuẩn bị chạy bộ kiểm thử:</div>
                    <ol class="desk-bot-steps" id="deskBotSteps">
                      <li>Cập nhật xác minh token cục bộ (+42 -8)</li>
                      <li>Chạy kiểm thử tích hợp trên máy tính của bạn</li>
                    </ol>
                  </div>
                </div>
              </div>

              <div class="desk-composer-box">
                <span class="desk-composer-ph">Nhập tin nhắn...</span>
                <div class="desk-composer-bar">
                  <div class="desk-composer-icons" aria-hidden="true">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>
                  </div>
                  <span class="desk-send-dot" aria-hidden="true">
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="hero-connector" aria-hidden="true"></div>

        <!-- Titanium-bezel iPhone with genuine SVG iOS status bar -->
        <div class="phone-win">
          <div class="phone-status-bar">
            <span>9:41</span>
            <div class="phone-island" aria-hidden="true"></div>
            <div class="phone-sys-icons" aria-hidden="true">
              <svg width="11" height="8" viewBox="0 0 14 10" fill="currentColor"><rect x="0" y="6" width="2.2" height="4" rx="0.6"/><rect x="3.5" y="4" width="2.2" height="6" rx="0.6"/><rect x="7" y="2" width="2.2" height="8" rx="0.6"/><rect x="10.5" y="0" width="2.2" height="10" rx="0.6"/></svg>
              <svg width="10" height="8" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M1 4.2a10.5 10.5 0 0 1 14 0"/><path d="M3.8 7.2a6.5 6.5 0 0 1 8.4 0"/><circle cx="8" cy="10.2" r="1" fill="currentColor" stroke="none"/></svg>
              <svg width="14" height="8" viewBox="0 0 20 10" fill="none"><rect x="0.8" y="1" width="16" height="8" rx="2" stroke="currentColor" stroke-width="1.3"/><rect x="2.6" y="2.8" width="12.4" height="4.4" rx="0.9" fill="currentColor"/><rect x="17.8" y="3.3" width="1.6" height="3.4" rx="0.6" fill="currentColor"/></svg>
            </div>
          </div>
          <div class="phone-nav">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
            <div class="phone-nav-center">
              <strong id="phoneTopTitle">NekoHub</strong>
              <span id="deskSyncState">Trực tuyến</span>
            </div>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </div>

          <div class="phone-agent-row">
            <img src="/neko-peek.png" width="14" height="14" alt="" />
            <span id="phoneAgentLbl">Antigravity</span>
          </div>
          <div class="phone-bubble right" id="phoneMsg1">
            Kiểm tra xác thực phiên và chạy bộ test auth.spec.ts trên PC.
          </div>

          <div class="phone-agent-row">
            <img src="/neko-peek.png" width="14" height="14" alt="" />
            <span>NekoHub Desktop</span>
          </div>
          <div class="phone-bubble" id="phoneMsg2">
            Đã cập nhật xác minh token (+42 -8) và đồng bộ trực tiếp về iPhone.
          </div>
          <button type="button" class="phone-bubble interactive" id="phoneActionBtn" data-approved="false" style="text-align:left;width:100%;">
            Chạy kiểm thử <strong>pnpm test</strong> trên desktop-pllo4hg — chạm để duyệt.
          </button>
        </div>
      </div>
    </section>

    <!-- ── Section 2: 3-Column Bento on Pure White (#F9F9FB cards) ─────── -->
    <section class="bento-section" id="features">
      <div class="rail">
        <div class="bento-grid">
          <article class="bento-card" data-reveal data-spotlight style="--stagger:0;">
            <div>
              <h2>Cục bộ 100%</h2>
              <p>Dữ liệu không qua cloud</p>
            </div>
            <div class="flow-row" aria-label="PC kết nối Relay tới iPhone">
              <span class="flow-pill">PC</span>
              <svg class="flow-arrow-svg" width="18" height="12" viewBox="0 0 20 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="2" y1="6" x2="18" y2="6" />
                <polyline points="5.5 2.5 2 6 5.5 9.5" />
                <polyline points="14.5 2.5 18 6 14.5 9.5" />
              </svg>
              <span class="flow-pill">Relay</span>
              <svg class="flow-arrow-svg" width="18" height="12" viewBox="0 0 20 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="2" y1="6" x2="18" y2="6" />
                <polyline points="5.5 2.5 2 6 5.5 9.5" />
                <polyline points="14.5 2.5 18 6 14.5 9.5" />
              </svg>
              <span class="flow-pill">iPhone</span>
            </div>
          </article>

          <article class="bento-card" data-reveal data-spotlight style="--stagger:1;">
            <div>
              <h2>Đa Harness</h2>
              <p>Hỗ trợ nhiều mô hình</p>
            </div>
            <div class="harness-wrap">
              <button type="button" class="harness-chip" data-jump-harness="antigravity">Antigravity</button>
              <button type="button" class="harness-chip" data-jump-harness="claude">Claude Code</button>
              <button type="button" class="harness-chip" data-jump-harness="codex">Codex</button>
              <button type="button" class="harness-chip" data-jump-harness="opencode">OpenCode</button>
              <button type="button" class="harness-chip" data-jump-harness="antigravity">Neko Core</button>
            </div>
          </article>

          <article class="bento-card" data-reveal data-spotlight style="--stagger:2;">
            <div>
              <h2>Cài ẩn 1 chạm</h2>
              <p>Nhanh chóng &amp; bảo mật</p>
            </div>
            <div class="mini-setup" id="bentoMiniSetup" role="button" tabindex="0" title="Chạm để xem mô phỏng cài đặt" aria-label="Cửa sổ cài đặt NekoHubSetup.exe — chạm để chạy mô phỏng">
              <div class="mini-setup-head">
                <span>NekoHubSetup.exe</span>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </div>
              <div class="mini-setup-body">
                <img src="/neko-peek.png" width="40" height="40" alt="" />
                <div class="mini-setup-info">
                  <div class="mini-setup-top">
                    <span id="miniSetupText">Đang cài đặt...</span>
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

    <!-- ── Section 3: Dark Contrast Band (#0F1014 + Top-Lit 38.5% Card) ── -->
    <section class="cloud-band" id="cloud">
      <div class="cloud-card" data-reveal>
        <img class="cloud-mascot" src="/neko-peek.png" width="68" height="68" alt="NekoHub" />
        <h2>Chào mừng đến với NekoHub</h2>
        <p class="cloud-sub" id="cloudSub">Thiết bị đang kết nối</p>

        <div class="machine-list" id="machineList">
          <div class="machine-row">
            <div class="machine-left">
              <span class="machine-name">desktop-pllo4hg</span>
              <span class="machine-status">
                <span class="status-dot" aria-hidden="true"></span>
                <span>Trực tuyến</span>
              </span>
            </div>
            <a class="machine-btn" href="/app">Mở Workspace</a>
          </div>
          <div class="machine-row">
            <div class="machine-left">
              <span class="machine-name">macbook-pro</span>
              <span class="machine-status">
                <span class="status-dot" aria-hidden="true"></span>
                <span>Trực tuyến</span>
              </span>
            </div>
            <a class="machine-btn" href="/app">Mở Workspace</a>
          </div>
        </div>
      </div>
    </section>
  </main>

  <!-- ── Section 4: Sunlit Paper Footer + True Carved Inner-Shadow NekoHub ─ -->
  <footer class="site-footer">
    <div class="rail">
      <div class="footer-grid">
        <div class="footer-col">
          <h3>Sản phẩm</h3>
          <ul>
            <li><a href="#features">Tính năng</a></li>
            <li><a href="/download">Tải xuống</a></li>
            <li><a href="/app">Đăng nhập</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Tải xuống</h3>
          <ul>
            <li><a href="/download">Tải xuống</a></li>
            <li><a href="/app">Đăng nhập</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Tài nguyên</h3>
          <ul>
            <li><a href="/docs">Tài liệu</a></li>
            <li><a href="/docs#install">Hướng dẫn</a></li>
            <li><a href="https://github.com/meiiie/neko-hub" target="_blank" rel="noopener">GitHub${mobStars ? ` (★ ${mobStars})` : ''}</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Neko Core</h3>
          <ul>
            <li><a href="/docs#blog">Blog</a></li>
            <li><a href="${meta.releaseUrl}" target="_blank" rel="noopener">Phát hành ${meta.version}</a></li>
          </ul>
        </div>
      </div>

      <div class="made-by">made by Neko Core</div>
    </div>

    <div class="footer-monument" aria-hidden="true">
      <div class="monument-rail">
        <svg class="monument-svg" viewBox="0 0 1120 264" preserveAspectRatio="xMinYMax meet">
          <defs>
            <!-- True carved letterpress inner-shadow filter (Poke.com / Apple industrial craft) -->
            <filter id="nekoCarved" x="-4%" y="-10%" width="108%" height="130%">
              <!-- Sunlit crisp white bottom catchlight -->
              <feDropShadow in="SourceGraphic" dx="0" dy="2.2" stdDeviation="0.5" flood-color="#ffffff" flood-opacity="0.96" result="litBase" />
              <!-- Invert glyph alpha to cast recessed shadow INWARD from top edge -->
              <feFlood flood-color="#18181b" flood-opacity="0.22" result="recessTint" />
              <feComposite in="recessTint" in2="SourceAlpha" operator="out" result="invMask" />
              <feOffset in="invMask" dx="0" dy="4.2" result="shiftedMask" />
              <feGaussianBlur in="shiftedMask" stdDeviation="2.8" result="softMask" />
              <feComposite in="softMask" in2="SourceAlpha" operator="in" result="innerShadow" />
              <!-- Subtle crisp inner top edge bevel -->
              <feFlood flood-color="#18181b" flood-opacity="0.12" result="bevelTint" />
              <feComposite in="bevelTint" in2="SourceAlpha" operator="out" result="invBevel" />
              <feOffset in="invBevel" dx="0" dy="1.4" result="shiftedBevel" />
              <feComposite in="shiftedBevel" in2="SourceAlpha" operator="in" result="innerBevel" />
              <feMerge>
                <feMergeNode in="litBase" />
                <feMergeNode in="innerShadow" />
                <feMergeNode in="innerBevel" />
              </feMerge>
            </filter>
          </defs>
          <text
            x="0"
            y="246"
            font-family="Inter, -apple-system, BlinkMacSystemFont, Segoe UI, system-ui, sans-serif"
            font-size="250"
            font-weight="700"
            letter-spacing="-7.5"
            fill="var(--deboss-fill)"
            filter="url(#nekoCarved)"
          >NekoHub</text>
        </svg>
      </div>
      <img class="monument-neko" src="/neko-peek.png" width="398" height="398" alt="" />
    </div>
  </footer>

  <script nonce="${safeNonce}">
    (function () {
      var ORIGIN = "${safeOrigin}";

      // OS-aware CTA
      var ua = navigator.userAgent || '';
      var ctaLabel = 'Tải cho Windows';
      var ctaHref = '/dl/setup';
      if (/iPhone|iPad|iPod/i.test(ua)) { ctaLabel = 'Mở trên iPhone'; ctaHref = '/app'; }
      else if (/Macintosh|Mac OS X/i.test(ua)) { ctaLabel = 'Tải cho macOS'; ctaHref = '/download#macos'; }
      else if (/Linux/i.test(ua) && !/Android/i.test(ua)) { ctaLabel = 'Tải cho Linux'; ctaHref = '/download#linux'; }
      var hc = document.getElementById('headerCta');
      var hpc = document.getElementById('heroPrimaryCta');
      var hpl = document.getElementById('heroPrimaryLabel');
      if (hc) { hc.textContent = ctaLabel; hc.setAttribute('href', ctaHref); }
      if (hpc) hpc.setAttribute('href', ctaHref);
      if (hpl) hpl.textContent = ctaLabel;

      var HARNESS_SCENES = {
        antigravity: {
          title: 'Antigravity',
          model: 'Antigravity · Gemini 4 Neon',
          prompt: 'Kiểm tra lại xác thực phiên trên máy chủ và chạy toàn bộ kiểm thử tự động giúp mình nhé.',
          intro: 'Đã kiểm tra luồng xác thực và chuẩn bị chạy bộ kiểm thử:',
          steps: ['Cập nhật xác minh token cục bộ (+42 -8)', 'Chạy kiểm thử tích hợp trên máy tính của bạn'],
          p1: 'Kiểm tra xác thực phiên và chạy bộ test auth.spec.ts trên PC.',
          p2: 'Đã cập nhật xác minh token (+42 -8) và đồng bộ trực tiếp về iPhone.',
          cmd: 'Chạy kiểm thử <strong>pnpm test</strong> trên desktop-pllo4hg — chạm để duyệt.'
        },
        claude: {
          title: 'Claude Code',
          model: 'Claude Code · Opus 4.6',
          prompt: 'Rà soát toàn bộ module đồng bộ Rust và viết thêm unit test chống lặp phản hồi.',
          intro: 'Đã hoàn tất phân tích concurrency trong nekohub-core:',
          steps: ['Thêm đối chiếu đa bước live_item_covered_by_disk', 'Chạy cargo test --workspace (23/23 pass)'],
          p1: 'Rà soát concurrency trong nekohub-core và chạy unit test.',
          p2: 'Claude Code đã vá xong sync.rs và đẩy toàn bộ thay đổi vào workspace.',
          cmd: 'Chạy <strong>cargo test --workspace</strong> — chạm để duyệt.'
        },
        codex: {
          title: 'Codex',
          model: 'Codex · GPT-5.3',
          prompt: 'Tối ưu tốc độ build release-fast và đóng gói bộ cài NekoHubSetup.exe.',
          intro: 'Đã tối ưu cấu hình biên dịch và kiểm tra kích thước nhị phân:',
          steps: ['Biên dịch NekoHubSetup.exe GDI+ (333 KB)', 'Xác nhận thanh tiến trình đơn điệu 0% → 100%'],
          p1: 'Đóng gói bộ cài NekoHubSetup.exe và kiểm tra thanh tiến trình.',
          p2: 'Codex đã build xong NekoHubSetup.exe (333 KB) sẵn sàng kiểm chứng.',
          cmd: 'Chạy <strong>cargo build --release</strong> — chạm để duyệt.'
        },
        opencode: {
          title: 'OpenCode',
          model: 'OpenCode · Local',
          prompt: 'Quét các file cấu hình và kiểm tra trạng thái cổng cục bộ 7420.',
          intro: 'Đã rà soát trạng thái dịch vụ nền trên máy tính:',
          steps: ['Cổng cục bộ 127.0.0.1:7420 trả về HTTP 200', 'Đường hầm Cloudflare hoạt động ổn định'],
          p1: 'Kiểm tra sức khỏe dịch vụ nền NekoHub và tunnel.',
          p2: 'OpenCode xác nhận toàn bộ dịch vụ đang trực tuyến 100%.',
          cmd: 'Chạy <strong>nekohub status</strong> — chạm để duyệt.'
        }
      };

      document.querySelectorAll('.desk-nav-row').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-harness') || 'antigravity';
          var sc = HARNESS_SCENES[key] || HARNESS_SCENES.antigravity;
          document.querySelectorAll('.desk-nav-row').forEach(function (b) {
            b.setAttribute('data-active', b === btn ? 'true' : 'false');
          });
          document.getElementById('deskModelTag').textContent = sc.model;
          document.getElementById('deskUserMsg').textContent = sc.prompt;
          document.getElementById('deskBotIntro').textContent = sc.intro;
          var ul = document.getElementById('deskBotSteps');
          ul.innerHTML = sc.steps.map(function (t) { return '<li>' + t + '</li>'; }).join('');
          document.getElementById('phoneAgentLbl').textContent = sc.title;
          document.getElementById('phoneMsg1').textContent = sc.p1;
          document.getElementById('phoneMsg2').textContent = sc.p2;
          var ab = document.getElementById('phoneActionBtn');
          ab.setAttribute('data-approved', 'false');
          ab.innerHTML = sc.cmd;
          document.getElementById('deskSyncState').textContent = 'Trực tuyến';
        });
      });

      document.getElementById('phoneActionBtn').addEventListener('click', function () {
        var done = this.getAttribute('data-approved') === 'true';
        if (done) {
          this.setAttribute('data-approved', 'false');
          this.innerHTML = 'Chạy kiểm thử <strong>pnpm test</strong> trên desktop-pllo4hg — chạm để duyệt.';
          document.getElementById('deskSyncState').textContent = 'Trực tuyến';
        } else {
          this.setAttribute('data-approved', 'true');
          this.textContent = '✓ Đã duyệt từ iPhone · Đang chạy kiểm thử';
          document.getElementById('deskSyncState').textContent = 'Đã duyệt từ iPhone';
          if (window.__nekoToast) window.__nekoToast('Đã đồng bộ duyệt lệnh từ iPhone ✓');
        }
      });

      // Bento harness chips jump smoothly to hero preview & activate selected harness
      document.querySelectorAll('[data-jump-harness]').forEach(function (chip) {
        chip.addEventListener('click', function () {
          var key = chip.getAttribute('data-jump-harness') || 'antigravity';
          var targetBtn = document.querySelector('.desk-nav-row[data-harness="' + key + '"]');
          if (targetBtn) targetBtn.click();
          var heroEl = document.querySelector('.hero-devices');
          if (heroEl) heroEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (window.__nekoToast) window.__nekoToast('Đang xem mô phỏng ' + chip.textContent.trim());
        });
      });

      // Interactive Bento NekoHubSetup.exe 1-touch replay
      var bentoSetup = document.getElementById('bentoMiniSetup');
      var replayBusy = false;
      function replayBentoSetup() {
        if (replayBusy) return;
        replayBusy = true;
        var fill = document.getElementById('miniSetupFill');
        var pct = document.getElementById('miniSetupPct');
        var txt = document.getElementById('miniSetupText');
        var frames = [
          { w: '18%', p: '18%', t: 'Đang tải gói 333 KB...', d: 0 },
          { w: '62%', p: '62%', t: 'Đăng ký dịch vụ nền...', d: 480 },
          { w: '100%', p: '100%', t: 'Hoàn tất trong 15 giây ✓', d: 1050 },
          { w: '84%', p: '84%', t: 'Đang cài đặt...', d: 2600 }
        ];
        frames.forEach(function (f, i) {
          setTimeout(function () {
            if (fill) fill.style.width = f.w;
            if (pct) pct.textContent = f.p;
            if (txt) txt.textContent = f.t;
            if (i === frames.length - 1) replayBusy = false;
          }, f.d);
        });
      }
      if (bentoSetup) {
        bentoSetup.addEventListener('click', replayBentoSetup);
        bentoSetup.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); replayBentoSetup(); }
        });
      }

      function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
      }
      fetch(ORIGIN + '/api/relay/session', { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (sess) {
          if (!sess || !sess.authenticated) return;
          var navLink = document.getElementById('navPortalLink');
          if (navLink) navLink.textContent = 'Mở Cloud';
          return fetch(ORIGIN + '/api/relay/devices', { credentials: 'include' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
              if (!data || !Array.isArray(data.devices) || data.devices.length === 0) return;
              var listEl = document.getElementById('machineList');
              listEl.innerHTML = data.devices.slice(0, 4).map(function (d) {
                var online = Boolean(d.online);
                return '<div class="machine-row">' +
                  '<div class="machine-left">' +
                    '<span class="machine-name">' + esc(d.name || d.id) + '</span>' +
                    '<span class="machine-status">' +
                      '<span class="status-dot' + (online ? '' : ' offline') + '" aria-hidden="true"></span>' +
                      '<span>' + (online ? 'Trực tuyến' : 'Ngoại tuyến') + '</span>' +
                    '</span>' +
                  '</div>' +
                  '<a class="machine-btn" href="/d/' + encodeURIComponent(d.id) + '/">Mở Workspace</a>' +
                '</div>';
              }).join('');
            });
        })
        .catch(function () {});
    })();
  </script>
  ${renderMotionChrome(safeNonce, true)}
</body>
</html>`;
}
