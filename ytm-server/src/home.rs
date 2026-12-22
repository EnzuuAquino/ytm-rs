//! Home (Block 10): YouTube Music's own rows for the account, or its general ones signed out.

use axum::Json;
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use ytm_core::locale::Locale;
use ytm_core::model::{Chip, Shelf};
use ytm_core::ytm;

use crate::{Error, Shared, account, no_store};

/// The rows' titles are YouTube Music's, so they're asked for in the app's language. The
/// rest of the server keeps the default: its answers are the ones tested so far.
const HOME_LOCALE: Locale = Locale { hl: "es-419", gl: "AR" };

#[derive(Deserialize)]
pub struct HomeQuery {
    /// A chip's own parameters; none is the plain Home.
    params: Option<String>,
    /// The token of the next rows.
    more: Option<String>,
}

#[derive(Serialize)]
pub struct Home {
    chips: Vec<ChipDto>,
    shelves: Vec<Shelf>,
    more: Option<String>,
}

#[derive(Serialize)]
struct ChipDto {
    title: String,
    params: Option<String>,
    selected: bool,
}

impl From<Chip> for ChipDto {
    fn from(c: Chip) -> Self {
        Self { title: c.title, params: c.params, selected: c.selected }
    }
}

/// `GET /api/home?params=…` or `?more=…`.
pub async fn get(State(app): State<Shared>, Query(q): Query<HomeQuery>) -> Result<impl IntoResponse, Error> {
    if [&q.params, &q.more].into_iter().flatten().any(|s| s.is_empty() || s.len() > 8192) {
        return Err(Error::bad("not a valid page"));
    }
    let auth = app.api.account().is_some();
    let page = match &q.more {
        Some(token) => ytm::home_more_in(&app.api, token, auth, HOME_LOCALE).await,
        None => ytm::home_in(&app.api, q.params.as_deref(), auth, HOME_LOCALE).await,
    };
    // A session Google has revoked still gets an answer, just the signed-out one.
    account::after_failure(&app);
    let page = page.map_err(Error::upstream)?;
    Ok((no_store(), Json(Home { chips: page.chips.into_iter().map(Into::into).collect(), shelves: page.shelves, more: page.continuation })))
}
