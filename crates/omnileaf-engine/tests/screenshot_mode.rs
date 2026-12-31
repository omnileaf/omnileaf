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

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

use books::write_book_with;
use omnileaf_engine::{
    AdultContent, AdultTreatment, Clock, DetailEdits, FolderId, FolderKind, FoundDetail, HistoryOf,
    Inclusion, LabelChanges, Library, LibraryListing, LibrarySearch, LibrarySort, LibrarySortBy,
    ListedTitles, ProbedFormat, ReadingArrival, RescanOutcome, ResourceRouter, SeriesBookListing,
    ShareLookup, SortDirection, StandInKind, StandInsAsked, UnreachableShare, UtcOffset,
};
use support::{NOW_UNIX_MS, ScratchFolder};

const SHOWN: &str = "Sample Series 01";
const RATED: &str = "Sample Forbidden Tale";
const MARKED: &str = "Sample Series 03";
const OTHER: &str = "Sample Series 04";
const RATED_ONLY: &str = "Sample Rated Tale";
const MARKED_ONLY: &str = "Sample Series 12";
const PLAIN_WRITER: &str = "<ComicInfo><Writer>Pat Writer</Writer><Tags>shared</Tags>
    <LanguageISO>en</LanguageISO></ComicInfo>";
const RATED_18: &str = "<ComicInfo><Writer>Pat Writer</Writer><AgeRating>R18+</AgeRating>
    <Tags>forbidden</Tags><LanguageISO>fr</LanguageISO><Manga>Yes</Manga></ComicInfo>";
const MINUTE_MS: u64 = 60_000;

struct NoShares;

impl ShareLookup for NoShares {
    fn unreachable_share(
        &self,
        _folder: &Path,
    ) -> impl Future<Output = Option<UnreachableShare>> + Send {
        std::future::ready(None)
    }
}

#[derive(Clone)]
struct SteppedClock(Arc<AtomicU64>);

impl Clock for SteppedClock {
    fn now_unix_ms(&self) -> u64 {
        self.0.load(Ordering::Relaxed)
    }
}

#[derive(Debug, PartialEq, Eq)]
struct Seen {
    listed: Vec<String>,
    series_count: u32,
    found: Vec<String>,
    found_count: u32,
    chapters_found: Vec<String>,
    chapters_count: Option<u32>,
    folder_count: u32,
    group_counts: Vec<(String, u32)>,
    group_series: Vec<(String, u32, usize)>,
    writers: Vec<(String, u32)>,
    writer_series: Vec<(String, u32, usize)>,
    history: Vec<String>,
    continue_reading: Vec<String>,
    books_read: Vec<String>,
    series_read: Vec<String>,
    books_opened: u32,
    read_seconds: u32,
    read_between: u32,
    days_in_a_row: u32,
    adult_book_reads: Vec<(bool, u32, bool)>,
    creator_series: Vec<String>,
    suggestion: Option<String>,
}

struct Scanned {
    library: Library,
    router: ResourceRouter,
    clock: SteppedClock,
    comics: ScratchFolder,
    adult_books: Vec<omnileaf_engine::BookId>,
    _home: ScratchFolder,
    _cache: ScratchFolder,
}

impl Scanned {
    async fn read_in_every_series(name: &str) -> Self {
        Self::read_in(name, &[SHOWN, RATED, MARKED, OTHER]).await
    }

    async fn read_in(name: &str, read: &[&str]) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let series = [
            (SHOWN, PLAIN_WRITER, SHOWN.to_owned()),
            (RATED, RATED_18, format!("Hidden/{RATED}")),
            (MARKED, PLAIN_WRITER, MARKED.to_owned()),
            (OTHER, PLAIN_WRITER, format!("Imprint/{OTHER}")),
        ];
        for (seed, (_, comic_info, path)) in (1..).zip(&series) {
            let book = comics.path().join(path).join("v01.cbz");
            write_book_with(&book, seed, Some(comic_info));
        }
        let home = ScratchFolder::new(&format!("{name}-home"));
        let clock = SteppedClock(Arc::new(AtomicU64::new(NOW_UNIX_MS)));
        let library = Library::open(home.path().to_path_buf(), clock.clone())
            .await
            .unwrap();
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let router = ResourceRouter::open(cache.path()).unwrap();
        let mut scanned = Self {
            library,
            router,
            clock,
            comics,
            adult_books: Vec::new(),
            _home: home,
            _cache: cache,
        };
        let marked = scanned.series_named(MARKED).await;
        scanned
            .library
            .edit_series_details(
                marked,
                DetailEdits {
                    title: None,
                    people: None,
                    tags: None,
                    summary: None,
                    is_marked_adult: true,
                },
            )
            .await
            .unwrap();
        for title in read {
            let book = scanned.read(title).await;
            if [RATED, MARKED].contains(title) {
                scanned.adult_books.push(book);
            }
        }
        scanned
    }

    async fn linked_folder(&self) -> FolderId {
        self.library
            .folders(None)
            .await
            .unwrap()
            .folders
            .into_iter()
            .find(|folder| folder.kind == FolderKind::Linked)
            .unwrap()
            .id
    }

    async fn label_shown_rated_and_marked(&self) {
        let shown = self.series_named(SHOWN).await;
        let rated = self.series_named(RATED).await;
        let marked = self.series_named(MARKED).await;
        let changes = |tags: &[&str], category: bool| LabelChanges {
            categories_created: if category {
                vec!["Favourites".to_owned()]
            } else {
                Vec::new()
            },
            tags_added: tags.iter().map(|tag| (*tag).to_owned()).collect(),
            ..LabelChanges::default()
        };
        self.library
            .label_series(vec![shown, rated, marked], changes(&["Harbour"], true))
            .await
            .unwrap();
        self.library
            .label_series(vec![rated], changes(&["Secret"], false))
            .await
            .unwrap();
    }

    async fn series_named(&self, title: &str) -> omnileaf_engine::SeriesId {
        self.library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
            .id
    }

    async fn read(&self, title: &str) -> omnileaf_engine::BookId {
        let series = self.series_named(title).await;
        let books = self
            .library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap();
        let opened = self
            .router
            .open_book(
                &self.library,
                books.books.first().unwrap().id,
                Vec::<ProbedFormat>::new(),
            )
            .await
            .unwrap();
        self.library
            .reading_restored(
                opened.id,
                opened.start_page,
                UtcOffset::UTC,
                ReadingArrival::Opened,
            )
            .await
            .unwrap();
        self.library
            .page_shown(opened.id, 1, UtcOffset::UTC)
            .await
            .unwrap();
        self.library.put_away().await.unwrap();
        self.library
            .page_shown(opened.id, 0, UtcOffset::UTC)
            .await
            .unwrap();
        self.clock.0.fetch_add(MINUTE_MS, Ordering::Relaxed);
        self.library.close_book(opened.id).await.unwrap();
        self.clock.0.fetch_add(MINUTE_MS, Ordering::Relaxed);
        opened.id
    }

    async fn adult_book_reads(&self) -> Vec<(bool, u32, bool)> {
        let mut reads = Vec::new();
        for book in &self.adult_books {
            reads.push((
                self.library.book_sessions(*book).await.unwrap().is_some(),
                self.library.book_read_time(*book).await.unwrap(),
                self.library.reading_summary(*book).await.unwrap().is_some(),
            ));
        }
        reads
    }

    async fn group_reads(&self) -> (Vec<(String, u32)>, Vec<(String, u32, usize)>) {
        let filter = LibraryListing::default().filter;
        let mut group_counts = Vec::new();
        let mut group_series = Vec::new();
        for group in self.library.folder_groups(None).await.unwrap().groups {
            group_counts.push((group.folder_name.clone(), group.series_count));
            let listed = self
                .library
                .folder_group_series(group.id.clone(), LibraryListing::default(), None)
                .await
                .unwrap()
                .series
                .len();
            let counted = self
                .library
                .folder_group_series_count(group.id, filter.clone())
                .await
                .unwrap();
            group_series.push((group.folder_name, counted, listed));
        }
        (group_counts, group_series)
    }

    async fn writer_reads(&self) -> (Vec<(String, u32)>, Vec<(String, u32, usize)>) {
        let filter = LibraryListing::default().filter;
        let writers = self.library.writers(None).await.unwrap().writers;
        let mut writer_series = Vec::new();
        for writer in &writers {
            let listed = self
                .library
                .writer_series(writer.name.clone(), LibraryListing::default(), None)
                .await
                .unwrap()
                .series
                .len();
            let counted = self
                .library
                .writer_series_count(writer.name.clone(), filter.clone())
                .await
                .unwrap();
            writer_series.push((writer.name.clone(), counted, listed));
        }
        let counts = writers
            .into_iter()
            .map(|writer| (writer.name, writer.series_count))
            .collect();
        (counts, writer_series)
    }

    async fn history_titles(&self, of: HistoryOf) -> Vec<String> {
        self.library
            .history(None, of)
            .await
            .unwrap()
            .entries
            .into_iter()
            .map(|entry| entry.series_title)
            .collect()
    }

    async fn seen(&self) -> Seen {
        let library = &self.library;
        let filter = LibraryListing::default().filter;
        let folder = library
            .folders(None)
            .await
            .unwrap()
            .folders
            .into_iter()
            .find(|folder| folder.kind == FolderKind::Linked)
            .unwrap()
            .id;
        let search = LibrarySearch {
            text: "Sample".to_owned(),
            filter: filter.clone(),
        };
        let (group_counts, group_series) = self.group_reads().await;
        let (writers, writer_series) = self.writer_reads().await;
        let chapters = library
            .search_chapters(
                LibrarySearch {
                    text: "v01".to_owned(),
                    filter: filter.clone(),
                },
                None,
            )
            .await
            .unwrap();
        let week = library
            .reading_week(support_day(), support_day())
            .await
            .unwrap();
        Seen {
            listed: titles(
                library
                    .series(LibraryListing::default(), None)
                    .await
                    .unwrap()
                    .series,
            ),
            series_count: library.series_count(filter.clone()).await.unwrap(),
            found: found_titles(library, search.clone()).await,
            found_count: library.search_count(search.clone()).await.unwrap(),
            chapters_found: chapters
                .hits
                .into_iter()
                .map(|hit| hit.series_title)
                .collect(),
            chapters_count: chapters.count,
            folder_count: library.folder_series_count(folder, filter).await.unwrap(),
            group_counts,
            group_series,
            writers,
            writer_series,
            history: self.history_titles(HistoryOf::Everything).await,
            continue_reading: self.history_titles(HistoryOf::Unfinished).await,
            books_read: self
                .history_titles(HistoryOf::Books {
                    matching: String::new(),
                    names: None,
                })
                .await,
            series_read: library
                .history_series()
                .await
                .unwrap()
                .into_iter()
                .map(|series| series.title)
                .collect(),
            books_opened: week.books_opened,
            read_seconds: week.read_seconds,
            read_between: library
                .reading_time_between(support_day(), support_day())
                .await
                .unwrap(),
            days_in_a_row: week.days_in_a_row,
            adult_book_reads: self.adult_book_reads().await,
            creator_series: library
                .creator_series("Pat Writer".to_owned())
                .await
                .unwrap()
                .into_iter()
                .map(|series| series.title)
                .collect(),
            suggestion: library
                .spelling_suggestion(
                    LibrarySearch {
                        text: "Forbiden".to_owned(),
                        filter: LibraryListing::default().filter,
                    },
                    ListedTitles::SeriesAndChapters,
                )
                .await
                .unwrap()
                .map(|suggestion| suggestion.text),
        }
    }
}

fn support_day() -> omnileaf_engine::LocalDay {
    omnileaf_engine::LocalDay(i64::try_from(NOW_UNIX_MS / 86_400_000).unwrap())
}

fn titles(series: Vec<omnileaf_engine::LibrarySeries>) -> Vec<String> {
    series.into_iter().map(|series| series.title).collect()
}

async fn found_titles(library: &omnileaf_engine::Library, search: LibrarySearch) -> Vec<String> {
    let page = library
        .search(search, None, FoundDetail::Reasons)
        .await
        .unwrap();
    titles(page.series.into_iter().map(|found| found.series).collect())
}

fn names(titles: &[&str]) -> Vec<String> {
    titles.iter().map(|title| (*title).to_owned()).collect()
}

fn assert_rated_and_marked_left_out(hidden: &Seen) {
    assert_eq!(hidden.listed, names(&[SHOWN, OTHER]));
    assert_eq!(hidden.found, names(&[SHOWN, OTHER]));
    assert_eq!((hidden.series_count, hidden.found_count), (2, 2));
    assert_eq!(hidden.chapters_found, names(&[OTHER, SHOWN]));
    assert_eq!(hidden.chapters_count, Some(2));
    assert_eq!(hidden.folder_count, 2);
    assert_eq!(
        hidden
            .group_counts
            .iter()
            .map(|(_, count)| *count)
            .collect::<Vec<_>>(),
        [1, 1]
    );
    assert!(hidden.group_counts.iter().all(|(name, _)| name != "Hidden"));
    assert_eq!(hidden.writers, [("Pat Writer".to_owned(), 2)]);
    assert_eq!(hidden.history, names(&[OTHER, SHOWN]));
    assert_eq!(hidden.continue_reading, names(&[OTHER, SHOWN]));
    assert_eq!(hidden.books_read, names(&[OTHER, SHOWN]));
    assert_eq!(hidden.series_read, names(&[SHOWN, OTHER]));
    assert_eq!(hidden.books_opened, 2);
    assert_eq!(
        (
            hidden.read_seconds,
            hidden.read_between,
            hidden.days_in_a_row
        ),
        (120, 120, 1)
    );
    assert_eq!(hidden.adult_book_reads, [(false, 0, false); 2]);
    assert_eq!(hidden.creator_series, names(&[SHOWN, OTHER]));
    assert_eq!(hidden.suggestion, None);
}

#[tokio::test]
async fn leaves_18_plus_series_out_of_every_read_while_screenshot_mode_is_on() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-hides").await;
    let before = scanned.seen().await;

    scanned.library.set_screenshot_mode(true);
    let hidden = scanned.seen().await;

    assert_eq!(before.listed, names(&[RATED, SHOWN, MARKED, OTHER]));
    assert_eq!(
        (before.history.len(), before.suggestion.as_deref()),
        (4, Some("forbidden"))
    );
    assert_eq!(before.folder_count, 4);
    assert_eq!(before.chapters_count, Some(4));
    assert_eq!((before.read_seconds, before.read_between), (240, 240));
    assert_eq!(before.adult_book_reads, [(true, 60, true); 2]);
    assert_rated_and_marked_left_out(&hidden);
}

#[tokio::test]
async fn reads_every_series_again_once_screenshot_mode_is_off() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-off").await;
    let before = scanned.seen().await;

    scanned.library.set_screenshot_mode(true);
    scanned.library.set_screenshot_mode(false);
    let after = scanned.seen().await;

    assert_eq!(after, before);
}

#[tokio::test]
async fn counts_exactly_the_series_each_hidden_list_shows() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-counts").await;

    scanned.library.set_screenshot_mode(true);
    let hidden = scanned.seen().await;

    assert_eq!(hidden.series_count as usize, hidden.listed.len());
    assert_eq!(hidden.found_count as usize, hidden.found.len());
    assert!(
        hidden
            .group_series
            .iter()
            .all(|(_, counted, listed)| *counted as usize == *listed)
    );
    assert!(
        hidden
            .writer_series
            .iter()
            .all(|(_, counted, listed)| *counted as usize == *listed)
    );
    assert_eq!(
        hidden
            .group_counts
            .iter()
            .map(|(_, count)| count)
            .sum::<u32>(),
        hidden.series_count
    );
}

#[tokio::test]
async fn counts_each_visible_book_once_in_its_folder() {
    let scanned = Scanned::read_in_every_series("visible-folder-books").await;
    let folder = scanned.linked_folder().await;
    std::fs::copy(
        scanned.comics.path().join(SHOWN).join("v01.cbz"),
        scanned.comics.path().join(SHOWN).join("copy.cbz"),
    )
    .unwrap();
    scanned.library.rescan_folder(folder).await.unwrap();

    assert_eq!(
        scanned
            .library
            .folder_visible_book_count(folder)
            .await
            .unwrap(),
        4
    );
    scanned.library.set_screenshot_mode(true);
    assert_eq!(
        scanned
            .library
            .folder_visible_book_count(folder)
            .await
            .unwrap(),
        2
    );
    assert_eq!(scanned.library.folder_book_count(folder).await.unwrap(), 4);

    scanned.library.set_screenshot_mode(false);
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
            .library
            .folder_visible_book_count(folder)
            .await
            .unwrap(),
        3
    );
}

#[tokio::test]
async fn an_adult_rating_found_in_one_folder_hides_books_in_another() {
    let shelf = ScratchFolder::new("rated-folder-scan");
    let first = shelf.path().join("First Shelf");
    let second = shelf.path().join("Second Shelf");
    let plain = "<ComicInfo><Series>Sample Shared Series</Series></ComicInfo>";
    let rated =
        "<ComicInfo><Series>Sample Shared Series</Series><AgeRating>R18+</AgeRating></ComicInfo>";
    write_book_with(&first.join("v01.cbz"), 1, Some(plain));
    write_book_with(&second.join("v02.cbz"), 2, Some(plain));
    let home = ScratchFolder::new("rated-folder-scan-home");
    let library = Library::open(home.path().to_path_buf(), support::FixedClock)
        .await
        .unwrap();
    library.add_folder(first).await.unwrap();
    library.add_folder(second.clone()).await.unwrap();
    library
        .set_adult_content(AdultContent {
            treatment: AdultTreatment::Hide,
            counts_age_ratings: true,
        })
        .await
        .unwrap();
    let page = library.folders(None).await.unwrap();
    let first = page
        .folders
        .iter()
        .find(|folder| folder.name == "First Shelf")
        .unwrap()
        .id;
    let rechecked = page
        .folders
        .iter()
        .find(|folder| folder.name == "Second Shelf")
        .unwrap()
        .id;
    assert_eq!(library.folder_visible_book_count(first).await.unwrap(), 1);

    write_book_with(&second.join("v03.cbz"), 3, Some(rated));
    library.rescan_folder(rechecked).await.unwrap();

    assert_eq!(library.folder_visible_book_count(first).await.unwrap(), 0);
}

#[tokio::test]
async fn keeps_the_stored_adult_setting_while_screenshot_mode_is_on() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-setting").await;
    let stored = AdultContent {
        treatment: AdultTreatment::Blur,
        counts_age_ratings: false,
    };
    scanned.library.set_adult_content(stored).await.unwrap();

    scanned.library.set_screenshot_mode(true);
    let setting = scanned.library.adult_content().await.unwrap();
    let hidden = scanned.seen().await;

    assert_eq!(setting, stored);
    assert_eq!(hidden.listed, names(&[RATED, SHOWN, OTHER]));
    assert_eq!(hidden.history, names(&[OTHER, RATED, SHOWN]));
}

#[tokio::test]
async fn starts_with_screenshot_mode_off() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-default").await;

    let before = scanned.library.screenshot_mode();
    scanned.library.set_screenshot_mode(true);

    assert_eq!((before, scanned.library.screenshot_mode()), (false, true));
}

struct LabelsSeen {
    in_category: usize,
    category_count: u32,
    tags: Vec<(String, u32)>,
    folder_counts: Vec<u32>,
    writer_counts: Vec<u32>,
    listed: usize,
    choices: omnileaf_engine::LibraryFilterChoices,
    related: Vec<String>,
}

impl Scanned {
    async fn related_titles(&self) -> Vec<String> {
        let shown = self.series_named(SHOWN).await;
        self.library
            .series_overview(shown)
            .await
            .unwrap()
            .related
            .into_iter()
            .map(|series| series.title)
            .collect()
    }

    async fn labels_seen(&self) -> LabelsSeen {
        let library = &self.library;
        let filter = LibraryListing::default().filter;
        let category = library
            .categories()
            .await
            .unwrap()
            .first()
            .unwrap()
            .id
            .clone();
        let linked = self.linked_folder().await;
        LabelsSeen {
            in_category: library
                .category_series(category.clone(), LibraryListing::default(), None)
                .await
                .unwrap()
                .series
                .len(),
            category_count: library
                .category_series_count(category, filter.clone())
                .await
                .unwrap(),
            tags: library
                .tags()
                .await
                .unwrap()
                .into_iter()
                .map(|tag| (tag.name, tag.series_count))
                .collect(),
            folder_counts: library
                .folder_series_counts(vec![linked], filter.clone())
                .await
                .unwrap(),
            writer_counts: library
                .writer_series_counts(vec!["Pat Writer".to_owned()], filter)
                .await
                .unwrap(),
            listed: library
                .series(LibraryListing::default(), None)
                .await
                .unwrap()
                .series
                .len(),
            choices: library.filter_choices().await.unwrap(),
            related: self.related_titles().await,
        }
    }
}

fn assert_labels_count_only_shown_series(hidden: &LabelsSeen) {
    assert_eq!((hidden.in_category, hidden.category_count), (1, 1));
    assert_eq!(hidden.tags, [("Harbour".to_owned(), 1)]);
    assert_eq!(
        (&hidden.folder_counts, &hidden.writer_counts),
        (&vec![u32::try_from(hidden.listed).unwrap()], &vec![2])
    );
    assert_eq!(
        (
            &hidden.choices.tags,
            &hidden.choices.languages,
            hidden.choices.formats.len(),
            hidden.choices.rates_adult
        ),
        (&names(&["Harbour", "shared"]), &names(&["en"]), 1, false)
    );
    assert_eq!(hidden.related, names(&[OTHER]));
}

#[tokio::test]
async fn counts_exactly_the_series_each_label_choice_and_related_list_shows_while_screenshot_mode_is_on()
 {
    let scanned = Scanned::read_in_every_series("screenshot-mode-labels").await;
    scanned.label_shown_rated_and_marked().await;
    let before = scanned.labels_seen().await;

    scanned.library.set_screenshot_mode(true);
    let hidden = scanned.labels_seen().await;

    assert_labels_count_only_shown_series(&hidden);
    assert_eq!(
        (
            before.tags.len(),
            before.choices.tags,
            before.choices.languages,
            before.choices.formats.len(),
            before.related.len()
        ),
        (
            2,
            names(&["forbidden", "Harbour", "Secret", "shared"]),
            names(&["en", "fr"]),
            2,
            3
        )
    );
}

type HiddenWhileMissing = (Vec<Option<u32>>, Option<u32>);

impl Scanned {
    async fn hidden_while_missing(&self) -> HiddenWhileMissing {
        let missing = self.library.missing_folders(&NoShares).await.unwrap();
        (
            missing.iter().map(|folder| folder.hidden_series).collect(),
            self.library.hidden_series_count().await.unwrap(),
        )
    }

    /// Reads the counts with Show, Blur, Screenshot mode, Hide and Hide of only series marked by hand, in that order.
    async fn hidden_in_each_view(&self) -> [HiddenWhileMissing; 5] {
        let mut seen = Vec::new();
        for content in [AdultContent::default(), BLUR_EVERY_18_PLUS] {
            self.library.set_adult_content(content).await.unwrap();
            seen.push(self.hidden_while_missing().await);
        }
        self.library.set_screenshot_mode(true);
        seen.push(self.hidden_while_missing().await);
        self.library.set_screenshot_mode(false);
        for content in [HIDE_EVERY_18_PLUS, HIDE_ONLY_MARKED] {
            self.library.set_adult_content(content).await.unwrap();
            seen.push(self.hidden_while_missing().await);
        }
        self.library
            .set_adult_content(AdultContent::default())
            .await
            .unwrap();
        seen.try_into().unwrap()
    }

    async fn go_missing(&self, folder: FolderId, path: &Path) -> PathBuf {
        let moved = path.with_extension("moved");
        fs::rename(path, &moved).unwrap();
        let rescan = self.library.rescan_folder(folder).await.unwrap();
        assert_eq!(rescan.outcome, RescanOutcome::Unreachable);
        moved
    }
}

#[tokio::test]
async fn gives_no_count_for_a_missing_folder_while_18_plus_series_are_left_out() {
    let scanned = Scanned::read_in("screenshot-mode-missing-count", &[]).await;
    let folder = scanned.linked_folder().await;
    let moved = scanned.go_missing(folder, scanned.comics.path()).await;

    let seen = scanned.hidden_in_each_view().await;
    fs::rename(&moved, scanned.comics.path()).unwrap();

    let counted = (vec![Some(4)], Some(4));
    let uncounted = (vec![None], None);
    assert_eq!(
        seen,
        [
            counted.clone(),
            counted,
            uncounted.clone(),
            uncounted.clone(),
            uncounted
        ]
    );
}

#[tokio::test]
async fn gives_no_count_for_a_missing_folder_of_only_18_plus_series_rated_or_marked() {
    let scanned = Scanned::read_in("screenshot-mode-missing-adult-only", &[]).await;
    let comics = scanned.linked_folder().await;
    let adults = ScratchFolder::new("screenshot-mode-missing-adult-only-adults");
    write_book_with(
        &adults.path().join(RATED_ONLY).join("v01.cbz"),
        11,
        Some(RATED_18),
    );
    write_book_with(
        &adults.path().join(MARKED_ONLY).join("v01.cbz"),
        12,
        Some(PLAIN_WRITER),
    );
    scanned
        .library
        .add_folder(adults.path().to_path_buf())
        .await
        .unwrap();
    let marked = scanned.series_named(MARKED_ONLY).await;
    scanned
        .library
        .edit_series_details(
            marked,
            DetailEdits {
                title: None,
                people: None,
                tags: None,
                summary: None,
                is_marked_adult: true,
            },
        )
        .await
        .unwrap();
    let folder = scanned
        .library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|folder| folder.kind == FolderKind::Linked && folder.id != comics)
        .unwrap()
        .id;
    let moved = scanned.go_missing(folder, adults.path()).await;

    let seen = scanned.hidden_in_each_view().await;
    fs::rename(&moved, adults.path()).unwrap();

    let counted = (vec![Some(2)], Some(2));
    let uncounted = (vec![None], None);
    assert_eq!(
        seen,
        [
            counted.clone(),
            counted,
            uncounted.clone(),
            uncounted.clone(),
            uncounted
        ]
    );
}

const BLUR_EVERY_18_PLUS: AdultContent = AdultContent {
    treatment: AdultTreatment::Blur,
    counts_age_ratings: true,
};

const HIDE_EVERY_18_PLUS: AdultContent = AdultContent {
    treatment: AdultTreatment::Hide,
    counts_age_ratings: true,
};

const HIDE_ONLY_MARKED: AdultContent = AdultContent {
    treatment: AdultTreatment::Hide,
    counts_age_ratings: false,
};

#[tokio::test]
async fn leaves_18_plus_series_out_of_every_read_while_the_setting_is_hide() {
    let scanned = Scanned::read_in_every_series("hide-setting-hides").await;
    let before = scanned.seen().await;

    scanned
        .library
        .set_adult_content(HIDE_EVERY_18_PLUS)
        .await
        .unwrap();
    let hidden = scanned.seen().await;
    scanned
        .library
        .set_adult_content(AdultContent::default())
        .await
        .unwrap();
    let shown_again = scanned.seen().await;

    assert_rated_and_marked_left_out(&hidden);
    assert_eq!(shown_again, before);
}

#[tokio::test]
async fn leaves_only_series_marked_by_hand_out_while_hide_ignores_age_ratings() {
    let scanned = Scanned::read_in_every_series("hide-setting-marked").await;

    scanned
        .library
        .set_adult_content(HIDE_ONLY_MARKED)
        .await
        .unwrap();
    let hidden = scanned.seen().await;

    assert_eq!(hidden.listed, names(&[RATED, SHOWN, OTHER]));
    assert_eq!(hidden.found, names(&[RATED, SHOWN, OTHER]));
    assert_eq!(
        (hidden.series_count, hidden.found_count, hidden.folder_count),
        (3, 3, 3)
    );
    assert_eq!(hidden.chapters_found, names(&[RATED, OTHER, SHOWN]));
    assert_eq!(hidden.chapters_count, Some(3));
    assert_eq!(
        hidden
            .group_counts
            .iter()
            .map(|(_, count)| count)
            .sum::<u32>(),
        3
    );
    assert_eq!(hidden.writers, [("Pat Writer".to_owned(), 3)]);
    assert_eq!(hidden.history, names(&[OTHER, RATED, SHOWN]));
    assert_eq!(hidden.continue_reading, names(&[OTHER, RATED, SHOWN]));
    assert_eq!(hidden.books_read, names(&[OTHER, RATED, SHOWN]));
    assert_eq!(hidden.series_read, names(&[RATED, SHOWN, OTHER]));
    assert_eq!(hidden.books_opened, 3);
    assert_eq!(
        (
            hidden.read_seconds,
            hidden.read_between,
            hidden.days_in_a_row
        ),
        (180, 180, 1)
    );
    assert_eq!(
        hidden.adult_book_reads,
        [(true, 60, true), (false, 0, false)]
    );
    assert_eq!(hidden.creator_series, names(&[RATED, SHOWN, OTHER]));
    assert_eq!(hidden.suggestion.as_deref(), Some("forbidden"));
}

#[tokio::test]
async fn counts_exactly_the_series_each_label_choice_and_related_list_shows_while_the_setting_is_hide()
 {
    let scanned = Scanned::read_in_every_series("hide-setting-labels").await;
    scanned.label_shown_rated_and_marked().await;

    scanned
        .library
        .set_adult_content(HIDE_EVERY_18_PLUS)
        .await
        .unwrap();
    let hidden = scanned.labels_seen().await;

    assert_labels_count_only_shown_series(&hidden);
}

#[tokio::test]
async fn ignores_a_chosen_18_plus_only_filter_while_the_setting_is_hide() {
    let scanned = Scanned::read_in_every_series("hide-setting-only-filter").await;
    let mut only_adult = LibraryListing::default();
    only_adult.filter.adult = omnileaf_engine::Inclusion::Only;
    let search = LibrarySearch {
        text: "Sample".to_owned(),
        filter: only_adult.filter.clone(),
    };

    scanned
        .library
        .set_adult_content(HIDE_EVERY_18_PLUS)
        .await
        .unwrap();
    let listed = titles(
        scanned
            .library
            .series(only_adult.clone(), None)
            .await
            .unwrap()
            .series,
    );
    let counted = scanned
        .library
        .series_count(only_adult.filter.clone())
        .await
        .unwrap();
    let found = found_titles(&scanned.library, search).await;

    assert_eq!(listed, names(&[SHOWN, OTHER]));
    assert_eq!(counted, 2);
    assert_eq!(found, names(&[SHOWN, OTHER]));
}

const CHANGE_HEARD_WITHIN: std::time::Duration = std::time::Duration::from_secs(5);
const NOTHING_HEARD_FOR: std::time::Duration = std::time::Duration::from_millis(300);

#[tokio::test]
async fn tells_the_interface_the_library_changed_when_screenshot_mode_turns_on_or_off() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-announces").await;
    let mut changes = scanned.library.changes();

    scanned.library.set_screenshot_mode(true);
    let heard_on = tokio::time::timeout(CHANGE_HEARD_WITHIN, changes.next()).await;
    scanned.library.set_screenshot_mode(false);
    let heard_off = tokio::time::timeout(CHANGE_HEARD_WITHIN, changes.next()).await;

    assert!(matches!(heard_on, Ok(Some(_))));
    assert!(matches!(heard_off, Ok(Some(_))));
}

#[tokio::test]
async fn tells_the_interface_nothing_when_screenshot_mode_is_set_as_it_already_is() {
    let scanned = Scanned::read_in_every_series("screenshot-mode-unchanged").await;
    let mut changes = scanned.library.changes();

    scanned.library.set_screenshot_mode(false);
    let heard = tokio::time::timeout(NOTHING_HEARD_FOR, changes.next()).await;

    assert!(heard.is_err());
}

#[tokio::test]
async fn tells_the_interface_the_library_changed_only_when_the_adult_setting_changes() {
    let scanned = Scanned::read_in_every_series("hide-setting-announces").await;
    let mut changes = scanned.library.changes();

    scanned
        .library
        .set_adult_content(HIDE_EVERY_18_PLUS)
        .await
        .unwrap();
    let heard_hide = tokio::time::timeout(CHANGE_HEARD_WITHIN, changes.next()).await;
    scanned
        .library
        .set_adult_content(HIDE_EVERY_18_PLUS)
        .await
        .unwrap();
    let heard_again = tokio::time::timeout(NOTHING_HEARD_FOR, changes.next()).await;
    scanned
        .library
        .set_adult_content(AdultContent::default())
        .await
        .unwrap();
    let heard_show = tokio::time::timeout(CHANGE_HEARD_WITHIN, changes.next()).await;

    assert!(matches!(heard_hide, Ok(Some(_))));
    assert!(heard_again.is_err());
    assert!(matches!(heard_show, Ok(Some(_))));
}

#[tokio::test]
async fn counts_no_day_read_only_in_18_plus_series_while_they_are_left_out() {
    let scanned = Scanned::read_in("adult-only-days", &[RATED, MARKED]).await;
    let days = || async {
        scanned
            .library
            .reading_week(support_day(), support_day())
            .await
            .unwrap()
            .days_in_a_row
    };
    let shown = days().await;

    scanned.library.set_screenshot_mode(true);
    let in_screenshot_mode = days().await;
    scanned.library.set_screenshot_mode(false);
    scanned
        .library
        .set_adult_content(HIDE_EVERY_18_PLUS)
        .await
        .unwrap();
    let hidden = days().await;

    assert_eq!((shown, in_screenshot_mode, hidden), (1, 0, 0));
}

impl Scanned {
    async fn listed_number(&self, listing: LibraryListing, title: &str) -> u32 {
        self.library
            .series(listing, None)
            .await
            .unwrap()
            .series
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
            .local_number
    }

    async fn listed_numbers(&self, title: &str) -> Vec<u32> {
        let mut numbers = Vec::new();
        for by in [
            LibrarySortBy::Title,
            LibrarySortBy::DateAdded,
            LibrarySortBy::LastRead,
            LibrarySortBy::LastUpdated,
            LibrarySortBy::UnreadCount,
            LibrarySortBy::TimeLeft,
        ] {
            for direction in [SortDirection::Ascending, SortDirection::Descending] {
                let listing = LibraryListing {
                    sort: LibrarySort { by, direction },
                    ..LibraryListing::default()
                };
                numbers.push(self.listed_number(listing, title).await);
            }
        }
        let mut started = LibraryListing::default();
        started.filter.started = Inclusion::Only;
        numbers.push(self.listed_number(started, title).await);
        let mut english = LibraryListing::default();
        english.filter.languages = vec!["en".to_owned()];
        numbers.push(self.listed_number(english, title).await);
        numbers
    }

    async fn numbers_named_for(&self, title: &str) -> Vec<u32> {
        let library = &self.library;
        let id = self.series_named(title).await;
        let mut numbers = self.listed_numbers(title).await;
        let search = LibrarySearch {
            text: title.to_owned(),
            filter: LibraryListing::default().filter,
        };
        let found = library
            .search(search.clone(), None, FoundDetail::Reasons)
            .await
            .unwrap()
            .series;
        numbers.extend(
            found
                .iter()
                .filter(|one| one.series.id == id)
                .map(|one| one.series.local_number),
        );
        let chapters = library
            .search_chapters(
                LibrarySearch {
                    text: "v01".to_owned(),
                    ..search
                },
                None,
            )
            .await
            .unwrap();
        numbers.extend(
            chapters
                .hits
                .iter()
                .filter(|hit| hit.series == id)
                .map(|hit| hit.series_number),
        );
        let history = library.history(None, HistoryOf::Everything).await.unwrap();
        numbers.extend(
            history
                .entries
                .iter()
                .filter(|entry| entry.series == id)
                .map(|entry| entry.series_number),
        );
        numbers.push(library.series_overview(id).await.unwrap().local_number);
        let other = library
            .series_overview(self.series_named(OTHER).await)
            .await
            .unwrap();
        numbers.extend(
            other
                .related
                .iter()
                .filter(|one| one.id == id)
                .map(|one| one.local_number),
        );
        let creator = library
            .creator_series("Pat Writer".to_owned())
            .await
            .unwrap();
        numbers.extend(
            creator
                .iter()
                .filter(|one| one.id == id)
                .map(|one| one.local_number),
        );
        let book = library
            .series_books(id, SeriesBookListing::default(), None)
            .await
            .unwrap()
            .books
            .first()
            .unwrap()
            .id;
        let opened = self
            .router
            .open_book(library, book, Vec::<ProbedFormat>::new())
            .await
            .unwrap();
        numbers.push(opened.series_number);
        numbers.push(
            library
                .book_place(book)
                .await
                .unwrap()
                .unwrap()
                .series_number,
        );
        numbers
    }
}

#[tokio::test]
async fn numbers_a_series_the_same_on_every_screen_whatever_the_sort_or_filter() {
    let scanned = Scanned::read_in_every_series("numbered-everywhere").await;
    scanned.library.set_screenshot_mode(true);
    let listed = scanned
        .listed_number(LibraryListing::default(), SHOWN)
        .await;

    let numbers = scanned.numbers_named_for(SHOWN).await;
    let logged = scanned
        .library
        .log_stand_ins()
        .await
        .unwrap()
        .clean(&format!("INFO scan: found {SHOWN}"));
    let id = scanned.series_named(SHOWN).await.to_string();
    let [kept] = scanned
        .library
        .stand_in_numbers(vec![StandInsAsked {
            kind: StandInKind::Series,
            names: vec![id],
        }])
        .await
        .unwrap()
        .try_into()
        .unwrap();
    let stand_in = kept.numbers[0].number;

    assert_eq!(numbers.len(), 22, "{numbers:?}");
    assert!(
        numbers.iter().all(|number| *number == listed),
        "{numbers:?}"
    );
    assert_eq!(logged, format!("INFO scan: found Series {stand_in:02}"));
}

#[tokio::test]
async fn numbers_series_apart_and_a_series_added_later_after_every_earlier_one() {
    let scanned = Scanned::read_in("numbered-in-order", &[]).await;
    let earlier: Vec<u32> = scanned
        .library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .into_iter()
        .map(|series| series.local_number)
        .collect();
    let later = ScratchFolder::new("numbered-in-order-later");
    write_book_with(
        &later.path().join("Sample Series 09/v01.cbz"),
        9,
        Some(PLAIN_WRITER),
    );
    scanned
        .library
        .add_folder(later.path().to_path_buf())
        .await
        .unwrap();

    let added = scanned
        .listed_number(LibraryListing::default(), "Sample Series 09")
        .await;

    let mut apart = earlier.clone();
    apart.sort_unstable();
    apart.dedup();
    assert_eq!(apart.len(), earlier.len(), "{earlier:?}");
    assert!(
        earlier.iter().all(|number| *number >= 1 && *number < added),
        "{earlier:?} {added}"
    );
}
