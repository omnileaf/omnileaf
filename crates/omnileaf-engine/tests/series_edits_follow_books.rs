//! What a person set on a series goes along when a rescan files its books in another one.
#![expect(
    clippy::unwrap_used,
    reason = "each test changes the files of its own scratch folders, so a failed set-up should stop the test"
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
    time::{Duration, SystemTime},
};

use books::write_book_with;
use omnileaf_db::{
    Config, Database,
    catalog::PersonRole,
    store::{EditedPerson, SeriesEdits, Store},
};
use omnileaf_engine::{
    AdultContent, AdultTreatment, CreditRole, DetailEdits, FolderId, LabelChanges, Library,
    LibraryListing, LibrarySeries, ResourceRouter, SeriesId, SeriesPerson,
};
use support::{FixedClock, ScratchFolder};

const FOLDER: &str = "Sample Series 01";
const OTHER_FOLDER: &str = "Sample Series 02";
const NAMED: &str = "Sample Series 07";
const GIVEN: &str = "Sample Series Renamed";
const GIVEN_TO_THE_NAMED: &str = "Sample Series Kept";
const SUMMARY: &str = "A summary written by hand.";
const PLAIN: &str = "<ComicInfo><Tags>trains</Tags></ComicInfo>";
const NAMING: &str = "<ComicInfo><Series>Sample Series 07</Series><Tags>trains</Tags></ComicInfo>";
const CHANGED_AT: Duration = Duration::from_secs(1_800_000_001);

struct Shelf {
    library: Library,
    folders: Vec<(FolderId, ScratchFolder)>,
    name: String,
    home: ScratchFolder,
}

/// What a person set on a series, as its page and the library show it.
#[derive(Debug, Default, PartialEq, Eq)]
struct Kept {
    title: String,
    summary: Option<String>,
    people: Option<Vec<SeriesPerson>>,
    tags: Option<Vec<String>>,
    is_marked_adult: bool,
    categories: Vec<String>,
    personal_tags: Vec<String>,
}

/// The earlier series named by each answer the page keeps a series' settings by.
#[derive(Debug, Default, PartialEq, Eq)]
struct NamedEverywhere {
    overview: Vec<SeriesId>,
    opened: Vec<SeriesId>,
    place: Vec<SeriesId>,
}

impl Shelf {
    async fn new(name: &str, books: &[(&str, u64, &str)]) -> Self {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        let mut shelf = Self {
            library,
            folders: Vec::new(),
            name: name.to_owned(),
            home,
        };
        shelf.link(books).await;
        shelf
    }

    async fn link(&mut self, books: &[(&str, u64, &str)]) {
        let folder = ScratchFolder::new(&format!("{}-{}", self.name, self.folders.len()));
        for (book, seed, comic_info) in books {
            write_book_with(&folder.path().join(book), *seed, Some(comic_info));
        }
        let scan = self
            .library
            .add_folder(folder.path().to_path_buf())
            .await
            .unwrap();
        self.folders.push((scan.folder.unwrap(), folder));
    }

    fn path(&self, folder: usize, book: &str) -> PathBuf {
        let (_, folder) = self.folders.get(folder).unwrap();
        folder.path().join(book)
    }

    /// Writes other details into a book's file, as a tagger does.
    fn tag(&self, book: &str, seed: u64, comic_info: &str) {
        let path = self.path(0, book);
        write_book_with(&path, seed, Some(comic_info));
        change(&path);
    }

    /// Adds a book to the first folder, as a person who copies one in does.
    fn put(&self, book: &str, seed: u64, comic_info: &str) {
        write_book_with(&self.path(0, book), seed, Some(comic_info));
    }

    fn move_book(&self, from: &str, to: &str) {
        fs::rename(self.path(0, from), self.path(0, to)).unwrap();
    }

    async fn unlink(&mut self, folder: usize) {
        let (id, _) = self.folders.get(folder).unwrap();
        self.library.remove_folder(*id).await.unwrap();
    }

    /// Links a folder again that was taken out of the library.
    async fn relink(&mut self, folder: usize) {
        let (id, linked) = self.folders.get_mut(folder).unwrap();
        let scan = self
            .library
            .add_folder(linked.path().to_path_buf())
            .await
            .unwrap();
        *id = scan.folder.unwrap();
    }

    /// Takes the first folder out of the library, writes other details into its one book, and links it again.
    async fn link_again(&mut self, comic_info: &str) {
        self.unlink(0).await;
        self.tag("Sample Series 01/v01.cbz", 1, comic_info);
        self.relink(0).await;
    }

    async fn rescan(&self) {
        let (first, _) = self.folders.first().unwrap();
        self.library.rescan_folder(*first).await.unwrap();
    }

    async fn listed(&self) -> Vec<LibrarySeries> {
        self.library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
    }

    async fn titles(&self) -> Vec<String> {
        let listed = self.listed().await;
        listed.into_iter().map(|series| series.title).collect()
    }

    async fn series(&self, title: &str) -> LibrarySeries {
        let listed = self.listed().await;
        listed
            .into_iter()
            .find(|series| series.title == title)
            .unwrap()
    }

    async fn earlier_series(&self, title: &str) -> NamedEverywhere {
        let series = self.series(title).await.id;
        let overview = self.library.series_overview(series).await.unwrap();
        let book = overview.up_next.unwrap().id;
        let cache = ScratchFolder::new(&format!("{}-cache", self.name));
        let opened = ResourceRouter::open(cache.path())
            .unwrap()
            .open_book(&self.library, book, Vec::new())
            .await
            .unwrap();
        let place = self.library.book_place(book).await.unwrap().unwrap();
        NamedEverywhere {
            overview: overview.earlier_series,
            opened: opened.earlier_series,
            place: place.earlier_series,
        }
    }

    async fn is_marked(&self, title: &str) -> bool {
        self.kept(title).await.is_marked_adult
    }

    async fn edit(&self, title: &str, edits: DetailEdits) {
        let id = self.series(title).await.id;
        self.library.edit_series_details(id, edits).await.unwrap();
    }

    async fn label(&self, title: &str, category: &str, tag: &str) {
        let changes = LabelChanges {
            categories_created: vec![category.to_owned()],
            tags_added: vec![tag.to_owned()],
            ..LabelChanges::default()
        };
        let id = self.series(title).await.id;
        self.library.label_series(vec![id], changes).await.unwrap();
    }

    fn database(&self) -> Database {
        let home = self.home.path();
        Database::open(&Config {
            path: home.join("library.sqlite"),
            backup_dir: home.join("backups"),
            mmap_size_bytes: 0,
        })
        .unwrap()
    }

    /// Forgets which series took over from others, as a library does not know it of joins older than that record.
    async fn forget_how_series_joined(&self) {
        self.database()
            .write(|transaction| Ok(transaction.execute("DELETE FROM series_earlier", [])?))
            .await
            .unwrap();
    }

    /// Sets everything on the series the first folder had by its own name, which holds no book any more.
    async fn edit_what_the_folder_left(&self) {
        let (_, linked) = self.folders.first().unwrap();
        let linked = linked.path().file_name().unwrap().to_str().unwrap();
        let left = omnileaf_sync_proto::SeriesId::folder(linked, &[FOLDER]).unwrap();
        Store::new(self.database(), FixedClock)
            .write(move |writer| {
                let edits = SeriesEdits {
                    title: Some(GIVEN.to_owned()),
                    summary: Some(SUMMARY.to_owned()),
                    people: Some(vec![EditedPerson {
                        name: "Sample Author".to_owned(),
                        roles: vec![PersonRole::Writer],
                    }]),
                    tags: Some(vec!["storms".to_owned()]),
                    is_adult: true,
                };
                writer.edit_series(left, edits)?;
                let category = writer.create_category("Sample Shelf")?;
                writer.set_category_members(category, &[left], true)?;
                let tag = writer.create_tag("my tag")?;
                writer.set_tag_members(tag, &[left], true)
            })
            .await
            .unwrap();
    }

    async fn unlabel(&self, title: &str, category: &str, tag: &str) {
        let categories = self.library.categories().await.unwrap();
        let changes = LabelChanges {
            categories_removed: categories
                .into_iter()
                .filter(|held| held.name == category)
                .map(|held| held.id)
                .collect(),
            tags_removed: vec![tag.to_owned()],
            ..LabelChanges::default()
        };
        let id = self.series(title).await.id;
        self.library.label_series(vec![id], changes).await.unwrap();
    }

    async fn kept(&self, title: &str) -> Kept {
        let id = self.series(title).await.id;
        let details = self.library.series_details(id).await.unwrap();
        let labels = self.library.series_labels(vec![id]).await.unwrap();
        Kept {
            title: title.to_owned(),
            summary: details.summary.edited,
            people: details.people.edited,
            tags: details.tags.edited,
            is_marked_adult: details.is_marked_adult,
            categories: labels
                .categories
                .into_iter()
                .filter(|held| held.holding > 0)
                .map(|held| held.category.name)
                .collect(),
            personal_tags: labels
                .tags
                .into_iter()
                .filter(|held| held.holding > 0)
                .map(|held| held.tag)
                .filter(|tag| tag.starts_with("my "))
                .collect(),
        }
    }
}

fn change(path: &Path) {
    fs::File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH + CHANGED_AT)
        .unwrap();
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

fn marked() -> DetailEdits {
    DetailEdits {
        is_marked_adult: true,
        ..nothing_edited()
    }
}

fn titled(title: &str) -> DetailEdits {
    DetailEdits {
        title: Some(title.to_owned()),
        ..nothing_edited()
    }
}

fn author() -> Vec<SeriesPerson> {
    vec![SeriesPerson {
        name: "Sample Author".to_owned(),
        roles: vec![CreditRole::Writer],
    }]
}

fn everything_edited() -> DetailEdits {
    DetailEdits {
        title: Some(GIVEN.to_owned()),
        people: Some(author()),
        tags: Some(vec!["storms".to_owned()]),
        summary: Some(SUMMARY.to_owned()),
        is_marked_adult: true,
    }
}

fn everything_kept(title: &str) -> Kept {
    Kept {
        title: title.to_owned(),
        summary: Some(SUMMARY.to_owned()),
        people: Some(author()),
        tags: Some(vec!["storms".to_owned()]),
        is_marked_adult: true,
        categories: vec!["Sample Shelf".to_owned()],
        personal_tags: vec!["my tag".to_owned()],
    }
}

fn nothing_kept() -> Kept {
    Kept {
        title: NAMED.to_owned(),
        ..Kept::default()
    }
}

async fn edited_shelf(name: &str) -> Shelf {
    let shelf = Shelf::new(
        name,
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 01/v02.cbz", 2, PLAIN),
        ],
    )
    .await;
    shelf.edit(FOLDER, everything_edited()).await;
    shelf.label(GIVEN, "Sample Shelf", "my tag").await;
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
    shelf
}

#[tokio::test]
async fn takes_everything_set_on_a_series_along_once_its_files_name_another() {
    let shelf = edited_shelf("follow-everything").await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 01/v02.cbz", 2, NAMING);

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
}

#[tokio::test]
async fn brings_nothing_back_a_person_took_off_after_it_went_along() {
    let shelf = edited_shelf("follow-taken-off").await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 01/v02.cbz", 2, NAMING);
    shelf.rescan().await;
    shelf.unlabel(GIVEN, "Sample Shelf", "my tag").await;
    shelf.edit(GIVEN, nothing_edited()).await;
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());

    shelf.rescan().await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn keeps_a_marked_series_hidden_once_one_of_its_files_names_another() {
    let shelf = edited_shelf("follow-hidden").await;
    let hiding = AdultContent {
        treatment: AdultTreatment::Hide,
        counts_age_ratings: true,
    };
    shelf.library.set_adult_content(hiding).await.unwrap();
    assert_eq!(shelf.titles().await, Vec::<String>::new());
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, Vec::<String>::new());
}

#[tokio::test]
async fn fills_in_only_what_the_series_the_books_go_to_lacks() {
    let shelf = Shelf::new(
        "follow-fills-in",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 02/v02.cbz", 2, NAMING),
        ],
    )
    .await;
    shelf.edit(FOLDER, everything_edited()).await;
    shelf.label(GIVEN, "Sample Shelf", "my tag").await;
    shelf.edit(NAMED, titled(GIVEN_TO_THE_NAMED)).await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN_TO_THE_NAMED]);
    assert_eq!(
        shelf.kept(GIVEN_TO_THE_NAMED).await,
        everything_kept(GIVEN_TO_THE_NAMED)
    );
}

#[tokio::test]
async fn leaves_a_mark_on_the_series_an_unmarked_one_joins() {
    let shelf = Shelf::new(
        "follow-never-unmarks",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 02/v02.cbz", 2, NAMING),
        ],
    )
    .await;
    shelf.edit(FOLDER, titled(GIVEN)).await;
    shelf.edit(NAMED, marked()).await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert!(shelf.is_marked(GIVEN).await);
}

#[tokio::test]
async fn takes_the_mark_along_for_a_book_filed_with_its_copy() {
    let mut shelf = Shelf::new(
        "follow-copy",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 01/v02.cbz", 2, PLAIN),
        ],
    )
    .await;
    shelf.link(&[("Sample Series 02/v01.cbz", 1, PLAIN)]).await;
    shelf.edit(FOLDER, everything_edited()).await;
    fs::remove_file(shelf.path(0, "Sample Series 01/v01.cbz")).unwrap();

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [OTHER_FOLDER, GIVEN]);
    let copied = shelf.kept(OTHER_FOLDER).await;
    assert_eq!((copied.is_marked_adult, copied.tags), (true, None));
    assert_eq!(
        shelf.earlier_series(OTHER_FOLDER).await,
        NamedEverywhere::default()
    );
    assert!(shelf.is_marked(GIVEN).await);
}

#[tokio::test]
async fn takes_everything_along_once_every_book_is_filed_with_its_copy() {
    let mut shelf = edited_shelf("follow-every-copy").await;
    shelf
        .link(&[
            ("Sample Series 02/v01.cbz", 1, PLAIN),
            ("Sample Series 02/v02.cbz", 2, PLAIN),
            ("Sample Series 02/v03.cbz", 3, PLAIN),
        ])
        .await;
    fs::remove_dir_all(shelf.path(0, FOLDER)).unwrap();
    write_book_with(&shelf.path(0, "Sample Series 05/v01.cbz"), 5, Some(PLAIN));

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, ["Sample Series 05", GIVEN]);
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
}

#[tokio::test]
async fn takes_everything_along_for_a_folder_linked_again_once_its_files_name_a_series() {
    let shelf = edited_shelf("follow-linked-again").await;
    let (id, folder) = shelf.folders.first().unwrap();
    shelf.library.remove_folder(*id).await.unwrap();
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 01/v02.cbz", 2, NAMING);

    shelf
        .library
        .add_folder(folder.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
}

#[tokio::test]
async fn takes_everything_along_for_a_folder_renamed_and_named_by_its_files_at_once() {
    let shelf = edited_shelf("follow-renamed-and-named").await;
    fs::rename(shelf.path(0, FOLDER), shelf.path(0, "Sample Series 07")).unwrap();
    shelf.tag("Sample Series 07/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 07/v02.cbz", 2, NAMING);

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
}

#[tokio::test]
async fn leaves_everything_behind_for_a_book_a_person_moves_to_another_folder() {
    let shelf = Shelf::new(
        "follow-moved-by-hand",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 01/v02.cbz", 2, PLAIN),
            ("Sample Series 02/v03.cbz", 3, PLAIN),
        ],
    )
    .await;
    shelf.edit(FOLDER, everything_edited()).await;
    fs::rename(
        shelf.path(0, "Sample Series 01/v01.cbz"),
        shelf.path(0, "Sample Series 02/v01.cbz"),
    )
    .unwrap();

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [OTHER_FOLDER, GIVEN]);
    assert!(!shelf.is_marked(OTHER_FOLDER).await);
    assert!(shelf.is_marked(GIVEN).await);
}

#[tokio::test]
async fn keeps_a_tag_off_that_is_renamed_onto_another_after_it_was_taken_off() {
    let shelf = edited_shelf("follow-tag-renamed").await;
    write_book_with(&shelf.path(0, "Sample Series 02/v01.cbz"), 50, Some(PLAIN));
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 01/v02.cbz", 2, NAMING);
    shelf.rescan().await;
    shelf.unlabel(GIVEN, "Sample Shelf", "my tag").await;
    shelf.label(OTHER_FOLDER, "Another Shelf", "my tag").await;
    shelf.label(OTHER_FOLDER, "Another Shelf", "my other").await;

    shelf
        .library
        .rename_library_tag("my tag".to_owned(), "my other".to_owned())
        .await
        .unwrap();
    shelf.rescan().await;

    assert_eq!(shelf.kept(GIVEN).await.personal_tags, Vec::<String>::new());
    assert_eq!(shelf.kept(OTHER_FOLDER).await.personal_tags, ["my other"]);
}

#[tokio::test]
async fn leaves_what_an_emptied_folder_had_behind_when_a_book_of_another_series_moves_in() {
    let shelf = Shelf::new(
        "follow-emptied-folder",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 07/v02.cbz", 2, NAMING),
            ("Sample Series 07/v03.cbz", 3, NAMING),
        ],
    )
    .await;
    shelf.edit(FOLDER, everything_edited()).await;
    shelf.label(GIVEN, "Sample Shelf", "my tag").await;
    fs::remove_file(shelf.path(0, "Sample Series 01/v01.cbz")).unwrap();
    shelf.rescan().await;
    fs::rename(
        shelf.path(0, "Sample Series 07/v03.cbz"),
        shelf.path(0, "Sample Series 01/v03.cbz"),
    )
    .unwrap();

    shelf.rescan().await;
    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
    assert_eq!(
        shelf.earlier_series(NAMED).await,
        NamedEverywhere::default()
    );
}

/// Two volumes filed in the series their files name, beside a series that was edited before its only folder was deleted.
async fn shelf_with_a_deleted_folder(name: &str) -> Shelf {
    let shelf = Shelf::new(
        name,
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 07/v02.cbz", 2, NAMING),
            ("Sample Series 07/v03.cbz", 3, NAMING),
        ],
    )
    .await;
    shelf.edit(FOLDER, everything_edited()).await;
    fs::remove_dir_all(shelf.path(0, FOLDER)).unwrap();
    shelf.rescan().await;
    shelf
}

#[tokio::test]
async fn leaves_what_a_deleted_folder_had_behind_when_another_is_renamed_to_its_name() {
    let shelf = shelf_with_a_deleted_folder("follow-takes-old-name").await;
    fs::rename(shelf.path(0, NAMED), shelf.path(0, FOLDER)).unwrap();

    shelf.rescan().await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn leaves_what_a_deleted_folder_had_behind_when_every_book_of_another_series_moves_in() {
    let shelf = shelf_with_a_deleted_folder("follow-all-move-in").await;
    fs::create_dir_all(shelf.path(0, FOLDER)).unwrap();
    for book in ["v02.cbz", "v03.cbz"] {
        fs::rename(
            shelf.path(0, NAMED).join(book),
            shelf.path(0, FOLDER).join(book),
        )
        .unwrap();
    }

    shelf.rescan().await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn leaves_what_a_deleted_folder_had_behind_once_only_the_book_moved_in_is_left() {
    let shelf = shelf_with_a_deleted_folder("follow-rest-deleted").await;
    fs::create_dir_all(shelf.path(0, FOLDER)).unwrap();
    fs::rename(
        shelf.path(0, "Sample Series 07/v03.cbz"),
        shelf.path(0, "Sample Series 01/v03.cbz"),
    )
    .unwrap();
    shelf.rescan().await;
    fs::remove_dir_all(shelf.path(0, NAMED)).unwrap();

    shelf.rescan().await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn leaves_what_a_deleted_folder_had_behind_when_the_library_is_linked_again() {
    let shelf = shelf_with_a_deleted_folder("follow-refused-linked-again").await;
    fs::create_dir_all(shelf.path(0, FOLDER)).unwrap();
    fs::rename(
        shelf.path(0, "Sample Series 07/v03.cbz"),
        shelf.path(0, "Sample Series 01/v03.cbz"),
    )
    .unwrap();
    shelf.rescan().await;
    let (id, folder) = shelf.folders.first().unwrap();
    shelf.library.remove_folder(*id).await.unwrap();

    shelf
        .library
        .add_folder(folder.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn leaves_what_a_deleted_folder_had_behind_when_a_new_one_holds_another_series() {
    let shelf = Shelf::new(
        "follow-folder-made-again",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 07/v02.cbz", 2, NAMING),
        ],
    )
    .await;
    shelf.edit(FOLDER, everything_edited()).await;
    fs::remove_dir_all(shelf.path(0, FOLDER)).unwrap();
    shelf.rescan().await;
    write_book_with(&shelf.path(0, "Sample Series 01/v04.cbz"), 4, Some(NAMING));

    shelf.rescan().await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn takes_along_what_every_folder_had_once_they_are_linked_again_naming_one_series() {
    let shelf = Shelf::new(
        "follow-both-linked-again",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 02/v02.cbz", 2, PLAIN),
        ],
    )
    .await;
    shelf.edit(FOLDER, titled(GIVEN)).await;
    shelf.edit(OTHER_FOLDER, marked()).await;
    let (id, folder) = shelf.folders.first().unwrap();
    shelf.library.remove_folder(*id).await.unwrap();
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 02/v02.cbz", 2, NAMING);

    shelf
        .library
        .add_folder(folder.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert!(shelf.is_marked(GIVEN).await);
}

#[tokio::test]
async fn gives_a_series_back_what_it_lost_before_edits_went_along() {
    let shelf = Shelf::new(
        "follow-lost-before",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 01/v02.cbz", 2, PLAIN),
        ],
    )
    .await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 01/v02.cbz", 2, NAMING);
    shelf.rescan().await;
    shelf.edit_what_the_folder_left().await;
    shelf.forget_how_series_joined().await;
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
}

#[tokio::test]
async fn leaves_what_a_renamed_folder_had_behind_when_another_takes_its_old_name() {
    let shelf = edited_shelf("follow-old-name").await;
    fs::rename(shelf.path(0, FOLDER), shelf.path(0, "Sample Series 05")).unwrap();
    shelf.rescan().await;
    write_book_with(&shelf.path(0, "Sample Series 01/v09.cbz"), 9, Some(NAMING));
    shelf.rescan().await;
    fs::remove_dir_all(shelf.path(0, "Sample Series 05")).unwrap();

    shelf.rescan().await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

#[tokio::test]
async fn takes_only_the_mark_along_when_a_renamed_folder_is_split_over_two_series() {
    let shelf = edited_shelf("follow-split").await;
    let other_naming = "<ComicInfo><Series>Sample Series 08</Series></ComicInfo>";
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 01/v02.cbz", 2, other_naming);
    for (book, folder) in [("v01.cbz", NAMED), ("v02.cbz", "Sample Series 08")] {
        fs::create_dir_all(shelf.path(0, folder)).unwrap();
        fs::rename(
            shelf.path(0, FOLDER).join(book),
            shelf.path(0, folder).join(book),
        )
        .unwrap();
    }
    fs::remove_dir(shelf.path(0, FOLDER)).unwrap();

    shelf.rescan().await;

    for title in [NAMED, "Sample Series 08"] {
        let only_marked = Kept {
            title: title.to_owned(),
            is_marked_adult: true,
            ..Kept::default()
        };
        assert_eq!(shelf.kept(title).await, only_marked);
    }
}

#[tokio::test]
async fn names_the_earlier_series_wherever_a_series_or_a_book_of_it_is_shown() {
    let shelf = Shelf::new(
        "follow-names-earlier",
        &[("Sample Series 01/v01.cbz", 1, PLAIN)],
    )
    .await;
    let earlier = shelf.series(FOLDER).await.id;
    assert_eq!(
        shelf.earlier_series(FOLDER).await,
        NamedEverywhere::default()
    );
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);

    shelf.rescan().await;

    assert_eq!(
        shelf.earlier_series(NAMED).await,
        NamedEverywhere {
            overview: vec![earlier],
            opened: vec![earlier],
            place: vec![earlier],
        }
    );
}

#[tokio::test]
async fn names_the_earlier_series_of_a_folder_linked_again_once_its_files_name_a_series() {
    let shelf = Shelf::new(
        "follow-names-linked-again",
        &[("Sample Series 01/v01.cbz", 1, PLAIN)],
    )
    .await;
    let earlier = shelf.series(FOLDER).await.id;
    let (id, folder) = shelf.folders.first().unwrap();
    shelf.library.remove_folder(*id).await.unwrap();
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);

    shelf
        .library
        .add_folder(folder.path().to_path_buf())
        .await
        .unwrap();

    assert_eq!(shelf.earlier_series(NAMED).await.opened, [earlier]);
}

#[tokio::test]
async fn names_the_earlier_series_once_its_last_other_book_is_gone() {
    let shelf = Shelf::new(
        "follow-names-last-gone",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 01/v02.cbz", 2, PLAIN),
        ],
    )
    .await;
    let earlier = shelf.series(FOLDER).await.id;
    shelf.edit(FOLDER, everything_edited()).await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    fs::remove_file(shelf.path(0, "Sample Series 01/v02.cbz")).unwrap();

    shelf.rescan().await;

    let title = shelf.titles().await.remove(0);
    assert_eq!(
        (title.as_str(), shelf.earlier_series(&title).await.overview),
        (GIVEN, vec![earlier])
    );
}

#[tokio::test]
async fn names_the_earlier_series_of_a_renamed_folder_whose_other_book_was_deleted() {
    let shelf = edited_shelf("follow-names-renamed-rest-gone").await;
    let earlier = shelf.series(GIVEN).await.id;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    fs::remove_file(shelf.path(0, "Sample Series 01/v02.cbz")).unwrap();
    fs::rename(shelf.path(0, FOLDER), shelf.path(0, "Sample Series 05")).unwrap();

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert_eq!(shelf.earlier_series(GIVEN).await.opened, [earlier]);
}

#[tokio::test]
async fn names_no_earlier_series_for_one_that_gets_its_books_back() {
    let mut shelf = Shelf::new(
        "follow-names-undone",
        &[("Sample Series 01/v01.cbz", 1, PLAIN)],
    )
    .await;
    let own = shelf.series(FOLDER).await.id;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.rescan().await;

    for _ in 0..2 {
        shelf.link_again(PLAIN).await;
        assert_eq!(shelf.series(FOLDER).await.id, own);
        assert_eq!(
            shelf.earlier_series(FOLDER).await,
            NamedEverywhere::default()
        );
        shelf.link_again(NAMING).await;
        assert_eq!(shelf.earlier_series(NAMED).await.overview, [own]);
    }
}

/// A folder whose book joined a bigger series and was then moved into that one's own folder.
async fn shelf_with_a_folder_that_joined(name: &str) -> Shelf {
    let shelf = Shelf::new(
        name,
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 07/v02.cbz", 2, NAMING),
            ("Sample Series 07/v03.cbz", 3, NAMING),
        ],
    )
    .await;
    let own = shelf.series(FOLDER).await.id;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.rescan().await;
    shelf.move_book("Sample Series 01/v01.cbz", "Sample Series 07/v01.cbz");
    shelf.rescan().await;
    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.earlier_series(NAMED).await.opened, [own]);
    shelf
}

#[tokio::test]
async fn names_no_series_as_earlier_once_its_folder_holds_something_else() {
    let shelf = shelf_with_a_folder_that_joined("follow-names-reused").await;
    shelf.put("Sample Series 01/v09.cbz", 9, PLAIN);

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [FOLDER, NAMED]);
    assert_eq!(
        shelf.earlier_series(NAMED).await,
        NamedEverywhere::default()
    );
}

#[tokio::test]
async fn leaves_what_a_folder_that_joined_got_since_behind_when_a_book_of_that_series_comes_back() {
    let shelf = shelf_with_a_folder_that_joined("follow-reused").await;
    shelf.put("Sample Series 01/v09.cbz", 9, PLAIN);
    shelf.rescan().await;
    shelf.edit(FOLDER, everything_edited()).await;
    shelf.label(GIVEN, "Sample Shelf", "my tag").await;
    fs::remove_file(shelf.path(0, "Sample Series 01/v09.cbz")).unwrap();
    shelf.rescan().await;
    shelf.put("Sample Series 01/v10.cbz", 10, NAMING);

    for _ in 0..2 {
        shelf.rescan().await;

        assert_eq!(shelf.titles().await, [NAMED]);
        assert_eq!(shelf.kept(NAMED).await, nothing_kept());
        assert_eq!(
            shelf.earlier_series(NAMED).await,
            NamedEverywhere::default()
        );
    }
}

#[tokio::test]
async fn names_no_series_that_got_its_books_back_for_one_that_gets_others() {
    let mut shelf = Shelf::new(
        "follow-undone-then-others",
        &[("Sample Series 01/v01.cbz", 1, PLAIN)],
    )
    .await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.rescan().await;
    shelf.link_again(PLAIN).await;
    shelf.edit(FOLDER, everything_edited()).await;

    shelf
        .link(&[("Sample Series 07/v12.cbz", 12, NAMING)])
        .await;

    assert_eq!(shelf.titles().await, [NAMED, GIVEN]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
    assert_eq!(
        shelf.earlier_series(NAMED).await,
        NamedEverywhere::default()
    );
}

#[tokio::test]
async fn takes_along_what_a_refused_series_got_with_books_of_its_own_since() {
    let mut shelf = shelf_with_a_deleted_folder("follow-refused-then-used").await;
    shelf.put("Sample Series 01/v04.cbz", 4, NAMING);
    shelf.rescan().await;
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
    fs::remove_dir_all(shelf.path(0, FOLDER)).unwrap();
    shelf.rescan().await;
    shelf.put("Sample Series 01/v01.cbz", 1, PLAIN);
    shelf.rescan().await;
    shelf.edit(GIVEN, titled("Sample Series Used Again")).await;
    fs::remove_dir_all(shelf.path(0, NAMED)).unwrap();
    shelf.rescan().await;

    shelf.link_again(NAMING).await;

    assert_eq!(shelf.titles().await, ["Sample Series Used Again"]);
}

#[tokio::test]
async fn leaves_what_a_refused_series_had_behind_when_an_untagged_book_is_linked_with_the_rest() {
    let mut shelf = shelf_with_a_deleted_folder("follow-refused-mixed").await;
    shelf.put("Sample Series 01/v04.cbz", 4, NAMING);
    shelf.rescan().await;
    shelf.unlink(0).await;
    shelf.put("Sample Series 01/v00.cbz", 5, PLAIN);

    shelf.relink(0).await;
    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [NAMED]);
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
}

/// Two linked folders of one series, a title given to the one and a mark to the other, that were taken out of the library and tagged.
async fn two_folders_tagged_while_unlinked(name: &str) -> Shelf {
    let mut shelf = Shelf::new(name, &[("Sample Series 01/v01.cbz", 1, PLAIN)]).await;
    shelf.link(&[("Sample Series 02/v02.cbz", 2, PLAIN)]).await;
    shelf.edit(FOLDER, titled(GIVEN)).await;
    shelf.edit(OTHER_FOLDER, marked()).await;
    shelf.unlink(0).await;
    shelf.unlink(1).await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    let second = shelf.path(1, "Sample Series 02/v02.cbz");
    write_book_with(&second, 2, Some(NAMING));
    change(&second);
    shelf
}

#[tokio::test]
async fn takes_the_rest_along_once_folders_linked_one_after_the_other_are_linked_the_other_way() {
    let mut shelf = two_folders_tagged_while_unlinked("follow-two-roots").await;
    shelf.relink(0).await;
    shelf.relink(1).await;
    assert_eq!(shelf.titles().await, [GIVEN]);
    assert!(!shelf.is_marked(GIVEN).await);
    shelf.unlink(0).await;
    shelf.unlink(1).await;

    shelf.relink(1).await;
    shelf.relink(0).await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert!(shelf.is_marked(GIVEN).await);
}

#[tokio::test]
async fn gives_a_folder_linked_again_beside_others_its_own_back_once_the_others_are_gone() {
    let mut shelf = Shelf::new(
        "follow-beside-others",
        &[("Sample Series 01/v01.cbz", 1, PLAIN)],
    )
    .await;
    shelf.link(&[("Sample Series 07/v02.cbz", 2, NAMING)]).await;
    shelf.edit(FOLDER, everything_edited()).await;
    shelf.label(GIVEN, "Sample Shelf", "my tag").await;
    shelf.link_again(NAMING).await;
    assert_eq!(shelf.kept(NAMED).await, nothing_kept());
    shelf.unlink(1).await;

    shelf.rescan().await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert_eq!(shelf.kept(GIVEN).await, everything_kept(GIVEN));
}

#[tokio::test]
async fn takes_the_rest_along_once_a_folder_whose_scan_was_cut_is_linked_again_whole() {
    let mut shelf = Shelf::new(
        "follow-cut-scan",
        &[
            ("Sample Series 01/v01.cbz", 1, PLAIN),
            ("Sample Series 02/v02.cbz", 2, PLAIN),
        ],
    )
    .await;
    shelf.edit(FOLDER, titled(GIVEN)).await;
    shelf.edit(OTHER_FOLDER, marked()).await;
    shelf.unlink(0).await;
    shelf.tag("Sample Series 01/v01.cbz", 1, NAMING);
    shelf.tag("Sample Series 02/v02.cbz", 2, NAMING);
    let aside = ScratchFolder::new("follow-cut-scan-aside");
    fs::create_dir_all(aside.path()).unwrap();
    let not_yet_scanned = aside.path().join(OTHER_FOLDER);
    fs::rename(shelf.path(0, OTHER_FOLDER), &not_yet_scanned).unwrap();
    shelf.relink(0).await;
    fs::rename(&not_yet_scanned, shelf.path(0, OTHER_FOLDER)).unwrap();
    shelf.rescan().await;
    assert!(!shelf.is_marked(GIVEN).await);
    shelf.unlink(0).await;

    shelf.relink(0).await;

    assert_eq!(shelf.titles().await, [GIVEN]);
    assert!(shelf.is_marked(GIVEN).await);
}
