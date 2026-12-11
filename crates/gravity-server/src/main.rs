use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use clap::{Parser, Subcommand};
use gravity_adapter::{
    AgentAdapter, AntigravityAcpAdapter, ClaudeCodeAdapter, CodexAdapter, discover_agy_binary,
    discover_harness_binary,
};
use gravity_core::{ExtraRuntimeConfig, HubRuntime};
use gravity_protocol::{
    MigrationOutcome, ProviderKind, ProviderStatusInfo, migrate_legacy_hub_dir, resolve_hub_root,
};
use gravity_server::{
    AppState, AuthConfig, IosInstallerState, NetworkInfo, build_router, cdp_injector,
    desktop_bridge, fleet, lifecycle, notifications, relay_client,
};
use gravity_vault::VaultRoots;
use tokio::sync::mpsc;
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

#[derive(Debug, Parser)]
#[command(
    name = "nekohub",
    version,
    about = "NekoHub — Multi-harness AI control plane for Antigravity, Claude Code, Codex, OpenCode & Neko Core"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Start the `NekoHub` HTTP + WebSocket daemon
    Serve {
        /// Address to bind (default 127.0.0.1:7420)
        #[arg(long, env = "NEKOHUB_BIND", default_value = "127.0.0.1:7420")]
        bind: SocketAddr,
        /// Optional explicit auth token (otherwise loaded/generated in ~/.nekohub/auth.token)
        #[arg(long, env = "NEKOHUB_TOKEN")]
        token: Option<String>,
        /// Optional explicit path to agy executable
        #[arg(long, env = "NEKOHUB_AGY_BIN")]
        agy_bin: Option<PathBuf>,
        /// Data directory for `NekoHub` `SQLite` state & auth token (default ~/.nekohub)
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
        /// Optional UTF-8 rotating log file path (auto-rotates at 5 MiB)
        #[arg(long, env = "NEKOHUB_LOG_FILE")]
        log_file: Option<PathBuf>,
        /// Optional external HTTPS origin (e.g. Cloudflare Tunnel or Tailscale URL) for QR pairing
        #[arg(long, env = "NEKOHUB_PUBLIC_URL")]
        public_url: Option<String>,
        /// Optional friendly node/account label shown in Fleet Switcher (e.g. "PC Nha · Pro")
        #[arg(long, env = "NEKOHUB_PROFILE_LABEL")]
        profile_label: Option<String>,
        /// Optional account email shown alongside this node in Fleet Switcher
        #[arg(long, env = "NEKOHUB_ACCOUNT_EMAIL")]
        account_email: Option<String>,
    },
    /// Print the current pairing token path & discovered binaries
    Status {
        #[arg(long, env = "NEKOHUB_AGY_BIN")]
        agy_bin: Option<PathBuf>,
    },
    /// Run a full read-only diagnostics check (lock, port health, harnesses, relay, logs)
    Doctor {
        #[arg(long, default_value_t = 7420)]
        port: u16,
        #[arg(long, env = "NEKOHUB_AGY_BIN")]
        agy_bin: Option<PathBuf>,
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Stop the running background `NekoHub` server gracefully
    Stop {
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Unregister background tasks and shortcuts (preserves data unless `--purge` is passed)
    Uninstall {
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
        /// Also delete `~/.nekohub` state, tokens, and logs
        #[arg(long)]
        purge: bool,
    },
    /// Connect this computer to `NekoHub` Cloud Relay (6-character pairing code)
    Login {
        /// `NekoHub` Cloud Relay URL
        #[arg(
            long,
            env = "NEKOHUB_RELAY_URL",
            default_value = "https://nekohub.holilihu.online"
        )]
        relay: String,
        /// Optional display name for this computer in the Cloud Portal
        #[arg(long, env = "NEKOHUB_PROFILE_LABEL")]
        name: Option<String>,
        /// Data directory for `NekoHub` relay credentials
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Auto-pair this computer using a one-time setup key from `NekoHub` Cloud Portal
    Connect {
        /// One-time setup key issued by the Cloud Portal
        #[arg(long)]
        key: String,
        /// `NekoHub` Cloud Relay URL
        #[arg(
            long,
            env = "NEKOHUB_RELAY_URL",
            default_value = "https://nekohub.holilihu.online"
        )]
        relay: String,
        /// Optional display name for this computer in the Cloud Portal
        #[arg(long, env = "NEKOHUB_PROFILE_LABEL")]
        name: Option<String>,
        /// Data directory for `NekoHub` relay credentials
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Disconnect this computer from `NekoHub` Cloud Relay (returns to local-only mode)
    Logout {
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Cross-Harness Orchestration Bus CLI (called by Butler or any worker harness)
    Bus {
        #[command(subcommand)]
        action: BusAction,
    },
    /// Official Antigravity Sidecar local loopback bridge (launched by Antigravity Desktop App)
    SidecarBridge {
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Low-latency hook trigger invoked by Antigravity Desktop Hooks (`PostToolUse` / `Stop`)
    HookNudge {
        #[arg(long, env = "NEKOHUB_DATA_DIR")]
        data_dir: Option<PathBuf>,
    },
    /// Install official Antigravity Desktop Sidecar bridge & low-latency sync hooks
    InstallBridge,
    /// Restart & launch Antigravity Desktop with localhost CDP (`127.0.0.1:9222`) enabled
    LaunchDesktopLive,
}

#[derive(Debug, Subcommand)]
enum BusAction {
    /// List active and recent sessions across all 5 harnesses
    Sessions,
    /// Spawn a worker session on any harness + account with isolated git worktree
    Spawn {
        #[arg(long, default_value = "claude_code")]
        provider: String,
        #[arg(long)]
        cwd: String,
        #[arg(long)]
        prompt: String,
        #[arg(long)]
        role: Option<String>,
        #[arg(long)]
        account_id: Option<String>,
        #[arg(long)]
        model: Option<String>,
        #[arg(long)]
        node: Option<String>,
        #[arg(long, default_value = "isolated")]
        worktree: String,
    },
    /// Send a cross-harness message to another session by ID
    Send {
        #[arg(long)]
        to: String,
        #[arg(long)]
        text: String,
        #[arg(long)]
        from: Option<String>,
    },
    /// Fetch a concise summary + worktree diff of a worker session
    Summary {
        #[arg(long)]
        session: String,
    },
    /// Submit a Human Decision / Merge Gate to Web & iPhone
    Gate {
        #[arg(long)]
        worker: String,
        #[arg(long)]
        title: String,
        #[arg(long)]
        summary: String,
        #[arg(long)]
        checks: Option<String>,
    },
}

fn resolve_data_root(explicit: Option<PathBuf>) -> PathBuf {
    let home = dirs::home_dir();
    if explicit.is_none()
        && let Some(ref h) = home
    {
        let _ = migrate_legacy_hub_dir(h);
    }
    resolve_hub_root(explicit, home.as_deref())
}

fn env_first(keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Ok(v) = std::env::var(k) {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let cli = Cli::parse();
    if let Some(Commands::HookNudge { data_dir }) = cli.command {
        let data_root = resolve_data_root(data_dir);
        desktop_bridge::run_hook_nudge(&data_root).await;
        return Ok(());
    }

    let _ = rustls::crypto::ring::default_provider().install_default();
    let _ = isideload::init();

    let log_file_opt = match &cli.command {
        Some(Commands::Serve { log_file, .. }) => log_file.clone(),
        None => env_first(&["NEKOHUB_LOG_FILE"]).map(PathBuf::from),
        _ => None,
    };

    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,gravity_server=info,gravity_core=info"));
    if let Some(log_path) = log_file_opt {
        match lifecycle::RotatingLogMakeWriter::open(log_path.clone(), lifecycle::MAX_LOG_BYTES) {
            Ok(writer) => {
                tracing_subscriber::fmt()
                    .with_env_filter(env_filter)
                    .with_ansi(false)
                    .with_writer(writer)
                    .init();
            }
            Err(err) => {
                eprintln!(
                    "Warning: could not open log file {}: {err}; falling back to stderr",
                    log_path.display()
                );
                tracing_subscriber::fmt().with_env_filter(env_filter).init();
            }
        }
    } else {
        tracing_subscriber::fmt().with_env_filter(env_filter).init();
    }

    let command = cli.command.unwrap_or(Commands::Serve {
        bind: env_first(&["NEKOHUB_BIND", "GRAVITY_HUB_BIND"])
            .and_then(|v| v.parse().ok())
            .unwrap_or_else(|| "127.0.0.1:7420".parse().expect("valid loopback bind")),
        token: env_first(&["NEKOHUB_TOKEN", "GRAVITY_HUB_TOKEN"]),
        agy_bin: env_first(&["NEKOHUB_AGY_BIN", "GRAVITY_HUB_AGY_BIN"]).map(PathBuf::from),
        data_dir: env_first(&["NEKOHUB_DATA_DIR", "NEKOHUB_HOME", "GRAVITY_HUB_DATA_DIR"])
            .map(PathBuf::from),
        log_file: None,
        public_url: env_first(&["NEKOHUB_PUBLIC_URL", "GRAVITY_HUB_PUBLIC_URL"]),
        profile_label: env_first(&["NEKOHUB_PROFILE_LABEL", "GRAVITY_HUB_PROFILE_LABEL"]),
        account_email: env_first(&["NEKOHUB_ACCOUNT_EMAIL", "GRAVITY_HUB_ACCOUNT_EMAIL"]),
    });

    match command {
        Commands::Status { agy_bin } => {
            let agy = discover_agy_binary(agy_bin.as_deref());
            let claude = discover_harness_binary(ProviderKind::ClaudeCode, None);
            let codex = discover_harness_binary(ProviderKind::Codex, None);
            let opencode = discover_harness_binary(ProviderKind::OpenCode, None);
            let neko = discover_harness_binary(ProviderKind::NekoCore, None);
            let vault = VaultRoots::discover_default();
            let data_root = resolve_data_root(None);
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "brand": "NekoHub",
                    "version": env!("CARGO_PKG_VERSION"),
                    "dataDir": data_root,
                    "agyBinary": agy,
                    "claudeBinary": claude,
                    "codexBinary": codex,
                    "opencodeBinary": opencode,
                    "nekoBinary": neko,
                    "appVault": vault.as_ref().map(|v| &v.app_root),
                    "cliVault": vault.as_ref().map(|v| &v.cli_root),
                }))?
            );
        }
        Commands::Doctor {
            port,
            agy_bin,
            data_dir,
        } => {
            let data_root = resolve_data_root(data_dir);
            let report = lifecycle::run_doctor(&data_root, port, agy_bin.as_deref()).await;
            println!("{}", serde_json::to_string_pretty(&report)?);
        }
        Commands::Stop { data_dir } => {
            let data_root = resolve_data_root(data_dir);
            let msg = lifecycle::run_stop(&data_root)?;
            println!("{msg}");
        }
        Commands::Uninstall { data_dir, purge } => {
            let data_root = resolve_data_root(data_dir);
            let msg = lifecycle::run_uninstall(&data_root, purge)?;
            println!("{msg}");
        }
        Commands::Login {
            relay,
            name,
            data_dir,
        } => {
            let data_root = resolve_data_root(data_dir);
            relay_client::run_device_login(&relay, name, &data_root).await?;
        }
        Commands::Connect {
            key,
            relay,
            name,
            data_dir,
        } => {
            let data_root = resolve_data_root(data_dir);
            relay_client::run_setup_key_connect(&relay, &key, name, &data_root).await?;
        }
        Commands::Logout { data_dir } => {
            let data_root = resolve_data_root(data_dir);
            if relay_client::RelayConfig::remove(&data_root)? {
                println!("Disconnected from NekoHub Cloud Relay (removed relay.json).");
            } else {
                println!("This computer is not connected to a NekoHub Cloud Relay.");
            }
        }
        Commands::Bus { action } => {
            run_bus_cli(action).await?;
        }
        Commands::SidecarBridge { data_dir } => {
            let data_root = resolve_data_root(data_dir);
            desktop_bridge::run_sidecar_bridge(&data_root).await?;
        }
        Commands::HookNudge { .. } => {}
        Commands::InstallBridge => {
            let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("nekohub"));
            let path = desktop_bridge::install_desktop_bridge(&exe)?;
            println!(
                "Installed Antigravity Desktop Sidecar Bridge at {}",
                path.display()
            );
            println!("Restart Antigravity Desktop App once so it launches the sidecar.");
        }
        Commands::LaunchDesktopLive => {
            let client = reqwest::Client::builder()
                .no_proxy()
                .timeout(std::time::Duration::from_secs(3))
                .build()?;
            let res = cdp_injector::launch_antigravity_with_cdp(&client).await?;
            println!("{res}");
        }
        Commands::Serve {
            bind,
            token,
            agy_bin,
            data_dir,
            log_file: _,
            public_url,
            profile_label,
            account_email,
        } => {
            let migration = if data_dir.is_none()
                && let Some(home) = dirs::home_dir()
            {
                migrate_legacy_hub_dir(&home).ok()
            } else {
                None
            };
            let data_root = resolve_hub_root(data_dir, dirs::home_dir().as_deref());
            if let Some(MigrationOutcome::Migrated { copied_entries }) = migration {
                info!(
                    copied_entries,
                    data_root = %data_root.display(),
                    "migrated legacy ~/.gravity-hub state into ~/.nekohub"
                );
            }

            let _instance_lock = lifecycle::InstanceLock::acquire(&data_root)?;
            let token = token.or_else(|| env_first(&["GRAVITY_HUB_TOKEN"]));
            let agy_bin =
                agy_bin.or_else(|| env_first(&["GRAVITY_HUB_AGY_BIN"]).map(PathBuf::from));
            let public_url = public_url.or_else(|| env_first(&["GRAVITY_HUB_PUBLIC_URL"]));
            let profile_label = profile_label.or_else(|| env_first(&["GRAVITY_HUB_PROFILE_LABEL"]));
            let account_email = account_email.or_else(|| env_first(&["GRAVITY_HUB_ACCOUNT_EMAIL"]));

            let state_db_path = data_root.join("state.db");
            let token_path = data_root.join("auth.token");
            let auth = AuthConfig::load_or_generate(&token_path, token)?;

            let vault_roots = VaultRoots::discover_default();
            let default_cwd = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
            let (tx, rx) = mpsc::channel(512);

            let local_bus_url = if bind.ip().is_unspecified() {
                format!("http://127.0.0.1:{}", bind.port())
            } else {
                format!("http://{bind}")
            };
            let mut bus_env: HashMap<String, String> = HashMap::new();
            bus_env.insert("NEKOHUB_URL".to_string(), local_bus_url.clone());
            bus_env.insert("NEKOHUB_BUS_TOKEN".to_string(), auth.token().to_string());
            bus_env.insert("GRAVITY_HUB_URL".to_string(), local_bus_url);
            bus_env.insert("GRAVITY_BUS_TOKEN".to_string(), auth.token().to_string());
            if let Ok(exe) = std::env::current_exe() {
                let exe_str = exe.to_string_lossy().to_string();
                bus_env.insert("NEKOHUB_BIN".to_string(), exe_str.clone());
                bus_env.insert("GRAVITY_BUS_BIN".to_string(), exe_str);
            }

            let (adapter, cli_adapter) = if let Some(bin) = discover_agy_binary(agy_bin.as_deref())
            {
                info!("discovered agy binary at {}", bin.display());
                // Primary ACP engine targets ~/.gemini/antigravity so all Antigravity Desktop
                // conversations can be resumed/replied to directly from mobile AND new mobile
                // conversations sync 2-way with Antigravity Desktop.
                let primary: Arc<dyn AgentAdapter> = Arc::new(
                    AntigravityAcpAdapter::new(bin.clone(), default_cwd.clone(), tx.clone())
                        .with_app_data_dir("antigravity")
                        .with_env(bus_env.clone()),
                );
                // Lazy fallback engine for legacy ~/.gemini/antigravity-cli conversations.
                let cli_fallback: Arc<dyn AgentAdapter> = Arc::new(
                    AntigravityAcpAdapter::new(bin, default_cwd.clone(), tx.clone())
                        .with_app_data_dir("antigravity-cli")
                        .with_env(bus_env.clone()),
                );
                (Some(primary), Some(cli_fallback))
            } else {
                warn!("agy binary not found; running Antigravity in Vault read-only mode");
                (None, None)
            };

            let mut extra_adapters: HashMap<ProviderKind, Arc<dyn AgentAdapter>> = HashMap::new();
            let mut harness_binaries: HashMap<ProviderKind, PathBuf> = HashMap::new();
            let mut provider_infos: Vec<ProviderStatusInfo> = Vec::new();

            for kind in [
                ProviderKind::ClaudeCode,
                ProviderKind::Codex,
                ProviderKind::OpenCode,
                ProviderKind::NekoCore,
            ] {
                if let Some(bin) = discover_harness_binary(kind, None) {
                    info!("discovered {:?} harness at {}", kind, bin.display());
                    harness_binaries.insert(kind, bin.clone());
                    let (adp, models, supports_images): (Arc<dyn AgentAdapter>, _, bool) =
                        match kind {
                            ProviderKind::ClaudeCode => (
                                Arc::new(ClaudeCodeAdapter::new(bin.clone(), tx.clone())),
                                ClaudeCodeAdapter::default_models(),
                                true,
                            ),
                            ProviderKind::Codex => (
                                Arc::new(CodexAdapter::new(bin.clone(), tx.clone())),
                                CodexAdapter::default_models(),
                                true,
                            ),
                            ProviderKind::OpenCode => (
                                Arc::new(
                                    AntigravityAcpAdapter::for_provider(
                                        ProviderKind::OpenCode,
                                        bin.clone(),
                                        default_cwd.clone(),
                                        tx.clone(),
                                    )
                                    .with_env(bus_env.clone()),
                                ),
                                Vec::new(),
                                true,
                            ),
                            ProviderKind::NekoCore => (
                                Arc::new(
                                    AntigravityAcpAdapter::for_provider(
                                        ProviderKind::NekoCore,
                                        bin.clone(),
                                        default_cwd.clone(),
                                        tx.clone(),
                                    )
                                    .with_env(bus_env.clone()),
                                ),
                                Vec::new(),
                                false,
                            ),
                            ProviderKind::Antigravity => unreachable!(),
                        };
                    provider_infos.push(ProviderStatusInfo {
                        provider: kind,
                        name: kind.display_name().to_string(),
                        badge: kind.short_badge().to_string(),
                        available: true,
                        version: None,
                        binary_path: Some(bin.to_string_lossy().to_string()),
                        supports_images,
                        default_model: models.first().map(|m| m.model_id.clone()),
                        models,
                    });
                    extra_adapters.insert(kind, adp);
                } else {
                    provider_infos.push(ProviderStatusInfo {
                        provider: kind,
                        name: kind.display_name().to_string(),
                        badge: kind.short_badge().to_string(),
                        available: false,
                        version: None,
                        binary_path: None,
                        supports_images: false,
                        default_model: None,
                        models: Vec::new(),
                    });
                }
            }

            let adapter_rx = if adapter.is_some() || !extra_adapters.is_empty() {
                Some(rx)
            } else {
                None
            };

            let cloud_default_label = profile_label.clone();
            let nekohub_exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("nekohub"));
            let desktop_bridge_client = Arc::new(desktop_bridge::HttpDesktopBridge::new(
                data_root.clone(),
                nekohub_exe,
            ));

            let runtime = HubRuntime::start_with_extras(
                &state_db_path,
                vault_roots,
                adapter,
                ExtraRuntimeConfig {
                    cli_adapter,
                    extra_adapters,
                    harness_binaries,
                    default_cwd: Some(default_cwd),
                    adapter_event_tx: Some(tx),
                    provider_infos,
                    node_label: profile_label,
                    account_email,
                    bus_env,
                    desktop_bridge: Some(
                        Arc::clone(&desktop_bridge_client) as Arc<dyn gravity_core::DesktopBridge>
                    ),
                },
                adapter_rx,
            )
            .await?;
            let runtime_shutdown = Arc::clone(&runtime);
            let raw_listener = tokio::net::TcpListener::bind(bind).await?;
            let actual_addr = raw_listener.local_addr()?;
            let network = NetworkInfo::from_bind(actual_addr, public_url);
            let listener = NoDelayListener(raw_listener);

            let (relay_tx, mut relay_rx) = mpsc::unbounded_channel::<relay_client::RelayConfig>();

            let state = AppState {
                runtime: Arc::clone(&runtime),
                auth: auth.clone(),
                network: network.clone(),
                ios_installer: IosInstallerState::new(data_root.clone()),
                cloud_relay: relay_client::CloudRelayState::new(
                    data_root.clone(),
                    cloud_default_label,
                    Some(relay_tx),
                ),
                desktop_bridge: desktop_bridge_client,
            };
            let app = build_router(state);

            let local_origin = if actual_addr.ip().is_unspecified() {
                format!("http://127.0.0.1:{}", actual_addr.port())
            } else {
                format!("http://{actual_addr}")
            };
            let local_ws_base = if actual_addr.ip().is_unspecified() {
                format!("ws://127.0.0.1:{}", actual_addr.port())
            } else {
                format!("ws://{actual_addr}")
            };

            notifications::spawn_dispatcher(Arc::clone(&runtime), network.public_origin.clone());
            fleet::spawn_antigravity_account_watcher(Arc::clone(&runtime));

            let active_relay = relay_client::RelayConfig::load(&data_root);
            let relay_app = app.clone();
            let relay_token = auth.token().to_string();
            let initial_relay = active_relay.clone();
            tokio::spawn(async move {
                let mut current_handle: Option<tokio::task::JoinHandle<()>> =
                    initial_relay.map(|cfg| {
                        relay_client::spawn_relay_loop(
                            cfg,
                            relay_app.clone(),
                            relay_token.clone(),
                            local_ws_base.clone(),
                        )
                    });
                while let Some(next_cfg) = relay_rx.recv().await {
                    if let Some(prev) = current_handle.take() {
                        prev.abort();
                    }
                    current_handle = Some(relay_client::spawn_relay_loop(
                        next_cfg,
                        relay_app.clone(),
                        relay_token.clone(),
                        local_ws_base.clone(),
                    ));
                }
            });

            info!(
                version = env!("CARGO_PKG_VERSION"),
                local_endpoint = %local_origin,
                data_dir = %data_root.display(),
                "NekoHub ready"
            );
            println!("============================================================");
            println!("NekoHub v{} ready", env!("CARGO_PKG_VERSION"));
            println!("Data Directory   : {}", data_root.display());
            println!("Local Endpoint   : {local_origin}");
            println!("Local Pair URL   : {local_origin}/#token={}", auth.token());
            if !network.is_loopback_only
                && let Some(ref lan) = network.lan_origin
            {
                println!("LAN Pair URL     : {lan}/#token={}", auth.token());
            }
            if let Some(ref pub_url) = network.public_origin {
                println!("Public Pair URL  : {pub_url}/#token={}", auth.token());
            }
            if let Some(ref relay_cfg) = active_relay {
                println!(
                    "Cloud Relay URL  : {}/d/{}/",
                    relay_cfg.relay_url.trim_end_matches('/'),
                    relay_cfg.device_id
                );
            }
            println!("Token File       : {}", token_path.display());
            println!("============================================================");

            axum::serve(listener, app)
                .with_graceful_shutdown(shutdown_signal())
                .await?;
            runtime_shutdown.shutdown().await;
        }
    }

    Ok(())
}

async fn run_bus_cli(action: BusAction) -> Result<(), Box<dyn std::error::Error>> {
    let base_url = env_first(&["NEKOHUB_URL", "GRAVITY_HUB_URL"])
        .unwrap_or_else(|| "http://127.0.0.1:7420".to_string())
        .trim_end_matches('/')
        .to_string();
    let token = env_first(&[
        "NEKOHUB_BUS_TOKEN",
        "NEKOHUB_TOKEN",
        "GRAVITY_BUS_TOKEN",
        "GRAVITY_HUB_TOKEN",
    ])
    .or_else(|| {
        let root = resolve_data_root(None);
        std::fs::read_to_string(root.join("auth.token"))
            .ok()
            .map(|s| s.trim().to_string())
    })
    .ok_or("Missing NEKOHUB_BUS_TOKEN and ~/.nekohub/auth.token")?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()?;
    let self_session = std::env::var("GRAVITY_SESSION_ID").ok();

    let resp = match action {
        BusAction::Sessions => {
            client
                .get(format!("{base_url}/api/bus/sessions"))
                .bearer_auth(&token)
                .send()
                .await?
        }
        BusAction::Spawn {
            provider,
            cwd,
            prompt,
            role,
            account_id,
            model,
            node,
            worktree,
        } => {
            client
                .post(format!("{base_url}/api/bus/spawn"))
                .bearer_auth(&token)
                .json(&serde_json::json!({
                    "provider": provider,
                    "cwd": cwd,
                    "prompt": prompt,
                    "roleLabel": role,
                    "accountId": account_id,
                    "model": model,
                    "targetNodeId": node,
                    "worktreeMode": worktree,
                    "parentSessionId": self_session,
                }))
                .send()
                .await?
        }
        BusAction::Send { to, text, from } => {
            client
                .post(format!("{base_url}/api/bus/send"))
                .bearer_auth(&token)
                .json(&serde_json::json!({
                    "fromSessionId": from.or(self_session),
                    "toSessionId": to,
                    "text": text,
                }))
                .send()
                .await?
        }
        BusAction::Summary { session } => {
            client
                .get(format!("{base_url}/api/bus/summary/{session}"))
                .bearer_auth(&token)
                .send()
                .await?
        }
        BusAction::Gate {
            worker,
            title,
            summary,
            checks,
        } => {
            client
                .post(format!("{base_url}/api/gates"))
                .bearer_auth(&token)
                .json(&serde_json::json!({
                    "sessionId": self_session.unwrap_or_else(|| worker.clone()),
                    "workerSessionId": worker,
                    "title": title,
                    "summary": summary,
                    "checksSummary": checks,
                }))
                .send()
                .await?
        }
    };

    let status = resp.status();
    let body = resp.text().await?;
    println!("{body}");
    if !status.is_success() {
        return Err(format!("Bus CLI request failed with HTTP {}", status.as_u16()).into());
    }
    Ok(())
}

/// Thin `TcpListener` wrapper that enforces `TCP_NODELAY = true` on every accepted
/// socket so small streamed WebSocket token frames bypass Nagle's 40 ms buffering delay.
struct NoDelayListener(tokio::net::TcpListener);

impl axum::serve::Listener for NoDelayListener {
    type Io = tokio::net::TcpStream;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            match self.0.accept().await {
                Ok((stream, addr)) => {
                    let _ = stream.set_nodelay(true);
                    return (stream, addr);
                }
                Err(err) => {
                    warn!("tcp accept error: {err}");
                    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                }
            }
        }
    }

    fn local_addr(&self) -> std::io::Result<Self::Addr> {
        self.0.local_addr()
    }
}

async fn shutdown_signal() {
    lifecycle::shutdown_signal().await;
    info!("received shutdown signal, draining NekoHub");
}
