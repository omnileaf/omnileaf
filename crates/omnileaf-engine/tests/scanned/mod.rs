#![expect(
    clippy::unwrap_used,
    reason = "each test scans its own folder in a scratch library, so a failed set-up should stop the test"
)]

use std::path::Path;

use omnileaf_db::{
    catalog::{
        BookListing, PageRequest, PageSize, SeriesListing, SeriesOrder, SeriesSort, SeriesSummary,
        series_books, series_page,
    },
    rusqlite::{Connection, OpenFlags},
};
use omnileaf_engine::{FolderId, FolderScan, FolderScanState, Library};

use crate::support::{FixedClock, ScratchFolder};

const DATABASE_FILE: &str = "library.sqlite";

pub(crate) struct Scanned {
    pub(crate) library: Library,
    pub(crate) home: ScratchFolder,
    pub(crate) id: FolderId,
}

impl Scanned {
    pub(crate) async fn folder(
        name: &str,
        folder: &Path,
    ) -> (Self, FolderScan, Vec<FolderScanState>) {
        let home = ScratchFolder::new(&format!("{name}-home"));
        let library = Library::open(home.path().to_path_buf(), FixedClock)
            .await
            .unwrap();
        let mut told = library.folder_scans().subscribe();
        let scan = library
            .add_folder(folder.to_path_buf(), |_| {})
            .await
            .unwrap();
        let progress = std::iter::from_fn(|| told.try_recv().ok()).collect();
        let page = library.folders(None).await.unwrap();
        let id = page.folders.last().unwrap().id;
        (Self { library, home, id }, scan, progress)
    }

    pub(crate) fn series(&self) -> Vec<(String, u32)> {
        self.series_summaries()
            .into_iter()
            .map(|series| (series.title, series.book_count))
            .collect()
    }

    pub(crate) fn books_in(&self, title: &str) -> Vec<String> {
        let series = self
            .series_summaries()
            .into_iter()
            .find(|series| series.title == title)
            .unwrap();
        series_books(
            &self.connection(),
            series.id,
            BookListing::IN_ORDER,
            &whole_page(),
        )
        .unwrap()
        .items
        .into_iter()
        .map(|book| book.title)
        .collect()
    }

    pub(crate) fn connection(&self) -> Connection {
        Connection::open_with_flags(
            self.home.path().join(DATABASE_FILE),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap()
    }

    fn series_summaries(&self) -> Vec<SeriesSummary> {
        series_page(
            &self.connection(),
            &SeriesListing::unfiltered(SeriesSort::ascending(SeriesOrder::Title)),
            &whole_page(),
        )
        .unwrap()
        .items
    }
}

pub(crate) fn whole_page() -> PageRequest {
    PageRequest {
        after: None,
        size: PageSize::try_from(PageSize::MAX).unwrap(),
    }
}

pub(crate) fn owned(rows: &[(&str, u32)]) -> Vec<(String, u32)> {
    rows.iter()
        .map(|(title, books)| ((*title).to_owned(), *books))
        .collect()
}
