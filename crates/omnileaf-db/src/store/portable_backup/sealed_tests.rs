use omnileaf_sync_proto::ProfileId;

use super::{
    PortableBackup,
    format_tests::{every_table, making, restored, store_on, written},
    framing::MAGIC,
    header,
    model::LibraryData,
    read_backup_header,
    sample::invented_library,
    v2::{
        BackupHeader, FORMAT_WITH_NOTES,
        test_sealing::{
            CHEAP, CLEAR_BYTES, KeyDerivation, clear_header, keys_of, opened_frame, password,
            read_with_keys, sealed_file, sealed_into,
        },
        test_stream,
    },
};
use crate::{Error, scratch::ScratchLibrary};

const SEALED_CHUNK_BYTES: usize = 64 * 1024 + 16;
const PASSWORD_OFFSET: usize = MAGIC.len() + 1;

fn header_of(data: &LibraryData) -> BackupHeader {
    header(&making(true), ProfileId::default_profile(), data)
}

fn sealed(data: &LibraryData, derivation: KeyDerivation) -> Vec<u8> {
    sealed_file(
        data,
        &header_of(data),
        &password("sample password"),
        derivation,
        1,
    )
}

fn read(file: &[u8], typed: &str) -> Result<PortableBackup, Error> {
    PortableBackup::read_with_password(file, &password(typed))
}

fn chunks(file: &[u8]) -> Vec<&[u8]> {
    file[CLEAR_BYTES..].chunks(SEALED_CHUNK_BYTES).collect()
}

#[test]
fn a_sealed_file_reads_back_as_it_was_written() {
    let data = invented_library(300);

    let backup = read(&sealed(&data, CHEAP), "sample password").unwrap();

    assert_eq!(backup.data, data);
    assert_eq!(backup.header, Some(header_of(&data)));
}

#[test]
fn opens_a_legacy_backup_sealed_with_only_white_space() {
    let data = invented_library(5);
    let typed = "\u{a0} \t";
    let file = sealed_file(&data, &header_of(&data), &password(typed), CHEAP, 1);

    let backup = read(&file, typed).unwrap();

    assert_eq!(backup.data, data);
}

#[tokio::test]
async fn a_sealed_export_restores_the_library_a_plain_export_does() {
    let source = ScratchLibrary::new("portable-sealed-source");
    let source_store = store_on(&source);
    restored(&source_store, &invented_library(40)).await;
    let destination = ScratchLibrary::new("portable-sealed-destination");
    let destination_store = store_on(&destination);

    let file = source_store
        .export_sealed_backup(making(true), password("sample password"), Vec::new())
        .await
        .unwrap()
        .out;
    destination_store
        .restore_backup(read(&file, "sample password").unwrap())
        .await
        .unwrap();

    assert_eq!(
        test_stream::records_of(&store_export(&destination_store).await),
        test_stream::records_of(&store_export(&source_store).await)
    );
    assert_eq!(clear_header(&file).derivation, KeyDerivation::WRITTEN);
}

async fn store_export(store: &crate::store::Store) -> Vec<u8> {
    store
        .export_backup(making(true), Vec::new())
        .await
        .unwrap()
        .out
}

#[test]
fn tells_needing_a_password_a_wrong_one_and_damage_apart() {
    let data = invented_library(5);
    let file = sealed(&data, CHEAP);
    let mut damaged_body = file.clone();
    *damaged_body.last_mut().unwrap() ^= 1;

    assert!(matches!(
        PortableBackup::read(&file[..]),
        Err(Error::BackupNeedsPassword)
    ));
    assert!(matches!(
        read_backup_header(&file[..]),
        Err(Error::BackupNeedsPassword)
    ));
    assert!(matches!(
        read(&file, "another password"),
        Err(Error::BackupWrongPassword)
    ));
    assert!(matches!(
        read(&file, "sample passwor"),
        Err(Error::BackupWrongPassword)
    ));
    assert!(matches!(
        read(&damaged_body, "sample password"),
        Err(Error::BackupDamaged)
    ));
    assert!(matches!(
        read(&file[..CLEAR_BYTES], "sample password"),
        Err(Error::BackupDamaged)
    ));
}

#[test]
fn a_file_without_a_password_ignores_one_given() {
    let data = invented_library(5);

    let backup = read(&written(&data, true), "sample password").unwrap();

    assert_eq!(backup.data, data);
}

#[test]
fn a_sealed_file_from_a_newer_app_or_not_a_backup_says_so_before_any_password() {
    let file = sealed(&invented_library(2), CHEAP);
    let with = |at: usize, value: u8| {
        let mut changed = file.clone();
        changed[at] = value;
        changed
    };

    for changed in [
        with(PASSWORD_OFFSET, 0b11),
        with(PASSWORD_OFFSET, 0b1000_0001),
        with(PASSWORD_OFFSET + 1, 2),
    ] {
        assert!(matches!(
            PortableBackup::read(&changed[..]),
            Err(Error::BackupFromNewerApp { format: 2 })
        ));
    }
    assert!(matches!(
        PortableBackup::read(&with(0, b'X')[..]),
        Err(Error::NotABackup)
    ));
}

#[test]
fn a_password_flag_on_a_body_that_is_not_sealed_is_damage() {
    let mut file = written(&invented_library(2), true);
    file[PASSWORD_OFFSET] = 1;

    assert!(matches!(
        read(&file, "sample password"),
        Err(Error::BackupDamaged)
    ));
}

#[test]
fn refuses_a_key_derivation_outside_its_bounds_as_damage_before_running_it() {
    let file = sealed(&invented_library(2), CHEAP);
    let kdf = PASSWORD_OFFSET + 2;
    let with = |at: usize, bytes: &[u8]| {
        let mut changed = file.clone();
        changed[at..at + bytes.len()].copy_from_slice(bytes);
        changed
    };
    let mut cases = vec![
        ("no derivation", with(kdf, &[0])),
        ("another derivation", with(kdf, &[2])),
    ];
    for (field, offset, values) in [
        ("memory", 1, [0, 8_191, 131_073, u32::MAX]),
        ("passes", 5, [0, 5, 1_000_000, u32::MAX]),
        ("lanes", 9, [0, 5, 0x00FF_FFFF, u32::MAX]),
    ] {
        for value in values {
            cases.push((field, with(kdf + offset, &value.to_le_bytes())));
        }
    }

    for (case, changed) in cases {
        let started = std::time::Instant::now();
        assert!(
            matches!(
                PortableBackup::read(&changed[..]),
                Err(Error::BackupDamaged)
            ),
            "{case} without a password"
        );
        assert!(
            matches!(read(&changed, "sample password"), Err(Error::BackupDamaged)),
            "{case}"
        );
        assert!(started.elapsed().as_secs() < 1, "{case}");
    }
}

#[test]
fn opens_a_file_sealed_with_the_costliest_derivation_a_reader_accepts() {
    let data = invented_library(2);
    let costliest = KeyDerivation {
        memory_kib: 131_072,
        passes: 4,
        lanes: 4,
    };

    let backup = read(&sealed(&data, costliest), "sample password").unwrap();

    assert_eq!(backup.data, data);
}

#[tokio::test]
async fn two_saves_of_one_library_differ_in_salt_prefix_and_every_chunk() {
    let folder = ScratchLibrary::new("portable-sealed-twice");
    let store = store_on(&folder);
    restored(&store, &invented_library(1_000)).await;
    let save = || store.export_sealed_backup(making(true), password("sample password"), Vec::new());

    let first = save().await.unwrap().out;
    let second = save().await.unwrap().out;

    let (first_header, second_header) = (clear_header(&first), clear_header(&second));
    assert_ne!(first_header.salt, second_header.salt);
    assert_ne!(first_header.nonce_prefix, second_header.nonce_prefix);
    assert_ne!(first_header.key_check, second_header.key_check);
    assert!(chunks(&first).len() >= 3, "{}", chunks(&first).len());
    assert_eq!(chunks(&first).len(), chunks(&second).len());
    for (index, (one, other)) in chunks(&first).iter().zip(chunks(&second)).enumerate() {
        assert_ne!(*one, other, "chunk {index}");
    }
    assert_eq!(
        opened_frame(&first, &password("sample password")),
        opened_frame(&second, &password("sample password"))
    );
}

#[tokio::test]
async fn a_sealed_file_cut_at_any_chunk_boundary_or_inside_a_chunk_is_damaged_and_changes_nothing()
{
    let folder = ScratchLibrary::new("portable-sealed-cut");
    let store = store_on(&folder);
    restored(&store, &invented_library(4)).await;
    let before = every_table(&folder.config.path);
    let file = sealed(&invented_library(1_000), CHEAP);
    let chunk_count = chunks(&file).len();
    assert!(chunk_count >= 3, "{chunk_count}");
    let boundaries = (0..chunk_count).map(|index| CLEAR_BYTES + index * SEALED_CHUNK_BYTES);
    let middles = (0..chunk_count).map(|index| {
        CLEAR_BYTES
            + index * SEALED_CHUNK_BYTES
            + SEALED_CHUNK_BYTES.min(file.len() - CLEAR_BYTES - index * SEALED_CHUNK_BYTES) / 2
    });
    let in_the_clear = 1..CLEAR_BYTES;

    for cut in in_the_clear
        .chain(boundaries)
        .chain(middles)
        .chain([file.len() - 16, file.len() - 1])
    {
        match read(&file[..cut], "sample password") {
            Ok(backup) => {
                store.restore_backup(backup).await.unwrap();
                panic!("cut at {cut} read as a backup");
            }
            Err(error) => assert!(
                matches!(error, Error::BackupDamaged),
                "cut at {cut}: {error:?}"
            ),
        }
    }
    assert_eq!(every_table(&folder.config.path), before);
}

#[tokio::test]
async fn every_flipped_bit_of_the_clear_header_is_refused_and_changes_nothing() {
    let folder = ScratchLibrary::new("portable-sealed-header-bits");
    let store = store_on(&folder);
    restored(&store, &invented_library(4)).await;
    let before = every_table(&folder.config.path);
    let file = sealed(&invented_library(2), CHEAP);
    let parameters = PASSWORD_OFFSET + 3..PASSWORD_OFFSET + 15;

    for at in 0..CLEAR_BYTES {
        for bit in 0..8 {
            let mut changed = file.clone();
            changed[at] ^= 1 << bit;
            let outcome = read(&changed, "sample password");
            let case = format!("byte {at} bit {bit}: {:?}", outcome.as_ref().err());
            let expected = match at {
                _ if at < MAGIC.len() => matches!(outcome, Err(Error::NotABackup)),
                _ if at == MAGIC.len() && changed[at] == FORMAT_WITH_NOTES => {
                    matches!(outcome, Err(Error::BackupWrongPassword))
                }
                _ if at == MAGIC.len() => matches!(
                    outcome,
                    Err(Error::BackupDamaged | Error::BackupFromNewerApp { .. })
                ),
                _ if at < PASSWORD_OFFSET + 3 => matches!(
                    outcome,
                    Err(Error::BackupDamaged | Error::BackupFromNewerApp { format: 2 })
                ),
                _ if parameters.contains(&at) => matches!(
                    outcome,
                    Err(Error::BackupDamaged | Error::BackupWrongPassword)
                ),
                _ => matches!(outcome, Err(Error::BackupWrongPassword)),
            };
            assert!(expected, "{case}");
            if let Ok(backup) = outcome {
                store.restore_backup(backup).await.unwrap();
            }
        }
    }
    assert_eq!(every_table(&folder.config.path), before);
}

#[test]
fn every_flipped_bit_of_a_chunk_is_damage_with_the_right_password() {
    let file = sealed(&invented_library(1), CHEAP);
    let keys = keys_of(&file, &password("sample password"));
    assert_eq!(chunks(&file).len(), 1);
    assert!(read_with_keys(&file, keys.clone()).is_ok());

    for at in CLEAR_BYTES..file.len() {
        for bit in 0..8 {
            let mut changed = file.clone();
            changed[at] ^= 1 << bit;
            assert!(
                matches!(
                    read_with_keys(&changed, keys.clone()),
                    Err(Error::BackupDamaged)
                ),
                "byte {at} bit {bit}"
            );
        }
    }
}

#[test]
fn the_sealed_part_opens_to_exactly_the_frame_a_plain_file_holds() {
    let data = invented_library(30);
    let file = sealed(&data, CHEAP);
    let plain = written(&data, true);

    let frame = opened_frame(&file, &password("sample password"));

    assert_eq!(
        test_stream::bodies(&test_stream::records_of(
            &[&plain[..MAGIC.len() + 3], &frame[..]].concat()
        )),
        test_stream::bodies(&test_stream::records_of(&plain))
    );
}

/// Seals and opens an invented library, plain and sealed, printing the time each takes and the peak memory above what the library's data already holds.
#[cfg(target_os = "linux")]
#[expect(
    clippy::print_stderr,
    reason = "the measurement is the result a person reads"
)]
fn measure_sealing(series: u32) {
    use std::time::Instant;

    use super::{format_tests::peak_memory, v2};

    let data = invented_library(series);
    let header = header_of(&data);
    let password = password("sample password");
    let reset = || std::fs::write("/proc/self/clear_refs", "5").unwrap();
    let started = Instant::now();
    let plain = v2::write(&data, &header, Vec::new()).unwrap();
    let plain_writing = started.elapsed();
    let started = Instant::now();
    PortableBackup::read(&plain[..]).unwrap();
    let plain_reading = started.elapsed();
    reset();
    let before = peak_memory();
    let started = Instant::now();
    let file = v2::write_sealed(
        &data,
        &header,
        &password,
        Vec::new(),
        v2::limits::MOST_DECOMPRESSED_BYTES,
    )
    .unwrap();
    let sealing = started.elapsed();
    let sealing_peak = peak_memory();
    reset();
    let started = Instant::now();
    let backup = read(&file, "sample password").unwrap();
    let opening = started.elapsed();
    let opening_peak = peak_memory();

    assert_eq!(backup.data, data);
    let mib = |bytes: u64| bytes / (1024 * 1024);
    eprintln!(
        "{} books: plain file {} bytes, written in {plain_writing:?}, read in {plain_reading:?}; sealed file {} bytes, sealed in {sealing:?} (peak {} MiB, {} MiB before), opened and read in {opening:?} (peak {} MiB)",
        series * super::sample::BOOKS_PER_SERIES,
        plain.len(),
        file.len(),
        mib(sealing_peak),
        mib(before),
        mib(opening_peak),
    );
}

#[cfg(target_os = "linux")]
#[test]
#[ignore = "measures sealing a 10,000-book library; run alone in release"]
fn sealing_and_opening_ten_thousand_books() {
    measure_sealing(1_000);
}

#[cfg(target_os = "linux")]
#[test]
#[ignore = "measures sealing a 100,000-book library; run alone in release"]
fn sealing_and_opening_a_hundred_thousand_books() {
    measure_sealing(10_000);
}

/// A file that fails one write call with the kind a test names and takes every other.
struct FailingOnce {
    written: Vec<u8>,
    calls: usize,
    failing_call: usize,
    kind: std::io::ErrorKind,
}

impl std::io::Write for FailingOnce {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        let call = self.calls;
        self.calls += 1;
        if call == self.failing_call {
            return Err(self.kind.into());
        }
        self.written.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[test]
fn a_write_that_fails_leaves_no_plaintext_and_an_interrupted_one_is_retried_whole() {
    let data = invented_library(1_000);
    let header = header_of(&data);
    let password = password("sample password");
    let whole = sealed_into(&data, &header, &password, Vec::new()).unwrap();
    let frame = opened_frame(&whole, &password);
    let calls = {
        let mut counting = FailingOnce {
            written: Vec::new(),
            calls: 0,
            failing_call: usize::MAX,
            kind: std::io::ErrorKind::Other,
        };
        sealed_into(&data, &header, &password, &mut counting).unwrap();
        counting.calls
    };
    let needles: Vec<&[u8]> = frame.chunks(64 * 1024).map(|chunk| &chunk[..24]).collect();

    for failing_call in 0..calls {
        let mut interrupted = FailingOnce {
            written: Vec::new(),
            calls: 0,
            failing_call,
            kind: std::io::ErrorKind::Interrupted,
        };
        sealed_into(&data, &header, &password, &mut interrupted).unwrap();
        assert_eq!(interrupted.written, whole, "interrupted at {failing_call}");
        let mut failed = FailingOnce {
            written: Vec::new(),
            calls: 0,
            failing_call,
            kind: std::io::ErrorKind::Other,
        };
        assert!(
            matches!(
                sealed_into(&data, &header, &password, &mut failed),
                Err(Error::BackupWrite(_))
            ),
            "failed at {failing_call}"
        );
        for needle in &needles {
            assert!(
                !failed
                    .written
                    .windows(needle.len())
                    .any(|window| window == *needle),
                "plaintext after a failure at {failing_call}"
            );
        }
    }
}
