/**
 * Shared Paper Light visual design system, header, and sunlit carved-letterpress footer
 * used across every public NekoHub surface (`/`, `/download`, `/docs`, `/app`).
 */

export const NEKO_RELEASE_VERSION = 'v2.19.0';
export const NEKO_GITHUB_REPO = 'meiiie/neko-hub';
export const NEKO_GITHUB_URL = `https://github.com/${NEKO_GITHUB_REPO}`;

export interface SiteMeta {
  version: string;
  stars: number | null;
  setupSizeKb: number;
  repoUrl: string;
  releaseUrl: string;
}

export const DEFAULT_SITE_META: SiteMeta = {
  version: NEKO_RELEASE_VERSION,
  stars: null,
  setupSizeKb: 400,
  repoUrl: NEKO_GITHUB_URL,
  releaseUrl: `${NEKO_GITHUB_URL}/releases/latest`,
};

export function formatStarCount(stars: number | null): string {
  if (stars === null || !Number.isFinite(stars) || stars < 0) return '';
  if (stars >= 1000) return (stars / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(stars);
}

export function renderGitHubStarPill(meta: SiteMeta = DEFAULT_SITE_META, label = 'Star'): string {
  const count = formatStarCount(meta.stars);
  const countHtml = count ? `<span class="gh-star-count">${count}</span>` : '';
  return `<a class="gh-star-pill" href="${meta.repoUrl}" target="_blank" rel="noopener" aria-label="Tặng sao cho NekoHub trên GitHub${count ? ` (${count} sao)` : ''}">
    <svg class="gh-octo" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.16-.02-2.1-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.38-5.26 5.66.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
    <svg class="gh-star-ic" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z"/></svg>
    <span>${label}</span>${countHtml}
  </a>`;
}

export const SHARED_FONT_LINKS = `
  <link rel="icon" type="image/png" href="/neko-peek.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" />
`;

export const SHARED_CHROME_CSS = `
    :root {
      color-scheme: light;
      --rail: min(1080px, calc(100vw - clamp(28px, 6vw, 128px)));
      --header-h: 72px;
      --ease: cubic-bezier(0.16, 1, 0.3, 1);
      --ease-power: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);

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
      line-height: 1.5;
      overflow-x: hidden;
    }
    a { color: inherit; text-decoration: none; }
    button { font-family: inherit; cursor: pointer; }
    img { display: block; max-width: 100%; }
    code, pre { font-family: "JetBrains Mono", ui-monospace, Consolas, monospace; font-size-adjust: from-font; }
    button:focus-visible, a:focus-visible, input:focus-visible, summary:focus-visible {
      outline: 2px solid var(--blue);
      outline-offset: 2px;
    }

    .rail {
      width: var(--rail);
      max-width: calc(100% - 28px);
      margin-inline: auto;
    }

    /* Sticky 72px Header with scroll elevation */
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
    .site-header.is-scrolled, .docs-header.is-scrolled {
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
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
      transition: background-color 150ms var(--ease), border-color 150ms var(--ease), color 150ms var(--ease), box-shadow 180ms var(--ease), transform 140ms var(--ease-spring);
    }
    @media (prefers-reduced-motion: no-preference) {
      .btn:active { transform: scale(0.975); }
    }
    .btn-primary {
      background: var(--cta);
      color: var(--cta-ink);
      border: 1px solid rgba(0, 0, 0, 0.9);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 1px 2px rgba(17, 24, 39, 0.14);
    }
    @media (hover: hover) and (pointer: fine) {
      .btn-primary:hover {
        background: var(--cta-hover);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 6px 16px -6px rgba(17, 24, 39, 0.34);
      }
      .btn-secondary:hover {
        background: #f7f7f9;
        border-color: #cfd2dc;
        box-shadow: 0 4px 12px -6px rgba(17, 24, 39, 0.14);
      }
    }
    .btn-secondary {
      background: #ffffff;
      color: #18181b;
      border: 1px solid #e0e2e9;
      box-shadow: 0 1px 2px rgba(17, 24, 39, 0.03);
    }
    .btn-header { height: 36px; padding: 0 16px; font-size: 13px; }

    /* Tasteful Paper-Light GitHub Star Pill */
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
    .gh-star-ic {
      color: #eab308;
      transition: transform 240ms var(--ease-spring);
    }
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
      .gh-star-pill:hover {
        border-color: #d0d3de;
        background: #fafafc;
        box-shadow: 0 4px 12px -6px rgba(17, 24, 39, 0.14);
      }
      .gh-star-pill:hover .gh-star-ic { transform: scale(1.2) rotate(-12deg); }
    }
    @media (prefers-reduced-motion: no-preference) {
      .gh-star-pill:active { transform: scale(0.97); }
    }
    @media (max-width: 960px) {
      .header-right .gh-star-pill { display: none; }
    }

    .mobile-menu-btn {
      display: none;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      border-radius: 8px;
      border: 1px solid var(--card-border);
      background: #ffffff;
      color: var(--ink);
      touch-action: manipulation;
      transition: background-color 140ms var(--ease), border-color 140ms var(--ease), transform 140ms var(--ease-spring);
    }
    @media (prefers-reduced-motion: no-preference) {
      .mobile-menu-btn:active { transform: scale(0.94); }
    }
    #mobile-nav[popover], #docs-mobile-nav[popover] {
      position: fixed;
      inset: calc(var(--header-h) + 8px) 14px auto 14px;
      margin: 0 auto;
      padding: 10px;
      border-radius: 12px;
      border: 1px solid var(--card-border);
      background: rgba(255, 255, 255, 0.98);
      backdrop-filter: blur(12px);
      max-width: 380px;
      box-shadow: 0 22px 48px -12px rgba(17, 24, 39, 0.18);
      opacity: 0;
      transition-property: opacity, transform, display, overlay;
      transition-duration: 220ms;
      transition-timing-function: var(--ease-power);
      transition-behavior: allow-discrete;
    }
    @media (prefers-reduced-motion: no-preference) {
      #mobile-nav[popover], #docs-mobile-nav[popover] {
        transform: translateY(-8px) scale(0.975);
      }
    }
    #mobile-nav[popover]:popover-open, #docs-mobile-nav[popover]:popover-open {
      opacity: 1;
      @starting-style { opacity: 0; }
    }
    @media (prefers-reduced-motion: no-preference) {
      #mobile-nav[popover]:popover-open, #docs-mobile-nav[popover]:popover-open {
        transform: translateY(0) scale(1);
        @starting-style { transform: translateY(-8px) scale(0.975); }
      }
    }
    @media (prefers-reduced-motion: reduce) {
      #mobile-nav[popover], #docs-mobile-nav[popover] { transition-duration: 80ms; }
    }
    #mobile-nav ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 3px; }
    #mobile-nav a {
      display: flex;
      align-items: center;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 8px;
      font-size: 14.5px;
      font-weight: 500;
      transition: background-color 120ms var(--ease);
    }
    #mobile-nav a:hover, #mobile-nav a:active { background: var(--card-bg); }

    /* GSAP-signature Compositor Scroll-Reveal + Soft Spotlight + Toast + Back-to-Top */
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
          opacity 540ms var(--ease-power) calc(var(--stagger, 0) * 65ms),
          transform 620ms var(--ease-power) calc(var(--stagger, 0) * 65ms);
        will-change: auto;
      }
    }

    [data-spotlight] {
      position: relative;
      isolation: isolate;
    }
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
      letter-spacing: -0.01em;
      box-shadow: 0 14px 36px -8px rgba(17, 24, 39, 0.36);
      opacity: 0;
      pointer-events: none;
      transition: opacity 200ms var(--ease-power), transform 260ms var(--ease-spring);
    }
    .neko-toast.show {
      opacity: 1;
      transform: translate(-50%, 0) scale(1);
    }
    .neko-toast-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--ok);
      box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.22);
    }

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
    .neko-top-btn.show {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0) scale(1);
    }
    @media (hover: hover) and (pointer: fine) {
      .neko-top-btn:hover { border-color: #c7cad4; transform: translateY(-2px); }
    }

    @media (max-width: 820px) {
      :root { --header-h: 64px; }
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
      pointer-events: auto;
      transition: transform 340ms var(--ease-spring);
    }
    @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
      .monument-neko:hover { transform: rotate(-5.5deg) translateY(-6px) scale(1.02); }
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
    @media (max-width: 400px) {
      .footer-grid { gap: 18px 14px; }
      .footer-monument { height: 88px; }
      .monument-neko { right: -24px; bottom: -48px; width: 128px; height: 128px; }
    }
`;

export function renderSiteHeader(
  active: 'home' | 'download' | 'docs' | 'app',
  cta: { label: string; href: string; variant?: 'primary' | 'secondary' } = {
    label: 'Mở cổng Cloud',
    href: '/app',
    variant: 'primary',
  },
  meta: SiteMeta = DEFAULT_SITE_META
): string {
  const cur = (p: typeof active) => (active === p ? ' aria-current="page"' : '');
  const btnCls = cta.variant === 'secondary' ? 'btn btn-secondary btn-header' : 'btn btn-primary btn-header';
  const mobStars = formatStarCount(meta.stars);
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
        ${renderGitHubStarPill(meta)}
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
        <li><a href="/download">Tải xuống (${meta.version})</a></li>
        <li><a href="/docs">Tài liệu &amp; Hướng dẫn</a></li>
        <li><a href="/app">Cổng Cloud / Đăng nhập</a></li>
        <li><a href="${meta.repoUrl}" target="_blank" rel="noopener">★ GitHub (${mobStars ? `${mobStars} sao` : 'meiiie/neko-hub'})</a></li>
      </ul>
    </nav>
  </header>`;
}

export function renderSiteFooter(meta: SiteMeta = DEFAULT_SITE_META): string {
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
            <li><a href="${meta.repoUrl}" target="_blank" rel="noopener">GitHub${meta.stars !== null ? ` (★ ${formatStarCount(meta.stars)})` : ''}</a></li>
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

/**
 * Shared zero-dependency GSAP-caliber compositor motion & micro-interaction engine:
 * - Opt-in staggered viewport scroll reveals (`[data-reveal]`) respecting `prefers-reduced-motion`
 * - Scroll-linked header elevation + Floating Back-to-Top button
 * - Fine-pointer soft ambient card spotlight (`[data-spotlight]`)
 * - Global tactile Toast notification pill (`window.__nekoToast(msg)`)
 */
export function renderMotionChrome(scriptNonce = '', includeTopBtn = true): string {
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');
  const topBtnHtml = includeTopBtn
    ? `<button type="button" class="neko-top-btn" id="nekoTopBtn" aria-label="Cuộn lên đầu trang">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>
  </button>`
    : '';
  return `
  <div class="neko-toast" id="nekoToast" role="status" aria-live="polite" aria-atomic="true">
    <span class="neko-toast-dot" aria-hidden="true"></span>
    <span id="nekoToastText">Đã sao chép</span>
  </div>
  ${topBtnHtml}
  <script nonce="${safeNonce}">
    (function () {
      var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      var fine = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

      // Global calm tactile toast helper
      var toastTimer = null;
      window.__nekoToast = function (msg) {
        var el = document.getElementById("nekoToast");
        var txt = document.getElementById("nekoToastText");
        if (!el || !txt) return;
        txt.textContent = msg;
        el.classList.add("show");
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2200);
      };

      // Staggered viewport scroll reveals (always visible if reduced motion)
      var reveals = Array.prototype.slice.call(document.querySelectorAll("[data-reveal]"));
      if (!reduced && "IntersectionObserver" in window && reveals.length) {
        document.documentElement.classList.add("neko-motion");
        var vh = window.innerHeight || 900;
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-revealed");
              io.unobserve(entry.target);
            }
          });
        }, { rootMargin: "0px 0px -6% 0px", threshold: 0.04 });
        reveals.forEach(function (el) {
          var rect = el.getBoundingClientRect();
          if (rect.top < vh * 0.92) {
            requestAnimationFrame(function () { el.classList.add("is-revealed"); });
          } else {
            io.observe(el);
          }
        });
      } else {
        reveals.forEach(function (el) { el.classList.add("is-revealed"); });
      }

      // Header scroll shadow + Back-to-top button
      var hdr = document.querySelector(".site-header, .docs-header");
      var topBtn = document.getElementById("nekoTopBtn");
      var scrollTick = false;
      function onScroll() {
        scrollTick = false;
        var y = window.scrollY || 0;
        if (hdr) hdr.classList.toggle("is-scrolled", y > 10);
        if (topBtn) topBtn.classList.toggle("show", y > 460);
      }
      window.addEventListener("scroll", function () {
        if (!scrollTick) {
          scrollTick = true;
          requestAnimationFrame(onScroll);
        }
      }, { passive: true });
      onScroll();

      if (topBtn) {
        topBtn.addEventListener("click", function () {
          window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
        });
      }

      // Fine-pointer subtle ambient spotlight on cards
      if (fine) {
        document.querySelectorAll("[data-spotlight]").forEach(function (card) {
          card.addEventListener("pointermove", function (e) {
            var r = card.getBoundingClientRect();
            card.style.setProperty("--mx", (e.clientX - r.left).toFixed(1) + "px");
            card.style.setProperty("--my", (e.clientY - r.top).toFixed(1) + "px");
          }, { passive: true });
        });
      }
    })();
  </script>`;
}
