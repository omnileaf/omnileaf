#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the books are generated in a scratch folder, so a failed set-up should stop the test"
)]

mod support;

use std::{fs, ops::Range, path::Path, sync::Arc};

use omnileaf_formats::{
    Damage, FormatError, Limits, LocalStorage, Storage, fingerprint_book, open_book,
    open_book_with, pages_digest, pages_digest_with, salvage_book_in,
};
use omnileaf_sync_proto::{BookId, ContentDigest, FileDigest, PageSample, PagesDigest};
use omnileaf_testkit::{
    ArchiveEntry, Compression, Packing, PageShape, cb7, cbz, colliding_books, incompressible_bytes,
    page_png,
};
use support::{ScratchFolder, entry};

const SEED: u64 = 31;
const LARGE_PAGE: usize = 100_000;
const MIDDLE_PAGE: usize = 12_000;
const INSIDE_THE_HEAD: usize = 100;
const OUTSIDE_EVERY_SAMPLE: usize = 50_000;
const INSIDE_THE_TAIL: usize = LARGE_PAGE - 100;

fn pages() -> Vec<ArchiveEntry> {
    vec![
        entry("001.png", page_png(SEED, 0, PageShape::Portrait).unwrap()),
        entry("002.jpg", incompressible_bytes(SEED, LARGE_PAGE)),
        entry("003.webp", incompressible_bytes(SEED + 1, MIDDLE_PAGE)),
    ]
}

fn span(bytes: &[u8], range: Range<u64>) -> &[u8] {
    &bytes[usize::try_from(range.start).unwrap()..usize::try_from(range.end).unwrap()]
}

fn sample_of(bytes: &[u8]) -> PageSample {
    let size = bytes.len() as u64;
    let [head, tail] = PageSample::page1_ranges(size).map(|range| span(bytes, range));
    PageSample::page1(size, head, tail).unwrap()
}

fn digest_of(images: &[ArchiveEntry]) -> ContentDigest {
    PagesDigest::pgs1(images.iter().map(|image| sample_of(&image.bytes)))
        .unwrap()
        .into()
}

fn digest_through_the_book(path: &Path) -> ContentDigest {
    open_book(path).unwrap().pages_digest().unwrap()
}

fn write_folder(
    scratch: &ScratchFolder,
    name: &str,
    images: &[ArchiveEntry],
) -> std::path::PathBuf {
    for image in images {
        scratch.write(&format!("{name}/{}", image.name), &image.bytes);
    }
    scratch.path().join(name)
}

#[test]
fn the_same_pages_give_the_same_digest_however_a_cbz_or_cb7_packs_them() {
    let scratch = ScratchFolder::new("digest-packings");
    let books = [
        scratch.write("stored.cbz", &cbz(&pages(), Compression::Stored).unwrap()),
        scratch.write(
            "deflated.cbz",
            &cbz(&pages(), Compression::Deflated).unwrap(),
        ),
        scratch.write("solid.cb7", &cb7(&pages(), Packing::Solid).unwrap()),
        scratch.write("per-entry.cb7", &cb7(&pages(), Packing::PerEntry).unwrap()),
    ];

    for book in &books {
        assert_eq!(pages_digest(book).unwrap(), digest_of(&pages()), "{book:?}");
        assert_eq!(
            digest_through_the_book(book),
            digest_of(&pages()),
            "{book:?}"
        );
    }
}

#[test]
fn a_folder_of_the_same_images_gives_the_same_digest_as_an_archive_of_them() {
    let scratch = ScratchFolder::new("digest-folder");
    let folder = write_folder(&scratch, "Chapter 01", &pages());
    scratch.write("Chapter 01/ComicInfo.xml", b"<ComicInfo/>");
    scratch.write("Chapter 01/.cover.png", &incompressible_bytes(SEED, 10));

    let digest = pages_digest(&folder).unwrap();

    assert_eq!(digest, digest_of(&pages()));
    assert_eq!(digest_through_the_book(&folder), digest);
    assert_eq!(pages_digest(&folder).unwrap(), digest);
}

#[test]
fn counts_exactly_the_images_the_fingerprint_counts() {
    let scratch = ScratchFolder::new("digest-clutter");
    let counted = [
        pages(),
        vec![
            entry("extras/004.tif", incompressible_bytes(SEED + 2, 300)),
            entry("./005.heic", incompressible_bytes(SEED + 3, 20_000)),
        ],
    ]
    .concat();
    let cluttered = [
        counted.clone(),
        vec![
            entry("ComicInfo.xml", b"<ComicInfo/>".to_vec()),
            entry("__MACOSX/._001.png", incompressible_bytes(SEED + 4, 40)),
            entry(".hidden.png", incompressible_bytes(SEED + 5, 40)),
            entry("notes.txt", incompressible_bytes(SEED + 6, 40)),
            entry("folder/", Vec::new()),
        ],
    ]
    .concat();

    for compression in [Compression::Stored, Compression::Deflated] {
        let path = scratch.write("book.cbz", &cbz(&cluttered, compression).unwrap());

        assert_eq!(pages_digest(&path).unwrap(), digest_of(&counted));
    }
    let path = scratch.write("book.cb7", &cb7(&cluttered, Packing::Solid).unwrap());
    assert_eq!(pages_digest(&path).unwrap(), digest_of(&counted));
}

#[test]
fn a_changed_byte_changes_the_digest_only_inside_a_sampled_range() {
    let scratch = ScratchFolder::new("digest-edits");
    let original =
        pages_digest(&scratch.write("book.cbz", &cbz(&pages(), Compression::Stored).unwrap()))
            .unwrap();
    let digest_with_byte_changed = |at: usize| {
        let mut edited = pages();
        edited[1].bytes[at] ^= 0xFF;
        let path = scratch.write("edited.cbz", &cbz(&edited, Compression::Stored).unwrap());
        pages_digest(&path).unwrap()
    };

    assert_ne!(digest_with_byte_changed(INSIDE_THE_HEAD), original);
    assert_ne!(digest_with_byte_changed(INSIDE_THE_TAIL), original);
    assert_eq!(digest_with_byte_changed(OUTSIDE_EVERY_SAMPLE), original);
}

#[test]
fn books_whose_covers_collide_share_a_fingerprint_but_not_a_digest() {
    let scratch = ScratchFolder::new("digest-colliding");
    let [first, second] = colliding_books(Compression::Stored).unwrap();
    let [first, second] = [
        scratch.write("first.cbz", &first),
        scratch.write("second.cbz", &second),
    ];
    let fingerprint = fingerprint_book(&first).unwrap();

    let digests = [
        pages_digest(&first).unwrap(),
        pages_digest(&second).unwrap(),
    ];

    assert_eq!(fingerprint_book(&second).unwrap(), fingerprint);
    assert_ne!(digests[0], digests[1]);
    assert_ne!(
        BookId::split(&fingerprint, &digests[1]).unwrap(),
        BookId::local(&fingerprint)
    );
}

#[test]
fn a_renamed_or_reordered_copy_keeps_its_digest() {
    let scratch = ScratchFolder::new("digest-copies");
    let original =
        pages_digest(&scratch.write("book.cbz", &cbz(&pages(), Compression::Stored).unwrap()))
            .unwrap();
    let mut reordered = pages();
    reordered.reverse();
    let renamed: Vec<ArchiveEntry> = pages()
        .into_iter()
        .enumerate()
        .map(|(index, page)| entry(&format!("Page {index}.png"), page.bytes))
        .collect();

    let copies = [
        scratch.write(
            "Another Name.cbz",
            &cbz(&pages(), Compression::Stored).unwrap(),
        ),
        scratch.write(
            "reordered.cbz",
            &cbz(&reordered, Compression::Deflated).unwrap(),
        ),
        scratch.write("renamed.cbz", &cbz(&renamed, Compression::Stored).unwrap()),
    ];

    for copy in copies {
        assert_eq!(pages_digest(&copy).unwrap(), original, "{copy:?}");
    }
}

#[test]
fn a_corrupt_deflated_entry_has_no_digest() {
    let scratch = ScratchFolder::new("digest-corrupt");
    let mut bytes = cbz(&pages(), Compression::Deflated).unwrap();
    let inside_the_large_page = bytes.len() / 2;
    bytes[inside_the_large_page] ^= 0xFF;
    let path = scratch.write("book.cbz", &bytes);

    let digest = pages_digest(&path);

    assert!(
        matches!(digest, Err(FormatError::Corrupt { .. })),
        "{digest:?}"
    );
}

#[test]
fn a_stored_entry_running_past_the_end_of_the_file_has_no_digest() {
    const CENTRAL_HEADER: &[u8] = b"PK\x01\x02";
    const COMPRESSED_SIZE_OFFSET: usize = 20;
    const UNCOMPRESSED_SIZE_OFFSET: usize = 24;
    let scratch = ScratchFolder::new("digest-truncated");
    let mut bytes = cbz(&pages(), Compression::Stored).unwrap();
    let central = bytes
        .windows(CENTRAL_HEADER.len())
        .rposition(|window| window == CENTRAL_HEADER)
        .unwrap();
    let past_the_end = u32::try_from(bytes.len() * 2).unwrap().to_le_bytes();
    for offset in [COMPRESSED_SIZE_OFFSET, UNCOMPRESSED_SIZE_OFFSET] {
        bytes[central + offset..central + offset + 4].copy_from_slice(&past_the_end);
    }
    let path = scratch.write("book.cbz", &bytes);

    let digest = pages_digest(&path);

    assert!(
        matches!(digest, Err(FormatError::Corrupt { .. })),
        "{digest:?}"
    );
}

#[test]
fn a_folder_page_cut_short_after_listing_has_no_digest() {
    let scratch = ScratchFolder::new("digest-folder-cut");
    let folder = write_folder(&scratch, "Chapter 01", &pages());
    let mut book = open_book_with(&folder, &Limits::default()).unwrap();
    let cut = &pages()[1];
    fs::write(folder.join(&cut.name), &cut.bytes[..LARGE_PAGE / 2]).unwrap();

    let digest = book.pages_digest();

    assert!(
        matches!(digest, Err(FormatError::Read { .. })),
        "{digest:?}"
    );
}

#[test]
fn an_archive_without_images_is_told_apart_by_its_whole_file() {
    let scratch = ScratchFolder::new("digest-raw");
    let path = scratch.write(
        "notes.cbz",
        &cbz(
            &[entry("notes.txt", incompressible_bytes(SEED, 200_000))],
            Compression::Stored,
        )
        .unwrap(),
    );
    let bytes = fs::read(&path).unwrap();
    let mut file1 = FileDigest::file1(bytes.len() as u64);
    file1.update(&bytes);

    let digest = pages_digest(&path).unwrap();

    assert_eq!(digest, ContentDigest::File(file1.finish().unwrap()));
}

const CENTRAL_HEADER: &[u8] = b"PK\x01\x02";
const CENTRAL_CRC_OFFSET: usize = 16;
const CENTRAL_SIZE_OFFSETS: [usize; 2] = [20, 24];
const LOCAL_UNCOMPRESSED_SIZE_OFFSET: usize = 22;

fn central_header(archive: &[u8], entry: usize) -> usize {
    archive
        .windows(CENTRAL_HEADER.len())
        .enumerate()
        .filter(|(_, window)| *window == CENTRAL_HEADER)
        .nth(entry)
        .unwrap()
        .0
}

fn write_u32(archive: &mut [u8], at: usize, value: u32) {
    archive[at..at + 4].copy_from_slice(&value.to_le_bytes());
}

fn read_u32(archive: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(archive[at..at + 4].try_into().unwrap())
}

fn salvaged_digest(path: &Path) -> Result<ContentDigest, FormatError> {
    let storage: Arc<dyn Storage> = Arc::new(LocalStorage);
    let mut book = salvage_book_in(&storage, path, &Limits::default()).unwrap();
    assert_eq!(book.damage(), Some(Damage::EndsEarly));
    book.pages_digest()
}

fn without_central_directory(archive: &[u8]) -> Vec<u8> {
    archive[..central_header(archive, 0)].to_vec()
}

#[test]
fn a_salvaged_zip_gives_the_digest_of_a_whole_one() {
    let scratch = ScratchFolder::new("digest-salvaged");
    for compression in [Compression::Stored, Compression::Deflated] {
        let archive = cbz(&pages(), compression).unwrap();
        let path = scratch.write("book.cbz", &without_central_directory(&archive));

        assert_eq!(
            salvaged_digest(&path).unwrap(),
            digest_of(&pages()),
            "{compression:?}"
        );
    }
}

#[test]
fn a_salvaged_stored_entry_whose_local_sizes_disagree_has_no_digest() {
    let scratch = ScratchFolder::new("digest-salvaged-lying");
    let mut archive = without_central_directory(&cbz(&pages(), Compression::Stored).unwrap());
    let stated = read_u32(&archive, LOCAL_UNCOMPRESSED_SIZE_OFFSET);
    write_u32(&mut archive, LOCAL_UNCOMPRESSED_SIZE_OFFSET, stated + 1000);
    let path = scratch.write("book.cbz", &archive);

    let digest = salvaged_digest(&path);

    assert!(
        matches!(digest, Err(FormatError::Corrupt { .. })),
        "{digest:?}"
    );
}

#[test]
fn a_stored_entry_whose_directory_disagrees_with_its_local_header_has_no_digest() {
    let scratch = ScratchFolder::new("digest-directory-lies");
    let archive = cbz(&pages(), Compression::Stored).unwrap();
    let large = central_header(&archive, 1);
    let mut wrong_crc = archive.clone();
    let crc = read_u32(&wrong_crc, large + CENTRAL_CRC_OFFSET);
    write_u32(&mut wrong_crc, large + CENTRAL_CRC_OFFSET, crc ^ 1);
    let mut shorter = archive.clone();
    for offset in CENTRAL_SIZE_OFFSETS {
        let size = read_u32(&shorter, large + offset);
        write_u32(&mut shorter, large + offset, size - 100);
    }

    for (name, lying) in [("crc.cbz", wrong_crc), ("sizes.cbz", shorter)] {
        let digest = pages_digest(&scratch.write(name, &lying));

        assert!(
            matches!(digest, Err(FormatError::Corrupt { .. })),
            "{name} {digest:?}"
        );
    }
}

#[test]
fn a_cb7_larger_in_total_than_allowed_has_no_digest_as_it_does_not_open() {
    let scratch = ScratchFolder::new("digest-cb7-total");
    let path = scratch.write("book.cb7", &cb7(&pages(), Packing::Solid).unwrap());
    let limits = Limits {
        max_total_bytes: LARGE_PAGE as u64,
        ..Limits::default()
    };

    let digest = pages_digest_with(&path, &limits);

    assert!(matches!(
        open_book_with(&path, &limits),
        Err(FormatError::TooLargeInTotal { .. })
    ),);
    assert!(
        matches!(digest, Err(FormatError::TooLargeInTotal { .. })),
        "{digest:?}"
    );
}
