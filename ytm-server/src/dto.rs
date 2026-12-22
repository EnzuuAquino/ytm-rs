//! What the API answers with: ytm-core's own types where they serialize (songs, cards),
//! and these for its pages, which don't (they hold the app's paging state).

use serde::Serialize;
use ytm_core::model::{Card, Link, Thumb, Track};
use ytm_core::pages::{ArtistPage, Collection};

#[derive(Serialize)]
pub struct Search {
    pub songs: Vec<Track>,
    pub albums: Vec<Card>,
    pub artists: Vec<Card>,
}

#[derive(Serialize)]
pub struct CollectionDto {
    pub id: String,
    pub is_album: bool,
    pub title: String,
    pub subtitle: String,
    pub artists: Vec<Link>,
    pub description: Option<String>,
    pub thumbs: Vec<Thumb>,
    pub count: Option<u64>,
    pub tracks: Vec<Track>,
    /// The account's own playlist: its songs and details can be changed.
    pub owned: bool,
    /// Its songs can be moved: it's not in one of YouTube Music's automatic orders.
    pub movable: bool,
    /// Each song's entry in an own playlist, which removing and moving it take.
    pub set_ids: Vec<Option<String>>,
}

impl From<Collection> for CollectionDto {
    fn from(c: Collection) -> Self {
        // Liked Music and saved episodes look like own playlists, but change only by likes.
        let owned = c.owned && !c.is_album && !matches!(c.id.as_str(), "LM" | "SE");
        Self {
            owned,
            movable: owned && (c.sorts.is_empty() || c.sorts.iter().any(|s| s.on && s.manual)),
            set_ids: if owned { c.set_ids } else { Vec::new() },
            id: c.id,
            is_album: c.is_album,
            title: c.title,
            subtitle: c.subtitle,
            artists: c.artists,
            description: c.description,
            thumbs: c.thumbs,
            count: c.count,
            tracks: c.tracks,
        }
    }
}

#[derive(Serialize)]
pub struct ShelfDto {
    pub title: String,
    pub cards: Vec<Card>,
}

#[derive(Serialize)]
pub struct ArtistDto {
    pub id: String,
    pub name: String,
    pub banner: Vec<Thumb>,
    pub subscribers: Option<u64>,
    pub monthly_audience: Option<u64>,
    pub description: Option<String>,
    pub top: Vec<Track>,
    pub top_playlist: Option<String>,
    /// Albums, singles: the first page of each shelf.
    pub releases: Vec<ShelfDto>,
    pub videos: Vec<Card>,
    pub playlists: Vec<Card>,
    pub similar: Vec<Card>,
}

impl From<ArtistPage> for ArtistDto {
    fn from(a: ArtistPage) -> Self {
        Self {
            id: a.id,
            name: a.name,
            banner: a.banner,
            subscribers: a.subscribers,
            monthly_audience: a.monthly_audience,
            description: a.description,
            top: a.top,
            top_playlist: a.top_playlist,
            releases: a.releases.into_iter().map(|s| ShelfDto { title: s.title, cards: s.cards }).collect(),
            videos: a.videos,
            playlists: a.playlists,
            similar: a.similar,
        }
    }
}

/// A resolved song's stream, without its URL.
#[derive(Serialize)]
pub struct Resolved {
    pub mime: &'static str,
    pub size: u64,
    pub duration_ms: u64,
    pub loudness_db: Option<f32>,
    pub source: &'static str,
    /// Average bitrate, from size and length: how much mobile data a minute costs.
    pub kbps: u64,
}
