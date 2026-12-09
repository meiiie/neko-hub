use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use gravity_core::HubRuntime;
use gravity_protocol::{HubEvent, HubEventPayload, HubSettings, RunStatus};
use serde::Serialize;
use tracing::warn;

use crate::AppState;

const TURN_DONE_COOLDOWN: Duration = Duration::from_secs(8);
const HTTP_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Clone, Copy)]
pub enum NotifyKind {
    Approval,
    TurnDone,
    Error,
    Test,
}

impl NotifyKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Approval => "approval",
            Self::TurnDone => "turn_done",
            Self::Error => "error",
            Self::Test => "test",
        }
    }

    fn ntfy_priority(self) -> &'static str {
        match self {
            Self::Approval => "urgent",
            Self::Error => "high",
            Self::TurnDone | Self::Test => "default",
        }
    }

    fn ntfy_tags(self) -> &'static str {
        match self {
            Self::Approval => "lock,bell",
            Self::TurnDone => "white_check_mark,robot",
            Self::Error => "warning,x",
            Self::Test => "sparkles,cat",
        }
    }
}

#[derive(Debug, Clone)]
pub struct OutboundAlert {
    pub kind: NotifyKind,
    pub title: String,
    pub body: String,
    pub session_id: Option<String>,
    pub click_url: String,
    pub device_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelTestResult {
    pub channel: String,
    pub ok: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationTestResponse {
    pub results: Vec<ChannelTestResult>,
}

fn validate_external_url(raw: &str) -> Result<url::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL trống".to_string());
    }
    let parsed = url::Url::parse(trimmed).map_err(|_| "URL không hợp lệ".to_string())?;
    match parsed.scheme() {
        "https" | "http" => {}
        _ => return Err("Chỉ hỗ trợ giao thức http/https".to_string()),
    }
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if host.is_empty()
        || host == "localhost"
        || host == "127.0.0.1"
        || host == "::1"
        || host == "0.0.0.0"
        || host.starts_with("169.254.")
    {
        return Err("Không cho phép gửi webhook tới địa chỉ loopback/metadata".to_string());
    }
    Ok(parsed)
}

fn build_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(HTTP_TIMEOUT)
        .user_agent(concat!("NekoHub/", env!("CARGO_PKG_VERSION")))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

async fn send_ntfy(
    client: &reqwest::Client,
    topic_url: &str,
    alert: &OutboundAlert,
) -> Result<String, String> {
    let parsed = validate_external_url(topic_url)?;
    let resp = client
        .post(parsed)
        .header("Title", alert.title.as_str())
        .header("Priority", alert.kind.ntfy_priority())
        .header("Tags", alert.kind.ntfy_tags())
        .header("Click", alert.click_url.as_str())
        .body(alert.body.clone())
        .send()
        .await
        .map_err(|e| format!("Lỗi mạng ntfy: {e}"))?;
    if resp.status().is_success() {
        Ok(format!("HTTP {}", resp.status().as_u16()))
    } else {
        Err(format!("ntfy trả về HTTP {}", resp.status().as_u16()))
    }
}

async fn send_telegram(
    client: &reqwest::Client,
    bot_token: &str,
    chat_id: &str,
    alert: &OutboundAlert,
) -> Result<String, String> {
    let token = bot_token.trim();
    let chat = chat_id.trim();
    if token.is_empty() || chat.is_empty() {
        return Err("Thiếu Bot Token hoặc Chat ID".to_string());
    }
    let api_url = format!("https://api.telegram.org/bot{token}/sendMessage");
    let text = format!("{}\n{}", alert.title, alert.body);
    let payload = serde_json::json!({
        "chat_id": chat,
        "text": text,
        "disable_web_page_preview": true,
        "reply_markup": {
            "inline_keyboard": [[
                { "text": "Mở NekoHub", "url": alert.click_url }
            ]]
        }
    });
    let resp = client
        .post(api_url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Lỗi mạng Telegram: {e}"))?;
    if resp.status().is_success() {
        Ok("Đã gửi Telegram".to_string())
    } else {
        Err(format!("Telegram trả về HTTP {}", resp.status().as_u16()))
    }
}

async fn send_webhook(
    client: &reqwest::Client,
    webhook_url: &str,
    alert: &OutboundAlert,
) -> Result<String, String> {
    let parsed = validate_external_url(webhook_url)?;
    let content = format!("**{}**\n{}\n{}", alert.title, alert.body, alert.click_url);
    let payload = serde_json::json!({
        "content": content,
        "title": alert.title,
        "body": alert.body,
        "event": alert.kind.as_str(),
        "sessionId": alert.session_id,
        "device": alert.device_name,
        "url": alert.click_url,
    });
    let resp = client
        .post(parsed)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Lỗi mạng webhook: {e}"))?;
    if resp.status().is_success() {
        Ok(format!("HTTP {}", resp.status().as_u16()))
    } else {
        Err(format!("Webhook trả về HTTP {}", resp.status().as_u16()))
    }
}

async fn dispatch_to_configured_channels(
    settings: &HubSettings,
    alert: &OutboundAlert,
) -> Vec<ChannelTestResult> {
    let client = build_http_client();
    let mut results = Vec::new();

    if let Some(ref ntfy_url) = settings.ntfy_topic_url
        && !ntfy_url.trim().is_empty()
    {
        match send_ntfy(&client, ntfy_url, alert).await {
            Ok(detail) => results.push(ChannelTestResult {
                channel: "ntfy".to_string(),
                ok: true,
                detail,
            }),
            Err(detail) => results.push(ChannelTestResult {
                channel: "ntfy".to_string(),
                ok: false,
                detail,
            }),
        }
    }

    if let (Some(token), Some(chat)) = (&settings.telegram_bot_token, &settings.telegram_chat_id)
        && !token.trim().is_empty()
        && !chat.trim().is_empty()
    {
        match send_telegram(&client, token, chat, alert).await {
            Ok(detail) => results.push(ChannelTestResult {
                channel: "telegram".to_string(),
                ok: true,
                detail,
            }),
            Err(detail) => results.push(ChannelTestResult {
                channel: "telegram".to_string(),
                ok: false,
                detail,
            }),
        }
    }

    if let Some(ref wh_url) = settings.webhook_url
        && !wh_url.trim().is_empty()
    {
        match send_webhook(&client, wh_url, alert).await {
            Ok(detail) => results.push(ChannelTestResult {
                channel: "webhook".to_string(),
                ok: true,
                detail,
            }),
            Err(detail) => results.push(ChannelTestResult {
                channel: "webhook".to_string(),
                ok: false,
                detail,
            }),
        }
    }

    results
}

fn has_any_external_channel(settings: &HubSettings) -> bool {
    settings
        .ntfy_topic_url
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
        || (settings
            .telegram_bot_token
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
            && settings
                .telegram_chat_id
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty()))
        || settings
            .webhook_url
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
}

fn resolve_device_name(settings: &HubSettings) -> String {
    settings
        .device_alias
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or_else(|| std::env::var("COMPUTERNAME").ok())
        .or_else(|| std::env::var("HOSTNAME").ok())
        .unwrap_or_else(|| "NekoHub PC".to_string())
}

fn resolve_click_url(public_origin: Option<&str>, session_id: Option<&str>) -> String {
    let base = public_origin
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("https://nekohub.holilihu.online/app")
        .trim_end_matches('/');
    match session_id {
        Some(sid) if !sid.is_empty() && base != "https://nekohub.holilihu.online/app" => {
            format!("{base}/?session={sid}")
        }
        _ => base.to_string(),
    }
}

/// Spawns the background mobile push dispatcher subscribing to `HubRuntime` events.
/// Pushes Lock-Screen alerts over ntfy.sh / Telegram / Discord Webhook even when mobile screens sleep.
pub fn spawn_dispatcher(runtime: Arc<HubRuntime>, public_origin: Option<String>) {
    tokio::spawn(async move {
        let mut rx = runtime.subscribe_events();
        let mut prev_status: HashMap<String, RunStatus> = HashMap::new();
        let mut last_done_sent: HashMap<String, Instant> = HashMap::new();

        loop {
            let published = match rx.recv().await {
                Ok(ev) => ev,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            };

            // Fast zero-alloc prefilter so streamed assistant token deltas cost < 10ns.
            if !published.json.contains("\"approval_requested\"")
                && !published.json.contains("\"session_status_changed\"")
            {
                continue;
            }
            let Ok(event) = serde_json::from_str::<HubEvent>(&published.json) else {
                continue;
            };

            let settings = runtime.get_settings().await;
            let device_name = resolve_device_name(&settings);

            let alert: Option<OutboundAlert> = match event.payload {
                HubEventPayload::ApprovalRequested { approval } if settings.notify_on_approval => {
                    Some(OutboundAlert {
                        kind: NotifyKind::Approval,
                        title: format!("🔒 Cần duyệt lệnh · {device_name}"),
                        body: format!(
                            "{} — Chạm để mở NekoHub và phê duyệt.",
                            approval.title.trim()
                        ),
                        session_id: Some(approval.session_id.clone()),
                        click_url: resolve_click_url(
                            public_origin.as_deref(),
                            Some(&approval.session_id),
                        ),
                        device_name: device_name.clone(),
                    })
                }
                HubEventPayload::SessionStatusChanged { status, title } => {
                    let Some(session_id) = published
                        .session_id
                        .as_deref()
                        .or(event.session_id.as_deref())
                    else {
                        continue;
                    };
                    let prior = prev_status.insert(session_id.to_string(), status);
                    let session_title = match title.filter(|t| !t.trim().is_empty()) {
                        Some(t) => t,
                        None => runtime
                            .session_title_for(session_id)
                            .await
                            .unwrap_or_else(|| "Phiên AI".to_string()),
                    };

                    if status == RunStatus::Idle
                        && prior == Some(RunStatus::Running)
                        && settings.notify_on_turn_done
                    {
                        let cooled_down = last_done_sent
                            .get(session_id)
                            .is_none_or(|t| t.elapsed() >= TURN_DONE_COOLDOWN);
                        if cooled_down {
                            last_done_sent.insert(session_id.to_string(), Instant::now());
                            Some(OutboundAlert {
                                kind: NotifyKind::TurnDone,
                                title: format!("✅ Hoàn tất · {session_title}"),
                                body: format!("Agent đã xử lý xong trên {device_name}."),
                                session_id: Some(session_id.to_string()),
                                click_url: resolve_click_url(
                                    public_origin.as_deref(),
                                    Some(session_id),
                                ),
                                device_name: device_name.clone(),
                            })
                        } else {
                            None
                        }
                    } else if status == RunStatus::Error
                        && prior != Some(RunStatus::Error)
                        && settings.notify_on_error
                    {
                        Some(OutboundAlert {
                            kind: NotifyKind::Error,
                            title: format!("⚠️ Phiên gặp lỗi · {session_title}"),
                            body: format!("Kiểm tra tiến trình trên {device_name}."),
                            session_id: Some(session_id.to_string()),
                            click_url: resolve_click_url(
                                public_origin.as_deref(),
                                Some(session_id),
                            ),
                            device_name: device_name.clone(),
                        })
                    } else {
                        None
                    }
                }
                _ => None,
            };

            if let Some(alert) = alert
                && has_any_external_channel(&settings)
            {
                let cfg = settings.clone();
                tokio::spawn(async move {
                    let outcomes = dispatch_to_configured_channels(&cfg, &alert).await;
                    for r in outcomes {
                        if !r.ok {
                            warn!("mobile push [{}] failed: {}", r.channel, r.detail);
                        }
                    }
                });
            }
        }
    });
}

/// `POST /api/notifications/test` — sends a real test notification across every configured external channel.
pub(crate) async fn api_test_notifications(
    State(state): State<AppState>,
) -> Json<NotificationTestResponse> {
    let settings = state.runtime.get_settings().await;
    let device_name = resolve_device_name(&settings);
    let alert = OutboundAlert {
        kind: NotifyKind::Test,
        title: format!("✨ NekoHub · Thử thông báo từ {device_name}"),
        body: "Kết nối thông báo màn hình khóa đã sẵn sàng! Bạn sẽ nhận tin khi AI cần duyệt lệnh hoặc hoàn tất tác vụ.".to_string(),
        session_id: None,
        click_url: resolve_click_url(state.network.public_origin.as_deref(), None),
        device_name,
    };
    let results = dispatch_to_configured_channels(&settings, &alert).await;
    Json(NotificationTestResponse { results })
}
