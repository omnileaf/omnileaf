use super::{
    BackupHeader, PortableBackup, RecordCounts,
    cover_tests::{FIRST, SECOND, from_a_page, later_kind, picked, with_covers},
    golden_v2::header as header_without_covers,
    golden_v3::data as data_without_covers,
    model::LibraryData,
    v2::{self, test_sealing, test_stream},
};

const GOLDEN: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v4.omnileaf-backup"
));
const GOLDEN_SEALED: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/library-backup-v4-sealed.omnileaf-backup"
));

fn header() -> BackupHeader {
    let header = header_without_covers();
    BackupHeader {
        counts: header.counts.map(|counts| RecordCounts {
            covers: 3,
            cover_pictures: 2,
            ..counts
        }),
        ..header
    }
}

fn data() -> LibraryData {
    let covers = vec![picked(1, FIRST), from_a_page(2, 300, SECOND), later_kind(3)];
    with_covers(data_without_covers(), covers, &[FIRST, SECOND])
}

#[test]
fn reads_the_golden_version_four_file_as_it_was_written_for_ever() {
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
fn reads_the_golden_sealed_version_four_file_as_it_was_written_for_ever() {
    let password = test_sealing::password("sample password");
    let clear = [
        &b"OMNILEAF-BACKUP\0"[..],
        &[4, 1, 1, 1],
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
