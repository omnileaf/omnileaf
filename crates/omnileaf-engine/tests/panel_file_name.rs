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
    AdultContent, AdultTreatment, DetailEdits, Library, LibraryListing, PLAIN_PANEL_FILE_NAME,
    PageCrop, PagePath, ResourceRouter, SeriesBookListing, SeriesId,
};
use support::{FixedClock, ScratchFolder};

const SERIES: &str = "Sample Series 03";
const RATED_ADULT: &str = "<ComicInfo><AgeRating>R18+</AgeRating></ComicInfo>";

struct Shelf {
    library: Library,
    router: ResourceRouter,
    _comics: ScratchFolder,
    _home: ScratchFolder,
    _cache: ScratchFolder,
}

impl Shelf {
    async fn holding(name: &str, comic_info: Option<&str>) -> Self {
        let comics = ScratchFolder::new(&format!("{name}-comics"));
        let book = format!("{SERIES}/{SERIES} v02.cbz");
        write_book_with(&comics.path().join(book), 1, comic_info);
        let home = ScratchFolder::new(&format!("{name}-home"));
        let cache = ScratchFolder::new(&format!("{name}-cache"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        library
            .add_folder(comics.path().to_path_buf())
            .await
            .unwrap();
        Self {
            library,
            router: ResourceRouter::open(cache.path()).unwrap(),
            _comics: comics,
            _home: home,
            _cache: cache,
        }
    }

    async fn series(&self) -> SeriesId {
        let listed = self.library.series(LibraryListing::default(), None).await;
        listed.unwrap().series.first().unwrap().id
    }

    async fn second_page(&self) -> PagePath {
        let listing = SeriesBookListing::default();
        let listed = self
            .library
            .series_books(self.series().await, listing, None)
            .await
            .unwrap();
        self.second_page_of(listed.books.first().unwrap().id).await
    }

    async fn second_page_of(&self, book: omnileaf_engine::BookId) -> PagePath {
        let opened = self.router.open_book(&self.library, book, Vec::new()).await;
        opened.unwrap().pages.get(1).unwrap().path
    }

    async fn treat_adult_books(&self, treatment: AdultTreatment) {
        let content = AdultContent {
            treatment,
            ..AdultContent::default()
        };
        self.library.set_adult_content(content).await.unwrap();
    }

    async fn edit(&self, title: Option<&str>, is_marked_adult: bool) {
        let edits = DetailEdits {
            title: title.map(str::to_owned),
            people: None,
            tags: None,
            summary: None,
            is_marked_adult,
        };
        self.library
            .edit_series_details(self.series().await, edits)
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn names_a_panel_by_what_the_app_shows_and_not_by_the_file() {
    let shelf = Shelf::holding("panel-name-shown", None).await;
    let page = shelf.second_page().await;

    let as_found = shelf.library.panel_file_name(page).await.unwrap();
    shelf.edit(Some("Sample Renamed: Series"), false).await;
    let renamed = shelf.library.panel_file_name(page).await.unwrap();
    let cropped = page.cropped(PageCrop::Borders);

    assert_eq!(as_found, "Sample Series 03 Volume 2 p2.png");
    assert_eq!(renamed, "Sample Renamed Series Volume 2 p2.png");
    assert_eq!(
        shelf.library.panel_file_name(cropped).await.unwrap(),
        renamed
    );
}

#[tokio::test]
async fn says_nothing_of_an_adult_book_while_the_library_blurs_or_hides_it() {
    let rated = Shelf::holding("panel-name-rated", Some(RATED_ADULT)).await;
    let marked = Shelf::holding("panel-name-marked", None).await;
    marked.edit(None, true).await;

    for shelf in [rated, marked] {
        let page = shelf.second_page().await;
        let mut names = Vec::new();
        for treatment in [
            AdultTreatment::Show,
            AdultTreatment::Blur,
            AdultTreatment::Hide,
        ] {
            shelf.treat_adult_books(treatment).await;
            names.push(shelf.library.panel_file_name(page).await.unwrap());
        }

        assert_eq!(
            names,
            [
                "Sample Series 03 Volume 2 p2.png",
                PLAIN_PANEL_FILE_NAME,
                PLAIN_PANEL_FILE_NAME
            ]
        );
    }
}

#[tokio::test]
async fn says_nothing_of_the_book_in_screenshot_mode() {
    let shelf = Shelf::holding("panel-name-screenshot", None).await;
    let page = shelf.second_page().await;

    shelf.library.set_screenshot_mode(true);
    let while_on = shelf.library.panel_file_name(page).await.unwrap();
    shelf.library.set_screenshot_mode(false);
    let while_off = shelf.library.panel_file_name(page).await.unwrap();

    assert_eq!(while_on, PLAIN_PANEL_FILE_NAME);
    assert_eq!(while_off, "Sample Series 03 Volume 2 p2.png");
}

#[tokio::test]
async fn says_nothing_of_a_file_outside_the_library() {
    let shelf = Shelf::holding("panel-name-outside", None).await;
    let outside = ScratchFolder::new("panel-name-outside-file");
    let file = outside.path().join("private notes.cbz");
    write_book_with(&file, 9, None);
    let opened = shelf.library.open_file(file).await.unwrap();
    assert!(!opened.is_in_library);
    let page = shelf.second_page_of(opened.book).await;

    let name = shelf.library.panel_file_name(page).await.unwrap();

    assert_eq!(name, PLAIN_PANEL_FILE_NAME);
}
