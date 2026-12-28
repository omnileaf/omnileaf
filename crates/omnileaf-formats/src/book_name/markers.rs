use super::{
    number::{Found, Number, NumberRange},
    scan::{byte_before, skip_byte, skip_spaces},
};

const DOT: u8 = b'.';
const SEPARATORS: [char; 13] = [
    ':', '\u{FF1A}', '-', '\u{2010}', '\u{2013}', '\u{2014}', '.', ',', '\u{3001}', '\u{30FB}',
    '\u{B7}', '|', '_',
];
const TRAILING_OFF: &str = "..";

#[derive(Debug, Clone, Copy)]
enum MarkerKind {
    Volume,
    Chapter,
}

#[derive(Debug, Clone, Copy)]
enum GapBeforeNumber {
    DotAndSpaces,
    SpacesOnlyAfterDot,
    Nothing,
}

struct MarkerWord {
    kind: MarkerKind,
    word: &'static str,
    gap: GapBeforeNumber,
}

impl MarkerWord {
    const fn volume(word: &'static str, gap: GapBeforeNumber) -> Self {
        Self {
            kind: MarkerKind::Volume,
            word,
            gap,
        }
    }

    const fn chapter(word: &'static str, gap: GapBeforeNumber) -> Self {
        Self {
            kind: MarkerKind::Chapter,
            word,
            gap,
        }
    }

    fn read(&self, text: &str, at: usize) -> Option<Found<NumberRange>> {
        let first = self.number_after(text, at)?;
        Some(NumberRange::read_after(text, first, |last| {
            self.number_after(text, last)
                .or_else(|| marker_number(text, last))
        }))
    }

    fn number_after(&self, text: &str, at: usize) -> Option<Found<Number>> {
        marker_number(text, self.number_start(text, at)?)
    }

    fn number_start(&self, text: &str, at: usize) -> Option<usize> {
        let word_end = at + self.word.len();
        text.get(at..word_end)?
            .eq_ignore_ascii_case(self.word)
            .then(|| self.gap.number_start(text, word_end))
    }
}

const MARKER_WORDS: [MarkerWord; 10] = [
    MarkerWord::volume("volumes", GapBeforeNumber::DotAndSpaces),
    MarkerWord::volume("volume", GapBeforeNumber::DotAndSpaces),
    MarkerWord::volume("vols", GapBeforeNumber::DotAndSpaces),
    MarkerWord::volume("vol", GapBeforeNumber::DotAndSpaces),
    MarkerWord::volume("v", GapBeforeNumber::SpacesOnlyAfterDot),
    MarkerWord::chapter("chapters", GapBeforeNumber::DotAndSpaces),
    MarkerWord::chapter("chapter", GapBeforeNumber::DotAndSpaces),
    MarkerWord::chapter("chs", GapBeforeNumber::DotAndSpaces),
    MarkerWord::chapter("ch", GapBeforeNumber::DotAndSpaces),
    MarkerWord::chapter("c", GapBeforeNumber::Nothing),
];

#[derive(Debug, Default)]
pub(super) struct Markers {
    pub(super) volume: Option<Found<NumberRange>>,
    pub(super) chapter: Option<Found<NumberRange>>,
}

impl Markers {
    pub(super) fn read(text: &str) -> Self {
        let mut markers = Self::default();
        let mut at = 0;
        while at < text.len() && !markers.has_both() {
            match marker_at(text, at) {
                Some((kind, found)) => {
                    markers.slot(kind).get_or_insert(found);
                    at = found.end;
                }
                None => at += 1,
            }
        }
        markers
    }

    const fn has_both(&self) -> bool {
        self.volume.is_some() && self.chapter.is_some()
    }

    const fn slot(&mut self, kind: MarkerKind) -> &mut Option<Found<NumberRange>> {
        match kind {
            MarkerKind::Volume => &mut self.volume,
            MarkerKind::Chapter => &mut self.chapter,
        }
    }
}

pub(super) fn read_only_volume_markers(text: &str) -> Option<NumberRange> {
    let mut first_volume = None;
    let mut at = 0;
    while let Some(character) = text.get(at..).and_then(|rest| rest.chars().next()) {
        if !character.is_alphanumeric() {
            at += character.len_utf8();
            continue;
        }
        let Some((MarkerKind::Volume, found)) = marker_at(text, at) else {
            return None;
        };
        first_volume.get_or_insert(found.value);
        at = found.end;
    }
    first_volume
}

/// What a title says after the volume and chapter markers it starts with, reading past each only while it gives the book's own number.
#[must_use]
pub fn title_past_own_numbers(
    title: &str,
    volume: Option<NumberRange>,
    chapter: Option<NumberRange>,
) -> &str {
    let mut rest = title.trim();
    while let Some((kind, found)) = marker_at(rest, 0) {
        let own = match kind {
            MarkerKind::Volume => volume,
            MarkerKind::Chapter => chapter,
        };
        let Some(after) = rest.get(found.end..).and_then(past_separator) else {
            break;
        };
        if own != Some(found.value) {
            break;
        }
        rest = after;
    }
    rest
}

fn past_separator(after: &str) -> Option<&str> {
    let is_apart = after
        .chars()
        .next()
        .is_none_or(|next| next.is_whitespace() || SEPARATORS.contains(&next));
    if !is_apart {
        return None;
    }
    let mut title = after.trim_start();
    while let Some(past) = title.strip_prefix(SEPARATORS)
        && !title.starts_with(TRAILING_OFF)
    {
        title = past.trim_start();
    }
    Some(title)
}

fn marker_at(text: &str, at: usize) -> Option<(MarkerKind, Found<NumberRange>)> {
    if byte_before(text, at).is_some_and(|byte| byte.is_ascii_alphabetic()) {
        return None;
    }
    MARKER_WORDS
        .iter()
        .find_map(|marker| Some((marker.kind, marker.read(text, at)?)))
}

impl GapBeforeNumber {
    fn number_start(self, text: &str, word_end: usize) -> usize {
        let after_dot = skip_byte(text, word_end, DOT);
        match self {
            Self::DotAndSpaces => skip_spaces(text, after_dot),
            Self::SpacesOnlyAfterDot if after_dot > word_end => skip_spaces(text, after_dot),
            Self::SpacesOnlyAfterDot | Self::Nothing => word_end,
        }
    }
}

fn marker_number(text: &str, at: usize) -> Option<Found<Number>> {
    Number::read(text, at).filter(|number| runs_into_no_letter(text, number.end))
}

fn runs_into_no_letter(text: &str, mut at: usize) -> bool {
    while starts_with_letter(text, at) {
        match number_of_marker_at(text, at) {
            Some(number) => at = number.end,
            None => return false,
        }
    }
    true
}

fn number_of_marker_at(text: &str, at: usize) -> Option<Found<Number>> {
    MARKER_WORDS
        .iter()
        .find_map(|marker| Number::read(text, marker.number_start(text, at)?))
}

fn starts_with_letter(text: &str, at: usize) -> bool {
    text.as_bytes().get(at).is_some_and(u8::is_ascii_alphabetic)
}
