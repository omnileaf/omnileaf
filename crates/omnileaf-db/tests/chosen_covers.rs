//! A chosen cover is shown by every list, and its picture is kept exactly as long as a series shows it.
#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

#[expect(
    dead_code,
    reason = "these tests take only the store's clock, never its reading helpers"
)]
mod store_support;
mod support;

use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use omnileaf_db::{
    Error,
    adult_content::AdultHiding,
    catalog::{
        BookDetails, BookFile, BookPerson, NewRoot, NewSeries, PageRequest, PageSize, PersonRole,
        RelatedSeriesWanted, RootId, RootKind, RootLocator, ScannedBook, SearchText, SeriesCover,
        SeriesFilter, SeriesListing, SeriesOrder, SeriesSearch, SeriesSort, add_root,
        person_series, record_scanned_books, related_series, remove_book_files,
        remove_books_without_files, search_chapters, search_page, series_overview, series_page,
    },
    history::{HistoryOf, history_page},
    limits::MAX_COVER_PICTURE_BYTES,
    store::{
        Continuity, CoverOrigin, CoverPicture, LibraryUndo, RestoredChange, SeriesCoverChange,
        SeriesEditKey, SeriesEdits, SessionPlace, Store, cover_picture,
        portable_backup::{BackupMaking, PortableBackup},
    },
};
use omnileaf_sync_proto::{
    BookId, ChosenCover, CoverPlacement, Fingerprint, ImageEntry, PictureName, SeriesId, Value,
};
use proptest::{collection::vec, prelude::*, sample::select};
use store_support::{FakeClock, NOW_UNIX_MS, open_store};
use support::ScratchFolder;

const ADDED_AT_MS: i64 = 1_790_000_000_000;
const SERIES: [&str; 3] = ["Lantern Keepers", "Harbour Gate", "Market Square"];
const WRITER: &str = "Sample Writer";
const TAG: &str = "storms";

struct Library {
    store: Store,
    root: RootId,
    folder: ScratchFolder,
}

impl Library {
    async fn open(name: &str) -> Self {
        let folder = ScratchFolder::new(name);
        let store = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
        let root = NewRoot {
            kind: RootKind::Linked,
            locator: RootLocator::Path(PathBuf::from("/media/Sample Library")),
            added_at_ms: ADDED_AT_MS,
        };
        let root = store
            .database()
            .write(move |transaction| add_root(transaction, &root))
            .await
            .unwrap();
        let library = Self {
            store,
            root,
            folder,
        };
        for name in SERIES {
            library.scan(name, 100).await;
        }
        library
    }

    async fn scan(&self, series: &str, size_bytes: u64) {
        let scanned = ScannedBook {
            series: NewSeries::local(series, ADDED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: fingerprint(series),
            title: format!("{series} 01"),
            added_at_ms: ADDED_AT_MS,
            page_count: 20,
            details: Some(BookDetails {
                people: vec![BookPerson {
                    role: PersonRole::Writer,
                    name: WRITER.to_owned(),
                }],
                tags: vec![TAG.to_owned()],
                ..BookDetails::default()
            }),
            file: BookFile {
                root: self.root,
                location: location_of(series),
                size_bytes,
                modified_at_ms: ADDED_AT_MS,
            },
            numbering: None,
            name_language: None,
        };
        self.store
            .database()
            .write(move |transaction| record_scanned_books(transaction, &[scanned]))
            .await
            .unwrap();
    }

    async fn take_away(&self, series: &str) {
        let (root, book, file) = (self.root, book_of(series), location_of(series));
        self.store
            .database()
            .write(move |transaction| {
                remove_book_files(transaction, root, &[file])?;
                remove_books_without_files(transaction, &[book])?;
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn choose(&self, series: &str, jpeg: &[u8]) {
        let (series, picture) = (id_of(series), picture(jpeg));
        self.store
            .write(move |writer| writer.choose_series_cover(series, CoverOrigin::Picture, &picture))
            .await
            .unwrap();
    }

    async fn use_original(&self, series: &str) {
        let series = id_of(series);
        self.store
            .write(move |writer| writer.use_original_cover(series))
            .await
            .unwrap();
    }

    async fn read_first_page(&self, series: &str) {
        let place = SessionPlace {
            book: book_of(series),
            page: 3,
            page_count: 20,
            utc_offset_minutes: 0,
        };
        self.store
            .write(move |writer| {
                writer.record_reading(&place, Continuity::AfterBreak)?;
                writer.set_position(place.book, place.page)
            })
            .await
            .unwrap();
    }

    /// The pictures shown, by the title of their series, leaving out the series shown by their own files.
    async fn shown(&self) -> BTreeMap<String, PictureName> {
        self.listed(SeriesOrder::Title)
            .await
            .into_iter()
            .filter_map(|(title, cover)| match cover {
                Some(SeriesCover::Chosen(picture)) => Some((title, picture)),
                Some(SeriesCover::Of(_)) | None => None,
            })
            .collect()
    }

    async fn listed(&self, order: SeriesOrder) -> Vec<(String, Option<SeriesCover>)> {
        self.store
            .database()
            .read(move |connection| {
                let listing = SeriesListing::unfiltered(SeriesSort::ascending(order));
                Ok(series_page(connection, &listing, &first_page())?
                    .items
                    .into_iter()
                    .map(|series| (series.title, series.cover))
                    .collect())
            })
            .await
            .unwrap()
    }

    /// The pictures kept, read as the thumbnails read them.
    async fn kept(&self) -> BTreeSet<Vec<u8>> {
        self.store
            .database()
            .read(|connection| {
                let names: Vec<Vec<u8>> = connection
                    .prepare("SELECT name FROM series_cover_picture")?
                    .query_map([], |row| row.get(0))?
                    .collect::<Result<_, _>>()?;
                let mut pictures = BTreeSet::new();
                for name in names {
                    let name = PictureName::try_from(name.as_slice()).unwrap();
                    pictures.extend(cover_picture(connection, name)?);
                }
                Ok(pictures)
            })
            .await
            .unwrap()
    }

    async fn registers(&self) -> Vec<Vec<u8>> {
        self.store
            .database()
            .read(|connection| {
                Ok(connection
                    .prepare(
                        "SELECT value FROM sync_register
                         WHERE entity = 'series' AND field = 'cover' ORDER BY id",
                    )?
                    .query_map([], |row| row.get(0))?
                    .collect::<Result<_, _>>()?)
            })
            .await
            .unwrap()
    }

    /// Takes a cover another device chose later than anything here, whose picture stays there.
    async fn receive(&self, series: &str, value: Value) {
        self.receive_at(series, value, i64::MAX).await;
    }

    async fn receive_at(&self, series: &str, value: Value, clock: i64) {
        let series = id_of(series);
        self.store
            .database()
            .write(move |transaction| {
                transaction.execute(
                    "INSERT OR REPLACE INTO sync_register
                        (profile, entity, id, field, class, hlc, node, seq, value)
                     VALUES (?1, 'series', ?2, 'cover', 'lww', ?3, zeroblob(16), 1, ?4)",
                    (
                        omnileaf_sync_proto::ProfileId::shared().as_bytes(),
                        series.as_bytes(),
                        clock,
                        value.to_cbor(),
                    ),
                )?;
                Ok(())
            })
            .await
            .unwrap();
        self.store.rebuild_projections().await.unwrap();
    }
}

fn fingerprint(series: &str) -> Fingerprint {
    Fingerprint::pmf1(series.bytes().zip(0..).map(|(byte, crc32)| ImageEntry {
        crc32,
        size: u64::from(byte),
    }))
    .unwrap()
}

fn book_of(series: &str) -> BookId {
    BookId::local(&fingerprint(series))
}

fn id_of(series: &str) -> SeriesId {
    SeriesId::local(series).unwrap()
}

fn location_of(series: &str) -> PathBuf {
    Path::new(series).join("v01.cbz")
}

fn picture(jpeg: &[u8]) -> CoverPicture {
    CoverPicture::new(jpeg.to_vec()).unwrap()
}

fn name_of(jpeg: &[u8]) -> PictureName {
    PictureName::of(jpeg)
}

fn first_page() -> PageRequest {
    PageRequest {
        after: None,
        size: PageSize::try_from(50).unwrap(),
    }
}

fn showing<const N: usize>(covers: [(&str, &[u8]); N]) -> BTreeMap<String, PictureName> {
    covers
        .map(|(series, jpeg)| (series.to_owned(), name_of(jpeg)))
        .into()
}

fn keeping<const N: usize>(pictures: [&[u8]; N]) -> BTreeSet<Vec<u8>> {
    pictures.map(<[u8]>::to_vec).into()
}

#[tokio::test]
async fn every_list_of_series_shows_the_cover_chosen() {
    let library = Library::open("chosen-cover-lists").await;
    let [chosen, other, _] = SERIES;
    library.read_first_page(chosen).await;
    library.choose(chosen, b"cover").await;

    let mut shown = Vec::new();
    for order in [
        SeriesOrder::Title,
        SeriesOrder::DateAdded,
        SeriesOrder::LastRead,
        SeriesOrder::LastUpdated,
        SeriesOrder::UnreadCount,
        SeriesOrder::TimeLeft,
    ] {
        let listed = library.listed(order).await;
        assert!(
            listed
                .iter()
                .filter(|(title, _)| title != chosen)
                .all(|(_, cover)| matches!(cover, Some(SeriesCover::Of(_)))),
            "{order:?}"
        );
        shown.extend(
            listed
                .into_iter()
                .filter(|(title, _)| title == chosen)
                .map(|(_, cover)| (format!("{order:?}"), cover)),
        );
    }
    let more = library
        .store
        .database()
        .read(move |connection| {
            let wanted = RelatedSeriesWanted {
                limit: 10,
                leaves_out_adult: false,
                counts_age_ratings: false,
            };
            let search = SeriesSearch {
                text: SearchText::parse("lantern")?.unwrap(),
                filter: SeriesFilter::NONE,
            };
            let request = first_page();
            let hiding = AdultHiding::default();
            let mut covers = Vec::new();
            let of_person = person_series(connection, WRITER, hiding)?;
            covers.extend(
                of_person
                    .into_iter()
                    .filter(|series| series.title == chosen)
                    .map(|series| ("person", series.cover)),
            );
            let related = related_series(connection, id_of(other), wanted)?;
            covers.extend(
                related
                    .into_iter()
                    .filter(|series| series.title == chosen)
                    .map(|series| ("related", series.cover)),
            );
            let found = search_page(connection, &search, &request)?;
            covers.extend(
                found
                    .items
                    .into_iter()
                    .map(|series| ("search", series.cover)),
            );
            let hits = search_chapters(connection, &search, &request)?;
            covers.extend(hits.items.into_iter().map(|hit| ("chapters", hit.cover)));
            let overview = series_overview(connection, id_of(chosen))?.unwrap();
            assert!(overview.folder.is_some());
            covers.push(("overview", overview.cover));
            for (name, of) in [
                ("history", HistoryOf::Everything),
                ("unfinished", HistoryOf::Unfinished),
            ] {
                let page = history_page(connection, &of, &request, hiding)?;
                covers.extend(page.items.into_iter().map(|entry| (name, entry.cover)));
            }
            Ok(covers)
        })
        .await
        .unwrap();

    let expected = Some(SeriesCover::Chosen(name_of(b"cover")));
    assert_eq!(shown.len(), 6);
    assert!(
        shown.iter().all(|(_, cover)| *cover == expected),
        "{shown:?}"
    );
    assert_eq!(
        more,
        [
            "person",
            "related",
            "search",
            "chapters",
            "overview",
            "history",
            "unfinished"
        ]
        .map(|list| (list, expected))
    );
}

#[tokio::test]
async fn keeps_only_the_picture_shown_when_another_is_chosen() {
    let library = Library::open("chosen-cover-replaced").await;

    library.choose(SERIES[0], b"first").await;
    library.choose(SERIES[0], b"second").await;

    assert_eq!(library.shown().await, showing([(SERIES[0], b"second")]));
    assert_eq!(library.kept().await, keeping([b"second"]));
}

#[tokio::test]
async fn keeps_a_picture_two_series_show_until_neither_does() {
    let library = Library::open("chosen-cover-shared").await;
    library.choose(SERIES[0], b"shared").await;
    library.choose(SERIES[1], b"shared").await;

    library.use_original(SERIES[0]).await;
    let after_one = (library.shown().await, library.kept().await);
    library.use_original(SERIES[1]).await;

    assert_eq!(
        after_one,
        (showing([(SERIES[1], b"shared")]), keeping([b"shared"]))
    );
    assert_eq!(library.shown().await, BTreeMap::new());
    assert_eq!(library.kept().await, BTreeSet::new());
}

#[tokio::test]
async fn writes_nothing_for_a_cover_that_is_shown_already() {
    let library = Library::open("chosen-cover-same").await;
    library.use_original(SERIES[0]).await;
    let untouched = library.registers().await;
    library.choose(SERIES[0], b"cover").await;
    let changes = library.store.subscribe();

    library.choose(SERIES[0], b"cover").await;

    assert_eq!(untouched, Vec::<Vec<u8>>::new());
    assert!(changes.is_empty());
    assert_eq!(library.kept().await, keeping([b"cover"]));
}

#[tokio::test]
async fn leaves_nothing_behind_when_the_write_fails_after_the_cover_was_chosen() {
    let library = Library::open("chosen-cover-failed").await;
    library.choose(SERIES[0], b"first").await;

    let failed = library
        .store
        .write(|writer| {
            let second = picture(b"second");
            writer.choose_series_cover(id_of(SERIES[0]), CoverOrigin::Picture, &second)?;
            Err::<(), _>(Error::JobPanicked)
        })
        .await;

    assert!(failed.is_err());
    assert_eq!(library.shown().await, showing([(SERIES[0], b"first")]));
    assert_eq!(library.kept().await, keeping([b"first"]));
}

#[tokio::test]
async fn keeps_the_cover_through_changed_and_returning_files_and_a_restart() {
    let library = Library::open("chosen-cover-files").await;
    library.choose(SERIES[0], b"cover").await;
    let expected = showing([(SERIES[0], b"cover")]);

    library.scan(SERIES[0], 200).await;
    assert_eq!(library.shown().await, expected);
    library.take_away(SERIES[0]).await;
    assert_eq!(library.shown().await, BTreeMap::new());
    library.store.rebuild_projections().await.unwrap();
    library.scan(SERIES[0], 100).await;
    assert_eq!(library.shown().await, expected);
    let Library { store, folder, .. } = library;
    drop(store);

    let again = open_store(&folder, FakeClock::at(NOW_UNIX_MS));
    let stored = again
        .database()
        .read(|connection| cover_picture(connection, name_of(b"cover")))
        .await
        .unwrap();
    assert_eq!(stored, Some(b"cover".to_vec()));
}

#[tokio::test]
async fn shows_the_cover_of_a_series_whose_files_are_found_after_it_was_chosen() {
    const FOUND_LATER: &str = "Sample Series Found Later";
    let library = Library::open("chosen-cover-before-files").await;
    library.choose(FOUND_LATER, b"cover").await;

    library.scan(FOUND_LATER, 100).await;

    assert_eq!(library.shown().await, showing([(FOUND_LATER, b"cover")]));
}

#[tokio::test]
async fn shows_a_cover_from_another_device_once_its_picture_is_here() {
    let library = Library::open("chosen-cover-received").await;
    let received = Value::from(ChosenCover::Picture(name_of(b"cover")));

    library.receive(SERIES[0], received).await;
    let without_picture = library.shown().await;
    library.choose(SERIES[1], b"cover").await;

    assert_eq!(without_picture, BTreeMap::new());
    assert_eq!(
        library.shown().await,
        showing([(SERIES[0], b"cover"), (SERIES[1], b"cover")])
    );
}

/// A cover with what a later version adds at its end.
fn with_later_items(cover: ChosenCover) -> Value {
    let mut items = match Value::from(cover) {
        Value::List(items) => Some(items),
        _ => None,
    }
    .unwrap();
    items.extend([Value::Bytes(vec![7; 32]), Value::Bytes(vec![9; 32])]);
    Value::List(items)
}

#[tokio::test]
async fn goes_on_showing_a_cover_a_later_version_added_to_and_keeps_its_picture() {
    let library = Library::open("chosen-cover-added-to").await;
    let page = ChosenCover::Page {
        book: book_of(SERIES[1]),
        index: 2,
        placement: CoverPlacement::new(0, 0, 500_000).unwrap(),
        picture: name_of(b"page"),
    };
    library.choose(SERIES[0], b"picked").await;
    library.choose(SERIES[1], b"page").await;
    let (picked, page) = (
        with_later_items(ChosenCover::Picture(name_of(b"picked"))),
        with_later_items(page),
    );

    library.receive(SERIES[0], picked.clone()).await;
    library.receive(SERIES[1], page.clone()).await;

    assert_eq!(
        library.shown().await,
        showing([(SERIES[0], b"picked"), (SERIES[1], b"page")])
    );
    assert_eq!(library.kept().await, keeping([b"picked", b"page"]));
    let held: BTreeSet<_> = library.registers().await.into_iter().collect();
    assert_eq!(held, BTreeSet::from([picked.to_cbor(), page.to_cbor()]));
}

#[tokio::test]
async fn choosing_the_cover_shown_leaves_what_a_later_version_added_to_it() {
    let library = Library::open("chosen-cover-added-to-again").await;
    let picked = with_later_items(ChosenCover::Picture(name_of(b"cover")));
    library.receive_at(SERIES[0], picked.clone(), 1).await;

    library.choose(SERIES[0], b"cover").await;
    let after_the_same = library.registers().await;
    library.choose(SERIES[0], b"another").await;

    assert_eq!(after_the_same, [picked.to_cbor()]);
    assert_eq!(library.shown().await, showing([(SERIES[0], b"another")]));
}

#[tokio::test]
async fn keeps_no_picture_of_a_choice_a_later_one_wins_over() {
    let library = Library::open("chosen-cover-outdone").await;
    let later = Value::from(ChosenCover::Picture(name_of(b"later")));
    library.receive(SERIES[0], later.clone()).await;

    library.choose(SERIES[0], b"mine").await;

    assert_eq!(library.registers().await, [later.to_cbor()]);
    assert_eq!(library.kept().await, BTreeSet::new());
}

#[tokio::test]
async fn leaves_a_kind_of_cover_it_does_not_know_unshown_and_as_it_is() {
    let library = Library::open("chosen-cover-unknown").await;
    let unknown = Value::List(vec![Value::Unsigned(2), Value::Text("later".to_owned())]);

    library.receive(SERIES[0], unknown.clone()).await;

    assert_eq!(library.shown().await, BTreeMap::new());
    assert_eq!(library.registers().await, [unknown.to_cbor()]);
}

#[tokio::test]
async fn lets_go_of_every_chosen_cover_when_a_backup_without_them_is_restored() {
    let library = Library::open("chosen-cover-restore").await;
    let making = BackupMaking {
        app_version: "1.0.0".to_owned(),
        device: "Sample Device".to_owned(),
        made_at_ms: NOW_UNIX_MS,
        utc_offset_minutes: 0,
        tells_counts: true,
    };
    let exported = library
        .store
        .export_backup(making, Vec::new())
        .await
        .unwrap();
    library.choose(SERIES[0], b"cover").await;

    let backup = PortableBackup::read(exported.out.as_slice()).unwrap();
    library.store.restore_backup(backup).await.unwrap();

    assert_eq!(library.shown().await, BTreeMap::new());
    assert_eq!(library.kept().await, BTreeSet::new());
}

fn chosen(jpeg: &[u8]) -> SeriesCoverChange {
    SeriesCoverChange::Chosen(CoverOrigin::Picture, picture(jpeg))
}

impl Library {
    async fn change(&self, series: &str, change: SeriesCoverChange) -> Option<LibraryUndo> {
        let series = id_of(series);
        self.store
            .write(move |writer| writer.change_series_cover_undoable(series, &change))
            .await
            .unwrap()
    }

    async fn undo(&self, undo: LibraryUndo) -> RestoredChange {
        self.store
            .write(move |writer| writer.restore(&undo))
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn undoing_a_change_shows_what_was_there_before() {
    let library = Library::open("chosen-cover-undo").await;
    let first = library.change(SERIES[0], chosen(b"first")).await.unwrap();
    let second = library.change(SERIES[0], chosen(b"second")).await.unwrap();
    assert_eq!(library.kept().await, keeping([b"second"]));

    let to_the_first = library.undo(second).await;
    assert_eq!(library.shown().await, showing([(SERIES[0], b"first")]));
    assert_eq!(library.kept().await, keeping([b"first"]));
    let cleared = library.change(SERIES[0], SeriesCoverChange::Original).await;
    assert_eq!(library.kept().await, BTreeSet::new());
    let to_the_first_again = library.undo(cleared.unwrap()).await;

    assert_eq!(
        [to_the_first, to_the_first_again],
        [RestoredChange::Restored; 2]
    );
    assert_eq!(library.shown().await, showing([(SERIES[0], b"first")]));
    assert_eq!(library.kept().await, keeping([b"first"]));
    assert_eq!(library.undo(first).await, RestoredChange::Unavailable);
}

#[tokio::test]
async fn undoing_the_first_change_shows_the_original_and_keeps_nothing() {
    let library = Library::open("chosen-cover-undo-first").await;
    let first = library.change(SERIES[0], chosen(b"first")).await.unwrap();

    assert_eq!(library.undo(first).await, RestoredChange::Restored);

    assert_eq!(library.shown().await, BTreeMap::new());
    assert_eq!(library.kept().await, BTreeSet::new());
}

#[tokio::test]
async fn undoing_a_change_puts_back_what_a_later_version_added_to_the_cover() {
    let library = Library::open("cover-undo-added-to").await;
    let added_to = with_later_items(ChosenCover::Picture(name_of(b"first")));
    for (change, changed) in [
        (chosen(b"second"), showing([(SERIES[0], b"second")])),
        (SeriesCoverChange::Original, BTreeMap::new()),
    ] {
        library.choose(SERIES[0], b"first").await;
        library.receive_at(SERIES[0], added_to.clone(), 1).await;

        let undo = library.change(SERIES[0], change).await.unwrap();
        assert_eq!(library.shown().await, changed);
        library.undo(undo).await;

        assert_eq!(library.registers().await, [added_to.to_cbor()]);
        assert_eq!(library.shown().await, showing([(SERIES[0], b"first")]));
        assert_eq!(library.kept().await, keeping([b"first"]));
    }
}

#[tokio::test]
async fn choosing_a_cover_whose_picture_was_not_here_shows_it_and_can_be_undone() {
    let library = Library::open("cover-brought").await;
    let cover = with_later_items(ChosenCover::Picture(name_of(b"cover")));
    for series in &SERIES[..2] {
        library.receive_at(series, cover.clone(), 1).await;
    }
    assert_eq!(library.shown().await, BTreeMap::new());

    let undo = library.change(SERIES[0], chosen(b"cover")).await.unwrap();
    let after_choosing = library.shown().await;
    let outcome = library.undo(undo.clone()).await;

    assert!(!undo.is_empty());
    assert_eq!(
        after_choosing,
        showing([(SERIES[0], b"cover"), (SERIES[1], b"cover")])
    );
    assert_eq!(outcome, RestoredChange::Restored);
    assert_eq!(library.shown().await, BTreeMap::new());
    assert_eq!(library.kept().await, BTreeSet::new());
    assert_eq!(
        library.registers().await,
        [cover.to_cbor(), cover.to_cbor()]
    );
    assert_eq!(library.undo(undo).await, RestoredChange::Unavailable);
}

#[tokio::test]
async fn keeps_a_brought_picture_chosen_for_another_series_since() {
    let waiting = Value::from(ChosenCover::Picture(name_of(b"cover")));
    for (case, waiting_series) in [("new", &SERIES[..1]), ("again", &SERIES[..2])] {
        let library = Library::open(&format!("cover-brought-shared-{case}")).await;
        for series in waiting_series {
            library.receive_at(series, waiting.clone(), 1).await;
        }
        let brought = library.change(SERIES[0], chosen(b"cover")).await.unwrap();
        library.change(SERIES[1], chosen(b"other")).await.unwrap();
        let shared = library.change(SERIES[1], chosen(b"cover")).await.unwrap();

        let while_shared = library.undo(brought.clone()).await;
        let (shown, kept) = (library.shown().await, library.kept().await);
        library.undo(shared).await;
        let once_alone = library.undo(brought).await;

        assert_eq!(while_shared, RestoredChange::Unavailable, "{case}");
        assert_eq!(
            shown,
            showing([(SERIES[0], b"cover"), (SERIES[1], b"cover")]),
            "{case}"
        );
        assert_eq!(kept, keeping([b"cover"]), "{case}");
        assert_eq!(once_alone, RestoredChange::Restored, "{case}");
        assert_eq!(library.shown().await, showing([(SERIES[1], b"other")]));
        assert_eq!(library.kept().await, keeping([b"other"]), "{case}");
    }
}

#[tokio::test]
async fn leaves_a_later_cover_alone_when_a_brought_picture_is_undone() {
    let library = Library::open("cover-brought-overtaken").await;
    let cover = Value::from(ChosenCover::Picture(name_of(b"cover")));
    library.receive_at(SERIES[0], cover, 1).await;
    let brought = library.change(SERIES[0], chosen(b"cover")).await.unwrap();
    library.change(SERIES[0], chosen(b"later")).await.unwrap();

    assert_eq!(library.undo(brought).await, RestoredChange::Unavailable);
    assert_eq!(library.shown().await, showing([(SERIES[0], b"later")]));
}

#[tokio::test]
async fn leaves_a_later_change_alone_when_an_earlier_one_is_undone() {
    let library = Library::open("chosen-cover-undo-late").await;
    library.choose(SERIES[0], b"first").await;
    let second = library.change(SERIES[0], chosen(b"second")).await.unwrap();
    library.choose(SERIES[0], b"third").await;

    assert_eq!(library.undo(second).await, RestoredChange::Unavailable);

    assert_eq!(library.shown().await, showing([(SERIES[0], b"third")]));
    assert_eq!(library.kept().await, keeping([b"third"]));
}

#[tokio::test]
async fn offers_no_undo_for_a_cover_shown_already_and_none_for_a_series_without_books() {
    let library = Library::open("chosen-cover-undo-same").await;
    library.choose(SERIES[0], b"cover").await;

    let same = library.change(SERIES[0], chosen(b"cover")).await.unwrap();
    let original = library.change(SERIES[1], SeriesCoverChange::Original).await;
    let unknown = library
        .change("Sample Series Unknown", chosen(b"cover"))
        .await;

    assert!(same.is_empty() && original.unwrap().is_empty());
    assert!(unknown.is_none());
    assert_eq!(library.shown().await, showing([(SERIES[0], b"cover")]));
}

#[tokio::test]
async fn changes_a_cover_and_other_details_at_once_and_takes_them_back_at_once() {
    let library = Library::open("chosen-cover-undo-details").await;
    library.choose(SERIES[0], b"first").await;
    let series = id_of(SERIES[0]);

    let undo = library
        .store
        .write(move |writer| {
            let edits = SeriesEdits {
                title: Some("Sample Series Renamed".to_owned()),
                ..SeriesEdits::default()
            };
            let fields = [SeriesEditKey::Title(series)];
            writer.edit_series_undoable(series, edits, &fields, Some(&chosen(b"second")))
        })
        .await
        .unwrap();
    let changed = library.shown().await;
    let restored = library.undo(undo.unwrap()).await;

    assert_eq!(changed, showing([("Sample Series Renamed", b"second")]));
    assert_eq!(restored, RestoredChange::Restored);
    assert_eq!(library.shown().await, showing([(SERIES[0], b"first")]));
}

#[tokio::test]
async fn undoing_other_details_keeps_no_picture_of_a_cover_they_left_alone() {
    let library = Library::open("chosen-cover-undo-unchanged").await;
    library.choose(SERIES[0], b"first").await;
    let series = id_of(SERIES[0]);
    let undo = library
        .store
        .write(move |writer| {
            let edits = SeriesEdits {
                title: Some("Sample Series Renamed".to_owned()),
                ..SeriesEdits::default()
            };
            let fields = [SeriesEditKey::Title(series)];
            writer.edit_series_undoable(series, edits, &fields, Some(&chosen(b"first")))
        })
        .await
        .unwrap();
    library.use_original(SERIES[0]).await;

    let restored = library.undo(undo.unwrap()).await;

    assert_eq!(restored, RestoredChange::Restored);
    assert_eq!(library.kept().await, BTreeSet::new());
}

#[tokio::test]
async fn tells_whether_a_listed_page_is_still_that_page() {
    let library = Library::open("chosen-cover-page").await;
    let [first, second] = [SERIES[0], SERIES[1]];
    let asked = |series: &'static str, book: &'static str, rev: u32| {
        library
            .store
            .write(move |writer| writer.still_holds_page(id_of(series), book_of(book), rev))
    };
    let listed = asked(first, first, 1).await.unwrap();
    let of_another_series = asked(second, first, 1).await.unwrap();

    library.scan(first, 200).await;
    let changed = [
        asked(first, first, 1).await.unwrap(),
        asked(first, first, 2).await.unwrap(),
    ];
    library.take_away(first).await;
    let gone = asked(first, first, 2).await.unwrap();

    assert_eq!((listed, of_another_series), (true, false));
    assert_eq!((changed, gone), ([false, true], false));
}

#[test]
fn refuses_a_picture_of_a_size_it_does_not_keep() {
    let sizes = [0, 1, MAX_COVER_PICTURE_BYTES, MAX_COVER_PICTURE_BYTES + 1];

    let is_taken = sizes.map(|bytes| CoverPicture::new(vec![0; bytes]).is_ok());

    assert_eq!(is_taken, [false, true, true, false]);
}

#[derive(Clone, Debug)]
enum Step {
    Choose(usize, u8),
    ChoosePage(usize, u8),
    UseOriginal(usize),
    TakeAway(usize),
    Scan(usize),
    Rebuild,
}

fn step() -> impl Strategy<Value = Step> {
    let series = || select(vec![0_usize, 1, 2]);
    prop_oneof![
        3 => (series(), 0_u8..4).prop_map(|(series, picture)| Step::Choose(series, picture)),
        2 => (series(), 0_u8..4).prop_map(|(series, picture)| Step::ChoosePage(series, picture)),
        2 => series().prop_map(Step::UseOriginal),
        1 => series().prop_map(Step::TakeAway),
        1 => series().prop_map(Step::Scan),
        1 => Just(Step::Rebuild),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(24))]

    #[test]
    fn keeps_exactly_the_pictures_chosen_last(steps in vec(step(), 1..14)) {
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
        runtime.block_on(async {
            let library = Library::open("chosen-cover-steps").await;
            let mut chosen: BTreeMap<&str, [u8; 1]> = BTreeMap::new();
            let mut present: BTreeSet<&str> = SERIES.into();
            for step in steps {
                match step {
                    Step::Choose(series, number) => {
                        library.choose(SERIES[series], &[number]).await;
                        chosen.insert(SERIES[series], [number]);
                    }
                    Step::ChoosePage(series, number) => {
                        let origin = CoverOrigin::Page {
                            book: book_of(SERIES[series]),
                            index: number.into(),
                            placement: CoverPlacement::new(0, 0, 500_000).unwrap(),
                        };
                        library
                            .store
                            .write(move |writer| {
                                let picture = picture(&[number]);
                                writer.choose_series_cover(id_of(SERIES[series]), origin, &picture)
                            })
                            .await
                            .unwrap();
                        chosen.insert(SERIES[series], [number]);
                    }
                    Step::UseOriginal(series) => {
                        library.use_original(SERIES[series]).await;
                        chosen.remove(SERIES[series]);
                    }
                    Step::TakeAway(series) => {
                        library.take_away(SERIES[series]).await;
                        present.remove(SERIES[series]);
                    }
                    Step::Scan(series) => {
                        library.scan(SERIES[series], 100).await;
                        present.insert(SERIES[series]);
                    }
                    Step::Rebuild => library.store.rebuild_projections().await.unwrap(),
                }
                let shown: BTreeMap<String, PictureName> = chosen
                    .iter()
                    .filter(|(series, _)| present.contains(*series))
                    .map(|(series, jpeg)| ((*series).to_owned(), name_of(jpeg)))
                    .collect();
                let kept: BTreeSet<Vec<u8>> = chosen.values().map(|jpeg| jpeg.to_vec()).collect();
                prop_assert_eq!(library.shown().await, shown);
                prop_assert_eq!(library.kept().await, kept);
            }
            Ok(())
        })?;
    }
}
