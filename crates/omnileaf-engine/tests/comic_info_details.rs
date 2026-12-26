#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own generated library in a scratch folder, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests write books with ComicInfo, so the other kinds of book go unused"
)]
mod books;
mod support;

use books::write_book_with;
use omnileaf_db::{Config, Database, limits::MAX_NAME_BYTES, store::Store};
use omnileaf_engine::{
    AdultContent, AdultTreatment, CreatorSeries, CreditRole, DetailEdits, Inclusion, LabelChanges,
    Library, LibraryError, LibraryFilter, LibraryListing, LibrarySection, LibrarySeries,
    RelatedReason, SeriesBookListing, SeriesCreator, SeriesFormat, SeriesId, SeriesPerson,
};
use omnileaf_sync_proto::ProfileId;
use support::{FixedClock, ScratchFolder};

const SERIES_01: &str = "Sample Series 01";
const SERIES_02: &str = "Sample Series 02";
const ADULT_IN_JAPANESE: &str = "<ComicInfo>
    <Genre>Mystery</Genre>
    <Tags>harbour, storms</Tags>
    <LanguageISO>ja</LanguageISO>
    <AgeRating>R18+</AgeRating>
</ComicInfo>";
const EVERYONE_IN_ENGLISH: &str = "<ComicInfo>
    <Tags>storms</Tags>
    <LanguageISO>en</LanguageISO>
    <AgeRating>Everyone</AgeRating>
</ComicInfo>";

const FIRST_VOLUME: &str = "<ComicInfo>
    <Writer>Sample Author</Writer>
    <Penciller>Sample Artist</Penciller>
    <Letterer>Sample Letterer</Letterer>
    <Translator>Sample Translator</Translator>
    <Format>Digital</Format>
    <Tags>harbour</Tags>
</ComicInfo>";
const SECOND_VOLUME: &str = "<ComicInfo>
    <Summary>A sample summary.</Summary>
    <Writer>Sample Author</Writer>
    <Penciller>Sample Author</Penciller>
    <Format>Print</Format>
    <Genre>Mystery</Genre>
    <AgeRating>X18+</AgeRating>
</ComicInfo>";
const BY_THE_SAME_AUTHOR: &str = "<ComicInfo><Writer>Sample Author</Writer></ComicInfo>";

struct Scanned {
    library: Library,
    _comics: ScratchFolder,
    home: ScratchFolder,
}

impl Scanned {
    async fn with(name: &str, books: &[(&str, &str)]) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        for (seed, (series, comic_info)) in (1..).zip(books) {
            let book = comics.path().join(series).join(format!("v{seed:02}.cbz"));
            write_book_with(&book, seed, Some(comic_info));
        }
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        Self {
            library,
            _comics: comics,
            home,
        }
    }

    async fn series_named(&self, title: &str) -> SeriesId {
        self.listed()
            .await
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
            .id
    }

    fn store(&self) -> Store {
        let home = self.home.path();
        Store::new(
            Database::open(&Config {
                path: home.join("library.sqlite"),
                backup_dir: home.join("backups"),
                mmap_size_bytes: 0,
            })
            .unwrap(),
            FixedClock,
        )
    }

    async fn listed(&self) -> Vec<LibrarySeries> {
        self.library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
    }
}

#[tokio::test]
async fn gives_a_book_its_own_title_only_where_its_details_name_more_than_its_file() {
    let scanned = Scanned::with(
        "own-titles",
        &[
            (
                SERIES_01,
                "<ComicInfo><Title> A Winter Letter </Title></ComicInfo>",
            ),
            (
                SERIES_01,
                "<ComicInfo><Writer>Sample Author</Writer></ComicInfo>",
            ),
            (SERIES_01, "<ComicInfo><Title>  </Title></ComicInfo>"),
            (SERIES_01, "<ComicInfo><Title>V04</Title></ComicInfo>"),
            (SERIES_01, "<ComicInfo><Title>v05.cbz</Title></ComicInfo>"),
        ],
    )
    .await;
    let series = scanned.series_named(SERIES_01).await;

    let listed = scanned
        .library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap();

    let own_titles: Vec<_> = listed
        .books
        .iter()
        .map(|book| (book.title.as_str(), book.own_title.as_deref()))
        .collect();
    assert_eq!(
        own_titles,
        [
            ("v01", Some("A Winter Letter")),
            ("v02", None),
            ("v03", None),
            ("v04", None),
            ("v05", None),
        ]
    );
}

#[tokio::test]
async fn leaves_a_books_own_number_out_of_the_title_its_details_give() {
    let scanned = Scanned::with(
        "own-titles-past-numbers",
        &[
            (
                SERIES_01,
                "<ComicInfo><Title>Volume 1: A Winter Letter</Title></ComicInfo>",
            ),
            (
                SERIES_01,
                "<ComicInfo><Title>Volume 7: A Winter Letter</Title></ComicInfo>",
            ),
            (SERIES_01, "<ComicInfo><Title>Volume 3:</Title></ComicInfo>"),
        ],
    )
    .await;
    let series = scanned.series_named(SERIES_01).await;

    let listed = scanned
        .library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap();

    let own_titles: Vec<_> = listed
        .books
        .iter()
        .map(|book| book.own_title.as_deref())
        .collect();
    assert_eq!(
        own_titles,
        [
            Some("A Winter Letter"),
            Some("Volume 7: A Winter Letter"),
            None
        ]
    );
}

#[tokio::test]
async fn cuts_a_title_longer_than_a_name_can_be_between_two_letters() {
    let long = "é".repeat(MAX_NAME_BYTES);
    let details = format!("<ComicInfo><Title>a{long}</Title></ComicInfo>");
    let scanned = Scanned::with("long-title", &[(SERIES_01, &details)]).await;
    let series = scanned.series_named(SERIES_01).await;

    let listed = scanned
        .library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap();

    let own_title = listed.books[0].own_title.as_deref().unwrap();
    assert_eq!(own_title.len(), MAX_NAME_BYTES - 1);
    assert!(long.starts_with(own_title.trim_start_matches('a')));
}

#[tokio::test]
async fn labels_one_series_with_file_tags_without_editing_the_files_or_other_series() {
    let from_files = "<ComicInfo><Tags>harbour, storms</Tags></ComicInfo>";
    let scanned = Scanned::with(
        "source-tags-in-labels",
        &[(SERIES_01, from_files), (SERIES_02, from_files)],
    )
    .await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let other = scanned.series_named(SERIES_02).await;
    library
        .label_series(
            vec![other],
            LabelChanges {
                tags_added: vec!["dunes".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    let before = library.series_labels(vec![series]).await.unwrap();
    assert_eq!(
        before
            .tags
            .iter()
            .map(|held| held.tag.as_str())
            .collect::<Vec<_>>(),
        ["harbour", "storms"]
    );
    assert_eq!(before.suggested_tags, ["dunes"]);

    library
        .label_series(
            vec![series],
            LabelChanges {
                tags_added: vec!["lanterns".into()],
                tags_removed: vec!["Harbour".into()],
                tag_sources: before.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    let overview = library.series_overview(series).await.unwrap();
    let added = library.tags().await.unwrap();
    let labels = library.series_labels(vec![series]).await.unwrap();
    let from_book = library.series_details(series).await.unwrap().tags.from_file;
    let other_overview = library.series_overview(other).await.unwrap();
    let filtered = library
        .series(
            LibraryListing {
                filter: LibraryFilter {
                    tags: vec!["lanterns".into()],
                    ..LibraryListing::default().filter
                },
                ..LibraryListing::default()
            },
            None,
        )
        .await
        .unwrap();

    assert_eq!(overview.tags, ["storms", "lanterns"]);
    assert_eq!(
        labels
            .tags
            .into_iter()
            .map(|held| held.tag)
            .collect::<Vec<_>>(),
        overview.tags
    );
    assert_eq!(added[1].name, "lanterns");
    assert_eq!(added[1].series_count, 1);
    assert_eq!(from_book, ["harbour", "storms"]);
    assert_eq!(other_overview.tags, ["harbour", "storms", "dunes"]);
    assert_eq!(
        filtered
            .series
            .iter()
            .map(|each| each.id)
            .collect::<Vec<_>>(),
        [series]
    );
}

#[tokio::test]
async fn suggests_unused_and_visible_personal_tags_in_screenshot_mode() {
    let scanned = Scanned::with(
        "suggested-personal-tags",
        &[
            (SERIES_01, EVERYONE_IN_ENGLISH),
            (SERIES_02, ADULT_IN_JAPANESE),
        ],
    )
    .await;
    let library = &scanned.library;
    let visible = scanned.series_named(SERIES_01).await;
    let hidden = scanned.series_named(SERIES_02).await;
    for (series, tags) in [
        (vec![hidden], vec!["Dunes", "Pines"]),
        (vec![visible], vec!["Footpath"]),
    ] {
        library
            .label_series(
                series,
                LabelChanges {
                    tags_added: tags.into_iter().map(str::to_owned).collect(),
                    ..LabelChanges::default()
                },
            )
            .await
            .unwrap();
    }
    library
        .label_series(
            vec![hidden],
            LabelChanges {
                tags_removed: vec!["Pines".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    library.set_screenshot_mode(true);
    let visible_labels = library.series_labels(vec![visible]).await.unwrap();

    assert_eq!(visible_labels.suggested_tags, ["Pines"]);
}

#[tokio::test]
async fn removing_a_personal_tag_after_a_file_tag_of_the_same_name_appears_reports_the_change() {
    let scanned = Scanned::with("new-shared-tag", &[(SERIES_01, EVERYONE_IN_ENGLISH)]).await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let store = scanned.store();
    library
        .label_series(
            vec![series],
            LabelChanges {
                tags_added: vec!["shore".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    let opened = library.series_labels(vec![series]).await.unwrap();
    assert!(opened.tags.iter().any(|held| held.tag == "shore"));
    assert_eq!(
        library.series_details(series).await.unwrap().tags.from_file,
        ["storms"]
    );
    store
        .switch_profile("0b5e1a3c-7d2f-8a4b-9c6d-1e2f3a4b5c6d".parse().unwrap())
        .await
        .unwrap();
    library
        .edit_series_details(
            series,
            DetailEdits {
                title: None,
                people: None,
                tags: Some(vec!["storms".into(), "shore".into()]),
                summary: None,
                is_marked_adult: false,
            },
        )
        .await
        .unwrap();
    store
        .switch_profile(ProfileId::default_profile())
        .await
        .unwrap();

    let saved = library
        .label_series(
            vec![series],
            LabelChanges {
                tags_removed: vec!["shore".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await;

    assert!(matches!(saved, Err(LibraryError::TagsChanged { id }) if id == series));
    assert_eq!(
        library.series_overview(series).await.unwrap().tags,
        ["storms", "shore"]
    );
    assert_eq!(library.tags().await.unwrap()[0].series_count, 1);
}

#[tokio::test]
async fn a_duplicate_series_in_a_guarded_save_reports_a_personal_tag_readded_after_opening() {
    let scanned = Scanned::with("duplicate-series-tags", &[(SERIES_01, EVERYONE_IN_ENGLISH)]).await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let add_shore = LabelChanges {
        tags_added: vec!["shore".into()],
        ..LabelChanges::default()
    };
    library
        .label_series(vec![series], add_shore.clone())
        .await
        .unwrap();
    let opened = library.series_labels(vec![series]).await.unwrap();
    library
        .label_series(
            vec![series],
            LabelChanges {
                tags_removed: vec!["shore".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    library.label_series(vec![series], add_shore).await.unwrap();

    let saved = library
        .label_series(
            vec![series, series],
            LabelChanges {
                tags_removed: vec!["shore".into(), "storms".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await;

    assert!(matches!(saved, Err(LibraryError::TagsChanged { id }) if id == series));
    assert_eq!(
        library.series_overview(series).await.unwrap().tags,
        ["storms", "shore"]
    );
    let reopened = library.series_labels(vec![series, series]).await.unwrap();
    assert!(reopened.tag_sources.is_some());
    assert_eq!(reopened.tags[0].holding, 1);
}

#[tokio::test]
async fn a_guarded_save_for_distinct_series_rejects_every_change() {
    let scanned = Scanned::with(
        "mixed-guarded-series",
        &[
            (SERIES_01, EVERYONE_IN_ENGLISH),
            (SERIES_02, EVERYONE_IN_ENGLISH),
        ],
    )
    .await;
    let library = &scanned.library;
    let first = scanned.series_named(SERIES_01).await;
    let second = scanned.series_named(SERIES_02).await;
    library
        .label_series(
            vec![first, second],
            LabelChanges {
                categories_created: vec!["Read later".into()],
                tags_added: vec!["shore".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    let opened = library.series_labels(vec![first]).await.unwrap();

    let saved = library
        .label_series(
            vec![first, second],
            LabelChanges {
                categories_removed: opened
                    .categories
                    .into_iter()
                    .map(|held| held.category.id)
                    .collect(),
                tags_removed: vec!["shore".into()],
                tags_added: vec!["dunes".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await;

    assert!(matches!(
        saved,
        Err(LibraryError::Database(
            omnileaf_db::Error::TagSourcesNeedOneSeries
        ))
    ));
    let held = library.series_labels(vec![first, second]).await.unwrap();
    assert_eq!(held.categories[0].holding, 2);
    assert_eq!(held.tags[0].tag, "shore");
    assert_eq!(held.tags[0].holding, 2);
    assert_eq!(held.tags.len(), 1);
}

async fn put_colliding_tag(store: &Store, series: SeriesId, label: &str, displayed: &str) {
    let series = series.to_string().parse().unwrap();
    let label = label.to_owned();
    let tag = store
        .write(move |writer| {
            let tag = writer.create_tag(&label)?;
            writer.set_tag_members(tag, &[series], true)?;
            Ok(tag)
        })
        .await
        .unwrap();
    let displayed = displayed.to_owned();
    let normal = omnileaf_sync_proto::norm(&displayed);
    store
        .database()
        .write(move |transaction| {
            transaction.execute(
                "UPDATE label_tag SET name = ?1, norm_name = ?2 WHERE tag_id = ?3",
                (&displayed, &normal, tag.as_bytes()),
            )?;
            Ok(())
        })
        .await
        .unwrap();
}

#[tokio::test]
async fn a_save_whose_file_tags_changed_since_opening_reports_the_change_and_applies_nothing() {
    let scanned = Scanned::with("file-tags-changed", &[(SERIES_01, EVERYONE_IN_ENGLISH)]).await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let opened = library.series_labels(vec![series]).await.unwrap();
    scanned
        .store()
        .database()
        .write(|transaction| {
            transaction.execute(
                "INSERT INTO book_tag (book_id, kind, name)
                SELECT book.id, 'tag', 'squall' FROM book
                JOIN series ON series.local_id = book.series_local_id
                WHERE series.title = ?1",
                [SERIES_01],
            )?;
            Ok(())
        })
        .await
        .unwrap();

    let saved = library
        .label_series(
            vec![series],
            LabelChanges {
                categories_created: vec!["Read later".into()],
                tags_added: vec!["dunes".into()],
                tags_removed: vec!["storms".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await;

    assert!(matches!(saved, Err(LibraryError::TagsChanged { id }) if id == series));
    let held = library.series_labels(vec![series]).await.unwrap();
    assert!(held.categories.iter().all(|category| category.holding == 0));
    assert_eq!(
        library.series_overview(series).await.unwrap().tags,
        ["squall", "storms"]
    );
}

#[tokio::test]
async fn refuses_to_remove_a_personal_tag_when_an_unseen_one_of_the_same_name_appears() {
    let scanned = Scanned::with(
        "colliding-personal-tags",
        &[(SERIES_01, EVERYONE_IN_ENGLISH)],
    )
    .await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let store = scanned.store();
    put_colliding_tag(&store, series, "First fixture label", "Shore").await;
    put_colliding_tag(&store, series, "Second fixture label", "SHORE").await;
    let opened = library.series_labels(vec![series]).await.unwrap();
    assert_eq!(
        opened
            .tags
            .iter()
            .filter(|held| held.tag.eq_ignore_ascii_case("shore"))
            .count(),
        1
    );
    put_colliding_tag(&store, series, "Third fixture label", "shore").await;

    let saved = library
        .label_series(
            vec![series],
            LabelChanges {
                tags_removed: vec!["shore".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await;

    assert!(matches!(saved, Err(LibraryError::TagsChanged { id }) if id == series));
    let tags = library.tags().await.unwrap();
    assert_eq!(
        tags.iter()
            .map(|tag| (tag.name.as_str(), tag.series_count))
            .collect::<Vec<_>>(),
        [("SHORE", 1), ("Shore", 1), ("shore", 1)]
    );
}

#[tokio::test]
async fn removes_a_personal_tag_whose_membership_has_no_version_before_or_after_opening() {
    let scanned = Scanned::with(
        "unversioned-personal-tag",
        &[(SERIES_01, EVERYONE_IN_ENGLISH)],
    )
    .await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let store = scanned.store();
    let tag = store
        .write(|writer| writer.create_tag("Drift"))
        .await
        .unwrap();
    store
        .database()
        .write(move |transaction| {
            transaction.execute(
                "INSERT INTO series_label_tag (series_id, tag_id)
                SELECT id, ?2 FROM series WHERE title = ?1",
                (SERIES_01, tag.as_bytes()),
            )?;
            Ok(())
        })
        .await
        .unwrap();
    let opened = library.series_labels(vec![series]).await.unwrap();
    assert!(opened.tags.iter().any(|held| held.tag == "Drift"));
    assert!(
        opened
            .tag_sources
            .as_ref()
            .is_some_and(|sources| sources.personal.is_empty())
    );

    library
        .label_series(
            vec![series],
            LabelChanges {
                tags_removed: vec!["Drift".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    let labels = library.series_labels(vec![series]).await.unwrap();
    assert!(labels.tags.iter().all(|held| held.tag != "Drift"));
}

#[tokio::test]
async fn removing_one_file_tag_keeps_a_multiline_tag_as_one_edited_name() {
    let comic_info = "<ComicInfo><Tags>harbour, winter\nreading</Tags></ComicInfo>";
    let scanned = Scanned::with("multiline-file-tag", &[(SERIES_01, comic_info)]).await;
    let series = scanned.series_named(SERIES_01).await;
    let library = &scanned.library;
    let opened = library.series_labels(vec![series]).await.unwrap();
    assert!(opened.tags.iter().any(|held| held.tag == "winter\nreading"));

    library
        .label_series(
            vec![series],
            LabelChanges {
                tags_removed: vec!["harbour".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();

    assert_eq!(
        library.series_overview(series).await.unwrap().tags,
        ["winter reading"]
    );
    let reopened = Library::open(scanned.home.path().to_path_buf(), FixedClock)
        .await
        .unwrap();
    assert_eq!(
        reopened.series_overview(series).await.unwrap().tags,
        ["winter reading"]
    );
    assert_eq!(
        reopened
            .series_details(series)
            .await
            .unwrap()
            .tags
            .from_file,
        ["harbour", "winter\nreading"]
    );
    reopened
        .edit_series_details(
            series,
            DetailEdits {
                title: None,
                people: None,
                tags: None,
                summary: None,
                is_marked_adult: false,
            },
        )
        .await
        .unwrap();
    assert_eq!(
        reopened.series_overview(series).await.unwrap().tags,
        ["harbour", "winter\nreading"]
    );
    assert!(
        reopened
            .series_details(series)
            .await
            .unwrap()
            .tags
            .edited
            .is_none()
    );
}

#[tokio::test]
async fn removing_a_file_tag_rolls_back_when_retained_names_would_become_indistinguishable() {
    let comic_info = "<ComicInfo><Tags>harbour, winter\nreading, winter reading</Tags></ComicInfo>";
    let scanned = Scanned::with("colliding-file-tags", &[(SERIES_01, comic_info)]).await;
    let series = scanned.series_named(SERIES_01).await;
    let library = &scanned.library;
    library
        .label_series(
            vec![series],
            LabelChanges {
                tags_added: vec!["dunes".into()],
                ..LabelChanges::default()
            },
        )
        .await
        .unwrap();
    let opened = library.series_labels(vec![series]).await.unwrap();

    let result = library
        .label_series(
            vec![series],
            LabelChanges {
                tags_removed: vec!["harbour".into(), "dunes".into()],
                tag_sources: opened.tag_sources,
                ..LabelChanges::default()
            },
        )
        .await;

    assert!(matches!(
        result,
        Err(LibraryError::Database(
            omnileaf_db::Error::IndistinguishableMetadataTags { .. }
        ))
    ));
    assert_eq!(library.tags().await.unwrap()[0].series_count, 1);
    assert!(
        library
            .series_details(series)
            .await
            .unwrap()
            .tags
            .edited
            .is_none()
    );
}

#[tokio::test]
async fn lists_each_series_in_the_language_its_books_name() {
    let scanned = Scanned::with(
        "details-language",
        &[
            (SERIES_01, ADULT_IN_JAPANESE),
            (SERIES_02, EVERYONE_IN_ENGLISH),
        ],
    )
    .await;

    let listed = scanned.listed().await;

    let languages: Vec<Option<&str>> = listed
        .iter()
        .map(|series| series.language.as_deref())
        .collect();
    assert_eq!(languages, [Some("ja"), Some("en")]);
}

#[tokio::test]
async fn lists_a_series_whose_books_name_no_language_without_one() {
    let scanned = Scanned::with(
        "details-no-language",
        &[
            (SERIES_01, ADULT_IN_JAPANESE),
            (SERIES_02, BY_THE_SAME_AUTHOR),
        ],
    )
    .await;

    let listed = scanned.listed().await;

    let languages: Vec<Option<&str>> = listed
        .iter()
        .map(|series| series.language.as_deref())
        .collect();
    assert_eq!(languages, [Some("ja"), None]);
}

#[tokio::test]
async fn counts_a_series_its_files_rate_18_plus_as_adult_while_age_ratings_count() {
    let scanned = Scanned::with(
        "details-adult",
        &[
            (SERIES_01, ADULT_IN_JAPANESE),
            (SERIES_02, EVERYONE_IN_ENGLISH),
        ],
    )
    .await;
    let counted: Vec<bool> = scanned
        .listed()
        .await
        .iter()
        .map(|series| series.is_adult)
        .collect();

    scanned
        .library
        .set_adult_content(AdultContent {
            counts_age_ratings: false,
            ..AdultContent::default()
        })
        .await
        .unwrap();

    let uncounted: Vec<bool> = scanned
        .listed()
        .await
        .iter()
        .map(|series| series.is_adult)
        .collect();
    assert_eq!(
        (counted, uncounted),
        (vec![true, false], vec![false, false])
    );
}

#[tokio::test]
async fn offers_the_languages_and_tags_the_library_holds_to_filter_by() {
    let scanned = Scanned::with(
        "details-filter-choices",
        &[
            (SERIES_01, ADULT_IN_JAPANESE),
            (SERIES_02, EVERYONE_IN_ENGLISH),
        ],
    )
    .await;

    let choices = scanned.library.filter_choices().await.unwrap();

    assert_eq!(
        (choices.languages, choices.tags),
        (
            vec!["en".to_owned(), "ja".to_owned()],
            vec![
                "harbour".to_owned(),
                "Mystery".to_owned(),
                "storms".to_owned()
            ]
        )
    );
}

fn creator(name: &str, roles: &[CreditRole], series_count: u32) -> SeriesCreator {
    SeriesCreator {
        name: name.to_owned(),
        roles: roles.to_vec(),
        series_count,
    }
}

fn person(name: &str, roles: &[CreditRole]) -> SeriesPerson {
    SeriesPerson {
        name: name.to_owned(),
        roles: roles.to_vec(),
    }
}

async fn scanned_with_two_volumes(name: &str) -> Scanned {
    Scanned::with(
        name,
        &[
            (SERIES_01, FIRST_VOLUME),
            (SERIES_01, SECOND_VOLUME),
            (SERIES_02, BY_THE_SAME_AUTHOR),
        ],
    )
    .await
}

#[tokio::test]
async fn sums_up_a_series_with_the_format_summary_creators_and_tags_its_books_give() {
    let scanned = scanned_with_two_volumes("details-overview").await;
    let series = scanned.series_named(SERIES_01).await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    assert_eq!(
        (overview.format.as_deref(), overview.summary.as_deref()),
        (Some("Digital"), Some("A sample summary."))
    );
    assert_eq!(
        overview.creators,
        [
            creator("Sample Artist", &[CreditRole::Penciller], 1),
            creator(
                "Sample Author",
                &[CreditRole::Penciller, CreditRole::Writer],
                2
            ),
            creator("Sample Letterer", &[CreditRole::Letterer], 1),
            creator("Sample Translator", &[CreditRole::Translator], 1),
        ]
    );
    assert_eq!(overview.tags, ["harbour", "Mystery"]);
}

#[tokio::test]
async fn gives_the_details_a_series_files_name_with_nothing_edited() {
    let scanned = scanned_with_two_volumes("details-from-files").await;
    let series = scanned.series_named(SERIES_01).await;

    let details = scanned.library.series_details(series).await.unwrap();

    assert_eq!(
        (
            details.title.from_file.as_str(),
            details.summary.from_file.as_deref(),
            details.tags.from_file.as_slice(),
            details.is_rated_adult,
        ),
        (
            SERIES_01,
            Some("A sample summary."),
            ["harbour".to_owned(), "Mystery".to_owned()].as_slice(),
            true
        )
    );
    assert_eq!(
        details.people.from_file,
        [
            person("Sample Artist", &[CreditRole::Penciller]),
            person(
                "Sample Author",
                &[CreditRole::Penciller, CreditRole::Writer]
            ),
            person("Sample Letterer", &[CreditRole::Letterer]),
            person("Sample Translator", &[CreditRole::Translator]),
        ]
    );
}

#[tokio::test]
async fn lists_the_series_a_creator_is_named_in_with_what_they_did_on_each() {
    let scanned = scanned_with_two_volumes("details-creator-series").await;
    let listed = scanned.listed().await;

    let found = scanned
        .library
        .creator_series("Sample Author".to_owned())
        .await
        .unwrap();

    let roles: Vec<(&str, &[CreditRole])> = found
        .iter()
        .map(|series: &CreatorSeries| (series.title.as_str(), series.roles.as_slice()))
        .collect();
    assert_eq!(
        roles,
        [
            (
                SERIES_01,
                [CreditRole::Penciller, CreditRole::Writer].as_slice()
            ),
            (SERIES_02, [CreditRole::Writer].as_slice())
        ]
    );
    assert_eq!(
        found.iter().map(|series| series.id).collect::<Vec<_>>(),
        listed.iter().map(|series| series.id).collect::<Vec<_>>()
    );
}

const STORMS_BY_AUTHOR_AND_ARTIST: &str = "<ComicInfo>
    <Writer>Sample Author</Writer>
    <Penciller>Sample Artist</Penciller>
    <Tags>harbour, storms</Tags>
</ComicInfo>";
const DRAWN_BY_THE_SAME_ARTIST: &str =
    "<ComicInfo><Writer>Another Author</Writer><Inker>Sample Artist</Inker></ComicInfo>";
const TAGGED_STORMS: &str = "<ComicInfo><Tags>storms</Tags></ComicInfo>";
const BY_THE_SAME_AUTHOR_TAGGED_STORMS: &str =
    "<ComicInfo><Writer>Sample Author</Writer><Tags>storms</Tags></ComicInfo>";
const SHARING_NOTHING: &str =
    "<ComicInfo><Writer>Another Author</Writer><Tags>trains</Tags></ComicInfo>";

fn reasons(related: &[omnileaf_engine::RelatedSeries]) -> Vec<(&str, &RelatedReason)> {
    related
        .iter()
        .map(|series| (series.title.as_str(), &series.reason))
        .collect()
}

#[tokio::test]
async fn lists_the_series_sharing_a_writer_an_artist_or_a_tag_each_once_by_its_closest_tie() {
    let scanned = Scanned::with(
        "related-reasons",
        &[
            ("Sample Series 01", STORMS_BY_AUTHOR_AND_ARTIST),
            ("Sample Series 02", TAGGED_STORMS),
            ("Sample Series 03", DRAWN_BY_THE_SAME_ARTIST),
            ("Sample Series 04", BY_THE_SAME_AUTHOR_TAGGED_STORMS),
            ("Sample Series 05", BY_THE_SAME_AUTHOR),
            ("Sample Series 06", SHARING_NOTHING),
        ],
    )
    .await;
    let series = scanned.series_named("Sample Series 01").await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    assert_eq!(
        reasons(&overview.related),
        [
            ("Sample Series 04", &RelatedReason::SameWriter),
            ("Sample Series 05", &RelatedReason::SameWriter),
            ("Sample Series 03", &RelatedReason::SameArtist),
            (
                "Sample Series 02",
                &RelatedReason::SharedTag {
                    tag: "storms".to_owned()
                }
            ),
        ]
    );
}

#[tokio::test]
async fn names_the_rarest_tag_a_related_series_shares() {
    let action_and_cooking = "<ComicInfo><Tags>action, cooking</Tags></ComicInfo>";
    let action = "<ComicInfo><Tags>action</Tags></ComicInfo>";
    let scanned = Scanned::with(
        "related-rarest-tag",
        &[
            ("Sample Series 01", action_and_cooking),
            ("Sample Series 02", action_and_cooking),
            ("Sample Series 03", action),
            ("Sample Series 04", action),
        ],
    )
    .await;
    let series = scanned.series_named("Sample Series 01").await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    assert_eq!(
        reasons(&overview.related)[0],
        (
            "Sample Series 02",
            &RelatedReason::SharedTag {
                tag: "cooking".to_owned()
            }
        )
    );
}

#[tokio::test]
async fn lists_no_related_series_when_none_shares_a_creator_or_a_tag() {
    let scanned = Scanned::with(
        "related-none",
        &[
            ("Sample Series 01", STORMS_BY_AUTHOR_AND_ARTIST),
            ("Sample Series 02", SHARING_NOTHING),
        ],
    )
    .await;
    let series = scanned.series_named("Sample Series 01").await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    assert_eq!(overview.related, []);
}

#[tokio::test]
async fn lists_at_most_twelve_related_series() {
    let books: Vec<(String, &str)> = (1..=14)
        .map(|number| (format!("Sample Series {number:02}"), BY_THE_SAME_AUTHOR))
        .collect();
    let named: Vec<(&str, &str)> = books
        .iter()
        .map(|(series, info)| (series.as_str(), *info))
        .collect();
    let scanned = Scanned::with("related-twelve", &named).await;
    let series = scanned.series_named("Sample Series 01").await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    assert_eq!(overview.related.len(), 12);
}

#[tokio::test]
async fn marks_a_related_series_its_files_rate_18_plus_as_adult() {
    let scanned = Scanned::with(
        "related-adult",
        &[
            ("Sample Series 01", EVERYONE_IN_ENGLISH),
            ("Sample Series 02", ADULT_IN_JAPANESE),
        ],
    )
    .await;
    let series = scanned.series_named("Sample Series 01").await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    let adult: Vec<(&str, bool)> = overview
        .related
        .iter()
        .map(|related| (related.title.as_str(), related.is_adult))
        .collect();
    assert_eq!(adult, [("Sample Series 02", true)]);
}

#[tokio::test]
async fn leaves_18_plus_series_out_of_the_related_series_while_they_are_hidden() {
    let scanned = Scanned::with(
        "related-adult-hidden",
        &[
            ("Sample Series 01", EVERYONE_IN_ENGLISH),
            ("Sample Series 02", ADULT_IN_JAPANESE),
            ("Sample Series 03", TAGGED_STORMS),
        ],
    )
    .await;
    scanned
        .library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Hide,
            ..AdultContent::default()
        })
        .await
        .unwrap();
    let series = scanned.series_named("Sample Series 01").await;

    let overview = scanned.library.series_overview(series).await.unwrap();

    let titles: Vec<&str> = overview
        .related
        .iter()
        .map(|related| related.title.as_str())
        .collect();
    assert_eq!(titles, ["Sample Series 03"]);
}

#[tokio::test]
async fn leaves_the_ids_of_18_plus_series_out_while_they_are_hidden() {
    let scanned = Scanned::with(
        "adult-ids-hidden",
        &[
            ("Sample Series 01", EVERYONE_IN_ENGLISH),
            ("Sample Series 02", ADULT_IN_JAPANESE),
        ],
    )
    .await;
    let read_ids = || {
        scanned
            .library
            .section_series_ids(LibrarySection::All, LibraryListing::default().filter)
    };
    let shown = read_ids().await.unwrap();
    scanned
        .library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Hide,
            ..AdultContent::default()
        })
        .await
        .unwrap();

    let hidden = read_ids().await.unwrap();

    assert_eq!(shown.len(), 2);
    assert_eq!(hidden, [scanned.series_named("Sample Series 01").await]);
}

fn filtered(filter: LibraryFilter) -> LibraryListing {
    LibraryListing {
        filter,
        ..LibraryListing::default()
    }
}

fn in_languages(languages: &[&str]) -> LibraryFilter {
    LibraryFilter {
        languages: languages.iter().map(|&code| code.to_owned()).collect(),
        ..LibraryListing::default().filter
    }
}

fn adult(inclusion: Inclusion) -> LibraryFilter {
    LibraryFilter {
        adult: inclusion,
        ..LibraryListing::default().filter
    }
}

impl Scanned {
    async fn titles(&self, filter: LibraryFilter) -> Vec<String> {
        self.library
            .series(filtered(filter), None)
            .await
            .unwrap()
            .series
            .into_iter()
            .map(|series| series.title)
            .collect()
    }
}

async fn in_two_languages(name: &str) -> Scanned {
    Scanned::with(
        name,
        &[
            (SERIES_01, ADULT_IN_JAPANESE),
            (SERIES_02, EVERYONE_IN_ENGLISH),
        ],
    )
    .await
}

#[tokio::test]
async fn lists_and_counts_only_the_series_in_the_chosen_languages() {
    let scanned = in_two_languages("filter-languages").await;

    let listed = scanned.titles(in_languages(&["ja"])).await;
    let counted = scanned
        .library
        .series_count(in_languages(&["en", "fr"]))
        .await
        .unwrap();

    assert_eq!(
        (listed.as_slice(), counted),
        ([SERIES_01.to_owned()].as_slice(), 1)
    );
}

#[tokio::test]
async fn lists_only_or_hides_the_series_counted_as_18_plus() {
    let scanned = in_two_languages("filter-adult").await;

    let listed = [
        scanned.titles(adult(Inclusion::Only)).await,
        scanned.titles(adult(Inclusion::Hide)).await,
    ];

    assert_eq!(listed, [[SERIES_01], [SERIES_02]]);
}

#[tokio::test]
async fn counts_no_series_as_18_plus_once_age_ratings_stop_counting() {
    let scanned = in_two_languages("filter-adult-uncounted").await;
    scanned
        .library
        .set_adult_content(AdultContent {
            counts_age_ratings: false,
            ..AdultContent::default()
        })
        .await
        .unwrap();

    let listed = scanned.titles(adult(Inclusion::Only)).await;

    assert_eq!(listed, Vec::<String>::new());
}

#[tokio::test]
async fn offers_the_18_plus_filter_once_a_series_counts_as_18_plus() {
    let scanned = in_two_languages("filter-adult-choice").await;

    let offered = scanned.library.filter_choices().await.unwrap().rates_adult;

    assert!(offered);
}

fn tagged(tags: &[&str]) -> LibraryFilter {
    LibraryFilter {
        tags: tags.iter().map(|&tag| tag.to_owned()).collect(),
        ..LibraryListing::default().filter
    }
}

#[tokio::test]
async fn lists_and_counts_the_series_carrying_one_of_the_chosen_tags_or_genres() {
    let scanned = Scanned::with(
        "filter-tags",
        &[
            (SERIES_01, ADULT_IN_JAPANESE),
            (SERIES_02, EVERYONE_IN_ENGLISH),
            ("Sample Series 03", SHARING_NOTHING),
        ],
    )
    .await;

    let listed = [
        scanned.titles(tagged(&["harbour"])).await,
        scanned.titles(tagged(&["storms", "trains"])).await,
        scanned.titles(tagged(&["Mystery"])).await,
        scanned.titles(tagged(&["unheard of"])).await,
    ];
    let counted = scanned
        .library
        .series_count(tagged(&["storms", "trains"]))
        .await
        .unwrap();

    assert_eq!(
        (listed, counted),
        (
            [
                vec![SERIES_01.to_owned()],
                vec![
                    SERIES_01.to_owned(),
                    SERIES_02.to_owned(),
                    "Sample Series 03".to_owned()
                ],
                vec![SERIES_01.to_owned()],
                Vec::new(),
            ],
            3
        )
    );
}

fn bookmarked(inclusion: Inclusion) -> LibraryFilter {
    LibraryFilter {
        bookmarked: inclusion,
        ..LibraryListing::default().filter
    }
}

#[tokio::test]
async fn lists_and_counts_the_series_holding_a_bookmarked_book_or_those_that_do_not() {
    let scanned = Scanned::with(
        "filter-bookmarks",
        &[
            (SERIES_01, SHARING_NOTHING),
            (SERIES_02, SHARING_NOTHING),
            ("Sample Series 03", SHARING_NOTHING),
        ],
    )
    .await;
    let series = scanned.series_named(SERIES_02).await;
    let book = scanned
        .library
        .series_books(series, SeriesBookListing::default(), None)
        .await
        .unwrap()
        .books
        .remove(0)
        .id;
    let offered = scanned
        .library
        .filter_choices()
        .await
        .unwrap()
        .keeps_bookmarks;
    scanned
        .library
        .bookmark_pages(book, vec![0], true)
        .await
        .unwrap();

    let listed = [
        scanned.titles(bookmarked(Inclusion::Only)).await,
        scanned.titles(bookmarked(Inclusion::Hide)).await,
    ];
    let counted = scanned
        .library
        .series_count(bookmarked(Inclusion::Only))
        .await
        .unwrap();
    scanned
        .library
        .bookmark_pages(book, vec![0], false)
        .await
        .unwrap();
    let none_left = scanned.titles(bookmarked(Inclusion::Only)).await;

    assert_eq!(
        (offered, listed, counted, none_left),
        (
            true,
            [
                vec![SERIES_02.to_owned()],
                vec![SERIES_01.to_owned(), "Sample Series 03".to_owned()],
            ],
            1,
            Vec::new()
        )
    );
}

const MANGA_FROM_LEFT_TO_RIGHT: &str = "<ComicInfo><Manga>Yes</Manga></ComicInfo>";
const MANGA_FROM_RIGHT_TO_LEFT: &str = "<ComicInfo><Manga>YesAndRightToLeft</Manga></ComicInfo>";
const NOT_MANGA: &str = "<ComicInfo><Manga>No</Manga></ComicInfo>";

fn in_formats(formats: &[SeriesFormat]) -> LibraryFilter {
    LibraryFilter {
        formats: formats.to_vec(),
        ..LibraryListing::default().filter
    }
}

async fn in_two_formats(name: &str) -> Scanned {
    Scanned::with(
        name,
        &[
            ("Sample Series 01", MANGA_FROM_LEFT_TO_RIGHT),
            ("Sample Series 02", NOT_MANGA),
            ("Sample Series 03", MANGA_FROM_RIGHT_TO_LEFT),
            ("Sample Series 04", SHARING_NOTHING),
        ],
    )
    .await
}

#[tokio::test]
async fn lists_a_series_as_manga_when_a_book_s_manga_field_says_yes_whichever_way_it_reads() {
    let scanned = in_two_formats("filter-formats").await;

    let listed = [
        scanned.titles(in_formats(&[SeriesFormat::Manga])).await,
        scanned.titles(in_formats(&[SeriesFormat::Comic])).await,
        scanned.titles(in_formats(&[SeriesFormat::Book])).await,
    ];
    let counted = scanned
        .library
        .series_count(in_formats(&[SeriesFormat::Manga]))
        .await
        .unwrap();

    assert_eq!(
        (listed, counted),
        (
            [
                vec!["Sample Series 01".to_owned(), "Sample Series 03".to_owned()],
                vec!["Sample Series 02".to_owned(), "Sample Series 04".to_owned()],
                Vec::new(),
            ],
            2
        )
    );
}

#[tokio::test]
async fn offers_the_formats_the_library_holds_to_filter_by() {
    let scanned = in_two_formats("filter-format-choices").await;

    let offered = scanned.library.filter_choices().await.unwrap().formats;

    assert_eq!(offered, [SeriesFormat::Comic, SeriesFormat::Manga]);
}
