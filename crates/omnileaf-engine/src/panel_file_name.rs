use std::ops::RangeInclusive;

use omnileaf_db::catalog::book_to_read;
use unicode_segmentation::UnicodeSegmentation;

use crate::{
    BookKind, BookNumber, Library, LibraryError, NumberRange, PagePath, Veil, library::veil_of,
    library_book::kind_and_numbers,
};

/// The name of a panel that says nothing about the book it came from.
pub const PLAIN_PANEL_FILE_NAME: &str = "Omnileaf panel.png";

const EXTENSION: &str = ".png";
const MOST_CHARACTERS: usize = 100;
/// File systems count a name in bytes, 255 at most, and a picker may still add a number to a name that is taken.
const MOST_BYTES: usize = 240;

const REFUSED: &str = "\\/:*?\"<>|";
/// Marks that change the direction of the text after them, which can make a name read as another one.
const TURNS_TEXT_AROUND: [char; 9] = [
    '\u{202a}', '\u{202b}', '\u{202c}', '\u{202d}', '\u{202e}', '\u{2066}', '\u{2067}', '\u{2068}',
    '\u{2069}',
];
const DOT_AND_SPACE: [char; 2] = ['.', ' '];
/// Windows takes these for devices whatever follows the first dot, `COM` and `LPT` with a digit after them.
const WINDOWS_DEVICES: [&str; 6] = ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"];
const WINDOWS_PORTS: [&str; 2] = ["COM", "LPT"];
const PORT_DIGITS: &str = "0123456789¹²³";
/// The scripts that put no space between words: Thai to Tibetan, Burmese, Khmer, kana, bopomofo and Han.
const UNSPACED: [RangeInclusive<char>; 10] = [
    '\u{e00}'..='\u{fff}',
    '\u{1000}'..='\u{109f}',
    '\u{1780}'..='\u{17ff}',
    '\u{3005}'..='\u{3007}',
    '\u{3040}'..='\u{312f}',
    '\u{31a0}'..='\u{31ff}',
    '\u{3400}'..='\u{9fff}',
    '\u{f900}'..='\u{faff}',
    '\u{ff66}'..='\u{ff9f}',
    '\u{20000}'..='\u{3ffff}',
];
const DIGITS_IN_A_GROUP: usize = 3;
const THOUSANDTHS: u32 = 1_000;

/// What the app calls one page of a book.
#[derive(Clone, Copy, Debug)]
struct NamedPage<'names> {
    series: &'names str,
    book: &'names str,
    /// Counting from 1, as the reader shows it.
    number: u32,
}

impl NamedPage<'_> {
    fn file_name(self) -> String {
        let (series, book) = (kept_of(self.series), kept_of(self.book));
        if series.is_empty() && book.is_empty() {
            return PLAIN_PANEL_FILE_NAME.to_owned();
        }
        let series = if starts_with_name(&book, &series) {
            ""
        } else {
            series.as_str()
        };
        let ending = format!(" p{}{EXTENSION}", self.number);
        let room = Room {
            characters: MOST_CHARACTERS,
            bytes: MOST_BYTES,
        }
        .beside(&ending);
        let fitted = room.fit(series, &book);
        if fitted.is_empty() {
            return PLAIN_PANEL_FILE_NAME.to_owned();
        }
        let name = format!("{fitted}{ending}");
        if is_kept_by_windows(&name) {
            format!("_{}{ending}", room.beside("_").fit(series, &book))
        } else {
            name
        }
    }
}

#[derive(Clone, Copy)]
struct Room {
    characters: usize,
    bytes: usize,
}

impl Room {
    fn beside(self, text: &str) -> Self {
        Self {
            characters: self.characters.saturating_sub(text.chars().count()),
            bytes: self.bytes.saturating_sub(text.len()),
        }
    }

    /// Shortens the series before it shortens the book.
    fn fit(self, series: &str, book: &str) -> String {
        if book.is_empty() {
            return self.cut(series).to_owned();
        }
        let series = self.beside(book).beside(" ").cut(series);
        if series.is_empty() {
            self.cut(book).to_owned()
        } else {
            format!("{series} {book}")
        }
    }

    /// Cuts between characters as they are read, each of which can be several to a computer.
    fn cut(self, text: &str) -> &str {
        let end = text
            .grapheme_indices(true)
            .map(|(start, shown)| start + shown.len())
            .take_while(|&end| {
                end <= self.bytes
                    && text
                        .get(..end)
                        .is_some_and(|cut| cut.chars().count() <= self.characters)
            })
            .last()
            .unwrap_or_default();
        text.get(..end)
            .unwrap_or_default()
            .trim_end_matches(DOT_AND_SPACE)
    }
}

/// What every file system takes of a name, with one space where any others stood.
fn kept_of(name: &str) -> String {
    let taken: String = name
        .chars()
        .filter(|&sign| {
            sign.is_whitespace()
                || !(sign.is_control()
                    || REFUSED.contains(sign)
                    || TURNS_TEXT_AROUND.contains(&sign))
        })
        .collect();
    let spaced = taken.split_whitespace().collect::<Vec<_>>().join(" ");
    spaced.trim_matches(DOT_AND_SPACE).to_owned()
}

/// Whether the series' name stands whole at the start of the book's, not as part of a longer word or number.
fn starts_with_name(book: &str, series: &str) -> bool {
    let Some(rest) = book.strip_prefix(series) else {
        return false;
    };
    let before = series
        .graphemes(true)
        .next_back()
        .and_then(|shown| shown.chars().next());
    let (Some(before), Some(after)) = (before, rest.chars().next()) else {
        return true;
    };
    let is_between_characters = book
        .grapheme_indices(true)
        .any(|(start, _)| start == series.len());
    is_between_characters
        && !(is_spaced_letter(before) && is_spaced_letter(after))
        && !(before.is_numeric() && after.is_numeric())
}

fn is_spaced_letter(sign: char) -> bool {
    sign.is_alphabetic() && !UNSPACED.iter().any(|script| script.contains(&sign))
}

fn is_kept_by_windows(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or_default();
    let base = base.trim_end().to_uppercase();
    WINDOWS_DEVICES.contains(&base.as_str())
        || WINDOWS_PORTS.iter().any(|port| {
            base.strip_prefix(port).is_some_and(|digit| {
                digit.chars().count() == 1 && digit.chars().all(|sign| PORT_DIGITS.contains(sign))
            })
        })
}

/// The name the series page lists a book under.
fn shown_book_name(title: &str, kind: Option<BookKind>, numbers: Option<NumberRange>) -> String {
    let (one, many) = match kind {
        Some(BookKind::Volume) => ("Volume", "Volumes"),
        Some(BookKind::Chapter) => ("Chapter", "Chapters"),
        Some(BookKind::Special) | None => return title.to_owned(),
    };
    match numbers {
        Some(NumberRange { first, last }) if first == last => {
            format!("{one} {}", shown_number(first))
        }
        Some(NumberRange { first, last }) => {
            format!("{many} {}–{}", shown_number(first), shown_number(last))
        }
        None => title.to_owned(),
    }
}

fn shown_number(BookNumber(thousandths): BookNumber) -> String {
    let whole = (thousandths / THOUSANDTHS).to_string();
    let mut shown = String::new();
    for (index, digit) in whole.chars().enumerate() {
        if index > 0 && (whole.len() - index).is_multiple_of(DIGITS_IN_A_GROUP) {
            shown.push(',');
        }
        shown.push(digit);
    }
    let part = format!("{:03}", thousandths % THOUSANDTHS);
    let part = part.trim_end_matches('0');
    if part.is_empty() {
        shown
    } else {
        format!("{shown}.{part}")
    }
}

impl Library {
    /// The name to propose for a panel cropped from a page: the plain one while the app hides what the book is, or for a file outside the library, whose only names are those on disk.
    #[tracing::instrument(skip_all, fields(%page))]
    pub async fn panel_file_name(&self, page: PagePath) -> Result<String, LibraryError> {
        let book = page.book_id();
        let found = self
            .store
            .database()
            .read(move |connection| {
                if veil_of(connection, book)? != Veil::Shown {
                    return Ok(None);
                }
                book_to_read(connection, book.0)
            })
            .await?;
        Ok(found.filter(|_| !self.screenshot_mode()).map_or_else(
            || PLAIN_PANEL_FILE_NAME.to_owned(),
            |found| {
                let (kind, numbers) = kind_and_numbers(found.numbering);
                NamedPage {
                    series: &found.series_title,
                    book: &shown_book_name(&found.title, kind, numbers),
                    number: page.index.saturating_add(1),
                }
                .file_name()
            },
        ))
    }
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    const PAGE: u32 = 14;

    fn named(series: &str, book: &str) -> String {
        NamedPage {
            series,
            book,
            number: PAGE,
        }
        .file_name()
    }

    fn range(first: u32, last: u32) -> NumberRange {
        NumberRange {
            first: BookNumber(first),
            last: BookNumber(last),
        }
    }

    #[test]
    fn says_the_series_the_book_and_the_page() {
        assert_eq!(
            named("Sample Series 03", "Volume 2"),
            "Sample Series 03 Volume 2 p14.png"
        );
    }

    #[test]
    fn leaves_out_characters_a_file_system_may_refuse() {
        assert_eq!(
            named(
                "Sample\\Se/ri:es*? \"03\"",
                "<Vol|ume>\u{0}\u{7f}\u{85} 2\u{202e}"
            ),
            "SampleSeries 03 Volume 2 p14.png"
        );
    }

    #[test]
    fn keeps_one_space_where_several_or_a_line_break_stood() {
        assert_eq!(
            named("  Sample   Series\u{3000} 03 ", "Volume\r\n\t2"),
            "Sample Series 03 Volume 2 p14.png"
        );
    }

    #[test]
    fn trims_dots_and_spaces_around_each_name() {
        assert_eq!(
            named("..Sample Series 03. . ", "Vol. 2..."),
            "Sample Series 03 Vol. 2 p14.png"
        );
    }

    #[test]
    fn shortens_the_series_first_and_never_the_page_or_the_extension() {
        let name = named(&"a".repeat(150), "Volume 2");

        assert_eq!(
            name,
            format!("{} Volume 2 p14.png", "a".repeat(MOST_CHARACTERS - 17))
        );
        assert_eq!(name.chars().count(), MOST_CHARACTERS);
    }

    #[test]
    fn shortens_a_book_name_that_is_too_long_on_its_own() {
        let name = named("Sample Series 03", &"b".repeat(150));

        assert_eq!(name, format!("{} p14.png", "b".repeat(MOST_CHARACTERS - 8)));
    }

    #[test]
    fn leaves_no_dot_or_space_where_it_shortened_a_name() {
        let series = format!("{}. more words", "a".repeat(MOST_CHARACTERS - 18));

        assert_eq!(
            named(&series, "Volume 2"),
            format!("{} Volume 2 p14.png", "a".repeat(MOST_CHARACTERS - 18))
        );
    }

    #[test]
    fn keeps_names_in_other_scripts_within_what_a_file_system_stores() {
        assert_eq!(
            named("サンプル・シリーズ 03", "第2巻"),
            "サンプル・シリーズ 03 第2巻 p14.png"
        );
        assert_eq!(
            named("سلسلة نموذجية", "Volume 2"),
            "سلسلة نموذجية Volume 2 p14.png"
        );

        let long = named(&"連".repeat(150), "Volume 2");

        assert!(long.len() <= MOST_BYTES);
        assert!(long.starts_with('連') && long.ends_with("連 Volume 2 p14.png"));
    }

    #[test]
    fn is_the_plain_name_when_nothing_of_the_names_is_left() {
        assert_eq!(named("???", "..."), PLAIN_PANEL_FILE_NAME);
        assert_eq!(named("", ""), PLAIN_PANEL_FILE_NAME);
        let one_long_character = format!("e{}", "\u{301}".repeat(MOST_CHARACTERS));
        assert_eq!(named("", &one_long_character), PLAIN_PANEL_FILE_NAME);
        assert_eq!(named("???", "Volume 2"), "Volume 2 p14.png");
        assert_eq!(named("Sample Series 03", "?"), "Sample Series 03 p14.png");
    }

    #[test]
    fn is_never_a_name_windows_keeps_for_a_device() {
        assert_eq!(named("NUL.2", "Volume 2"), "_NUL.2 Volume 2 p14.png");
        assert_eq!(named("com1 .x", "Volume 2"), "_com1 .x Volume 2 p14.png");
        assert_eq!(named("?", "LPT¹.5"), "_LPT¹.5 p14.png");
        assert_eq!(named("CON", "Volume 2"), "CON Volume 2 p14.png");

        let long = named(&format!("AUX.{}", "a".repeat(150)), "Volume 2");

        assert!(long.starts_with("_AUX.") && long.ends_with(" Volume 2 p14.png"));
        assert_eq!(long.chars().count(), MOST_CHARACTERS);
    }

    #[test]
    fn says_the_series_once_when_the_book_s_name_starts_with_it() {
        assert_eq!(
            named("Sample Series 03", "Sample Series 03 Extras"),
            "Sample Series 03 Extras p14.png"
        );
        assert_eq!(
            named("Sample Series 03", "Sample Series 03"),
            "Sample Series 03 p14.png"
        );
        assert_eq!(
            named("Sample Series 0", "Sample Series 03"),
            "Sample Series 0 Sample Series 03 p14.png"
        );
    }

    #[test]
    fn says_the_series_once_in_scripts_that_put_no_space_between_words() {
        for (series, book) in [
            ("サンプル", "サンプル外伝"),
            ("示例", "示例番外篇"),
            ("ตัวอย่าง", "ตัวอย่างพิเศษ"),
            ("サンプル", "サンプル2"),
            ("Sample 2", "Sample 2外伝"),
        ] {
            assert_eq!(named(series, book), format!("{book} p14.png"));
        }
        for (series, book) in [
            ("Sample", "Samples"),
            ("Sample 1", "Sample 12"),
            ("샘플", "샘플집"),
        ] {
            assert_eq!(named(series, book), format!("{series} {book} p14.png"));
        }
    }

    #[test]
    fn shortens_a_name_between_characters_as_they_are_read() {
        let room = MOST_CHARACTERS - " p14.png".len();
        for cluster in [
            "e\u{301}",
            "か\u{3099}",
            "ที่",
            "👩\u{200d}🚀",
            "👍\u{1f3fd}",
            "🇯🇵",
            "✌\u{fe0f}",
        ] {
            for shift in 0..cluster.chars().count() {
                let before = "a".repeat(room - shift);

                let name = named("", &format!("{before}{cluster}{cluster}"));

                assert_eq!(name, format!("{before} p14.png"), "{cluster} at {shift}");
            }
        }
    }

    #[test]
    fn names_a_book_as_the_series_page_lists_it() {
        let shown = [
            (Some(BookKind::Volume), Some(range(2_000, 2_000))),
            (Some(BookKind::Volume), Some(range(5_000, 6_000))),
            (Some(BookKind::Chapter), Some(range(12_500, 12_500))),
            (Some(BookKind::Chapter), Some(range(1_050_000, 1_051_125))),
            (Some(BookKind::Chapter), None),
            (Some(BookKind::Special), Some(range(1_000, 1_000))),
            (None, None),
        ]
        .map(|(kind, numbers)| shown_book_name("Sample Extras", kind, numbers));

        assert_eq!(
            shown,
            [
                "Volume 2",
                "Volumes 5–6",
                "Chapter 12.5",
                "Chapters 1,050–1,051.125",
                "Sample Extras",
                "Sample Extras",
                "Sample Extras",
            ]
        );
    }

    proptest! {
        #[test]
        fn any_names_make_a_name_every_file_system_takes(
            series in "\\PC{0,200}|[\\x00-\\x7f]{0,200}",
            book in "\\PC{0,200}|[\\x00-\\x7f]{0,200}",
            number in 1..=u32::MAX,
        ) {
            let name = NamedPage { series: &series, book: &book, number }.file_name();

            let ending = format!("p{number}.png");
            prop_assert!(name.ends_with(&ending) || name == PLAIN_PANEL_FILE_NAME);
            prop_assert!(name.chars().count() <= MOST_CHARACTERS && name.len() <= MOST_BYTES);
            prop_assert!(!name.contains(|sign: char| "\\/:*?\"<>|".contains(sign) || sign.is_control()));
            prop_assert!(!name.contains("  ") && !name.starts_with([' ', '.']));
        }
    }
}
