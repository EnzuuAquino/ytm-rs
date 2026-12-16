//! The access token every `/api/` request carries: made on the first run, kept in the
//! data directory's `token.txt`.

use std::path::Path;

/// Shortest token taken from `token.txt`; a shorter one is replaced.
const MIN_LEN: usize = 32;

/// A fresh token: 64 hex characters from two v4 UUIDs (244 random bits).
pub fn generate() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

fn valid(t: &str) -> bool {
    t.len() >= MIN_LEN && t.bytes().all(|c| c.is_ascii_hexdigit())
}

/// The token in `dir/token.txt`, made and saved there when there's none (or it isn't one).
pub fn load_or_create(dir: &Path) -> anyhow::Result<String> {
    let file = dir.join("token.txt");
    if let Ok(s) = std::fs::read_to_string(&file) {
        let t = s.trim();
        if valid(t) {
            return Ok(t.to_owned());
        }
        log::warn!("{} doesn't hold a token; making a new one", file.display());
    }
    std::fs::create_dir_all(dir)?;
    let t = generate();
    std::fs::write(&file, &t)?;
    Ok(t)
}

/// Equal, in a time that doesn't depend on where they differ.
pub fn same(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    let diff = a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y));
    std::hint::black_box(diff) == 0
}

/// The token a request carries: `Authorization: Bearer <token>`, else `?token=<token>`.
pub fn presented<'a>(authorization: Option<&'a str>, query: Option<&'a str>) -> Option<String> {
    if let Some(t) = authorization.and_then(|h| {
        let (scheme, rest) = h.trim().split_once(' ')?;
        scheme.eq_ignore_ascii_case("bearer").then(|| rest.trim())
    }) {
        return Some(t.to_owned());
    }
    url::form_urlencoded::parse(query?.as_bytes()).find(|(k, _)| k == "token").map(|(_, v)| v.into_owned())
}

/// Whether a request with these headers may use the API.
pub fn allowed(token: &str, authorization: Option<&str>, query: Option<&str>) -> bool {
    presented(authorization, query).is_some_and(|t| same(&t, token))
}

#[cfg(test)]
mod tests {
    use super::*;

    const T: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn generated_tokens_are_long_hex_and_differ() {
        let (a, b) = (generate(), generate());
        assert_eq!(a.len(), 64);
        assert!(valid(&a));
        assert_ne!(a, b);
    }

    #[test]
    fn compares() {
        assert!(same(T, T));
        assert!(!same(T, &T.replace('0', "1")));
        assert!(!same(T, &T[..63]));
        assert!(!same(T, ""));
        assert!(same("", ""));
    }

    #[test]
    fn takes_a_bearer_header() {
        assert!(allowed(T, Some(&format!("Bearer {T}")), None));
        assert!(allowed(T, Some(&format!("bearer  {T} ")), None));
        assert!(!allowed(T, Some("Bearer nope"), None));
        assert!(!allowed(T, Some(&format!("Basic {T}")), None));
        assert!(!allowed(T, Some(T), None));
    }

    #[test]
    fn takes_a_query_token() {
        assert!(allowed(T, None, Some(&format!("token={T}"))));
        assert!(allowed(T, None, Some(&format!("q=a+b&token={T}&x=1"))));
        assert!(!allowed(T, None, Some("token=")));
        assert!(!allowed(T, None, Some("q=abc")));
        assert!(!allowed(T, None, Some(&format!("tok={T}"))));
    }

    #[test]
    fn nothing_presented_is_refused() {
        assert!(!allowed(T, None, None));
        assert!(!allowed(T, Some(""), Some("")));
    }

    #[test]
    fn header_wins_over_query() {
        // A wrong header isn't rescued by a right query token.
        assert!(!allowed(T, Some("Bearer wrong"), Some(&format!("token={T}"))));
    }

    #[test]
    fn keeps_or_replaces_the_saved_token() {
        let dir = std::env::temp_dir().join(format!("ytm-server-token-test-{}", uuid::Uuid::new_v4().simple()));
        let first = load_or_create(&dir).unwrap();
        assert!(valid(&first));
        assert_eq!(load_or_create(&dir).unwrap(), first);
        std::fs::write(dir.join("token.txt"), "short").unwrap();
        let second = load_or_create(&dir).unwrap();
        assert!(valid(&second));
        assert_ne!(second, first);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
