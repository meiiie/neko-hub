/**
 * Shared Paper Light visual design system, header, and sunlit carved-letterpress footer
 * used across every public NekoHub surface (`/`, `/download`, `/docs`, `/app`).
 */

export const NEKO_RELEASE_VERSION = 'v2.17.0';

export const SHARED_FONT_LINKS = `
  <link rel="icon" type="image/png" href="/neko-peek.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" />
`;

export const SHARED_CHROME_CSS = `
    :root {
      color-scheme: light;
      --rail: min(1080px, 75vw);
      --header-h: 72px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);

      --bg: #ffffff;
      --bg-subtle: #fafafb;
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
      --blue-soft: #eef4ff;
      --red: #dc2626;
      --red-soft: rgba(220, 38, 38, 0.08);
      --warm-tip-bg: #fbf8f1;
      --warm-tip-border: #ece4d3;
      --footer-bg: #f4f3ef;
      --deboss-fill: #eae9e3;
    }

    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      min-height: 100dvh;
      background: var(--bg);
      color: var(--ink);
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      font-feature-settings: "cv02", "cv03", "cv04", "cv11";
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
      line-height: 1.5;
      overflow-x: hidden;
    }
    a { color: inherit; text-decoration: none; }
    button { font-family: inherit; cursor: pointer; }
    img { display: block; max-width: 100%; }
    code, pre { font-family: "JetBrains Mono", ui-monospace, Consolas, monospace; }
    button:focus-visible, a:focus-visible, input:focus-visible, summary:focus-visible {
      outline: 2px solid var(--blue);
      outline-offset: 2px;
    }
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

    /* Sticky 72px Header */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 40;
      height: var(--header-h);
      background: rgba(255, 255, 255, 0.94);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid #f0f0f2;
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
    .brand img { width: 34px; height: 34px; object-fit: contain; }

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
      color: #4b4d58;
    }
    .nav-dot { color: #c4c6cf; user-select: none; }
    .nav-links a {
      padding: 4px 6px;
      border-radius: 6px;
      transition: color 120ms var(--ease);
      white-space: nowrap;
    }
    .nav-links a:hover { color: #111114; }
    .nav-links a[aria-current="page"] {
      color: #111114;
      font-weight: 650;
    }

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
      transition: background-color 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease), box-shadow 140ms var(--ease);
    }
    .btn-primary {
      background: var(--cta);
      color: var(--cta-ink);
      border: 1px solid rgba(0, 0, 0, 0.9);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 1px 2px rgba(17, 24, 39, 0.14);
    }
    .btn-primary:hover { background: var(--cta-hover); }
    .btn-secondary {
      background: #ffffff;
      color: #18181b;
      border: 1px solid #e0e2e9;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.03);
    }
    .btn-secondary:hover { background: #f7f7f9; border-color: #cfd2dc; }
    .btn-header { height: 36px; padding: 0 16px; font-size: 13px; }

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

    /* Sunlit Carved Letterpress Footer */
    .site-footer {
      position: relative;
      background:
        radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255, 255, 255, 0.55), transparent 70%),
        var(--footer-bg);
      padding-top: clamp(40px, 3.9vw, 54px);
      overflow: hidden;
    }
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
`;

export function renderSiteHeader(
  active: 'home' | 'download' | 'docs' | 'app',
  cta: { label: string; href: string; variant?: 'primary' | 'secondary' } = {
    label: 'Mở cổng Cloud',
    href: '/app',
    variant: 'primary',
  }
): string {
  const cur = (p: typeof active) => (active === p ? ' aria-current="page"' : '');
  const btnCls = cta.variant === 'secondary' ? 'btn btn-secondary btn-header' : 'btn btn-primary btn-header';
  return `
  <header class="site-header">
    <div class="rail header-inner">
      <a class="brand" href="/">
        <img src="/neko-peek.png" width="34" height="34" alt="" />
        <span>NekoHub</span>
      </a>

      <nav aria-label="Điều hướng chính">
        <ul class="nav-links">
          <li><a href="/#features"${cur('home')}>Tính năng</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/download"${cur('download')}>Tải xuống</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/docs"${cur('docs')}>Tài liệu</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/app" id="navPortalLink"${cur('app')}>Đăng nhập</a></li>
        </ul>
      </nav>

      <div class="header-right">
        <a class="${btnCls}" id="headerCta" href="${cta.href}">${cta.label}</a>
        <button type="button" class="mobile-menu-btn" popovertarget="mobile-nav" aria-label="Mở menu">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16"></path>
          </svg>
        </button>
      </div>
    </div>

    <nav id="mobile-nav" popover="auto" aria-label="Menu di động">
      <ul>
        <li><a href="/">Trang chủ</a></li>
        <li><a href="/download">Tải xuống</a></li>
        <li><a href="/docs">Tài liệu &amp; Hướng dẫn</a></li>
        <li><a href="/app">Cổng Cloud / Đăng nhập</a></li>
      </ul>
    </nav>
  </header>`;
}

export function renderSiteFooter(): string {
  return `
  <footer class="site-footer">
    <div class="rail">
      <div class="footer-grid">
        <div class="footer-col">
          <h3>Sản phẩm</h3>
          <ul>
            <li><a href="/#features">Tính năng</a></li>
            <li><a href="/download">Tải xuống</a></li>
            <li><a href="/app">Đăng nhập</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Tải xuống</h3>
          <ul>
            <li><a href="/download#windows">Windows (.exe)</a></li>
            <li><a href="/download#macos">macOS · Linux</a></li>
            <li><a href="/download#ios">iPhone (.ipa / PWA)</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Tài nguyên</h3>
          <ul>
            <li><a href="/docs">Tài liệu</a></li>
            <li><a href="/docs#install">Hướng dẫn cài đặt</a></li>
            <li><a href="/docs#troubleshooting">Khắc phục sự cố</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Neko Core</h3>
          <ul>
            <li><a href="/docs#blog">Playbooks &amp; Blog</a></li>
            <li><a href="https://github.com/meiiie/neko-hub" target="_blank" rel="noopener">GitHub</a></li>
            <li><a href="https://github.com/meiiie/neko-hub/releases" target="_blank" rel="noopener">Phát hành ${NEKO_RELEASE_VERSION}</a></li>
          </ul>
        </div>
      </div>

      <div class="made-by">made by Neko Core</div>
    </div>

    <div class="footer-monument" aria-hidden="true">
      <div class="monument-rail">
        <svg class="monument-svg" viewBox="0 0 1120 264" preserveAspectRatio="xMinYMax meet">
          <defs>
            <filter id="nekoCarved" x="-4%" y="-10%" width="108%" height="130%">
              <feDropShadow in="SourceGraphic" dx="0" dy="2.2" stdDeviation="0.5" flood-color="#ffffff" flood-opacity="0.96" result="litBase" />
              <feFlood flood-color="#18181b" flood-opacity="0.22" result="recessTint" />
              <feComposite in="recessTint" in2="SourceAlpha" operator="out" result="invMask" />
              <feOffset in="invMask" dx="0" dy="4.2" result="shiftedMask" />
              <feGaussianBlur in="shiftedMask" stdDeviation="2.8" result="softMask" />
              <feComposite in="softMask" in2="SourceAlpha" operator="in" result="innerShadow" />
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
  </footer>`;
}
