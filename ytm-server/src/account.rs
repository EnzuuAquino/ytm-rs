//! The Google account (Block 9): signing in on this computer, keeping the session alive,
//! the library and likes.
//!
//! Google's sign-in can't run inside the phone app, so it runs here: the desktop app's
//! sign-in window (`ytm-rs --login <profile>`, see `src/login.rs`) opens on this
//! computer's screen and prints the youtube.com cookies when done. The session is kept
//! by `ytm-core` in the OS credential store (Windows: Credential Manager, encrypted to
//! the Windows user), under this server's data folder, so it never mixes with the
//! desktop app's own sign-in. The cookies never leave this computer.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use ytm_core::jsc::Solver;
use ytm_core::model::{Card, Track};
use ytm_core::webmusic::{self, Session};
use ytm_core::ytm;
use ytm_core::ytmapi::{self, Api};

use crate::{Error, Shared, check_video_id, no_store};

/// How often the session's cookies are refreshed, as an open YouTube tab does: Google
/// signs out a copy that stops taking new ones.
const ROTATE_EVERY: Duration = Duration::from_secs(10 * 60);
/// A Premium answer is trusted this long; a failed check is retried after `PREMIUM_RETRY`.
const PREMIUM_TTL: Duration = Duration::from_secs(6 * 3600);
const PREMIUM_RETRY: Duration = Duration::from_secs(5 * 60);
/// Songs of the history listed at most.
const HISTORY_LIMIT: usize = 100;

/// Where the sign-in stands, as the app shows it.
#[derive(Clone, Serialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Login {
    /// Nothing going on.
    Idle,
    /// The sign-in window is open on the computer.
    Waiting,
    /// The last sign-in didn't work (closed, or the cookies were refused).
    Failed,
    /// Google signed the session out; sign in again.
    Expired,
}

/// A Premium answer (`Err`: the check failed), when it was had, and the session epoch.
type PremiumCheck = (Result<bool, ()>, Instant, u64);
/// The session epoch, then the account's name and photo.
type Profile = (u64, Option<String>, Option<String>);

pub struct Account {
    dir: PathBuf,
    login: Mutex<(Login, Option<String>)>,
    /// `Ok(premium)` with when it was read, or when the check last failed.
    premium: tokio::sync::Mutex<Option<PremiumCheck>>,
    /// Name and photo, for the session epoch they were read in.
    profile: Mutex<Option<Profile>>,
    /// Solves the signed-in web player's stream URLs (Premium audio).
    pub solver: Solver,
}

impl Account {
    pub fn new(dir: &Path) -> Self {
        Self { dir: dir.to_owned(), login: Mutex::new((Login::Idle, None)), premium: Default::default(), profile: Default::default(), solver: Solver::new(dir) }
    }

    fn set_login(&self, l: Login, error: Option<String>) {
        *self.login.lock().unwrap() = (l, error);
    }

    fn profile_dir(&self) -> PathBuf {
        self.dir.join("login-profile")
    }

    /// Whether the signed-in account has Premium (false when signed out or unknown).
    pub async fn is_premium(&self, api: &Api) -> bool {
        let Some(session) = api.account() else { return false };
        let epoch = api.epoch();
        let mut slot = self.premium.lock().await;
        match *slot {
            Some((Ok(p), at, e)) if e == epoch && at.elapsed() < PREMIUM_TTL => return p,
            Some((Err(()), at, e)) if e == epoch && at.elapsed() < PREMIUM_RETRY => return false,
            _ => {}
        }
        match session.is_premium(&ytm_core::proxy::http()).await {
            Ok(p) => {
                log::info!("account has Premium: {p}");
                *slot = Some((Ok(p), Instant::now(), epoch));
                p
            }
            Err(e) => {
                log::warn!("Premium check failed: {e:#}");
                *slot = Some((Err(()), Instant::now(), epoch));
                false
            }
        }
    }

    /// Forget the session (sign-out, or Google signed it out).
    fn forget(&self, api: &Api) {
        api.sign_out();
        *self.profile.lock().unwrap() = None;
        forget_profile(&self.profile_dir());
    }
}

/// The sign-in window: `YTM_LOGIN_EXE`, else the desktop app beside this server
/// (`ytm-rs.exe` in the same build folder).
fn login_exe() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("YTM_LOGIN_EXE") {
        return Some(PathBuf::from(p));
    }
    let here = std::env::current_exe().ok()?;
    let exe = here.with_file_name(if cfg!(windows) { "ytm-rs.exe" } else { "ytm-rs" });
    exe.exists().then_some(exe)
}

/// What the sign-in window printed last: `cookie …`, `cancelled` or `failed …`.
fn outcome(stdout: &str) -> Result<String, String> {
    let line = stdout.lines().last().unwrap_or_default();
    if let Some(c) = line.strip_prefix("cookie ") {
        Ok(c.trim().to_owned())
    } else if line == "cancelled" {
        Err("Se cerró la ventana de Google sin iniciar sesión.".into())
    } else if let Some(e) = line.strip_prefix("failed ") {
        Err(format!("La ventana de Google falló: {e}"))
    } else {
        Err("La ventana de Google se cerró de forma inesperada.".into())
    }
}

/// Delete the sign-in window's browser profile: the next sign-in starts fresh, and its
/// copy of the cookies would go stale (opening it again shows Google old cookies, which
/// it takes for stolen). The window's processes may hold files a moment after it closes.
fn forget_profile(dir: &Path) {
    for tries in 1..=10 {
        match std::fs::remove_dir_all(dir) {
            Ok(()) => return,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
            Err(e) if tries == 10 => log::warn!("couldn't delete the sign-in profile {}: {e}", dir.display()),
            Err(_) => std::thread::sleep(Duration::from_millis(500)),
        }
    }
}

/// Run the sign-in window and sign in with what it returns. Blocking: runs on its own thread.
fn run_login(app: Shared, rt: tokio::runtime::Handle) {
    let acc = &app.account;
    let Some(exe) = login_exe() else {
        acc.set_login(Login::Failed, Some("No encuentro ytm-rs.exe (la app de escritorio) al lado de ytm-server.exe. Compilala con: cargo build --release".into()));
        return;
    };
    let profile = acc.profile_dir();
    log::info!("opening the Google sign-in window ({})", exe.display());
    let out = std::process::Command::new(&exe)
        .arg("--login")
        .arg(&profile)
        .arg("es-ES")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .output();
    let cookie = match out {
        Err(e) => Err(format!("No se pudo abrir la ventana de Google: {e}")),
        Ok(o) => outcome(&String::from_utf8_lossy(&o.stdout)),
    };
    let result = cookie.and_then(|cookie| {
        rt.block_on(app.api.session_from_cookie(&cookie)).map_err(|e| {
            // Names only, never values.
            let names: Vec<&str> = cookie.split(';').filter_map(|kv| kv.trim().split('=').next()).take(40).collect();
            log::warn!("cookie sign-in rejected: {e:#}; cookie names: {names:?}");
            "YouTube no reconoció la sesión. Probá de nuevo.".to_owned()
        })
    });
    // Only the server's copy of the session is kept.
    forget_profile(&profile);
    match result {
        Ok(session) => {
            if !app.api.sign_in(session) {
                log::warn!("signed in, but the session couldn't be saved: it lasts until the server stops");
            }
            log::info!("signed in");
            acc.set_login(Login::Idle, None);
            let app2 = app.clone();
            rt.spawn(async move {
                app2.account.is_premium(&app2.api).await;
            });
        }
        Err(e) => {
            log::warn!("sign-in: {e}");
            acc.set_login(Login::Failed, Some(e));
        }
    }
}

/// Refresh the cookies every few minutes; when Google refuses, check whether it signed
/// the session out, and if so forget it and tell the app.
pub fn keep_signed_in(app: Shared) {
    tokio::spawn(async move {
        loop {
            if app.api.account().is_some() {
                app.api.ensure_visitor().await;
                match app.api.rotate().await {
                    Ok(()) => log::debug!("session cookies refreshed"),
                    Err(e) if e.is::<webmusic::Revoked>() => check_session(&app).await,
                    Err(e) => log::info!("refreshing session cookies failed: {e:#}"),
                }
            }
            tokio::time::sleep(ROTATE_EVERY).await;
        }
    });
}

/// Something suggested Google signed the session out. Only once youtube.com shows it
/// signed out twice, a minute apart, is it forgotten (as the desktop app does): one
/// answer can be a hiccup.
async fn check_session(app: &Shared) {
    static CHECKING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let Ok(_one) = CHECKING.try_lock() else { return };
    for attempt in 0..2 {
        if let Err(e) = app.api.rotate().await {
            log::info!("rotating cookies while checking the session: {e:#}");
        }
        let Some(account) = app.api.account() else { return };
        match app.api.session_from_cookie(&account.cookie).await {
            Ok(_) => return,
            Err(e) if e.is::<ytmapi::NotSignedIn>() => {
                log::warn!("signed-in session looks signed out ({}): {e:#}", if attempt == 0 { "checking again in a minute" } else { "twice" });
                if attempt == 0 {
                    tokio::time::sleep(Duration::from_secs(60)).await;
                }
            }
            Err(e) => {
                log::info!("couldn't check the session: {e:#}");
                return;
            }
        }
    }
    log::warn!("Google signed the session out");
    app.account.forget(&app.api);
    app.account.set_login(Login::Expired, None);
}

/// A signed-in request failed: if it came back signed out, check the session meanwhile.
pub(crate) fn after_failure(app: &Shared) {
    if app.api.take_signed_out() {
        let app = app.clone();
        tokio::spawn(async move { check_session(&app).await });
    }
}

pub(crate) fn signed_in(app: &Shared) -> Result<Arc<Session>, Error> {
    app.api.account().ok_or_else(|| Error(StatusCode::CONFLICT, "not signed in".into()))
}

#[derive(Serialize)]
pub struct AccountDto {
    signed_in: bool,
    name: Option<String>,
    photo: Option<String>,
    premium: bool,
    login: Login,
    error: Option<String>,
}

async fn describe(app: &Shared) -> AccountDto {
    let (login, error) = app.account.login.lock().unwrap().clone();
    if app.api.account().is_none() {
        return AccountDto { signed_in: false, name: None, photo: None, premium: false, login, error };
    }
    let epoch = app.api.epoch();
    let kept = app.account.profile.lock().unwrap().clone().filter(|(e, ..)| *e == epoch);
    let (name, photo) = match kept {
        Some((_, n, p)) => (n, p),
        None => match ytm::account(&app.api).await {
            Ok((n, p)) => {
                *app.account.profile.lock().unwrap() = Some((epoch, n.clone(), p.clone()));
                (n, p)
            }
            Err(e) => {
                log::info!("account menu: {e:#}");
                after_failure(app);
                (None, None)
            }
        },
    };
    let premium = app.account.is_premium(&app.api).await;
    AccountDto { signed_in: app.api.account().is_some(), name, photo, premium, login, error }
}

/// `GET /api/account`: who is signed in, and where a sign-in stands.
pub async fn get(State(app): State<Shared>) -> impl IntoResponse {
    (no_store(), Json(describe(&app).await))
}

/// `POST /api/account/login`: open Google's sign-in window on this computer.
pub async fn login(State(app): State<Shared>) -> impl IntoResponse {
    let starting = {
        let mut l = app.account.login.lock().unwrap();
        if l.0 == Login::Waiting {
            false
        } else {
            *l = (Login::Waiting, None);
            true
        }
    };
    if starting {
        let (app2, rt) = (app.clone(), tokio::runtime::Handle::current());
        std::thread::Builder::new().name("login".into()).spawn(move || run_login(app2, rt)).expect("spawn login thread");
    }
    (no_store(), Json(describe(&app).await))
}

/// `POST /api/account/logout`: forget the session here (Google keeps it until it expires).
pub async fn logout(State(app): State<Shared>) -> impl IntoResponse {
    let acc = app.account.clone();
    let api = app.api.clone();
    let _ = tokio::task::spawn_blocking(move || acc.forget(&api)).await;
    app.account.set_login(Login::Idle, None);
    log::info!("signed out");
    (no_store(), Json(describe(&app).await))
}

#[derive(Serialize)]
pub struct Library {
    playlists: Vec<Card>,
    albums: Vec<Card>,
    artists: Vec<Card>,
}

/// `GET /api/library`: the account's playlists, saved albums and subscribed artists.
pub async fn library(State(app): State<Shared>) -> Result<impl IntoResponse, Error> {
    signed_in(&app)?;
    let (playlists, albums, artists) = tokio::join!(ytm::saved_playlists(&app.api), ytm::saved_albums(&app.api), ytm::subscribed_artists(&app.api));
    if let (Err(e), Err(_), Err(_)) = (&playlists, &albums, &artists) {
        after_failure(&app);
        return Err(Error::upstream(anyhow::anyhow!("{e:#}")));
    }
    let ok = |r: anyhow::Result<Vec<Card>>, what: &str| r.inspect_err(|e| log::warn!("library {what}: {e:#}")).unwrap_or_default();
    Ok((no_store(), Json(Library { playlists: ok(playlists, "playlists"), albums: ok(albums, "albums"), artists: ok(artists, "artists") })))
}

/// `GET /api/history`: recently played on the account, newest first.
pub async fn history(State(app): State<Shared>) -> Result<impl IntoResponse, Error> {
    signed_in(&app)?;
    let mut h: Vec<Track> = ytm::history(&app.api).await.inspect_err(|_| after_failure(&app)).map_err(Error::upstream)?;
    h.truncate(HISTORY_LIMIT);
    Ok((no_store(), Json(h)))
}

#[derive(Serialize)]
pub struct Rating {
    liked: bool,
}

/// `GET /api/like/{id}`: whether the account likes the song.
pub async fn get_like(State(app): State<Shared>, UrlPath(id): UrlPath<String>) -> Result<impl IntoResponse, Error> {
    check_video_id(&id)?;
    signed_in(&app)?;
    let r = ytm::song_rating(&app.api, &id).await.map_err(Error::upstream)?;
    Ok((no_store(), Json(Rating { liked: matches!(r, Some(ytm::SongRating::Like)) })))
}

#[derive(Deserialize)]
pub struct SetLike {
    like: bool,
}

/// `POST /api/like/{id}` with `{"like": true|false}`: like the song, or take the like away.
pub async fn set_like(State(app): State<Shared>, UrlPath(id): UrlPath<String>, Json(body): Json<SetLike>) -> Result<impl IntoResponse, Error> {
    check_video_id(&id)?;
    signed_in(&app)?;
    ytm::set_like(&app.api, &id, body.like).await.inspect_err(|_| after_failure(&app)).map_err(Error::upstream)?;
    log::info!("{} {id}", if body.like { "liked" } else { "like taken away from" });
    Ok((no_store(), Json(Rating { liked: body.like })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_sign_in_windows_answer() {
        assert_eq!(outcome("cookie SAPISID=a; SID=b\n").unwrap(), "SAPISID=a; SID=b");
        assert_eq!(outcome("noise\ncookie X=1").unwrap(), "X=1");
        assert!(outcome("cancelled\n").unwrap_err().contains("sin iniciar sesión"));
        assert!(outcome("failed boom").unwrap_err().contains("boom"));
        assert!(outcome("").is_err());
    }

    #[test]
    fn login_states_are_snake_case() {
        assert_eq!(serde_json::to_string(&Login::Waiting).unwrap(), "\"waiting\"");
        assert_eq!(serde_json::to_string(&Login::Expired).unwrap(), "\"expired\"");
    }
}
