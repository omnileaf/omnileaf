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
use omnileaf_engine::{
    AdultContent, AdultTreatment, CreditRole, DetailEdits, DetailField, DetailSubmission,
    FoundDetail, Inclusion, Library, LibraryError, LibraryFilter, LibraryListing, LibrarySearch,
    LibrarySeries, LibrarySort, LibrarySortBy, LibraryUndoOutcome, SeriesCoverError, SeriesId,
    SeriesPerson, SortDirection,
};
use support::{FixedClock, ScratchFolder};

const SERIES_01: &str = "Sample Series 01";
const SERIES_02: &str = "Sample Series 02";
const WRITTEN_AND_TAGGED: &str = "<ComicInfo>
    <Summary>A file summary.</Summary>
    <Writer>File Writer</Writer>
    <Tags>storms</Tags>
</ComicInfo>";
const PLAIN: &str = "<ComicInfo><Tags>trains</Tags></ComicInfo>";
const RATED_18: &str = "<ComicInfo><Tags>trains</Tags><AgeRating>R18+</AgeRating></ComicInfo>";
const FORMAT_AND_VOLUME: &str = "<ComicInfo><Format>Manga</Format><Volume>3</Volume></ComicInfo>";
const SERIES_03: &str = "Sample Series 03";
const EVERY_CREDIT: &str = "<ComicInfo>
    <Writer>Sample Writer, Sample Inker</Writer>
    <Penciller>Sample Penciller</Penciller>
    <Inker>Sample Inker</Inker>
    <Colorist>Sample Colourist</Colorist>
    <Letterer>Sample Letterer</Letterer>
    <CoverArtist>Sample Cover Artist</CoverArtist>
    <Editor>Sample Editor</Editor>
    <Translator>Sample Translator</Translator>
</ComicInfo>";

struct Scanned {
    library: Library,
    comics: ScratchFolder,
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
            comics,
            home,
        }
    }

    async fn listed(&self) -> Vec<LibrarySeries> {
        self.library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
    }

    async fn series_named(&self, title: &str) -> SeriesId {
        self.listed()
            .await
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
            .id
    }

    async fn titles(&self, listing: LibraryListing) -> Vec<String> {
        self.library
            .series(listing, None)
            .await
            .unwrap()
            .series
            .into_iter()
            .map(|series| series.title)
            .collect()
    }

    async fn found(&self, text: &str) -> Vec<String> {
        let search = LibrarySearch {
            text: text.to_owned(),
            filter: LibraryListing::default().filter,
        };
        self.library
            .search(search, None, FoundDetail::Reasons)
            .await
            .unwrap()
            .series
            .into_iter()
            .map(|found| found.series.title)
            .collect()
    }
}

fn nothing_edited() -> DetailEdits {
    DetailEdits {
        title: None,
        people: None,
        tags: None,
        summary: None,
        is_marked_adult: false,
    }
}

fn person(name: &str, roles: &[CreditRole]) -> SeriesPerson {
    SeriesPerson {
        name: name.to_owned(),
        roles: roles.to_vec(),
    }
}

async fn two_series(name: &str) -> Scanned {
    Scanned::with(name, &[(SERIES_01, WRITTEN_AND_TAGGED), (SERIES_02, PLAIN)]).await
}

#[tokio::test]
async fn shows_each_edit_beside_the_files_value_and_falls_back_to_it_once_cleared() {
    let scanned = two_series("detail-edits-fallback").await;
    let series = scanned.series_named(SERIES_01).await;
    let edits = DetailEdits {
        title: Some("Edited Title".to_owned()),
        people: Some(vec![person("Edited Artist", &[CreditRole::Penciller])]),
        tags: Some(vec!["lanterns".to_owned()]),
        summary: Some("An edited summary.".to_owned()),
        is_marked_adult: true,
    };

    scanned
        .library
        .edit_series_details(series, edits)
        .await
        .unwrap();
    let edited = scanned.library.series_details(series).await.unwrap();
    scanned
        .library
        .edit_series_details(series, nothing_edited())
        .await
        .unwrap();
    let cleared = scanned.library.series_details(series).await.unwrap();

    assert_eq!(edited.title.from_file, SERIES_01);
    assert_eq!(edited.title.edited.as_deref(), Some("Edited Title"));
    assert_eq!(
        edited.people.edited,
        Some(vec![person("Edited Artist", &[CreditRole::Penciller])])
    );
    assert_eq!(
        edited.people.from_file,
        [person("File Writer", &[CreditRole::Writer])]
    );
    assert_eq!(edited.tags.edited, Some(vec!["lanterns".to_owned()]));
    assert_eq!(edited.tags.from_file, ["storms"]);
    assert_eq!(edited.summary.edited.as_deref(), Some("An edited summary."));
    assert_eq!(edited.summary.from_file.as_deref(), Some("A file summary."));
    assert!(edited.is_marked_adult && !edited.is_rated_adult);
    assert_eq!(
        (
            cleared.title.edited,
            cleared.people.edited,
            cleared.tags.edited,
            cleared.summary.edited,
            cleared.is_marked_adult,
        ),
        (None, None, None, None, false)
    );
}

#[tokio::test]
async fn shows_the_series_page_the_edited_people_tags_and_summary() {
    let scanned = two_series("detail-edits-overview").await;
    let series = scanned.series_named(SERIES_01).await;

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                people: Some(vec![person("Edited Artist", &[CreditRole::Penciller])]),
                tags: Some(vec!["lanterns".to_owned()]),
                summary: Some("An edited summary.".to_owned()),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();

    let overview = scanned.library.series_overview(series).await.unwrap();
    assert_eq!(
        overview
            .creators
            .iter()
            .map(|creator| (creator.name.as_str(), creator.roles.as_slice()))
            .collect::<Vec<_>>(),
        [("Edited Artist", [CreditRole::Penciller].as_slice())]
    );
    assert_eq!(overview.tags, ["lanterns"]);
    assert_eq!(overview.summary.as_deref(), Some("An edited summary."));
}

#[tokio::test]
async fn reports_sources_for_the_displayed_title_year_and_creators_in_one_overview() {
    let scanned = Scanned::with(
        "detail-sources-overview",
        &[("Sample Series 01 (2019)", WRITTEN_AND_TAGGED)],
    )
    .await;
    let series = scanned.series_named(SERIES_01).await;
    let overview = scanned.library.series_overview(series).await.unwrap();
    let before = serde_json::to_value(&overview).unwrap();

    assert_eq!(
        before["detailSources"],
        serde_json::json!({
            "title": "folderName",
            "year": "folderName",
            "creators": "files",
            "volumes": "fileName",
            "chapters": null,
            "format": null
        })
    );
    assert_eq!(overview.year, Some(2019));
    assert_eq!(overview.creators[0].name, "File Writer");

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                title: Some(overview.title.clone()),
                people: Some(vec![person("File Writer", &[CreditRole::Writer])]),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    let refreshed = scanned.library.series_overview(series).await.unwrap();
    let after = serde_json::to_value(&refreshed).unwrap();

    assert_eq!(refreshed.title, overview.title);
    assert_eq!(refreshed.year, overview.year);
    assert_eq!(refreshed.creators, overview.creators);
    assert_eq!(
        after["detailSources"],
        serde_json::json!({
            "title": "edited",
            "year": "folderName",
            "creators": "edited",
            "volumes": "fileName",
            "chapters": null,
            "format": null
        })
    );
}

#[tokio::test]
async fn reports_the_files_as_the_source_of_the_format_and_numbers_they_give_through_any_edit() {
    let scanned = Scanned::with(
        "detail-sources-format",
        &[
            (SERIES_01, FORMAT_AND_VOLUME),
            (SERIES_01, FORMAT_AND_VOLUME),
        ],
    )
    .await;
    let series = scanned.series_named(SERIES_01).await;

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                title: Some("Edited Title".to_owned()),
                people: Some(vec![person("Edited Artist", &[CreditRole::Penciller])]),
                tags: Some(vec!["lanterns".to_owned()]),
                summary: Some("An edited summary.".to_owned()),
                is_marked_adult: true,
            },
        )
        .await
        .unwrap();
    let overview = scanned.library.series_overview(series).await.unwrap();
    let json = serde_json::to_value(&overview).unwrap();

    assert_eq!(overview.format.as_deref(), Some("Manga"));
    assert_eq!(
        json["detailSources"],
        serde_json::json!({
            "title": "edited",
            "year": null,
            "creators": "edited",
            "volumes": "files",
            "chapters": null,
            "format": "files"
        })
    );
}

#[tokio::test]
async fn finds_and_sorts_a_series_by_its_edited_title() {
    let scanned = two_series("detail-edits-title").await;
    let series = scanned.series_named(SERIES_01).await;
    let by_title = LibraryListing {
        sort: LibrarySort {
            by: LibrarySortBy::Title,
            direction: SortDirection::Ascending,
        },
        ..LibraryListing::default()
    };

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                title: Some("Zebra Crossing".to_owned()),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();

    assert_eq!(
        scanned.titles(by_title).await,
        [SERIES_02, "Zebra Crossing"]
    );
    assert_eq!(scanned.found("Zebra").await, ["Zebra Crossing"]);
    assert_eq!(scanned.found("Series 01").await, Vec::<String>::new());
}

#[tokio::test]
async fn filters_and_searches_by_the_edited_tags_and_groups_by_the_edited_writer() {
    let scanned = two_series("detail-edits-tags-people").await;
    let series = scanned.series_named(SERIES_01).await;
    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                people: Some(vec![person("Edited Writer", &[CreditRole::Writer])]),
                tags: Some(vec!["lanterns".to_owned()]),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    let tagged = |tag: &str| LibraryListing {
        filter: LibraryFilter {
            tags: vec![tag.to_owned()],
            ..LibraryListing::default().filter
        },
        ..LibraryListing::default()
    };

    assert_eq!(scanned.titles(tagged("lanterns")).await, [SERIES_01]);
    assert_eq!(scanned.titles(tagged("storms")).await, Vec::<String>::new());
    assert_eq!(scanned.found("lanterns").await, [SERIES_01]);
    assert_eq!(scanned.found("Edited Writer").await, [SERIES_01]);
    assert_eq!(scanned.found("File Writer").await, Vec::<String>::new());
    let writers = scanned.library.writers(None).await.unwrap().writers;
    assert_eq!(
        writers
            .iter()
            .map(|writer| writer.name.as_str())
            .collect::<Vec<_>>(),
        ["Edited Writer"]
    );
    let choices = scanned.library.filter_choices().await.unwrap();
    assert_eq!(choices.tags, ["lanterns", "trains"]);
}

fn with_adult(adult: Inclusion) -> LibraryListing {
    LibraryListing {
        filter: LibraryFilter {
            adult,
            ..LibraryListing::default().filter
        },
        ..LibraryListing::default()
    }
}

#[tokio::test]
async fn counts_a_series_marked_by_hand_as_adult_in_the_filters_and_the_flag_of_each_series() {
    let scanned = two_series("detail-edits-adult").await;
    let series = scanned.series_named(SERIES_01).await;
    let before = scanned.library.filter_choices().await.unwrap().rates_adult;

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                is_marked_adult: true,
                ..nothing_edited()
            },
        )
        .await
        .unwrap();

    assert!(!before && scanned.library.filter_choices().await.unwrap().rates_adult);
    assert_eq!(
        scanned.titles(with_adult(Inclusion::Only)).await,
        [SERIES_01]
    );
    assert_eq!(
        scanned.titles(with_adult(Inclusion::Hide)).await,
        [SERIES_02]
    );
    assert_eq!(
        scanned
            .library
            .series_count(with_adult(Inclusion::Hide).filter)
            .await
            .unwrap(),
        1
    );
    assert_eq!(
        scanned
            .listed()
            .await
            .iter()
            .map(|series| series.is_adult)
            .collect::<Vec<_>>(),
        [true, false]
    );
}

#[tokio::test]
async fn counts_a_series_marked_by_hand_even_while_age_ratings_stop_counting() {
    let scanned = Scanned::with(
        "detail-edits-adult-uncounted",
        &[
            (SERIES_01, PLAIN),
            (SERIES_02, RATED_18),
            (SERIES_03, PLAIN),
        ],
    )
    .await;
    let marked = scanned.series_named(SERIES_01).await;
    scanned
        .library
        .edit_series_details(
            marked,
            DetailEdits {
                is_marked_adult: true,
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    scanned
        .library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Blur,
            counts_age_ratings: false,
        })
        .await
        .unwrap();

    let listed = scanned.listed().await;

    assert_eq!(
        listed
            .iter()
            .map(|series| (series.title.as_str(), series.is_adult))
            .collect::<Vec<_>>(),
        [(SERIES_01, true), (SERIES_02, false), (SERIES_03, false)]
    );
    assert_eq!(
        scanned.titles(with_adult(Inclusion::Only)).await,
        [SERIES_01]
    );
    assert_eq!(
        scanned.titles(with_adult(Inclusion::Hide)).await,
        [SERIES_02, SERIES_03]
    );
    assert!(scanned.library.filter_choices().await.unwrap().rates_adult);
    let other = scanned.series_named(SERIES_03).await;
    scanned
        .library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Hide,
            counts_age_ratings: false,
        })
        .await
        .unwrap();
    assert_eq!(
        scanned
            .listed()
            .await
            .iter()
            .map(|series| series.title.as_str())
            .collect::<Vec<_>>(),
        [SERIES_02, SERIES_03]
    );
    let related = scanned
        .library
        .series_overview(other)
        .await
        .unwrap()
        .related;
    assert_eq!(
        related
            .iter()
            .map(|series| series.title.as_str())
            .collect::<Vec<_>>(),
        [SERIES_02]
    );
}

#[tokio::test]
async fn leaves_a_series_marked_by_hand_out_of_the_related_series_while_adult_series_are_hidden() {
    let scanned = Scanned::with(
        "detail-edits-related-adult",
        &[(SERIES_01, PLAIN), (SERIES_02, PLAIN)],
    )
    .await;
    let marked = scanned.series_named(SERIES_01).await;
    let other = scanned.series_named(SERIES_02).await;
    scanned
        .library
        .edit_series_details(
            marked,
            DetailEdits {
                is_marked_adult: true,
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    let related_titles = || async {
        scanned
            .library
            .series_overview(other)
            .await
            .unwrap()
            .related
            .into_iter()
            .map(|related| related.title)
            .collect::<Vec<_>>()
    };

    let shown = related_titles().await;
    scanned
        .library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Hide,
            ..AdultContent::default()
        })
        .await
        .unwrap();

    assert_eq!(shown, [SERIES_01]);
    assert_eq!(related_titles().await, Vec::<String>::new());
}

#[tokio::test]
async fn keeps_the_edits_through_a_rescan_that_changes_the_files() {
    let scanned = two_series("detail-edits-rescan").await;
    let series = scanned.series_named(SERIES_01).await;
    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                title: Some("Edited Title".to_owned()),
                tags: Some(vec!["lanterns".to_owned()]),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    let book = scanned.comics.path().join(SERIES_01).join("v09.cbz");
    write_book_with(
        &book,
        9,
        Some("<ComicInfo><Tags>harbour</Tags></ComicInfo>"),
    );

    scanned.library.rescan_folders().await.unwrap();

    let details = scanned.library.series_details(series).await.unwrap();
    assert_eq!(details.title.edited.as_deref(), Some("Edited Title"));
    assert_eq!(details.tags.edited, Some(vec!["lanterns".to_owned()]));
    assert!(
        scanned
            .titles(LibraryListing::default())
            .await
            .contains(&"Edited Title".to_owned())
    );
}

#[tokio::test]
async fn says_a_series_it_does_not_hold_is_not_in_the_library() {
    let scanned = two_series("detail-edits-missing").await;
    let elsewhere = SeriesId::try_from("0190a3e4-0000-8000-8000-00000000ffff".to_owned()).unwrap();

    let edited = scanned
        .library
        .edit_series_details(elsewhere, nothing_edited())
        .await;

    assert!(matches!(edited, Err(LibraryError::SeriesNotFound { .. })));
}

#[tokio::test]
async fn retrying_a_saved_submission_returns_its_receipt_and_keeps_an_intervening_edit() {
    let scanned = two_series("detail-edits-lost-save").await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let requested = DetailSubmission {
        editor: library.begin_detail_edit(series).await.unwrap(),
        revision: 1,
        fields: vec![DetailField::Title],
        cover: None,
        edits: DetailEdits {
            title: Some("First title".into()),
            ..nothing_edited()
        },
    };

    let (saved, duplicate) = tokio::join!(
        library.edit_series_details_undoable(None, series, requested.clone()),
        library.edit_series_details_undoable(None, series, requested.clone())
    );
    let saved = saved.unwrap().unwrap();
    assert!(Some(saved) == duplicate.unwrap());
    library
        .edit_series_details(
            series,
            DetailEdits {
                title: Some("Later title".into()),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    let retry = library
        .edit_series_details_undoable(None, series, requested)
        .await
        .unwrap()
        .unwrap();

    let details = library.series_details(series).await.unwrap();
    assert_eq!(details.title.edited.as_deref(), Some("Later title"));
    assert!(saved == retry);
}

#[tokio::test]
async fn undo_details_restores_only_fields_written_and_keeps_later_writes_on_retry() {
    let scanned = two_series("detail-edits-undo").await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let title = DetailEdits {
        title: Some("Edited\tTitle".into()),
        ..nothing_edited()
    };
    let tags_changed_while_open = Some(vec!["Trains".to_owned(), "Light".to_owned()]);
    library
        .edit_series_details(
            series,
            DetailEdits {
                tags: tags_changed_while_open.clone(),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();

    let editor = library.begin_detail_edit(series).await.unwrap();
    let undo = library
        .edit_series_details_undoable(
            None,
            series,
            DetailSubmission {
                editor,
                revision: 1,
                edits: title,
                fields: vec![DetailField::Title],
                cover: None,
            },
        )
        .await
        .unwrap()
        .unwrap();
    let saved = library.series_details(series).await.unwrap();
    assert_eq!(saved.title.edited.as_deref(), Some("Edited Title"));
    assert_eq!(saved.tags.edited, tags_changed_while_open);

    library
        .edit_series_details(
            series,
            DetailEdits {
                title: saved.title.edited,
                tags: Some(vec!["Light".into()]),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();
    assert_eq!(
        library.undo_library_change(undo).await.unwrap(),
        LibraryUndoOutcome::Restored
    );
    let restored = library.series_details(series).await.unwrap();
    assert_eq!(restored.title.edited, None);
    assert_eq!(restored.tags.edited, Some(vec!["Light".to_owned()]));

    let later = DetailEdits {
        title: Some("Edited Title".into()),
        tags: Some(vec![]),
        ..nothing_edited()
    };
    library
        .edit_series_details(series, later.clone())
        .await
        .unwrap();
    assert_eq!(
        library.undo_library_change(undo).await.unwrap(),
        LibraryUndoOutcome::Restored
    );
    let details = library.series_details(series).await.unwrap();
    assert_eq!(details.title.edited, later.title);
    assert_eq!(details.tags.edited, later.tags);
    assert!(
        library
            .edit_series_details_undoable(
                None,
                series,
                DetailSubmission {
                    editor,
                    revision: 2,
                    edits: later,
                    fields: vec![DetailField::Title],
                    cover: None,
                }
            )
            .await
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn retries_a_no_op_and_refuses_reusing_its_identity_with_different_edits() {
    let scanned = two_series("detail-edits-no-op-retry").await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let submission = DetailSubmission {
        editor: library.begin_detail_edit(series).await.unwrap(),
        revision: 1,
        fields: vec![DetailField::Title],
        cover: None,
        edits: nothing_edited(),
    };
    let later = DetailEdits {
        title: Some("Later title".into()),
        ..nothing_edited()
    };

    assert!(
        library
            .edit_series_details_undoable(None, series, submission.clone())
            .await
            .unwrap()
            .is_none()
    );
    library
        .edit_series_details(series, later.clone())
        .await
        .unwrap();
    assert!(
        library
            .edit_series_details_undoable(None, series, submission.clone())
            .await
            .unwrap()
            .is_none()
    );
    assert!(matches!(
        library
            .edit_series_details_undoable(
                None,
                series,
                DetailSubmission {
                    edits: later,
                    ..submission.clone()
                }
            )
            .await,
        Err(SeriesCoverError::Library(
            LibraryError::DetailSubmissionUnavailable
        ))
    ));
    assert_eq!(
        library
            .series_details(series)
            .await
            .unwrap()
            .title
            .edited
            .as_deref(),
        Some("Later title")
    );
    library.end_undo_session();
    assert!(matches!(
        library
            .edit_series_details_undoable(None, series, submission)
            .await,
        Err(SeriesCoverError::Library(
            LibraryError::DetailSubmissionUnavailable
        ))
    ));
}

#[tokio::test]
async fn refuses_submissions_for_another_series_or_an_evicted_editor() {
    let scanned = two_series("detail-edits-expired-editor").await;
    let library = &scanned.library;
    let series = scanned.series_named(SERIES_01).await;
    let other = scanned.series_named(SERIES_02).await;
    let request = DetailSubmission {
        editor: library.begin_detail_edit(series).await.unwrap(),
        revision: 1,
        fields: vec![DetailField::Title],
        cover: None,
        edits: DetailEdits {
            title: Some("First title".into()),
            ..nothing_edited()
        },
    };

    assert!(matches!(
        library
            .edit_series_details_undoable(None, other, request.clone())
            .await,
        Err(SeriesCoverError::Library(
            LibraryError::DetailSubmissionUnavailable
        ))
    ));
    for _ in 0..32 {
        library.begin_detail_edit(series).await.unwrap();
    }
    assert!(matches!(
        library
            .edit_series_details_undoable(None, series, request)
            .await,
        Err(SeriesCoverError::Library(
            LibraryError::DetailSubmissionUnavailable
        ))
    ));
    assert!(
        library
            .series_details(series)
            .await
            .unwrap()
            .title
            .edited
            .is_none()
    );
    assert!(
        library
            .series_details(other)
            .await
            .unwrap()
            .title
            .edited
            .is_none()
    );
}

fn edited_people(scanned: &Scanned) -> Vec<(String, String)> {
    rusqlite::Connection::open(scanned.home.path().join("library.sqlite"))
        .unwrap()
        .prepare("SELECT name, role FROM series_edit_person ORDER BY name, role")
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[tokio::test]
async fn keeps_every_other_persons_roles_when_one_person_is_removed() {
    let scanned = Scanned::with("detail-edits-roles", &[(SERIES_01, EVERY_CREDIT)]).await;
    let series = scanned.series_named(SERIES_01).await;
    let from_file = scanned
        .library
        .series_details(series)
        .await
        .unwrap()
        .people
        .from_file;

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                people: Some(
                    from_file
                        .into_iter()
                        .filter(|person| person.name != "Sample Penciller")
                        .collect(),
                ),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();

    assert_eq!(
        edited_people(&scanned),
        [
            ("Sample Colourist", "colourist"),
            ("Sample Cover Artist", "cover_artist"),
            ("Sample Editor", "editor"),
            ("Sample Inker", "inker"),
            ("Sample Inker", "writer"),
            ("Sample Letterer", "letterer"),
            ("Sample Translator", "translator"),
            ("Sample Writer", "writer"),
        ]
        .map(|(name, role)| (name.to_owned(), role.to_owned()))
    );
}

#[tokio::test]
async fn drops_only_the_role_left_out_for_a_person_with_two() {
    let scanned = Scanned::with("detail-edits-one-role", &[(SERIES_01, EVERY_CREDIT)]).await;
    let series = scanned.series_named(SERIES_01).await;
    let from_file = scanned
        .library
        .series_details(series)
        .await
        .unwrap()
        .people
        .from_file;

    scanned
        .library
        .edit_series_details(
            series,
            DetailEdits {
                people: Some(
                    from_file
                        .into_iter()
                        .map(|kept| {
                            if kept.name == "Sample Inker" {
                                person("Sample Inker", &[CreditRole::Inker])
                            } else {
                                kept
                            }
                        })
                        .collect(),
                ),
                ..nothing_edited()
            },
        )
        .await
        .unwrap();

    assert_eq!(
        edited_people(&scanned),
        [
            ("Sample Colourist", "colourist"),
            ("Sample Cover Artist", "cover_artist"),
            ("Sample Editor", "editor"),
            ("Sample Inker", "inker"),
            ("Sample Letterer", "letterer"),
            ("Sample Penciller", "penciller"),
            ("Sample Translator", "translator"),
            ("Sample Writer", "writer"),
        ]
        .map(|(name, role)| (name.to_owned(), role.to_owned()))
    );
}
