#![expect(
    clippy::unwrap_used,
    reason = "the books are generated in a scratch folder, so a failed set-up should stop the test"
)]

mod support;

use std::{ops::ControlFlow, path::Path};

use omnileaf_formats::{FormatError, Limits, UnsupportedArchive, open_book, open_book_with};
use omnileaf_testkit::{Compression, PageShape, cbz, page_png};
use support::{ScratchFolder, entry};

const SEED: u64 = 11;
const START_LENGTH: u64 = 64;

fn page(index: u32) -> Vec<u8> {
    page_png(SEED, index, PageShape::Portrait).unwrap()
}

fn page_names(path: &Path) -> Vec<String> {
    open_book(path)
        .unwrap()
        .pages()
        .iter()
        .map(|page| page.name.clone())
        .collect()
}

fn every_page_read(path: &Path) -> Vec<(usize, Vec<u8>)> {
    let mut read = Vec::new();
    open_book(path)
        .unwrap()
        .read_every_page(|index, page| {
            read.push((index, page));
            ControlFlow::Continue(())
        })
        .unwrap();
    read.sort();
    read
}

#[test]
fn leaves_out_the_cbz_entries_whose_names_leave_the_archive() {
    let scratch = ScratchFolder::new("cbz-containment");
    let entries =
        ["../x.png", "/x.png", "C:/x.png", "A:b.png", "1.png"].map(|name| entry(name, page(0)));
    let path = scratch.write("book.cbz", &cbz(&entries, Compression::Stored).unwrap());

    let names = page_names(&path);

    assert_eq!(names, ["1.png", "A:b.png"]);
}

const LOCAL_HEADER_SIGNATURE: &[u8] = b"PK\x03\x04";

fn without_local_header(archive: &mut [u8], entry: usize) {
    let at = archive
        .windows(LOCAL_HEADER_SIGNATURE.len())
        .enumerate()
        .filter(|(_, window)| *window == LOCAL_HEADER_SIGNATURE)
        .nth(entry)
        .unwrap()
        .0;
    archive
        .get_mut(at..at + LOCAL_HEADER_SIGNATURE.len())
        .unwrap()
        .fill(0);
}

#[test]
fn lists_a_cbz_from_its_central_directory_without_reading_each_pages_own_header() {
    let scratch = ScratchFolder::new("cbz-central-directory");
    let mut archive = cbz(
        &[
            entry("1.png", page(0)),
            entry("2.png", page(1)),
            entry("3.png", page(2)),
        ],
        Compression::Stored,
    )
    .unwrap();
    without_local_header(&mut archive, 2);
    let path = scratch.write("book.cbz", &archive);

    let mut book = open_book(&path).unwrap();

    assert_eq!(book.pages().len(), 3);
    assert_eq!(book.read_page(0).unwrap(), page(0));
}

#[test]
fn lists_an_archives_pages_in_reading_order() {
    let scratch = ScratchFolder::new("order");
    let archive = cbz(
        &[
            entry("10.png", page(2)),
            entry("2.png", page(1)),
            entry("1.png", page(0)),
        ],
        Compression::Stored,
    )
    .unwrap();

    let path = scratch.write("book.cbz", &archive);

    assert_eq!(page_names(&path), ["1.png", "2.png", "10.png"]);
}

#[test]
fn skips_entries_that_are_not_pages() {
    let scratch = ScratchFolder::new("clutter");
    let archive = cbz(
        &[
            entry("ComicInfo.xml", b"<ComicInfo/>".to_vec()),
            entry("__MACOSX/._1.png", page(9)),
            entry("Thumbs.db", vec![0; 8]),
            entry("1.png", page(0)),
        ],
        Compression::Deflated,
    )
    .unwrap();

    let path = scratch.write("book.cbz", &archive);

    assert_eq!(page_names(&path), ["1.png"]);
}

#[test]
fn reads_every_page_back_exactly_from_stored_and_deflated_archives() {
    let scratch = ScratchFolder::new("read");
    let pages = [page(0), page(1), page(2)];
    for compression in [Compression::Stored, Compression::Deflated] {
        let entries: Vec<_> = pages
            .iter()
            .enumerate()
            .map(|(index, bytes)| entry(&format!("{index:02}.png"), bytes.clone()))
            .collect();
        let path = scratch.write("book.cbz", &cbz(&entries, compression).unwrap());

        let mut book = open_book(&path).unwrap();

        for (index, expected) in pages.iter().enumerate() {
            assert_eq!(&book.read_page(index).unwrap(), expected);
        }
    }
}

#[test]
fn reads_every_page_of_an_archive_and_a_folder_with_its_place_in_reading_order() {
    let scratch = ScratchFolder::new("every-page");
    let entries = [
        entry("10.png", page(2)),
        entry("2.png", page(1)),
        entry("1.png", page(0)),
    ];
    let archive = scratch.write("book.cbz", &cbz(&entries, Compression::Deflated).unwrap());
    for page in &entries {
        scratch.write(&format!("Chapter/{}", page.name), &page.bytes);
    }

    let read = [archive, scratch.path().join("Chapter")].map(|path| every_page_read(&path));

    let in_order = vec![(0, page(0)), (1, page(1)), (2, page(2))];
    assert_eq!(read, [in_order.clone(), in_order]);
}

#[test]
fn stops_reading_the_pages_of_an_archive_once_told_to() {
    let scratch = ScratchFolder::new("every-page-stop");
    let entries = [entry("1.png", page(0)), entry("2.png", page(1))];
    let path = scratch.write("book.cbz", &cbz(&entries, Compression::Stored).unwrap());
    let mut book = open_book(&path).unwrap();
    let mut read = 0;

    book.read_every_page(|_, _| {
        read += 1;
        ControlFlow::Break(())
    })
    .unwrap();

    assert_eq!(read, 1);
}

#[test]
fn reads_only_the_start_of_a_page_from_stored_and_deflated_archives() {
    let scratch = ScratchFolder::new("read-start");
    let pages = [page(0), page(1)];
    for compression in [Compression::Stored, Compression::Deflated] {
        let entries: Vec<_> = pages
            .iter()
            .enumerate()
            .map(|(index, bytes)| entry(&format!("{index:02}.png"), bytes.clone()))
            .collect();
        let path = scratch.write("book.cbz", &cbz(&entries, compression).unwrap());
        let mut book = open_book(&path).unwrap();

        let start = book.read_page_start(1, START_LENGTH).unwrap();

        assert_eq!(start, pages[1][..usize::try_from(START_LENGTH).unwrap()]);
    }
}

#[test]
fn reads_the_start_of_a_folder_s_page_and_all_of_a_page_shorter_than_asked_for() {
    let scratch = ScratchFolder::new("read-start-folder");
    scratch.write("Chapter/1.png", &page(0));
    let mut book = open_book(&scratch.path().join("Chapter")).unwrap();

    let start = book.read_page_start(0, START_LENGTH).unwrap();
    let whole = book.read_page_start(0, u64::MAX).unwrap();

    assert_eq!(start, page(0)[..usize::try_from(START_LENGTH).unwrap()]);
    assert_eq!(whole, page(0));
}

#[test]
fn lists_a_folders_images_in_reading_order() {
    let scratch = ScratchFolder::new("folder");
    scratch.write("Chapter/10.png", &page(2));
    scratch.write("Chapter/2.png", &page(1));
    scratch.write("Chapter/.hidden.png", &page(3));
    scratch.write("Chapter/notes.txt", b"not a page");
    let folder = scratch.path().join("Chapter");

    let mut book = open_book(&folder).unwrap();

    assert_eq!(page_names(&folder), ["2.png", "10.png"]);
    assert_eq!(book.read_page(1).unwrap(), page(2));
}

#[test]
fn refuses_a_file_that_is_not_an_archive() {
    let scratch = ScratchFolder::new("unsupported");
    let path = scratch.write("notes.cbz", b"just some text");

    let error = open_book(&path).unwrap_err();

    assert!(
        matches!(error, FormatError::Unsupported { .. }),
        "{error:?}"
    );
}

#[test]
fn recognises_a_rar_archive_of_a_version_it_cannot_open() {
    let scratch = ScratchFolder::new("not-yet");
    let path = scratch.write("book.cbr", b"Rar!\x1a\x07\x02\x00");

    let error = open_book(&path).unwrap_err();

    assert!(
        matches!(
            error,
            FormatError::ArchiveNotSupportedYet {
                archive: UnsupportedArchive::Rar,
                ..
            }
        ),
        "{error:?}"
    );
}

#[test]
fn reports_a_damaged_archive() {
    let scratch = ScratchFolder::new("corrupt");
    let archive = cbz(&[entry("1.png", page(0))], Compression::Stored).unwrap();
    let truncated = archive.get(..archive.len() / 2).unwrap();
    let path = scratch.write("book.cbz", truncated);

    let error = open_book(&path).unwrap_err();

    assert!(matches!(error, FormatError::Corrupt { .. }), "{error:?}");
}

#[test]
fn reports_a_book_with_no_pages() {
    let scratch = ScratchFolder::new("empty");
    let archive = cbz(
        &[entry("ComicInfo.xml", b"<ComicInfo/>".to_vec())],
        Compression::Stored,
    )
    .unwrap();
    let path = scratch.write("book.cbz", &archive);

    let error = open_book(&path).unwrap_err();

    assert!(matches!(error, FormatError::NoPages { .. }), "{error:?}");
}

#[test]
fn refuses_more_entries_than_the_limit() {
    let scratch = ScratchFolder::new("entries");
    let entries: Vec<_> = (0..3)
        .map(|index| entry(&format!("{index}.png"), page(index)))
        .collect();
    let path = scratch.write("book.cbz", &cbz(&entries, Compression::Stored).unwrap());
    let limits = Limits {
        max_entries: 2,
        ..Limits::default()
    };

    let error = open_book_with(&path, &limits).unwrap_err();

    assert!(
        matches!(error, FormatError::TooManyEntries { count: 3, .. }),
        "{error:?}"
    );
}

#[test]
fn refuses_a_page_larger_than_the_limit() {
    let scratch = ScratchFolder::new("page-size");
    let path = scratch.write(
        "book.cbz",
        &cbz(&[entry("1.png", page(0))], Compression::Stored).unwrap(),
    );
    let limits = Limits {
        max_page_bytes: 64,
        ..Limits::default()
    };

    let error = open_book_with(&path, &limits).unwrap_err();

    assert!(
        matches!(error, FormatError::PageTooLarge { .. }),
        "{error:?}"
    );
}

#[test]
fn refuses_more_bytes_in_total_than_the_limit() {
    let scratch = ScratchFolder::new("total");
    let entries = [entry("1.png", page(0)), entry("2.png", page(1))];
    let path = scratch.write("book.cbz", &cbz(&entries, Compression::Stored).unwrap());
    let one_page = u64::try_from(page(0).len()).unwrap();
    let limits = Limits {
        max_total_bytes: one_page + 1,
        ..Limits::default()
    };

    let error = open_book_with(&path, &limits).unwrap_err();

    assert!(
        matches!(error, FormatError::TooLargeInTotal { .. }),
        "{error:?}"
    );
}

#[test]
fn refuses_a_page_that_expands_suspiciously_far() {
    let scratch = ScratchFolder::new("bomb");
    let zeros = entry("1.png", vec![0; 1024 * 1024]);
    let path = scratch.write("book.cbz", &cbz(&[zeros], Compression::Deflated).unwrap());

    let error = open_book(&path).unwrap_err();

    assert!(
        matches!(error, FormatError::SuspiciousCompression { .. }),
        "{error:?}"
    );
}

#[test]
fn reports_a_page_index_past_the_end() {
    let scratch = ScratchFolder::new("index");
    let path = scratch.write(
        "book.cbz",
        &cbz(&[entry("1.png", page(0))], Compression::Stored).unwrap(),
    );
    let mut book = open_book(&path).unwrap();

    let error = book.read_page(1).unwrap_err();

    assert!(
        matches!(error, FormatError::NoSuchPage { index: 1, .. }),
        "{error:?}"
    );
}

#[cfg(unix)]
#[test]
fn skips_an_image_linked_into_a_folder() {
    let scratch = ScratchFolder::new("folder-link");
    let elsewhere = scratch.write("Elsewhere/2.png", &page(1));
    scratch.write("Chapter/1.png", &page(0));
    std::os::unix::fs::symlink(elsewhere, scratch.path().join("Chapter/2.png")).unwrap();

    let names = page_names(&scratch.path().join("Chapter"));

    assert_eq!(names, ["1.png"]);
}

#[test]
fn refuses_a_folder_with_more_entries_than_the_limit() {
    let scratch = ScratchFolder::new("folder-entries");
    for index in 0..3 {
        scratch.write(&format!("Chapter/{index}.png"), &page(index));
    }
    let limits = Limits {
        max_entries: 2,
        ..Limits::default()
    };

    let error = open_book_with(&scratch.path().join("Chapter"), &limits).unwrap_err();

    assert!(
        matches!(error, FormatError::TooManyEntries { count: 3, .. }),
        "{error:?}"
    );
}

#[test]
fn refuses_a_folder_page_larger_than_the_limit() {
    let scratch = ScratchFolder::new("folder-page-size");
    scratch.write("Chapter/1.png", &page(0));
    let limits = Limits {
        max_page_bytes: 64,
        ..Limits::default()
    };

    let error = open_book_with(&scratch.path().join("Chapter"), &limits).unwrap_err();

    assert!(
        matches!(error, FormatError::PageTooLarge { .. }),
        "{error:?}"
    );
}

#[test]
fn refuses_a_folder_holding_more_bytes_in_total_than_the_limit() {
    let scratch = ScratchFolder::new("folder-total");
    scratch.write("Chapter/1.png", &page(0));
    scratch.write("Chapter/2.png", &page(1));
    let limits = Limits {
        max_total_bytes: u64::try_from(page(0).len()).unwrap() + 1,
        ..Limits::default()
    };

    let error = open_book_with(&scratch.path().join("Chapter"), &limits).unwrap_err();

    assert!(
        matches!(error, FormatError::TooLargeInTotal { .. }),
        "{error:?}"
    );
}

#[test]
fn refuses_a_folder_page_that_grew_past_the_limit_after_opening() {
    let scratch = ScratchFolder::new("folder-grown");
    let file = scratch.write("Chapter/1.png", &[0; 16]);
    let limits = Limits {
        max_page_bytes: 64,
        ..Limits::default()
    };
    let mut book = open_book_with(&scratch.path().join("Chapter"), &limits).unwrap();
    std::fs::write(file, [0; 65]).unwrap();

    let error = book.read_page(0).unwrap_err();

    assert!(
        matches!(error, FormatError::PageTooLarge { .. }),
        "{error:?}"
    );
}
