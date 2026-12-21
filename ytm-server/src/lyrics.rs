//! `POST /api/lyrics/{id}`: a song's lyrics from every source ytm-core's lyrics client asks
//! (Better Lyrics through its proxy, Unison, LRCLib, YouTube Music's own), the best first.
//! The body is the song as the app has it (a `Track`): its title, artists, album and
//! length are what the sources match by.

use axum::Json;
use axum::extract::{Path, State};
use axum::response::IntoResponse;
use serde::Serialize;
use ytm_core::lyrics::{self, Lyrics, LyricsSet, Sync};
use ytm_core::model::Track;
use ytm_core::ytm;

use crate::{Error, Shared, audio, check_video_id, no_store};

#[derive(Serialize, Debug, PartialEq)]
pub struct LyricsDto {
    /// Sources with words sung, the best first.
    pub sources: Vec<SourceDto>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct SourceDto {
    /// ytm-core's key for the source, e.g. `lrclib-synced`.
    pub provider: &'static str,
    /// Its name as shown, e.g. `LRCLib`.
    pub name: &'static str,
    /// Whether the lines have times (by line, or by word shown by line).
    pub synced: bool,
    pub lines: Vec<LineDto>,
    /// Who to credit, linked (Unison asks every app to).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credit: Option<CreditDto>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct LineDto {
    /// Milliseconds from the song's start; 0 for unsynced lyrics.
    pub start: i32,
    pub end: i32,
    pub text: String,
    /// A break nobody sings over.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub instrumental: bool,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct CreditDto {
    pub text: String,
    pub url: String,
}

fn source(l: &Lyrics) -> SourceDto {
    let synced = l.sync != Sync::None;
    let lines = l
        .lines
        .iter()
        .map(|x| LineDto { start: if synced { x.start } else { 0 }, end: if synced { x.end() } else { 0 }, text: lyrics::line_words(x), instrumental: x.instrumental })
        .collect();
    let credit = l.unison.as_ref().map(|c| match &c.submitter {
        Some((name, key)) => CreditDto { text: format!("Unison · {name}"), url: lyrics::UnisonCredit::submitter_url(key) },
        None => CreditDto { text: "Unison".to_owned(), url: c.song_url() },
    });
    SourceDto { provider: l.provider.key(), name: l.provider.name(), synced, lines, credit }
}

impl From<&LyricsSet> for LyricsDto {
    fn from(set: &LyricsSet) -> Self {
        let mut sources: Vec<&Lyrics> = set.sources.iter().filter(|l| lyrics::usable(l)).collect();
        // Timed lyrics before plain ones, otherwise the client's priority order.
        sources.sort_by_key(|l| l.sync == Sync::None);
        Self { sources: sources.into_iter().map(source).collect() }
    }
}

pub async fn get(State(app): State<Shared>, Path(id): Path<String>, Json(mut t): Json<Track>) -> Result<impl IntoResponse, Error> {
    check_video_id(&id)?;
    if t.title.trim().is_empty() {
        return Err(Error::bad("the song needs a title"));
    }
    t.id = id.clone();
    let artist = t.artist_line();
    let (bare_song, main_artist) = ytm::lyrics_names(&t);
    // Without a length Better Lyrics only finds plain lyrics: take it from the stream,
    // which the song playing has already resolved.
    let duration = match t.duration.filter(|d| *d > 0) {
        Some(d) => Some(d),
        None => app.streams.get(&id, audio::Quality::from_query(None)).await.ok().map(|s| (s.duration_ms / 1000) as u32).filter(|d| *d > 0),
    };
    let query = lyrics::Query {
        video_id: &id,
        song: &t.title,
        artist: &artist,
        album: t.album.as_ref().map(|a| a.name.as_str()),
        duration,
        bare_song: &bare_song,
        main_artist: &main_artist,
    };
    let mut set = app.lyrics.fetch(&query, ytm::lyrics(&app.api, &id)).await.map_err(Error::upstream)?;
    set.credit_unison(&id);
    let dto = LyricsDto::from(&set);
    log::info!("lyrics for {id}: {} sources", dto.sources.len());
    Ok((no_store(), Json(dto)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ytm_core::lyrics::{Line, Provider};

    fn line(start: i32, dur: i32, text: &str) -> Line {
        Line { start, dur, text: text.into(), ..Default::default() }
    }

    fn lyr(provider: Provider, sync: Sync, lines: Vec<Line>) -> Lyrics {
        Lyrics { lines, sync, provider, language: None, songwriters: vec![], unison: None }
    }

    #[test]
    fn timed_sources_come_first_and_empty_ones_are_left_out() {
        let set = LyricsSet {
            sources: vec![
                lyr(Provider::YoutubePlain, Sync::None, vec![line(0, 0, "hola"), line(0, 0, "chau")]),
                lyr(Provider::LrclibSynced, Sync::Line, vec![line(1000, 2000, "hola"), line(3000, 1500, "chau")]),
                lyr(Provider::UnisonPlain, Sync::None, vec![Line { instrumental: true, ..line(0, 0, "") }]),
            ],
        };
        let dto = LyricsDto::from(&set);
        assert_eq!(dto.sources.len(), 2);
        assert_eq!(dto.sources[0].provider, Provider::LrclibSynced.key());
        assert!(dto.sources[0].synced);
        assert_eq!(dto.sources[0].lines[1], LineDto { start: 3000, end: 4500, text: "chau".into(), instrumental: false });
        assert!(!dto.sources[1].synced);
        assert_eq!(dto.sources[1].lines[0].start, 0);
    }

    #[test]
    fn unison_is_credited() {
        let mut l = lyr(Provider::UnisonSynced, Sync::Line, vec![line(500, 500, "la")]);
        l.unison = Some(lyrics::UnisonCredit { video_id: "abcdefghijk".into(), submitter: Some(("Ana".into(), "k1".into())) });
        let dto = LyricsDto::from(&LyricsSet { sources: vec![l] });
        let c = dto.sources[0].credit.as_ref().unwrap();
        assert_eq!(c.text, "Unison · Ana");
        assert!(c.url.ends_with("/curator/k1"));
    }
}
