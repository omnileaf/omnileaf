use std::borrow::Cow;

use omnileaf_sync_proto::SeriesId;
use rusqlite::Connection;

use crate::{
    Error,
    catalog::{
        category_series::members_of_category,
        categoryless_series::in_no_category_candidates,
        gathered_ids::series_ids_in,
        series_connection::keep_connected,
        series_listing::{FilterParams, NamedParam, SeriesFilter, TagParams, counted_conditions},
        series_place::{
            SeriesSection, series_listed_by_writer, series_listed_in_folder,
            series_listed_without_writer,
        },
        staged_rows::snapshot,
    },
};

const IN_LIBRARY: &str = "SELECT gathered_ids(series.id)
    FROM series INDEXED BY series_by_stage_and_time_left WHERE ";

const IN_CATEGORY: &str = concat!(
    "SELECT gathered_ids(series.id)",
    members_of_category!(),
    counted_conditions!()
);

const IN_NO_CATEGORY: &str = concat!(
    "SELECT gathered_ids(series.id)",
    in_no_category_candidates!(),
    counted_conditions!()
);

const IN_FOLDER: &str = concat!("SELECT gathered_ids(series.id)", series_listed_in_folder!());

const NAMING_WRITER: &str = concat!("SELECT gathered_ids(series.id)", series_listed_by_writer!());

const NAMING_NO_WRITER: &str = concat!(
    "SELECT gathered_ids(series.id)",
    series_listed_without_writer!()
);

fn ids_in<'p>(
    section: &'p SeriesSection,
    filter: &'p FilterParams<'_>,
) -> (Cow<'static, str>, Vec<NamedParam<'p>>) {
    let query = match section {
        SeriesSection::All => {
            let (conditions, params) = filter.set_alone();
            return (format!("{IN_LIBRARY}{conditions}").into(), params);
        }
        SeriesSection::Category(_) => IN_CATEGORY,
        SeriesSection::Categoryless => IN_NO_CATEGORY,
        SeriesSection::Folder(_) => IN_FOLDER,
        SeriesSection::Writer(_) => NAMING_WRITER,
        SeriesSection::Writerless => NAMING_NO_WRITER,
    };
    let mut params = filter.named().to_vec();
    params.extend(section.named());
    (query.into(), params)
}

/// The series a section lists through the filter, in no order a reader chose, without those not connected.
#[tracing::instrument(skip_all, fields(?filter))]
pub fn section_series_ids(
    connection: &Connection,
    section: &SeriesSection,
    filter: &SeriesFilter,
) -> Result<Vec<SeriesId>, Error> {
    let _snapshot = snapshot(connection)?;
    let tags = TagParams::read(connection, filter)?;
    let filter = FilterParams::of(filter, &tags);
    let (query, params) = ids_in(section, &filter);
    let ids = connection
        .prepare(&query)?
        .query_row(params.as_slice(), |row| {
            series_ids_in(row.get_ref(0)?.as_blob()?)
        })?;
    keep_connected(connection, ids)
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use omnileaf_sync_proto::SourceId;
    use proptest::{
        collection::vec,
        option,
        prelude::*,
        sample::{select, subsequence},
        test_runner::TestRunner,
    };
    use rusqlite::params;

    use super::*;
    use crate::{
        Database,
        catalog::{
            add_gathered_ids,
            series_count::series_with_books,
            series_listing::{Inclusion, SeriesFormat},
            staged_rows::plans::tag_list_steps,
        },
        letter_case::add_fold_case,
        scratch::ScratchLibrary,
    };

    const WITH_EVERY_CONDITION: &str =
        concat!("SELECT gathered_ids(series.id)", series_with_books!());
    const TAGS: [&str; 3] = ["Storms", "Harbour", "Tides"];
    const LANGUAGES: [&str; 3] = ["en", "ja", "pt-BR"];

    fn plan_through(scratch: &ScratchLibrary, filter: &SeriesFilter) -> Vec<String> {
        let tags = TagParams {
            normalized: (!filter.tags.is_empty()).then(String::new),
            file_spellings: None,
        };
        let filter = FilterParams::of(filter, &tags);
        let (query, _) = ids_in(&SeriesSection::All, &filter);
        scratch.query_plan(&query)
    }

    #[test]
    fn walks_an_index_of_the_library_once_with_no_filter() {
        let scratch = ScratchLibrary::new("section-ids-library-plan");

        let plan = plan_through(&scratch, &SeriesFilter::NONE);

        assert_eq!(
            plan,
            ["SEARCH series USING COVERING INDEX series_by_stage_and_time_left (reading_stage>?)"]
        );
    }

    #[test]
    fn reads_only_the_stages_and_the_tags_the_filter_asks_for() {
        let scratch = ScratchLibrary::new("section-ids-filtered-plan");
        let filter = SeriesFilter::NONE
            .with_finished(Inclusion::Only)
            .with_tags(vec!["storms".to_owned()]);

        let plan = plan_through(&scratch, &filter);

        assert_eq!(
            plan,
            [
                "SEARCH series USING COVERING INDEX series_by_stage_and_time_left (reading_stage=?)"
                    .to_owned()
            ]
            .into_iter()
            .chain(tag_list_steps(2))
            .collect::<Vec<_>>()
        );
    }

    #[derive(Clone, Debug, PartialEq)]
    struct Held {
        books: [u8; 3],
        last_read_at_ms: u8,
        pages_left: u8,
        uncounted_books: u8,
        duplicated_books: u8,
        manga_books: u8,
        bookmarked_books: u8,
        adult_rated_books: u8,
        is_marked_adult: bool,
        language: Option<&'static str>,
        tags: Vec<&'static str>,
    }

    fn any_held() -> impl Strategy<Value = Held> {
        (
            [0..3_u8, 0..3, 0..3],
            (0..4_u8, 0..4_u8, 0..2_u8),
            [0..2_u8, 0..2, 0..2, 0..2],
            any::<bool>(),
            option::of(select(LANGUAGES.as_slice())),
            subsequence(TAGS.to_vec(), 0..=2),
        )
            .prop_map(
                |(
                    books,
                    (last_read_at_ms, pages_left, uncounted_books),
                    held,
                    is_marked_adult,
                    language,
                    tags,
                )| Held {
                    books,
                    last_read_at_ms,
                    pages_left,
                    uncounted_books,
                    duplicated_books: held[0],
                    manga_books: held[1],
                    bookmarked_books: held[2],
                    adult_rated_books: held[3],
                    is_marked_adult,
                    language,
                    tags,
                },
            )
    }

    fn inclusion() -> impl Strategy<Value = Inclusion> {
        prop_oneof![
            3 => Just(Inclusion::Any),
            1 => Just(Inclusion::Only),
            1 => Just(Inclusion::Hide),
        ]
    }

    fn any_filter() -> impl Strategy<Value = SeriesFilter> {
        let formats = [SeriesFormat::Comic, SeriesFormat::Manga, SeriesFormat::Book];
        (
            [inclusion(), inclusion(), inclusion()],
            [inclusion(), inclusion(), inclusion()],
            (
                option::weighted(0.3, 0..4_i64),
                option::weighted(0.3, 0..4_u32),
            ),
            prop_oneof![2 => Just(Vec::new()), 1 => subsequence(formats.to_vec(), 0..=3)],
            prop_oneof![2 => Just(Vec::new()), 1 => subsequence(LANGUAGES.to_vec(), 0..=2)],
            prop_oneof![2 => Just(Vec::new()), 1 => subsequence(TAGS.to_vec(), 0..=2)],
            any::<bool>(),
        )
            .prop_map(
                |(
                    [unread, started, finished],
                    [duplicates, bookmarked, adult],
                    (last_read_before_ms, pages_left_at_most),
                    formats,
                    languages,
                    tags,
                    counts_age_ratings,
                )| {
                    SeriesFilter {
                        unread,
                        started,
                        finished,
                        last_read_before_ms,
                        duplicates,
                        formats,
                        languages: languages.into_iter().map(str::to_owned).collect(),
                        tags: tags.into_iter().map(str::to_lowercase).collect(),
                        bookmarked,
                        adult,
                        counts_age_ratings,
                        pages_left_at_most,
                    }
                },
            )
    }

    fn hold(connection: &Connection, library: &[Held]) {
        for (number, held) in (1_u8..).zip(library) {
            let id =
                (0x8000_8000_0000_0000_0000_u128 | u128::from(number.reverse_bits())).to_be_bytes();
            let [books, read, started] = held.books;
            connection
                .execute(
                    "INSERT INTO series (
                        local_id, id, source_id, natural_key, title, title_key, added_at_ms,
                        book_count, read_count, started_count, last_read_at_ms, pages_left,
                        uncounted_books, duplicated_books, manga_books, bookmarked_books,
                        adult_rated_books, marked_adult, language, language_source
                    )
                    VALUES (
                        ?1, ?2, ?3, ?1, 'Sample', x'', 0,
                        ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16
                    )",
                    params![
                        number,
                        id,
                        SourceId::local().as_bytes(),
                        books,
                        read,
                        started,
                        held.last_read_at_ms,
                        held.pages_left,
                        held.uncounted_books,
                        held.duplicated_books,
                        held.manga_books,
                        held.bookmarked_books,
                        held.adult_rated_books,
                        held.is_marked_adult,
                        held.language,
                        held.language.map(|_| "files"),
                    ],
                )
                .unwrap();
            for tag in &held.tags {
                connection
                    .execute(
                        "INSERT INTO series_tag (series_local_id, name, book_count)
                        VALUES (?1, ?2, 1)",
                        (number, tag),
                    )
                    .unwrap();
            }
        }
    }

    fn with_every_condition(connection: &Connection, filter: &SeriesFilter) -> Vec<SeriesId> {
        let tags = TagParams::read(connection, filter).unwrap();
        connection
            .query_row(
                WITH_EVERY_CONDITION,
                FilterParams::of(filter, &tags).named().as_slice(),
                |row| series_ids_in(row.get_ref(0)?.as_blob()?),
            )
            .unwrap()
    }

    #[test]
    fn gives_the_ids_every_condition_together_gives_in_the_same_order() {
        let scratch = ScratchLibrary::new("section-ids-conditions");
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        add_gathered_ids(&connection).unwrap();
        add_fold_case(&connection).unwrap();
        let connection = RefCell::new(connection);

        let outcome = TestRunner::new(ProptestConfig::with_cases(192)).run(
            &(vec(any_held(), 0..24), vec(any_filter(), 8)),
            |(library, filters)| {
                let mut connection = connection.borrow_mut();
                let undone = connection.transaction().unwrap();
                hold(&undone, &library);
                for filter in std::iter::once(&SeriesFilter::NONE).chain(&filters) {
                    prop_assert_eq!(
                        section_series_ids(&undone, &SeriesSection::All, filter).unwrap(),
                        with_every_condition(&undone, filter),
                        "through {:?}",
                        filter
                    );
                }
                Ok(())
            },
        );

        assert_eq!(outcome, Ok(()));
    }

    #[test]
    fn reads_the_ids_of_a_category_from_its_index() {
        let scratch = ScratchLibrary::new("section-ids-category-plan");

        let plan = scratch.query_plan(IN_CATEGORY);

        assert!(
            plan.iter()
                .any(|step| step == "SEARCH category_member USING PRIMARY KEY (category_id=?)"),
            "{plan:?}"
        );
    }
}
