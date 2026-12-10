pub mod assets;
pub mod auth;
pub mod cdp_injector;
pub mod desktop_bridge;
pub mod fleet;
mod handlers;
pub mod ios_installer;
pub mod lifecycle;
pub mod notifications;
pub mod orchestration;
pub mod relay_client;
pub mod updater;
mod ws;

use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::Arc;

use axum::extract::{DefaultBodyLimit, Extension, Request, State};
use axum::http::StatusCode;
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use gravity_core::HubRuntime;
use serde_json::json;
use tower_http::compression::CompressionLayer;
use tower_http::trace::TraceLayer;

pub use auth::{AuthConfig, SESSION_COOKIE_NAME};
use handlers::SessionJsonCache;
pub use ios_installer::IosInstallerState;

#[derive(Clone, Debug)]
pub struct NetworkInfo {
    pub bind_addr: SocketAddr,
    pub lan_origin: Option<String>,
    pub public_origin: Option<String>,
    pub is_loopback_only: bool,
}

impl NetworkInfo {
    pub fn from_bind(bind_addr: SocketAddr, public_url: Option<String>) -> Self {
        let is_loopback_only = bind_addr.ip().is_loopback();
        let lan_origin = detect_lan_ipv4().map(|ip| format!("http://{ip}:{}", bind_addr.port()));
        let public_origin = public_url
            .map(|u| u.trim().trim_end_matches('/').to_string())
            .filter(|u| !u.is_empty());
        Self {
            bind_addr,
            lan_origin,
            public_origin,
            is_loopback_only,
        }
    }
}

fn detect_lan_ipv4() -> Option<IpAddr> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect("1.1.1.1:80").ok()?;
    let ip = sock.local_addr().ok()?.ip();
    match ip {
        IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_link_local() && !v4.is_unspecified() => {
            Some(IpAddr::V4(v4))
        }
        _ => None,
    }
}

#[derive(Clone)]
pub struct AppState {
    pub runtime: Arc<HubRuntime>,
    pub auth: AuthConfig,
    pub network: NetworkInfo,
    pub ios_installer: IosInstallerState,
    pub cloud_relay: relay_client::CloudRelayState,
    pub desktop_bridge: Arc<desktop_bridge::HttpDesktopBridge>,
}

async fn auth_middleware(State(state): State<AppState>, req: Request, next: Next) -> Response {
    if state.auth.authorize_headers(req.headers(), None) {
        next.run(req).await
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        )
            .into_response()
    }
}

async fn security_headers_middleware(req: Request, next: Next) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers
        .entry("x-content-type-options")
        .or_insert(axum::http::HeaderValue::from_static("nosniff"));
    headers
        .entry("x-frame-options")
        .or_insert(axum::http::HeaderValue::from_static("SAMEORIGIN"));
    headers
        .entry("referrer-policy")
        .or_insert(axum::http::HeaderValue::from_static(
            "strict-origin-when-cross-origin",
        ));
    headers
        .entry("permissions-policy")
        .or_insert(axum::http::HeaderValue::from_static(
            "camera=(), geolocation=(), payment=()",
        ));
    headers
        .entry("cross-origin-opener-policy")
        .or_insert(axum::http::HeaderValue::from_static(
            "same-origin-allow-popups",
        ));
    headers
        .entry("cross-origin-resource-policy")
        .or_insert(axum::http::HeaderValue::from_static("same-origin"));
    headers
        .entry("content-security-policy")
        .or_insert(axum::http::HeaderValue::from_static(
            "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
        ));
    resp
}

pub fn build_router(state: AppState) -> Router {
    let protected_api = Router::new()
        .route("/api/auth/pair-info", get(handlers::auth_pair_info))
        .route("/api/update", get(updater::api_update_check))
        .route("/api/update/apply", post(updater::api_update_apply))
        .route("/api/cloud/status", get(relay_client::api_cloud_status))
        .route(
            "/api/cloud/pair-qr",
            post(relay_client::api_cloud_start_pair_qr),
        )
        .route(
            "/api/desktop-bridge/status",
            get(desktop_bridge::api_desktop_bridge_status),
        )
        .route(
            "/api/desktop-bridge/install",
            post(desktop_bridge::api_desktop_bridge_install),
        )
        .route(
            "/api/desktop-bridge/uninstall",
            post(desktop_bridge::api_desktop_bridge_uninstall),
        )
        .route(
            "/api/desktop-bridge/nudge",
            post(desktop_bridge::api_desktop_bridge_nudge),
        )
        .route(
            "/api/desktop-bridge/create-cdp-shortcut",
            post(desktop_bridge::api_desktop_bridge_create_cdp_shortcut),
        )
        .route("/api/health", get(handlers::api_health))
        .route(
            "/api/projects",
            get(handlers::api_list_projects).post(handlers::api_pin_project),
        )
        .route("/api/projects/{key}", delete(handlers::api_unpin_project))
        .route("/api/customizations", get(handlers::api_customizations))
        .route("/api/usage", get(handlers::api_usage))
        .route(
            "/api/settings",
            get(handlers::api_get_settings).put(handlers::api_update_settings),
        )
        .route(
            "/api/prompts",
            get(handlers::api_list_prompts).post(handlers::api_create_prompt),
        )
        .route(
            "/api/prompts/{id}",
            axum::routing::put(handlers::api_update_prompt).delete(handlers::api_delete_prompt),
        )
        .route("/api/prompts/{id}/use", post(handlers::api_use_prompt))
        .route("/api/workspace/files", get(handlers::api_workspace_files))
        .route("/api/workspace/git", get(handlers::api_workspace_git))
        .route("/api/workspace/exec", post(handlers::api_workspace_exec))
        .route("/api/fleet/status", get(fleet::api_fleet_status))
        .route("/api/fleet/projects", get(fleet::api_fleet_projects))
        .route("/api/fleet/peers", post(fleet::api_fleet_add_peer))
        .route("/api/fleet/peers/test", post(fleet::api_fleet_test_peer))
        .route(
            "/api/fleet/peers/{id}",
            delete(fleet::api_fleet_delete_peer),
        )
        .route(
            "/api/nodes/{node_id}/{*rest}",
            axum::routing::any(fleet::api_node_proxy),
        )
        .route("/api/accounts", get(fleet::api_list_accounts))
        .route("/api/accounts/snapshot", post(fleet::api_snapshot_account))
        .route(
            "/api/accounts/{id}/activate",
            post(fleet::api_activate_account),
        )
        .route("/api/accounts/{id}", delete(fleet::api_delete_account))
        .route(
            "/api/provider-accounts",
            get(orchestration::api_list_provider_accounts)
                .post(orchestration::api_create_provider_account),
        )
        .route(
            "/api/provider-accounts/{id}/activate",
            post(orchestration::api_activate_provider_account),
        )
        .route(
            "/api/provider-accounts/{id}",
            delete(orchestration::api_delete_provider_account),
        )
        .route("/api/bus/sessions", get(orchestration::api_bus_sessions))
        .route("/api/bus/messages", get(orchestration::api_bus_messages))
        .route("/api/bus/spawn", post(orchestration::api_bus_spawn))
        .route("/api/bus/send", post(orchestration::api_bus_send))
        .route(
            "/api/bus/summary/{session_id}",
            get(orchestration::api_bus_summary),
        )
        .route(
            "/api/gates",
            get(orchestration::api_list_gates).post(orchestration::api_create_gate),
        )
        .route(
            "/api/gates/{id}/approve",
            post(orchestration::api_approve_gate),
        )
        .route(
            "/api/gates/{id}/reject",
            post(orchestration::api_reject_gate),
        )
        .route(
            "/api/butler",
            get(orchestration::api_get_butler).put(orchestration::api_update_butler),
        )
        .route(
            "/api/butler/message",
            post(orchestration::api_butler_message),
        )
        .route(
            "/api/butler/pings/{id}/dismiss",
            post(orchestration::api_dismiss_butler_ping),
        )
        .route(
            "/api/butler/pings/dismiss-all",
            post(orchestration::api_dismiss_all_butler_pings),
        )
        .route(
            "/api/butler/memory/append",
            post(orchestration::api_append_butler_memory),
        )
        .route(
            "/api/butler/recipes",
            get(orchestration::api_list_butler_recipes)
                .post(orchestration::api_create_butler_recipe),
        )
        .route(
            "/api/butler/recipes/{id}",
            axum::routing::put(orchestration::api_update_butler_recipe)
                .delete(orchestration::api_delete_butler_recipe),
        )
        .route(
            "/api/butler/recipes/{id}/run",
            post(orchestration::api_run_butler_recipe_now),
        )
        .route("/api/files/preview", get(handlers::api_file_preview))
        .route("/api/files/raw", get(handlers::api_file_raw))
        .route("/api/sync", post(handlers::api_sync))
        .route(
            "/api/sessions",
            post(handlers::api_create_session).layer(DefaultBodyLimit::max(32 * 1024 * 1024)),
        )
        .route("/api/sessions/{id}", get(handlers::api_get_session))
        .route(
            "/api/sessions/{id}/media/{filename}",
            get(handlers::api_get_session_media),
        )
        .route(
            "/api/sessions/{id}/attach",
            post(handlers::api_attach_session),
        )
        .route(
            "/api/sessions/{id}/prompt",
            post(handlers::api_send_prompt).layer(DefaultBodyLimit::max(32 * 1024 * 1024)),
        )
        .route(
            "/api/sessions/{id}/queue/{qid}",
            axum::routing::patch(handlers::api_update_queued_message)
                .delete(handlers::api_delete_queued_message),
        )
        .route(
            "/api/sessions/{id}/queue/{qid}/send-now",
            post(handlers::api_send_queued_now),
        )
        .route(
            "/api/sessions/{id}/queue/{qid}/move",
            post(handlers::api_move_queued_message),
        )
        .route("/api/sessions/{id}/cancel", post(handlers::api_cancel_turn))
        .route("/api/sessions/{id}/config", post(handlers::api_set_config))
        .route(
            "/api/approvals/{request_id}",
            post(handlers::api_respond_approval),
        )
        .route("/api/ios/status", get(ios_installer::api_ios_status))
        .route(
            "/api/notifications/test",
            post(notifications::api_test_notifications),
        )
        .route(
            "/api/ios/account",
            delete(ios_installer::api_ios_account_logout),
        )
        .route(
            "/api/ios/account/login",
            post(ios_installer::api_ios_account_login),
        )
        .route(
            "/api/ios/devmode/reveal",
            post(ios_installer::api_ios_reveal_devmode),
        )
        .route(
            "/api/ios/upload-ipa",
            post(ios_installer::api_ios_upload_ipa).layer(DefaultBodyLimit::max(125 * 1024 * 1024)),
        )
        .route(
            "/api/ios/fetch-github-ipa",
            post(ios_installer::api_ios_fetch_github_ipa),
        )
        .route(
            "/api/ios/install/start",
            post(ios_installer::api_ios_install_start),
        )
        .route(
            "/api/ios/install/2fa",
            post(ios_installer::api_ios_install_2fa),
        )
        .route(
            "/api/ios/install/reset",
            post(ios_installer::api_ios_install_reset),
        )
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            auth_middleware,
        ));

    Router::new()
        .route("/healthz", get(handlers::healthz))
        .route("/api/auth/pair", post(handlers::auth_pair))
        .route("/api/auth/status", get(handlers::auth_status))
        .merge(protected_api)
        .route("/ws", get(ws::ws_handler))
        .fallback(assets::serve_static)
        .layer(middleware::from_fn(security_headers_middleware))
        .layer(Extension(SessionJsonCache::default()))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

#[cfg(test)]
mod security_tests {
    use super::*;
    use axum::body::Body;
    use tower::ServiceExt;

    #[tokio::test]
    async fn security_headers_middleware_sets_all_seven_headers() {
        let app = Router::new()
            .route("/probe", get(|| async { "ok" }))
            .layer(middleware::from_fn(security_headers_middleware));

        let resp = app
            .oneshot(
                Request::builder()
                    .uri("/probe")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");

        assert_eq!(resp.status(), StatusCode::OK);
        let h = resp.headers();
        assert_eq!(h.get("x-content-type-options").unwrap(), "nosniff");
        assert_eq!(h.get("x-frame-options").unwrap(), "SAMEORIGIN");
        assert_eq!(
            h.get("referrer-policy").unwrap(),
            "strict-origin-when-cross-origin"
        );
        assert_eq!(
            h.get("permissions-policy").unwrap(),
            "camera=(), geolocation=(), payment=()"
        );
        assert_eq!(
            h.get("cross-origin-opener-policy").unwrap(),
            "same-origin-allow-popups"
        );
        assert_eq!(
            h.get("cross-origin-resource-policy").unwrap(),
            "same-origin"
        );
        assert_eq!(
            h.get("content-security-policy").unwrap(),
            "frame-ancestors 'self'; object-src 'none'; base-uri 'self'"
        );
    }
}
