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
 * Calm Paper Light Cloud Sign-In & Machines Portal (`/app`, `/login`, `/pair`)
 * matching `portal_auth_concept` and our locked Concept 3 visual language:
 * - Pre-login: centered 408px architectural card with 3D Neko Peek, segmented Sign-in / Register,
 *   LAN download link, Zero-Trust trust strip, and `made by Neko Core` bottom anchor
 * - Post-login: live Cloud Machines dashboard (`GET /api/relay/devices`), 1-click Workspace launch,
 *   rename/revoke, `+ Thêm máy tính` auto-pair setup key (`POST /api/relay/setup-key`),
 *   `/pair?code=XXXX` CLI approval (`POST /api/relay/device-codes/approve`), and iPhone USB deep-link
 */
export function renderPortalHtml(
  origin: string,
  prefillCode = '',
  scriptNonce = '',
  meta: SiteMeta = DEFAULT_SITE_META
): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeCode = prefillCode.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');
  const mobStars = formatStarCount(meta.stars);

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="light" />
  <meta name="theme-color" content="#ffffff" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-title" content="NekoHub" />
  <title>NekoHub Cloud — Đăng nhập &amp; Quản lý máy tính</title>
  ${SHARED_FONT_LINKS}
  <style>
    ${SHARED_CHROME_CSS}

    body {
      background: #fafafb;
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
    }

    .portal-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: clamp(28px, 4vw, 52px) 18px clamp(32px, 4vw, 56px);
    }
    .portal-main.dash-mode {
      justify-content: flex-start;
    }

    /* ── Pre-Login Centered Architectural Auth Card (exact portal_auth_concept) ─ */
    .auth-card {
      width: 100%;
      max-width: 412px;
      background: #ffffff;
      border: 1px solid #e7e8ec;
      border-radius: 16px;
      padding: 32px 28px 26px;
      box-shadow:
        0 18px 46px -18px rgba(17, 24, 39, 0.10),
        0 2px 8px rgba(17, 24, 39, 0.03);
    }
    .auth-mascot {
      width: 66px;
      height: 66px;
      margin: 0 auto 14px;
      object-fit: contain;
    }
    .auth-card h1 {
      margin: 0;
      text-align: center;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: #111114;
    }
    .auth-sub {
      margin: 5px 0 22px;
      text-align: center;
      font-size: 13.5px;
      color: #6e707c;
    }

    /* Segmented Auth Switcher with Spring Sliding Pill */
    .seg-track {
      position: relative;
      display: grid;
      grid-template-columns: 1fr 1fr;
      padding: 3.5px;
      border-radius: 10px;
      background: #f3f4f6;
      margin-bottom: 20px;
      isolation: isolate;
    }
    .seg-track::before {
      content: "";
      position: absolute;
      top: 3.5px;
      bottom: 3.5px;
      left: 3.5px;
      width: calc(50% - 3.5px);
      border-radius: 7.5px;
      background: #ffffff;
      box-shadow: 0 1px 3px rgba(17, 24, 39, 0.10);
      z-index: 0;
      transition: transform 280ms var(--ease-spring);
    }
    .seg-track[data-mode="register"]::before {
      transform: translateX(100%);
    }
    .seg-btn {
      position: relative;
      z-index: 1;
      height: 36px;
      border: 0;
      border-radius: 7.5px;
      background: transparent;
      color: #6e707c;
      font-size: 13px;
      font-weight: 550;
      touch-action: manipulation;
      transition: color 160ms var(--ease);
    }
    .seg-btn[aria-selected="true"] {
      color: #111114;
      font-weight: 650;
    }

    .field { margin-bottom: 14px; }
    .field label {
      display: block;
      margin-bottom: 6px;
      font-size: 13px;
      font-weight: 600;
      color: #27272a;
    }
    .input-wrap { position: relative; }
    .text-input {
      width: 100%;
      height: 41px;
      padding: 0 13px;
      border-radius: 9px;
      border: 1px solid #dfe1e8;
      background: #fafafb;
      color: #111114;
      font-family: inherit;
      font-size: 13.5px;
      transition: border-color 120ms var(--ease), background-color 120ms var(--ease), box-shadow 120ms var(--ease);
    }
    .text-input:focus {
      outline: none;
      background: #ffffff;
      border-color: #111114;
      box-shadow: 0 0 0 3px rgba(17, 24, 39, 0.07);
    }
    .pw-toggle {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      width: 28px;
      height: 28px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #7c7e8c;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .pw-toggle:hover { color: #111114; background: #efeff3; }

    .btn-submit {
      width: 100%;
      height: 42px;
      margin-top: 6px;
      font-size: 14px;
    }
    .auth-err {
      margin: 0 0 14px;
      padding: 9px 12px;
      border-radius: 8px;
      background: var(--red-soft);
      border: 1px solid rgba(220, 38, 38, 0.22);
      color: #b91c1c;
      font-size: 12.5px;
      display: none;
    }
    .auth-err.show { display: block; }

    .auth-divider {
      height: 1px;
      background: #f0f1f5;
      margin: 20px 0 16px;
    }
    .auth-lan-row {
      text-align: center;
      font-size: 13px;
      color: #6e707c;
      margin-bottom: 16px;
    }
    .auth-lan-row a {
      color: #111114;
      font-weight: 600;
      text-decoration: none;
    }
    .auth-lan-row a:hover { text-decoration: underline; }

    .trust-strip {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 9px 12px;
      border-radius: 9px;
      border: 1px solid #eceef2;
      background: #fafafb;
      font-size: 11.5px;
      color: #6e707c;
    }
    .trust-strip svg { flex-shrink: 0; color: #7c7e8c; }

    /* ── Post-Login Machines Dashboard ───────────────────────────────────── */
    .dash-wrap {
      width: min(860px, 100%);
      margin-inline: auto;
      display: none;
      flex-direction: column;
      gap: 18px;
    }
    .dash-wrap.show { display: flex; }

    .dash-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .dash-head h1 {
      margin: 0;
      font-size: clamp(1.5rem, 2.5vw, 1.9rem);
      font-weight: 700;
      letter-spacing: -0.03em;
    }
    .dash-head p { margin: 3px 0 0; font-size: 13.5px; color: #6e707c; }
    .dash-head-actions { display: flex; flex-wrap: wrap; gap: 8px; }

    .panel-card {
      background: #ffffff;
      border: 1px solid #e7e8ec;
      border-radius: 14px;
      padding: 20px 22px;
      box-shadow: 0 2px 10px rgba(17, 24, 39, 0.03);
    }
    .panel-title-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .panel-title-row h2 {
      margin: 0;
      font-size: 15.5px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .dev-list { display: grid; gap: 10px; }
    .dev-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      border-radius: 11px;
      background: #f9f9fb;
      border: 1px solid #e9eaee;
    }
    .dev-meta { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .dev-name-row { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
    .dev-name { font-size: 14.5px; font-weight: 650; color: #111114; }
    .dev-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      background: var(--ok-soft);
      color: #059669;
    }
    .dev-pill.off { background: #efeff3; color: #7c7e8c; }
    .dev-sub { font-size: 12px; color: #7c7e8c; font-family: "JetBrains Mono", ui-monospace, monospace; }
    .dev-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
    .btn-xs { height: 32px; padding: 0 12px; font-size: 12.5px; border-radius: 7px; }
    .btn-danger {
      background: #ffffff;
      color: #dc2626;
      border: 1px solid rgba(220, 38, 38, 0.25);
    }
    .btn-danger:hover { background: var(--red-soft); }

    .empty-box {
      padding: 28px 18px;
      text-align: center;
      border-radius: 11px;
      border: 1px dashed #d8dae3;
      background: #fafafb;
      color: #6e707c;
      font-size: 13.5px;
    }

    /* Setup / Add PC & Approve Code Grid */
    .tools-grid {
      display: grid;
      grid-template-columns: 1.35fr 0.95fr;
      gap: 16px;
    }
    .code-box {
      margin-top: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid #e4e6ec;
      background: #f8f8fa;
      font-size: 12px;
      overflow-x: auto;
    }
    .code-box code { white-space: nowrap; }
    .inline-form {
      display: flex;
      gap: 8px;
      margin-top: 10px;
    }
    .inline-form .text-input { height: 38px; text-transform: uppercase; font-family: "JetBrains Mono", monospace; letter-spacing: 0.08em; }

    .pair-banner {
      display: none;
      padding: 16px 18px;
      border-radius: 12px;
      background: #eef4ff;
      border: 1px solid #c7dbff;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      flex-wrap: wrap;
    }
    .pair-banner.show { display: flex; }

    /* Quiet bottom signature (exact portal_auth_concept) */
    .portal-foot {
      padding: 16px 18px 22px;
      text-align: center;
      font-size: 12px;
      color: #8a8c99;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }
    .portal-foot strong {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: #4b4d5a;
      font-weight: 600;
    }

    @media (max-width: 780px) {
      .tools-grid { grid-template-columns: 1fr; }
      #userChip { display: none !important; }
    }
    @media (max-width: 440px) {
      .portal-main { padding: 20px 14px 28px; }
      .auth-card { padding: 24px 18px 20px; border-radius: 14px; }
      .text-input { height: 44px; font-size: 16px; }
      .btn-submit { height: 44px; }
      .panel-card { padding: 16px; }
      .dev-row { padding: 13px; }
      .dev-actions { width: 100%; }
      .dev-actions .btn-primary { flex: 1; }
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
          <li><a href="/">Trang chủ</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/download">Tải xuống</a></li>
          <li class="nav-dot" aria-hidden="true">·</li>
          <li><a href="/docs">Tài liệu</a></li>
        </ul>
      </nav>

      <div class="header-right">
        ${renderGitHubStarPill(meta)}
        <span id="userChip" style="display:none;font-size:12.5px;color:#6e707c;"></span>
        <button type="button" class="btn btn-secondary btn-header" id="btnLogout" style="display:none;">Đăng xuất</button>
        <a class="btn btn-secondary btn-header" id="headerDlBtn" href="/download">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
          <span>Tải cho Windows</span>
        </a>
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
        <li><a href="${meta.repoUrl}" target="_blank" rel="noopener">★ GitHub (${mobStars ? `${mobStars} sao` : 'meiiie/neko-hub'})</a></li>
        <li id="mobileLogoutWrap" style="display:none;margin-top:6px;">
          <button type="button" class="btn btn-secondary" id="btnMobileLogout" style="width:100%;height:38px;">Đăng xuất</button>
        </li>
      </ul>
    </nav>
  </header>

  <main class="portal-main" id="portalMain">
    <!-- ── State 1: Centered Architectural Sign-In / Register Card ────────── -->
    <section class="auth-card" id="authSection" data-reveal aria-label="Đăng nhập NekoHub Cloud">
      <img class="auth-mascot" src="/neko-peek.png" width="66" height="66" alt="NekoHub" />
      <h1 id="authHeading">Chào mừng đến với NekoHub</h1>
      <p class="auth-sub" id="authSub">Đăng nhập để kết nối tới các máy tính của bạn</p>

      <div class="seg-track" id="segTrack" data-mode="login" role="tablist" aria-label="Chế độ tài khoản">
        <button type="button" class="seg-btn" role="tab" id="tabLogin" aria-selected="true">Đăng nhập</button>
        <button type="button" class="seg-btn" role="tab" id="tabRegister" aria-selected="false">Tạo tài khoản</button>
      </div>

      <div class="auth-err" id="authError" role="alert"></div>

      <form id="authForm" method="POST" action="/api/relay/auth/login" novalidate>
        <div class="field" id="nameField" style="display:none;">
          <label for="inpName">Tên hiển thị</label>
          <input class="text-input" id="inpName" name="displayName" type="text" placeholder="Nguyễn Văn A" autocomplete="name" />
        </div>
        <div class="field">
          <label for="inpEmail">Email</label>
          <input class="text-input" id="inpEmail" name="email" type="email" placeholder="you@example.com" autocomplete="username" required />
        </div>
        <div class="field">
          <label for="inpPassword">Mật khẩu</label>
          <div class="input-wrap">
            <input class="text-input" id="inpPassword" name="password" type="password" placeholder="Tối thiểu 8 ký tự" autocomplete="current-password" style="padding-right:40px;" required />
            <button type="button" class="pw-toggle" id="btnTogglePw" aria-label="Hiện hoặc ẩn mật khẩu">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
              </svg>
            </button>
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-submit" id="btnAuthSubmit">Đăng nhập</button>
      </form>

      <div class="auth-divider"></div>

      <div class="auth-lan-row">
        Chỉ dùng mạng LAN cục bộ? <a href="/download">Tải bản cài đặt →</a>
      </div>

      <div class="trust-strip">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
        </svg>
        <span>Tài khoản riêng cô lập theo người dùng để điều khiển PC qua 4G/5G · Mã nguồn giữ 100% cục bộ</span>
      </div>
    </section>

    <!-- ── State 2: Authenticated Cloud Machines Dashboard ──────────────── -->
    <section class="dash-wrap" id="dashSection" aria-label="Bảng điều khiển máy tính">
      <div class="pair-banner" id="pairBanner">
        <div>
          <strong style="font-size:14px;color:#111114;">Phê duyệt ghép nối máy tính mới</strong>
          <div style="font-size:12.5px;color:#3f4b66;">Mã xác thực từ CLI: <code id="bannerCode" style="font-weight:700;">${safeCode}</code></div>
        </div>
        <button type="button" class="btn btn-primary btn-xs" id="btnApproveBanner">Phê duyệt ngay</button>
      </div>

      <div class="dash-head">
        <div>
          <h1>Máy tính của bạn</h1>
          <p>Chọn máy đang trực tuyến để mở thẳng Workspace AI trên trình duyệt hoặc iPhone.</p>
        </div>
        <div class="dash-head-actions">
          <button type="button" class="btn btn-secondary btn-xs" id="btnRefreshDevices">Làm mới</button>
          <a class="btn btn-secondary btn-xs" id="btnIosInstallLink" href="/download#ios">Cài App iPhone</a>
          <button type="button" class="btn btn-primary btn-xs" id="btnIssueKey">+ Tạo bộ cài tự ghép</button>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-title-row">
          <h2>Thiết bị đã ghép nối</h2>
          <span id="deviceCountLbl" style="font-size:12.5px;color:#7c7e8c;">Đang tải...</span>
        </div>
        <div class="dev-list" id="deviceList"></div>
      </div>

      <div class="tools-grid">
        <div class="panel-card">
          <div class="panel-title-row">
            <h2>Thêm máy tính mới (tự động ghép tài khoản)</h2>
          </div>
          <p style="margin:0 0 12px;font-size:13px;color:#6e707c;">
            Tạo khóa ghép 1 lần để tải bộ cài Windows tự kết nối vào tài khoản này hoặc dán 1 dòng vào Terminal.
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <a class="btn btn-primary btn-xs" id="btnOpenDesktopPair" style="display:none;" href="#">Mở &amp; tự ghép NekoHub Desktop</a>
            <a class="btn btn-primary btn-xs" id="btnDownloadAutoCmd" href="/dl/setup">Tải NekoHubSetup.exe</a>
            <button type="button" class="btn btn-secondary btn-xs" id="btnGenKeyInline">Cấp khóa tự ghép mới</button>
          </div>
          <div id="setupKeyBox" style="display:none;">
            <div class="code-box">
              <code id="setupWinCmd"></code>
              <button type="button" class="btn btn-secondary btn-xs" id="btnCopyWin">Sao chép</button>
            </div>
            <div class="code-box">
              <code id="setupUnixCmd"></code>
              <button type="button" class="btn btn-secondary btn-xs" id="btnCopyUnix">Sao chép</button>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-title-row">
            <h2>Nhập mã từ <code style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:13px;font-weight:500;background:#f3f4f7;padding:2px 7px;border-radius:6px;border:1px solid #e7e8ee;">nekohub login</code></h2>
          </div>
          <p style="margin:0;font-size:13px;color:#6e707c;">
            Nếu đã cài sẵn NekoHub trên PC, chạy <code style="background:#f3f4f7;padding:1px 5px;border-radius:4px;">nekohub login</code> rồi nhập mã 6 ký tự vào đây.
          </p>
          <form class="inline-form" id="codeApproveForm">
            <input class="text-input" id="inpPairCode" placeholder="ABCD-1234" value="${safeCode}" maxlength="16" />
            <button type="submit" class="btn btn-primary btn-xs" style="height:38px;">Ghép</button>
          </form>
          <div id="codeMsg" style="margin-top:8px;font-size:12.5px;color:#6e707c;"></div>
        </div>
      </div>
    </section>
  </main>

  <footer class="portal-foot">
    <span>made by</span>
    <strong>
      <img src="/neko-peek.png" width="16" height="16" alt="" />
      <span>Neko Core</span>
    </strong>
  </footer>

  <script nonce="${safeNonce}">
    (function () {
      var ORIGIN = "${safeOrigin}";
      var PREFILL = "${safeCode}";
      var authMode = "login";
      var pollTimer = null;

      function $(id) { return document.getElementById(id); }
      function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
          return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
      }

      function setMode(mode) {
        authMode = mode;
        var isReg = mode === "register";
        if ($("segTrack")) $("segTrack").setAttribute("data-mode", isReg ? "register" : "login");
        $("tabLogin").setAttribute("aria-selected", String(!isReg));
        $("tabRegister").setAttribute("aria-selected", String(isReg));
        $("nameField").style.display = isReg ? "" : "none";
        $("inpPassword").setAttribute("autocomplete", isReg ? "new-password" : "current-password");
        $("authHeading").textContent = isReg ? "Tạo tài khoản NekoHub" : "Chào mừng đến với NekoHub";
        $("authSub").textContent = isReg
          ? "Kết nối an toàn mọi máy tính AI của bạn từ điện thoại"
          : "Đăng nhập để kết nối tới các máy tính của bạn";
        $("btnAuthSubmit").textContent = isReg ? "Tạo tài khoản" : "Đăng nhập";
        $("authForm").setAttribute("action", isReg ? "/api/relay/auth/register" : "/api/relay/auth/login");
        $("authError").classList.remove("show");
      }

      $("tabLogin").addEventListener("click", function () { setMode("login"); });
      $("tabRegister").addEventListener("click", function () { setMode("register"); });

      $("btnTogglePw").addEventListener("click", function () {
        var inp = $("inpPassword");
        inp.type = inp.type === "password" ? "text" : "password";
      });

      function showAuthErr(msg) {
        var el = $("authError");
        el.textContent = msg;
        el.classList.add("show");
      }

      $("authForm").addEventListener("submit", async function (e) {
        e.preventDefault();
        $("authError").classList.remove("show");
        var email = ($("inpEmail").value || "").trim();
        var password = $("inpPassword").value || "";
        var displayName = ($("inpName").value || "").trim();
        if (!email || password.length < 8) {
          showAuthErr("Vui lòng nhập email hợp lệ và mật khẩu tối thiểu 8 ký tự.");
          return;
        }
        var btn = $("btnAuthSubmit");
        btn.disabled = true;
        btn.textContent = "Đang xử lý...";
        try {
          var endpoint = authMode === "register" ? "/api/relay/auth/register" : "/api/relay/auth/login";
          var res = await fetch(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: email, password: password, displayName: displayName }),
          });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            showAuthErr(data.error || "Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.");
            return;
          }
          enterDashboard(data.user || { email: email });
        } catch {
          showAuthErr("Không thể kết nối tới máy chủ Cloud Relay.");
        } finally {
          btn.disabled = false;
          setMode(authMode);
        }
      });

      async function loadDevices() {
        try {
          var res = await fetch("/api/relay/devices", { credentials: "include" });
          if (res.status === 401) {
            exitDashboard();
            return;
          }
          var data = await res.json();
          var list = Array.isArray(data.devices) ? data.devices : [];
          $("deviceCountLbl").textContent = list.length + " thiết bị";

          var primary = list.find(function (d) { return d.online; }) || list[0];
          if (primary) {
            $("btnIosInstallLink").href = "/d/" + encodeURIComponent(primary.id) + "/?action=install-ios";
          }

          if (!list.length) {
            $("deviceList").innerHTML =
              '<div class="empty-box"><strong>Chào mừng bạn tới NekoHub Cloud!</strong><br/>Tài khoản của bạn được cô lập hoàn toàn cho riêng bạn để điều khiển 1 hoặc nhiều máy tính từ iPhone qua 4G/5G.<br/>Bấm <strong>+ Tạo bộ cài tự ghép</strong> phía trên (hoặc chạy <code>nekohub login</code> trên PC) để kết nối máy đầu tiên trong 15 giây.</div>';
            return;
          }

          $("deviceList").innerHTML = list.map(function (d) {
            var online = Boolean(d.online);
            return '<div class="dev-row">' +
              '<div class="dev-meta">' +
                '<div class="dev-name-row">' +
                  '<span class="dev-name">' + esc(d.name || d.id) + '</span>' +
                  '<span class="dev-pill' + (online ? '' : ' off') + '">' + (online ? '● Trực tuyến' : '○ Ngoại tuyến') + '</span>' +
                '</div>' +
                '<span class="dev-sub">' + esc(d.platform || ((d.os || 'pc') + ' · ' + (d.arch || 'x64'))) + '</span>' +
              '</div>' +
              '<div class="dev-actions">' +
                '<a class="btn btn-primary btn-xs" href="/d/' + encodeURIComponent(d.id) + '/">Mở Workspace</a>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-rename="' + esc(d.id) + '" data-cur="' + esc(d.name || '') + '">Đổi tên</button>' +
                '<button type="button" class="btn btn-danger btn-xs" data-revoke="' + esc(d.id) + '">Gỡ</button>' +
              '</div>' +
            '</div>';
          }).join('');

          $("deviceList").querySelectorAll("[data-rename]").forEach(function (b) {
            b.addEventListener("click", async function () {
              var id = b.getAttribute("data-rename");
              var cur = b.getAttribute("data-cur") || "";
              var next = window.prompt("Nhập tên mới cho máy tính:", cur);
              if (!next || !next.trim()) return;
              await fetch("/api/relay/devices/" + encodeURIComponent(id), {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: next.trim() }),
              });
              loadDevices();
            });
          });
          $("deviceList").querySelectorAll("[data-revoke]").forEach(function (b) {
            b.addEventListener("click", async function () {
              var id = b.getAttribute("data-revoke");
              if (!window.confirm("Ngắt kết nối và gỡ thiết bị này khỏi tài khoản?")) return;
              await fetch("/api/relay/devices/" + encodeURIComponent(id), { method: "DELETE" });
              loadDevices();
            });
          });
        } catch {}
      }

      async function generateSetupKey() {
        try {
          var res = await fetch("/api/relay/setup-key", { method: "POST", credentials: "include" });
          if (!res.ok) return;
          var data = await res.json();
          $("setupWinCmd").textContent = data.windowsCmd || ("irm \\"" + ORIGIN + "/install.ps1?key=" + data.key + "\\" | iex");
          $("setupUnixCmd").textContent = data.unixCmd || ("curl -fsSL \\"" + ORIGIN + "/install.sh?key=" + data.key + "\\" | sh");
          if (data.key && $("btnOpenDesktopPair")) {
            $("btnOpenDesktopPair").href =
              "nekohub://pair?key=" + encodeURIComponent(data.key) + "&relay=" + encodeURIComponent(ORIGIN);
            $("btnOpenDesktopPair").style.display = "inline-flex";
          }
          if (data.windowsSetupCmdUrl) {
            $("btnDownloadAutoCmd").href = data.windowsSetupCmdUrl;
            $("btnDownloadAutoCmd").textContent = "Tải NekoHub-Setup.cmd (Tự ghép)";
            $("btnDownloadAutoCmd").classList.remove("btn-primary");
            $("btnDownloadAutoCmd").classList.add("btn-secondary");
          }
          $("setupKeyBox").style.display = "block";
          if (window.__nekoToast) window.__nekoToast("Đã cấp khóa tự ghép mới (hiệu lực 15 phút) ✓");
        } catch {}
      }

      async function approveCode(rawCode) {
        var code = (rawCode || "").trim().toUpperCase();
        if (!code) return;
        $("codeMsg").textContent = "Đang phê duyệt mã " + code + "...";
        try {
          var res = await fetch("/api/relay/device-codes/approve", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code: code }),
          });
          var data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            $("codeMsg").textContent = data.error || "Mã không hợp lệ hoặc đã hết hạn.";
            return;
          }
          $("codeMsg").textContent = "✓ Đã ghép thành công máy tính vào tài khoản!";
          $("pairBanner").classList.remove("show");
          $("inpPairCode").value = "";
          loadDevices();
        } catch {
          $("codeMsg").textContent = "Lỗi kết nối khi phê duyệt mã.";
        }
      }

      function enterDashboard(user) {
        $("portalMain").classList.add("dash-mode");
        $("authSection").style.display = "none";
        $("dashSection").classList.add("show");
        $("headerDlBtn").style.display = "none";
        $("btnLogout").style.display = "";
        $("mobileLogoutWrap").style.display = "";
        $("userChip").style.display = "";
        $("userChip").textContent = (user && user.email) || "";
        if (PREFILL) $("pairBanner").classList.add("show");
        loadDevices();
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(loadDevices, 8000);
      }

      function exitDashboard() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        $("portalMain").classList.remove("dash-mode");
        $("authSection").style.display = "";
        $("dashSection").classList.remove("show");
        $("headerDlBtn").style.display = "";
        $("btnLogout").style.display = "none";
        $("mobileLogoutWrap").style.display = "none";
        $("userChip").style.display = "none";
      }

      async function doLogout() {
        await fetch("/api/relay/auth/logout", { method: "POST" }).catch(function () {});
        exitDashboard();
      }
      $("btnLogout").addEventListener("click", doLogout);
      $("btnMobileLogout").addEventListener("click", doLogout);
      $("btnRefreshDevices").addEventListener("click", function () {
        loadDevices();
        if (window.__nekoToast) window.__nekoToast("Đang cập nhật danh sách thiết bị...");
      });
      $("btnIssueKey").addEventListener("click", generateSetupKey);
      $("btnGenKeyInline").addEventListener("click", generateSetupKey);
      $("btnApproveBanner").addEventListener("click", function () { approveCode(PREFILL); });
      $("codeApproveForm").addEventListener("submit", function (e) {
        e.preventDefault();
        approveCode($("inpPairCode").value);
      });
      $("btnCopyWin").addEventListener("click", function () {
        navigator.clipboard.writeText($("setupWinCmd").textContent || "").catch(function () {});
        $("btnCopyWin").textContent = "Đã chép ✓";
        if (window.__nekoToast) window.__nekoToast("Đã sao chép lệnh Windows ✓");
        setTimeout(function () { $("btnCopyWin").textContent = "Sao chép"; }, 1400);
      });
      $("btnCopyUnix").addEventListener("click", function () {
        navigator.clipboard.writeText($("setupUnixCmd").textContent || "").catch(function () {});
        $("btnCopyUnix").textContent = "Đã chép ✓";
        if (window.__nekoToast) window.__nekoToast("Đã sao chép lệnh macOS/Linux ✓");
        setTimeout(function () { $("btnCopyUnix").textContent = "Sao chép"; }, 1400);
      });

      // Hydrate session on load
      fetch("/api/relay/session", { credentials: "include" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (sess) {
          if (sess && sess.authenticated) enterDashboard(sess.user);
        })
        .catch(function () {});
    })();
  </script>
  ${renderMotionChrome(safeNonce, false)}
</body>
</html>`;
}
