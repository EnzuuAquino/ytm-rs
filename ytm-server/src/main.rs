//! ytm-server: YouTube Music's search, pages and songs' audio over HTTP for a browser on
//! this computer or the phone app; signed out, or with the Google account signed in here
//! (see `account`). Every `/api/` request needs the token printed at start.
//!
//! `YTM_SERVER_ADDR` (default 127.0.0.1:8787) is where it listens; `YTM_SERVER_DATA` its
//! data directory (default: the system's, under "ytm-server"; never the app's).

mod account;
mod audio;
mod auth;
mod dto;
mod home;
mod lyrics;
mod playlists;
mod plays;
mod pwa;
mod range;
mod thumb;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::Json;
use axum::Router;
use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use serde::Deserialize;
use ytm_core::ytm;
use ytm_core::ytmapi::Api;

const DEFAULT_ADDR: &str = "127.0.0.1:8787";
const PAGE: &str = include_str!("../static/index.html");

pub(crate) struct App {
    api: Arc<Api>,
    streams: Arc<audio::Streams>,
    lyrics: Arc<ytm_core::lyrics::Client>,
    account: Arc<account::Account>,
    plays: plays::Plays,
    token: String,
    /// The built phone app's files.
    pwa: PathBuf,
}

pub(crate) type Shared = Arc<App>;

/// An error answered as `{"error": "..."}`.
pub(crate) struct Error(pub(crate) StatusCode, pub(crate) String);

impl Error {
    pub(crate) fn bad(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }

    /// YouTube Music failed to answer.
    pub(crate) fn upstream(e: anyhow::Error) -> Self {
        Self(StatusCode::BAD_GATEWAY, format!("{e:#}"))
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, no_store(), Json(serde_json::json!({ "error": self.1 }))).into_response()
    }
}

pub(crate) fn no_store() -> [(header::HeaderName, &'static str); 1] {
    [(header::CACHE_CONTROL, "no-store")]
}

fn data_dir() -> anyhow::Result<PathBuf> {
    if let Some(d) = std::env::var_os("YTM_SERVER_DATA") {
        return Ok(PathBuf::from(d));
    }
    let dirs = directories::ProjectDirs::from("", "", "ytm-server").ok_or_else(|| anyhow::anyhow!("no home directory"))?;
    Ok(dirs.data_dir().to_path_buf())
}

/// Browse ids, playlist ids and video ids: letters, digits, `-` and `_`.
fn check_id(id: &str) -> Result<(), Error> {
    if id.is_empty() || id.len() > 128 || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return Err(Error::bad("not a valid id"));
    }
    Ok(())
}

pub(crate) fn check_video_id(id: &str) -> Result<(), Error> {
    check_id(id)?;
    if id.len() != 11 {
        return Err(Error::bad("not a valid video id"));
    }
    Ok(())
}

async fn require_token(State(app): State<Shared>, req: Request, next: Next) -> Response {
    let authorization = req.headers().get(header::AUTHORIZATION).and_then(|v| v.to_str().ok());
    if !auth::allowed(&app.token, authorization, req.uri().query()) {
        // What came, without giving it away: enough to tell a stale or cut key from a typo.
        let hint = match auth::presented(authorization, req.uri().query()) {
            None => "none".to_owned(),
            Some(t) => {
                let head: String = t.chars().take(4).collect();
                let tail: String = t.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
                format!("{} chars, {head}…{tail}", t.chars().count())
            }
        };
        log::warn!("{} {}: wrong token ({hint})", req.method(), req.uri().path());
        return Error(StatusCode::UNAUTHORIZED, "missing or wrong token".into()).into_response();
    }
    next.run(req).await
}

/// Logs requests by path only: the query may hold the token.
async fn log_request(req: Request, next: Next) -> Response {
    let (method, path) = (req.method().clone(), req.uri().path().to_owned());
    let t0 = std::time::Instant::now();
    let resp = next.run(req).await;
    log::info!("{method} {path} → {} ({} ms)", resp.status().as_u16(), t0.elapsed().as_millis());
    resp
}

/// The test page from Block 3.
async fn page() -> impl IntoResponse {
    (no_store(), Html(PAGE))
}

/// The phone app's page and files, or the test page at `/` while the app isn't built.
async fn app_files(State(app): State<Shared>, req: Request) -> Response {
    let path = req.uri().path();
    if let Some(resp) = pwa::serve(&app.pwa, path).await {
        return resp;
    }
    if path == "/" {
        return page().await.into_response();
    }
    (StatusCode::NOT_FOUND, no_store(), "not found").into_response()
}

/// Answers when the token is right: the app checks a key with it before keeping it.
async fn ping() -> impl IntoResponse {
    (no_store(), Json(serde_json::json!({ "ok": true })))
}

async fn health() -> impl IntoResponse {
    Json(serde_json::json!({ "ok": true }))
}

#[derive(Deserialize)]
struct SearchQuery {
    q: Option<String>,
}

async fn search(State(app): State<Shared>, Query(q): Query<SearchQuery>) -> Result<impl IntoResponse, Error> {
    let q = q.q.unwrap_or_default();
    let q = q.trim();
    if q.is_empty() {
        return Err(Error::bad("missing q"));
    }
    if q.chars().count() > 200 {
        return Err(Error::bad("q is too long"));
    }
    let (songs, albums, artists) = tokio::join!(
        ytm::search_songs(&app.api, q, false),
        ytm::search_cards(&app.api, q, ytm::Filter::Albums, false),
        ytm::search_cards(&app.api, q, ytm::Filter::Artists, false),
    );
    let songs = songs.map_err(Error::upstream)?;
    // Songs are what's needed; albums and artists are extras.
    let albums = albums.inspect_err(|e| log::warn!("album search: {e:#}")).unwrap_or_default();
    let artists = artists.inspect_err(|e| log::warn!("artist search: {e:#}")).unwrap_or_default();
    Ok((no_store(), Json(dto::Search { songs, albums, artists })))
}

async fn album(State(app): State<Shared>, Path(id): Path<String>) -> Result<impl IntoResponse, Error> {
    check_id(&id)?;
    let a = ytm::album(&app.api, &id).await.map_err(Error::upstream)?;
    Ok((no_store(), Json(dto::CollectionDto::from(a))))
}

async fn artist(State(app): State<Shared>, Path(id): Path<String>) -> Result<impl IntoResponse, Error> {
    check_id(&id)?;
    let a = ytm::artist(&app.api, &id, false).await.map_err(Error::upstream)?;
    Ok((no_store(), Json(dto::ArtistDto::from(a))))
}

#[derive(Deserialize)]
struct AudioQuery {
    /// `low`: the small stream, for mobile data; `normal`: AAC at 128 kbps; `max`: Premium's
    /// (about 256 kbps) when the account has it; else the best signed out.
    quality: Option<String>,
}

impl AudioQuery {
    fn quality(&self) -> audio::Quality {
        audio::Quality::from_query(self.quality.as_deref())
    }
}

async fn resolve(State(app): State<Shared>, Path(id): Path<String>, Query(aq): Query<AudioQuery>) -> Result<impl IntoResponse, Error> {
    check_video_id(&id)?;
    let s = app.streams.get(&id, aq.quality()).await.map_err(Error::upstream)?;
    let r = dto::Resolved { mime: s.mime, size: s.size, duration_ms: s.duration_ms, loudness_db: s.loudness_db, source: s.source, kbps: (s.size * 8).checked_div(s.duration_ms).unwrap_or(0) };
    Ok((no_store(), Json(r)))
}

async fn audio(State(app): State<Shared>, Path(id): Path<String>, Query(aq): Query<AudioQuery>, method: Method, headers: HeaderMap) -> Result<Response, Error> {
    check_video_id(&id)?;
    let q = aq.quality();
    let s = app.streams.get(&id, q).await.map_err(Error::upstream)?;
    let size = s.size;
    let wanted = range::parse(headers.get(header::RANGE).and_then(|v| v.to_str().ok()), size);
    let mut resp = Response::builder()
        .header(header::CONTENT_TYPE, s.mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store");
    let (status, start, end) = match wanted {
        range::Wanted::Unsatisfiable => {
            let r = resp.status(StatusCode::RANGE_NOT_SATISFIABLE).header(header::CONTENT_RANGE, range::unsatisfied(size)).body(Body::empty());
            return Ok(r.expect("valid headers"));
        }
        range::Wanted::Whole if size == 0 => {
            return Ok(resp.header(header::CONTENT_LENGTH, 0).body(Body::empty()).expect("valid headers"));
        }
        range::Wanted::Whole => (StatusCode::OK, 0, size - 1),
        range::Wanted::Part { start, end } => {
            resp = resp.header(header::CONTENT_RANGE, range::content_range(start, end, size));
            (StatusCode::PARTIAL_CONTENT, start, end)
        }
    };
    resp = resp.status(status).header(header::CONTENT_LENGTH, HeaderValue::from(end - start + 1));
    if method == Method::HEAD {
        return Ok(resp.body(Body::empty()).expect("valid headers"));
    }
    let body = app.streams.body(&id, q, start, end, size).await.map_err(Error::upstream)?;
    Ok(resp.body(Body::from_stream(body)).expect("valid headers"))
}

fn router(app: Shared) -> Router {
    let api = Router::new()
        .route("/ping", get(ping))
        .route("/search", get(search))
        .route("/album/{id}", get(album))
        .route("/artist/{id}", get(artist))
        .route("/playlist/{id}", get(playlists::get))
        .route("/resolve/{id}", get(resolve))
        .route("/audio/{id}", get(audio))
        .route("/thumb", get(thumb::get))
        .route("/lyrics/{id}", post(lyrics::get))
        .route("/account", get(account::get))
        .route("/account/login", post(account::login))
        .route("/account/logout", post(account::logout))
        .route("/library", get(account::library))
        .route("/home", get(home::get))
        .route("/playlists", post(playlists::create))
        .route("/playlists/for/{song}", get(playlists::options))
        .route("/playlists/{id}/add", post(playlists::add))
        .route("/playlists/{id}/remove", post(playlists::remove))
        .route("/playlists/{id}/move", post(playlists::reorder))
        .route("/playlists/{id}/details", get(playlists::details).post(playlists::edit))
        .route("/playlists/{id}/delete", post(playlists::delete))
        .route("/plays/{song}", post(plays::start))
        .route("/plays/{song}/time", post(plays::time))
        .route("/history", get(account::history))
        .route("/like/{id}", get(account::get_like).post(account::set_like))
        .fallback(|| async { Error(StatusCode::NOT_FOUND, "no such endpoint".into()) })
        .route_layer(middleware::from_fn_with_state(app.clone(), require_token));
    Router::new()
        .route("/test", get(page))
        .route("/health", get(health))
        .nest("/api", api)
        .fallback(get(app_files))
        .layer(middleware::from_fn(log_request))
        .with_state(app)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    ytm_core::i18n::init(None);
    let dir = data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let token = auth::load_or_create(&dir)?;
    let addr: SocketAddr = std::env::var("YTM_SERVER_ADDR").unwrap_or_else(|_| DEFAULT_ADDR.to_owned()).parse()?;
    if !addr.ip().is_loopback() {
        log::warn!("listening on {addr}, not only this computer: anyone who can reach it and has the token can use it");
    }
    let api = Arc::new(Api::new(&dir));
    let pwa = pwa::dir();
    let lyrics = Arc::new(ytm_core::lyrics::Client::new(ytm_core::proxy::http(), &dir, None));
    let account = Arc::new(account::Account::new(&dir));
    let streams = Arc::new(audio::Streams::new(api.clone(), account.clone()));
    let app = Arc::new(App { streams, api, lyrics, account, plays: Default::default(), token, pwa });
    if app.api.account().is_some() {
        log::info!("signed in to Google (session kept from before)");
    }
    account::keep_signed_in(app.clone());
    let listener = tokio::net::TcpListener::bind(addr).await?;
    log::info!("data in {}", dir.display());
    log::info!("listening on http://{addr}");
    if pwa::built(&app.pwa) {
        log::info!("phone app from {}", app.pwa.display());
        log::info!("app: http://{addr}/?token={}", app.token);
    } else {
        log::warn!("phone app not built ({} has no index.html): run `npm run build` in pwa/", app.pwa.display());
    }
    log::info!("test page: http://{addr}/test?token={}", app.token);
    axum::serve(listener, router(app)).with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
        log::info!("stopping");
    }).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_ids() {
        assert!(check_id("MPREb_abc-123").is_ok());
        assert!(check_id("").is_err());
        assert!(check_id("../etc").is_err());
        assert!(check_id("a b").is_err());
        assert!(check_video_id("dQw4w9WgXcQ").is_ok());
        assert!(check_video_id("dQw4w9WgXc").is_err());
        assert!(check_video_id("dQw4w9WgXc?").is_err());
    }

    #[test]
    fn reads_quality() {
        use audio::Quality;
        assert_eq!(Quality::from_query(Some("low")), Quality::Low);
        assert_eq!(Quality::from_query(Some("high")), Quality::High);
        assert_eq!(Quality::from_query(Some("normal")), Quality::Normal);
        assert_eq!(Quality::from_query(Some("max")), Quality::Max);
        assert_eq!(Quality::from_query(Some("LOW")), Quality::High);
        assert_eq!(Quality::from_query(None), Quality::High);
    }

    const T: &str = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

    fn app_with(pwa: PathBuf) -> Router {
        let dir = std::env::temp_dir().join("ytm-server-router-test");
        let api = Arc::new(Api::new(&dir));
        let lyrics = Arc::new(ytm_core::lyrics::Client::new(reqwest::Client::new(), &dir, None));
        let account = Arc::new(account::Account::new(&dir));
        router(Arc::new(App { streams: Arc::new(audio::Streams::new(api.clone(), account.clone())), api, lyrics, account, plays: Default::default(), token: T.to_owned(), pwa }))
    }

    fn app() -> Router {
        app_with(std::env::temp_dir().join("ytm-server-no-pwa"))
    }

    async fn status(uri: &str, bearer: Option<&str>) -> StatusCode {
        use tower::ServiceExt;
        let mut req = Request::builder().uri(uri);
        if let Some(b) = bearer {
            req = req.header(header::AUTHORIZATION, format!("Bearer {b}"));
        }
        app().oneshot(req.body(Body::empty()).unwrap()).await.unwrap().status()
    }

    #[tokio::test]
    async fn open_routes_need_no_token() {
        assert_eq!(status("/health", None).await, StatusCode::OK);
        assert_eq!(status("/", None).await, StatusCode::OK);
        assert_eq!(status("/test", None).await, StatusCode::OK);
        assert_eq!(status("/nothing.js", None).await, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn serves_the_built_app() {
        use tower::ServiceExt;
        let dir = std::env::temp_dir().join(format!("ytm-server-pwa-test-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("index.html"), "<p>app</p>").unwrap();
        std::fs::write(dir.join("assets").join("index-x.js"), "1").unwrap();
        let get = |uri: &str| Request::builder().uri(uri).body(Body::empty()).unwrap();
        let r = app_with(dir.clone()).oneshot(get("/")).await.unwrap();
        assert_eq!(r.status(), StatusCode::OK);
        assert_eq!(r.headers()[header::CONTENT_TYPE], "text/html; charset=utf-8");
        assert_eq!(r.headers()[header::CACHE_CONTROL], "no-cache");
        let r = app_with(dir.clone()).oneshot(get("/assets/index-x.js")).await.unwrap();
        assert_eq!(r.status(), StatusCode::OK);
        assert!(r.headers()[header::CACHE_CONTROL].to_str().unwrap().contains("immutable"));
        assert_eq!(app_with(dir.clone()).oneshot(get("/../Cargo.toml")).await.unwrap().status(), StatusCode::NOT_FOUND);
        // The API stays behind the token, and unknown API paths stay JSON 404s.
        assert_eq!(app_with(dir.clone()).oneshot(get("/api/search?q=x")).await.unwrap().status(), StatusCode::UNAUTHORIZED);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn api_needs_the_token() {
        assert_eq!(status("/api/ping", Some(T)).await, StatusCode::OK);
        for uri in ["/api/home", "/api/playlists/for/dQw4w9WgXcQ", "/api/playlists/PLx/details", "/api/account", "/api/library", "/api/history", "/api/like/dQw4w9WgXcQ", "/api/ping", "/api/search?q=x", "/api/resolve/dQw4w9WgXcQ", "/api/audio/dQw4w9WgXcQ", "/api/album/x", "/api/artist/x", "/api/playlist/x"] {
            assert_eq!(status(uri, None).await, StatusCode::UNAUTHORIZED, "{uri}");
            assert_eq!(status(uri, Some("wrong")).await, StatusCode::UNAUTHORIZED, "{uri}");
            assert_eq!(status(&format!("{uri}{}token=nope", if uri.contains('?') { '&' } else { '?' }), None).await, StatusCode::UNAUTHORIZED, "{uri}");
        }
    }

    #[tokio::test]
    async fn bad_requests_fail_before_reaching_youtube() {
        // Answered without the network: the token is right, the request isn't.
        assert_eq!(status("/api/search", Some(T)).await, StatusCode::BAD_REQUEST);
        assert_eq!(status("/api/search?q=%20", Some(T)).await, StatusCode::BAD_REQUEST);
        assert_eq!(status("/api/resolve/short", Some(T)).await, StatusCode::BAD_REQUEST);
        assert_eq!(status(&format!("/api/audio/bad%21id%21%21%21?token={T}"), None).await, StatusCode::BAD_REQUEST);
        assert_eq!(status("/api/album/a.b", Some(T)).await, StatusCode::BAD_REQUEST);
        assert_eq!(status("/api/like/short", Some(T)).await, StatusCode::BAD_REQUEST);
    }

    async fn post_status(uri: &str, body: &str) -> StatusCode {
        use tower::ServiceExt;
        let req = Request::post(uri).header(header::AUTHORIZATION, format!("Bearer {T}")).header(header::CONTENT_TYPE, "application/json");
        app().oneshot(req.body(Body::from(body.to_owned())).unwrap()).await.unwrap().status()
    }

    #[tokio::test]
    async fn playlist_changes_are_checked_first() {
        // Refused without the network: what's asked is wrong, or nobody is signed in.
        assert_eq!(post_status("/api/playlists", r#"{"title":" "}"#).await, StatusCode::BAD_REQUEST);
        assert_eq!(post_status("/api/playlists", r#"{"title":"a","songs":["short"]}"#).await, StatusCode::BAD_REQUEST);
        assert_eq!(post_status("/api/playlists", r#"{"title":"a"}"#).await, StatusCode::CONFLICT);
        assert_eq!(post_status("/api/playlists/PLx/add", r#"{"songs":[]}"#).await, StatusCode::BAD_REQUEST);
        assert_eq!(post_status("/api/playlists/PLx/add", r#"{"songs":["dQw4w9WgXcQ"]}"#).await, StatusCode::CONFLICT);
        assert_eq!(post_status("/api/playlists/PLx/details", r#"{"title":"a","description":"","privacy":"SECRET"}"#).await, StatusCode::BAD_REQUEST);
        assert_eq!(post_status("/api/playlists/P.x/delete", "").await, StatusCode::BAD_REQUEST);
        assert_eq!(post_status("/api/playlists/LM/delete", "").await, StatusCode::BAD_REQUEST);
        assert_eq!(post_status("/api/playlists/PLx/delete", "").await, StatusCode::CONFLICT);
        assert_eq!(post_status("/api/plays/dQw4w9WgXcQ", "").await, StatusCode::CONFLICT);
        assert_eq!(post_status("/api/plays/nope/time", r#"{"from":0,"to":10,"elapsed":10,"last":false}"#).await, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn signed_out_library_says_so() {
        // The test data folder has no session: answered without the network.
        assert_eq!(status("/api/library", Some(T)).await, StatusCode::CONFLICT);
        assert_eq!(status("/api/history", Some(T)).await, StatusCode::CONFLICT);
        assert_eq!(status("/api/like/dQw4w9WgXcQ", Some(T)).await, StatusCode::CONFLICT);
    }
}
