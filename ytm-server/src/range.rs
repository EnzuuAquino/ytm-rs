//! The `Range` header of a request for a song's audio, and the `Content-Range` of the
//! answer (RFC 9110 §14). Only single byte ranges are served: an audio element asks for
//! one at a time.

/// What a request asks for out of a file of known size.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Wanted {
    /// No range (or one that is ignored): the whole file, 200.
    Whole,
    /// Bytes `start..=end`, both within the file: 206.
    Part { start: u64, end: u64 },
    /// A range the file can't satisfy, or one that can't be read: 416.
    Unsatisfiable,
}

/// `header`: the request's `Range` value, if it has one. As RFC 9110 allows, a unit
/// other than bytes and a request for several ranges are ignored (the whole file is
/// sent); a byte range that doesn't parse, or starts past the end, is unsatisfiable.
pub fn parse(header: Option<&str>, size: u64) -> Wanted {
    let Some(h) = header else { return Wanted::Whole };
    let h = h.trim();
    let Some(spec) = h.strip_prefix("bytes=").or_else(|| h.strip_prefix("Bytes=")) else {
        return Wanted::Whole;
    };
    if spec.contains(',') {
        return Wanted::Whole;
    }
    let Some((a, b)) = spec.trim().split_once('-') else { return Wanted::Unsatisfiable };
    let (a, b) = (a.trim(), b.trim());
    let num = |s: &str| if !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit()) { s.parse::<u64>().ok() } else { None };
    if size == 0 {
        return Wanted::Unsatisfiable;
    }
    match (a.is_empty(), b.is_empty()) {
        // "-n": the last n bytes (the whole file when it's shorter).
        (true, false) => match num(b) {
            Some(0) | None => Wanted::Unsatisfiable,
            Some(n) => Wanted::Part { start: size.saturating_sub(n), end: size - 1 },
        },
        // "a-": from a to the end.
        (false, true) => match num(a) {
            Some(start) if start < size => Wanted::Part { start, end: size - 1 },
            _ => Wanted::Unsatisfiable,
        },
        // "a-b": an end past the file's is cut to it.
        (false, false) => match (num(a), num(b)) {
            (Some(start), Some(end)) if start <= end && start < size => Wanted::Part { start, end: end.min(size - 1) },
            _ => Wanted::Unsatisfiable,
        },
        (true, true) => Wanted::Unsatisfiable,
    }
}

/// `Content-Range` of a 206.
pub fn content_range(start: u64, end: u64, size: u64) -> String {
    format!("bytes {start}-{end}/{size}")
}

/// `Content-Range` of a 416.
pub fn unsatisfied(size: u64) -> String {
    format!("bytes */{size}")
}

/// `start..=end` cut into pieces of at most `chunk` bytes, each fetched on its own.
pub fn chunks(start: u64, end: u64, chunk: u64) -> Vec<(u64, u64)> {
    assert!(chunk > 0);
    let mut out = Vec::new();
    let mut a = start;
    while a <= end {
        let b = end.min(a.saturating_add(chunk - 1));
        out.push((a, b));
        if b == u64::MAX {
            break;
        }
        a = b + 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: u64 = 1000;

    #[test]
    fn no_header_is_the_whole_file() {
        assert_eq!(parse(None, SIZE), Wanted::Whole);
    }

    #[test]
    fn closed_ranges() {
        assert_eq!(parse(Some("bytes=0-1023"), 4096), Wanted::Part { start: 0, end: 1023 });
        assert_eq!(parse(Some("bytes=0-0"), SIZE), Wanted::Part { start: 0, end: 0 });
        assert_eq!(parse(Some("bytes=500-599"), SIZE), Wanted::Part { start: 500, end: 599 });
        assert_eq!(parse(Some("bytes=999-999"), SIZE), Wanted::Part { start: 999, end: 999 });
        assert_eq!(parse(Some(" bytes= 10 - 20 "), SIZE), Wanted::Part { start: 10, end: 20 });
    }

    #[test]
    fn an_end_past_the_file_is_cut() {
        assert_eq!(parse(Some("bytes=900-5000"), SIZE), Wanted::Part { start: 900, end: 999 });
        assert_eq!(parse(Some("bytes=0-18446744073709551615"), SIZE), Wanted::Part { start: 0, end: 999 });
    }

    #[test]
    fn open_ranges() {
        assert_eq!(parse(Some("bytes=0-"), SIZE), Wanted::Part { start: 0, end: 999 });
        assert_eq!(parse(Some("bytes=250-"), SIZE), Wanted::Part { start: 250, end: 999 });
        assert_eq!(parse(Some("bytes=999-"), SIZE), Wanted::Part { start: 999, end: 999 });
    }

    #[test]
    fn suffix_ranges() {
        assert_eq!(parse(Some("bytes=-100"), SIZE), Wanted::Part { start: 900, end: 999 });
        assert_eq!(parse(Some("bytes=-1"), SIZE), Wanted::Part { start: 999, end: 999 });
        // Longer than the file: all of it, still as a range.
        assert_eq!(parse(Some("bytes=-5000"), SIZE), Wanted::Part { start: 0, end: 999 });
        assert_eq!(parse(Some("bytes=-0"), SIZE), Wanted::Unsatisfiable);
    }

    #[test]
    fn unsatisfiable_ranges() {
        assert_eq!(parse(Some("bytes=1000-"), SIZE), Wanted::Unsatisfiable);
        assert_eq!(parse(Some("bytes=1000-2000"), SIZE), Wanted::Unsatisfiable);
        assert_eq!(parse(Some("bytes=20-10"), SIZE), Wanted::Unsatisfiable);
        assert_eq!(parse(Some("bytes=0-"), 0), Wanted::Unsatisfiable);
    }

    #[test]
    fn malformed_byte_ranges_are_unsatisfiable() {
        for h in ["bytes=", "bytes=-", "bytes=abc", "bytes=a-b", "bytes=1-x", "bytes=+1-2", "bytes=1.5-2", "bytes=99999999999999999999-"] {
            assert_eq!(parse(Some(h), SIZE), Wanted::Unsatisfiable, "{h}");
        }
    }

    #[test]
    fn ignored_ranges() {
        // Other units, and several ranges at once, get the whole file.
        assert_eq!(parse(Some("items=0-5"), SIZE), Wanted::Whole);
        assert_eq!(parse(Some("garbage"), SIZE), Wanted::Whole);
        assert_eq!(parse(Some("bytes=0-1,5-9"), SIZE), Wanted::Whole);
    }

    #[test]
    fn formats_content_range() {
        assert_eq!(content_range(0, 1023, 4096), "bytes 0-1023/4096");
        assert_eq!(content_range(999, 999, 1000), "bytes 999-999/1000");
        assert_eq!(unsatisfied(1000), "bytes */1000");
    }

    #[test]
    fn cuts_into_chunks() {
        assert_eq!(chunks(0, 9, 4), vec![(0, 3), (4, 7), (8, 9)]);
        assert_eq!(chunks(5, 5, 4), vec![(5, 5)]);
        assert_eq!(chunks(0, 7, 4), vec![(0, 3), (4, 7)]);
        assert_eq!(chunks(10, 10_000, 100_000), vec![(10, 10_000)]);
        assert_eq!(chunks(u64::MAX - 1, u64::MAX, 4), vec![(u64::MAX - 1, u64::MAX)]);
    }
}
