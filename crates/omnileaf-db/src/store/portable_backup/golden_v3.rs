use super::{
    PortableBackup,
    golden_v2::{book, data as data_without_notes, header},
    model::{Bookmark, LibraryData, NotedBookmark},
    v2::{self, test_sealing, test_stream},
};
use crate::store::BookmarkNote;

const GOLDEN: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v3.omnileaf-backup"
));
const GOLDEN_SEALED: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v3-sealed.omnileaf-backup"
));

pub(super) fn data() -> LibraryData {
    let note = |page, text: &str| NotedBookmark {
        place: Bookmark {
            book: book(1),
            page,
        },
        note: BookmarkNote::from_stored(text.to_owned()),
    };
    LibraryData {
        notes: vec![
            note(1, "A sample note.\nOn two lines."),
            note(3, "Une note d’été, 例のメモ 🌱"),
        ],
        ..data_without_notes()
    }
}

#[test]
fn reads_the_golden_version_three_file_as_it_was_written_for_ever() {
    let backup = PortableBackup::parse(GOLDEN).unwrap();

    assert_eq!(backup.header, Some(header()));
    assert_eq!(backup.data, data());
    let written = v2::write(&data(), &header(), Vec::new()).unwrap();
    assert_eq!(
        test_stream::records_of(&written),
        test_stream::records_of(GOLDEN)
    );
}

#[test]
fn reads_the_golden_sealed_version_three_file_as_it_was_written_for_ever() {
    let password = test_sealing::password("sample password");
    let clear = [
        &b"OMNILEAF-BACKUP\0"[..],
        &[3, 1, 1, 1],
        &65_536_u32.to_le_bytes(),
        &3_u32.to_le_bytes(),
        &1_u32.to_le_bytes(),
        &(1..=16).collect::<Vec<u8>>(),
        &(17..=23).collect::<Vec<u8>>(),
    ]
    .concat();

    let backup = PortableBackup::read_with_password(GOLDEN_SEALED, &password).unwrap();

    assert_eq!(backup.header, Some(header()));
    assert_eq!(backup.data, data());
    assert_eq!(GOLDEN_SEALED[..clear.len()], clear[..]);
    let written = test_sealing::sealed_file(
        &data(),
        &header(),
        &password,
        test_sealing::KeyDerivation::WRITTEN,
        1,
    );
    assert_eq!(
        written[..test_sealing::CLEAR_BYTES],
        GOLDEN_SEALED[..test_sealing::CLEAR_BYTES]
    );
    let records = |file: &[u8]| {
        test_stream::records_of(
            &[&clear[..19], &test_sealing::opened_frame(file, &password)].concat(),
        )
    };
    assert_eq!(records(&written), records(GOLDEN_SEALED));
}
