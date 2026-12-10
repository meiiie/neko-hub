use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rand::RngCore;
use url::Url;

pub const DEFAULT_PORT: u16 = 7420;
pub const HUB_DIR_NAME: &str = ".nekohub";
pub const DEFAULT_RELAY_URL: &str = "https://nekohub.holilihu.online";
pub const APP_VERSION: &str = "2.22.0";
/// `TigerStyle` explicit upper bound for local single-instance IPC lines (4 KiB).
pub const MAX_IPC_LINE_BYTES: u64 = 4096;
/// `TigerStyle` explicit upper bound for single-instance ACK reply bytes.
pub const MAX_IPC_REPLY_BYTES: u64 = 256;

fn sanitize_ipc_token(input: &str) -> String {
    input
        .chars()
        .filter(|c| !c.is_control() && !c.is_whitespace())
        .take(512)
        .collect()
}

/// Constant-time equality for fixed-length local IPC secrets.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeepLinkAction {
    Open,
    Pair {
        setup_key: Option<String>,
        relay_url: Option<String>,
    },
    Session {
        session_id: String,
    },
    NewConversation,
}

#[derive(Debug, Clone)]
pub struct DesktopArgs {
    pub port: u16,
    pub data_dir: PathBuf,
    pub welcome: bool,
    pub start_minimized: bool,
    pub deep_link: Option<DeepLinkAction>,
}

impl DesktopArgs {
    pub fn parse_from_env() -> Self {
        let mut port = DEFAULT_PORT;
        let mut data_dir = default_hub_dir();
        let mut welcome = false;
        let mut start_minimized = false;
        let mut deep_link: Option<DeepLinkAction> = None;

        let mut args = std::env::args().skip(1);
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--welcome" => welcome = true,
                "--minimized" => start_minimized = true,
                "--port" => {
                    if let Some(v) = args.next().and_then(|s| s.parse::<u16>().ok()) {
                        port = v;
                    }
                }
                "--data-dir" => {
                    if let Some(v) = args.next() {
                        data_dir = PathBuf::from(v);
                    }
                }
                raw if raw.starts_with("nekohub://") => {
                    deep_link = parse_deep_link(raw);
                }
                _ => {}
            }
        }

        Self {
            port,
            data_dir,
            welcome,
            start_minimized,
            deep_link,
        }
    }
}

pub fn default_hub_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(HUB_DIR_NAME)
}

/// Parses a `nekohub://` URI into a strongly typed desktop action.
pub fn parse_deep_link(raw: &str) -> Option<DeepLinkAction> {
    let parsed = Url::parse(raw.trim()).ok()?;
    if !parsed.scheme().eq_ignore_ascii_case("nekohub") {
        return None;
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    match host.as_str() {
        "pair" | "connect" => {
            let mut setup_key = None;
            let mut relay_url = None;
            for (k, v) in parsed.query_pairs() {
                match k.as_ref() {
                    "key" | "setup_key" if !v.trim().is_empty() => {
                        setup_key = Some(v.trim().to_string());
                    }
                    "relay" | "relay_url" if !v.trim().is_empty() => {
                        relay_url = Some(v.trim().to_string());
                    }
                    _ => {}
                }
            }
            Some(DeepLinkAction::Pair {
                setup_key,
                relay_url,
            })
        }
        "session" => {
            let sid = parsed
                .path()
                .trim_matches('/')
                .split('/')
                .next()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)?;
            Some(DeepLinkAction::Session { session_id: sid })
        }
        "new" => Some(DeepLinkAction::NewConversation),
        _ => Some(DeepLinkAction::Open),
    }
}

/// Reads the local bearer token from `~/.nekohub/auth.token` if present.
pub fn read_local_token(data_dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(data_dir.join("auth.token")).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Builds the authenticated loopback URL for WebView2 (`http://127.0.0.1:<port>/?desktop=1...#token=...`).
pub fn build_desktop_url(
    port: u16,
    data_dir: &Path,
    welcome: bool,
    deep_link: Option<&DeepLinkAction>,
) -> String {
    let mut params: Vec<String> = vec!["desktop=1".to_string()];
    if welcome {
        params.push("welcome=1".to_string());
    }
    if let Some(action) = deep_link {
        match action {
            DeepLinkAction::Pair { .. } => params.push("action=pair".to_string()),
            DeepLinkAction::Session { session_id } => {
                params.push(format!("session={}", encode_query_component(session_id)));
            }
            DeepLinkAction::Open | DeepLinkAction::NewConversation => {}
        }
    }
    let query = params.join("&");
    if let Some(token) = read_local_token(data_dir) {
        format!("http://127.0.0.1:{port}/?{query}#token={token}")
    } else {
        format!("http://127.0.0.1:{port}/?{query}")
    }
}

fn encode_query_component(input: &str) -> String {
    url::form_urlencoded::byte_serialize(input.as_bytes()).collect()
}

/// Returns true iff `url` belongs to the local NekoHub HTTP server (allowed inside WebView2).
pub fn is_allowed_internal_url(raw: &str, port: u16) -> bool {
    if raw == "about:blank" || raw.starts_with("data:") || raw.starts_with("blob:") {
        return true;
    }
    let Ok(parsed) = Url::parse(raw) else {
        return false;
    };
    let is_http = parsed.scheme() == "http";
    let is_loopback = matches!(parsed.host_str(), Some("127.0.0.1" | "localhost"));
    let matches_port = parsed.port_or_known_default() == Some(port);
    is_http && is_loopback && matches_port
}

/// Pure-Rust TCP HTTP `/healthz` readiness probe against local NekoHub daemon.
pub fn probe_local_health(port: u16) -> bool {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(600)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(600)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(600)));
    let req =
        format!("GET /healthz HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 256];
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => {
            let head = String::from_utf8_lossy(&buf[..n]);
            head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200")
        }
        _ => false,
    }
}

/// Formats a deep-link action into a single-line single-instance IPC command (sanitized against CRLF injection).
pub fn serialize_ipc_command(action: Option<&DeepLinkAction>) -> String {
    match action {
        None | Some(DeepLinkAction::Open) => "OPEN".to_string(),
        Some(DeepLinkAction::NewConversation) => "NEW".to_string(),
        Some(DeepLinkAction::Session { session_id }) => {
            format!("SESSION {}", sanitize_ipc_token(session_id))
        }
        Some(DeepLinkAction::Pair {
            setup_key,
            relay_url,
        }) => {
            let key = setup_key
                .as_deref()
                .map(sanitize_ipc_token)
                .unwrap_or_default();
            let relay = relay_url
                .as_deref()
                .map(sanitize_ipc_token)
                .unwrap_or_default();
            format!("PAIR {key} {relay}")
        }
    }
}

pub fn deserialize_ipc_command(raw: &str) -> DeepLinkAction {
    let trimmed = raw.trim();
    if trimmed == "NEW" {
        return DeepLinkAction::NewConversation;
    }
    if let Some(sid) = trimmed.strip_prefix("SESSION ")
        && !sid.trim().is_empty()
    {
        return DeepLinkAction::Session {
            session_id: sid.trim().to_string(),
        };
    }
    if let Some(rest) = trimmed.strip_prefix("PAIR") {
        let mut parts = rest.split_whitespace();
        let setup_key = parts
            .next()
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let relay_url = parts
            .next()
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        return DeepLinkAction::Pair {
            setup_key,
            relay_url,
        };
    }
    DeepLinkAction::Open
}

/// Attempts to hand off activation/deep-link to an already-running `NekoHub.exe` instance.
/// Returns `true` if a running primary instance acknowledged the handoff.
pub fn try_handoff_to_existing_instance(data_dir: &Path, action: Option<&DeepLinkAction>) -> bool {
    let ipc_path = data_dir.join("desktop.ipc");
    let Ok(raw) = fs::read_to_string(&ipc_path) else {
        return false;
    };
    let mut parts = raw.trim().splitn(2, ':');
    let Some(port) = parts.next().and_then(|p| p.parse::<u16>().ok()) else {
        return false;
    };
    let Some(secret) = parts.next().filter(|s| !s.is_empty()) else {
        return false;
    };

    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(350)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));

    let cmd = serialize_ipc_command(action);
    let line = format!("{secret} {cmd}\n");
    if stream.write_all(line.as_bytes()).is_err() {
        return false;
    }
    let mut reader = BufReader::new(stream.take(MAX_IPC_REPLY_BYTES));
    let mut reply = String::new();
    reader.read_line(&mut reply).is_ok() && reply.trim() == "OK"
}

/// Binds a loopback single-instance activation listener and writes `<port>:<secret>` to `~/.nekohub/desktop.ipc`.
pub fn bind_single_instance_listener(data_dir: &Path) -> Option<(TcpListener, String, PathBuf)> {
    let _ = fs::create_dir_all(data_dir);
    let listener = TcpListener::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0)).ok()?;
    let port = listener.local_addr().ok()?.port();
    let mut bytes = [0u8; 16];
    rand::rng().fill_bytes(&mut bytes);
    let secret = hex::encode(bytes);

    let ipc_path = data_dir.join("desktop.ipc");
    let tmp_path = data_dir.join("desktop.ipc.tmp");
    if fs::write(&tmp_path, format!("{port}:{secret}\n")).is_ok() {
        let _ = fs::rename(&tmp_path, &ipc_path);
    }
    Some((listener, secret, ipc_path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nekohub_deep_links_cleanly() {
        assert_eq!(
            parse_deep_link("nekohub://open"),
            Some(DeepLinkAction::Open)
        );
        assert_eq!(
            parse_deep_link("nekohub://new"),
            Some(DeepLinkAction::NewConversation)
        );
        assert_eq!(
            parse_deep_link("nekohub://session/abc-123"),
            Some(DeepLinkAction::Session {
                session_id: "abc-123".to_string()
            })
        );
        assert_eq!(
            parse_deep_link("nekohub://pair?key=nk_live_99&relay=https://nekohub.holilihu.online"),
            Some(DeepLinkAction::Pair {
                setup_key: Some("nk_live_99".to_string()),
                relay_url: Some("https://nekohub.holilihu.online".to_string()),
            })
        );
        assert_eq!(parse_deep_link("https://example.com"), None);
    }

    #[test]
    fn allows_only_local_nekohub_urls_inside_webview() {
        assert!(is_allowed_internal_url(
            "http://127.0.0.1:7420/?desktop=1#token=abc",
            7420
        ));
        assert!(is_allowed_internal_url("http://localhost:7420/", 7420));
        assert!(!is_allowed_internal_url(
            "https://github.com/meiiie/neko-hub",
            7420
        ));
        assert!(!is_allowed_internal_url("http://127.0.0.1:9999/", 7420));
    }

    #[test]
    fn roundtrips_ipc_commands() {
        let action = DeepLinkAction::Pair {
            setup_key: Some("k123".to_string()),
            relay_url: Some("https://nekohub.holilihu.online".to_string()),
        };
        let wire = serialize_ipc_command(Some(&action));
        assert_eq!(deserialize_ipc_command(&wire), action);

        let sid = DeepLinkAction::Session {
            session_id: "ebeb0883".to_string(),
        };
        assert_eq!(
            deserialize_ipc_command(&serialize_ipc_command(Some(&sid))),
            sid
        );
    }

    #[test]
    fn sanitizes_control_chars_and_verifies_constant_time_secret_eq() {
        let injected = DeepLinkAction::Session {
            session_id: "abc\r\nFAKE_CMD".to_string(),
        };
        let wire = serialize_ipc_command(Some(&injected));
        assert!(!wire.contains('\n') && !wire.contains('\r'));
        assert!(constant_time_eq("secret-123", "secret-123"));
        assert!(!constant_time_eq("secret-123", "secret-124"));
        assert!(!constant_time_eq("short", "longer"));
    }
}
