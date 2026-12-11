//! Deterministic architecture, wire-contract, and algebraic invariant gates.
//!
//! Enforces Layers 1–3 of the Deterministic Codebase Engineering stack on every
//! `cargo test --workspace` run with zero external tools:
//! 1. Strict Rust crate DAG boundaries (`protocol` -> `vault`/`adapter` -> `core` -> `server`).
//! 2. Pure `web/src/domain/` boundary (no React, DOM, or UI component imports).
//! 3. Rust <-> TypeScript wire contract parity (`gravity-protocol` serde values vs `web/src/types.ts`).
//! 4. Algebraic idempotency & cross-format equivalence of `normalize_workspace_path`.

use std::path::{Path, PathBuf};

use gravity_protocol::{
    BackgroundTaskInfo, BackgroundTaskKind, ButlerAutonomyLevel, ClientWsMessage, HubEventPayload,
    NoticeLevel, ProviderKind, RunStatus, SessionOrigin, SessionSummary, TimelineItem,
    TimelineItemKind, ToolCallInfo, WorktreeMode, normalize_workspace_path,
};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("crates dir")
        .parent()
        .expect("workspace root")
        .to_path_buf()
}

fn read_text(rel: &str) -> String {
    let path = repo_root().join(rel);
    std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("failed to read {}: {e}", path.display()))
}

fn cargo_dependencies_section(toml: &str) -> String {
    let mut in_deps = false;
    let mut out = String::new();
    for line in toml.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_deps = trimmed == "[dependencies]";
            continue;
        }
        if in_deps && !trimmed.starts_with('#') {
            out.push_str(trimmed);
            out.push('\n');
        }
    }
    out
}

fn assert_crate_forbids(crate_name: &str, forbidden: &[&str]) {
    let manifest = read_text(&format!("crates/{crate_name}/Cargo.toml"));
    let deps = cargo_dependencies_section(&manifest);
    for dep in forbidden {
        let has_dep = deps.lines().any(|line| {
            line.split(['=', ' ', '.'])
                .next()
                .is_some_and(|name| name == *dep)
        });
        assert!(
            !has_dep,
            "Architecture boundary violation: crate `{crate_name}` MUST NOT depend on `{dep}`"
        );
    }
}

#[test]
fn enforces_strict_rust_crate_dag_boundaries() {
    assert_crate_forbids(
        "gravity-protocol",
        &[
            "tokio",
            "axum",
            "rusqlite",
            "reqwest",
            "notify",
            "gravity-vault",
            "gravity-adapter",
            "gravity-core",
            "gravity-server",
        ],
    );
    assert_crate_forbids(
        "gravity-vault",
        &[
            "axum",
            "reqwest",
            "gravity-adapter",
            "gravity-core",
            "gravity-server",
        ],
    );
    assert_crate_forbids(
        "gravity-adapter",
        &[
            "axum",
            "rusqlite",
            "gravity-vault",
            "gravity-core",
            "gravity-server",
        ],
    );
    assert_crate_forbids("gravity-core", &["axum", "gravity-server"]);
    assert_crate_forbids(
        "gravity-desktop",
        &[
            "axum",
            "rusqlite",
            "tokio",
            "gravity-vault",
            "gravity-adapter",
            "gravity-core",
            "gravity-server",
        ],
    );
}

#[test]
fn enforces_web_domain_purity_boundary() {
    let domain_dir = repo_root().join("web/src/domain");
    let entries = std::fs::read_dir(&domain_dir).expect("web/src/domain must exist");
    let forbidden_imports = [
        "from 'react'",
        "from \"react\"",
        "from 'react-dom'",
        "from \"react-dom\"",
        "from 'lucide-react'",
        "from \"lucide-react\"",
        "../components/",
        "../hooks/",
    ];

    let mut checked_files = 0usize;
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("ts"))
            || name.to_ascii_lowercase().ends_with(".test.ts")
        {
            continue;
        }
        checked_files += 1;
        let content = std::fs::read_to_string(&path).unwrap();
        for forbidden in forbidden_imports {
            assert!(
                !content.contains(forbidden),
                "Web domain purity violation: `web/src/domain/{name}` must not import `{forbidden}`"
            );
        }
    }
    assert!(
        checked_files > 0,
        "expected pure TypeScript modules under web/src/domain/"
    );
}

#[test]
fn enforces_rust_to_typescript_wire_contract_parity() {
    let ts_types = read_text("web/src/types.ts");

    // 1. All wire enum string literals serialized by serde MUST exist in web/src/types.ts.
    let provider_variants = [
        ProviderKind::Antigravity,
        ProviderKind::ClaudeCode,
        ProviderKind::Codex,
        ProviderKind::OpenCode,
        ProviderKind::NekoCore,
    ];
    for v in provider_variants {
        let lit = serde_json::to_string(&v).unwrap().replace('"', "'");
        assert!(
            ts_types.contains(&lit),
            "ProviderKind variant {lit} missing from web/src/types.ts"
        );
    }

    let origin_variants = [
        SessionOrigin::AntigravityApp,
        SessionOrigin::AntigravityCli,
        SessionOrigin::AntigravityAcp,
        SessionOrigin::ClaudeCode,
        SessionOrigin::Codex,
        SessionOrigin::OpenCode,
        SessionOrigin::NekoCore,
    ];
    for v in origin_variants {
        let lit = serde_json::to_string(&v).unwrap().replace('"', "'");
        assert!(
            ts_types.contains(&lit),
            "SessionOrigin variant {lit} missing from web/src/types.ts"
        );
    }

    let status_variants = [
        RunStatus::Idle,
        RunStatus::Running,
        RunStatus::NeedsApproval,
        RunStatus::Cancelling,
        RunStatus::Error,
    ];
    for v in status_variants {
        let lit = serde_json::to_string(&v).unwrap().replace('"', "'");
        assert!(
            ts_types.contains(&lit),
            "RunStatus variant {lit} missing from web/src/types.ts"
        );
    }

    let bg_variants = [
        BackgroundTaskKind::Timer,
        BackgroundTaskKind::Command,
        BackgroundTaskKind::Daemon,
        BackgroundTaskKind::Subagent,
    ];
    for v in bg_variants {
        let lit = serde_json::to_string(&v).unwrap().replace('"', "'");
        assert!(
            ts_types.contains(&lit),
            "BackgroundTaskKind variant {lit} missing from web/src/types.ts"
        );
    }

    for v in [
        WorktreeMode::Auto,
        WorktreeMode::Isolated,
        WorktreeMode::Shared,
        WorktreeMode::ReadOnly,
    ] {
        let lit = serde_json::to_string(&v).unwrap().replace('"', "'");
        assert!(
            ts_types.contains(&lit),
            "WorktreeMode variant {lit} missing from web/src/types.ts"
        );
    }

    for v in [
        ButlerAutonomyLevel::Supervised,
        ButlerAutonomyLevel::AutoMergeLocal,
        ButlerAutonomyLevel::Sandbox,
    ] {
        let lit = serde_json::to_string(&v).unwrap().replace('"', "'");
        assert!(
            ts_types.contains(&lit),
            "ButlerAutonomyLevel variant {lit} missing from web/src/types.ts"
        );
    }

    // 2. Tagged union discriminators for TimelineItemKind, HubEventPayload, ClientWsMessage.
    let timeline_samples = [
        TimelineItemKind::UserMessage {
            text: String::new(),
            images: Vec::new(),
        },
        TimelineItemKind::AssistantMessage {
            text: String::new(),
            model: None,
            usage: None,
        },
        TimelineItemKind::Thinking {
            text: String::new(),
        },
        TimelineItemKind::ToolCall {
            tool: ToolCallInfo {
                id: "1".into(),
                name: "x".into(),
                title: None,
                kind: None,
                status: None,
                input: None,
                output: None,
                diff_stats: None,
            },
        },
        TimelineItemKind::ToolOutput {
            tool_call_id: None,
            text: String::new(),
            exit_code: None,
        },
        TimelineItemKind::Notice {
            level: NoticeLevel::Info,
            text: String::new(),
        },
    ];
    for sample in timeline_samples {
        let val = serde_json::to_value(&sample).unwrap();
        let kind = val["kind"].as_str().unwrap();
        let needle = format!("kind: '{kind}'");
        assert!(
            ts_types.contains(&needle),
            "TimelineItemKind `{needle}` missing from web/src/types.ts"
        );
    }

    let ws_event_samples = [
        HubEventPayload::SessionsUpdated {
            projects: Vec::new(),
        },
        HubEventPayload::AccountChanged {
            reason: String::new(),
            tier_name: None,
        },
        HubEventPayload::SessionStatusChanged {
            status: RunStatus::Idle,
            title: None,
        },
        HubEventPayload::AssistantDelta {
            text: String::new(),
            is_thought: false,
        },
        HubEventPayload::TimelineAppended {
            item: TimelineItem {
                id: "1".into(),
                step_index: 0,
                timestamp: String::new(),
                payload: TimelineItemKind::Thinking {
                    text: String::new(),
                },
            },
        },
        HubEventPayload::ToolCallUpdated {
            tool: ToolCallInfo {
                id: "1".into(),
                name: "x".into(),
                title: None,
                kind: None,
                status: None,
                input: None,
                output: None,
                diff_stats: None,
            },
        },
        HubEventPayload::UsageUpdated { used: 0, limit: 1 },
        HubEventPayload::ConfigOptionsUpdated {
            options: Vec::new(),
        },
        HubEventPayload::SlashCommandsUpdated {
            commands: Vec::new(),
        },
        HubEventPayload::QueueUpdated {
            queued_messages: Vec::new(),
        },
        HubEventPayload::ApprovalResolved {
            request_id: "r".into(),
            selected_option_id: None,
            cancelled: false,
        },
        HubEventPayload::TurnFinished {
            stop_reason: "done".into(),
            usage: None,
        },
        HubEventPayload::Error {
            message: String::new(),
        },
        HubEventPayload::Pong {
            server_time: String::new(),
        },
    ];
    for sample in ws_event_samples {
        let val = serde_json::to_value(&sample).unwrap();
        let tag = val["type"].as_str().unwrap();
        let needle = format!("type: '{tag}'");
        assert!(
            ts_types.contains(&needle),
            "HubEventPayload `{needle}` missing from web/src/types.ts"
        );
    }

    let client_msg_samples = [
        ClientWsMessage::Subscribe {
            session_id: "s".into(),
            after_seq: 0,
        },
        ClientWsMessage::Unsubscribe {
            session_id: "s".into(),
        },
        ClientWsMessage::SendPrompt {
            session_id: "s".into(),
            text: String::new(),
            images: Vec::new(),
        },
        ClientWsMessage::CancelTurn {
            session_id: "s".into(),
        },
        ClientWsMessage::SetConfigOption {
            session_id: "s".into(),
            config_id: "c".into(),
            value: "v".into(),
        },
        ClientWsMessage::RespondApproval {
            request_id: "r".into(),
            option_id: None,
            cancelled: false,
        },
        ClientWsMessage::Ping,
    ];
    for sample in client_msg_samples {
        let val = serde_json::to_value(&sample).unwrap();
        let tag = val["type"].as_str().unwrap();
        let needle = format!("type: '{tag}'");
        assert!(
            ts_types.contains(&needle),
            "ClientWsMessage `{needle}` missing from web/src/types.ts"
        );
    }

    // 3. Verify every camelCase JSON key of SessionSummary & BackgroundTaskInfo exists in TS.
    let bg_sample = BackgroundTaskInfo {
        id: "t1".into(),
        kind: BackgroundTaskKind::Subagent,
        label: "browser".into(),
        started_at: "2026-12-08T00:00:00Z".into(),
        duration_secs: Some(30),
        expires_at: Some("2026-12-08T00:00:30Z".into()),
        timer_condition: Some("any".into()),
        agent_name: Some("browser".into()),
        detail: Some("Thinking...".into()),
    };
    let summary_sample = SessionSummary {
        id: "s1".into(),
        provider: ProviderKind::Antigravity,
        origin: SessionOrigin::AntigravityApp,
        title: "t".into(),
        preview: "p".into(),
        project_path: Some("E:/repo".into()),
        project_key: "e:/repo".into(),
        project_name: "repo".into(),
        status: RunStatus::Running,
        step_count: 1,
        updated_at: "2026-12-08T00:00:00Z".into(),
        model: Some("m".into()),
        mode: Some("fast".into()),
        thought_level: Some("high".into()),
        context_used: Some(100),
        context_limit: Some(1000),
        resumable: true,
        is_live_attached: true,
        has_background_tasks: true,
        background_tasks: vec![bg_sample.clone()],
        account_id: Some("a".into()),
        account_label: Some("main".into()),
        worktree_path: Some("E:/wt".into()),
        worktree_branch: Some("feat".into()),
        parent_session_id: Some("p".into()),
        role_label: Some("worker".into()),
        is_butler: true,
    };

    for obj in [
        serde_json::to_value(&bg_sample).unwrap(),
        serde_json::to_value(&summary_sample).unwrap(),
    ] {
        for key in obj.as_object().unwrap().keys() {
            let has_required = ts_types.contains(&format!("{key}:"));
            let has_optional = ts_types.contains(&format!("{key}?:"));
            assert!(
                has_required || has_optional,
                "Serialized Rust field `{key}` missing from web/src/types.ts"
            );
        }
    }
}

#[test]
fn workspace_path_normalization_is_idempotent_and_equivalent_across_encodings() {
    let equivalence_classes: &[&[&str]] = &[
        &[
            r"E:\Sach\Test\GravityHub",
            r"E:\Sach\Test\GravityHub\",
            "E:/Sach/Test/GravityHub/",
            "e:/sach/test/gravityhub",
            "file:///e%3A/Sach/Test/GravityHub",
            "file:///E:/Sach/Test/GravityHub/",
            "/e%3A/Sach/Test/GravityHub",
        ],
        &[
            r"C:\Users\Admin\My Project",
            "file:///c%3A/Users/Admin/My%20Project",
            "file:///C:/Users/Admin/My%20Project/",
            "/c%3A/Users/Admin/My%20Project",
        ],
        &["/home/dev/repo", "/home/dev/repo/", "file:///home/dev/repo"],
    ];

    for class in equivalence_classes {
        let canonical = normalize_workspace_path(class[0])
            .unwrap_or_else(|| panic!("expected valid workspace path for `{}`", class[0]));
        for &raw in *class {
            let norm = normalize_workspace_path(raw)
                .unwrap_or_else(|| panic!("expected valid workspace path for `{raw}`"));
            assert_eq!(
                norm.group_key, canonical.group_key,
                "expected `{raw}` to normalize to same key as `{}`",
                class[0]
            );
            // Algebraic idempotency: normalize(normalize(x)) == normalize(x)
            let twice = normalize_workspace_path(&norm.display_path)
                .expect("normalized display_path must remain valid");
            assert_eq!(
                twice.group_key, norm.group_key,
                "normalize_workspace_path must be idempotent for `{raw}`"
            );
            assert_eq!(twice.project_name, norm.project_name);
        }
    }
}

#[test]
fn forbids_vbscript_in_installers() {
    let installer_files = [
        "crates/gravity-setup/src/installer.rs",
        "apps/relay/src/install_scripts.ts",
        "tools/install.ps1",
        "tools/install-peer.ps1",
        "tools/add-account-slot.ps1",
    ];
    for rel in installer_files {
        let src = read_text(rel);
        for (idx, line) in src.lines().enumerate() {
            let lower = line.to_ascii_lowercase();
            // Allow only non-code test assertion lines checking absence of `.vbs`.
            if lower.contains("assert!") || lower.contains("assert.ok(") {
                continue;
            }
            // Allow cleanup lines removing legacy `.vbs` files on migration, forbid creation/execution.
            let is_cleanup_only = lower.contains("remove_file")
                || lower.contains("remove-item")
                || lower.contains("ends_with(\".vbs\")");
            if is_cleanup_only {
                continue;
            }
            assert!(
                !lower.contains(".vbs") && !lower.contains("wscript.exe"),
                "VBScript regression in `{rel}:{}` — Windows 11 deprecates VBScript; use native `nekohub-service.exe --supervise` instead",
                idx + 1
            );
        }
    }
}

#[test]
fn enforces_utf8_safe_powershell_in_setup() {
    let src = read_text("crates/gravity-setup/src/installer.rs");
    assert!(
        src.contains("-EncodedCommand"),
        "gravity-setup must invoke PowerShell with UTF-16LE `-EncodedCommand` to prevent OEM mojibake"
    );
    assert!(
        src.contains("UTF8Encoding"),
        "gravity-setup must set UTF-8 console output encoding for PowerShell"
    );
    assert!(
        src.contains("probe_local_health"),
        "gravity-setup must verify `/healthz` in pure Rust so Vietnamese errors stay valid UTF-8"
    );
}

#[test]
fn enforces_nekohub_brand_hygiene_in_user_surfaces() {
    let user_files = [
        "crates/gravity-setup/src/installer.rs",
        "crates/gravity-setup/src/win_gui.rs",
        "crates/gravity-desktop/src/app.rs",
        "crates/gravity-desktop/src/config.rs",
        "apps/relay/src/install_scripts.ts",
        "apps/relay/src/landing_html.ts",
        "apps/relay/src/download_html.ts",
        "apps/relay/src/docs_html.ts",
        "apps/relay/src/portal_html.ts",
        "tools/install.ps1",
        "tools/install-peer.ps1",
        "tools/install.sh",
        "web/src/components/QrCodeSvg.tsx",
        "web/src/main.tsx",
    ];
    for rel in user_files {
        let src = read_text(rel);
        for (idx, line) in src.lines().enumerate() {
            let lower = line.to_ascii_lowercase();
            if !lower.contains("gravityhub") && !lower.contains("gravity-hub") {
                continue;
            }
            // Allow explicit legacy cleanup / migration tokens ONLY.
            let allowed_legacy = lower.contains("legacy_hub_dir_name")
                || lower.contains("stop-scheduledtask")
                || lower.contains("unregister-scheduledtask")
                || lower.contains("gravityhub-server")
                || lower.contains("gravity-hub.exe")
                || lower.contains("stop-process")
                || lower.contains("legacy");
            assert!(
                allowed_legacy,
                "Brand leak in user-facing file `{rel}:{}`: `{}` (expected NekoHub / .nekohub)",
                idx + 1,
                line.trim()
            );
        }
    }
}

#[test]
fn enforces_vietnamese_font_subsets_and_fallback_stability() {
    let fonts_css = read_text("web/src/fonts.css");
    assert!(
        fonts_css.contains("inter-vietnamese-400-normal.woff2")
            && fonts_css.contains("inter-vietnamese-700-normal.woff2")
            && fonts_css.contains("jetbrains-mono-vietnamese-400-normal.woff2"),
        "web/src/fonts.css must bundle offline Vietnamese WOFF2 subsets for Inter & JetBrains Mono"
    );

    let index_css = read_text("web/src/index.css");
    assert!(
        index_css.contains("font-size-adjust: from-font"),
        "web/src/index.css must declare `font-size-adjust: from-font` for CLS-free font fallback"
    );

    let relay_chrome = read_text("apps/relay/src/shared_chrome.ts");
    assert!(
        relay_chrome.contains("font-size-adjust: from-font"),
        "apps/relay/src/shared_chrome.ts must declare `font-size-adjust: from-font`"
    );

    let win_gui = read_text("crates/gravity-setup/src/win_gui.rs");
    assert!(
        win_gui.contains("DT_WORDBREAK") && win_gui.contains("CLEARTYPE_QUALITY"),
        "NekoHubSetup GUI must render multiline ClearType Vietnamese text cleanly"
    );
}

#[test]
fn enforces_native_desktop_install_and_registry_in_setup() {
    let installer = read_text("crates/gravity-setup/src/installer.rs");
    assert!(
        !installer.contains("$sc.TargetPath = 'http://"),
        "Start Menu / Desktop shortcuts must point to native NekoHubApp.exe, never a browser URL"
    );
    assert!(
        installer.contains("NekoHubApp.exe"),
        "NekoHubSetup must install and launch native NekoHubApp.exe"
    );
    assert!(
        installer.contains(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\NekoHub"),
        "NekoHubSetup must register Windows Installed Apps (Add/Remove Programs) entry"
    );
    assert!(
        installer.contains(r"Software\Classes\nekohub"),
        "NekoHubSetup must register nekohub:// URI protocol handler"
    );

    let desktop_app = read_text("crates/gravity-desktop/src/app.rs");
    assert!(
        desktop_app.contains("TrayIconBuilder") && desktop_app.contains("WebViewBuilder"),
        "crates/gravity-desktop must ship a real WebView2 + System Tray native shell"
    );
}

#[test]
fn enforces_desktop_ipc_contract_parity() {
    let desktop_app = read_text("crates/gravity-desktop/src/app.rs");
    let desktop_cfg = read_text("crates/gravity-desktop/src/config.rs");
    let bridge_ts = read_text("web/src/lib/nativeBridge.ts");
    let app_tsx = read_text("web/src/App.tsx");

    // 1. Desktop identity flag injected by wry MUST match TS detector
    assert!(
        desktop_app.contains("window.__NEKOHUB_DESKTOP__")
            && bridge_ts.contains("__NEKOHUB_DESKTOP__"),
        "Desktop identity global `__NEKOHUB_DESKTOP__` must stay synced between Rust & TypeScript"
    );

    // 2. Desktop -> Web action hooks invoked from System Tray & deep-links MUST exist in App.tsx
    for hook in ["__nekohubDesktopAction", "__nekohubOpenSession"] {
        assert!(
            desktop_app.contains(hook) && app_tsx.contains(hook),
            "Desktop hook `{hook}` must exist in both crates/gravity-desktop/src/app.rs and web/src/App.tsx"
        );
    }

    // 3. Web -> Desktop IPC message types sent from TS MUST match serde tag in WebIpcMessage
    let desktop_app_flat = desktop_app.split_whitespace().collect::<Vec<_>>().join(" ");
    assert!(
        bridge_ts.contains("type: 'theme'") && desktop_app_flat.contains("Theme { theme: String"),
        "IPC message `theme` must stay synced between nativeBridge.ts and WebIpcMessage"
    );
    assert!(
        bridge_ts.contains("type: 'openExternal'")
            && desktop_app_flat.contains("OpenExternal { url: String"),
        "IPC message `openExternal` must stay synced between nativeBridge.ts and WebIpcMessage"
    );
    assert!(
        bridge_ts.contains("type: 'notify'")
            && desktop_app_flat.contains("Notify { title: String, body: String"),
        "IPC message `notify` must stay synced between nativeBridge.ts and WebIpcMessage"
    );

    // 4. TigerStyle Layer 5: bounded local IPC line reads + constant-time secret comparison
    assert!(
        desktop_cfg.contains("MAX_IPC_LINE_BYTES")
            && desktop_app.contains(".take(MAX_IPC_LINE_BYTES)")
            && desktop_app.contains("constant_time_eq("),
        "Desktop single-instance IPC must enforce TigerStyle byte bounds and constant-time secret comparison"
    );

    // 5. Release version lockstep across updater, desktop shell & setup installer + SHA256SUMS in CI
    let updater_rs = read_text("crates/gravity-server/src/updater.rs");
    let setup_rs = read_text("crates/gravity-setup/src/installer.rs");
    let release_yml = read_text(".github/workflows/release.yml");
    let extract_quoted = |src: &str, needle: &str| -> String {
        let start = src
            .find(needle)
            .unwrap_or_else(|| panic!("missing `{needle}` constant"));
        let rest = &src[start + needle.len()..];
        let q1 = rest.find('"').expect("opening quote") + 1;
        let q2 = rest[q1..].find('"').expect("closing quote");
        rest[q1..q1 + q2].to_string()
    };
    let ver_server = extract_quoted(&updater_rs, "CURRENT_RELEASE_VERSION: &str =");
    let ver_desktop = extract_quoted(&desktop_cfg, "APP_VERSION: &str =");
    let ver_setup = extract_quoted(&setup_rs, "APP_DISPLAY_VERSION: &str =");
    assert_eq!(
        ver_server, ver_desktop,
        "gravity-server updater version must match gravity-desktop APP_VERSION"
    );
    assert_eq!(
        ver_server, ver_setup,
        "gravity-server updater version must match gravity-setup APP_DISPLAY_VERSION"
    );
    assert!(
        release_yml.contains("SHA256SUMS.txt") && updater_rs.contains("SHA256SUMS.txt"),
        "Release workflow and updater must both publish/verify SHA256SUMS.txt"
    );
}
