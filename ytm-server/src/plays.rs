//! Telling YouTube what the account played (Block 10), so it lands in its history and
//! Home learns from it. Only when the app asks: its switch is off until turned on.
//!
//! The app says when a song starts and, on the schedule answered here, which stretch was
//! heard since; the tracking URLs and cookies stay on this computer.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use ytm_core::ytm::{self, Watchtime};

use crate::account::{after_failure, signed_in};
use crate::{Error, Shared, check_id, check_video_id, no_store};

/// A play is forgotten this long after its last report (a long pause ends it).
const TTL: Duration = Duration::from_secs(6 * 3600);
/// Plays remembered at once.
const KEPT: usize = 50;

struct Play {
    time: Arc<Watchtime>,
    /// The sign-in that started it: another one's isn't reported.
    epoch: u64,
    at: Instant,
}

#[derive(Default)]
pub struct Plays(Mutex<HashMap<String, Play>>);

impl Plays {
    fn keep(&self, time: Watchtime, epoch: u64) -> String {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut plays = self.0.lock().unwrap();
        plays.retain(|_, p| p.at.elapsed() < TTL);
        if plays.len() >= KEPT
            && let Some(oldest) = plays.iter().min_by_key(|(_, p)| p.at).map(|(k, _)| k.clone())
        {
            plays.remove(&oldest);
        }
        plays.insert(id.clone(), Play { time: Arc::new(time), epoch, at: Instant::now() });
        id
    }

    /// The play to report on; forgotten with its `last` report.
    fn take(&self, id: &str, epoch: u64, last: bool) -> Option<Arc<Watchtime>> {
        let mut plays = self.0.lock().unwrap();
        let play = plays.get_mut(id)?;
        play.at = Instant::now();
        let time = (play.epoch == epoch).then(|| play.time.clone());
        if last || time.is_none() {
            plays.remove(id);
        }
        time
    }
}

#[derive(Serialize)]
pub struct Started {
    play: String,
    /// Seconds after the start for the first reports, then one every `every`.
    at: Vec<u64>,
    every: u64,
}

/// `POST /api/plays/{song}`: the song started playing.
pub async fn start(State(app): State<Shared>, Path(song): Path<String>) -> Result<impl IntoResponse, Error> {
    check_video_id(&song)?;
    signed_in(&app)?;
    let epoch = app.api.epoch();
    // Without the current player's timestamp YouTube leaves the tracking URL out.
    let sts = app.account.solver.player(&ytm_core::proxy::http()).await.inspect_err(|e| log::info!("reporting {song} without signatureTimestamp: {e:#}")).ok().map(|p| p.sts);
    let time = ytm::report_play(&app.api, &song, sts).await.map_err(|e| {
        log::warn!("couldn't report playing {song}: {e:#}");
        after_failure(&app);
        Error::upstream(e)
    })?;
    log::info!("reported playing {song}");
    let (at, every) = (time.flush_at.clone(), time.flush_every);
    Ok((no_store(), Json(Started { play: app.plays.keep(time, epoch), at, every })))
}

#[derive(Deserialize)]
pub struct Heard {
    /// The stretch heard since the last report, in seconds of the song.
    from: f64,
    to: f64,
    /// Seconds since it started playing.
    elapsed: f64,
    /// The song ended or was left.
    last: bool,
}

impl Heard {
    fn valid(&self) -> bool {
        let day = 0.0..=86400.0;
        day.contains(&self.from) && day.contains(&self.to) && self.elapsed >= 0.0 && self.elapsed.is_finite() && self.from <= self.to
    }
}

/// `POST /api/plays/{play}/time`.
pub async fn time(State(app): State<Shared>, Path(play): Path<String>, Json(h): Json<Heard>) -> Result<impl IntoResponse, Error> {
    check_id(&play)?;
    if !h.valid() {
        return Err(Error::bad("not a valid stretch"));
    }
    let w = app.plays.take(&play, app.api.epoch(), h.last).ok_or_else(|| Error(StatusCode::NOT_FOUND, "no such play".into()))?;
    ytm::report_watchtime(&app.api, &w, h.from, h.to, h.elapsed, h.last).await.map_err(Error::upstream)?;
    Ok((no_store(), Json(serde_json::json!({ "ok": true }))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_odd_stretches() {
        let h = |from, to, elapsed| Heard { from, to, elapsed, last: false }.valid();
        assert!(h(0.0, 10.0, 10.0));
        assert!(!h(10.0, 0.0, 10.0));
        assert!(!h(-1.0, 1.0, 10.0));
        assert!(!h(0.0, f64::NAN, 10.0));
        assert!(!h(0.0, 1.0, f64::INFINITY));
    }
}
