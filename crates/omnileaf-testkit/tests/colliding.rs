#![expect(
    clippy::unwrap_used,
    reason = "the covers are generated in memory, so a failure should stop the test"
)]

use std::io::{Cursor, Read};

use flate2::Crc;
use omnileaf_testkit::{Compression, colliding_books, colliding_covers};
use zip::ZipArchive;

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = Crc::new();
    crc.update(bytes);
    crc.sum()
}

fn entries(book: &[u8]) -> Vec<(String, Vec<u8>)> {
    let mut archive = ZipArchive::new(Cursor::new(book)).unwrap();
    (0..archive.len())
        .map(|index| {
            let mut entry = archive.by_index(index).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            (entry.name().unwrap().into_owned(), bytes)
        })
        .collect()
}

#[test]
fn colliding_covers_differ_but_share_their_crc_and_size() {
    let [first, second] = colliding_covers().unwrap();

    assert_ne!(first, second);
    assert_eq!(first.len(), second.len());
    assert_eq!(crc32(&first), crc32(&second));
}

#[test]
fn colliding_books_differ_only_in_their_cover() {
    let [covers, books] = [
        colliding_covers().unwrap(),
        colliding_books(Compression::Stored).unwrap(),
    ];
    let [first, second] = books.each_ref().map(|book| entries(book));

    assert_eq!(first[0], ("001.png".to_owned(), covers[0].clone()));
    assert_eq!(second[0], ("001.png".to_owned(), covers[1].clone()));
    assert_eq!(first[1..], second[1..]);
    assert_eq!(first.len(), 3);
}
