use omnileaf_db::{
    catalog::BookToRead,
    limits::MAX_COVER_PICTURE_BYTES,
    store::{CoverOrigin, CoverPicture, LibraryUndo, SeriesCoverChange, Store, Writer},
};
use omnileaf_formats::{Book, FormatError};
use omnileaf_imaging::{
    CoverCut, ImageFormat, ImagingError, PageFormat, draw_cover, is_bare_cover,
};
use omnileaf_sync_proto::{COVER_PARTS, CoverPlacementError};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::{
    BookId, DetailSubmission, Library, LibraryError, LibraryUndoId, PageCrop, PagePath,
    PageThumbnailPath, PickedPicturePath, ReadingDirection, ResourceRouter, SeriesId,
    cover_thumbnails::CoverThumbnails, decode_permits::DecodePermits,
    file_in_storage::FileInStorage, file_stamp::FileStamp, lane::LaneStopped,
    saturating_u32::saturating_u32,
};

/// What a series is to be shown by, as a person picks it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CoverChoice {
    /// The cover of the series' own files.
    Original,
    Page {
        page: PagePath,
        placement: CoverPlacement,
    },
    Picture {
        picture: PickedPicturePath,
        placement: CoverPlacement,
    },
}

/// The part of an upright page or picture a cover shows, in millionths of its width and height; a cover is half as high again as wide, which gives the height.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CoverPlacement {
    pub left: u32,
    pub top: u32,
    pub width: u32,
}

/// The pages of a book a cover can be chosen from.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CoverPages {
    /// The book's file can't be reached, as when its drive isn't connected.
    OutOfReach,
    Listed {
        pages: Vec<CoverPage>,
        /// Absent when the book's details don't say which way it reads.
        reading_direction: Option<ReadingDirection>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CoverPage {
    pub path: PagePath,
    pub thumbnail: PageThumbnailPath,
}

#[derive(Debug, thiserror::Error)]
pub enum SeriesCoverError {
    #[error("draw a series' cover while the covers are closed")]
    CoversClosed,
    #[error("use a picked picture that is no longer held")]
    PictureGone,
    #[error("hold a picked picture of more than {max} bytes")]
    PictureTooLarge { max: u64 },
    #[error("read a picked picture")]
    PictureUnread(#[source] std::io::Error),
    #[error("name a picked picture")]
    Randomness(#[from] getrandom::Error),
    #[error("read the placement of a series' cover")]
    Placement(#[from] CoverPlacementError),
    /// The book's file can't be reached, which `CoverPages::OutOfReach` tells while its pages are listed.
    #[error("read the page of a series' cover while its file is out of reach")]
    OutOfReach,
    #[error("read the page of a series' cover")]
    Page(#[from] FormatError),
    #[error("draw a series' cover from a {format:?} page")]
    PageKindUnsupported { format: PageFormat },
    #[error("draw a series' cover")]
    Draw(#[from] ImagingError),
    #[error("draw a series' cover on the background lane")]
    Lane(#[from] LaneStopped),
    #[error("run blocking work on a picked picture")]
    Interrupted(#[from] tokio::task::JoinError),
    #[error("change a series' cover in the library")]
    Library(#[from] LibraryError),
}

/// A cover ready to be written, with the book file it was drawn from.
pub(crate) struct DrawnCover {
    change: SeriesCoverChange,
    drawn_from: Option<PageSource>,
}

#[derive(Clone, Copy)]
struct PageSource {
    book: omnileaf_sync_proto::BookId,
    rev: u32,
}

impl CoverPlacement {
    fn kept(self) -> Result<omnileaf_sync_proto::CoverPlacement, CoverPlacementError> {
        omnileaf_sync_proto::CoverPlacement::new(self.left, self.top, self.width)
    }

    fn cut(self) -> CoverCut {
        let fraction = |parts: u32| f64::from(parts) / f64::from(COVER_PARTS);
        CoverCut {
            left: fraction(self.left),
            top: fraction(self.top),
            width: fraction(self.width),
        }
    }
}

impl SeriesCoverError {
    /// Whether the picture itself can't be opened, so that another is to be picked.
    #[must_use]
    pub const fn is_unusable_picture(&self) -> bool {
        matches!(
            self,
            Self::PictureTooLarge { .. } | Self::PictureUnread(_) | Self::Draw(_)
        )
    }
}

impl DrawnCover {
    const fn original() -> Self {
        Self {
            change: SeriesCoverChange::Original,
            drawn_from: None,
        }
    }

    /// The change to write, unless the page it was drawn from is no longer a page of the series.
    pub(crate) fn current(
        &self,
        writer: &Writer<'_>,
        series: SeriesId,
    ) -> Result<Option<&SeriesCoverChange>, omnileaf_db::Error> {
        let is_current = match self.drawn_from {
            Some(PageSource { book, rev }) => writer.still_holds_page(series.0, book, rev)?,
            None => true,
        };
        Ok(is_current.then_some(&self.change))
    }
}

impl Library {
    /// Saves edited details with the cover chosen beside them, all or nothing, and gives the handle that undoes them; only a cover needs `covers`.
    #[tracing::instrument(skip_all, fields(%id))]
    pub async fn edit_series_details_undoable(
        &self,
        covers: Option<&ResourceRouter>,
        id: SeriesId,
        submission: DetailSubmission,
    ) -> Result<Option<LibraryUndoId>, SeriesCoverError> {
        let choice = match submission.cover {
            Some(choice) => Some((choice, covers.ok_or(SeriesCoverError::CoversClosed)?)),
            None => None,
        };
        let drawn = match choice {
            Some((choice, covers)) if !self.recent_undo.has_saved(&submission).await => {
                Some(covers.drawn_cover(self, id, choice).await?)
            }
            _ => None,
        };
        let receipt = self
            .recent_undo
            .save_details(&self.store, id, (submission, drawn))
            .await?;
        if let Some((choice, covers)) = choice {
            covers.let_go_of_used_picture(choice);
        }
        Ok(receipt)
    }
}

impl ResourceRouter {
    /// Shows a series by another cover, and gives the handle that undoes it, or nothing when it was shown so already.
    #[tracing::instrument(skip_all, fields(%series))]
    pub async fn change_series_cover(
        &self,
        library: &Library,
        series: SeriesId,
        choice: CoverChoice,
    ) -> Result<Option<LibraryUndoId>, SeriesCoverError> {
        let session = library.recent_undo.session();
        let drawn = self.drawn_cover(library, series, choice).await?;
        let undo = write_cover(&library.store, series, drawn).await?;
        self.let_go_of_used_picture(choice);
        if undo.is_empty() {
            return Ok(None);
        }
        Ok(Some(library.recent_undo.keep(undo, session).await))
    }

    /// The pages of a book in reading order, for a person to choose a cover from.
    #[tracing::instrument(skip_all, fields(%book))]
    pub async fn cover_pages(
        &self,
        library: &Library,
        book: BookId,
    ) -> Result<CoverPages, SeriesCoverError> {
        let found = library
            .book_to_read(book)
            .await?
            .ok_or(LibraryError::BookNotFound { id: book })?;
        let Some(file) = library.book_file(&found) else {
            return Ok(CoverPages::OutOfReach);
        };
        let (app, scanned) = (file.app.clone(), ScannedFile::of(&found));
        let count = self
            .thumbnails()
            .run(app.as_ref(), move |_| page_count(&file, scanned))
            .await?;
        let count = match count {
            Err(SeriesCoverError::OutOfReach) => return Ok(CoverPages::OutOfReach),
            count => count?,
        };
        let pages = (0..count)
            .map(|index| {
                let path = PagePath {
                    book: found.id,
                    rev: found.rev,
                    index,
                    crop: PageCrop::Whole,
                };
                CoverPage {
                    path,
                    thumbnail: PageThumbnailPath(path),
                }
            })
            .collect();
        Ok(CoverPages::Listed {
            pages,
            reading_direction: library.written_reading_direction(book).await?,
        })
    }

    async fn drawn_cover(
        &self,
        library: &Library,
        series: SeriesId,
        choice: CoverChoice,
    ) -> Result<DrawnCover, SeriesCoverError> {
        match choice {
            CoverChoice::Original => Ok(DrawnCover::original()),
            CoverChoice::Page { page, placement } => {
                page_cover(self.thumbnails(), library, (series, page), placement).await
            }
            CoverChoice::Picture { picture, placement } => {
                placement.kept()?;
                let original = self
                    .picked_pictures()
                    .original(picture)
                    .ok_or(SeriesCoverError::PictureGone)?;
                let picture = self
                    .thumbnails()
                    .run(None, move |decodes| drawn(&original, placement, decodes))
                    .await??;
                Ok(DrawnCover {
                    change: SeriesCoverChange::Chosen(CoverOrigin::Picture, picture),
                    drawn_from: None,
                })
            }
        }
    }

    fn let_go_of_used_picture(&self, choice: CoverChoice) {
        if let CoverChoice::Picture { picture, .. } = choice {
            self.picked_pictures().forget(picture);
        }
    }
}

async fn write_cover(
    store: &Store,
    series: SeriesId,
    drawn: DrawnCover,
) -> Result<LibraryUndo, LibraryError> {
    store
        .write(move |writer| {
            let Some(change) = drawn.current(writer, series)? else {
                return Ok(Err(LibraryError::CoverPageGone));
            };
            Ok(writer
                .change_series_cover_undoable(series.0, change)?
                .ok_or(LibraryError::SeriesNotFound { id: series }))
        })
        .await?
}

async fn page_cover(
    thumbnails: &CoverThumbnails,
    library: &Library,
    (series, page): (SeriesId, PagePath),
    placement: CoverPlacement,
) -> Result<DrawnCover, SeriesCoverError> {
    let kept = placement.kept()?;
    let found = library
        .book_to_read(BookId(page.book))
        .await?
        .filter(|found| found.series == series.0 && found.rev == page.rev)
        .ok_or(LibraryError::CoverPageGone)?;
    let file = library
        .book_file(&found)
        .ok_or(SeriesCoverError::OutOfReach)?;
    let (app, scanned) = (file.app.clone(), ScannedFile::of(&found));
    let picture = thumbnails
        .run(app.as_ref(), move |decodes| {
            let index = usize::try_from(page.index).unwrap_or(usize::MAX);
            let image = open_scanned(&file, scanned)?
                .read_page(index)
                .map_err(|error| unread(&file, error))?;
            if let Some(format) = PageFormat::sniff(&image).filter(|kind| !kind.draws_covers()) {
                return Err(SeriesCoverError::PageKindUnsupported { format });
            }
            drawn(&image, placement, decodes)
        })
        .await??;
    Ok(DrawnCover {
        change: SeriesCoverChange::Chosen(
            CoverOrigin::Page {
                book: page.book,
                index: page.index,
                placement: kept,
            },
            picture,
        ),
        drawn_from: Some(PageSource {
            book: page.book,
            rev: page.rev,
        }),
    })
}

fn drawn(
    image: &[u8],
    placement: CoverPlacement,
    decodes: &DecodePermits,
) -> Result<CoverPicture, SeriesCoverError> {
    let _decoding = decodes.hold();
    let cover = draw_cover(image, placement.cut(), MAX_COVER_PICTURE_BYTES)?;
    readable_cover(cover.jpeg)
}

/// Names a cover only once it decodes, so every picture a library names is one a backup of it can bring back.
fn readable_cover(jpeg: Vec<u8>) -> Result<CoverPicture, SeriesCoverError> {
    if !is_bare_cover(&jpeg) {
        return Err(SeriesCoverError::Draw(ImagingError::Damaged {
            format: ImageFormat::Jpeg,
        }));
    }
    Ok(CoverPicture::new(jpeg).map_err(LibraryError::from)?)
}

/// What the library's last scan told of a book's file.
#[derive(Clone, Copy)]
struct ScannedFile {
    book: omnileaf_sync_proto::BookId,
    /// Nothing for a file opened from outside the library, which no scan reads.
    stamp: Option<FileStamp>,
}

impl ScannedFile {
    fn of(found: &BookToRead) -> Self {
        Self {
            book: found.id,
            stamp: found
                .file_stamp
                .map(|(size_bytes, modified_at_ms)| FileStamp {
                    size_bytes,
                    modified_at_ms,
                }),
        }
    }
}

/// Opens a book's file unless it changed since the scan, whose page numbers may mean other pages by now though the book's ID is the same.
fn open_scanned(file: &FileInStorage, scanned: ScannedFile) -> Result<Book, SeriesCoverError> {
    let opened = file.open_as(scanned.book).and_then(|book| {
        let Some(book) = book else {
            return Ok(None);
        };
        let is_unchanged = match scanned.stamp {
            Some(stamp) => file.is_as_scanned(&book, stamp)?,
            None => true,
        };
        Ok(is_unchanged.then_some(book))
    });
    opened
        .map_err(|error| unread(file, error))?
        .ok_or_else(|| LibraryError::CoverPageGone.into())
}

fn page_count(file: &FileInStorage, scanned: ScannedFile) -> Result<u32, SeriesCoverError> {
    let book = open_scanned(file, scanned)?;
    Ok(saturating_u32(book.pages().len()))
}

/// Tells a file that can't be reached apart from one that can't be read and from one whose app doesn't answer.
fn unread(file: &FileInStorage, error: FormatError) -> SeriesCoverError {
    if !error.has_timed_out() && file.storage.details(&file.path).is_err() {
        SeriesCoverError::OutOfReach
    } else {
        error.into()
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_testkit::{PageShape, ScratchFolder, page_png};

    use super::*;
    use crate::{DetailEdits, LibraryListing, SeriesBookListing, SystemClock};

    const PLACEMENT: CoverPlacement = CoverPlacement {
        left: 0,
        top: 0,
        width: 500_000,
    };

    #[tokio::test]
    async fn writes_nothing_once_the_book_changed_after_its_page_was_drawn() {
        let folder = ScratchFolder::new("cover-drawn-and-changed");
        let page_of = |seed| page_png(seed, 0, PageShape::Portrait).unwrap();
        folder.write("library/Sample Series 01/v01/001.png", &page_of(1));
        let library = Library::open(folder.path().join("home"), SystemClock)
            .await
            .unwrap();
        let router = ResourceRouter::open(&folder.path().join("cache")).unwrap();
        library
            .add_folder(folder.path().join("library"))
            .await
            .unwrap();
        let listing = LibraryListing::default();
        let series = library.series(listing, None).await.unwrap().series[0].id;
        let books = library
            .series_books(series, SeriesBookListing::default(), None)
            .await
            .unwrap();
        let CoverPages::Listed { pages, .. } = router
            .cover_pages(&library, books.books[0].id)
            .await
            .unwrap()
        else {
            panic!("the book is out of reach");
        };
        let choice = CoverChoice::Page {
            page: pages[0].path,
            placement: PLACEMENT,
        };
        let submission = DetailSubmission {
            editor: library.begin_detail_edit(series).await.unwrap(),
            revision: 1,
            edits: DetailEdits {
                title: None,
                people: None,
                tags: None,
                summary: None,
                is_marked_adult: false,
            },
            fields: Vec::new(),
            cover: Some(choice),
        };
        let drawn = [
            router.drawn_cover(&library, series, choice).await.unwrap(),
            router.drawn_cover(&library, series, choice).await.unwrap(),
        ];

        folder.write("library/Sample Series 01/v01/001.png", &page_of(2));
        library.rescan_folders().await.unwrap();
        let [alone, with_details] = drawn;
        let refused = [
            write_cover(&library.store, series, alone).await.map(drop),
            library
                .recent_undo
                .save_details(&library.store, series, (submission, Some(with_details)))
                .await
                .map(drop),
        ];

        for refused in refused {
            assert!(
                matches!(refused, Err(LibraryError::CoverPageGone)),
                "{refused:?}"
            );
        }
        let overview = library.series_overview(series).await.unwrap();
        assert!(!overview.has_chosen_cover);
    }
    #[test]
    fn names_only_a_cover_that_decodes() {
        let jpeg = include_bytes!("../../omnileaf-db/tests/fixtures/sample-cover-1.jpg");
        let middle = jpeg.len() / 2;

        assert!(readable_cover(jpeg.to_vec()).is_ok());
        for unreadable in [&jpeg[..middle], b"not a picture", b""] {
            assert!(matches!(
                readable_cover(unreadable.to_vec()),
                Err(SeriesCoverError::Draw(ImagingError::Damaged { .. }))
            ));
        }
    }
}
