use std::collections::BTreeMap;

use omnileaf_sync_proto::{
    ChosenCover, CoverPlacement, PICTURE_NAME_LENGTH, PictureName, SeriesId, Value,
};

use super::{
    ExportLimits, ExportedBackup, FORMAT_LIMITS, PortableBackup,
    format_tests::{making, restored, store_on, written},
    framing::MAGIC,
    model::{Cover, LibraryData},
    sample::{book, invented_library, seed_catalogue, series},
    v2::{
        self,
        limits::{
            MOST_COVER_PICTURE_BYTES, MOST_COVER_PICTURES, MOST_COVER_PICTURES_BYTES,
            MOST_COVER_VALUE_BYTES, MOST_COVERS,
        },
        test_stream,
    },
};
use crate::{
    Error,
    scratch::ScratchLibrary,
    store::{CoverPicture, Store, cover_picture, series_cover},
};

pub(super) const FIRST: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/sample-cover-1.jpg"
));
pub(super) const SECOND: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/sample-cover-2.jpg"
));
const COVER: u8 = 0x35;
const PICTURE: u8 = 0x36;
const SERIES: u32 = 5;
const END_OF_IMAGE: usize = 2;

pub(super) fn picked(series_number: u32, jpeg: &[u8]) -> Cover {
    Cover {
        series: series(series_number),
        value: ChosenCover::Picture(PictureName::of(jpeg)).into(),
    }
}

pub(super) fn from_a_page(series_number: u32, index: u32, jpeg: &[u8]) -> Cover {
    Cover {
        series: series(series_number),
        value: ChosenCover::Page {
            book: book(series_number, 2),
            index,
            placement: CoverPlacement::new(100_000, 50_000, 600_000).unwrap(),
            picture: PictureName::of(jpeg),
        }
        .into(),
    }
}

/// A kind of cover only a later version knows.
pub(super) fn later_kind(series_number: u32) -> Cover {
    Cover {
        series: series(series_number),
        value: Value::List(vec![Value::Unsigned(2), Value::Text("later".into())]),
    }
}

pub(super) fn with_covers(data: LibraryData, covers: Vec<Cover>, jpegs: &[&[u8]]) -> LibraryData {
    let mut data = LibraryData {
        covers,
        cover_pictures: jpegs
            .iter()
            .map(|jpeg| CoverPicture::new(jpeg.to_vec()).unwrap())
            .collect(),
        ..data
    };
    data.covers.sort_by_key(|cover| cover.series);
    data.cover_pictures.sort_by_key(CoverPicture::name);
    data
}

fn library_with_covers() -> LibraryData {
    with_covers(
        invented_library(SERIES),
        vec![
            picked(0, FIRST),
            from_a_page(1, 3, SECOND),
            picked(2, FIRST),
            later_kind(3),
        ],
        &[FIRST, SECOND],
    )
}

/// The first cover as a JPEG of exactly this many bytes, the rest of them coded pixels it has no place for.
fn of_length(bytes: usize) -> Vec<u8> {
    let (start, end) = FIRST.split_at(FIRST.len() - END_OF_IMAGE);
    let mut jpeg = start.to_vec();
    jpeg.resize(bytes - END_OF_IMAGE, 0);
    jpeg.extend_from_slice(end);
    jpeg
}

/// A picture with the form of a cover that no decoder can draw, as its tables are gone.
fn undrawable() -> Vec<u8> {
    let marker = FIRST
        .windows(2)
        .position(|pair| pair == [0xFF, 0xDB])
        .unwrap();
    let length = usize::from(u16::from_be_bytes([FIRST[marker + 2], FIRST[marker + 3]]));
    [&FIRST[..marker], &FIRST[marker + 2 + length..]].concat()
}

/// One series with this picture, in a file nothing else is wrong with.
fn file_with(picture: &[u8]) -> Vec<u8> {
    let covers = vec![picked(0, picture)];
    written(
        &with_covers(invented_library(SERIES), covers, &[picture]),
        false,
    )
}

fn parsed(file: &[u8]) -> Result<LibraryData, Error> {
    PortableBackup::parse(file).map(|backup| backup.data)
}

fn is_damaged(file: &[u8]) -> bool {
    matches!(parsed(file), Err(Error::BackupDamaged))
}

/// The records of a file changed one way, in a file whole again around them.
fn changed(file: &[u8], change: impl FnOnce(&mut Vec<(u8, Vec<u8>)>)) -> Vec<u8> {
    let format = file[MAGIC.len()];
    let mut bodies = test_stream::bodies(&test_stream::records_of(file));
    change(&mut bodies);
    test_stream::file_of(format, &test_stream::sealed(format, &bodies))
}

fn first_of(bodies: &[(u8, Vec<u8>)], kind: u8) -> usize {
    bodies.iter().position(|(found, _)| *found == kind).unwrap()
}

async fn store_with(name: &str, data: &LibraryData) -> (ScratchLibrary, Store) {
    let folder = ScratchLibrary::new(name);
    let store = store_on(&folder);
    seed_catalogue(&store, SERIES).await.unwrap();
    restored(&store, data).await;
    (folder, store)
}

async fn export_within(store: &Store, budget: u64) -> ExportedBackup<Vec<u8>> {
    let limits = ExportLimits {
        budget,
        ..FORMAT_LIMITS
    };
    store
        .export_with(
            making(true),
            Vec::new(),
            limits,
            |data, header, out, budget| v2::write_within(data, header, out, budget).map(drop),
        )
        .await
        .unwrap()
}

/// Each series shown by a chosen cover, and how many pictures the library keeps.
async fn shown(store: &Store) -> (BTreeMap<SeriesId, PictureName>, usize) {
    store
        .database()
        .read(|connection| {
            let covers = connection
                .prepare("SELECT series_id, picture FROM series_cover")?
                .query_map([], |row| {
                    let (series, picture): (Vec<u8>, Vec<u8>) = (row.get(0)?, row.get(1)?);
                    Ok((
                        SeriesId::try_from(series.as_slice()).unwrap(),
                        PictureName::try_from(picture.as_slice()).unwrap(),
                    ))
                })?
                .collect::<Result<_, _>>()?;
            let kept =
                connection.query_row("SELECT count(*) FROM series_cover_picture", [], |row| {
                    row.get(0)
                })?;
            Ok((covers, kept))
        })
        .await
        .unwrap()
}

#[test]
fn covers_and_their_pictures_read_back_as_they_were_written_in_format_four() {
    let data = library_with_covers();

    let file = written(&data, true);

    let backup = PortableBackup::parse(&file).unwrap();
    let counts = backup.header.unwrap().counts.unwrap();
    assert_eq!(file[MAGIC.len()], v2::FORMAT_WITH_COVERS);
    assert_eq!(backup.data, data);
    assert_eq!((counts.covers, counts.cover_pictures), (4, 2));
}

#[test]
fn a_library_without_a_chosen_cover_is_written_in_an_older_format() {
    assert_eq!(
        written(&invented_library(SERIES), true)[MAGIC.len()],
        v2::FORMAT
    );
}

#[test]
fn an_older_format_holds_no_cover_and_no_picture() {
    let file = written(&library_with_covers(), false);
    let plain = written(&invented_library(SERIES), false);
    let older_header = test_stream::bodies(&test_stream::records_of(&plain))[0]
        .1
        .clone();

    for (format, kept) in [(2, COVER), (3, COVER), (3, PICTURE)] {
        let mut bodies = test_stream::bodies(&test_stream::records_of(&file));
        bodies.retain(|(kind, _)| ![COVER, PICTURE].contains(kind) || *kind == kept);
        bodies[0].1 = older_header.clone();
        let older = test_stream::file_of(format, &test_stream::sealed(format, &bodies));
        assert!(is_damaged(&older), "{format} {kept:x}");
    }
    for format in [2, 3] {
        let mut bodies = test_stream::bodies(&test_stream::records_of(&file));
        bodies.retain(|(kind, _)| ![COVER, PICTURE].contains(kind));
        bodies[0].1.clone_from(&older_header);
        let older = test_stream::file_of(format, &test_stream::sealed(format, &bodies));
        assert!(parsed(&older).is_ok(), "{format}");
    }
}

#[tokio::test]
async fn a_restore_brings_back_each_chosen_cover_with_its_picture() {
    let data = library_with_covers();
    let (_folder, store) = store_with("backup-covers", &data).await;

    let exported = export_within(&store, FORMAT_LIMITS.budget).await;
    let (shown, kept) = shown(&store).await;

    assert_eq!(exported.covers_left_out, 0);
    let mut again = parsed(&exported.out).unwrap();
    again.folders.clone_from(&data.folders);
    assert_eq!(again, data);
    assert_eq!(
        shown,
        BTreeMap::from([
            (series(0), PictureName::of(FIRST)),
            (series(1), PictureName::of(SECOND)),
            (series(2), PictureName::of(FIRST)),
        ])
    );
    assert_eq!(kept, 2);
}

#[tokio::test]
async fn a_restore_replaces_every_cover_the_library_had() {
    let (_folder, store) = store_with("backup-covers-replaced", &library_with_covers()).await;

    restored(
        &store,
        &with_covers(invented_library(SERIES), vec![picked(4, SECOND)], &[SECOND]),
    )
    .await;
    let replaced = shown(&store).await;
    restored(&store, &invented_library(SERIES)).await;
    let cleared = shown(&store).await;

    assert_eq!(
        replaced,
        (BTreeMap::from([(series(4), PictureName::of(SECOND))]), 1)
    );
    assert_eq!(cleared, (BTreeMap::new(), 0));
}

#[tokio::test]
async fn a_restore_that_fails_keeps_the_covers_and_pictures_it_had() {
    let (_folder, store) = store_with("backup-covers-failed", &library_with_covers()).await;
    let before = shown(&store).await;
    store
        .database()
        .write(|transaction| {
            transaction.execute_batch(
                "CREATE TRIGGER refuse_covers BEFORE INSERT ON series_cover
                 BEGIN SELECT raise(ABORT, 'refused'); END",
            )?;
            Ok(())
        })
        .await
        .unwrap();

    let other = with_covers(
        invented_library(SERIES),
        vec![picked(4, &of_length(2_000))],
        &[&of_length(2_000)],
    );
    let backup = PortableBackup::parse(&written(&other, true)).unwrap();
    store.restore_backup(backup).await.unwrap_err();

    assert_eq!(shown(&store).await, before);
}

#[tokio::test]
async fn pictures_take_only_the_room_left_and_picked_ones_go_first() {
    let (page, other_page, picture) = (of_length(3_000), of_length(3_001), of_length(3_002));
    let all = with_covers(
        invented_library(SERIES),
        vec![
            from_a_page(0, 1, &page),
            from_a_page(1, 1, &page),
            from_a_page(2, 1, &other_page),
            picked(3, &picture),
        ],
        &[&page, &other_page, &picture],
    );
    let (_folder, store) = store_with("backup-covers-room", &all).await;
    let bare = LibraryData {
        cover_pictures: Vec::new(),
        ..all.clone()
    };
    let without = u64::try_from(test_stream::records_of(&written(&bare, true)).len()).unwrap();
    let mut told = Vec::new();

    for budget in [without + 4_500, without + 7_500, without + 10_500] {
        let exported = export_within(&store, budget).await;
        let (_, data) = v2::read(
            &exported.out[MAGIC.len() + 1..],
            None,
            v2::FORMAT_WITH_COVERS,
            v2::ReadFor::Restore,
        )
        .unwrap();
        assert_eq!(exported.history_left_out, None);
        assert_eq!(data.history, all.history);
        assert_eq!(data.covers, all.covers);
        let names: Vec<_> = data.cover_pictures.iter().map(CoverPicture::name).collect();
        assert!(names.contains(&PictureName::of(&picture)), "{budget}");
        told.push((names.len(), exported.covers_left_out));
    }

    let first_by_name = PictureName::of(&page) < PictureName::of(&other_page);
    let second = if first_by_name { (2, 1) } else { (2, 2) };
    assert_eq!(told, [(1, 3), second, (3, 0)]);
}

#[tokio::test]
async fn a_library_past_its_budget_leaves_out_every_picture_before_any_history() {
    let data = library_with_covers();
    let (_folder, store) = store_with("backup-covers-history", &data).await;
    let bare = LibraryData {
        cover_pictures: Vec::new(),
        ..data.clone()
    };
    let without = u64::try_from(test_stream::records_of(&written(&bare, true)).len()).unwrap();

    let whole = export_within(&store, without + 20).await;
    let short = export_within(&store, without - 200).await;

    assert_eq!((whole.history_left_out, whole.covers_left_out), (None, 3));
    assert!(short.history_left_out.is_some());
    assert_eq!(short.covers_left_out, 3);
}

#[tokio::test]
async fn a_cover_whose_picture_is_not_here_is_kept_and_not_told_as_left_out() {
    let data = with_covers(
        invented_library(SERIES),
        vec![picked(0, FIRST), from_a_page(1, 1, SECOND)],
        &[FIRST],
    );
    let (_folder, store) = store_with("backup-covers-absent", &data).await;

    let exported = export_within(&store, FORMAT_LIMITS.budget).await;

    assert_eq!(exported.covers_left_out, 0);
    let again = parsed(&exported.out).unwrap();
    assert_eq!(again.covers, data.covers);
    assert_eq!(again.cover_pictures, data.cover_pictures);
}

#[tokio::test]
async fn a_kept_picture_that_no_reader_would_take_is_left_out_and_told() {
    let (_folder, store) = store_with("backup-covers-unreadable", &library_with_covers()).await;
    store
        .write(|writer| {
            let picture = CoverPicture::new(b"not a picture".to_vec())?;
            writer.choose_series_cover(series(4), crate::store::CoverOrigin::Picture, &picture)
        })
        .await
        .unwrap();

    let exported = export_within(&store, FORMAT_LIMITS.budget).await;

    assert_eq!(exported.covers_left_out, 1);
    let again = parsed(&exported.out).unwrap();
    assert_eq!((again.covers.len(), again.cover_pictures.len()), (5, 2));
}

#[tokio::test]
async fn a_kept_picture_that_changed_since_it_was_named_is_left_out_and_told() {
    let (_folder, store) = store_with("backup-covers-changed", &library_with_covers()).await;
    store
        .database()
        .write(|transaction| series_cover::damage(transaction, PictureName::of(FIRST), SECOND))
        .await
        .unwrap();

    let exported = export_within(&store, FORMAT_LIMITS.budget).await;

    assert_eq!(exported.covers_left_out, 2);
    let again = parsed(&exported.out).unwrap();
    assert_eq!((again.covers.len(), again.cover_pictures.len()), (4, 1));
}

#[tokio::test]
async fn a_restore_repairs_a_picture_that_was_damaged_here() {
    let data = library_with_covers();
    let (_folder, store) = store_with("backup-covers-repaired", &data).await;
    store
        .database()
        .write(|transaction| series_cover::damage(transaction, PictureName::of(FIRST), SECOND))
        .await
        .unwrap();

    restored(&store, &data).await;

    let jpeg = store
        .database()
        .read(|connection| cover_picture(connection, PictureName::of(FIRST)))
        .await
        .unwrap();
    assert_eq!(jpeg.as_deref(), Some(FIRST));
}

#[test]
fn checking_a_written_backup_tells_what_reading_it_does_without_drawing_its_pictures() {
    let whole = written(&library_with_covers(), true);
    let undrawable = file_with(&undrawable());

    assert_eq!(
        PortableBackup::check(&whole[..], None).unwrap(),
        PortableBackup::parse(&whole).unwrap().summary()
    );
    assert!(PortableBackup::check(&undrawable[..], None).is_ok());
    assert!(is_damaged(&undrawable));
}

#[test]
fn checking_refuses_a_picture_that_is_not_the_one_its_name_tells() {
    let misnamed = changed(&file_with(FIRST), |bodies| {
        let at = first_of(bodies, PICTURE);
        bodies[at].1.truncate(16);
        bodies[at].1.extend_from_slice(SECOND);
    });
    let other = file_with(b"not a picture");

    for file in [&misnamed, &other] {
        assert!(matches!(
            PortableBackup::check(&file[..], None),
            Err(Error::BackupDamaged)
        ));
        assert!(is_damaged(file));
    }
}

#[test]
fn checking_refuses_a_backup_cut_short_and_one_changed_wherever_reading_does() {
    let file = file_with(FIRST);
    let mut refused = 0;

    for at in 0..file.len() {
        let mut changed = file.clone();
        changed[at] ^= 1;
        let is_refused = PortableBackup::check(&changed[..], None).is_err();
        refused += usize::from(is_refused);
        assert!(PortableBackup::check(&file[..at], None).is_err(), "{at}");
        assert_eq!(is_refused, parsed(&changed).is_err(), "{at}");
    }

    assert!(refused > file.len() * 9 / 10, "{refused} of {}", file.len());
}

#[test]
fn a_changed_cover_or_picture_changes_what_a_backup_holds() {
    let data = library_with_covers();
    let digest = v2::contents_digest(&data);
    let mut moved = data.clone();
    moved.covers[1] = from_a_page(1, 4, SECOND);
    moved.covers.sort_by_key(|cover| cover.series);
    let mut without = data;
    without.cover_pictures.pop();

    assert_ne!(v2::contents_digest(&moved), digest);
    assert_ne!(v2::contents_digest(&without), digest);
}

#[test]
fn refuses_hostile_covers_and_pictures() {
    let file = written(&library_with_covers(), false);
    let exif = [
        &FIRST[..2],
        &[0xFF, 0xE1, 0, 10],
        b"Exif\0\0ab",
        &FIRST[2..],
    ]
    .concat();
    let mut huge = FIRST.to_vec();
    let frame = huge
        .windows(2)
        .position(|pair| pair == [0xFF, 0xC0])
        .unwrap();
    huge[frame + 5..frame + 9].fill(0xFF);
    let pictures = [
        ("cut short", FIRST[..FIRST.len() / 2].to_vec()),
        ("a huge size", huge),
        ("metadata", exif),
        ("more after its end", [FIRST, b"private"].concat()),
        ("nothing", Vec::new()),
        ("no picture", b"not a picture".to_vec()),
    ];
    for (case, jpeg) in pictures {
        let hostile = changed(&file, |bodies| {
            let at = first_of(bodies, PICTURE);
            bodies[at].1.truncate(PICTURE_NAME_LENGTH);
            bodies[at].1.extend_from_slice(&jpeg);
        });
        assert!(is_damaged(&hostile), "{case}");
    }
    let values = [
        ("nothing", Value::Null),
        ("a mark", Value::Bool(true)),
        ("no kind", Value::List(Vec::new())),
        (
            "a known kind cut short",
            Value::List(vec![Value::Unsigned(1)]),
        ),
    ];
    for (case, value) in values {
        let hostile = changed(&file, |bodies| {
            let at = first_of(bodies, COVER);
            bodies[at].1.truncate(16);
            bodies[at].1.extend_from_slice(&value.to_cbor());
        });
        assert!(is_damaged(&hostile), "{case}");
    }
    let more = changed(&file, |bodies| {
        let at = first_of(bodies, COVER);
        bodies[at].1.push(0);
    });
    assert!(is_damaged(&more));
    assert!(!is_damaged(&changed(&file, |_| {})));
}

#[test]
fn refuses_covers_and_pictures_twice_out_of_order_or_without_each_other() {
    type Change = fn(&mut Vec<(u8, Vec<u8>)>);
    let file = written(&library_with_covers(), false);
    let changes: [(&str, Change); 5] = [
        ("a cover twice", |bodies| {
            let at = first_of(bodies, COVER);
            bodies.insert(at, bodies[at].clone());
        }),
        ("covers out of order", |bodies| {
            let at = first_of(bodies, COVER);
            bodies.swap(at, at + 1);
        }),
        ("a picture twice", |bodies| {
            let at = first_of(bodies, PICTURE);
            bodies.insert(at, bodies[at].clone());
        }),
        ("pictures out of order", |bodies| {
            let at = first_of(bodies, PICTURE);
            bodies.swap(at, at + 1);
        }),
        ("a picture of no cover", |bodies| {
            bodies.retain(|(kind, _)| *kind != COVER);
        }),
    ];

    for (case, change) in changes {
        assert!(is_damaged(&changed(&file, change)), "{case}");
    }
}

#[test]
fn takes_a_value_of_64_bytes_and_a_picture_of_a_mebibyte_and_none_longer() {
    let value = |bytes: usize| {
        let text = "a".repeat(bytes - 4);
        Value::List(vec![Value::Unsigned(2), Value::Text(text)])
    };
    assert_eq!(
        value(MOST_COVER_VALUE_BYTES).to_cbor().len(),
        MOST_COVER_VALUE_BYTES
    );
    let with_first = |value: Value| {
        let covers = vec![
            picked(0, FIRST),
            Cover {
                series: series(1),
                value,
            },
        ];
        written(
            &with_covers(LibraryData::default(), covers, &[FIRST]),
            false,
        )
    };
    let file = |value: Value, picture: &[u8]| {
        changed(&with_first(value), |bodies| {
            let cover = first_of(bodies, COVER);
            bodies[cover].1.truncate(16);
            let named = Value::from(ChosenCover::Picture(PictureName::of(picture)));
            bodies[cover].1.extend_from_slice(&named.to_cbor());
            let drawn = first_of(bodies, PICTURE);
            bodies[drawn].1 = [&PictureName::of(picture).as_bytes()[..], picture].concat();
        })
    };
    let (longest, largest) = (
        value(MOST_COVER_VALUE_BYTES),
        of_length(MOST_COVER_PICTURE_BYTES),
    );

    assert!(parsed(&file(longest.clone(), &largest)).is_ok());
    assert!(is_damaged(&file(value(MOST_COVER_VALUE_BYTES + 1), FIRST)));
    assert!(is_damaged(&file(
        longest,
        &of_length(MOST_COVER_PICTURE_BYTES + 1)
    )));
}

fn numbered(number: usize) -> [u8; 16] {
    let mut id = *series(0).as_bytes();
    id[0..4].copy_from_slice(&u32::try_from(number).unwrap().to_be_bytes());
    id
}

/// The cover of `of_length` with a number in the coded pixels it has no place for.
fn numbered_picture(number: usize, bytes: usize) -> Vec<u8> {
    let mut jpeg = of_length(bytes);
    let end = bytes - END_OF_IMAGE;
    jpeg[end - 2..end].copy_from_slice(&[
        u8::try_from(number / 128).unwrap(),
        u8::try_from(number % 128).unwrap(),
    ]);
    jpeg
}

/// A file with this many covers, each of the first ones with a picture of its own of this many bytes.
fn file_of_many(covers: usize, pictures: usize, bytes: usize) -> Vec<u8> {
    let bare = test_stream::bodies(&test_stream::records_of(&written(
        &LibraryData::default(),
        false,
    )));
    let preferences = first_of(&bare, 0x50);
    let drawn: BTreeMap<PictureName, Vec<u8>> = (0..pictures)
        .map(|number| numbered_picture(number, bytes))
        .map(|jpeg| (PictureName::of(&jpeg), jpeg))
        .collect();
    let names: Vec<_> = drawn.keys().copied().collect();
    let value = |number: usize| {
        let name = names
            .get(number)
            .copied()
            .unwrap_or_else(|| PictureName::of(&number.to_be_bytes()));
        Value::from(ChosenCover::Picture(name)).to_cbor()
    };
    test_stream::file_of_records(
        v2::FORMAT_WITH_COVERS,
        bare[..preferences]
            .iter()
            .cloned()
            .chain((0..covers).map(|at| (COVER, [&numbered(at)[..], &value(at)].concat())))
            .chain(
                drawn
                    .iter()
                    .map(|(name, jpeg)| (PICTURE, [&name.as_bytes()[..], jpeg].concat())),
            )
            .chain(bare[preferences..].iter().cloned()),
    )
}

#[test]
fn takes_as_many_covers_and_pictures_as_the_format_allows_and_none_more() {
    let small = FIRST.len() + 2;
    let most = parsed(&file_of_many(MOST_COVERS, MOST_COVER_PICTURES, small)).unwrap();

    assert_eq!(
        (most.covers.len(), most.cover_pictures.len()),
        (MOST_COVERS, MOST_COVER_PICTURES)
    );
    assert!(is_damaged(&file_of_many(MOST_COVERS + 1, 0, small)));
    assert!(is_damaged(&file_of_many(
        MOST_COVERS,
        MOST_COVER_PICTURES + 1,
        small
    )));
}

#[test]
fn takes_128_mebibytes_of_pictures_and_none_more() {
    let most = usize::try_from(MOST_COVER_PICTURES_BYTES).unwrap() / MOST_COVER_PICTURE_BYTES;

    assert!(parsed(&file_of_many(most, most, MOST_COVER_PICTURE_BYTES)).is_ok());
    assert!(is_damaged(&file_of_many(
        most + 1,
        most + 1,
        MOST_COVER_PICTURE_BYTES
    )));
}

#[tokio::test]
async fn a_restored_cover_can_be_read_as_it_was_kept() {
    let (_folder, store) = store_with("backup-covers-read", &library_with_covers()).await;

    let (jpeg, registers) = store
        .database()
        .read(|connection| {
            let registers: usize = connection.query_row(
                "SELECT count(*) FROM sync_register WHERE entity = 'series' AND field = 'cover'",
                [],
                |row| row.get(0),
            )?;
            Ok((
                cover_picture(connection, PictureName::of(FIRST))?,
                registers,
            ))
        })
        .await
        .unwrap();

    assert_eq!(jpeg.as_deref(), Some(FIRST));
    assert_eq!(registers, 4);
}
