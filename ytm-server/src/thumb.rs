//! `/api/thumb?url=…`: a cover passed on from YouTube's image servers, so the phone can keep
//! it with a download (those servers don't let a page read their images). Only YouTube's
//! image hosts, over HTTPS, and only images.

use axum::body::Body;
use axum::extract::Query;
use axum::http::{StatusCode, header};
use axum::response::Response;
use serde::Deserialize;

use crate::Error;

/// The most a cover may weigh.
const MAX: usize = 4 * 1024 * 1024;

#[derive(Deserialize)]
pub struct ThumbQuery {
    url: String,
}

/// Whether `url` is an image on YouTube's servers (`lh3.googleusercontent.com`,
/// `i.ytimg.com`, `yt3.ggpht.com` and their kin), over HTTPS.
pub fn allowed(url: &url::Url) -> bool {
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() {
        return false;
    }
    let Some(host) = url.host_str() else { return false };
    ["googleusercontent.com", "ytimg.com", "ggpht.com"]
        .iter()
        .any(|d| host.strip_suffix(d).is_some_and(|rest| rest.is_empty() || rest.ends_with('.')))
}

pub async fn get(Query(q): Query<ThumbQuery>) -> Result<Response, Error> {
    let url = url::Url::parse(&q.url).map_err(|_| Error::bad("not a URL"))?;
    if !allowed(&url) {
        return Err(Error::bad("not a YouTube image"));
    }
    let resp = ytm_core::proxy::http().get(url).send().await.map_err(|e| Error::upstream(e.without_url().into()))?;
    // A redirect must stay on YouTube's image servers too.
    if !allowed(resp.url()) {
        return Err(Error::bad("not a YouTube image"));
    }
    let resp = resp.error_for_status().map_err(|e| Error::upstream(e.without_url().into()))?;
    let mime = resp.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_owned();
    if !mime.starts_with("image/") {
        return Err(Error::upstream(anyhow::anyhow!("not an image ({mime})")));
    }
    if resp.content_length().is_some_and(|n| n > MAX as u64) {
        return Err(Error::upstream(anyhow::anyhow!("image too big")));
    }
    let bytes = resp.bytes().await.map_err(|e| Error::upstream(e.without_url().into()))?;
    if bytes.len() > MAX {
        return Err(Error::upstream(anyhow::anyhow!("image too big")));
    }
    Ok(Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "private, max-age=86400")
        .body(Body::from(bytes))
        .expect("valid headers"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(s: &str) -> bool {
        allowed(&url::Url::parse(s).unwrap())
    }

    #[test]
    fn only_youtube_images() {
        assert!(ok("https://lh3.googleusercontent.com/abc=w544-h544"));
        assert!(ok("https://i.ytimg.com/vi/x/hqdefault.jpg"));
        assert!(ok("https://yt3.ggpht.com/abc"));
        assert!(!ok("http://i.ytimg.com/vi/x/hqdefault.jpg"));
        assert!(!ok("https://evilytimg.com/x"));
        assert!(!ok("https://ytimg.com.evil.net/x"));
        assert!(!ok("https://i.ytimg.com:8443/x"));
        assert!(!ok("https://user@i.ytimg.com/x"));
        assert!(!ok("https://127.0.0.1/x"));
    }
}
