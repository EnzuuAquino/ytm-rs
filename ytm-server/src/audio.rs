//! Songs' audio: resolved signed out (as the app does, `src/backend.rs`'s
//! `visionos_stream` and `resolve_from`), kept a while, and passed on from googlevideo in
//! ranges (googlevideo's `&range=a-b` with the resolving client's User-Agent, as the app's
//! `src/stream.rs` fetches it). The googlevideo URL never leaves this server.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use bytes::Bytes;
use ytm_core::innertube::{self, Want};
use ytm_core::webmusic;
use ytm_core::ytmapi::Api;

/// How long a resolved stream is used. googlevideo's URLs last about 6 h.
const TTL: Duration = Duration::from_secs(4 * 3600);
/// Most streams kept at once.
const KEPT: usize = 500;
/// Each request to googlevideo asks for at most this much; a longer range is fetched as
/// several, one after another, as it's sent on.
pub const CHUNK: u64 = 1024 * 1024;
/// A request to googlevideo that sends nothing for this long has failed.
const STALL: Duration = Duration::from_secs(20);

pub struct Stream {
    url: String,
    pub size: u64,
    /// The User-Agent of the client that resolved it, which googlevideo checks.
    ua: &'static str,
    pub mime: &'static str,
    pub duration_ms: u64,
    pub loudness_db: Option<f32>,
    /// Which player answered: "visionOS", "iOS Producer" or "Premium".
    pub source: &'static str,
}

/// Which stream of a song: the best (Opus, about 130-160 kbps), AAC at 128 kbps (the
/// phone's "Normal" downloads), the smallest (for mobile data), or Premium's (itag 774 or
/// 141, about 256 kbps, from the signed-in web player; the best signed out without Premium).
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Quality {
    High,
    Normal,
    Low,
    Max,
}

impl Quality {
    /// `?quality=low` is the small stream, `?quality=normal` AAC; anything else (or
    /// nothing), the best.
    pub fn from_query(q: Option<&str>) -> Self {
        match q {
            Some("low") => Self::Low,
            Some("normal") => Self::Normal,
            Some("max") => Self::Max,
            _ => Self::High,
        }
    }

    fn want(self) -> Want {
        match self {
            Self::High | Self::Max => Want::Play,
            Self::Normal => Want::Aac,
            Self::Low => Want::Small,
        }
    }
}

type Key = (String, Quality);

impl Stream {
    fn from(s: innertube::Stream, ua: &'static str, source: &'static str) -> Self {
        Self {
            url: s.url,
            size: s.size,
            ua,
            mime: if s.opus { "audio/webm" } else { "audio/mp4" },
            duration_ms: s.duration_ms,
            loudness_db: s.loudness_db,
            source,
        }
    }
}

/// googlevideo refused the URL (403): it has expired, or was resolved from another address.
#[derive(Debug)]
struct Expired;

impl std::fmt::Display for Expired {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("googlevideo refused the stream's URL (403)")
    }
}

impl std::error::Error for Expired {}

#[derive(Debug)]
struct Stalled;

impl std::fmt::Display for Stalled {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("googlevideo stopped sending")
    }
}

impl std::error::Error for Stalled {}

/// Fresh visitor IDs tried for a song whose stream URL googlevideo keeps refusing.
const FRESH_VISITORS: u32 = 3;

pub struct Streams {
    api: Arc<Api>,
    account: Arc<crate::account::Account>,
    kept: Mutex<HashMap<Key, (Arc<Stream>, Instant)>>,
    /// One resolve per song at a time: the page asks for its info and its audio at once.
    resolving: Mutex<HashMap<Key, Arc<tokio::sync::Mutex<()>>>>,
}

impl Streams {
    pub fn new(api: Arc<Api>, account: Arc<crate::account::Account>) -> Self {
        Self { api, account, kept: Default::default(), resolving: Default::default() }
    }

    fn cached(&self, key: &Key) -> Option<Arc<Stream>> {
        let kept = self.kept.lock().unwrap();
        kept.get(key).filter(|(_, at)| at.elapsed() < TTL).map(|(s, _)| s.clone())
    }

    /// The song's stream: kept, or resolved now.
    pub async fn get(&self, id: &str, q: Quality) -> anyhow::Result<Arc<Stream>> {
        let key = (id.to_owned(), q);
        if let Some(s) = self.cached(&key) {
            return Ok(s);
        }
        let lock = self.resolving.lock().unwrap().entry(key.clone()).or_default().clone();
        let _held = lock.lock().await;
        if let Some(s) = self.cached(&key) {
            return Ok(s);
        }
        let got = match q {
            Quality::Max => self.premium(id).await,
            _ => self.resolve(id, q.want()).await,
        };
        self.resolving.lock().unwrap().remove(&key);
        let s = Arc::new(got?);
        let mut kept = self.kept.lock().unwrap();
        kept.retain(|_, (_, at)| at.elapsed() < TTL);
        if kept.len() >= KEPT
            && let Some(oldest) = kept.iter().min_by_key(|(_, (_, at))| *at).map(|(k, _)| k.clone())
        {
            kept.remove(&oldest);
        }
        kept.insert(key, (s.clone(), Instant::now()));
        Ok(s)
    }

    /// Drops `stale` (googlevideo refused it), unless it was replaced already.
    fn forget(&self, id: &str, q: Quality, stale: &Arc<Stream>) {
        let key = (id.to_owned(), q);
        let mut kept = self.kept.lock().unwrap();
        if kept.get(&key).is_some_and(|(s, _)| Arc::ptr_eq(s, stale)) {
            kept.remove(&key);
        }
    }

    /// Premium's stream from the signed-in web player; without Premium (or if it fails),
    /// the best signed out.
    async fn premium(&self, id: &str) -> anyhow::Result<Stream> {
        if let Some(session) = self.api.account()
            && self.account.is_premium(&self.api).await
        {
            let http = ytm_core::proxy::http();
            match session.audio_stream(&http, &self.account.solver, id, Want::Play).await {
                Ok(webmusic::Audio::YouTube(s)) => return Ok(Stream::from(s, webmusic::UA, "Premium")),
                Ok(webmusic::Audio::Feed(_)) => log::info!("{id}: a podcast's feed file; playing it signed out"),
                Err(e) => log::warn!("{id}: Premium web player: {e:#}; playing it signed out"),
            }
        }
        self.resolve(id, Want::Play).await
    }

    /// visionOS (Opus or AAC); again with a fresh visitor ID, which is the usual cure; then
    /// iOS Producer (AAC), which plays Made for Kids songs.
    /// The iOS Producer fallback is AAC whatever `want` is.
    async fn resolve(&self, id: &str, want: Want) -> anyhow::Result<Stream> {
        let http = ytm_core::proxy::http();
        let vd = self.api.visitor_data(false).await?;
        let first = match innertube::audio_stream(&http, id, &vd, want).await {
            Ok(s) => return Ok(Stream::from(s, innertube::UA, "visionOS")),
            Err(e) => e,
        };
        log::info!("{id}: visionOS player: {first:#}; retrying with new visitor data");
        let vd = self.api.visitor_data(true).await?;
        let second = match innertube::audio_stream(&http, id, &vd, want).await {
            Ok(s) => return Ok(Stream::from(s, innertube::UA, "visionOS")),
            Err(e) => e,
        };
        log::info!("{id}: visionOS player again: {second:#}; trying iOS Producer");
        match innertube::ios_producer_audio_stream(&http, id, &vd).await {
            Ok(s) => Ok(Stream::from(s, innertube::IOS_PRODUCER_UA, "iOS Producer")),
            Err(e) => {
                log::warn!("{id}: iOS Producer player: {e:#}");
                Err(second)
            }
        }
    }

    /// The answer to bytes `a..=b` of the song, its status checked. A refused URL is
    /// resolved again; refused again, it's resolved with a fresh visitor ID (a kept one
    /// googlevideo has taken against refuses every song's audio), up to `FRESH_VISITORS`
    /// times, since a new one is refused too now and then. The file must keep its size
    /// (`size`).
    async fn open(&self, id: &str, q: Quality, a: u64, b: u64, size: u64) -> anyhow::Result<reqwest::Response> {
        let mut s = self.get(id, q).await?;
        let mut tries = 0;
        loop {
            match fetch(&s, a, b).await {
                Err(e) if e.is::<Expired>() && tries < 1 + FRESH_VISITORS => {
                    tries += 1;
                    if tries >= 2 {
                        log::info!("{id}: stream URL refused again; resolving it with new visitor data");
                        self.api.visitor_data(true).await?;
                    } else {
                        log::info!("{id}: stream URL refused; resolving it again");
                    }
                    self.forget(id, q, &s);
                    s = self.get(id, q).await?;
                    anyhow::ensure!(s.size == size, "the song's file changed size ({size} → {} bytes)", s.size);
                }
                r => return r,
            }
        }
    }

    /// Bytes `start..=end` of the song, fetched `CHUNK` at a time as they're read. The first
    /// request is made (and checked) before this returns, so a failure can still be
    /// answered with an error status.
    pub async fn body(self: &Arc<Self>, id: &str, q: Quality, start: u64, end: u64, size: u64) -> anyhow::Result<impl futures_util::Stream<Item = anyhow::Result<Bytes>> + Send + 'static> {
        let mut rest: VecDeque<_> = crate::range::chunks(start, end, CHUNK).into();
        let (a, b) = rest.pop_front().expect("a range holds a byte");
        let first = self.open(id, q, a, b, size).await?;
        let state = Body { streams: self.clone(), id: id.to_owned(), q, size, rest, cur: Some((first, b - a + 1)) };
        Ok(futures_util::stream::unfold(state, Body::next))
    }
}

struct Body {
    streams: Arc<Streams>,
    id: String,
    q: Quality,
    size: u64,
    rest: VecDeque<(u64, u64)>,
    /// The request being read, and how many bytes it has still to send.
    cur: Option<(reqwest::Response, u64)>,
}

impl Body {
    fn fail(mut self, e: anyhow::Error) -> Option<(anyhow::Result<Bytes>, Self)> {
        log::warn!("{}: audio stopped: {e:#}", self.id);
        self.rest.clear();
        self.cur = None;
        Some((Err(e), self))
    }

    async fn next(mut self) -> Option<(anyhow::Result<Bytes>, Self)> {
        loop {
            if let Some((resp, left)) = self.cur.as_mut() {
                match tokio::time::timeout(STALL, resp.chunk()).await {
                    Err(_) => return self.fail(Stalled.into()),
                    Ok(Err(e)) => return self.fail(e.without_url().into()),
                    Ok(Ok(Some(bytes))) => {
                        if bytes.len() as u64 > *left {
                            return self.fail(anyhow::anyhow!("googlevideo sent more than was asked for"));
                        }
                        *left -= bytes.len() as u64;
                        return Some((Ok(bytes), self));
                    }
                    Ok(Ok(None)) => {
                        if *left != 0 {
                            let left = *left;
                            return self.fail(anyhow::anyhow!("short read: {left} bytes missing"));
                        }
                        self.cur = None;
                    }
                }
            }
            let (a, b) = self.rest.pop_front()?;
            match self.streams.open(&self.id, self.q, a, b, self.size).await {
                Ok(r) => self.cur = Some((r, b - a + 1)),
                Err(e) => return self.fail(e),
            }
        }
    }
}

/// googlevideo's answer to bytes `a..=b`. Errors leave the URL out: it carries this
/// computer's address and signatures.
async fn fetch(s: &Stream, a: u64, b: u64) -> anyhow::Result<reqwest::Response> {
    let req = ytm_core::proxy::http().get(format!("{}&range={a}-{b}", s.url)).header("User-Agent", s.ua);
    let resp = tokio::time::timeout(STALL, req.send()).await.map_err(|_| Stalled)?.map_err(reqwest::Error::without_url)?;
    if resp.status() == reqwest::StatusCode::FORBIDDEN {
        return Err(Expired.into());
    }
    let resp = resp.error_for_status().map_err(reqwest::Error::without_url)?;
    if let Some(len) = resp.content_length() {
        anyhow::ensure!(len == b - a + 1, "googlevideo answered {len} bytes for a range of {}", b - a + 1);
    }
    Ok(resp)
}
