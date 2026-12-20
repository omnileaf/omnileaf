use std::collections::BTreeSet;

use crate::store::series_edit::SeriesEdits;

use super::{
    codes,
    limits::{MOST_FILE_TYPE_BYTES, MOST_LISTED_NAMES, MOST_NAME_BYTES, MOST_SUMMARY_BYTES},
};

/// Line feed, carriage return and tab, which a name holds as a space.
const fn is_spaced(character: char) -> bool {
    matches!(character, '\n' | '\r' | '\t')
}

/// Every C0 and C1 control and the bidi embeddings, overrides and isolates, which a name never holds.
const fn is_dropped(character: char) -> bool {
    matches!(
        character,
        '\u{0}'..='\u{1F}' | '\u{7F}'..='\u{9F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
    )
}

/// The white space a name holds only as single spaces between words: Unicode's `White_Space` less the controls.
const fn is_space(character: char) -> bool {
    matches!(
        character,
        ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}'
    )
}

/// Cleans text the way format 2 requires its names to be already: line breaks and tabs become spaces, controls go, white space is trimmed and joined.
pub(in crate::store::portable_backup) fn cleaned(text: &str) -> String {
    let mut cleaned = String::with_capacity(text.len());
    let mut is_space_due = false;
    for character in text.chars() {
        let character = if is_spaced(character) { ' ' } else { character };
        if is_dropped(character) {
            continue;
        }
        if is_space(character) {
            is_space_due = !cleaned.is_empty();
            continue;
        }
        if is_space_due {
            cleaned.push(' ');
            is_space_due = false;
        }
        cleaned.push(character);
    }
    cleaned
}

/// Cleans text as `cleaned` does and cuts it to `most` bytes at a character boundary, the way the writer fits text to its limit.
pub(in crate::store::portable_backup) fn cleaned_within(text: &str, most: usize) -> String {
    let mut cleaned = cleaned(text);
    let mut end = cleaned.len().min(most);
    while !cleaned.is_char_boundary(end) {
        end -= 1;
    }
    cleaned.truncate(end);
    cleaned.trim_end_matches(' ').to_owned()
}

/// A name as format 2 holds it: cleaned, not empty and within its limit.
pub(in crate::store::portable_backup) fn is_clean_name(name: &str) -> bool {
    !name.is_empty() && is_clean_text(name, MOST_NAME_BYTES)
}

/// Text as format 2 holds it: cleaned the way names are, and within `most` bytes.
pub(in crate::store::portable_backup) fn is_clean_text(text: &str, most: usize) -> bool {
    text.len() <= most && cleaned(text) == text
}

pub(in crate::store::portable_backup) fn is_file_type(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MOST_FILE_TYPE_BYTES
        && text
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

/// A series edit as format 2 holds it: something edited, every name clean, no name or role twice, every field within its limit.
pub(in crate::store::portable_backup) fn is_valid_edit(edits: &SeriesEdits) -> bool {
    let is_edited = edits.title.is_some()
        || edits.summary.is_some()
        || edits.people.is_some()
        || edits.tags.is_some()
        || edits.is_adult;
    let people_fit = edits.people.as_ref().is_none_or(|people| {
        let mut names = BTreeSet::new();
        people.len() <= MOST_LISTED_NAMES
            && people.iter().all(|person| {
                let mut roles = BTreeSet::new();
                is_clean_name(&person.name)
                    && names.insert(person.name.as_str())
                    && person
                        .roles
                        .iter()
                        .all(|&role| roles.insert(codes::role::byte(role)))
            })
    });
    let tags_fit = edits.tags.as_ref().is_none_or(|tags| {
        let mut names = BTreeSet::new();
        tags.len() <= MOST_LISTED_NAMES
            && tags
                .iter()
                .all(|tag| is_clean_name(tag) && names.insert(tag.as_str()))
    });
    is_edited
        && edits.title.as_deref().is_none_or(is_clean_name)
        && edits
            .summary
            .as_ref()
            .is_none_or(|summary| summary.len() <= MOST_SUMMARY_BYTES)
        && people_fit
        && tags_fit
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{catalog::PersonRole, store::series_edit::EditedPerson};

    #[test]
    fn cleans_names_as_format_two_was_frozen_with() {
        for (text, expected) in [
            ("Sample Series 01", "Sample Series 01"),
            ("  padded  ", "padded"),
            ("line\nbreak\r\ttab", "line break tab"),
            ("many   \u{3000}\u{A0} spaces", "many spaces"),
            ("\u{0}nul\u{1F}unit\u{7F}del", "nulunitdel"),
            ("next\u{85}line", "nextline"),
            ("c1\u{80}\u{9F}end", "c1end"),
            ("vertical\u{B}form\u{C}feed", "verticalformfeed"),
            (
                "over\u{202A}\u{202B}\u{202C}\u{202D}\u{202E}ride",
                "override",
            ),
            ("iso\u{2066}\u{2067}\u{2068}\u{2069}late", "isolate"),
            (
                "keeps\u{200B}zero\u{200D}width",
                "keeps\u{200B}zero\u{200D}width",
            ),
            ("keeps\u{200E}marks\u{200F}", "keeps\u{200E}marks\u{200F}"),
            ("ogham\u{1680}space", "ogham space"),
            (
                "en\u{2000}em\u{2003}thin\u{2009}hair\u{200A}x",
                "en em thin hair x",
            ),
            ("line\u{2028}para\u{2029}sep", "line para sep"),
            ("narrow\u{202F}math\u{205F}x", "narrow math x"),
            ("読みかけ Évasion", "読みかけ Évasion"),
            ("\u{7}", ""),
        ] {
            assert_eq!(cleaned(text), expected, "{text:?}");
        }
    }

    #[test]
    fn knows_exactly_which_characters_are_controls_and_which_are_spaces() {
        let dropped: Vec<u32> = (0..=0x10_FFFF)
            .filter_map(char::from_u32)
            .filter(|&character| is_dropped(character) && !is_spaced(character))
            .map(u32::from)
            .collect();
        let expected: Vec<u32> = (0..=0x1F)
            .filter(|&code| ![0x9, 0xA, 0xD].contains(&code))
            .chain(0x7F..=0x9F)
            .chain(0x202A..=0x202E)
            .chain(0x2066..=0x2069)
            .collect();
        assert_eq!(dropped, expected);
        let spaces: Vec<u32> = (0..=0x10_FFFF)
            .filter_map(char::from_u32)
            .filter(|&character| is_space(character) || is_spaced(character))
            .map(u32::from)
            .collect();
        assert_eq!(
            spaces,
            [
                0x9, 0xA, 0xD, 0x20, 0xA0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005,
                0x2006, 0x2007, 0x2008, 0x2009, 0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000,
            ]
        );
    }

    fn person(name: &str, roles: &[PersonRole]) -> EditedPerson {
        EditedPerson {
            name: name.into(),
            roles: roles.to_vec(),
        }
    }

    #[test]
    fn accepts_only_series_edits_written_as_format_two_holds_them() {
        let valid = SeriesEdits {
            title: Some("Sample Title".into()),
            summary: Some(" A summary keeps\nits own spacing. ".into()),
            people: Some(vec![
                person("Sample Writer", &[PersonRole::Writer, PersonRole::Inker]),
                person("Sample Artist", &[]),
            ]),
            tags: Some(vec!["Sample Genre".into(), "sample genre".into()]),
            is_adult: false,
        };
        assert!(is_valid_edit(&valid));
        assert!(is_valid_edit(&SeriesEdits {
            is_adult: true,
            ..SeriesEdits::default()
        }));
        assert!(is_valid_edit(&SeriesEdits {
            people: Some(Vec::new()),
            ..SeriesEdits::default()
        }));
        for (case, edits) in [
            ("nothing edited", SeriesEdits::default()),
            (
                "an empty title",
                SeriesEdits {
                    title: Some(String::new()),
                    ..valid.clone()
                },
            ),
            (
                "a padded title",
                SeriesEdits {
                    title: Some(" Sample".into()),
                    ..valid.clone()
                },
            ),
            (
                "a person named twice",
                SeriesEdits {
                    people: Some(vec![person("Sample", &[]), person("Sample", &[])]),
                    ..valid.clone()
                },
            ),
            (
                "a role given twice",
                SeriesEdits {
                    people: Some(vec![person(
                        "Sample",
                        &[PersonRole::Writer, PersonRole::Writer],
                    )]),
                    ..valid.clone()
                },
            ),
            (
                "an empty person",
                SeriesEdits {
                    people: Some(vec![person("", &[])]),
                    ..valid.clone()
                },
            ),
            (
                "a tag twice",
                SeriesEdits {
                    tags: Some(vec!["Sample".into(), "Sample".into()]),
                    ..valid.clone()
                },
            ),
            (
                "a tag with a line break",
                SeriesEdits {
                    tags: Some(vec!["Sam\nple".into()]),
                    ..valid.clone()
                },
            ),
            (
                "a summary past its limit",
                SeriesEdits {
                    summary: Some("a".repeat(MOST_SUMMARY_BYTES + 1)),
                    ..valid.clone()
                },
            ),
        ] {
            assert!(!is_valid_edit(&edits), "{case}");
        }
    }
}
