use std::borrow::Cow;
use std::fmt::Write as _;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use axum::body::Bytes;
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use rust_embed::{Embed, EmbeddedFile};
use sha2::{Digest, Sha256};

#[derive(Embed)]
#[folder = "../../web/dist"]
struct WebAssets;

static EXTERNAL_WEB_DIR: OnceLock<Option<PathBuf>> = OnceLock::new();

fn external_web_dir() -> Option<&'static Path> {
    EXTERNAL_WEB_DIR
        .get_or_init(|| {
            let raw = std::env::var("GRAVITY_WEB_DIR").ok()?;
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return None;
            }
            let canonical = std::fs::canonicalize(trimmed).ok()?;
            canonical.is_dir().then_some(canonical)
        })
        .as_deref()
}

pub async fn serve_static(headers: HeaderMap, uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    let path = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    if let Some(root) = external_web_dir() {
        return serve_from_dir(root, path, &headers);
    }

    if let Some(content) = WebAssets::get(path) {
        return asset_response(path, content, &headers);
    }

    // SPA fallback to index.html for client-side navigation routes
    if !path.starts_with("api/")
        && !path.starts_with("ws")
        && let Some(index) = WebAssets::get("index.html")
    {
        return asset_response("index.html", index, &headers);
    }

    (StatusCode::NOT_FOUND, "Not Found").into_response()
}

/// Resolves a relative URL path safely inside a canonicalized web directory root.
/// Rejects path traversal (`..`), root prefixes, and symlinks escaping `root`.
fn resolve_safe_path(root: &Path, rel_path: &str) -> Option<PathBuf> {
    let mut safe_rel = PathBuf::new();
    for segment in rel_path.split(['/', '\\']) {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return None;
        }
        let seg_path = Path::new(segment);
        let mut comps = seg_path.components();
        match (comps.next(), comps.next()) {
            (Some(Component::Normal(c)), None) => safe_rel.push(c),
            _ => return None,
        }
    }
    if safe_rel.as_os_str().is_empty() {
        return None;
    }
    let candidate = root.join(safe_rel);
    let canonical = std::fs::canonicalize(candidate).ok()?;
    if canonical.starts_with(root) && canonical.is_file() {
        Some(canonical)
    } else {
        None
    }
}

fn serve_from_dir(root: &Path, path: &str, req_headers: &HeaderMap) -> Response {
    if let Some(file_path) = resolve_safe_path(root, path)
        && let Ok(bytes) = std::fs::read(&file_path)
    {
        return raw_asset_response(path, Bytes::from(bytes), req_headers);
    }

    if !path.starts_with("api/")
        && !path.starts_with("ws")
        && let Some(index_path) = resolve_safe_path(root, "index.html")
        && let Ok(bytes) = std::fs::read(&index_path)
    {
        return raw_asset_response("index.html", Bytes::from(bytes), req_headers);
    }

    (StatusCode::NOT_FOUND, "Not Found").into_response()
}

fn format_etag(sha256: &[u8; 32]) -> String {
    let mut tag = String::with_capacity(18);
    tag.push('"');
    for b in &sha256[..8] {
        let _ = write!(&mut tag, "{b:02x}");
    }
    tag.push('"');
    tag
}

fn etag_matches(if_none_match: &str, etag: &str) -> bool {
    if_none_match.split(',').map(str::trim).any(|candidate| {
        candidate == "*" || candidate == etag || candidate.strip_prefix("W/") == Some(etag)
    })
}

fn raw_asset_response(path: &str, body: Bytes, req_headers: &HeaderMap) -> Response {
    let digest: [u8; 32] = Sha256::digest(&body).into();
    build_asset_response(path, body, &digest, req_headers)
}

fn asset_response(path: &str, content: EmbeddedFile, req_headers: &HeaderMap) -> Response {
    let sha256 = content.metadata.sha256_hash();
    // Zero-copy static slice in release builds where rust-embed embeds `&'static [u8]`
    let body = match content.data {
        Cow::Borrowed(slice) => Bytes::from_static(slice),
        Cow::Owned(vec) => Bytes::from(vec),
    };
    build_asset_response(path, body, &sha256, req_headers)
}

fn build_asset_response(
    path: &str,
    body: Bytes,
    sha256: &[u8; 32],
    req_headers: &HeaderMap,
) -> Response {
    let etag = format_etag(sha256);
    let cache_control = if path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    if req_headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|inm| etag_matches(inm, &etag))
    {
        let mut resp = (
            StatusCode::NOT_MODIFIED,
            [(
                header::CACHE_CONTROL,
                HeaderValue::from_static(cache_control),
            )],
        )
            .into_response();
        if let Ok(val) = HeaderValue::from_str(&etag) {
            resp.headers_mut().insert(header::ETAG, val);
        }
        return resp;
    }

    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let mut resp = (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, mime.as_ref().to_string()),
            (header::CACHE_CONTROL, cache_control.to_string()),
        ],
        body,
    )
        .into_response();
    if let Ok(val) = HeaderValue::from_str(&etag) {
        resp.headers_mut().insert(header::ETAG, val);
    }
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_strong_etag_from_sha256_prefix() {
        let mut hash = [0u8; 32];
        hash[0] = 0xab;
        hash[1] = 0xcd;
        hash[7] = 0x09;
        assert_eq!(format_etag(&hash), "\"abcd000000000009\"");
    }

    #[test]
    fn matches_strong_weak_and_list_if_none_match_headers() {
        let tag = "\"abcd000000000009\"";
        assert!(etag_matches("\"abcd000000000009\"", tag));
        assert!(etag_matches("W/\"abcd000000000009\"", tag));
        assert!(etag_matches("\"1111\", \"abcd000000000009\"", tag));
        assert!(etag_matches("*", tag));
        assert!(!etag_matches("\"deadbeef\"", tag));
    }

    #[test]
    fn external_web_dir_serves_files_etags_and_blocks_traversal() {
        let parent = tempfile::tempdir().unwrap();
        let web_dir = parent.path().join("dist");
        let assets_dir = web_dir.join("assets");
        std::fs::create_dir_all(&assets_dir).unwrap();
        std::fs::write(web_dir.join("index.html"), "<html>ok</html>").unwrap();
        std::fs::write(assets_dir.join("app.js"), "console.log(1);").unwrap();
        std::fs::write(parent.path().join("secret.txt"), "top-secret").unwrap();

        let root = std::fs::canonicalize(&web_dir).unwrap();
        assert!(resolve_safe_path(&root, "index.html").is_some());
        assert!(resolve_safe_path(&root, "assets/app.js").is_some());
        assert!(resolve_safe_path(&root, "../secret.txt").is_none());
        assert!(resolve_safe_path(&root, "..\\secret.txt").is_none());
        assert!(resolve_safe_path(&root, "assets/../../secret.txt").is_none());

        let resp = serve_from_dir(&root, "assets/app.js", &HeaderMap::new());
        assert_eq!(resp.status(), StatusCode::OK);
        let etag = resp.headers().get(header::ETAG).unwrap().to_str().unwrap();

        let mut conditional = HeaderMap::new();
        conditional.insert(header::IF_NONE_MATCH, HeaderValue::from_str(etag).unwrap());
        let cached = serve_from_dir(&root, "assets/app.js", &conditional);
        assert_eq!(cached.status(), StatusCode::NOT_MODIFIED);

        // SPA route falls back to index.html, while missing /api route stays 404
        assert_eq!(
            serve_from_dir(&root, "c/session-123", &HeaderMap::new()).status(),
            StatusCode::OK
        );
        assert_eq!(
            serve_from_dir(&root, "api/missing", &HeaderMap::new()).status(),
            StatusCode::NOT_FOUND
        );
    }
}
