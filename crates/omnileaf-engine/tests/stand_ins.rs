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
    collections::{BTreeMap, BTreeSet},
    fs,
    path::Path,
};

use books::write_book_with;
use omnileaf_engine::{
    LabelChanges, Library, LibraryListing, NumberedName, StandInKind, StandInsAsked, StandInsFound,
};
use support::{FixedClock, ScratchFolder};

const WRITERS: [&str; 6] = [
    "Author A", "Author B", "Author C", "Author D", "Author E", "Author F",
];
const CATEGORIES: [&str; 6] = [
    "Category A",
    "Category B",
    "Category C",
    "Category D",
    "Category E",
    "Category F",
];
const ASKED_ONLY: [&str; 6] = [
    "Asked A", "Asked B", "Asked C", "Asked D", "Asked E", "Asked F",
];
const LIBRARIES: usize = 4;

fn comic_info(writer: &str) -> String {
    format!("<ComicInfo><Writer>{writer}</Writer><Tags>Tag {writer}</Tags></ComicInfo>")
}

fn series_folder(number: usize) -> String {
    format!("Sample Series {number:02}")
}

fn file_name(number: usize) -> String {
    format!("v{number:02}.cbz")
}

fn write_series(comics: &Path, number: usize, writer: &str) {
    let book = comics.join(series_folder(number)).join(file_name(number));
    write_book_with(
        &book,
        u64::try_from(number).unwrap(),
        Some(&comic_info(writer)),
    );
}

fn owned(names: &[&str]) -> Vec<String> {
    names.iter().map(|&name| name.to_owned()).collect()
}

struct Shelf {
    library: Library,
    comics: ScratchFolder,
    home: ScratchFolder,
}

impl Shelf {
    async fn with(name: &str, writers: &[&str]) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        for (number, writer) in (1..).zip(writers) {
            write_series(comics.path(), number, writer);
        }
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Self::open(&home).await;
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

    async fn open(home: &ScratchFolder) -> Library {
        Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap()
    }

    async fn rescan(&self) {
        self.library.rescan_folders().await.unwrap();
    }

    fn root_name(&self) -> String {
        self.comics
            .path()
            .file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .to_owned()
    }

    async fn series_ids(&self) -> BTreeMap<String, String> {
        self.library
            .series(LibraryListing::default(), None)
            .await
            .unwrap()
            .series
            .into_iter()
            .map(|series| (series.id.to_string(), series.title))
            .collect()
    }

    async fn category_ids(&self) -> BTreeMap<String, String> {
        self.library
            .categories()
            .await
            .unwrap()
            .into_iter()
            .map(|category| {
                let id = serde_json::to_value(&category.id).unwrap();
                (id.as_str().unwrap().to_owned(), category.name)
            })
            .collect()
    }

    async fn ask(&self, kind: StandInKind, names: Vec<String>) -> StandInsFound {
        let [found] = self
            .library
            .stand_in_numbers(vec![StandInsAsked { kind, names }])
            .await
            .unwrap()
            .try_into()
            .unwrap();
        found
    }

    /// Every stand-in the library keeps, read from its database, so a test sees what is kept without asking for it.
    fn kept(&self, kind: &str) -> BTreeMap<String, u32> {
        let connection =
            rusqlite::Connection::open(self.home.path().join("library.sqlite")).unwrap();
        let mut statement = connection
            .prepare("SELECT name, number FROM stand_in WHERE kind = ?1")
            .unwrap();
        statement
            .query_map([kind], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }
}

fn numbers(numbered: &[NumberedName]) -> BTreeSet<u32> {
    numbered.iter().map(|numbered| numbered.number).collect()
}

fn one_to(count: usize) -> BTreeSet<u32> {
    (1..=u32::try_from(count).unwrap()).collect()
}

fn order_of(found: &StandInsFound, shown_as: &BTreeMap<String, String>) -> Vec<String> {
    let mut sorted = found.numbers.clone();
    sorted.sort_by_key(|numbered| numbered.number);
    sorted
        .into_iter()
        .map(|numbered| {
            shown_as
                .get(&numbered.name)
                .cloned()
                .unwrap_or(numbered.name)
        })
        .collect()
}

async fn create_categories(shelf: &Shelf) {
    let first = shelf
        .library
        .series(LibraryListing::default(), None)
        .await
        .unwrap()
        .series
        .remove(0)
        .id;
    shelf
        .library
        .label_series(
            vec![first],
            LabelChanges {
                categories_added: Vec::new(),
                categories_removed: Vec::new(),
                categories_created: owned(&CATEGORIES),
                tags_added: Vec::new(),
                tags_removed: Vec::new(),
                tag_sources: None,
            },
        )
        .await
        .unwrap();
}

#[tokio::test]
async fn numbers_each_kind_the_library_holds_from_one_with_no_gaps() {
    let shelf = Shelf::with("stand-ins-no-gaps", &WRITERS).await;
    let folders: Vec<String> = (1..=WRITERS.len()).map(series_folder).collect();

    let people = shelf.ask(StandInKind::Person, owned(&WRITERS)).await;
    let series = shelf
        .ask(
            StandInKind::Series,
            shelf.series_ids().await.into_keys().collect(),
        )
        .await;
    let shown_folders = shelf.ask(StandInKind::Folder, folders.clone()).await;

    assert_eq!(numbers(&people.numbers), one_to(WRITERS.len()));
    assert_eq!(numbers(&series.numbers), one_to(WRITERS.len()));
    assert_eq!(shown_folders.numbers.len(), folders.len());
    let kept_folders = shelf.kept("folder");
    assert_eq!(
        kept_folders.values().copied().collect::<BTreeSet<_>>(),
        one_to(kept_folders.len())
    );
    assert!(
        kept_folders.contains_key(&shelf.root_name()),
        "{kept_folders:?}"
    );
}

#[tokio::test]
async fn answers_only_the_names_asked_about() {
    let shelf = Shelf::with("stand-ins-asked", &WRITERS).await;

    let found = shelf.ask(StandInKind::Person, owned(&WRITERS[..1])).await;

    assert_eq!(found.numbers.len(), 1);
    assert_eq!(found.numbers[0].name, WRITERS[0]);
}

#[tokio::test]
async fn gives_the_same_names_other_numbers_in_another_library_for_every_kind() {
    let mut orders: BTreeMap<&str, BTreeSet<Vec<String>>> = BTreeMap::new();
    for library in 0..LIBRARIES {
        let mut arriving = WRITERS;
        arriving.rotate_left(library);
        let shelf = Shelf::with(&format!("stand-ins-library-{library}"), &arriving).await;
        create_categories(&shelf).await;
        let series = shelf.series_ids().await;
        let categories = shelf.category_ids().await;
        let tags: Vec<String> = WRITERS
            .iter()
            .map(|writer| format!("Tag {writer}"))
            .collect();
        let folders: Vec<String> = (1..=WRITERS.len()).map(series_folder).collect();
        let files: Vec<String> = (1..=WRITERS.len()).map(file_name).collect();
        let none = BTreeMap::new();

        for (kind, name, asked, shown_as) in [
            (StandInKind::Person, "people", owned(&WRITERS), &none),
            (StandInKind::Tag, "tags", tags, &none),
            (StandInKind::Folder, "folders", folders, &none),
            (
                StandInKind::Series,
                "series",
                series.keys().cloned().collect(),
                &series,
            ),
            (
                StandInKind::Category,
                "categories",
                categories.keys().cloned().collect(),
                &categories,
            ),
            (StandInKind::File, "files", files, &none),
            (StandInKind::Server, "servers", owned(&ASKED_ONLY), &none),
        ] {
            let found = shelf.ask(kind, asked).await;
            assert_eq!(found.numbers.len(), WRITERS.len(), "{name}");
            orders
                .entry(name)
                .or_default()
                .insert(order_of(&found, shown_as));
        }
    }
    for (kind, seen) in orders {
        assert!(
            seen.len() > 1,
            "{LIBRARIES} libraries numbered their {kind} alike: {seen:?}"
        );
    }
}

#[tokio::test]
async fn keeps_every_number_across_a_restart_and_a_rescan() {
    let shelf = Shelf::with("stand-ins-restart", &WRITERS).await;
    let first = shelf.ask(StandInKind::Person, owned(&WRITERS)).await;
    let kept = (
        shelf.kept("series"),
        shelf.kept("folder"),
        shelf.kept("tag"),
    );
    drop(shelf.library);

    let reopened = Shelf::open(&shelf.home).await;
    let shelf = Shelf {
        library: reopened,
        comics: shelf.comics,
        home: shelf.home,
    };
    let after_restart = shelf.ask(StandInKind::Person, owned(&WRITERS)).await;
    shelf.rescan().await;
    let after_rescan = shelf.ask(StandInKind::Person, owned(&WRITERS)).await;

    assert_eq!(numbers_by_name(&after_restart), numbers_by_name(&first));
    assert_eq!(numbers_by_name(&after_rescan), numbers_by_name(&first));
    assert_eq!(
        (
            shelf.kept("series"),
            shelf.kept("folder"),
            shelf.kept("tag")
        ),
        kept
    );
}

fn numbers_by_name(found: &StandInsFound) -> BTreeMap<String, u32> {
    found
        .numbers
        .iter()
        .map(|numbered| (numbered.name.clone(), numbered.number))
        .collect()
}

#[tokio::test]
async fn forgets_what_leaves_the_library_and_numbers_a_returning_name_anew() {
    let shelf = Shelf::with("stand-ins-return", &WRITERS[..3]).await;
    let first = numbers_by_name(&shelf.ask(StandInKind::Person, owned(&WRITERS[..3])).await);
    shelf.ask(StandInKind::File, vec![file_name(3)]).await;

    fs::remove_dir_all(shelf.comics.path().join(series_folder(3))).unwrap();
    shelf.rescan().await;

    assert!(!shelf.kept("person").contains_key(WRITERS[2]));
    assert!(!shelf.kept("folder").contains_key(&series_folder(3)));
    assert!(!shelf.kept("file").contains_key(&file_name(3)));
    assert!(
        !shelf
            .kept("tag")
            .contains_key(&format!("Tag {}", WRITERS[2]))
    );

    write_series(shelf.comics.path(), 3, WRITERS[2]);
    shelf.rescan().await;
    let returned = shelf.ask(StandInKind::Person, owned(&WRITERS[..3])).await;

    let highest = first.values().copied().max().unwrap();
    assert!(
        returned.number_of(WRITERS[2]).unwrap() > highest,
        "{returned:?} after {first:?}"
    );
}

#[tokio::test]
async fn forgets_a_folder_once_it_is_unlinked() {
    let shelf = Shelf::with("stand-ins-unlink", &WRITERS[..1]).await;
    shelf.ask(StandInKind::Person, Vec::new()).await;
    assert!(shelf.kept("folder").contains_key(&shelf.root_name()));
    let linked = shelf
        .library
        .folders(None)
        .await
        .unwrap()
        .folders
        .into_iter()
        .find(|folder| folder.name == shelf.root_name())
        .unwrap();

    shelf.library.remove_folder(linked.id).await.unwrap();

    assert!(!shelf.kept("folder").contains_key(&shelf.root_name()));
    assert_eq!(shelf.kept("person"), BTreeMap::new());
}

#[tokio::test]
async fn names_a_series_and_a_folder_in_the_report_s_log_by_their_stand_ins() {
    let shelf = Shelf::with("stand-ins-log", &WRITERS[..2]).await;
    let root = shelf.root_name();

    let cleaned = shelf.library.log_stand_ins().await.unwrap().clean(&format!(
        "INFO scan: Sample Series 01 gained a book in {root}"
    ));

    let series = shelf.series_ids().await;
    let (series_id, _) = series
        .iter()
        .find(|(_, title)| title.as_str() == "Sample Series 01")
        .unwrap();
    let series_number = shelf.kept("series")[series_id];
    let folder_number = shelf.kept("folder")[&root];
    assert_eq!(
        cleaned,
        format!("INFO scan: Series {series_number:02} gained a book in Folder {folder_number:02}")
    );
    assert_eq!(shelf.kept("person"), BTreeMap::new());
    assert_eq!(shelf.kept("file"), BTreeMap::new());
}

#[tokio::test]
async fn forgets_a_name_never_in_the_library_once_the_app_starts_again() {
    let shelf = Shelf::with("stand-ins-never-linked", &WRITERS[..1]).await;
    shelf
        .ask(StandInKind::Folder, vec!["Never Linked".to_owned()])
        .await;
    assert!(shelf.kept("folder").contains_key("Never Linked"));
    drop(shelf.library);

    let reopened = Shelf::open(&shelf.home).await;

    let shelf = Shelf {
        library: reopened,
        comics: shelf.comics,
        home: shelf.home,
    };
    assert!(!shelf.kept("folder").contains_key("Never Linked"));
    assert!(shelf.kept("folder").contains_key(&shelf.root_name()));
}
