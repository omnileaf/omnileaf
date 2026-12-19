use std::ops::RangeInclusive;

use crate::limits::cleaned_name;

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
pub(in crate::store::portable_backup) const PHONE_COVERS_PER_ROW: RangeInclusive<u8> = 2..=5;
pub(in crate::store::portable_backup) const TABLET_COVERS_PER_ROW: RangeInclusive<u8> = 3..=8;
pub(in crate::store::portable_backup) const DESKTOP_COVERS_PER_ROW: RangeInclusive<u8> = 4..=12;

pub(in crate::store::portable_backup) const MOST_READING: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_BOOKMARKS: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_SESSIONS: usize = 4_000_000;
pub(in crate::store::portable_backup) const MOST_HIDDEN_FROM_HISTORY: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_CATEGORIES: usize = 10_000;
pub(in crate::store::portable_backup) const MOST_TAGS: usize = 100_000;
pub(in crate::store::portable_backup) const MOST_MEMBERS: usize = 2_000_000;
pub(in crate::store::portable_backup) const MOST_SERIES_EDITS: usize = 100_000;
pub(in crate::store::portable_backup) const MOST_REMOVED_BOOKS: usize = 1_000_000;
pub(in crate::store::portable_backup) const MOST_FOLDERS: usize = 1_000;

/// The largest record body: a series edit with every field at its limit fits with room to spare.
pub(in crate::store::portable_backup) const MOST_BODY_BYTES: usize = 9 * 1024 * 1024;

/// Every decompressed byte of one file, about 55 times the 4.7 MB a 100,000-book library with its history writes.
pub(in crate::store::portable_backup) const MOST_DECOMPRESSED_BYTES: u64 = 256 * 1024 * 1024;
/// The largest zstd window a reader accepts, 8 MiB; level 3 writes at most 2 MiB.
pub(in crate::store::portable_backup) const MOST_WINDOW_LOG: u32 = 23;
/// The zstd window the writer always uses, 2 MiB, whatever the level and the zstd release.
pub(in crate::store::portable_backup) const WRITTEN_WINDOW_LOG: u32 = 21;

/// A name as format 2 holds it: cleaned, not empty and within its limit.
pub(in crate::store::portable_backup) fn is_clean_name(name: &str) -> bool {
    !name.is_empty() && is_clean_text(name, MOST_NAME_BYTES)
}

/// Text as format 2 holds it: cleaned the way names are, and within `most` bytes.
pub(in crate::store::portable_backup) fn is_clean_text(text: &str, most: usize) -> bool {
    text.len() <= most && cleaned_name(text) == text
}

pub(in crate::store::portable_backup) fn is_file_type(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MOST_FILE_TYPE_BYTES
        && text
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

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
    fn format_two_keeps_every_limit_it_was_frozen_with() {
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
                4_000_000, 1_000_000, 10_000, 100_000, 2_000_000, 100_000, 1_000_000, 1_000,
                9_437_184,
            ]
        );
        assert_eq!(MOST_UTC_OFFSET_MINUTES, 1_080);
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
    }
}
