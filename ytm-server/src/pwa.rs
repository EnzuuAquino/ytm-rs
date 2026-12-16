//! The phone app (the PWA in `pwa/`), served from its built files (`npm run build` in
//! `pwa/` writes them to `pwa/dist`). Same origin as `/api`, so it needs no CORS.

use std::path::{Path, PathBuf};

use axum::body::Body;
use axum::http::{StatusCode, header};
use axum::response::Response;

/// Where the built PWA is: `YTM_SERVER_PWA`, or this checkout's `pwa/dist`.
pub fn dir() -> PathBuf {
    match std::env::var_os("YTM_SERVER_PWA") {
        Some(d) => PathBuf::from(d),
        None => Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("pwa").join("dist"),
    }
}

/// Whether the PWA has been built.
pub fn built(dir: &Path) -> bool {
    dir.join("index.html").is_file()
}

/// A request path's file under `dir`: plain names only (letters, digits, `.`, `-`, `_`),
/// none starting with a dot, so nothing outside `dir` and nothing hidden.
fn file_for(dir: &Path, path: &str) -> Option<PathBuf> {
    let rel = path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    let mut out = dir.to_path_buf();
    for seg in rel.split('/') {
        let ok = !seg.is_empty() && !seg.starts_with('.') && seg.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'));
        if !ok {
            return None;
        }
        out.push(seg);
    }
    Some(out)
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "webmanifest" => "application/manifest+json",
        "json" => "application/json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// Hashed bundles never change; the page, service worker and manifest must be checked
/// every time so a new build reaches the phone.
fn cache_control(path: &str) -> &'static str {
    if path.starts_with("/assets/") {
        "public, max-age=31536000, immutable"
    } else if path.starts_with("/icons/") {
        "public, max-age=86400"
    } else {
        "no-cache"
    }
}

/// Answers `path` from the built PWA, or `None` when there's no such file.
pub async fn serve(dir: &Path, path: &str) -> Option<Response> {
    let file = file_for(dir, path)?;
    let bytes = tokio::fs::read(&file).await.ok()?;
    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type(&file))
        .header(header::CACHE_CONTROL, cache_control(path))
        .header("X-Content-Type-Options", "nosniff")
        .body(Body::from(bytes))
        .expect("valid headers");
    Some(resp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_paths_inside() {
        let d = Path::new("/srv/pwa");
        assert_eq!(file_for(d, "/"), Some(d.join("index.html")));
        assert_eq!(file_for(d, "/assets/index-abc.js"), Some(d.join("assets").join("index-abc.js")));
        for bad in ["/../secret", "/assets/../../x", "/.git/config", "/a//b", "/a\\b", "/%2e%2e/x", "/C:/x", "/assets/"] {
            assert_eq!(file_for(d, bad), None, "{bad}");
        }
    }

    #[test]
    fn caching() {
        assert_eq!(cache_control("/assets/index-abc.js"), "public, max-age=31536000, immutable");
        assert_eq!(cache_control("/sw.js"), "no-cache");
        assert_eq!(cache_control("/"), "no-cache");
        assert_eq!(content_type(Path::new("manifest.webmanifest")), "application/manifest+json");
    }
}
