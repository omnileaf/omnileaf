#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the books are generated in a scratch folder or committed, so a failed set-up should stop the test"
)]

mod support;

use std::{ops::ControlFlow, ops::Range, path::PathBuf};

use omnileaf_formats::{FormatError, open_book, pages_digest};
use omnileaf_sync_proto::{ContentDigest, PageSample, PagesDigest};
use omnileaf_testkit::{
    ArchiveEntry, Compression, PageShape, RarFormat, RarOptions, cbr, cbz, incompressible_bytes,
    page_png,
};
use support::{ScratchFolder, entry};

const SEED: u64 = 37;
const LARGE_PAGE: usize = 60_000;
const COMPRESSED_FIXTURES: [&str; 6] = [
    "rar4-normal.cbr",
    "rar4-ppmd.cbr",
    "rar5-normal.cbr",
    "rar5-best.cbr",
    "rar5-solid.cbr",
    "rar5-unicode-names.cbr",
];

fn pages() -> Vec<ArchiveEntry> {
    vec![
        entry("001.png", page_png(SEED, 0, PageShape::Portrait).unwrap()),
        entry("002.jpg", incompressible_bytes(SEED, LARGE_PAGE)),
    ]
}

fn span(bytes: &[u8], range: Range<u64>) -> &[u8] {
    &bytes[usize::try_from(range.start).unwrap()..usize::try_from(range.end).unwrap()]
}

fn digest_of<'a>(images: impl IntoIterator<Item = &'a [u8]>) -> ContentDigest {
    PagesDigest::pgs1(images.into_iter().map(|bytes| {
        let size = bytes.len() as u64;
        let [head, tail] = PageSample::page1_ranges(size).map(|range| span(bytes, range));
        PageSample::page1(size, head, tail).unwrap()
    }))
    .unwrap()
    .into()
}

#[test]
fn rar4_and_rar5_give_the_digest_a_cbz_of_the_same_pages_gives() {
    let scratch = ScratchFolder::new("rar-digest-formats");
    let cbz = scratch.write("book.cbz", &cbz(&pages(), Compression::Stored).unwrap());
    let expected = pages_digest(&cbz).unwrap();

    for format in [RarFormat::RAR4, RarFormat::RAR5] {
        let path = scratch.write("book.cbr", &cbr(&pages(), &RarOptions::of(format)).unwrap());

        assert_eq!(pages_digest(&path).unwrap(), expected, "{format:?}");
        assert_eq!(
            open_book(&path).unwrap().pages_digest().unwrap(),
            expected,
            "{format:?}"
        );
    }
    assert_eq!(
        expected,
        digest_of(pages().iter().map(|page| page.bytes.as_slice()))
    );
}

#[test]
fn compressed_and_solid_rar_archives_digest_the_pages_they_decode_to() {
    for file in COMPRESSED_FIXTURES {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("tests/rar_fixtures")
            .join(file);
        let mut decoded = Vec::new();
        open_book(&path)
            .unwrap()
            .read_every_page(|_, bytes| {
                decoded.push(bytes);
                ControlFlow::Continue(())
            })
            .unwrap();

        let digest = pages_digest(&path).unwrap();

        assert_eq!(
            digest,
            digest_of(decoded.iter().map(Vec::as_slice)),
            "{file}"
        );
    }
}

#[test]
fn a_rar_entry_whose_bytes_differ_from_its_header_has_no_digest() {
    let scratch = ScratchFolder::new("rar-digest-corrupt");
    let large = &pages()[1].bytes;
    for format in [RarFormat::RAR4, RarFormat::RAR5] {
        let mut bytes = cbr(&pages(), &RarOptions::of(format)).unwrap();
        let middle = bytes
            .windows(64)
            .position(|window| window == &large[LARGE_PAGE / 2..LARGE_PAGE / 2 + 64])
            .unwrap();
        bytes[middle] ^= 0xFF;
        let path = scratch.write("book.cbr", &bytes);

        let digest = pages_digest(&path);

        assert!(
            matches!(digest, Err(FormatError::CorruptRar { .. })),
            "{format:?} {digest:?}"
        );
    }
}

#[test]
fn a_solid_rar4_is_refused_as_it_is_when_opened() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/rar_fixtures/rar4-solid.cbr");

    let digest = pages_digest(&path);

    assert!(matches!(
        open_book(&path),
        Err(FormatError::UnsupportedCompression { .. })
    ));
    assert!(
        matches!(digest, Err(FormatError::UnsupportedCompression { .. })),
        "{digest:?}"
    );
}
