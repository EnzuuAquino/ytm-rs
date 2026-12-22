//! Playlists: reading any, and changing the account's own (Block 10). Every change is made
//! on YouTube Music right away; it isn't kept here.

use std::time::Duration;

use axum::Json;
use axum::extract::{Path, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use ytm_core::pages::Collection;
use ytm_core::ytm;

use crate::account::{after_failure, signed_in};
use crate::{Error, Shared, check_id, check_video_id, dto, no_store};

/// Songs someone else's playlist (or Liked Music) answers with at most.
const LIMIT: usize = 200;
/// An own playlist comes whole, so any song in it can be moved: YouTube Music's own limit.
const OWN_LIMIT: usize = 5000;
/// Songs added in one request at most.
const ADD_LIMIT: usize = 500;
const TITLE_LIMIT: usize = 150;
const DESCRIPTION_LIMIT: usize = 5000;
/// YouTube Music takes a moment to know a playlist just made: tries, and the wait between.
const FRESH_TRIES: usize = 3;
const FRESH_WAIT: Duration = Duration::from_millis(1500);

async fn first_page(app: &Shared, id: &str, auth: bool) -> anyhow::Result<(Collection, Option<String>, usize)> {
    let mut tries = 1;
    loop {
        match ytm::playlist_start(&app.api, id, auth, None).await {
            Err(e) if auth && tries < FRESH_TRIES && e.is::<ytm::NoPlaylist>() => tries += 1,
            r => return r,
        }
        tokio::time::sleep(FRESH_WAIT).await;
    }
}

/// `GET /api/playlist/{id}`.
pub async fn get(State(app): State<Shared>, Path(id): Path<String>) -> Result<impl IntoResponse, Error> {
    check_id(&id)?;
    // A browse id ("VL…") names the same playlist.
    let id = id.strip_prefix("VL").filter(|s| !s.is_empty()).unwrap_or(&id);
    // Signed in, the account's own playlists (private ones, Liked Music "LM") open too.
    let auth = app.api.account().is_some();
    let (mut p, mut token, whole) = first_page(&app, id, auth).await.map_err(Error::upstream)?;
    let limit = whole.min(if p.owned && id != "LM" { OWN_LIMIT } else { LIMIT });
    while p.tracks.len() < limit {
        let Some(t) = token.take() else { break };
        let (more, ids, next) = ytm::playlist_more(&app.api, &t, auth).await.map_err(Error::upstream)?;
        if more.is_empty() {
            break;
        }
        p.tracks.extend(more);
        p.set_ids.extend(ids);
        token = next;
    }
    p.tracks.truncate(limit);
    p.set_ids.truncate(limit);
    Ok((no_store(), Json(dto::CollectionDto::from(p))))
}

/// The id of a playlist to change, without "VL". Liked Music changes by likes only.
fn own_id(id: &str) -> Result<&str, Error> {
    check_id(id)?;
    let id = id.strip_prefix("VL").filter(|s| !s.is_empty()).unwrap_or(id);
    if matches!(id, "LM" | "LL" | "SE" | "WL") {
        return Err(Error::bad("this list can't be edited"));
    }
    Ok(id)
}

fn check_songs(songs: &[String]) -> Result<(), Error> {
    if songs.len() > ADD_LIMIT {
        return Err(Error::bad(format!("too many songs at once (at most {ADD_LIMIT})")));
    }
    songs.iter().try_for_each(|s| check_video_id(s))
}

/// A playlist's name as YouTube Music takes it: it refuses `<` and `>`.
fn clean_title(title: &str) -> Result<String, Error> {
    let t: String = title.chars().filter(|c| !matches!(c, '<' | '>') && !c.is_control()).collect();
    let t = t.trim();
    if t.is_empty() {
        return Err(Error::bad("the playlist needs a name"));
    }
    if t.chars().count() > TITLE_LIMIT {
        return Err(Error::bad(format!("the name is too long (at most {TITLE_LIMIT})")));
    }
    Ok(t.to_owned())
}

/// A change YouTube Music refused or didn't answer.
fn failed(app: &Shared, e: anyhow::Error) -> Error {
    log::warn!("playlist change: {e:#}");
    after_failure(app);
    Error::upstream(e)
}

#[derive(Serialize)]
pub struct Choice {
    id: String,
    title: String,
    /// Whether the song is in it; unknown (`None`) if YouTube didn't say.
    has: Option<bool>,
}

/// `GET /api/playlists/for/{song}`: the playlists the song can go in, and which have it.
pub async fn options(State(app): State<Shared>, Path(song): Path<String>) -> Result<impl IntoResponse, Error> {
    check_video_id(&song)?;
    signed_in(&app)?;
    let (options, saved) = tokio::join!(ytm::playlists_for(&app.api, &song), ytm::saved_playlists(&app.api));
    // The library's names, newest change first; ids without "VL".
    let named: Vec<(String, String)> = match saved {
        Ok(cards) => cards
            .into_iter()
            .filter_map(|c| match c.target {
                ytm_core::model::Target::Playlist(id) => Some((id.strip_prefix("VL").map_or_else(|| id.clone(), str::to_owned), c.title)),
                _ => None,
            })
            .collect(),
        Err(e) if options.is_err() => return Err(failed(&app, e)),
        Err(e) => {
            log::warn!("library playlists: {e:#}");
            Vec::new()
        }
    };
    let options = options.inspect_err(|e| log::warn!("playlists for {song}: {e:#}")).unwrap_or_default();
    Ok((no_store(), Json(choices(options, named))))
}

/// The account's own playlists, in the library's order, then those it doesn't list. When
/// YouTube didn't say which are its own, all of the library's: adding to another's fails.
fn choices(options: Vec<ytm::PlaylistOption>, named: Vec<(String, String)>) -> Vec<Choice> {
    let editable = |id: &str| own_id(id).is_ok();
    if options.is_empty() {
        return named.into_iter().filter(|(id, _)| editable(id)).map(|(id, title)| Choice { id, title, has: None }).collect();
    }
    let place = |id: &str| named.iter().position(|(n, _)| n == id);
    let mut out: Vec<(usize, Choice)> = options
        .into_iter()
        .filter(|o| editable(&o.id))
        .filter_map(|o| {
            let at = place(&o.id);
            let title = o.title.or_else(|| at.map(|i| named[i].1.clone()))?;
            Some((at.unwrap_or(usize::MAX), Choice { id: o.id, title, has: Some(o.has) }))
        })
        .collect();
    out.sort_by_key(|(at, _)| *at);
    out.into_iter().map(|(_, c)| c).collect()
}

#[derive(Deserialize)]
pub struct Create {
    title: String,
    #[serde(default)]
    songs: Vec<String>,
}

/// `POST /api/playlists` `{"title", "songs"}`: a new private playlist.
pub async fn create(State(app): State<Shared>, Json(b): Json<Create>) -> Result<impl IntoResponse, Error> {
    let title = clean_title(&b.title)?;
    check_songs(&b.songs)?;
    signed_in(&app)?;
    let id = ytm::create_playlist_with(&app.api, &title, &b.songs).await.map_err(|e| failed(&app, e))?;
    log::info!("created playlist {id} with {} songs", b.songs.len());
    Ok((no_store(), Json(serde_json::json!({ "id": id }))))
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum Duplicates {
    /// Add nothing if any are there already, and say so.
    #[default]
    Ask,
    /// Only the ones it doesn't have.
    Skip,
    /// All of them, again.
    Add,
}

#[derive(Deserialize)]
pub struct Add {
    songs: Vec<String>,
    #[serde(default)]
    duplicates: Duplicates,
}

/// `POST /api/playlists/{id}/add`: `{"added": false}` when some were there and `ask` was asked.
pub async fn add(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<Add>) -> Result<impl IntoResponse, Error> {
    let id = own_id(&id)?;
    if b.songs.is_empty() {
        return Err(Error::bad("no songs"));
    }
    check_songs(&b.songs)?;
    signed_in(&app)?;
    let duplicates = match b.duplicates {
        Duplicates::Ask => ytm::Duplicates::Ask,
        Duplicates::Skip => ytm::Duplicates::Skip,
        Duplicates::Add => ytm::Duplicates::Add,
    };
    let added = ytm::add_videos(&app.api, id, &b.songs, duplicates).await.map_err(|e| failed(&app, e))?;
    log::info!("playlist {id}: {}", if added { "songs added" } else { "songs there already" });
    Ok((no_store(), Json(serde_json::json!({ "added": added }))))
}

#[derive(Deserialize)]
pub struct Entry {
    song: String,
    /// The song's place in the playlist; without it every copy of the song goes.
    set_id: Option<String>,
}

/// `POST /api/playlists/{id}/remove` `{"song", "set_id"}`.
pub async fn remove(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<Entry>) -> Result<impl IntoResponse, Error> {
    let id = own_id(&id)?;
    check_video_id(&b.song)?;
    b.set_id.as_deref().map_or(Ok(()), check_id)?;
    signed_in(&app)?;
    ytm::remove_videos(&app.api, id, &[(b.song, b.set_id.unwrap_or_default())]).await.map_err(|e| failed(&app, e))?;
    log::info!("playlist {id}: song removed");
    Ok((no_store(), Json(serde_json::json!({ "ok": true }))))
}

#[derive(Deserialize)]
pub struct Move {
    set_id: String,
    /// The entry it goes before; none is the end.
    before: Option<String>,
}

/// `POST /api/playlists/{id}/move`.
pub async fn reorder(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<Move>) -> Result<impl IntoResponse, Error> {
    let id = own_id(&id)?;
    check_id(&b.set_id)?;
    b.before.as_deref().map_or(Ok(()), check_id)?;
    signed_in(&app)?;
    ytm::move_video(&app.api, id, &b.set_id, b.before.as_deref()).await.map_err(|e| failed(&app, e))?;
    log::info!("playlist {id}: song moved");
    Ok((no_store(), Json(serde_json::json!({ "ok": true }))))
}

/// `GET /api/playlists/{id}/details`: who can see it, which its page doesn't tell.
pub async fn details(State(app): State<Shared>, Path(id): Path<String>) -> Result<impl IntoResponse, Error> {
    let id = own_id(&id)?;
    signed_in(&app)?;
    let privacy = ytm::playlist_privacy(&app.api, id).await.map_err(|e| failed(&app, e))?;
    Ok((no_store(), Json(serde_json::json!({ "privacy": privacy }))))
}

#[derive(Deserialize)]
pub struct Edit {
    title: String,
    description: String,
    /// `PRIVATE`, `UNLISTED` or `PUBLIC`; none leaves it as it is.
    privacy: Option<String>,
}

/// `POST /api/playlists/{id}/details`.
pub async fn edit(State(app): State<Shared>, Path(id): Path<String>, Json(b): Json<Edit>) -> Result<impl IntoResponse, Error> {
    let id = own_id(&id)?;
    let title = clean_title(&b.title)?;
    if b.description.chars().count() > DESCRIPTION_LIMIT {
        return Err(Error::bad("the description is too long"));
    }
    if b.privacy.as_deref().is_some_and(|p| !matches!(p, "PRIVATE" | "UNLISTED" | "PUBLIC")) {
        return Err(Error::bad("not a valid privacy"));
    }
    signed_in(&app)?;
    ytm::edit_playlist(&app.api, id, &title, b.description.trim(), b.privacy.as_deref()).await.map_err(|e| failed(&app, e))?;
    log::info!("playlist {id}: details changed");
    Ok((no_store(), Json(serde_json::json!({ "ok": true }))))
}

/// `POST /api/playlists/{id}/delete`: for good.
pub async fn delete(State(app): State<Shared>, Path(id): Path<String>) -> Result<impl IntoResponse, Error> {
    let id = own_id(&id)?;
    signed_in(&app)?;
    ytm::delete_playlist(&app.api, id).await.map_err(|e| failed(&app, e))?;
    log::info!("playlist {id} deleted");
    Ok((no_store(), Json(serde_json::json!({ "ok": true }))))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn option(id: &str, title: Option<&str>, has: bool) -> ytm::PlaylistOption {
        ytm::PlaylistOption { id: id.into(), title: title.map(str::to_owned), has }
    }

    #[test]
    fn choices_are_own_playlists_in_the_librarys_order() {
        let named = vec![("PLb".into(), "B".into()), ("PLother".into(), "Someone's".into()), ("PLa".into(), "A".into()), ("LM".into(), "Liked".into())];
        let got = choices(vec![option("PLa", None, true), option("PLnew", Some("New"), false), option("PLb", Some("B!"), false), option("LL", Some("Liked"), true)], named.clone());
        let got: Vec<_> = got.iter().map(|c| (c.id.as_str(), c.title.as_str(), c.has)).collect();
        assert_eq!(got, [("PLb", "B!", Some(false)), ("PLa", "A", Some(true)), ("PLnew", "New", Some(false))]);
        // YouTube didn't say: the library's, without Liked Music.
        let got = choices(Vec::new(), named);
        assert_eq!(got.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["PLb", "PLother", "PLa"]);
        assert!(got.iter().all(|c| c.has.is_none()));
    }

    #[test]
    fn cleans_titles() {
        assert_eq!(clean_title(" <Rock>\n ").ok().unwrap(), "Rock");
        assert!(clean_title("<>").is_err());
        assert!(clean_title(&"a".repeat(TITLE_LIMIT + 1)).is_err());
    }
}
