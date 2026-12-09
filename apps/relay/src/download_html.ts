import {
  DEFAULT_SITE_META,
  SHARED_CHROME_CSS,
  SHARED_FONT_LINKS,
  type SiteMeta,
  renderGitHubStarPill,
  renderMotionChrome,
  renderSiteFooter,
  renderSiteHeader,
} from './shared_chrome';

/**
 * Cohesive NekoHub Download Studio (`/download`) matching our locked Concept 3 Paper Light system
 * and `download_page_concept` layout:
 * - Unified 72px header + 1080px Swiss rail + Inter typography
 * - Auto-detected capsule OS pills (`Windows | macOS | Linux | iPhone`)
 * - 2-column #F9F9FB feature card with live miniature `NekoHubSetup.exe` GDI+ preview
 * - Collapsible CLI 1-liner (`<details>`) + 3 numbered 15-second setup step cards
 * - Shared sunlit `#F4F3EF` carved letterpress `NekoHub` footer
 */
export function renderDownloadHtml(
  origin: string,
  scriptNonce = '',
  meta: SiteMeta = DEFAULT_SITE_META
): string {
  const safeOrigin = origin.replace(/"/g, '&quot;');
  const safeNonce = scriptNonce.replace(/[^A-Za-z0-9+/=_-]/g, '');
  const ver = meta.version;
  const sizeKb = meta.setupSizeKb;

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="color-scheme" content="light" />
  <meta name="theme-color" content="#ffffff" />
  <meta name="description" content="Tải xuống NekoHub ${ver} cho Windows, macOS, Linux và iPhone. Cài ẩn 1 chạm không cần dòng lệnh." />
  <title>Tải xuống NekoHub — ${ver}</title>
  ${SHARED_FONT_LINKS}
  <style>
    ${SHARED_CHROME_CSS}

    .dl-main {
      padding: clamp(44px, 5vw, 68px) 0 clamp(60px, 7vw, 88px);
    }

    .dl-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .dl-title-group {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .dl-title-group h1 {
      margin: 0;
      font-size: clamp(2rem, 3.8vw, 3rem);
      font-weight: 700;
      letter-spacing: -0.04em;
      line-height: 1.08;
      color: #111114;
    }
    .ver-pill {
      display: inline-flex;
      align-items: center;
      padding: 4px 11px;
      border-radius: 999px;
      background: var(--blue-soft);
      color: var(--blue);
      font-size: 13px;
      font-weight: 600;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-variant-numeric: tabular-nums;
    }
    .prev-rel-btn {
      height: 36px;
      padding: 0 15px;
      border-radius: 8px;
      font-size: 13px;
    }

    /* Full-capsule platform switcher pills */
    .os-pills {
      margin-top: 26px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .os-pill {
      height: 38px;
      padding: 0 20px;
      border-radius: 999px;
      border: 1px solid var(--pill-border);
      background: #ffffff;
      color: #383842;
      font-size: 13.5px;
      font-weight: 550;
      touch-action: manipulation;
      transition: background-color 150ms var(--ease), color 150ms var(--ease), border-color 150ms var(--ease), transform 140ms var(--ease-spring), box-shadow 160ms var(--ease);
    }
    @media (prefers-reduced-motion: no-preference) {
      .os-pill:active { transform: scale(0.96); }
    }
    @media (hover: hover) and (pointer: fine) {
      .os-pill:hover { border-color: #cfd2dc; color: #111114; }
    }
    .os-pill[aria-selected="true"] {
      background: var(--cta);
      border-color: var(--cta);
      color: #ffffff;
      font-weight: 600;
      box-shadow: 0 4px 12px -4px rgba(17, 24, 39, 0.28);
    }

    /* Main 2-column download showcase card */
    .dl-panel { display: none; margin-top: 22px; }
    .dl-panel.active { display: block; }
    @media (prefers-reduced-motion: no-preference) {
      .dl-panel.active {
        animation: panelIn 280ms var(--ease-power) both;
      }
    }
    @keyframes panelIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .dl-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 14px;
      padding: clamp(24px, 3vw, 36px);
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.95fr);
      align-items: center;
      gap: clamp(24px, 3.6vw, 44px);
    }
    .dl-card h2 {
      margin: 0;
      font-size: clamp(20px, 2vw, 24px);
      font-weight: 700;
      letter-spacing: -0.028em;
      color: #111114;
    }
    .dl-card-sub {
      margin: 7px 0 0;
      font-size: 14.5px;
      color: #656774;
      line-height: 1.55;
      max-width: 520px;
    }
    .dl-cta-row {
      margin-top: 22px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn-dl {
      height: 42px;
      padding: 0 20px;
      font-size: 13.5px;
    }
    .dl-meta {
      margin-top: 16px;
      font-size: 12.5px;
      color: #828492;
      font-variant-numeric: tabular-nums;
    }

    /* Collapsible CLI Accordion */
    details.cli-acc {
      margin-top: 22px;
      padding-top: 16px;
      border-top: 1px solid #e7e8ee;
    }
    details.cli-acc summary {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 13px;
      font-weight: 550;
      color: #4b4d5a;
      cursor: pointer;
      list-style: none;
    }
    details.cli-acc summary::-webkit-details-marker { display: none; }
    details.cli-acc summary:hover { color: #111114; }
    .cli-chevron {
      transition: transform 150ms var(--ease);
      color: #7c7e8c;
    }
    details.cli-acc[open] .cli-chevron { transform: rotate(90deg); }

    .code-row {
      margin-top: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px 10px 14px;
      border-radius: 9px;
      border: 1px solid #e4e6ec;
      background: #ffffff;
      font-size: 12.5px;
      color: #18181b;
      overflow-x: auto;
    }
    .code-row code { white-space: nowrap; }
    .copy-btn {
      flex-shrink: 0;
      height: 28px;
      padding: 0 11px;
      border-radius: 6px;
      border: 1px solid #e0e2e9;
      background: #f9f9fb;
      color: #27272a;
      font-size: 11.5px;
      font-weight: 550;
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .copy-btn:hover { background: #efeff4; border-color: #cfd2dc; }

    /* Right column visual preview cards */
    .preview-stage {
      display: flex;
      justify-content: center;
      align-items: center;
    }
    .mini-setup-lg {
      width: 100%;
      max-width: 344px;
      background: #ffffff;
      border: 1px solid #e3e5ec;
      border-radius: 12px;
      overflow: hidden;
      box-shadow:
        0 18px 42px -14px rgba(17, 24, 39, 0.12),
        0 3px 10px rgba(17, 24, 39, 0.04);
    }
    .mini-setup-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 14px;
      background: #fafbfc;
      border-bottom: 1px solid #eff0f4;
      font-size: 11.5px;
      font-weight: 600;
      color: #4b5563;
    }
    .mini-setup-body {
      padding: 20px 18px 22px;
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .mini-setup-info { flex: 1; min-width: 0; }
    .mini-setup-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
      font-weight: 650;
      color: #111114;
      margin-bottom: 9px;
      font-variant-numeric: tabular-nums;
    }
    .mini-setup-top span:last-child { color: #717380; font-weight: 500; }
    .mini-track { height: 6px; border-radius: 999px; background: #e8eaef; overflow: hidden; }
    .mini-fill {
      height: 100%;
      width: 84%;
      border-radius: 999px;
      background: linear-gradient(90deg, #2563eb 0%, #3b82f6 100%);
      transition: width 600ms var(--ease);
    }

    .mini-term {
      width: 100%;
      max-width: 356px;
      background: #14151a;
      color: #e5e7eb;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 18px 42px -14px rgba(17, 24, 39, 0.22);
    }
    .mini-term-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 9px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      font-size: 11px;
      color: #9ca3af;
    }
    .mini-term-bar span.d { width: 7px; height: 7px; border-radius: 999px; background: rgba(255,255,255,0.2); }
    .mini-term-body {
      padding: 14px 16px;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 11.5px;
      line-height: 1.7;
    }
    .mini-term-ok { color: #34d399; }
    .mini-term-dim { color: #8f92a3; }

    /* 3 Numbered Onboarding Step Cards */
    .steps-grid {
      margin-top: 22px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .step-tile {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 20px 22px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: border-color 160ms var(--ease), transform 220ms var(--ease-power), box-shadow 220ms var(--ease);
    }
    @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
      .step-tile:hover {
        border-color: #d6d8e2;
        transform: translateY(-2px);
        box-shadow: 0 12px 28px -16px rgba(17, 24, 39, 0.12);
      }
    }
    .mini-setup-lg { cursor: pointer; }
    .replay-hint {
      font-size: 10.5px;
      color: #8b8d9a;
      font-weight: 500;
    }
    .step-num {
      font-size: 12px;
      font-weight: 600;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      color: #8b8d9a;
    }
    .step-tile strong {
      font-size: 15px;
      font-weight: 650;
      letter-spacing: -0.02em;
      color: #111114;
    }
    .step-tile span {
      font-size: 13px;
      color: #70727e;
    }

    .oss-banner {
      margin-top: 22px;
      padding: 18px 22px;
      border-radius: 12px;
      border: 1px solid var(--card-border);
      background: #ffffff;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .oss-banner-copy strong {
      display: block;
      font-size: 14.5px;
      font-weight: 650;
      color: #111114;
      letter-spacing: -0.015em;
    }
    .oss-banner-copy span {
      display: block;
      margin-top: 2px;
      font-size: 13px;
      color: #6e707c;
    }
    @media (max-width: 900px) {
      .dl-card { grid-template-columns: 1fr; }
    }
    @media (max-width: 720px) {
      .steps-grid { grid-template-columns: 1fr; }
    }
    @media (max-width: 440px) {
      .dl-cta-row { flex-direction: column; }
      .dl-cta-row .btn-dl { width: 100%; height: 44px; }
      .os-pill { height: 40px; padding: 0 16px; }
    }
  </style>
</head>
<body>
  ${renderSiteHeader('download', { label: 'Mở cổng Cloud', href: '/app', variant: 'primary' }, meta)}

  <main class="dl-main">
    <div class="rail">
      <div class="dl-head">
        <div class="dl-title-group">
          <h1>Tải xuống NekoHub</h1>
          <a class="ver-pill" href="${meta.releaseUrl}" target="_blank" rel="noopener" title="Đồng bộ tự động từ GitHub Releases">${ver}</a>
        </div>
        <a class="btn btn-secondary prev-rel-btn" href="${meta.repoUrl}/releases" target="_blank" rel="noopener">
          Xem bản phát hành cũ
        </a>
      </div>

      <div class="os-pills" role="tablist" aria-label="Chọn hệ điều hành">
        <button type="button" role="tab" class="os-pill" data-os="windows" aria-selected="true">Windows</button>
        <button type="button" role="tab" class="os-pill" data-os="macos" aria-selected="false">macOS</button>
        <button type="button" role="tab" class="os-pill" data-os="linux" aria-selected="false">Linux</button>
        <button type="button" role="tab" class="os-pill" data-os="ios" aria-selected="false">iPhone</button>
      </div>

      <!-- Windows -->
      <section class="dl-panel active" data-panel="windows">
        <div class="dl-card">
          <div>
            <h2>NekoHub cho Windows</h2>
            <p class="dl-card-sub">
              Trình cài đặt ẩn 1 chạm — tự cấu hình dịch vụ nền Windows, tự khởi chạy khi mở máy và mở ngay giao diện ghép nối.
            </p>
            <div class="dl-cta-row">
              <a class="btn btn-primary btn-dl" href="/dl/setup">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M3 5.5 10.8 4.4v7.2H3V5.5Zm8.9-1.25L21 3v8.6h-9.1V4.25ZM3 12.6h7.8v7.1L3 18.6v-6Zm8.9 0H21V21l-9.1-1.3V12.6Z"/>
                </svg>
                <span>Tải NekoHubSetup.exe (x64)</span>
              </a>
              <a class="btn btn-secondary btn-dl" href="/dl/windows">Tệp thực thi độc lập (.exe)</a>
            </div>
            <div class="dl-meta">Windows 10/11 (64-bit) · ${sizeKb} KB · Tự động khởi chạy nền &amp; nhận bản mới nhất từ GitHub</div>

            <details class="cli-acc">
              <summary>
                <svg class="cli-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
                <span>Cài qua dòng lệnh (PowerShell)</span>
              </summary>
              <div class="code-row">
                <code id="cmd-win">irm ${safeOrigin}/install.ps1 | iex</code>
                <button type="button" class="copy-btn" data-copy="cmd-win">Sao chép</button>
              </div>
            </details>
          </div>

          <div class="preview-stage">
            <div class="mini-setup-lg" aria-label="Minh họa trình cài đặt NekoHubSetup.exe">
              <div class="mini-setup-head">
                <span>NekoHubSetup.exe</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </div>
              <div class="mini-setup-body">
                <img src="/neko-peek.png" width="46" height="46" alt="" />
                <div class="mini-setup-info">
                  <div class="mini-setup-top">
                    <span id="setupStageLbl">Đang cài đặt NekoHub...</span>
                    <span id="setupStagePct">84%</span>
                  </div>
                  <div class="mini-track">
                    <div class="mini-fill" id="setupStageFill"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- macOS -->
      <section class="dl-panel" data-panel="macos">
        <div class="dl-card">
          <div>
            <h2>NekoHub cho macOS</h2>
            <p class="dl-card-sub">
              Nhị phân gốc tối ưu cho Apple Silicon (M1–M4), tự đăng ký LaunchAgent chạy nền và gỡ cảnh báo quarantine sạch sẽ.
            </p>
            <div class="dl-cta-row">
              <a class="btn btn-primary btn-dl" href="/dl/macos">Tải cho Apple Silicon (ARM64)</a>
              <a class="btn btn-secondary btn-dl" href="/docs#install">Xem hướng dẫn macOS</a>
            </div>
            <div class="dl-meta">macOS 13 Ventura trở lên · Apple Silicon · Tự chạy LaunchAgent</div>

            <details class="cli-acc" open>
              <summary>
                <svg class="cli-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
                <span>Cài nhanh 1 dòng qua Terminal</span>
              </summary>
              <div class="code-row">
                <code id="cmd-mac">curl -fsSL ${safeOrigin}/install.sh | sh</code>
                <button type="button" class="copy-btn" data-copy="cmd-mac">Sao chép</button>
              </div>
            </details>
          </div>

          <div class="preview-stage">
            <div class="mini-term">
              <div class="mini-term-bar">
                <span class="d"></span><span class="d"></span><span class="d"></span>
                <span style="margin-left:6px;">zsh — macOS</span>
              </div>
              <div class="mini-term-body">
                <div>$ curl -fsSL nekohub.holilihu.online/install.sh | sh</div>
                <div class="mini-term-dim">[1/4] Downloading nekohub-macos-arm64...</div>
                <div class="mini-term-dim">[2/4] Registering LaunchAgent...</div>
                <div class="mini-term-ok">[4/4] NekoHub is LIVE on :7420</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Linux -->
      <section class="dl-panel" data-panel="linux">
        <div class="dl-card">
          <div>
            <h2>NekoHub cho Linux</h2>
            <p class="dl-card-sub">
              Nhị phân độc lập x86_64 không phụ thuộc runtime ngoài, tự cấu hình systemd user service cho máy trạm và server cá nhân.
            </p>
            <div class="dl-cta-row">
              <a class="btn btn-primary btn-dl" href="/dl/linux">Tải cho Linux (x86_64)</a>
              <a class="btn btn-secondary btn-dl" href="/docs#install">Hướng dẫn systemd</a>
            </div>
            <div class="dl-meta">Ubuntu 22.04+, Debian 12+, Fedora 39+, Arch Linux</div>

            <details class="cli-acc" open>
              <summary>
                <svg class="cli-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
                <span>Cài nhanh 1 dòng qua Shell</span>
              </summary>
              <div class="code-row">
                <code id="cmd-lin">curl -fsSL ${safeOrigin}/install.sh | sh</code>
                <button type="button" class="copy-btn" data-copy="cmd-lin">Sao chép</button>
              </div>
            </details>
          </div>

          <div class="preview-stage">
            <div class="mini-term">
              <div class="mini-term-bar">
                <span class="d"></span><span class="d"></span><span class="d"></span>
                <span style="margin-left:6px;">bash — systemd</span>
              </div>
              <div class="mini-term-body">
                <div>$ systemctl --user status nekohub</div>
                <div class="mini-term-ok">● nekohub.service - active (running)</div>
                <div class="mini-term-dim">Listening: 127.0.0.1:7420</div>
                <div class="mini-term-dim">Harnesses: agy · claude · codex</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- iPhone -->
      <section class="dl-panel" data-panel="ios">
        <div class="dl-card">
          <div>
            <h2>NekoHub cho iPhone</h2>
            <p class="dl-card-sub">
              Dùng ngay Web App (PWA) qua Safari không cần cài đặt, hoặc cài ứng dụng gốc <strong>.ipa</strong> trực tiếp qua cáp USB ngay trong mục Cài đặt của NekoHub trên PC.
            </p>
            <div class="dl-cta-row">
              <a class="btn btn-primary btn-dl" href="/app">Mở Web App (Safari PWA)</a>
              <a class="btn btn-secondary btn-dl" href="/dl/ios">Tải gói iOS (.ipa)</a>
            </div>
            <div class="dl-meta">iOS 17 trở lên · Hỗ trợ thông báo duyệt lệnh &amp; đồng bộ trực tiếp</div>
          </div>

          <div class="preview-stage">
            <div class="mini-setup-lg">
              <div class="mini-setup-head">
                <span>Ghép nối iPhone</span>
                <span style="color:#059669;">● Sẵn sàng</span>
              </div>
              <div class="mini-setup-body">
                <img src="/neko-peek.png" width="46" height="46" alt="" />
                <div class="mini-setup-info">
                  <div class="mini-setup-top">
                    <span>Cài qua USB hoặc PWA</span>
                    <span>iOS 17+</span>
                  </div>
                  <div style="font-size:12px;color:#6e707c;">
                    Mở <strong>Cài đặt → Cài App iPhone</strong> trên PC hoặc đăng nhập <strong>/app</strong> trên Safari.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 3 Numbered Step Cards (exact download_page_concept cadence) -->
      <div class="steps-grid">
        <div class="step-tile" data-reveal data-spotlight style="--stagger:0;">
          <span class="step-num">01</span>
          <strong>Tải NekoHubSetup.exe</strong>
          <span>Gói cài gọn nhẹ ${sizeKb} KB có logo Neko Peek chuẩn, không kèm quảng cáo hay bước cấu hình thừa.</span>
        </div>
        <div class="step-tile" data-reveal data-spotlight style="--stagger:1;">
          <span class="step-num">02</span>
          <strong>Cài ẩn trong 15 giây</strong>
          <span>Tự cài đặt, đăng ký chạy nền khi khởi động và bật sẵn cổng cục bộ.</span>
        </div>
        <div class="step-tile" data-reveal data-spotlight style="--stagger:2;">
          <span class="step-num">03</span>
          <strong>Mở NekoHub &amp; quét QR trên iPhone</strong>
          <span>Đăng nhập Cloud hoặc quét mã QR cục bộ để điều khiển AI từ mọi nơi.</span>
        </div>
      </div>
      <div class="oss-banner" data-reveal data-spotlight>
        <div class="oss-banner-copy">
          <strong>Mã nguồn mở 100% trên GitHub (${ver})</strong>
          <span>Phiên bản tự động đồng bộ theo GitHub Releases. Nếu NekoHub giúp ích cho bạn, tặng dự án 1 ★ nhé!</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          ${renderGitHubStarPill(meta, 'Tặng sao trên GitHub')}
          <a class="btn btn-secondary" style="height:36px;padding:0 13px;font-size:12.5px;" href="${meta.releaseUrl}" target="_blank" rel="noopener">Ghi chú phát hành →</a>
        </div>
      </div>
    </div>
  </main>

  ${renderSiteFooter(meta)}

  <script nonce="${safeNonce}">
    (function () {
      var pills = Array.from(document.querySelectorAll('.os-pill'));
      var panels = Array.from(document.querySelectorAll('.dl-panel'));

      function selectOs(os) {
        pills.forEach(function (p) {
          p.setAttribute('aria-selected', String(p.getAttribute('data-os') === os));
        });
        panels.forEach(function (s) {
          s.classList.toggle('active', s.getAttribute('data-panel') === os);
        });
      }

      pills.forEach(function (p) {
        p.addEventListener('click', function () {
          var target = p.getAttribute('data-os') || 'windows';
          selectOs(target);
          try { history.replaceState(null, '', '#' + target); } catch {}
        });
      });

      var hashOs = (location.hash || '').replace('#', '').toLowerCase();
      var ua = navigator.userAgent || '';
      if (['windows', 'macos', 'linux', 'ios'].indexOf(hashOs) !== -1) selectOs(hashOs);
      else if (/iPhone|iPad|iPod/i.test(ua)) selectOs('ios');
      else if (/Macintosh|Mac OS X/i.test(ua)) selectOs('macos');
      else if (/Linux/i.test(ua) && !/Android/i.test(ua)) selectOs('linux');
      else selectOs('windows');

      document.querySelectorAll('.copy-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-copy');
          var el = id ? document.getElementById(id) : null;
          if (!el) return;
          navigator.clipboard.writeText(el.textContent || '').then(function () {
            var prev = btn.textContent;
            btn.textContent = 'Đã chép ✓';
            if (window.__nekoToast) window.__nekoToast('Đã sao chép lệnh cài đặt ✓');
            setTimeout(function () { btn.textContent = prev; }, 1400);
          }).catch(function () {});
        });
      });

      // WCAG-compliant one-shot monotonic installer preview + click-to-replay
      var replayLock = false;
      function runSetupSim() {
        if (replayLock) return;
        replayLock = true;
        var f = document.getElementById('setupStageFill');
        var p = document.getElementById('setupStagePct');
        var l = document.getElementById('setupStageLbl');
        var seq = [
          { pct: 22, label: 'Đang tải NekoHub...', delay: 0 },
          { pct: 64, label: 'Đăng ký dịch vụ nền...', delay: 520 },
          { pct: 100, label: 'Đã sẵn sàng ✓', delay: 1120 },
          { pct: 84, label: 'Đang cài đặt NekoHub...', delay: 2900 }
        ];
        seq.forEach(function (st, i) {
          setTimeout(function () {
            if (f) f.style.width = st.pct + '%';
            if (p) p.textContent = st.pct + '%';
            if (l) l.textContent = st.label;
            if (i === seq.length - 1) replayLock = false;
          }, st.delay);
        });
      }
      var setupCard = document.querySelector('[data-panel="windows"] .mini-setup-lg');
      if (setupCard) {
        setupCard.setAttribute('role', 'button');
        setupCard.setAttribute('tabindex', '0');
        setupCard.setAttribute('title', 'Chạm để xem mô phỏng cài ẩn 1 chạm');
        setupCard.addEventListener('click', function () {
          runSetupSim();
          if (window.__nekoToast) window.__nekoToast('Mô phỏng trình cài đặt NekoHubSetup.exe');
        });
        setupCard.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); runSetupSim(); }
        });
      }
    })();
  </script>
  ${renderMotionChrome(safeNonce, true)}
</body>
</html>`;
}
