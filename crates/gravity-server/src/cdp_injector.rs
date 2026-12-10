use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message as WsMsg;
#[cfg(windows)]
use tracing::debug;
use tracing::info;

pub const DEFAULT_CDP_PORT: u16 = 9222;
const CANDIDATE_CDP_PORTS: [u16; 3] = [9222, 9000, 9223];

#[derive(Clone, Debug)]
pub struct CdpTargetInfo {
    pub port: u16,
    pub title: String,
    pub url: String,
    pub ws_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCdpTarget {
    #[serde(default, rename = "type")]
    target_type: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    web_socket_debugger_url: Option<String>,
}

fn candidate_ports() -> Vec<u16> {
    let mut ports = Vec::with_capacity(4);
    if let Ok(raw) = std::env::var("NEKOHUB_CDP_PORT")
        && let Ok(p) = raw.trim().parse::<u16>()
        && p > 0
    {
        ports.push(p);
    }
    for p in CANDIDATE_CDP_PORTS {
        if !ports.contains(&p) {
            ports.push(p);
        }
    }
    ports
}

fn pick_best_antigravity_target(port: u16, targets: &[RawCdpTarget]) -> Option<CdpTargetInfo> {
    let usable: Vec<&RawCdpTarget> = targets
        .iter()
        .filter(|t| {
            t.target_type == "page"
                && t.web_socket_debugger_url
                    .as_deref()
                    .is_some_and(|u| !u.trim().is_empty())
                && !t.url.starts_with("devtools://")
                && !t.url.starts_with("chrome-extension://")
                && !t.url.starts_with("chrome://")
                && !t.url.starts_with("data:")
                && !t.url.starts_with("about:")
        })
        .collect();

    let is_local_workbench = |t: &&RawCdpTarget| {
        let ul = t.url.to_ascii_lowercase();
        let tl = t.title.to_ascii_lowercase();
        ul.starts_with("https://127.0.0.1:")
            || ul.starts_with("http://127.0.0.1:")
            || ul.starts_with("https://localhost:")
            || ul.starts_with("http://localhost:")
            || ul.starts_with("file://")
            || tl.contains("antigravity")
            || ul.contains("antigravity")
            || ul.contains("workbench")
            || ul.contains("jetski")
    };

    let best = usable
        .iter()
        .find(|t| {
            let ul = t.url.to_ascii_lowercase();
            let tl = t.title.to_ascii_lowercase();
            (ul.starts_with("https://127.0.0.1:")
                || ul.starts_with("http://127.0.0.1:")
                || ul.starts_with("file://"))
                && (tl.contains("antigravity") || ul.contains("/c/") || ul.contains("workbench"))
        })
        .or_else(|| usable.iter().find(|t| is_local_workbench(t)))?;

    Some(CdpTargetInfo {
        port,
        title: best.title.clone(),
        url: best.url.clone(),
        ws_url: best.web_socket_debugger_url.clone()?,
    })
}

/// Probes strictly localhost (`127.0.0.1`) CDP ports (`9222`, `9000`, `9223` or `NEKOHUB_CDP_PORT`)
/// with a fast 220 ms timeout. Only succeeds when the user explicitly launched Antigravity with
/// `--remote-debugging-port=9222`.
pub async fn probe_cdp_target(client: &reqwest::Client) -> Option<CdpTargetInfo> {
    for port in candidate_ports() {
        let url = format!("http://127.0.0.1:{port}/json/list");
        let Ok(resp) = client
            .get(&url)
            .timeout(Duration::from_millis(220))
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(targets) = resp.json::<Vec<RawCdpTarget>>().await else {
            continue;
        };
        if let Some(found) = pick_best_antigravity_target(port, &targets) {
            return Some(found);
        }
    }
    None
}

async fn send_cdp_call<S>(
    ws: &mut S,
    next_id: &mut u64,
    method: &str,
    params: Value,
) -> Result<Value, String>
where
    S: futures_util::Sink<WsMsg, Error = tokio_tungstenite::tungstenite::Error>
        + futures_util::Stream<Item = Result<WsMsg, tokio_tungstenite::tungstenite::Error>>
        + Unpin,
{
    let id = *next_id;
    *next_id += 1;
    let frame = json!({
        "id": id,
        "method": method,
        "params": params,
    });
    ws.send(WsMsg::Text(frame.to_string().into()))
        .await
        .map_err(|e| format!("cdp send {method}: {e}"))?;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(4);
    loop {
        let now = tokio::time::Instant::now();
        if now >= deadline {
            return Err(format!("cdp timeout waiting for {method}"));
        }
        let msg = tokio::time::timeout(deadline - now, ws.next())
            .await
            .map_err(|_| format!("cdp timeout waiting for {method}"))?
            .ok_or_else(|| format!("cdp socket closed during {method}"))?
            .map_err(|e| format!("cdp read error during {method}: {e}"))?;

        let WsMsg::Text(text) = msg else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        if val.get("id").and_then(Value::as_u64) == Some(id) {
            if let Some(err) = val.get("error") {
                return Err(format!("cdp {method} error: {err}"));
            }
            return Ok(val.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

/// Injects a real `USER_EXPLICIT` prompt directly into the active Antigravity Desktop Electron
/// composer over opt-in localhost CDP (`127.0.0.1:<port>`):
/// 1. Verifies the target conversation matches `conversation_id` or `session_title` (switching
///    via sidebar if clickable, or aborting safely with `conversation_mismatch` so we never
///    inject into the wrong chat).
/// 2. Focuses the visible chat composer and dispatches official `Input.insertText` (real trusted
///    Chromium input events without touching the OS clipboard).
/// 3. Clicks the enabled Send button or dispatches `Input.dispatchKeyEvent(Enter)`.
pub async fn inject_prompt_via_cdp(
    client: &reqwest::Client,
    conversation_id: &str,
    session_title: Option<&str>,
    prompt: &str,
) -> Result<String, String> {
    let target = probe_cdp_target(client)
        .await
        .ok_or_else(|| "cdp_unavailable".to_string())?;

    let (mut ws, _) = tokio::time::timeout(
        Duration::from_secs(3),
        tokio_tungstenite::connect_async(&target.ws_url),
    )
    .await
    .map_err(|_| "cdp_connect_timeout".to_string())?
    .map_err(|e| format!("cdp_connect_error: {e}"))?;

    let mut next_id: u64 = 1;

    // Enable Runtime briefly to collect iframe / webview execution contexts in Electron.
    let enable_id = next_id;
    next_id += 1;
    let _ = ws
        .send(WsMsg::Text(
            json!({ "id": enable_id, "method": "Runtime.enable", "params": {} })
                .to_string()
                .into(),
        ))
        .await;

    let mut context_ids: Vec<Option<i64>> = vec![None];
    let collect_until = tokio::time::Instant::now() + Duration::from_millis(160);
    while tokio::time::Instant::now() < collect_until {
        let rem = collect_until.saturating_duration_since(tokio::time::Instant::now());
        match tokio::time::timeout(rem, ws.next()).await {
            Ok(Some(Ok(WsMsg::Text(text)))) => {
                if let Ok(val) = serde_json::from_str::<Value>(&text)
                    && val.get("method").and_then(Value::as_str)
                        == Some("Runtime.executionContextCreated")
                    && let Some(cid) = val
                        .get("params")
                        .and_then(|p| p.get("context"))
                        .and_then(|c| c.get("id"))
                        .and_then(Value::as_i64)
                    && !context_ids.contains(&Some(cid))
                {
                    context_ids.push(Some(cid));
                }
            }
            _ => break,
        }
    }

    let safe_cid = serde_json::to_string(conversation_id).unwrap_or_else(|_| "\"\"".to_string());
    let safe_title =
        serde_json::to_string(session_title.unwrap_or("")).unwrap_or_else(|_| "\"\"".to_string());
    let safe_prompt = serde_json::to_string(prompt).unwrap_or_else(|_| "\"\"".to_string());

    let focus_expr = format!(
        r#"(async () => {{
  const targetCid = ({safe_cid} || "").trim().toLowerCase();
  const targetTitle = ({safe_title} || "").trim().toLowerCase();
  const titlePrefix = targetTitle.length >= 12 ? targetTitle.slice(0, 28) : targetTitle;

  const isVisible = (el) => {{
    if (!el || el.offsetParent === null) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 100 && r.height >= 16;
  }};

  const findEditor = () => {{
    const selectors = [
      '.surface-composer-card [contenteditable="true"]',
      '.surface-composer [contenteditable="true"]',
      '[contenteditable="true"][aria-label*="Message" i]',
      '[contenteditable="true"][role="combobox"]',
      '#conversation [contenteditable="true"]',
      '#chat [contenteditable="true"]',
      '#cascade [contenteditable="true"]',
      'main [contenteditable="true"][role="textbox"]',
      '[contenteditable="true"][role="textbox"]',
      'main textarea',
      'textarea[placeholder]'
    ];
    for (const sel of selectors) {{
      const list = [...document.querySelectorAll(sel)].filter(isVisible);
      if (list.length > 0) {{
        list.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
        return list[0];
      }}
    }}
    return null;
  }};

  const findComposerCard = (ed) => {{
    if (!ed) return null;
    return (
      ed.closest('.surface-composer-card, .surface-composer, form') ||
      ed.parentElement?.parentElement?.parentElement?.parentElement?.parentElement ||
      null
    );
  }};

  const checkMatches = () => {{
    const href = (window.location.href || "").toLowerCase();
    if (targetCid && href.includes("/c/" + targetCid)) return true;
    if (targetCid && href.includes(targetCid)) return true;
    const activeEl = document.querySelector('[aria-current="page"], [data-active="true"], [data-selected="true"]');
    if (activeEl) {{
      const at = (activeEl.textContent || "").trim().toLowerCase();
      const ah = (activeEl.getAttribute("href") || activeEl.getAttribute("data-conversation-id") || "").toLowerCase();
      if (targetCid && ah.includes(targetCid)) return true;
      if (titlePrefix && at.includes(titlePrefix)) return true;
    }}
    const docTitle = (document.title || "").toLowerCase();
    if (titlePrefix && docTitle.includes(titlePrefix)) return true;
    return false;
  }};

  if (!checkMatches() && targetCid) {{
    // Antigravity 2.0 mounts direct `<a href="/c/<conversation_id>">` SPA links in the sidebar.
    const exactLink = [...document.querySelectorAll('a[href*="/c/"]')].find((a) =>
      (a.getAttribute("href") || "").toLowerCase().includes("/c/" + targetCid)
    );
    if (exactLink) {{
      exactLink.click();
    }} else {{
      const navItems = [...document.querySelectorAll('aside a, aside button, nav a, nav button, [role="listitem"], [role="treeitem"]')];
      const matchRow = navItems.find((el) => {{
        const h = (el.getAttribute("href") || el.getAttribute("data-conversation-id") || "").toLowerCase();
        const t = (el.textContent || "").trim().toLowerCase();
        return h.includes(targetCid) || (titlePrefix && t.includes(titlePrefix));
      }});
      if (matchRow) {{
        matchRow.click();
      }}
    }}

    // Wait up to 1.4s for the SPA route and target composer to mount.
    const deadline = Date.now() + 1400;
    while (Date.now() < deadline) {{
      if (checkMatches() && findEditor()) break;
      await new Promise((r) => setTimeout(r, 80));
    }}
  }}

  if (!checkMatches()) {{
    // Safety: never inject into a different conversation if the URL shows another UUID.
    const hrefHasOtherUuid = /[0-9a-f]{{8}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{12}}/i.test(window.location.href || "");
    if (hrefHasOtherUuid) {{
      return {{ ok: false, reason: "conversation_mismatch" }};
    }}
  }}

  const editor = findEditor();
  if (!editor) return {{ ok: false, reason: "editor_not_found" }};

  // Busy guard strictly scoped inside the active composer card so we never match unrelated buttons.
  const card = findComposerCard(editor);
  if (card) {{
    const cancelBtn = card.querySelector(
      '[data-tooltip-id*="cancel" i], [data-tooltip-id*="stop" i], button[aria-label*="Stop generating" i], button[aria-label*="Stop" i]:not([aria-label*="Voice" i]), button[aria-label*="Cancel" i]'
    );
    if (cancelBtn && cancelBtn.offsetParent !== null) {{
      return {{ ok: false, reason: "busy" }};
    }}
  }}

  editor.focus();
  if (editor.tagName === "TEXTAREA" || editor.tagName === "INPUT") {{
    editor.value = "";
  }} else {{
    try {{
      document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
    }} catch {{}}
  }}
  return {{ ok: true, focused: true }};
}})()"#
    );

    let mut matched_ctx: Option<Option<i64>> = None;
    let mut last_reason = String::from("no_context");
    for ctx in &context_ids {
        let mut params = json!({
            "expression": focus_expr,
            "returnByValue": true,
            "awaitPromise": true,
        });
        if let Some(cid) = ctx
            && let Some(obj) = params.as_object_mut()
        {
            obj.insert("contextId".to_string(), json!(cid));
        }
        if let Ok(res) = send_cdp_call(&mut ws, &mut next_id, "Runtime.evaluate", params).await
            && let Some(val) = res.get("result").and_then(|r| r.get("value"))
        {
            if val.get("ok").and_then(Value::as_bool) == Some(true) {
                matched_ctx = Some(*ctx);
                break;
            }
            if let Some(reason) = val.get("reason").and_then(Value::as_str) {
                last_reason = reason.to_string();
                if reason == "busy" || reason == "conversation_mismatch" {
                    let _ = ws.close(None).await;
                    return Err(last_reason);
                }
            }
        }
    }

    let Some(active_ctx) = matched_ctx else {
        let _ = ws.close(None).await;
        return Err(last_reason);
    };

    // Phase 2: Insert genuine trusted text via official CDP `Input.insertText`.
    let _ = send_cdp_call(
        &mut ws,
        &mut next_id,
        "Input.insertText",
        json!({ "text": prompt }),
    )
    .await;

    // Phase 3: Confirm text landed (fallback execCommand if needed) & click Send button strictly
    // inside `.surface-composer-card` (never global `button[type="submit"]` which matches top menu).
    let submit_expr = format!(
        r#"(async () => {{
  const textToInsert = {safe_prompt};
  const editor =
    document.querySelector('.surface-composer-card [contenteditable="true"], .surface-composer [contenteditable="true"], [contenteditable="true"][aria-label*="Message" i], [contenteditable="true"][role="combobox"]') ||
    document.activeElement;
  const readText = (el) =>
    el ? (el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? el.value || "" : el.textContent || "") : "";

  if (editor && !readText(editor).trim()) {{
    editor.focus();
    let inserted = false;
    try {{ inserted = !!document.execCommand("insertText", false, textToInsert); }} catch {{}}
    if (!inserted) {{
      if (editor.tagName === "TEXTAREA" || editor.tagName === "INPUT") {{
        editor.value = textToInsert;
      }} else {{
        editor.textContent = textToInsert;
      }}
      editor.dispatchEvent(new InputEvent("beforeinput", {{ bubbles: true, inputType: "insertText", data: textToInsert }}));
      editor.dispatchEvent(new InputEvent("input", {{ bubbles: true, inputType: "insertText", data: textToInsert }}));
    }}
  }}

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const card = editor
    ? (editor.closest('.surface-composer-card, .surface-composer, form') ||
       editor.parentElement?.parentElement?.parentElement?.parentElement?.parentElement)
    : null;

  if (card) {{
    const submitSelectors = [
      'button[aria-label*="Send" i]:not([disabled])',
      'button[aria-label*="Submit" i]:not([disabled])',
      'button[data-testid*="send" i]:not([disabled])',
      'button[data-tooltip-id*="send" i]:not([data-tooltip-id*="record" i]):not([data-tooltip-id*="cancel" i]):not([disabled])'
    ];
    for (const sel of submitSelectors) {{
      const btn = card.querySelector(sel);
      if (btn && btn.offsetParent !== null && !btn.disabled) {{
        btn.click();
        return {{ ok: true, method: "cdp_click_submit" }};
      }}
    }}
  }}

  if (editor) editor.focus();
  return {{ ok: true, needEnterKey: true }};
}})()"#
    );

    let mut submit_params = json!({
        "expression": submit_expr,
        "returnByValue": true,
        "awaitPromise": true,
    });
    if let Some(cid) = active_ctx
        && let Some(obj) = submit_params.as_object_mut()
    {
        obj.insert("contextId".to_string(), json!(cid));
    }

    let submit_res =
        send_cdp_call(&mut ws, &mut next_id, "Runtime.evaluate", submit_params).await?;
    let val = submit_res
        .get("result")
        .and_then(|r| r.get("value"))
        .cloned()
        .unwrap_or(Value::Null);

    let method = if val.get("needEnterKey").and_then(Value::as_bool) == Some(true) {
        let _ = send_cdp_call(
            &mut ws,
            &mut next_id,
            "Input.dispatchKeyEvent",
            json!({
                "type": "keyDown",
                "key": "Enter",
                "code": "Enter",
                "text": "\r",
                "unmodifiedText": "\r",
                "windowsVirtualKeyCode": 13,
                "nativeVirtualKeyCode": 13
            }),
        )
        .await;
        let _ = send_cdp_call(
            &mut ws,
            &mut next_id,
            "Input.dispatchKeyEvent",
            json!({
                "type": "keyUp",
                "key": "Enter",
                "code": "Enter",
                "windowsVirtualKeyCode": 13,
                "nativeVirtualKeyCode": 13
            }),
        )
        .await;
        "cdp_enter_key".to_string()
    } else {
        val.get("method")
            .and_then(Value::as_str)
            .unwrap_or("cdp_submit")
            .to_string()
    };

    // Phase 4: Post-submit verification — confirm composer cleared within 300ms so we never
    // report false success if Desktop rejected or ignored the submission.
    let verify_expr = r#"(async () => {
  const findEd = () => document.querySelector('.surface-composer-card [contenteditable="true"], .surface-composer [contenteditable="true"], [contenteditable="true"][aria-label*="Message" i], [contenteditable="true"][role="combobox"]');
  const readText = (el) => el ? (el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? el.value || "" : el.textContent || "").trim() : "";
  const deadline = Date.now() + 350;
  while (Date.now() < deadline) {
    const ed = findEd();
    if (!ed || readText(ed).length === 0) return { cleared: true };
    await new Promise((r) => setTimeout(r, 50));
  }
  const ed = findEd();
  return { cleared: false, remainingLen: readText(ed).length };
})()"#;
    let mut verify_params = json!({
        "expression": verify_expr,
        "returnByValue": true,
        "awaitPromise": true,
    });
    if let Some(cid) = active_ctx
        && let Some(obj) = verify_params.as_object_mut()
    {
        obj.insert("contextId".to_string(), json!(cid));
    }
    let cleared = send_cdp_call(&mut ws, &mut next_id, "Runtime.evaluate", verify_params)
        .await
        .ok()
        .and_then(|r| r.pointer("/result/value/cleared").and_then(Value::as_bool))
        .unwrap_or(false);

    let _ = ws.close(None).await;
    if !cleared {
        return Err("submit_not_accepted".to_string());
    }
    info!(
        port = target.port,
        method = %method,
        conversation_id,
        "injected genuine USER_EXPLICIT prompt into Antigravity Desktop via localhost CDP"
    );
    Ok(method)
}

/// Cancels an active turn directly inside Antigravity Desktop over opt-in localhost CDP:
/// 1. Switches to or verifies `/c/<conversation_id>` so we never cancel a different chat.
/// 2. Clicks Antigravity 2.0's `button[data-testid="input-cancel-button"]` (`Cancel (Ctrl+D)`)
///    strictly inside `.surface-composer-card`.
/// 3. Verifies the cancel button disappears (falling back to trusted `Ctrl+D` key event if needed).
pub async fn cancel_turn_via_cdp(
    client: &reqwest::Client,
    conversation_id: &str,
    session_title: Option<&str>,
) -> Result<String, String> {
    let target = probe_cdp_target(client)
        .await
        .ok_or_else(|| "cdp_unavailable".to_string())?;

    let (mut ws, _) = tokio::time::timeout(
        Duration::from_secs(3),
        tokio_tungstenite::connect_async(&target.ws_url),
    )
    .await
    .map_err(|_| "cdp_connect_timeout".to_string())?
    .map_err(|e| format!("cdp_connect_error: {e}"))?;

    let mut next_id: u64 = 1;
    let enable_id = next_id;
    next_id += 1;
    let _ = ws
        .send(WsMsg::Text(
            json!({ "id": enable_id, "method": "Runtime.enable", "params": {} })
                .to_string()
                .into(),
        ))
        .await;

    let mut context_ids: Vec<Option<i64>> = vec![None];
    let collect_until = tokio::time::Instant::now() + Duration::from_millis(140);
    while tokio::time::Instant::now() < collect_until {
        let rem = collect_until.saturating_duration_since(tokio::time::Instant::now());
        match tokio::time::timeout(rem, ws.next()).await {
            Ok(Some(Ok(WsMsg::Text(text)))) => {
                if let Ok(val) = serde_json::from_str::<Value>(&text)
                    && val.get("method").and_then(Value::as_str)
                        == Some("Runtime.executionContextCreated")
                    && let Some(cid) = val
                        .get("params")
                        .and_then(|p| p.get("context"))
                        .and_then(|c| c.get("id"))
                        .and_then(Value::as_i64)
                    && !context_ids.contains(&Some(cid))
                {
                    context_ids.push(Some(cid));
                }
            }
            _ => break,
        }
    }

    let safe_cid = serde_json::to_string(conversation_id).unwrap_or_else(|_| "\"\"".to_string());
    let safe_title =
        serde_json::to_string(session_title.unwrap_or("")).unwrap_or_else(|_| "\"\"".to_string());

    let cancel_expr = format!(
        r#"(async () => {{
  const targetCid = ({safe_cid} || "").trim().toLowerCase();
  const targetTitle = ({safe_title} || "").trim().toLowerCase();
  const titlePrefix = targetTitle.length >= 12 ? targetTitle.slice(0, 28) : targetTitle;

  const checkMatches = () => {{
    const href = (window.location.href || "").toLowerCase();
    if (targetCid && href.includes("/c/" + targetCid)) return true;
    if (targetCid && href.includes(targetCid)) return true;
    const docTitle = (document.title || "").toLowerCase();
    if (titlePrefix && docTitle.includes(titlePrefix)) return true;
    return false;
  }};

  const findCancelBtn = () => {{
    const card = document.querySelector('.surface-composer-card, .surface-composer');
    const root = card || document;
    const selectors = [
      'button[data-testid="input-cancel-button"]:not([disabled])',
      'button[data-tooltip-id="input-send-button-cancel-tooltip"]:not([disabled])',
      'button[aria-label*="Cancel" i]:not([disabled])',
      'button[aria-label*="Stop generating" i]:not([disabled])',
      'button[aria-label*="Stop" i]:not([aria-label*="Voice" i]):not([disabled])'
    ];
    for (const sel of selectors) {{
      const btn = root.querySelector(sel);
      if (btn && btn.offsetParent !== null) return btn;
    }}
    // Also detect active subagent/browser Stop pill (e.g. red "■ Stop" button on browser panel)
    const stopPill = [...document.querySelectorAll('button:not([disabled])')].find((b) => {{
      if (b.offsetParent === null) return false;
      const txt = (b.textContent || "").trim().toLowerCase();
      const aria = (b.getAttribute("aria-label") || "").toLowerCase();
      if (aria.includes("voice") || txt.includes("voice")) return false;
      return txt === "stop" || aria === "stop" || aria.includes("stop browser") || aria.includes("stop subagent");
    }});
    return stopPill || null;
  }};

  const cardExists = !!document.querySelector('.surface-composer-card, .surface-composer, [contenteditable="true"][aria-label*="Message" i]');
  if (!cardExists) return {{ ok: false, reason: "not_workbench" }};

  if (!checkMatches() && targetCid) {{
    const exactLink = [...document.querySelectorAll('a[href*="/c/"]')].find((a) =>
      (a.getAttribute("href") || "").toLowerCase().includes("/c/" + targetCid)
    );
    if (exactLink) {{
      exactLink.click();
      const deadline = Date.now() + 1200;
      while (Date.now() < deadline) {{
        if (checkMatches()) break;
        await new Promise((r) => setTimeout(r, 80));
      }}
      await new Promise((r) => setTimeout(r, 120));
    }}
  }}

  if (!checkMatches()) {{
    const hrefHasOtherUuid = /[0-9a-f]{{8}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{12}}/i.test(window.location.href || "");
    if (hrefHasOtherUuid) return {{ ok: false, reason: "conversation_mismatch" }};
  }}

  const btn = findCancelBtn();
  if (!btn) return {{ ok: true, method: "already_idle" }};

  btn.click();
  const waitUntil = Date.now() + 550;
  while (Date.now() < waitUntil) {{
    if (!findCancelBtn()) return {{ ok: true, method: "cdp_click_cancel" }};
    await new Promise((r) => setTimeout(r, 60));
  }}
  return {{ ok: true, method: "need_ctrl_d", needCtrlD: true }};
}})()"#
    );

    let mut result_method: Option<String> = None;
    let mut need_ctrl_d = false;
    let mut last_reason = String::from("no_context");

    for ctx in &context_ids {
        let mut params = json!({
            "expression": cancel_expr,
            "returnByValue": true,
            "awaitPromise": true,
        });
        if let Some(cid) = ctx
            && let Some(obj) = params.as_object_mut()
        {
            obj.insert("contextId".to_string(), json!(cid));
        }
        if let Ok(res) = send_cdp_call(&mut ws, &mut next_id, "Runtime.evaluate", params).await
            && let Some(val) = res.get("result").and_then(|r| r.get("value"))
        {
            if val.get("ok").and_then(Value::as_bool) == Some(true) {
                result_method = val
                    .get("method")
                    .and_then(Value::as_str)
                    .map(ToString::to_string);
                need_ctrl_d = val
                    .get("needCtrlD")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                break;
            }
            if let Some(reason) = val.get("reason").and_then(Value::as_str) {
                last_reason = reason.to_string();
                if reason == "conversation_mismatch" {
                    let _ = ws.close(None).await;
                    return Err(last_reason);
                }
            }
        }
    }

    if need_ctrl_d {
        // Fallback: dispatch Antigravity's official `Ctrl+D` cancel shortcut over CDP.
        let _ = send_cdp_call(
            &mut ws,
            &mut next_id,
            "Input.dispatchKeyEvent",
            json!({
                "type": "keyDown",
                "modifiers": 2,
                "key": "d",
                "code": "KeyD",
                "windowsVirtualKeyCode": 68,
                "nativeVirtualKeyCode": 68
            }),
        )
        .await;
        let _ = send_cdp_call(
            &mut ws,
            &mut next_id,
            "Input.dispatchKeyEvent",
            json!({
                "type": "keyUp",
                "modifiers": 2,
                "key": "d",
                "code": "KeyD",
                "windowsVirtualKeyCode": 68,
                "nativeVirtualKeyCode": 68
            }),
        )
        .await;
        result_method = Some("cdp_ctrl_d".to_string());
    }

    let _ = ws.close(None).await;
    if let Some(method) = result_method {
        info!(
            port = target.port,
            method = %method,
            conversation_id,
            "dispatched cancel_turn to Antigravity Desktop via localhost CDP"
        );
        Ok(method)
    } else {
        Err(last_reason)
    }
}

#[must_use]
pub fn existing_cdp_shortcut_path() -> Option<PathBuf> {
    let desktop = dirs::desktop_dir()?;
    #[cfg(target_os = "windows")]
    let path = desktop.join("Antigravity (NekoHub Live Sync).lnk");
    #[cfg(target_os = "macos")]
    let path = desktop.join("Antigravity (NekoHub Live Sync).command");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let path = desktop.join("antigravity-nekohub-livesync.desktop");

    path.is_file().then_some(path)
}

#[cfg(target_os = "windows")]
fn discover_antigravity_desktop_exe() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(local);
        candidates.push(
            base.join("Programs")
                .join("Antigravity")
                .join("Antigravity.exe"),
        );
        candidates.push(base.join("Antigravity").join("Antigravity.exe"));
    }
    if let Ok(pf) = std::env::var("ProgramFiles") {
        candidates.push(
            PathBuf::from(pf)
                .join("Antigravity")
                .join("Antigravity.exe"),
        );
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Creates a clean Desktop launcher shortcut that runs `nekohub launch-desktop-live` so
/// stale background tray instances of Antigravity (without `--remote-debugging-port=9222`) are
/// cleanly replaced and Antigravity always starts with localhost CDP (`127.0.0.1:9222`) enabled.
pub fn create_antigravity_cdp_shortcut(nekohub_bin: &Path) -> Result<PathBuf, String> {
    let desktop =
        dirs::desktop_dir().ok_or_else(|| "Cannot resolve Desktop directory".to_string())?;
    std::fs::create_dir_all(&desktop).map_err(|e| format!("create desktop dir: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        let exe = discover_antigravity_desktop_exe().ok_or_else(|| {
            "Không tìm thấy Antigravity.exe trong %LOCALAPPDATA%\\Programs\\Antigravity".to_string()
        })?;
        let lnk_path = desktop.join("Antigravity (NekoHub Live Sync).lnk");
        let ps_escape = |p: &Path| p.to_string_lossy().replace('\'', "''");
        let script = format!(
            "$ws = New-Object -ComObject WScript.Shell; \
             $s = $ws.CreateShortcut('{lnk}'); \
             $s.TargetPath = '{hub}'; \
             $s.Arguments = 'launch-desktop-live'; \
             $s.WorkingDirectory = '{wd}'; \
             $s.WindowStyle = 7; \
             $s.IconLocation = '{exe},0'; \
             $s.Description = 'Restart & launch Antigravity Desktop with Localhost CDP (127.0.0.1:{port}) for NekoHub Live 2-Way Sync'; \
             $s.Save()",
            lnk = ps_escape(&lnk_path),
            hub = ps_escape(nekohub_bin),
            exe = ps_escape(&exe),
            wd = ps_escape(exe.parent().unwrap_or_else(|| Path::new("."))),
            port = DEFAULT_CDP_PORT,
        );
        let mut cmd = std::process::Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let out = cmd
            .output()
            .map_err(|e| format!("failed to run powershell shortcut creator: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(format!("shortcut creation failed: {err}"));
        }
        debug!(path = %lnk_path.display(), "created Antigravity Live Sync Desktop shortcut");
        Ok(lnk_path)
    }

    #[cfg(target_os = "macos")]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = nekohub_bin;
        let path = desktop.join("Antigravity (NekoHub Live Sync).command");
        let script = format!(
            "#!/bin/bash\nosascript -e 'quit app \"Antigravity\"' 2>/dev/null || true\nsleep 1\nopen -a \"Antigravity\" --args --remote-debugging-port={DEFAULT_CDP_PORT}\n"
        );
        std::fs::write(&path, script).map_err(|e| format!("write launcher: {e}"))?;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755));
        Ok(path)
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = nekohub_bin;
        let path = desktop.join("antigravity-nekohub-livesync.desktop");
        let content = format!(
            "[Desktop Entry]\nType=Application\nName=Antigravity (NekoHub Live Sync)\nExec=antigravity --remote-debugging-port={DEFAULT_CDP_PORT}\nTerminal=false\n"
        );
        std::fs::write(&path, content).map_err(|e| format!("write desktop entry: {e}"))?;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755));
        Ok(path)
    }
}

/// Ensures Antigravity Desktop is running with `--remote-debugging-port=9222` (localhost only).
/// If CDP is already live, simply focuses Antigravity; otherwise closes any stale tray instance
/// running without the flag and launches a fresh CDP-enabled instance.
pub async fn launch_antigravity_with_cdp(client: &reqwest::Client) -> Result<String, String> {
    if let Some(existing) = probe_cdp_target(client).await {
        return Ok(format!("already_running:{}", existing.port));
    }

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let exe = discover_antigravity_desktop_exe().ok_or_else(|| {
            "Không tìm thấy Antigravity.exe trong %LOCALAPPDATA%\\Programs\\Antigravity".to_string()
        })?;
        // Electron single-instance lock keeps the old tray process alive and drops new CLI flags;
        // close existing Antigravity.exe processes first so `--remote-debugging-port=9222` takes effect.
        let mut kill_cmd = tokio::process::Command::new("taskkill.exe");
        kill_cmd.args(["/IM", "Antigravity.exe", "/F"]);
        kill_cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = kill_cmd.output().await;
        tokio::time::sleep(Duration::from_millis(900)).await;

        let mut spawn_cmd = std::process::Command::new(&exe);
        spawn_cmd.arg(format!("--remote-debugging-port={DEFAULT_CDP_PORT}"));
        if let Some(dir) = exe.parent() {
            spawn_cmd.current_dir(dir);
        }
        spawn_cmd
            .spawn()
            .map_err(|e| format!("failed to launch Antigravity.exe: {e}"))?;
        info!(
            port = DEFAULT_CDP_PORT,
            "launched Antigravity Desktop with localhost CDP"
        );
        Ok(format!("launched:{DEFAULT_CDP_PORT}"))
    }

    #[cfg(target_os = "macos")]
    {
        let _ = tokio::process::Command::new("osascript")
            .args(["-e", "quit app \"Antigravity\""])
            .output()
            .await;
        tokio::time::sleep(Duration::from_millis(900)).await;
        std::process::Command::new("open")
            .args([
                "-a",
                "Antigravity",
                "--args",
                &format!("--remote-debugging-port={DEFAULT_CDP_PORT}"),
            ])
            .spawn()
            .map_err(|e| format!("failed to launch Antigravity: {e}"))?;
        Ok(format!("launched:{DEFAULT_CDP_PORT}"))
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        std::process::Command::new("antigravity")
            .arg(format!("--remote-debugging-port={DEFAULT_CDP_PORT}"))
            .spawn()
            .map_err(|e| format!("failed to launch antigravity: {e}"))?;
        Ok(format!("launched:{DEFAULT_CDP_PORT}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_antigravity_renderer_target_skipping_devtools() {
        let targets = vec![
            RawCdpTarget {
                target_type: "page".into(),
                title: "DevTools".into(),
                url: "devtools://devtools/bundled/inspector.html".into(),
                web_socket_debugger_url: Some("ws://127.0.0.1:9222/devtools/page/1".into()),
            },
            RawCdpTarget {
                target_type: "service_worker".into(),
                title: "Worker".into(),
                url: "http://127.0.0.1/sw.js".into(),
                web_socket_debugger_url: Some("ws://127.0.0.1:9222/devtools/page/2".into()),
            },
            RawCdpTarget {
                target_type: "page".into(),
                title: "Antigravity — HarnessAgent2027".into(),
                url: "file:///C:/Users/Admin/AppData/Local/Programs/Antigravity/index.html".into(),
                web_socket_debugger_url: Some("ws://127.0.0.1:9222/devtools/page/3".into()),
            },
        ];

        let picked = pick_best_antigravity_target(9222, &targets).expect("target");
        assert_eq!(picked.port, 9222);
        assert_eq!(picked.ws_url, "ws://127.0.0.1:9222/devtools/page/3");
        assert!(picked.title.contains("Antigravity"));
    }

    #[test]
    fn skips_targets_without_ws_url_or_non_pages() {
        let targets = vec![RawCdpTarget {
            target_type: "background_page".into(),
            title: "Antigravity".into(),
            url: "https://example.com".into(),
            web_socket_debugger_url: Some("ws://127.0.0.1:9222/devtools/page/9".into()),
        }];
        assert!(pick_best_antigravity_target(9222, &targets).is_none());
    }
}
