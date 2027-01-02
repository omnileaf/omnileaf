use std::ops::RangeInclusive;

pub(in crate::store::portable_backup) const MOST_NAME_BYTES: usize = 4 * 1024;
pub(in crate::store::portable_backup) const MOST_SUMMARY_BYTES: usize = 256 * 1024;
pub(in crate::store::portable_backup) const MOST_LISTED_NAMES: usize = 1024;
pub(in crate::store::portable_backup) const MOST_ROLES: usize = 8;
pub(in crate::store::portable_backup) const MOST_TABS: usize = 10_002;
pub(in crate::store::portable_backup) const MOST_HIDDEN_FILE_TYPES: usize = 1024;
pub(in crate::store::portable_backup) const MOST_FILE_TYPE_BYTES: usize = 255;
pub(in crate::store::portable_backup) const MOST_APP_VERSION_BYTES: usize = 64;
pub(in crate::store::portable_backup) const MOST_DEVICE_BYTES: usize = 128;
pub(in crate::store::portable_backup) const MOST_UTC_OFFSET_MINUTES: i16 = 18 * 60;
/// The last millisecond of the year 9999, past which no time in a file goes, so a session's local day stays within 64 bits.
pub(in crate::store::portable_backup) const MOST_TIME_MS: i64 = 253_402_300_799_999;
/// The longest session, a year and a day, so the sum of every session's length stays within 64 bits.
pub(in crate::store::portable_backup) const MOST_SESSION_MS: i64 = 31_622_400_000;
/// The pages a book may have: page numbers stay below it and page counts at most it, 100 times the entries an archive may hold.
pub(in crate::store) const MOST_PAGES: u32 = 1_000_000;
/// The largest category order, so the next one a new category takes stays exact in 64 bits and in the interface's numbers.
pub(in crate::store::portable_backup) const MOST_CATEGORY_ORDER: u64 = 1_000_000_000_000_000;
pub(in crate::store::portable_backup) const PHONE_COVERS_PER_ROW: RangeInclusive<u8> = 2..=5;
pub(in crate::store::portable_backup) const TABLET_COVERS_PER_ROW: RangeInclusive<u8> = 3..=8;
pub(in crate::store::portable_backup) const DESKTOP_COVERS_PER_ROW: RangeInclusive<u8> = 4..=12;

pub(in crate::store::portable_backup) const MOST_READING: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_BOOKMARKS: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_NOTE_CHARACTERS: usize = 500;
pub(in crate::store::portable_backup) const MOST_NOTE_BYTES: usize = 2_000;
pub(in crate::store::portable_backup) const MOST_SESSIONS: usize = 2_000_000;
pub(in crate::store::portable_backup) const MOST_HIDDEN_FROM_HISTORY: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_CATEGORIES: usize = 10_000;
pub(in crate::store::portable_backup) const MOST_TAGS: usize = 100_000;
pub(in crate::store::portable_backup) const MOST_MEMBERS: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_SERIES_EDITS: usize = 100_000;
pub(in crate::store::portable_backup) const MOST_REMOVED_BOOKS: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_FOLDERS: usize = 1_000;
pub(in crate::store::portable_backup) const MOST_COVERS: usize = 100_000;
/// The bytes a chosen cover's value may ever take, with room for what later versions add to one.
pub(in crate::store::portable_backup) const MOST_COVER_VALUE_BYTES: usize = 256;
pub(in crate::store::portable_backup) const MOST_COVER_PICTURES: usize = 10_000;
pub(in crate::store::portable_backup) const MOST_COVER_PICTURE_BYTES: usize = 1024 * 1024;
/// Every cover picture of one file together, half of what a whole file may hold.
pub(in crate::store::portable_backup) const MOST_COVER_PICTURES_BYTES: u64 = 128 * 1024 * 1024;
/// The people and tags all series edits of one file list together, 100 times what 10,000 edited series with ten each would.
pub(in crate::store::portable_backup) const MOST_NAMES_IN_EDITS: usize = 1_000_000;

/// The largest record body: a series edit with every field at its limit fits with room to spare.
pub(in crate::store::portable_backup) const MOST_BODY_BYTES: usize = 9 * 1024 * 1024;

/// Every decompressed byte of one file, about 55 times the 4.7 MB a 100,000-book library with its history writes.
pub(in crate::store::portable_backup) const MOST_DECOMPRESSED_BYTES: u64 = 256 * 1024 * 1024;
/// The largest zstd window a reader accepts, 8 MiB; level 3 writes at most 2 MiB.
pub(in crate::store::portable_backup) const MOST_WINDOW_LOG: u32 = 23;
/// The zstd window the writer always uses, 2 MiB, whatever the level and the zstd release.
pub(in crate::store::portable_backup) const WRITTEN_WINDOW_LOG: u32 = 21;

/// The memory a password's key derivation may ask for, in KiB: 8 MiB to 128 MiB, twice what the writer takes, so a hostile file never makes a reader allocate more.
pub(in crate::store::portable_backup) const KEY_MEMORY_KIB: RangeInclusive<u32> = 8_192..=131_072;
/// The passes over that memory a key derivation may ask for, so the slowest file takes under three times what the writer's own does.
pub(in crate::store::portable_backup) const KEY_PASSES: RangeInclusive<u32> = 1..=4;
pub(in crate::store::portable_backup) const KEY_LANES: RangeInclusive<u32> = 1..=4;
pub(in crate::store::portable_backup) const WRITTEN_KEY_MEMORY_KIB: u32 = 65_536;
pub(in crate::store::portable_backup) const WRITTEN_KEY_PASSES: u32 = 3;
pub(in crate::store::portable_backup) const WRITTEN_KEY_LANES: u32 = 1;
/// The compressed bytes each sealed chunk holds, apart from the last, which holds 1 to this many.
pub(in crate::store::portable_backup) const CHUNK_BYTES: usize = 64 * 1024;
/// The UTF-8 bytes a password may hold once composed, at least one, the same for sealing and opening.
pub(in crate::store::portable_backup) const MOST_PASSWORD_BYTES: usize = 1_024;
/// The chunks of one sealed file, 272 MiB of compressed records, more than zstd's bound for the decompressed budget.
pub(in crate::store::portable_backup) const MOST_CHUNKS: u32 = 4_352;

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::SeriesId;

    use super::{super::records::put_series_edit, *};
    use crate::{
        catalog::PersonRole,
        store::{
            portable_backup::model::SeriesEdit,
            series_edit::{EditedPerson, SeriesEdits},
        },
    };

    #[test]
    fn the_largest_series_edit_fits_in_one_record() {
        let name = "a".repeat(MOST_NAME_BYTES);
        let edit = SeriesEdit {
            series: SeriesId::local("Sample Series 01").unwrap(),
            edits: SeriesEdits {
                title: Some(name.clone()),
                summary: Some("a".repeat(MOST_SUMMARY_BYTES)),
                people: Some(
                    (0..MOST_LISTED_NAMES)
                        .map(|_| EditedPerson {
                            name: name.clone(),
                            roles: PersonRole::ALL.to_vec(),
                        })
                        .collect(),
                ),
                tags: Some(vec![name; MOST_LISTED_NAMES]),
                is_adult: true,
            },
        };
        let mut body = Vec::new();

        put_series_edit(&mut body, &edit);

        assert!(body.len() <= MOST_BODY_BYTES, "{}", body.len());
        assert_eq!(PersonRole::ALL.len(), MOST_ROLES);
    }

    #[test]
    fn the_formats_keep_every_limit_they_were_frozen_with() {
        assert_eq!(
            [
                MOST_NAME_BYTES,
                MOST_SUMMARY_BYTES,
                MOST_LISTED_NAMES,
                MOST_ROLES,
                MOST_TABS,
                MOST_HIDDEN_FILE_TYPES,
                MOST_FILE_TYPE_BYTES,
                MOST_APP_VERSION_BYTES,
                MOST_DEVICE_BYTES,
                MOST_READING,
                MOST_BOOKMARKS,
                MOST_SESSIONS,
                MOST_HIDDEN_FROM_HISTORY,
                MOST_CATEGORIES,
                MOST_TAGS,
                MOST_MEMBERS,
                MOST_SERIES_EDITS,
                MOST_REMOVED_BOOKS,
                MOST_FOLDERS,
                MOST_BODY_BYTES,
            ],
            [
                4_096, 262_144, 1_024, 8, 10_002, 1_024, 255, 64, 128, 1_000_000, 1_000_000,
                2_000_000, 1_000_000, 10_000, 100_000, 1_000_000, 100_000, 1_000_000, 1_000,
                9_437_184,
            ]
        );
        assert_eq!([MOST_NOTE_CHARACTERS, MOST_NOTE_BYTES], [500, 2_000]);
        assert_eq!(
            [
                MOST_COVERS,
                MOST_COVER_VALUE_BYTES,
                MOST_COVER_PICTURES,
                MOST_COVER_PICTURE_BYTES
            ],
            [100_000, 256, 10_000, 1_048_576]
        );
        assert_eq!(MOST_COVER_PICTURES_BYTES, 134_217_728);
        assert_eq!(MOST_UTC_OFFSET_MINUTES, 1_080);
        assert_eq!(MOST_TIME_MS, 253_402_300_799_999);
        assert_eq!(MOST_SESSION_MS, 31_622_400_000);
        assert_eq!(MOST_PAGES, 1_000_000);
        assert_eq!(MOST_CATEGORY_ORDER, 1_000_000_000_000_000);
        assert_eq!(
            [
                PHONE_COVERS_PER_ROW,
                TABLET_COVERS_PER_ROW,
                DESKTOP_COVERS_PER_ROW
            ],
            [2..=5, 3..=8, 4..=12]
        );
        assert_eq!(MOST_DECOMPRESSED_BYTES, 268_435_456);
        assert_eq!(MOST_WINDOW_LOG, 23);
        assert_eq!(WRITTEN_WINDOW_LOG, 21);
        assert_eq!(MOST_NAMES_IN_EDITS, 1_000_000);
        assert_eq!(
            [KEY_MEMORY_KIB, KEY_PASSES, KEY_LANES],
            [8_192..=131_072, 1..=4, 1..=4]
        );
        assert_eq!(
            [
                WRITTEN_KEY_MEMORY_KIB,
                WRITTEN_KEY_PASSES,
                WRITTEN_KEY_LANES
            ],
            [65_536, 3, 1]
        );
        assert_eq!(CHUNK_BYTES, 65_536);
        assert_eq!(MOST_CHUNKS, 4_352);
        assert_eq!(MOST_PASSWORD_BYTES, 1_024);
    }

    #[test]
    fn the_writer_derives_its_key_within_what_a_reader_accepts() {
        assert!(KEY_MEMORY_KIB.contains(&WRITTEN_KEY_MEMORY_KIB));
        assert!(KEY_PASSES.contains(&WRITTEN_KEY_PASSES));
        assert!(KEY_LANES.contains(&WRITTEN_KEY_LANES));
    }

    #[test]
    fn the_chunk_limit_holds_every_frame_the_decompressed_budget_allows() {
        let most_frame =
            zstd::zstd_safe::compress_bound(usize::try_from(MOST_DECOMPRESSED_BYTES).unwrap());
        let most_sealed = usize::try_from(MOST_CHUNKS).unwrap() * CHUNK_BYTES;

        assert!(most_frame < most_sealed, "{most_frame} {most_sealed}");
    }
}
