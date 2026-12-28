#![expect(
    clippy::unwrap_used,
    reason = "the expected numbers are written in the tests, so a bad one should stop the test"
)]

use omnileaf_formats::{
    Number, NumberRange, SeriesName, read_book_name, read_series_name, read_volume_folder_name,
    repeats_file_name, title_past_own_numbers,
};
use proptest::prelude::*;

fn title_of(name: &str) -> String {
    read_book_name(name, None).title
}

fn range(first: &str, last: &str) -> Option<NumberRange> {
    NumberRange::new(number(first), number(last))
}

fn single(value: &str) -> Option<NumberRange> {
    range(value, value)
}

fn number(value: &str) -> Number {
    let (whole, fraction) = value.split_once('.').unwrap_or((value, ""));
    let fraction = format!("{fraction:0<3}");
    Number::from_thousandths(
        whole.parse::<u32>().unwrap() * 1_000 + fraction.parse::<u32>().unwrap(),
    )
}

fn volume_of(name: &str) -> Option<NumberRange> {
    read_book_name(name, None).volume
}

fn chapter_of(name: &str) -> Option<NumberRange> {
    read_book_name(name, None).chapter
}

#[test]
fn tells_a_title_that_only_repeats_its_file_s_name_from_one_that_says_more() {
    let file_name = "Sample_Series 04 v03 (2019) (Digital)";
    let file_title = title_of(file_name);
    let titles = [
        file_name,
        "Sample_Series 04 v03 (2019) (Digital).cbz",
        "sample series 04 v03.CBR",
        "Harbour Gate at Night",
        "Sample Series 04 v03.zip",
        "",
    ];

    assert_eq!(
        titles.map(|title| repeats_file_name(title, &file_title)),
        [true, true, true, false, false, false]
    );
    let too_long = "Harbour ".repeat(200);
    assert!(!repeats_file_name(&too_long, &title_of(&too_long)));
}

#[test]
fn prints_a_number_as_its_shortest_decimal() {
    let printed: Vec<String> = [12_500, 3_000, 250, 1, 50, 0]
        .map(|thousandths| Number::from_thousandths(thousandths).to_string())
        .into();

    assert_eq!(printed, ["12.5", "3", "0.25", "0.001", "0.05", "0"]);
}

#[test]
fn builds_a_range_only_when_its_last_number_is_not_below_its_first() {
    let one = Number::from_thousandths(1_000);
    let three = Number::from_thousandths(3_000);

    let ranges = [
        NumberRange::new(one, three),
        NumberRange::new(three, three),
        NumberRange::new(three, one),
    ];

    assert_eq!(
        ranges.map(|range| range.map(|range| (range.first(), range.last()))),
        [Some((one, three)), Some((three, three)), None]
    );
}

#[test]
fn leaves_every_tag_out_of_the_title() {
    let title = title_of("[GroupName] Sample Series 04 (Digital) [EN]");

    assert_eq!(title, "Sample Series 04");
}

#[test]
fn reads_underscores_as_spaces_and_collapses_whitespace() {
    let title = title_of("  Sample__Series_04 \t Extras ");

    assert_eq!(title, "Sample Series 04 Extras");
}

#[test]
fn reads_a_tag_inside_a_word_as_a_space() {
    let title = title_of("Sample[GroupName]Series");

    assert_eq!(title, "Sample Series");
}

#[test]
fn keeps_an_unmatched_bracket_as_text() {
    let titles = [
        "Sample (Series 04",
        "Sample Series] 04",
        "(Digital) Sample (Series",
        "Sample [Series (04]",
    ]
    .map(title_of);

    assert_eq!(
        titles,
        [
            "Sample (Series 04",
            "Sample Series] 04",
            "Sample (Series",
            "Sample"
        ]
    );
}

#[test]
fn keeps_the_text_of_a_name_that_is_only_tags() {
    let title = title_of("[GroupName] (Digital)");

    assert_eq!(title, "GroupName Digital");
}

fn language_of(name: &str) -> Option<String> {
    read_book_name(name, None)
        .language
        .map(|language| language.to_string())
}

#[test]
fn reads_the_language_from_a_language_code_tag() {
    let languages = [
        "Sample Series 04 [EN]",
        "Sample Series 04 (ja)",
        "Sample Series 04 [pt-br]",
        "Sample Series 04 [ es-419 ]",
    ]
    .map(language_of);

    assert_eq!(
        languages.each_ref().map(Option::as_deref),
        [Some("en"), Some("ja"), Some("pt-BR"), Some("es-419")]
    );
}

#[test]
fn takes_the_language_from_the_first_language_code_tag() {
    let language = language_of("[GroupName] Sample Series 04 (Digital) [FR] [EN]");

    assert_eq!(language.as_deref(), Some("fr"));
}

#[test]
fn reads_no_language_from_tags_that_are_not_language_codes() {
    let languages = [
        "Sample Series 04 [GroupName] (Digital)",
        "Sample Series 04 [xx]",
        "Sample Series 04 [en-B]",
        "Sample Series 04 [en-41]",
        "Sample Series 04 [en-BR-x]",
        "Sample Series 04 [eng]",
        "Sample Series 04 EN",
    ]
    .map(language_of);

    assert_eq!(languages, [None, None, None, None, None, None, None]);
}

#[test]
fn reads_a_year_in_brackets_on_a_series_folder_as_its_year() {
    let series = read_series_name("Sample Series 04 (2019)");

    assert_eq!(
        series,
        SeriesName {
            title: "Sample Series 04".to_owned(),
            year: Some(2019),
        }
    );
}

#[test]
fn takes_the_year_from_the_first_tag_that_is_a_year() {
    let series = read_series_name("Sample Series 04 [GroupName] [1987] (2019)");

    assert_eq!(series.year, Some(1987));
}

#[test]
fn reads_a_year_only_from_1900_to_2099_written_with_four_digits() {
    let years = [
        "Sample Series 04 (1900)",
        "Sample Series 04 (2099)",
        "Sample Series 04 (1899)",
        "Sample Series 04 (2100)",
        "Sample Series 04 (02019)",
        "Sample Series 04 ( 2019 )",
        "Sample Series 04 (2019a)",
        "Sample Series 04 2019",
    ]
    .map(|name| read_series_name(name).year);

    assert_eq!(
        years,
        [Some(1900), Some(2099), None, None, None, None, None, None]
    );
}

#[test]
fn reads_a_series_title_like_a_book_title() {
    let series = read_series_name("[GroupName]_Sample__Series 04 (Digital)");

    assert_eq!(series.title, "Sample Series 04");
}

#[test]
fn reads_each_way_of_writing_a_volume() {
    let volumes = [
        "Sample Series 04 v01",
        "Sample Series 04 Vol. 01",
        "Sample Series 04 Volume 1",
        "Sample Series 04 vol1",
        "Sample Series 04 VOLS 1",
        "Sample Series 04 Volumes.1",
        "Sample Series 04 v.1",
        "Sample Series 04 v. 1",
        "Sample Series 04 V001",
    ]
    .map(volume_of);

    assert_eq!(volumes, [single("1"); 9]);
}

#[test]
fn reads_each_way_of_writing_a_chapter() {
    let chapters = [
        "Sample Series 04 c012",
        "Sample Series 04 Ch. 12",
        "Sample Series 04 Chapter 12",
        "Sample Series 04 ch12",
        "Sample Series 04 CHS 12",
        "Sample Series 04 Chapters.12",
        "Sample Series 04 C12",
    ]
    .map(chapter_of);

    assert_eq!(chapters, [single("12"); 7]);
}

#[test]
fn needs_a_lone_v_or_c_to_touch_its_number() {
    let names = [
        "Sample Series 04 v 01",
        "Sample Series 04 c 12",
        "Sample Series 04 c.12",
        "Sample Series 04 c. 12",
    ];

    let markers = names.map(|name| {
        let book = read_book_name(name, None);
        (book.volume, book.chapter)
    });

    assert_eq!(markers, [(None, None); 4]);
}

#[test]
fn reads_a_marker_only_at_the_start_of_a_word() {
    let names = ["Sample Interv01", "Sample Arc12", "Sample Archapter 3"];

    let markers = names.map(|name| {
        let book = read_book_name(name, None);
        (book.volume, book.chapter)
    });

    assert_eq!(markers, [(None, None); 3]);
}

#[test]
fn reads_a_marker_after_a_digit_or_a_symbol() {
    let volumes = ["Sample Series 04 #v2", "2v3", "Sample-v4"].map(volume_of);

    assert_eq!(volumes, [single("2"), single("3"), single("4")]);
}

#[test]
fn reads_no_marker_whose_number_runs_into_a_letter() {
    let names = ["Sample Series 04 v2x", "Sample Series 04 c12b"];

    let markers = names.map(|name| {
        let book = read_book_name(name, None);
        (book.volume, book.chapter)
    });

    assert_eq!(markers, [(None, None); 2]);
}

#[test]
fn reads_a_chapter_inside_a_volume() {
    let book = read_book_name("Sample Series 04 v03 c017", None);

    assert_eq!((book.volume, book.chapter), (single("3"), single("17")));
}

#[test]
fn reads_a_chapter_written_straight_after_its_volume() {
    let names = [
        "Sample Series 04 v01c002",
        "Sample Series 04 Vol01Ch001",
        "Sample Series 04 v01-03c002",
    ];

    let markers = names.map(|name| {
        let book = read_book_name(name, None);
        (book.volume, book.chapter)
    });

    assert_eq!(
        markers,
        [
            (single("1"), single("2")),
            (single("1"), single("1")),
            (range("1", "3"), single("2"))
        ]
    );
}

#[test]
fn reads_no_marker_from_markers_written_together_that_run_into_a_letter() {
    let names = ["Sample Series 04 v2c3x", "Sample Series 04 v2ch"];

    let markers = names.map(|name| {
        let book = read_book_name(name, None);
        (book.volume, book.chapter)
    });

    assert_eq!(markers, [(None, None); 2]);
}

#[test]
fn counts_only_the_first_marker_of_each_kind() {
    let book = read_book_name("Sample Series 04 c017 v03 v04 c018", None);

    assert_eq!((book.volume, book.chapter), (single("3"), single("17")));
}

#[test]
fn reads_a_decimal_number() {
    let chapters = [
        "Sample Series 04 c012.5",
        "Sample Series 04 c12.25",
        "Sample Series 04 c12.x",
    ]
    .map(chapter_of);

    assert_eq!(chapters, [single("12.5"), single("12.25"), single("12")]);
}

#[test]
fn reads_a_decimal_volume() {
    let volumes = ["Sample Series 04 v01.5", "Sample Series 04 Vol. 2.25"].map(volume_of);

    assert_eq!(volumes, [single("1.5"), single("2.25")]);
}

#[test]
fn reads_a_number_as_thousandths() {
    let chapter = chapter_of("Sample Series 04 c012.5");

    assert_eq!(
        chapter.map(|chapter| chapter.first().thousandths()),
        Some(12_500)
    );
}

#[test]
fn sorts_a_decimal_chapter_between_its_neighbours() {
    let chapters = ["c012", "c012.5", "c013"].map(|name| chapter_of(name).unwrap().first());

    assert!(chapters[0] < chapters[1] && chapters[1] < chapters[2]);
}

#[test]
fn keeps_three_decimal_digits_and_drops_the_rest() {
    let chapter = chapter_of("Sample Series 04 c1.23456");

    assert_eq!(chapter, single("1.234"));
}

#[test]
fn saturates_a_number_too_large_to_hold() {
    let chapter = chapter_of("Sample Series 04 c99999999999");

    assert_eq!(
        chapter.map(NumberRange::first),
        Some(Number::from_thousandths(u32::MAX))
    );
}

#[test]
fn reads_a_range_after_a_marker() {
    let volumes = [
        "Sample Series 04 v01-03",
        "Sample Series 04 v01 - 03",
        "Sample Series 04 v01\u{2013}03",
        "Sample Series 04 v01~03",
        "Sample Series 04 v01-v03",
        "Sample Series 04 Vol. 1 - Vol. 3",
    ]
    .map(volume_of);

    assert_eq!(volumes, [range("1", "3"); 6]);
}

#[test]
fn reads_a_chapter_range() {
    let chapter = chapter_of("Sample Series 04 c001.5-c003");

    assert_eq!(chapter, range("1.5", "3"));
}

#[test]
fn reads_a_backwards_range_as_its_first_number() {
    let volume = volume_of("Sample Series 04 v03-01");

    assert_eq!(volume, single("3"));
}

#[test]
fn never_reads_a_number_from_a_tag() {
    let names = [
        "Sample Series 04 [v01] (c012)",
        "[v01] (c012)",
        "Sample Series 04 v01 [-03]",
    ];

    let markers = names.map(|name| {
        let book = read_book_name(name, None);
        (book.volume, book.chapter)
    });

    assert_eq!(markers, [(None, None), (None, None), (single("1"), None)]);
}

const SERIES_TITLE: Option<&str> = Some("Sample Series 04");

fn bare_number_of(name: &str) -> Option<NumberRange> {
    read_book_name(name, SERIES_TITLE).number
}

#[test]
fn reads_the_number_left_once_the_series_title_is_removed() {
    let numbers = ["Sample Series 04 003", "003", "Sample Series 04 Extras"].map(bare_number_of);

    assert_eq!(numbers, [single("3"), single("3"), None]);
}

#[test]
fn removes_the_series_title_ignoring_case_and_spacing() {
    let numbers = [
        read_book_name("sample_series  04 003", SERIES_TITLE),
        read_book_name("Sample Series 04 003", Some("  SAMPLE__series 04 ")),
    ]
    .map(|book| book.number);

    assert_eq!(numbers, [single("3"); 2]);
}

#[test]
fn removes_the_series_title_only_at_a_word_boundary() {
    let number = bare_number_of("Sample Series 045 003");

    assert_eq!(number, single("45"));
}

#[test]
fn reads_the_first_number_of_a_name_without_a_series_title() {
    let number = read_book_name("Sample Series 04 003", None).number;

    assert_eq!(number, single("4"));
}

#[test]
fn reads_only_a_number_that_touches_no_letter_or_digit() {
    let numbers = [
        "Sample Series 04 3rd 5",
        "Sample Series 04 x3 7",
        "Sample Series 04 #2.5",
        "Sample Series 04 3rd",
    ]
    .map(bare_number_of);

    assert_eq!(numbers, [single("5"), single("7"), single("2.5"), None]);
}

#[test]
fn reads_a_range_of_bare_numbers() {
    let numbers = [
        "Sample Series 04 001-003",
        "Sample Series 04 001 ~ 003",
        "Sample Series 04 003 - 001",
        "Sample Series 04 001-003b",
    ]
    .map(bare_number_of);

    assert_eq!(
        numbers,
        [range("1", "3"), range("1", "3"), single("3"), single("1")]
    );
}

#[test]
fn reads_no_bare_number_beside_a_marker() {
    let book = read_book_name("Sample Series 04 v01 003", SERIES_TITLE);

    assert_eq!((book.volume, book.number), (single("1"), None));
}

#[test]
fn reads_no_bare_number_from_a_tag() {
    let number = bare_number_of("Sample Series 04 [003] Extras");

    assert_eq!(number, None);
}

fn number_after_volume_of(name: &str) -> Option<NumberRange> {
    read_book_name(name, SERIES_TITLE).number_after_volume
}

#[test]
fn reads_the_first_standalone_number_after_the_volume_marker() {
    let numbers = [
        "Sample Series 04 v01 003",
        "Sample Series 04 Vol. 1 Sample Story 003",
        "Sample Series 04 v01-02 003 004",
        "Sample Series 04 v01 [GroupName] 003",
        "Sample Series 04 v01 v02 003",
    ]
    .map(number_after_volume_of);

    assert_eq!(numbers, [single("3"); 5]);
}

#[test]
fn reads_a_range_after_the_volume_marker() {
    let number = number_after_volume_of("Sample Series 04 v01 003-005");

    assert_eq!(number, range("3", "5"));
}

#[test]
fn reads_no_number_after_the_volume_marker_from_before_it_a_tag_or_a_word() {
    let numbers = [
        "Sample Series 04 v01",
        "Sample Series 04 003 v01",
        "Sample Series 04 v01 [003]",
        "Sample Series 04 v01 3rd",
        "Sample Series 04 003",
        "Sample Series 04 c003 004",
    ]
    .map(number_after_volume_of);

    assert_eq!(numbers, [None; 6]);
}

fn volume_folder_of(name: &str) -> Option<NumberRange> {
    read_volume_folder_name(name, "Sample Series 04")
}

#[test]
fn reads_a_volume_folder_named_only_by_its_volume_marker() {
    let volumes = ["Volume 03", "v03", "Vol. 3", " vol 003 "].map(volume_folder_of);

    assert_eq!(volumes, [single("3"); 4]);
}

#[test]
fn reads_a_volume_folder_whose_name_starts_with_its_series_title() {
    let volumes = [
        "Sample Series 04 v03",
        "sample_series 04 - Vol. 3",
        "Sample Series 04: Volume 3",
    ]
    .map(volume_folder_of);

    assert_eq!(volumes, [single("3"); 3]);
}

#[test]
fn reads_a_volume_folder_whatever_its_tags() {
    let volumes = ["Volume 08 [GroupName]", "[GroupName] v08 (Digital)"].map(volume_folder_of);

    assert_eq!(volumes, [single("8"); 2]);
}

#[test]
fn reads_a_volume_folder_covering_a_range_of_volumes() {
    let volume = volume_folder_of("Volumes 01-03");

    assert_eq!(volume, range("1", "3"));
}

#[test]
fn reads_a_volume_folder_whose_series_title_is_a_volume_marker_word() {
    let volume = read_volume_folder_name("Volume 03", "Volume");

    assert_eq!(volume, single("3"));
}

#[test]
fn reads_no_volume_folder_from_a_series_title_written_before_a_volume_of_another_series() {
    let volume = read_volume_folder_name("Sample Series 04 Vol 2", "Sample Author");

    assert_eq!(volume, None);
}

#[test]
fn reads_no_volume_folder_from_a_name_holding_more_than_volume_markers() {
    let volumes = [
        "Volume 03 Extras",
        "Volume 03 05",
        "Sample Series 045 v03",
        "v03 c017",
        "c003",
        "Sample Series 04",
        "Specials",
        "[v03]",
    ]
    .map(volume_folder_of);

    assert_eq!(volumes, [None; 8]);
}

fn tag() -> impl Strategy<Value = String> {
    ("[A-Za-z0-9 ._-]{0,8}", any::<bool>()).prop_map(|(text, square)| {
        if square {
            format!("[{text}]")
        } else {
            format!("({text})")
        }
    })
}

fn name_word() -> impl Strategy<Value = String> {
    prop_oneof![
        "[A-Za-z0-9.~-]{1,6}",
        "(v|Vol\\.|c|Ch\\.)[0-9]{1,3}(\\.[0-9])?",
        "[0-9]{1,3}",
        Just("-".to_owned()),
    ]
}

fn decimal() -> impl Strategy<Value = String> {
    (0u32..1_000_000, prop::option::of("[0-9]{1,3}")).prop_map(|(whole, fraction)| match fraction {
        Some(fraction) => format!("{whole}.{fraction}"),
        None => whole.to_string(),
    })
}

fn marker() -> impl Strategy<Value = &'static str> {
    prop_oneof![
        Just("v"),
        Just("Vol. "),
        Just("c"),
        Just("Chapter "),
        Just("")
    ]
}

proptest! {
    #[test]
    fn adding_a_tag_never_changes_the_title_or_the_numbers(
        words in prop::collection::vec(name_word(), 1..6),
        tag in tag(),
        at in any::<prop::sample::Index>(),
    ) {
        let mut tagged_words = words.clone();
        tagged_words.insert(at.index(words.len() + 1), tag);

        let plain = read_book_name(&words.join(" "), None);
        let tagged = read_book_name(&tagged_words.join(" "), None);

        prop_assert_eq!(
            (tagged.title, tagged.volume, tagged.chapter, tagged.number),
            (plain.title, plain.volume, plain.chapter, plain.number)
        );
    }

    #[test]
    fn leading_zeros_never_change_a_number(
        marker in marker(),
        digits in decimal(),
        zeros in 1..4usize,
    ) {
        let padded_digits = format!("{}{digits}", "0".repeat(zeros));

        let plain = read_book_name(&format!("Sample Series 04 {marker}{digits}"), SERIES_TITLE);
        let padded =
            read_book_name(&format!("Sample Series 04 {marker}{padded_digits}"), SERIES_TITLE);

        prop_assert!(plain.volume.or(plain.chapter).or(plain.number).is_some());
        prop_assert_eq!(
            (padded.volume, padded.chapter, padded.number),
            (plain.volume, plain.chapter, plain.number)
        );
    }

    #[test]
    fn number_order_matches_decimal_order(left in decimal(), right in decimal()) {
        let read = |digits: &str| chapter_of(&format!("c{digits}")).unwrap().first();
        let value = |digits: &str| digits.parse::<f64>().unwrap();

        let order = read(&left).cmp(&read(&right));

        prop_assert_eq!(Some(order), value(&left).partial_cmp(&value(&right)));
    }
}

fn own(title: &str) -> &str {
    title_past_own_numbers(title, single("3"), single("13"))
}

#[test]
fn leaves_the_books_own_numbers_out_of_the_start_of_its_title() {
    for title in [
        "Chapter 13: The Second Letter",
        "chapter 13 - The Second Letter",
        "Ch. 13 \u{2013} The Second Letter",
        "Ch.13. The Second Letter",
        "c013 The Second Letter",
        "Vol. 3 Chapter 13: The Second Letter",
        "Volume 3, Chapter 13 \u{B7} The Second Letter",
        "  The Second Letter ",
    ] {
        assert_eq!(own(title), "The Second Letter", "{title:?}");
    }
}

#[test]
fn leaves_nothing_of_a_title_that_only_gives_the_books_own_numbers() {
    for title in ["Chapter 13", "Vol. 3 Ch. 13", "Chapter 13:", "Volume 3 - "] {
        assert_eq!(own(title), "", "{title:?}");
    }
}

#[test]
fn keeps_what_a_title_says_beside_another_number_or_in_a_phrase() {
    for title in [
        "Chapter 12: The Second Letter",
        "Volume 4: The Second Letter",
        "Volumes 3-4",
        "Chapter 13.5: The Second Letter",
        "Chapter 13's end",
        "Chapter 13/14",
        "The Second Letter, Chapter 13",
        "13: The Second Letter",
        "Chapterhouse",
        "",
    ] {
        assert_eq!(own(title), title, "{title:?}");
    }
}

#[test]
fn keeps_the_marks_a_title_after_its_number_begins_with() {
    assert_eq!(own("Chapter 13: ...And Then"), "...And Then");
    assert_eq!(own("Chapter 13... And Then"), "... And Then");
}

#[test]
fn reads_past_no_number_of_a_book_without_numbers() {
    let title = "Volume 3: The Second Letter";

    assert_eq!(title_past_own_numbers(title, None, None), title);
}
