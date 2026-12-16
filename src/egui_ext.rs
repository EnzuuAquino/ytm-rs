//! What the app adds to ytm-core's types for egui: those types draw nothing themselves.

use crate::link::{Link, parse};
use crate::model::Thumb;

/// The first link pasted among `events`.
pub fn pasted(events: &[egui::Event]) -> Option<Link> {
    events.iter().find_map(|e| if let egui::Event::Paste(text) = e { parse(text) } else { None })
}

pub trait ThumbExt {
    /// UV rect that shows a centred square of this image, trimming the letterboxing of
    /// 4:3 video thumbnails and the sides of 16:9 ones.
    fn square_uv(&self) -> egui::Rect;
}

impl ThumbExt for Thumb {
    fn square_uv(&self) -> egui::Rect {
        use egui::{pos2, Rect};
        let ratio = if self.height > 0 { self.width as f32 / self.height as f32 } else { 1.0 };
        if ratio > 1.6 {
            let w = 1.0 / ratio;
            Rect::from_min_max(pos2(0.5 - w / 2.0, 0.0), pos2(0.5 + w / 2.0, 1.0))
        } else if ratio > 1.2 {
            // 16:9 picture inside a 4:3 frame: content is the middle 75% vertically.
            let w = 0.75 / ratio;
            Rect::from_min_max(pos2(0.5 - w / 2.0, 0.125), pos2(0.5 + w / 2.0, 0.875))
        } else {
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0))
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
    fn a_link_among_what_was_pasted() {
        let paste = |t: &str| egui::Event::Paste(t.into());
        assert_eq!(pasted(&[paste("some words"), egui::Event::Copy, paste("see youtu.be/lYBUbBu4W08")]), song_link("lYBUbBu4W08", None));
        assert_eq!(pasted(&[paste("some words"), egui::Event::Text("youtu.be/lYBUbBu4W08".into())]), None);
        assert_eq!(parse("listen to this: https://youtu.be/lYBUbBu4W08!"), song_link("lYBUbBu4W08", None));
    }
}
