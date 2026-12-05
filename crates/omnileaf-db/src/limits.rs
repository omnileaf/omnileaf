use std::ops::RangeInclusive;

pub const MAX_NAME_BYTES: usize = 4 * 1024;
pub const MAX_SUMMARY_BYTES: usize = 256 * 1024;
pub const MAX_LISTED_NAMES: usize = 1024;
pub const MAX_HIDDEN_FILE_TYPES: usize = 1024;
pub const MAX_FILE_TYPE_BYTES: usize = 255;

pub const FEWEST_PHONE_COVERS_PER_ROW: u8 = 2;
pub const MOST_PHONE_COVERS_PER_ROW: u8 = 5;
pub const FEWEST_TABLET_COVERS_PER_ROW: u8 = 3;
pub const MOST_TABLET_COVERS_PER_ROW: u8 = 8;
pub const FEWEST_DESKTOP_COVERS_PER_ROW: u8 = 4;
pub const MOST_DESKTOP_COVERS_PER_ROW: u8 = 12;

pub const PHONE_COVERS_PER_ROW: RangeInclusive<u8> =
    FEWEST_PHONE_COVERS_PER_ROW..=MOST_PHONE_COVERS_PER_ROW;
pub const TABLET_COVERS_PER_ROW: RangeInclusive<u8> =
    FEWEST_TABLET_COVERS_PER_ROW..=MOST_TABLET_COVERS_PER_ROW;
pub const DESKTOP_COVERS_PER_ROW: RangeInclusive<u8> =
    FEWEST_DESKTOP_COVERS_PER_ROW..=MOST_DESKTOP_COVERS_PER_ROW;

#[must_use]
pub fn is_clean_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_NAME_BYTES
        && name == name.trim()
        && !name
            .chars()
            .any(|character| character.is_control() || is_bidi_control(character))
}

#[must_use]
pub fn is_file_type(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MAX_FILE_TYPE_BYTES
        && text
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

const fn is_bidi_control(character: char) -> bool {
    matches!(character, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_clean_name_is_trimmed_bounded_and_free_of_control_characters() {
        for name in ["Sample Series 01", "読みかけ", "Évasion", "a"] {
            assert!(is_clean_name(name), "{name:?}");
        }
        let too_long = "a".repeat(MAX_NAME_BYTES + 1);
        for name in [
            "",
            " padded",
            "padded ",
            "line\nbreak",
            "nul\0byte",
            "bell\u{7}",
            "over\u{202E}ride",
            "isolate\u{2067}",
            too_long.as_str(),
        ] {
            assert!(!is_clean_name(name), "{name:?}");
        }
    }

    #[test]
    fn a_file_type_is_lowercase_letters_and_digits() {
        assert!(is_file_type("cbr"));
        assert!(is_file_type("7z"));
        for text in ["", "CBR", "c.br", "c br", "ü", &"a".repeat(256)] {
            assert!(!is_file_type(text), "{text:?}");
        }
    }
}
