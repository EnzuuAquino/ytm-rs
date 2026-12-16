//! Links to YouTube Music and YouTube, pasted into the app.

use crate::model::Target;

#[derive(Clone, Debug, PartialEq)]
pub enum Link {
    /// A song or video, perhaps as one of a playlist's; `start`: the seconds in it starts at.
    Song { id: String, list: Option<String>, start: Option<u32> },
    Page(Target),
    /// Only YouTube Music knows what this address stands for (`ytm::resolve`).
    Resolve(String),
    /// A jam's code.
    Jam(String),
}

/// The first link in `text`.
pub fn parse(text: &str) -> Option<Link> {
    text.split_whitespace().find_map(parse_one)
}

fn parse_one(word: &str) -> Option<Link> {
    let word = word.trim_matches(['<', '>', '(', ')', '"', '\'', ',', '.', '!', ';']);
    if let Some(code) = jam::parse(word) {
        return Some(Link::Jam(code));
    }
    let rest = match word.split_once("://") {
        Some((scheme, rest)) => (scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http")).then_some(rest)?,
        None => word,
    };
    let rest = rest.split('#').next()?;
    let (address, query) = rest.split_once('?').unwrap_or((rest, ""));
    let (host, path) = address.split_once('/')?;
    let host = host.to_ascii_lowercase();
    let host = host.strip_prefix("www.").or(host.strip_prefix("m.")).unwrap_or(&host);
    let mut path = path.split('/');
    let (first, second) = (path.next()?, path.next().unwrap_or(""));
    let param = |name: &str| query.split('&').find_map(|p| p.strip_prefix(name)?.strip_prefix('='));
    let list = param("list").filter(|id| is_id(id));
    let start = param("t").and_then(seconds);
    match (host, first) {
        ("youtu.be", id) => song(id, list, start),
        ("youtube.com" | "music.youtube.com", "watch") if param("v").is_some() => song(param("v")?, list, start),
        ("youtube.com" | "music.youtube.com", "watch" | "playlist") => list.map(playlist),
        ("youtube.com" | "music.youtube.com", "shorts" | "live" | "embed") => song(second, None, start),
        ("youtube.com" | "music.youtube.com", "browse" | "channel") => page(second).map(Link::Page),
        ("youtube.com" | "music.youtube.com", handle) if handle.len() > 1 && handle.starts_with('@') => Some(Link::Resolve(format!("https://music.youtube.com/{handle}"))),
        _ => None,
    }
}

/// The page of a browse id.
pub fn page(id: &str) -> Option<Target> {
    if !is_id(id) {
        return None;
    }
    let owned = id.to_owned();
    match id {
        _ if id.starts_with("MPRE") => Some(Target::Album(owned)),
        _ if id.starts_with("UC") => Some(Target::Artist(owned)),
        _ if id.starts_with("MPSP") => Some(Target::Playlist(owned)),
        _ => id.strip_prefix("VL").map(|list| Target::Playlist(list.to_owned())),
    }
}

/// What a playlist's id is a link to.
pub fn playlist(id: &str) -> Link {
    // An album's own list.
    if id.starts_with("OLAK5uy_") {
        return Link::Resolve(format!("https://music.youtube.com/playlist?list={id}"));
    }
    Link::Page(Target::Playlist(id.strip_prefix("VL").unwrap_or(id).to_owned()))
}

/// A link's start time, as YouTube writes it: `90`, `90s`, `1m30s`, `1h2m3s`.
fn seconds(t: &str) -> Option<u32> {
    let (mut rest, mut total) = (t, 0u32);
    for (unit, scale) in [('h', 3600), ('m', 60), ('s', 1)] {
        if let Some((n, after)) = rest.split_once(unit) {
            total = total.checked_add(n.parse::<u32>().ok()?.checked_mul(scale)?)?;
            rest = after;
        }
    }
    if !rest.is_empty() {
        total = total.checked_add(rest.parse().ok()?)?;
    }
    (total > 0).then_some(total)
}

fn song(id: &str, list: Option<&str>, start: Option<u32>) -> Option<Link> {
    // Radios and mixes (other RD lists) and Liked Music are whoever's copied the link.
    let list = list.filter(|l| ["PL", "OLAK5uy_", "RDCLAK5uy_"].iter().any(|kind| l.starts_with(kind)));
    (id.len() == 11 && is_id(id)).then(|| Link::Song { id: id.to_owned(), list: list.map(str::to_owned), start })
}

fn is_id(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Jam links and room codes: what the app is launched with or handed
/// (`ytm-rs://jam/CODE`, the https share link), and the codes themselves.
pub mod jam {
    /// Room codes: no 0/O, 1/I/L, so they survive being read out loud.
    pub const ALPHABET: &str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    pub const CODE_LEN: usize = 6;

    /// `code` cleaned up (case, spaces, dashes) if it's a valid room code: the 6 characters
    /// themselves, or Morphe Music's 8-character form of them, `JM` in front (`JMAB-C234`).
    pub fn normalize_code(code: &str) -> Option<String> {
        let c: String = code.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_ascii_uppercase();
        let key = if c.len() == CODE_LEN + 2 { c.strip_prefix("JM")? } else { &c };
        (key.len() == CODE_LEN && key.chars().all(|ch| ALPHABET.contains(ch))).then(|| key.to_owned())
    }

    /// The room code in a launch argument, if it is a jam link:
    /// `ytm-rs://jam/CODE[/]` (any case) or the https share link with `?c=CODE`.
    pub fn parse(arg: &str) -> Option<String> {
        let arg = arg.trim().trim_matches('"');
        let (scheme, rest) = arg.split_once("://")?;
        let rest = rest.split('#').next().unwrap_or("");
        if scheme.eq_ignore_ascii_case("ytm-rs") {
            // `jam/CODE`, `jam/CODE/`, or `jam/?c=CODE`.
            let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
            let path = path.trim_end_matches('/');
            let (host, code) = path.split_once('/').unwrap_or((path, ""));
            if !host.eq_ignore_ascii_case("jam") {
                return None;
            }
            if !code.is_empty() {
                return normalize_code(code);
            }
            return query_param(query, "c").and_then(normalize_code);
        }
        if scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http") {
            let (path, query) = rest.split_once('?')?;
            let lower = path.to_ascii_lowercase();
            let path = lower.trim_end_matches('/').trim_end_matches("/index.html");
            if path != "grapedjuice.github.io/ytm-rs/jam" {
                return None;
            }
            return query_param(query, "c").and_then(normalize_code);
        }
        None
    }

    fn query_param<'a>(query: &'a str, name: &str) -> Option<&'a str> {
        query.split('&').find_map(|kv| {
            let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
            (k == name).then_some(v)
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn app_protocol() {
            assert_eq!(parse("ytm-rs://jam/ABC234").as_deref(), Some("ABC234"));
            assert_eq!(parse("ytm-rs://jam/JMAB-C234").as_deref(), Some("ABC234"));
            assert_eq!(parse("ytm-rs://jam/abc234/").as_deref(), Some("ABC234"));
            assert_eq!(parse("YTM-RS://JAM/aBc234").as_deref(), Some("ABC234"));
            assert_eq!(parse("\"ytm-rs://jam/ABC234\"").as_deref(), Some("ABC234"));
            assert_eq!(parse("ytm-rs://jam/?c=xyz789").as_deref(), Some("XYZ789"));
        }

        #[test]
        fn share_link() {
            assert_eq!(parse("https://grapedjuice.github.io/ytm-rs/jam/?c=ABC234").as_deref(), Some("ABC234"));
            assert_eq!(parse("https://grapedjuice.github.io/ytm-rs/jam?c=abc234").as_deref(), Some("ABC234"));
            assert_eq!(parse("https://grapedjuice.github.io/ytm-rs/jam/index.html?x=1&c=abc234#top").as_deref(), Some("ABC234"));
        }

        #[test]
        fn rejects() {
            for bad in [
                "",
                "%1",
                "ABC234",
                "ytm-rs://jam/",
                "ytm-rs://jam/ABC23",      // too short
                "ytm-rs://jam/ABC2345",    // too long
                "ytm-rs://jam/ABC0I1",     // 0, I, 1 are not in the alphabet
                "ytm-rs://jam/ABC234/xyz", // extra path
                "ytm-rs://room/ABC234",
                "https://example.com/ytm-rs/jam/?c=ABC234",
                "https://grapedjuice.github.io/ytm-rs/?c=ABC234",
                "https://grapedjuice.github.io/ytm-rs/jam/",
                "--login",
            ] {
                assert_eq!(parse(bad), None, "{bad}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song_link(id: &str, list: Option<&str>) -> Option<Link> {
        Some(Link::Song { id: id.into(), list: list.map(str::to_owned), start: None })
    }

    #[test]
    fn songs_and_videos() {
        for url in [
            "https://music.youtube.com/watch?v=lYBUbBu4W08",
            "https://music.youtube.com/watch?si=abc&v=lYBUbBu4W08&feature=share#x",
            "http://www.youtube.com/watch?v=lYBUbBu4W08&t=",
            "HTTPS://M.YouTube.com/watch?v=lYBUbBu4W08",
            "youtu.be/lYBUbBu4W08?si=abc",
            "https://www.youtube.com/shorts/lYBUbBu4W08",
            "https://youtube.com/live/lYBUbBu4W08?feature=share",
            "  <https://youtu.be/lYBUbBu4W08>\n",
            "listen to this: https://youtu.be/lYBUbBu4W08, it's good",
        ] {
            assert_eq!(parse(url), song_link("lYBUbBu4W08", None), "{url}");
        }
    }

    #[test]
    fn a_song_keeps_the_playlist_its_link_names_but_not_a_radio() {
        assert_eq!(parse("https://music.youtube.com/watch?v=lYBUbBu4W08&list=PLabc_-1"), song_link("lYBUbBu4W08", Some("PLabc_-1")));
        assert_eq!(parse("https://youtu.be/lYBUbBu4W08?list=OLAK5uy_abc"), song_link("lYBUbBu4W08", Some("OLAK5uy_abc")));
        for list in ["RDAMVMlYBUbBu4W08", "RDMM", "LM", "PL%2F..", ""] {
            assert_eq!(parse(&format!("https://music.youtube.com/watch?v=lYBUbBu4W08&list={list}")), song_link("lYBUbBu4W08", None), "{list}");
        }
    }

    #[test]
    fn a_song_starts_where_its_link_says() {
        let at = |url: &str| match parse(url) {
            Some(Link::Song { start, .. }) => start,
            other => panic!("{url}: {other:?}"),
        };
        assert_eq!(at("https://youtu.be/lYBUbBu4W08?t=90"), Some(90));
        assert_eq!(at("https://youtu.be/lYBUbBu4W08?si=abc&t=90s"), Some(90));
        assert_eq!(at("https://music.youtube.com/watch?v=lYBUbBu4W08&t=1m30s"), Some(90));
        assert_eq!(at("https://www.youtube.com/watch?v=lYBUbBu4W08&t=1h2m3s&list=PLabc"), Some(3723));
        assert_eq!(at("https://www.youtube.com/shorts/lYBUbBu4W08?t=5"), Some(5));
        for t in ["", "0", "0s", "abc", "1x", "1s1m", "m", "-5", "99999999999"] {
            assert_eq!(at(&format!("https://youtu.be/lYBUbBu4W08?t={t}")), None, "{t}");
        }
    }

    #[test]
    fn pages() {
        let page = |t| Some(Link::Page(t));
        assert_eq!(parse("https://music.youtube.com/playlist?list=PLabc&si=x"), page(Target::Playlist("PLabc".into())));
        assert_eq!(parse("https://music.youtube.com/playlist?list=VLPLabc"), page(Target::Playlist("PLabc".into())));
        assert_eq!(parse("https://www.youtube.com/watch?list=PLabc"), page(Target::Playlist("PLabc".into())));
        assert_eq!(parse("https://music.youtube.com/browse/VLPLabc"), page(Target::Playlist("PLabc".into())));
        assert_eq!(parse("https://music.youtube.com/browse/MPREb_abc"), page(Target::Album("MPREb_abc".into())));
        assert_eq!(parse("https://music.youtube.com/channel/UCabc"), page(Target::Artist("UCabc".into())));
    }

    #[test]
    fn addresses_to_resolve() {
        let resolve = |s: &str| Some(Link::Resolve(s.into()));
        assert_eq!(parse("https://www.youtube.com/@RickAstleyYT/videos"), resolve("https://music.youtube.com/@RickAstleyYT"));
        assert_eq!(parse("https://music.youtube.com/playlist?list=OLAK5uy_abc"), resolve("https://music.youtube.com/playlist?list=OLAK5uy_abc"));
    }

    #[test]
    fn jams() {
        assert_eq!(parse("ytm-rs://jam/ABC234"), Some(Link::Jam("ABC234".into())));
        assert_eq!(parse("https://grapedjuice.github.io/ytm-rs/jam/?c=abc234"), Some(Link::Jam("ABC234".into())));
    }

    #[test]
    fn anything_else_is_a_search() {
        for text in [
            "",
            "never gonna give you up",
            "youtube.com",
            "https://music.youtube.com/",
            "https://music.youtube.com/watch?v=tooshort",
            "https://music.youtube.com/watch?v=lYBUbBu4W0%2F",
            "https://music.youtube.com/browse/FEmusic_home",
            "https://music.youtube.com/channel/UC../x",
            "https://music.youtube.com/@",
            "https://youtube.com.evil.example/watch?v=lYBUbBu4W08",
            "https://evil.example/music.youtube.com/watch?v=lYBUbBu4W08",
            "https://user@evil.example/watch?v=lYBUbBu4W08",
            "ftp://music.youtube.com/watch?v=lYBUbBu4W08",
            "file:///music.youtube.com/watch?v=lYBUbBu4W08",
        ] {
            assert_eq!(parse(text), None, "{text}");
        }
    }
}
