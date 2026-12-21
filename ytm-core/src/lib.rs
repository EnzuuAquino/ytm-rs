//! ytm-rs's core: YouTube Music's InnerTube API and its parsing, the data types it
//! gives, links, languages and the app's own text, the stream challenge solver, the
//! sign-in vault and the proxy. Nothing here draws: the app (egui) is built on top.

#[macro_use]
pub mod i18n;
pub mod clock;
pub mod innertube;
pub mod jsc;
pub mod link;
pub mod locale;
pub mod lyrics;
pub mod lyrics_cache;
pub mod model;
pub mod pages;
pub mod proxy;
pub mod vault;
pub mod webmusic;
pub mod ytm;
pub mod ytmapi;

pub use clock::{unix_ms, unix_secs};
