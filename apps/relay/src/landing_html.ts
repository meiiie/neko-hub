/**
 * Exact 1:1 pixel-calibrated implementation of Concept 3 ("Full-Page Blueprint")
 * for NekoHub (`https://nekohub.holilihu.online/`).
 *
 * Calibrated directly against the approved 3:4 reference layout:
 * - Header: 72px pure #FFFFFF rail (12.5%..87.5% = 75% rail / 1080px @ 1440px)
 * - Hero: Pure #FFFFFF, singular black Windows CTA, compact 50.6% floating Desktop + iPhone
 *   resting flush on the crisp bottom seam (zero outer box, zero clutter)
 * - Bento: Pure #FFFFFF band with 3 soft #F9F9FB cards (75% rail, direct white pills, NekoHubSetup.exe mini card)
 * - Dark Contrast Band: #101115 full-bleed with 38.4% centered #17171D Cloud Portal card (hydrates real devices if signed in)
 * - Footer: #F4F3EF sunlit alabaster, 4-column rail, quiet `made by Neko Core`, full-height sculpted
 *   debossed `NekoHub` wordmark spanning 12.5%..86%, and oversized 3D Neko Peek peeking from the bottom-right corner
 */
export function renderLandingHtml(origin: string, scriptNonce = ''): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');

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
  <style>
    :root {
      color-scheme: light;
      --rail: min(1080px, 75vw);
      --gutter: clamp(18px, 3vw, 28px);
      --header-h: 72px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);

      --bg: #ffffff;
      --card-bg: #f9f9fb;
      --card-border: #e7e8ec;
      --pill-bg: #ffffff;
      --pill-border: #e5e6eb;
      --seam: #efefef;
      --ink: #111114;
      --ink-2: #383842;
      --muted: #6e6f7b;
      --cta: #111114;
      --cta-hover: #24242b;
      --cta-ink: #ffffff;
      --ok: #22c55e;
      --ok-soft: rgba(34, 197, 94, 0.12);
      --blue: #2563eb;

      --dark-band: #101115;
      --dark-card: #17171d;
      --dark-row: #1d1e25;
      --dark-btn: #282933;
      --dark-border: rgba(255, 255, 255, 0.085);

      --footer-bg: #f4f3ef;
      --deboss-fill: #e9e8e3;
      --deboss-stroke: rgba(17, 24, 39, 0.09);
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
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
        scroll-behavior: auto !important;
      }
    }

    .rail {
      width: var(--rail);
      max-width: calc(100% - 36px);
      margin-inline: auto;
    }

    /* ── 1. Header (72px, pure white, 1px hairline) ──────────────────────── */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 40;
      height: var(--header-h);
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--seam);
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
      gap: 10px;
      font-size: 19px;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: var(--ink);
      white-space: nowrap;
    }
    .brand img {
      width: 38px;
      height: 38px;
      object-fit: contain;
    }

    .nav-links {
      justify-self: center;
      display: flex;
      align-items: center;
      gap: 10px;
      list-style: none;
      margin: 0;
      padding: 0;
      font-size: 14px;
      font-weight: 500;
      color: #2c2d35;
    }
    .nav-dot {
      color: #9ca3af;
      font-weight: 600;
      user-select: none;
    }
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
      border-radius: 7px;
      font-weight: 600;
      letter-spacing: -0.01em;
      white-space: nowrap;
      transition: background-color 120ms var(--ease), transform 120ms var(--ease);
    }
    .btn-primary {
      background: var(--cta);
      color: var(--cta-ink);
      border: 1px solid var(--cta);
    }
    .btn-primary:hover { background: var(--cta-hover); }
    .btn-header {
      height: 38px;
      padding: 0 18px;
      font-size: 13.5px;
    }
    .btn-hero {
      height: 40px;
      padding: 0 20px;
      font-size: 14px;
      box-shadow: 0 2px 8px rgba(17, 24, 39, 0.14);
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

    /* ── 2. Hero (Pure white, compact floating devices resting flush on seam) ─ */
    .hero {
      background: var(--bg);
      padding-top: clamp(44px, 4.9vw, 68px);
      text-align: center;
      border-bottom: 1px solid var(--seam);
      overflow: hidden;
    }
    .hero h1 {
      margin: 0 auto;
      max-width: 760px;
      font-size: clamp(2.1rem, 4.45vw, 3.95rem);
      font-weight: 700;
      line-height: 1.1;
      letter-spacing: -0.038em;
      color: #111114;
    }
    .hero-sub {
      margin: 12px auto 0;
      max-width: 560px;
      font-size: clamp(14px, 1.3vw, 17px);
      font-weight: 450;
      color: #6b6c78;
    }
    .hero-cta-row {
      margin-top: 20px;
      display: flex;
      justify-content: center;
    }

    /* Compact 50.65% floating Desktop + iPhone composition cropped cleanly at bottom floor */
    .hero-devices {
      width: min(736px, 51vw);
      max-width: calc(100% - 32px);
      margin: clamp(26px, 3vw, 40px) auto 0;
      display: grid;
      grid-template-columns: minmax(0, 1.82fr) 36px minmax(0, 0.78fr);
      align-items: end;
      text-align: left;
    }
    .hero-connector {
      align-self: center;
      height: 1px;
      border-top: 1.5px dotted #c7c9d1;
      margin-bottom: 8px;
    }

    /* Desktop App Mockup (exact light Notion/Linear/Antigravity calm aesthetic) */
    .desk-win {
      border: 1px solid #e2e3e8;
      border-bottom: 0;
      border-radius: 12px 12px 0 0;
      background: #ffffff;
      box-shadow: 0 18px 48px -12px rgba(17, 24, 39, 0.14), 0 4px 14px rgba(17, 24, 39, 0.05);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      min-height: 312px;
    }
    .desk-top {
      height: 28px;
      padding: 0 10px;
      border-bottom: 1px solid #f0f0f3;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      font-size: 10px;
      color: #6b7280;
      background: #fafafa;
    }
    .mac-dots { display: inline-flex; gap: 4px; }
    .mac-dots span { width: 7px; height: 7px; border-radius: 999px; }
    .mac-dots span:nth-child(1) { background: #ff5f57; }
    .mac-dots span:nth-child(2) { background: #febc2e; }
    .mac-dots span:nth-child(3) { background: #28c840; }
    .desk-top-title { font-weight: 600; color: #374151; }

    .desk-split {
      display: grid;
      grid-template-columns: 146px minmax(0, 1fr);
      flex: 1;
    }
    .desk-sidebar {
      border-right: 1px solid #f0f0f3;
      background: #fbfbfc;
      padding: 10px 8px 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      font-size: 10.5px;
      color: #525360;
    }
    .desk-side-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 6px 8px;
      font-weight: 650;
      color: #18181b;
      font-size: 11px;
    }
    .desk-side-list { display: flex; flex-direction: column; gap: 2px; }
    .desk-side-sub {
      padding: 4px 6px 2px;
      font-size: 9px;
      font-weight: 600;
      color: #9ca3af;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .desk-nav-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4.5px 7px;
      border-radius: 5px;
      color: #4b5563;
      cursor: pointer;
      border: 0;
      background: transparent;
      text-align: left;
      width: 100%;
      font-size: 10.5px;
    }
    .desk-nav-row:hover { background: #f1f2f5; }
    .desk-nav-row[data-active="true"] {
      background: #eff0f4;
      color: #111114;
      font-weight: 600;
    }
    .desk-nav-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: #9ca3af;
      flex-shrink: 0;
    }
    .desk-nav-row[data-active="true"] .desk-nav-dot { background: #111114; }
    .desk-side-bottom {
      padding-top: 8px;
      border-top: 1px solid #f0f0f3;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 10px;
      color: #6b7280;
    }
    .desk-side-bottom span { padding: 2px 6px; }

    .desk-chat {
      padding: 10px 14px 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      background: #ffffff;
    }
    .desk-chat-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      border-bottom: 1px solid #f3f4f6;
      font-size: 10.5px;
    }
    .desk-chat-head strong { color: #111114; font-weight: 650; }
    .desk-chat-head span { color: #9ca3af; font-size: 9.5px; }
    .desk-bubbles {
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex: 1;
    }
    .desk-user-msg {
      align-self: flex-end;
      max-width: 78%;
      padding: 7px 10px;
      border-radius: 8px;
      background: #f5f5f7;
      border: 1px solid #ececef;
      font-size: 10.5px;
      color: #27272a;
      line-height: 1.45;
    }
    .desk-bot-msg {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 10.5px;
      color: #3f3f46;
      line-height: 1.48;
    }
    .desk-bot-head {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 650;
      color: #111114;
      font-size: 10.5px;
    }
    .desk-bot-steps {
      margin: 2px 0 0;
      padding-left: 16px;
      color: #52525b;
      font-size: 10px;
      line-height: 1.55;
    }
    .desk-input-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 9px;
      border-radius: 8px;
      border: 1px solid #e6e7ec;
      background: #fafafa;
      font-size: 10px;
      color: #9ca3af;
    }
    .desk-send-dot {
      width: 18px;
      height: 18px;
      border-radius: 999px;
      background: #e5e7eb;
      color: #52525b;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
    }

    /* Sleek iPhone Mockup cropped flush at bottom floor (exact Concept 3 bezel & island) */
    .phone-win {
      border: 4.5px solid #16161a;
      border-bottom: 0;
      border-radius: 26px 26px 0 0;
      background: #ffffff;
      box-shadow: 0 18px 46px -14px rgba(17, 24, 39, 0.22);
      padding: 7px 9px 10px;
      min-height: 300px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .phone-status-bar {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      font-size: 9px;
      font-weight: 650;
      color: #111114;
      padding: 0 4px;
    }
    .phone-island {
      width: 52px;
      height: 13px;
      border-radius: 999px;
      background: #111114;
    }
    .phone-signal {
      justify-self: end;
      font-size: 8.5px;
      letter-spacing: 1px;
    }
    .phone-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 2px 5px;
      border-bottom: 1px solid #f1f2f5;
      font-size: 9.5px;
      font-weight: 650;
      color: #111114;
    }
    .phone-agent-row {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 10px;
      font-weight: 650;
      color: #111114;
    }
    .phone-bubble {
      padding: 7px 8px;
      border-radius: 8px;
      background: #f6f6f8;
      border: 1px solid #ececef;
      font-size: 9.5px;
      color: #3f3f46;
      line-height: 1.45;
    }
    .phone-bubble.dark-reply {
      background: #ffffff;
      border-color: #e4e5ea;
    }
    .phone-action-chip {
      margin-top: 3px;
      width: 100%;
      height: 23px;
      border-radius: 6px;
      border: 1px solid #dfe1e7;
      background: #f5f5f8;
      color: #27272a;
      font-size: 9.5px;
      font-weight: 600;
      transition: background-color 120ms var(--ease), color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .phone-action-chip:hover {
      background: #eceef3;
      border-color: #cfd2dc;
    }
    .phone-action-chip[data-approved="true"] {
      background: var(--ok-soft);
      border-color: var(--ok);
      color: #059669;
    }

    @media (max-width: 960px) {
      .hero-devices { width: min(700px, calc(100% - 32px)); }
    }
    @media (max-width: 720px) {
      .hero-devices {
        grid-template-columns: 1fr;
        gap: 16px;
        width: min(420px, calc(100% - 32px));
      }
      .hero-connector { display: none; }
      .desk-win, .phone-win { border-bottom: 1px solid #e2e3e8; border-radius: 12px; }
      .phone-win { border-bottom: 4.5px solid #16161a; border-radius: 26px; margin-bottom: 24px; }
      .desk-split { grid-template-columns: 1fr; }
      .desk-sidebar { display: none; }
    }

    /* ── 3. Bento Band (Pure #FFFFFF bg, 3 crisp #F9F9FB cards on 75% rail) ─ */
    .bento-section {
      background: #ffffff;
      padding: clamp(30px, 3.2vw, 44px) 0 clamp(36px, 3.9vw, 56px);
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
      transition: border-color 120ms var(--ease);
    }
    .bento-card:hover { border-color: #d4d6de; }
    .bento-card h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: #111114;
    }
    .bento-card p {
      margin: 4px 0 0;
      font-size: 13.5px;
      color: #71727e;
    }

    /* Card 1: Direct white rounded pills (no inner box!) */
    .flow-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-top: auto;
      padding-bottom: 4px;
    }
    .flow-pill {
      padding: 9px 19px;
      border-radius: 13px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      font-size: 14px;
      font-weight: 600;
      color: #18181b;
      white-space: nowrap;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.03);
    }
    .flow-arrow {
      color: #b4b6c2;
      font-size: 14px;
      font-family: ui-monospace, monospace;
      user-select: none;
    }

    /* Card 2: Direct 5 white pills in 2 clean rows (no inner box!) */
    .harness-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: auto;
    }
    .harness-chip {
      padding: 7px 13px;
      border-radius: 9px;
      background: var(--pill-bg);
      border: 1px solid var(--pill-border);
      font-size: 13px;
      font-weight: 550;
      color: #27272a;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.03);
    }

    /* Card 3: Miniature white NekoHubSetup.exe GDI+ window */
    .mini-setup {
      background: #ffffff;
      border: 1px solid #e2e4ea;
      border-radius: 10px;
      padding: 9px 12px 13px;
      box-shadow: 0 4px 16px rgba(17, 24, 39, 0.05);
      position: relative;
      overflow: hidden;
      margin-top: auto;
    }
    .mini-setup-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      font-weight: 600;
      color: #4b5563;
      padding-bottom: 7px;
      margin-bottom: 10px;
      border-bottom: 1px solid #f2f3f6;
    }
    .mini-setup-body {
      display: flex;
      align-items: center;
      gap: 11px;
    }
    .mini-setup-info { flex: 1; min-width: 0; }
    .mini-setup-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      color: #111114;
      margin-bottom: 7px;
      font-variant-numeric: tabular-nums;
    }
    .mini-setup-top span:last-child { color: #6b7280; font-weight: 500; }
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
      background: var(--blue);
      transition: width 550ms var(--ease);
    }

    @media (max-width: 960px) {
      .bento-grid { grid-template-columns: 1fr; }
      .bento-card { min-height: auto; }
    }

    /* ── 4. Dark Contrast Band (#101115 full-bleed, 38.4% centered card) ─── */
    .cloud-band {
      background: var(--dark-band);
      color: #f4f4f6;
      color-scheme: only dark;
      padding: clamp(36px, 3.6vw, 50px) 0;
    }
    .cloud-card {
      width: min(554px, 38.5vw);
      max-width: calc(100% - 32px);
      margin-inline: auto;
      background: var(--dark-card);
      border: 1px solid var(--dark-border);
      border-radius: 14px;
      padding: clamp(22px, 2.2vw, 30px) clamp(20px, 2.2vw, 30px) clamp(20px, 2vw, 26px);
      text-align: center;
    }
    .cloud-mascot {
      width: 68px;
      height: 68px;
      margin: 0 auto 10px;
      object-fit: contain;
      filter: drop-shadow(0 8px 20px rgba(0, 0, 0, 0.45));
    }
    .cloud-card h2 {
      margin: 0;
      font-size: clamp(18px, 1.55vw, 22px);
      font-weight: 700;
      letter-spacing: -0.025em;
      color: #f4f4f6;
    }
    .cloud-sub {
      margin: 5px 0 22px;
      font-size: 13px;
      color: #8a8b99;
    }
    .machine-list {
      display: grid;
      gap: 10px;
      text-align: left;
    }
    .machine-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 9px;
      background: var(--dark-row);
      border: 1px solid rgba(255, 255, 255, 0.065);
      transition: border-color 120ms var(--ease), background-color 120ms var(--ease);
    }
    .machine-row:hover {
      border-color: rgba(255, 255, 255, 0.18);
      background: #22232c;
    }
    .machine-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 12px;
      min-width: 0;
    }
    .machine-name {
      font-size: 14px;
      font-weight: 600;
      color: #f4f4f6;
      letter-spacing: -0.01em;
    }
    .machine-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #a1a3b2;
      white-space: nowrap;
    }
    .status-dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 999px;
      background: #34d399;
    }
    .status-dot.offline { background: #6b7280; }
    .machine-btn {
      height: 30px;
      padding: 0 13px;
      border-radius: 7px;
      background: var(--dark-btn);
      border: 1px solid rgba(255, 255, 255, 0.10);
      color: #e5e7eb;
      font-size: 12px;
      font-weight: 550;
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      transition: background-color 120ms var(--ease), color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .machine-btn:hover {
      background: #f4f4f6;
      color: #111114;
      border-color: #f4f4f6;
    }

    @media (max-width: 960px) {
      .cloud-card { width: min(520px, calc(100% - 32px)); }
    }

    /* ── 5. Poke.com x Devin Sunlit Monumental Footer (Exact Concept 3!) ── */
    .site-footer {
      position: relative;
      background: var(--footer-bg);
      padding-top: clamp(40px, 3.9vw, 54px);
      overflow: hidden;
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
      font-size: 14px;
      font-weight: 700;
      color: #18181b;
    }
    .footer-col ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 8px;
      font-size: 13.5px;
      color: #6b6c75;
    }
    .footer-col a { transition: color 120ms var(--ease); }
    .footer-col a:hover { color: #111114; }

    .made-by {
      margin-top: clamp(22px, 2.4vw, 34px);
      font-size: 13px;
      font-weight: 450;
      color: #7d7e87;
      position: relative;
      z-index: 2;
    }

    /* Exact Concept 3 monumental debossed NekoHub + oversized right-corner Neko Peek */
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
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .monument-neko {
      position: absolute;
      right: clamp(-88px, -5.6vw, -24px);
      bottom: clamp(-174px, -11.8vw, -52px);
      width: clamp(168px, 27.5vw, 396px);
      height: clamp(168px, 27.5vw, 396px);
      object-fit: contain;
      z-index: 5;
      filter: drop-shadow(0 8px 20px rgba(17, 24, 39, 0.14));
    }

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
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 5.5 10.8 4.4v7.2H3V5.5Zm8.9-1.25L21 3v8.6h-9.1V4.25ZM3 12.6h7.8v7.1L3 18.6v-6Zm8.9 0H21V21l-9.1-1.3V12.6Z"/>
            </svg>
            <span id="heroPrimaryLabel">Tải cho Windows</span>
          </a>
        </div>
      </div>

      <!-- Compact 50.65% floating Desktop + iPhone resting flush on bottom seam -->
      <div class="hero-devices">
        <div class="desk-win">
          <div class="desk-top">
            <div class="mac-dots" aria-hidden="true"><span></span><span></span><span></span></div>
            <span class="desk-top-title">NekoHub Desktop</span>
            <span></span>
          </div>
          <div class="desk-split">
            <aside class="desk-sidebar" aria-label="AI Harnesses">
              <div>
                <div class="desk-side-head">
                  <span>NekoHub</span>
                  <span style="color:#9ca3af;">+</span>
                </div>
                <div class="desk-side-sub">Harness</div>
                <div class="desk-side-list">
                  <button type="button" class="desk-nav-row" data-harness="antigravity" data-active="true">
                    <span class="desk-nav-dot"></span><span>Antigravity</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="claude" data-active="false">
                    <span class="desk-nav-dot"></span><span>Claude Code</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="codex" data-active="false">
                    <span class="desk-nav-dot"></span><span>Codex</span>
                  </button>
                  <button type="button" class="desk-nav-row" data-harness="opencode" data-active="false">
                    <span class="desk-nav-dot"></span><span>OpenCode</span>
                  </button>
                </div>
              </div>
              <div class="desk-side-bottom">
                <span>Cài đặt</span>
                <span>Trợ giúp</span>
              </div>
            </aside>

            <div class="desk-chat">
              <div class="desk-chat-head">
                <div>
                  <strong id="deskAgentName">NekoHub Desktop</strong>
                  <span style="margin-left:6px;" id="deskModelTag">Gemini 4 Neon · Sâu</span>
                </div>
                <span id="deskSyncState">● Trực tuyến</span>
              </div>

              <div class="desk-bubbles">
                <div class="desk-user-msg" id="deskUserMsg">
                  Kiểm tra lại xác thực phiên trên máy chủ và chạy toàn bộ kiểm thử tự động giúp mình nhé.
                </div>
                <div class="desk-bot-msg">
                  <div class="desk-bot-head">
                    <img src="/neko-peek.png" width="16" height="16" alt="" />
                    <span>NekoHub Desktop</span>
                  </div>
                  <div id="deskBotIntro">Đã kiểm tra luồng xác thực và chuẩn bị chạy bộ kiểm thử:</div>
                  <ol class="desk-bot-steps" id="deskBotSteps">
                    <li>Cập nhật xác minh token cục bộ (+42 -8)</li>
                    <li>Chạy kiểm thử tích hợp trên máy tính của bạn</li>
                  </ol>
                </div>
              </div>

              <div class="desk-input-bar">
                <span>Nhập tin nhắn...</span>
                <span class="desk-send-dot" aria-hidden="true">↑</span>
              </div>
            </div>
          </div>
        </div>

        <div class="hero-connector" aria-hidden="true"></div>

        <div class="phone-win">
          <div class="phone-status-bar">
            <span>9:41</span>
            <div class="phone-island" aria-hidden="true"></div>
            <span class="phone-signal">5G 100</span>
          </div>
          <div class="phone-nav">
            <span>‹ Phiên</span>
            <span id="phoneTopTitle">Antigravity</span>
            <span>•••</span>
          </div>

          <div class="phone-agent-row">
            <img src="/neko-peek.png" width="15" height="15" alt="" />
            <span id="phoneAgentLbl">Antigravity</span>
          </div>
          <div class="phone-bubble" id="phoneMsg1">
            Đã cập nhật xác thực phiên. Cần bạn duyệt lệnh chạy kiểm thử trên PC.
          </div>

          <div class="phone-agent-row">
            <img src="/neko-peek.png" width="15" height="15" alt="" />
            <span>NekoHub Desktop</span>
          </div>
          <div class="phone-bubble dark-reply">
            <div id="phoneMsg2" style="margin-bottom:6px;">
              <strong>pnpm test -- auth.spec.ts</strong><br />
              Đồng bộ trực tiếp từ desktop-pllo4hg.
            </div>
            <button type="button" class="phone-action-chip" id="phoneActionBtn" data-approved="false">
              Cho phép chạy
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Section 2: 3-Column Bento on Pure White (#F9F9FB cards) ─────── -->
    <section class="bento-section" id="features">
      <div class="rail">
        <div class="bento-grid">
          <article class="bento-card">
            <div>
              <h2>Cục bộ 100%</h2>
              <p>Dữ liệu không qua cloud</p>
            </div>
            <div class="flow-row" aria-label="PC kết nối Relay tới iPhone">
              <span class="flow-pill">PC</span>
              <span class="flow-arrow" aria-hidden="true">↔</span>
              <span class="flow-pill">Relay</span>
              <span class="flow-arrow" aria-hidden="true">↔</span>
              <span class="flow-pill">iPhone</span>
            </div>
          </article>

          <article class="bento-card">
            <div>
              <h2>Đa Harness</h2>
              <p>Hỗ trợ nhiều mô hình</p>
            </div>
            <div class="harness-wrap">
              <span class="harness-chip">Antigravity</span>
              <span class="harness-chip">Claude Code</span>
              <span class="harness-chip">Codex</span>
              <span class="harness-chip">OpenCode</span>
              <span class="harness-chip">Neko Core</span>
            </div>
          </article>

          <article class="bento-card">
            <div>
              <h2>Cài ẩn 1 chạm</h2>
              <p>Nhanh chóng &amp; bảo mật</p>
            </div>
            <div class="mini-setup" aria-label="Cửa sổ cài đặt NekoHubSetup.exe">
              <div class="mini-setup-head">
                <span>NekoHubSetup.exe</span>
                <span aria-hidden="true">×</span>
              </div>
              <div class="mini-setup-body">
                <img src="/neko-peek.png" width="38" height="38" alt="" />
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

    <!-- ── Section 3: Dark Contrast Band (#101115 + 38.4% Card) ────────── -->
    <section class="cloud-band" id="cloud">
      <div class="cloud-card">
        <img class="cloud-mascot" src="/neko-peek.png" width="58" height="58" alt="NekoHub" />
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

  <!-- ── Section 4: Sunlit Editorial Footer + Full-Height Debossed NekoHub ─ -->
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
            <li><a href="/download">Tài liệu</a></li>
            <li><a href="/download">Hướng dẫn</a></li>
            <li><a href="https://github.com/meiiie/neko-hub" target="_blank" rel="noopener">Cộng đồng</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Neko Core</h3>
          <ul>
            <li><a href="https://github.com/meiiie/neko-hub/releases" target="_blank" rel="noopener">Blog</a></li>
            <li><a href="/app">Liên hệ</a></li>
          </ul>
        </div>
      </div>

      <div class="made-by">made by Neko Core</div>
    </div>

    <div class="footer-monument" aria-hidden="true">
      <div class="monument-rail">
        <svg class="monument-svg" viewBox="0 0 1120 264" preserveAspectRatio="xMinYMax meet">
          <defs>
            <filter id="nekoLetterpress" x="-3%" y="-10%" width="106%" height="125%">
              <feDropShadow dx="0" dy="2.2" stdDeviation="0.5" flood-color="#ffffff" flood-opacity="0.95" />
              <feDropShadow dx="0" dy="-1.8" stdDeviation="1.2" flood-color="#111114" flood-opacity="0.11" />
            </filter>
          </defs>
          <text
            x="0"
            y="246"
            font-family="Inter, -apple-system, BlinkMacSystemFont, Segoe UI, system-ui, sans-serif"
            font-size="252"
            font-weight="700"
            letter-spacing="-7"
            fill="var(--deboss-fill)"
            stroke="var(--deboss-stroke)"
            stroke-width="1.6"
            filter="url(#nekoLetterpress)"
          >NekoHub</text>
        </svg>
      </div>
      <img class="monument-neko" src="/neko-peek.png" width="396" height="396" alt="" />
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

      // Interactive Harness switching directly inside the Desktop sidebar
      var HARNESS_SCENES = {
        antigravity: {
          title: 'Antigravity',
          model: 'Gemini 4 Neon · Sâu',
          prompt: 'Kiểm tra lại xác thực phiên trên máy chủ và chạy toàn bộ kiểm thử tự động giúp mình nhé.',
          intro: 'Đã kiểm tra luồng xác thực và chuẩn bị chạy bộ kiểm thử:',
          steps: ['Cập nhật xác minh token cục bộ (+42 -8)', 'Chạy kiểm thử tích hợp trên máy tính của bạn'],
          p1: 'Đã cập nhật xác thực phiên. Cần bạn duyệt lệnh chạy kiểm thử trên PC.',
          cmd: 'pnpm test -- auth.spec.ts'
        },
        claude: {
          title: 'Claude Code',
          model: 'Claude Opus 4.6',
          prompt: 'Rà soát toàn bộ module đồng bộ Rust và viết thêm unit test chống lặp phản hồi.',
          intro: 'Đã hoàn tất phân tích concurrency trong gravity-core:',
          steps: ['Thêm bộ đối chiếu đa bước live_item_covered_by_disk', 'Chạy cargo test --workspace (23/23 pass)'],
          p1: 'Claude Code đã vá xong sync.rs và chờ bạn duyệt chạy test.',
          cmd: 'cargo test --workspace'
        },
        codex: {
          title: 'Codex',
          model: 'GPT-5.3 Codex',
          prompt: 'Tối ưu tốc độ build release-fast và đóng gói bộ cài NekoHubSetup.exe.',
          intro: 'Đã tối ưu cấu hình biên dịch và kiểm tra kích thước nhị phân:',
          steps: ['Biên dịch NekoHubSetup.exe GDI+ (333 KB)', 'Xác nhận thanh tiến trình đơn điệu 0% → 100%'],
          p1: 'Codex đã build xong NekoHubSetup.exe và sẵn sàng kiểm chứng.',
          cmd: 'cargo build --release -p gravity-setup'
        },
        opencode: {
          title: 'OpenCode',
          model: 'OpenCode Local',
          prompt: 'Quét các file cấu hình và kiểm tra trạng thái cổng cục bộ 7420.',
          intro: 'Đã rà soát trạng thái dịch vụ nền trên máy tính:',
          steps: ['Cổng cục bộ 127.0.0.1:7420 trả về HTTP 200', 'Đường hầm Cloudflare hoạt động ổn định'],
          p1: 'OpenCode xác nhận toàn bộ dịch vụ đang chạy ổn định.',
          cmd: 'nekohub status'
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
          document.getElementById('phoneTopTitle').textContent = sc.title;
          document.getElementById('phoneAgentLbl').textContent = sc.title;
          document.getElementById('phoneMsg1').textContent = sc.p1;
          document.getElementById('phoneMsg2').innerHTML = '<strong>' + sc.cmd + '</strong><br />Đồng bộ trực tiếp từ desktop-pllo4hg.';
          var ab = document.getElementById('phoneActionBtn');
          ab.setAttribute('data-approved', 'false');
          ab.textContent = 'Cho phép chạy';
          document.getElementById('deskSyncState').textContent = '● Trực tuyến';
        });
      });

      document.getElementById('phoneActionBtn').addEventListener('click', function () {
        var done = this.getAttribute('data-approved') === 'true';
        if (done) {
          this.setAttribute('data-approved', 'false');
          this.textContent = 'Cho phép chạy';
          document.getElementById('deskSyncState').textContent = '● Trực tuyến';
        } else {
          this.setAttribute('data-approved', 'true');
          this.textContent = '✓ Đã duyệt · Đang chạy';
          document.getElementById('deskSyncState').textContent = '✓ Đã duyệt từ iPhone';
        }
      });

      // Live device hydration when visitor already has a Cloud Relay session cookie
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
</body>
</html>`;
}
