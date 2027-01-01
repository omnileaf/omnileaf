use std::path::Path;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior};

use crate::Error;

const EMPTY_SCHEMA: u32 = 0;

const UNCLAIMED_APPLICATION_ID: i32 = 0;
const LIBRARY_APPLICATION_ID: i32 = i32::from_be_bytes(*b"OMNL");
const OWNABLE_APPLICATION_IDS: [i32; 2] = [UNCLAIMED_APPLICATION_ID, LIBRARY_APPLICATION_ID];

const SCHEMA_VERSION: &str = "user_version";
const FOREIGN_KEYS: &str = "foreign_keys";

pub(crate) enum Pending {
    Current,
    NewDatabase,
    Upgrade { from: u32 },
}

pub(crate) struct Migration {
    pub(crate) name: &'static str,
    pub(crate) sql: &'static str,
}

macro_rules! migration {
    ($name:literal) => {
        Migration {
            name: $name,
            sql: include_str!(concat!("../migrations/", $name, ".sql")),
        }
    };
}

pub(crate) const MIGRATIONS: &[Migration] = &[
    migration!("0001_mark_omnileaf_library"),
    migration!("0002_create_catalog"),
    migration!("0003_add_series_title_search"),
    migration!("0004_add_book_identity"),
    migration!("0005_create_sync_registers"),
    migration!("0006_create_book_state"),
    migration!("0007_stop_reusing_library_root_ids"),
    migration!("0008_allow_one_home_root"),
    migration!("0009_store_book_file_locations_as_bytes"),
    migration!("0010_create_first_launch"),
    migration!("0011_key_series_titles_by_collation"),
    migration!("0012_add_library_root_unavailable_since"),
    migration!("0013_create_library_view"),
    migration!("0014_store_series_source_ids_as_sixteen_bytes"),
    migration!("0015_allow_covers_only_library_view"),
    migration!("0016_add_android_tree_labels"),
    migration!("0017_count_read_and_started_books"),
    migration!("0018_create_library_listing"),
    migration!("0019_index_series_by_reading_stage"),
    migration!("0020_create_book_pages"),
    migration!("0021_create_reading_sessions"),
    migration!("0022_index_reading_sessions_by_book"),
    migration!("0023_add_continue_row_to_library_view"),
    migration!("0024_add_fits_covers_to_width_to_library_view"),
    migration!("0025_add_category_tabs_and_grouping_to_library_view"),
    migration!("0026_create_adult_content"),
    migration!("0027_track_when_each_series_was_last_read"),
    migration!("0028_create_library_tabs"),
    migration!("0029_hide_the_series_of_missing_folders"),
    migration!("0030_hide_books_from_history"),
    migration!("0031_remember_the_page_each_reading_session_started_on"),
    migration!("0032_track_when_each_series_last_gained_a_book"),
    migration!("0033_index_series_by_unread_count"),
    migration!("0034_keep_how_many_pages_each_book_holds"),
    migration!("0035_track_how_many_pages_each_series_has_left"),
    migration!("0036_remember_the_share_of_each_library_root"),
    migration!("0037_key_sync_registers_by_profile"),
    migration!("0038_create_hidden_file_types"),
    migration!("0039_keep_when_each_series_was_last_read_in_every_order"),
    migration!("0040_count_the_books_each_series_holds_more_than_one_file_of"),
    migration!("0041_keep_the_details_of_each_book"),
    migration!("0042_keep_the_people_and_tags_of_each_book"),
    migration!("0043_name_the_language_and_age_rating_of_each_series"),
    migration!("0044_index_the_series_holding_a_book_stored_twice"),
    migration!("0045_rename_the_book_title_sort_key_to_reading_order_key"),
    migration!("0046_keep_the_kind_and_numbers_of_each_book"),
    migration!("0047_group_the_library_by_creator"),
    migration!("0048_key_the_name_of_each_person_a_book_names"),
    migration!("0049_key_each_series_by_its_folder"),
    migration!("0050_join_series_folders_by_the_series_their_books_name"),
    migration!("0051_name_each_series_in_the_language_tagged_in_its_book_names"),
    migration!("0052_stack_series_covers_in_the_library_view"),
    migration!("0053_key_the_folders_that_group_series"),
    migration!("0054_index_the_unread_books_of_each_series"),
    migration!("0055_index_series_by_language_and_rating"),
    migration!("0056_count_the_books_carrying_each_tag_in_each_series"),
    migration!("0057_count_the_manga_books_of_each_series"),
    migration!("0058_create_book_bookmarks"),
    migration!("0059_count_the_bookmarked_books_of_each_series"),
    migration!("0060_search_the_people_and_tags_of_the_library"),
    migration!("0061_keep_the_categories_and_tags_of_the_library"),
    migration!("0062_keep_the_edited_details_of_each_series"),
    migration!("0063_stop_indexing_the_writers_of_books"),
    migration!("0064_keep_the_cover_file_of_each_series"),
    migration!("0065_list_the_series_of_each_category_by_local_id"),
    migration!("0066_keep_the_books_removed_from_the_library"),
    migration!("0067_index_the_sessions_that_moved_forward"),
    migration!("0068_search_the_titles_of_each_book"),
    migration!("0069_key_reading_sessions_by_profile"),
    migration!("0070_read_again_the_books_whose_comic_info_volume_is_a_year"),
    migration!("0071_remember_where_each_emptied_series_was"),
    migration!("0072_count_the_volumes_and_chapters_of_each_series"),
    migration!("0073_show_the_volume_and_chapter_counts_on_covers_in_the_library_view"),
    migration!("0074_count_the_categories_of_each_series"),
    migration!("0075_count_the_volumes_of_each_series_by_number"),
    migration!("0076_find_series_by_file_and_personal_tags"),
    migration!("0077_read_the_translators_of_each_book"),
    migration!("0078_remember_the_folders_that_look_empty"),
    migration!("0079_scope_series_rename_evidence_to_its_root"),
    migration!("0080_isolate_replaced_library_roots"),
    migration!("0081_keep_pre_replacement_membership"),
    migration!("0082_invalidate_ambiguous_legacy_files"),
    migration!("0083_number_the_stand_ins_of_screenshot_mode"),
    migration!("0084_tell_apart_books_whose_fingerprints_match"),
    migration!("0085_keep_local_bookmark_notes"),
    migration!("0086_remember_every_book_ever_held"),
    migration!("0087_find_series_by_the_titles_of_their_chapters"),
    migration!("0088_mark_the_series_shown_while_missing"),
    migration!("0089_remember_the_series_each_took_over_from"),
    migration!("0090_start_no_book_marked_unread_by_its_furthest_page"),
    migration!("0091_remember_the_panels_saved"),
    migration!("0092_keep_the_cover_chosen_for_each_series"),
];

pub(crate) fn pending(
    connection: &Connection,
    path: &Path,
    migrations: &[Migration],
) -> Result<Pending, Error> {
    let stored = StoredSchema::read(connection).map_err(|source| Error::Open {
        path: path.to_owned(),
        source,
    })?;
    if !OWNABLE_APPLICATION_IDS.contains(&stored.application_id) {
        return Err(Error::NotALibrary {
            path: path.to_owned(),
        });
    }
    let supported = supported_version(stored.version, migrations)?;
    Ok(if stored.version == supported {
        Pending::Current
    } else if stored.is_blank() {
        Pending::NewDatabase
    } else {
        Pending::Upgrade {
            from: stored.version,
        }
    })
}

struct StoredSchema {
    version: u32,
    application_id: i32,
    holds_objects: bool,
}

impl StoredSchema {
    fn read(connection: &Connection) -> rusqlite::Result<Self> {
        connection.query_row(
            "SELECT
                 (SELECT user_version FROM pragma_user_version),
                 (SELECT application_id FROM pragma_application_id),
                 EXISTS (SELECT 1 FROM sqlite_schema)",
            [],
            |row| {
                Ok(Self {
                    version: row.get(0)?,
                    application_id: row.get(1)?,
                    holds_objects: row.get(2)?,
                })
            },
        )
    }

    fn is_blank(&self) -> bool {
        self.version == EMPTY_SCHEMA
            && self.application_id == UNCLAIMED_APPLICATION_ID
            && !self.holds_objects
    }
}

/// Turns SQLite foreign key enforcement off while migrating, since rebuilding a table would otherwise cascade-delete the rows referring to it.
pub(crate) fn apply(
    connection: &mut Connection,
    path: &Path,
    migrations: &[Migration],
) -> Result<(), Error> {
    let failed = upgrade_failed(path, migrations);
    connection
        .pragma_update(None, FOREIGN_KEYS, false)
        .map_err(&failed)?;
    let migrated = migrate(connection, path, migrations);
    let enforced = connection
        .pragma_update(None, FOREIGN_KEYS, true)
        .map_err(&failed);
    migrated.and(enforced)
}

fn migrate(
    connection: &mut Connection,
    path: &Path,
    migrations: &[Migration],
) -> Result<(), Error> {
    let failed = upgrade_failed(path, migrations);
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(&failed)?;
    let from = schema_version(&transaction).map_err(&failed)?;
    let latest = supported_version(from, migrations)?;
    for (_, migration) in numbered(migrations).filter(|(version, _)| *version > from) {
        transaction
            .execute_batch(migration.sql)
            .map_err(|source| Error::Migrate {
                name: migration.name,
                source,
            })?;
        tracing::info!(migration = migration.name, "applied a database migration");
    }
    let dangling = first_dangling_reference(&transaction).map_err(&failed)?;
    if let Some(table) = dangling {
        return Err(Error::DanglingReference {
            path: path.to_owned(),
            table,
        });
    }
    transaction
        .pragma_update(None, SCHEMA_VERSION, latest)
        .and_then(|()| transaction.commit())
        .map_err(&failed)
}

fn first_dangling_reference(connection: &Connection) -> rusqlite::Result<Option<String>> {
    connection
        .query_row("PRAGMA foreign_key_check", [], |row| row.get(0))
        .optional()
}

fn upgrade_failed(path: &Path, migrations: &[Migration]) -> impl Fn(rusqlite::Error) -> Error {
    let path = path.to_owned();
    let version = latest_version(migrations);
    move |source| Error::Upgrade {
        path: path.clone(),
        version,
        source,
    }
}

fn schema_version(connection: &Connection) -> rusqlite::Result<u32> {
    connection.pragma_query_value(None, SCHEMA_VERSION, |row| row.get(0))
}

fn supported_version(found: u32, migrations: &[Migration]) -> Result<u32, Error> {
    let supported = latest_version(migrations);
    if found > supported {
        return Err(Error::NewerSchema { found, supported });
    }
    Ok(supported)
}

fn numbered(migrations: &[Migration]) -> impl Iterator<Item = (u32, &Migration)> {
    (1..).zip(migrations)
}

fn latest_version(migrations: &[Migration]) -> u32 {
    numbered(migrations)
        .last()
        .map_or(EMPTY_SCHEMA, |(version, _)| version)
}

#[cfg(test)]
mod tests {
    use std::{
        collections::BTreeSet,
        fmt::Write,
        fs,
        path::{Path, PathBuf},
    };

    use omnileaf_sync_proto::{
        BookId, Fingerprint, ImageEntry, ProfileId, SeriesId, SourceId, TagId,
    };

    use rusqlite::types::Value;

    use super::*;
    use crate::{
        Database, Language,
        catalog::{
            PageRequest, PageSize, PersonRole, RootChoice, RootId, RootLocator, book_to_read,
            choose_root_again, native_path, protected_series, writers,
        },
        connection,
        first_launch::first_launch_finished,
        library_view::{
            LibraryDisplay, LibraryGrouping, OnCovers, StoredLibraryView, library_view,
        },
        scratch::ScratchLibrary,
        sql_functions::add_sql_functions,
        store::{
            Clock, Continuity, EditedPerson, SeriesEdits, SessionPlace, Store, Writer,
            projector::set_tag_kept,
        },
        title_key::{TitleCollation, TitleStamp, stored_stamp},
    };

    type Schema = (i64, i64, Vec<(String, String, Option<String>)>);

    const BOOK_GAINED_LAST: &str = "SELECT max(added_at_ms) FROM book WHERE series_local_id = ?1";
    const FILES_OF_BOOK: &str = "SELECT count(*) FROM book_file WHERE book_id = ?1";
    const PAGES_LEFT_OF_BOOK_ADDED: &str = "UPDATE series SET
            pages_left = series.pages_left + book_left.pages_left,
            uncounted_books = series.uncounted_books + book_left.is_uncounted
        FROM book_left_to_read AS book_left
        WHERE book_left.book_id = ?1 AND series.local_id = book_left.series_local_id";

    #[test]
    fn brings_a_new_database_to_the_latest_schema_version() {
        let scratch = ScratchLibrary::new("latest");

        drop(Database::open(&scratch.config).unwrap());

        let (version, _, _) = schema_of(&scratch.config.path);
        assert_eq!(usize::try_from(version).unwrap(), MIGRATIONS.len());
    }

    #[test]
    fn every_earlier_schema_version_migrates_to_the_schema_a_new_database_gets() {
        let fresh = ScratchLibrary::new("fresh");
        drop(Database::open(&fresh.config).unwrap());
        let expected = schema_of(&fresh.config.path);

        for version in 0..MIGRATIONS.len() {
            let earlier = ScratchLibrary::new("earlier");
            drop(Database::open_with(&earlier.config, &MIGRATIONS[..version]).unwrap());

            drop(Database::open(&earlier.config).unwrap());

            let backup = earlier.backup_path(u32::try_from(version).unwrap());
            assert_eq!(
                schema_of(&earlier.config.path),
                expected,
                "from version {version}"
            );
            assert_eq!(backup.exists(), version > 0, "backup of version {version}");
        }
    }

    #[tokio::test]
    async fn adding_bookmark_notes_keeps_existing_unnamed_bookmarks() {
        const BEFORE_BOOKMARK_NOTES: usize = 84;
        let scratch = ScratchLibrary::new("before-bookmark-notes");
        let earlier =
            Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE_BOOKMARK_NOTES]).unwrap();
        earlier
            .write(|transaction| {
                let mut writer = Writer::begin(transaction, 0)?;
                writer.set_bookmark(book(1), 9, true)?;
                writer.set_bookmark(book(1), 1, true)?;
                writer.finish()?;
                Ok(())
            })
            .await
            .unwrap();
        drop(earlier);

        let upgraded = Database::open(&scratch.config).unwrap();
        let (pages, notes) = upgraded
            .read(|connection| {
                Ok((
                    crate::catalog::book_bookmarks(connection, book(1))?,
                    crate::store::bookmark_notes(connection, book(1))?,
                ))
            })
            .await
            .unwrap();

        assert_eq!(pages, [1, 9]);
        assert!(notes.is_empty());
    }

    #[test]
    fn migrates_existing_file_evidence_and_can_upgrade_again_from_the_v78_backup() {
        const BEFORE_RENAME_EVIDENCE: u32 = 78;
        let scratch = ScratchLibrary::new("rename-evidence-upgrade");
        let v78 = &MIGRATIONS[..usize::try_from(BEFORE_RENAME_EVIDENCE).unwrap()];
        drop(Database::open_with(&scratch.config, v78).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection.execute_batch(
            "INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms, looks_empty)
                VALUES (7, 'linked', 'path', x'2f6d65646961', 0, 1);
             INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms)
                VALUES (8, 'linked', 'path', x'2f7368656c66', 0);
             INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                VALUES (zeroblob(16), zeroblob(16), 'sample series', 'Sample Series', x'', 0);
             INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                VALUES (zeroblob(16), 1, 'Volume 01', x'', 0);
             INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                VALUES (zeroblob(16), 7, x'763031', 128, 0),
                    (zeroblob(16), 8, x'763032', 128, 0);
             UPDATE library_root SET location = x'2f6f746865722d7368656c66' WHERE id = 8;",
        ).unwrap();
        drop(connection);

        drop(Database::open(&scratch.config).unwrap());
        let recovery = ScratchLibrary::new("rename-evidence-recovery");
        std::fs::copy(
            scratch.backup_path(BEFORE_RENAME_EVIDENCE),
            &recovery.config.path,
        )
        .unwrap();
        assert_eq!(
            schema_of(&recovery.config.path).0,
            i64::from(BEFORE_RENAME_EVIDENCE)
        );
        drop(Database::open(&recovery.config).unwrap());

        for path in [&scratch.config.path, &recovery.config.path] {
            let connection = Connection::open(path).unwrap();
            let evidence = connection
                .prepare(
                    "SELECT book_file.location, rename_eligible, looks_empty FROM book_file
                 JOIN library_root ON library_root.id = book_file.root_id
                 ORDER BY library_root.id",
                )
                .unwrap()
                .query_map([], |row| {
                    Ok((
                        row.get::<_, Vec<u8>>(0)?,
                        row.get::<_, bool>(1)?,
                        row.get::<_, bool>(2)?,
                    ))
                })
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap();
            assert_eq!(
                evidence,
                [
                    (b"v01".to_vec(), false, true),
                    (b"v02".to_vec(), false, false),
                ]
            );
        }
    }

    #[test]
    fn upgrading_keeps_existing_books_readable_and_reopening_keeps_replacement_guards() {
        const BEFORE_ROOT_ISOLATION: usize = 79;
        let scratch = ScratchLibrary::new("root-isolation-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE_ROOT_ISOLATION]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        let series = SeriesId::local("Sample Series").unwrap();
        let root = native_path::to_bytes(Path::new("Original"));
        let path = native_path::to_bytes(Path::new("Sample Series").join("v01.cbz").as_path());
        let book = BookId::local(
            &Fingerprint::pmf1([ImageEntry {
                crc32: 42,
                size: 128,
            }])
            .unwrap(),
        );
        connection
            .execute(
                "INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms)
             VALUES (7, 'linked', 'path', ?1, 0)",
                [&root],
            )
            .unwrap();
        connection.execute(
            "INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
             VALUES (12, ?1, zeroblob(16), 'sample series', 'Sample Series', x'', 0)",
            [series.as_bytes()],
        ).unwrap();
        connection.execute_batch(
            "INSERT INTO series_folder (root_id, location, series_local_id, group_location, group_key)
             VALUES (7, x'736572696573', 12, x'', x'');",
        ).unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
             VALUES (?1, 12, 'Volume 01', x'', 0)",
                [book.as_bytes()],
            )
            .unwrap();
        connection.execute(
            "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms, rename_eligible)
             VALUES (?1, 7, ?2, 128, 0, 0)",
            (book.as_bytes(), path),
        ).unwrap();
        drop(connection);
        drop(Database::open(&scratch.config).unwrap());

        let state = |connection: &Connection| {
            connection
                .query_row(
                    "SELECT was_replaced, replacement_pending, series_local_id
                     FROM library_root JOIN series_folder ON series_folder.root_id = library_root.id
                     WHERE library_root.id = 7",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, bool>(0)?,
                            row.get::<_, bool>(1)?,
                            row.get::<_, i64>(2)?,
                        ))
                    },
                )
                .unwrap()
        };
        let mut connection = Connection::open(&scratch.config.path).unwrap();
        assert_eq!(state(&connection), (false, true, 12));
        assert_eq!(
            book_to_read(&connection, book).unwrap().unwrap().series,
            series
        );
        let picked = RootLocator::Path(PathBuf::from("Replacement"));
        let transaction = connection.transaction().unwrap();
        assert!(matches!(
            choose_root_again(&transaction, RootId(7), picked.clone()).unwrap(),
            RootChoice::Substituted
        ));
        transaction.commit().unwrap();
        let after_replacement = state(&connection);
        assert!(after_replacement.0);
        assert!(after_replacement.1);
        assert_eq!(after_replacement.2, 12);
        drop(connection);
        drop(Database::open(&scratch.config).unwrap());

        let mut reopened = Connection::open(&scratch.config.path).unwrap();
        let transaction = reopened.transaction().unwrap();
        assert!(matches!(
            choose_root_again(&transaction, RootId(7), picked).unwrap(),
            RootChoice::Same
        ));
        transaction.commit().unwrap();
        assert_eq!(state(&reopened), after_replacement);
        assert!(book_to_read(&reopened, book).unwrap().is_none());
        assert_eq!(
            protected_series(&reopened, RootId(7)).unwrap().get(&series),
            Some(&None)
        );
    }

    #[test]
    fn indexes_existing_personal_tags_and_refuses_to_reopen_with_the_earlier_schema() {
        const BEFORE_PERSONAL_TAG_SEARCH: usize = 75;
        let scratch = ScratchLibrary::new("personal-tags-upgrade");
        let earlier = &MIGRATIONS[..BEFORE_PERSONAL_TAG_SEARCH];
        drop(Database::open_with(&scratch.config, earlier).unwrap());
        let kept = TagId::from_name("Storm lanterns").unwrap();
        let synced = TagId::from_name("Straße from another device").unwrap();
        let connection = Connection::open(&scratch.config.path).unwrap();
        set_tag_kept(&connection, kept, Some("Storm lanterns")).unwrap();
        drop(connection);

        drop(Database::open(&scratch.config).unwrap());

        let connection = Connection::open(&scratch.config.path).unwrap();
        let indexed: (String, String) = connection
            .query_row(
                "SELECT search_name.name, ascii_tag_name FROM search_name_fts JOIN search_name
                    ON search_name.id = search_name_fts.rowid
                 WHERE search_name_fts MATCH 'lantern'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(
            indexed,
            ("Storm lanterns".to_owned(), "storm lanterns".to_owned())
        );
        set_tag_kept(&connection, kept, Some("Straße")).unwrap();
        let ascii_name: Option<String> = connection
            .query_row(
                "SELECT ascii_tag_name FROM search_name_fts JOIN search_name
                    ON search_name.id = search_name_fts.rowid
                 WHERE search_name_fts MATCH 'straße'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(ascii_name, None);
        set_tag_kept(&connection, synced, Some("Straße")).unwrap();
        set_tag_kept(&connection, kept, None).unwrap();
        let remaining: u32 = connection
            .query_row(
                "SELECT count(*) FROM search_name_fts WHERE search_name_fts MATCH 'straße'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(remaining, 1);
        assert!(scratch.backup_path(75).exists());
        assert!(matches!(
            Database::open_with(&scratch.config, earlier),
            Err(Error::NewerSchema {
                found,
                supported: 75
            }) if usize::try_from(found).unwrap() == MIGRATIONS.len()
        ));
    }

    const BEFORE_TRANSLATORS: usize = 76;
    const TABLES_NAMING_ROLES: [&str; 3] = ["book_person", "series_person", "series_edit_person"];
    const PEOPLE_AND_EDITS: &str = "
        INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
            VALUES ({series_1}, {source}, 'sample series 01', 'Sample Series 01', x'', 0),
                ({series_2}, {source}, 'sample series 02', 'Sample Series 02', x'', 0);
        INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
            VALUES ({book_1}, 1, 'Volume 01', x'01', 0), ({book_2}, 1, 'Volume 02', x'02', 0),
                ({book_3}, 2, 'Volume 01', x'01', 0);
        INSERT INTO book_details (book_id, title, summary, language, age_rating, year)
            VALUES ({book_1}, 'The Harbour Gate', 'A sample summary.', 'ja', 'x_18', 2019);
        INSERT INTO book_details (book_id) VALUES ({book_2}), ({book_3});
        INSERT INTO book_tag (book_id, kind, name)
            VALUES ({book_1}, 'genre', 'Mystery'), ({book_1}, 'tag', 'storms');
        INSERT INTO book_person (book_id, role, name, name_key)
            VALUES ({book_1}, 'writer', 'Sample Author', x'01'),
                ({book_1}, 'letterer', 'Sample Letterer', x'02'),
                ({book_2}, 'writer', 'Sample Author', x'01'),
                ({book_2}, 'editor', 'Sample Editor', x'03'),
                ({book_3}, 'penciller', 'Sample Artist', x'04');
";
    const EVERY_PERSON_ROW: &str = "
        SELECT 'book', hex(book_id), role, name, hex(name_key) FROM book_person
        UNION ALL SELECT 'series', series_local_id, role, name, hex(name_key) || book_count
            FROM series_person
        UNION ALL SELECT 'edit', hex(series_id) || position, role, name, hex(name_key)
            FROM series_edit_person
        UNION ALL SELECT 'search', id, kind, name, ascii_tag_name FROM search_name
        ORDER BY 1, 2, 3, 4";
    const SAMPLE_OR_EDITED: &str = "sample* OR edited*";
    const SEARCH_HITS: &str = "SELECT search_name.name FROM search_name_fts JOIN search_name
            ON search_name.id = search_name_fts.rowid
        WHERE search_name_fts MATCH ?1 ORDER BY search_name.name";

    fn without_quotes_or_spacing(sql: &str) -> String {
        sql.replace('"', "")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .replace("( ", "(")
            .replace(" )", ")")
    }

    fn with_translators_and_reader_version(
        (kind, name, sql): &(String, String, Option<String>),
    ) -> (String, String, Option<String>) {
        let sql = sql.as_deref().map(without_quotes_or_spacing).map(|sql| {
            if kind != "table" {
                sql
            } else if TABLES_NAMING_ROLES.contains(&name.as_str()) {
                sql.replace("'editor'", "'editor', 'translator'")
            } else if name == "book_details" {
                sql.replace(
                    ") STRICT,",
                    ", reader_version INTEGER NOT NULL DEFAULT 0 CHECK (reader_version >= 0)) STRICT,",
                )
            } else {
                sql
            }
        });
        (kind.clone(), name.clone(), sql)
    }

    fn rows(
        connection: &Connection,
        sql: &str,
        parameters: impl rusqlite::Params,
    ) -> Vec<Vec<Value>> {
        let mut statement = connection.prepare(sql).unwrap();
        let columns = statement.column_count();
        statement
            .query_map(parameters, |row| {
                (0..columns).map(|column| row.get(column)).collect()
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn seed_people_details_and_edits(connection: &Connection) {
        let blob = |bytes: &[u8]| {
            let digits = bytes.iter().fold(String::new(), |mut digits, byte| {
                write!(digits, "{byte:02x}").unwrap();
                digits
            });
            format!("x'{digits}'")
        };
        let seed = PEOPLE_AND_EDITS
            .replace("{source}", &blob(SourceId::local().as_bytes()))
            .replace(
                "{series_1}",
                &blob(SeriesId::local("Sample Series 01").unwrap().as_bytes()),
            )
            .replace(
                "{series_2}",
                &blob(SeriesId::local("Sample Series 02").unwrap().as_bytes()),
            )
            .replace("{book_1}", &blob(book(1).as_bytes()))
            .replace("{book_2}", &blob(book(2).as_bytes()))
            .replace("{book_3}", &blob(book(3).as_bytes()));
        connection.execute_batch(&seed).unwrap();
        let mut writer = Writer::begin(connection, 0).unwrap();
        writer
            .edit_series(
                SeriesId::local("Sample Series 02").unwrap(),
                SeriesEdits {
                    people: Some(vec![
                        EditedPerson {
                            name: "Edited Author".to_owned(),
                            roles: vec![PersonRole::Writer],
                        },
                        EditedPerson {
                            name: "Edited Helper".to_owned(),
                            roles: Vec::new(),
                        },
                    ]),
                    ..SeriesEdits::default()
                },
            )
            .unwrap();
        writer.finish().unwrap();
    }

    fn every_row(connection: &Connection, columns_of: &[(String, Vec<String>)]) -> Vec<String> {
        let mut found = Vec::new();
        for (table, columns) in columns_of {
            let listed = columns
                .iter()
                .map(|column| format!("\"{column}\""))
                .collect::<Vec<_>>()
                .join(", ");
            for row in rows(connection, &format!("SELECT {listed} FROM \"{table}\""), []) {
                found.push(format!("{table} {row:?}"));
            }
        }
        found.sort();
        found
    }

    fn columns_of_every_table(connection: &Connection) -> Vec<(String, Vec<String>)> {
        let tables: Vec<String> = connection
            .prepare(
                "SELECT name FROM sqlite_schema
                 WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
            )
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        tables
            .into_iter()
            .map(|table| {
                let columns = connection
                    .prepare("SELECT name FROM pragma_table_info(?1)")
                    .unwrap()
                    .query_map([&table], |row| row.get(0))
                    .unwrap()
                    .collect::<Result<_, _>>()
                    .unwrap();
                (table, columns)
            })
            .collect()
    }

    #[test]
    fn changes_no_detail_a_series_shows_until_its_books_are_read_again() {
        let scratch = ScratchLibrary::new("translators-details-kept");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE_TRANSLATORS]).unwrap());
        let mut connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        seed_people_details_and_edits(&connection);
        let shown: (String, u32, u32, u32, u32) = connection
            .query_row(
                "SELECT language, adult_rated_books, year,
                    (SELECT count(*) FROM book_title_search WHERE kind = 'comic_info'),
                    (SELECT count(*) FROM series_tag WHERE series_local_id = 1)
                 FROM series WHERE local_id = 1",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .unwrap();
        let columns = columns_of_every_table(&connection);
        let before = every_row(&connection, &columns);

        apply(&mut connection, &scratch.config.path, MIGRATIONS).unwrap();

        assert_eq!(shown, ("ja".to_owned(), 1, 2019, 1, 2));
        assert_eq!(every_row(&connection, &columns), before);
        let unread: u32 = connection
            .query_row(
                "SELECT count(*) FROM book_details WHERE reader_version = 0",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(unread, 3);
    }

    #[test]
    fn lets_translators_be_named_and_books_be_read_again_and_changes_nothing_else_in_the_schema() {
        let earlier = ScratchLibrary::new("translators-schema-earlier");
        drop(Database::open_with(&earlier.config, &MIGRATIONS[..BEFORE_TRANSLATORS]).unwrap());
        let latest = ScratchLibrary::new("translators-schema-latest");
        drop(Database::open_with(&latest.config, &MIGRATIONS[..=BEFORE_TRANSLATORS]).unwrap());

        let (_, _, before) = schema_of(&earlier.config.path);
        let (_, _, after) = schema_of(&latest.config.path);

        let expected: Vec<_> = before
            .iter()
            .map(with_translators_and_reader_version)
            .collect();
        let found: Vec<_> = after
            .iter()
            .map(|(kind, name, sql)| {
                (
                    kind.clone(),
                    name.clone(),
                    sql.as_deref().map(without_quotes_or_spacing),
                )
            })
            .collect();
        assert_eq!(found, expected);
        assert_ne!(before, after);
    }

    #[test]
    fn keeps_every_person_edit_and_search_name_through_the_translator_rebuild() {
        let scratch = ScratchLibrary::new("translators-rows-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE_TRANSLATORS]).unwrap());
        let mut connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        seed_people_details_and_edits(&connection);
        let before = rows(&connection, EVERY_PERSON_ROW, []);
        let hits_before = rows(&connection, SEARCH_HITS, [SAMPLE_OR_EDITED]);

        apply(&mut connection, &scratch.config.path, MIGRATIONS).unwrap();

        assert_eq!(rows(&connection, EVERY_PERSON_ROW, []), before);
        assert_eq!(
            rows(&connection, SEARCH_HITS, [SAMPLE_OR_EDITED]),
            hits_before
        );
        assert_eq!(
            hits_before,
            [
                "Edited Author",
                "Edited Helper",
                "Sample Author",
                "Sample Editor",
                "Sample Letterer"
            ]
            .map(|name| [Value::Text(name.to_owned())])
        );
        connection
            .execute(
                "INSERT INTO book_person (book_id, role, name, name_key)
                 VALUES (?1, 'translator', 'Sample Translator', x'07')",
                [book(1).as_bytes()],
            )
            .unwrap();
        assert_eq!(
            rows(&connection, SEARCH_HITS, ["translator"]),
            [[Value::Text("Sample Translator".to_owned())]]
        );
        let counted: u32 = connection
            .query_row(
                "SELECT book_count FROM series_person WHERE role = 'translator'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(counted, 1);
    }

    #[test]
    fn numbers_each_migration_by_its_schema_version() {
        for (version, migration) in numbered(MIGRATIONS) {
            let prefix = format!("{version:04}_");

            let is_numbered = migration.name.starts_with(&prefix);

            assert!(is_numbered, "{} should start with {prefix}", migration.name);
        }
    }

    #[test]
    fn lists_every_migration_file() {
        let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/migrations");

        let mut files: Vec<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.extension().is_some_and(|extension| extension == "sql"))
            .map(|path| path.file_stem().unwrap().to_string_lossy().into_owned())
            .collect();
        files.sort();

        let listed: Vec<&str> = MIGRATIONS.iter().map(|migration| migration.name).collect();
        assert_eq!(files, listed);
    }

    #[test]
    fn keeps_the_earlier_schema_when_a_migration_fails() {
        let scratch = ScratchLibrary::new("failed");
        let broken = [
            Migration {
                name: "0001_create_note",
                sql: "CREATE TABLE note (id INTEGER PRIMARY KEY);",
            },
            Migration {
                name: "0002_break",
                sql: "CREATE TABLE note (id INTEGER PRIMARY KEY);",
            },
        ];

        let outcome = Database::open_with(&scratch.config, &broken);

        assert!(matches!(
            outcome,
            Err(Error::Migrate {
                name: "0002_break",
                ..
            })
        ));
        assert_eq!(schema_of(&scratch.config.path), (0, 0, Vec::new()));
    }

    #[test]
    fn skips_the_migrations_another_connection_applied_since_the_version_was_read() {
        let scratch = ScratchLibrary::new("raced");
        let tally = [
            Migration {
                name: "0001_create_tally",
                sql: "CREATE TABLE tally (count INTEGER NOT NULL); INSERT INTO tally (count) VALUES (1);",
            },
            Migration {
                name: "0002_scale_tally",
                sql: "UPDATE tally SET count = count * 1000;",
            },
        ];
        drop(Database::open_with(&scratch.config, &tally[..1]).unwrap());
        let mut stale = connection::open_writer(&scratch.config).unwrap();
        let Pending::Upgrade { .. } = pending(&stale, &scratch.config.path, &tally).unwrap() else {
            panic!("the database should be waiting for its second migration");
        };
        drop(Database::open_with(&scratch.config, &tally).unwrap());

        apply(&mut stale, &scratch.config.path, &tally).unwrap();

        let count: i64 = stale
            .query_row("SELECT count FROM tally", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1000);
    }

    #[test]
    fn makes_the_series_added_before_title_search_searchable() {
        let scratch = ScratchLibrary::new("search-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..2]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0)",
                [],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let found: i64 = connection
            .query_row(
                "SELECT count(*) FROM series_fts WHERE series_fts MATCH 'Sample'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(found, 1);
    }

    #[test]
    fn keeps_the_books_added_before_book_identity_without_a_fingerprint() {
        let scratch = ScratchLibrary::new("identity-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..3]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0);
                 INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 1, 'Volume 01', x'', 0);",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let identity: (Option<Vec<u8>>, Option<String>, Option<String>) = connection
            .query_row(
                "SELECT content_fp, fp_kind, logical_key FROM book",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(identity, (None, None, None));
    }

    #[test]
    fn keeps_the_library_folders_and_their_files_when_root_ids_stop_being_reused() {
        let scratch = ScratchLibrary::new("root-ids-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..6]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms)
                 VALUES (7, 'linked', 'path', x'2f6d65646961', 0);
                 INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0);
                 INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 1, 'Volume 01', x'', 0);
                 INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                 VALUES (zeroblob(16), 7, 'Volume 01.cbz', 1, 0);",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let file_roots: Vec<i64> = connection
            .prepare("SELECT library_root.id FROM book_file JOIN library_root ON library_root.id = book_file.root_id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(file_roots, [7]);
    }

    #[test]
    fn keeps_the_library_folders_when_android_folder_labels_arrive() {
        let scratch = ScratchLibrary::new("tree-labels-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..15]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (id, kind, locator_kind, location, bookmark, added_at_ms)
                 VALUES (7, 'linked', 'path', x'2f6d65646961', NULL, 0),
                        (8, 'linked', 'apple_bookmark', x'2f6d65646962', x'01', 0);",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let roots: Vec<(i64, Option<String>, Option<String>)> = connection
            .prepare("SELECT id, tree_name, tree_place FROM library_root ORDER BY id")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(roots, [(7, None, None), (8, None, None)]);
    }

    #[test]
    fn keeps_each_book_file_location_as_the_bytes_of_its_text() {
        let scratch = ScratchLibrary::new("file-location-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..8]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms)
                 VALUES (7, 'linked', 'path', x'2f6d65646961', 0);
                 INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0);
                 INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 1, 'Volume 01', x'', 0);
                 INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                 VALUES (zeroblob(16), 7, 'Sample Series 01/Volume 01.cbz', 1, 0);",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let location: Vec<u8> = connection
            .query_row("SELECT location FROM book_file", [], |row| row.get(0))
            .unwrap();
        assert_eq!(location, b"Sample Series 01/Volume 01.cbz");
    }

    fn library_before_first_launch_with(name: &str, rows: &str) -> ScratchLibrary {
        let scratch = ScratchLibrary::new(name);
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..9]).unwrap());
        Connection::open(&scratch.config.path)
            .unwrap()
            .execute_batch(rows)
            .unwrap();
        scratch
    }

    fn has_finished_first_launch(scratch: &ScratchLibrary) -> bool {
        first_launch_finished(&Connection::open(&scratch.config.path).unwrap()).unwrap()
    }

    #[test]
    fn counts_a_library_with_a_linked_folder_as_through_its_first_launch() {
        let scratch = library_before_first_launch_with(
            "first-launch-linked-upgrade",
            "INSERT INTO library_root (kind, locator_kind, location, added_at_ms)
             VALUES ('linked', 'path', x'2f6d65646961', 0);",
        );

        drop(Database::open(&scratch.config).unwrap());

        assert!(has_finished_first_launch(&scratch));
    }

    #[test]
    fn counts_a_library_with_books_as_through_its_first_launch() {
        let scratch = library_before_first_launch_with(
            "first-launch-books-upgrade",
            "INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
             VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0);
             INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
             VALUES (zeroblob(16), 1, 'Volume 01', x'', 0);",
        );

        drop(Database::open(&scratch.config).unwrap());

        assert!(has_finished_first_launch(&scratch));
    }

    #[test]
    fn leaves_the_first_launch_to_a_library_holding_only_its_home_folder() {
        let scratch = library_before_first_launch_with(
            "first-launch-home-upgrade",
            "INSERT INTO library_root (kind, locator_kind, location, added_at_ms)
             VALUES ('home', 'path', x'2f686f6d65', 0);",
        );

        drop(Database::open(&scratch.config).unwrap());

        assert!(!has_finished_first_launch(&scratch));
    }

    #[test]
    fn keys_the_series_titles_kept_from_before_titles_were_collated() {
        let scratch = ScratchLibrary::new("title-key-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..10]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0)",
                [],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let key: Vec<u8> = connection
            .query_row("SELECT title_key FROM series", [], |row| row.get(0))
            .unwrap();
        let root = TitleCollation::new(&Language::ROOT).unwrap();
        assert_eq!(key, root.key("Sample Series 01"));
    }

    #[test]
    fn keeps_each_series_stored_before_source_ids_were_sixteen_bytes_under_the_local_source() {
        let scratch = ScratchLibrary::new("source-id-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..2]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_sort_key, added_at_ms)
                 VALUES (zeroblob(16), 'local', 'sample series 01', 'Sample Series 01', x'', 0)",
                [],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let source: Vec<u8> = connection
            .query_row("SELECT source_id FROM series", [], |row| row.get(0))
            .unwrap();
        assert_eq!(source, SourceId::local().as_bytes().to_vec());
    }

    struct StoppedClock;

    impl Clock for StoppedClock {
        fn now_unix_ms(&self) -> u64 {
            0
        }
    }

    fn book(number: u32) -> BookId {
        BookId::local(
            &Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 1,
            }])
            .unwrap(),
        )
    }

    struct PlacedBooks {
        connection: Connection,
        _scratch: ScratchLibrary,
    }

    impl PlacedBooks {
        fn open(name: &str) -> Self {
            let scratch = ScratchLibrary::new(name);
            drop(Database::open(&scratch.config).unwrap());
            let connection = Connection::open(&scratch.config.path).unwrap();
            add_sql_functions(&connection).unwrap();
            connection
                .execute(
                    "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                     VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                    [SourceId::local().as_bytes()],
                )
                .unwrap();
            Self {
                connection,
                _scratch: scratch,
            }
        }

        fn place(&self, number: u32, values: &str) -> rusqlite::Result<usize> {
            self.connection.execute(
                &format!(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms,
                        kind, first_number, last_number, number_source, volume_number,
                        volume_source)
                    VALUES (?1, 1, 'Volume 01', x'', 0, {values})"
                ),
                [book(number).as_bytes()],
            )
        }

        fn refuses_by_check(&self, number: u32, values: &str) -> bool {
            matches!(
                self.place(number, values),
                Err(rusqlite::Error::SqliteFailure(failure, _))
                    if failure.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_CHECK
            )
        }
    }

    #[test]
    fn counts_the_read_and_started_books_of_each_series_kept_from_before_they_were_counted() {
        let scratch = ScratchLibrary::new("reading-counts-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..16]).unwrap(),
            StoppedClock,
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(&registers_as_the_store_writes_them())
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for number in 1..=3 {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                     VALUES (?1, 1, ?2, x'', 0)",
                    (book(number).as_bytes(), format!("Volume {number:02}")),
                )
                .unwrap();
        }
        let written = store.write(|writer| {
            writer.set_read(book(1), true)?;
            writer.set_position(book(2), 4)?;
            writer.set_read(book(2), false)?;
            writer.set_read(book(3), false)
        });
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        connection
            .execute_batch(REGISTERS_AS_KEPT_BEFORE_PROFILES)
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let counts: (u32, u32) = connection
            .query_row("SELECT read_count, started_count FROM series", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(counts, (1, 2));
    }

    struct ClockAt(u64);

    impl Clock for ClockAt {
        fn now_unix_ms(&self) -> u64 {
            self.0
        }
    }

    const REGISTERS_AS_KEPT_BEFORE_PROFILES: &str = "DROP INDEX sync_register_by_profile;
        ALTER TABLE sync_register DROP COLUMN profile;
        ALTER TABLE sync_local DROP COLUMN profile;";

    const REGISTER_COLUMNS: &str = "entity, id, field, class, hlc, node, seq, rank, value, ext";

    fn stored_registers(connection: &Connection, columns: &str) -> Vec<Vec<Value>> {
        let mut statement = connection
            .prepare(&format!("SELECT {columns} FROM sync_register ORDER BY seq"))
            .unwrap();
        let column_count = statement.column_count();
        statement
            .query_map([], |row| {
                (0..column_count)
                    .map(|index| row.get(index))
                    .collect::<rusqlite::Result<_>>()
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn registers_as_the_store_writes_them() -> String {
        let profile = ProfileId::default_profile().to_string().replace('-', "");
        format!(
            "ALTER TABLE sync_local ADD COLUMN profile BLOB NOT NULL DEFAULT x'{profile}';
            ALTER TABLE sync_register ADD COLUMN profile BLOB NOT NULL DEFAULT x'{profile}';
            CREATE UNIQUE INDEX sync_register_by_profile
                ON sync_register (profile, entity, id, field);"
        )
    }

    const SESSIONS_AS_THE_STORE_WRITES_THEM: &str =
        "ALTER TABLE reading_session ADD COLUMN first_page INTEGER;
        ALTER TABLE reading_session ADD COLUMN profile BLOB NOT NULL DEFAULT x'767c5c13abfd8f4a8c579d6a095c701d'";
    const SESSIONS_AS_SCHEMA_26_KEPT_THEM: &str =
        "ALTER TABLE reading_session DROP COLUMN first_page;
        ALTER TABLE reading_session DROP COLUMN profile";

    const SESSIONS_AS_THE_STORE_WRITES_THEM_AT_68: &str = "ALTER TABLE reading_session ADD COLUMN profile BLOB NOT NULL DEFAULT x'767c5c13abfd8f4a8c579d6a095c701d'";
    const SESSIONS_AS_SCHEMA_68_KEPT_THEM: &str = "ALTER TABLE reading_session DROP COLUMN profile";

    #[test]
    fn knows_when_each_series_kept_from_before_was_last_read() {
        let scratch = ScratchLibrary::new("last-read-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..26]).unwrap(),
            ClockAt(9_000),
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(&registers_as_the_store_writes_them())
            .unwrap();
        connection
            .execute_batch(SESSIONS_AS_THE_STORE_WRITES_THEM)
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        let place = SessionPlace {
            book: book(1),
            page: 0,
            page_count: 1,
            utc_offset_minutes: 0,
        };
        let written =
            store.write(move |writer| writer.record_reading(&place, Continuity::AfterBreak));
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        connection
            .execute_batch(REGISTERS_AS_KEPT_BEFORE_PROFILES)
            .unwrap();
        connection
            .execute_batch(SESSIONS_AS_SCHEMA_26_KEPT_THEM)
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let last_read_at_ms: i64 = connection
            .query_row("SELECT last_read_at_ms FROM series", [], |row| row.get(0))
            .unwrap();
        assert_eq!(last_read_at_ms, 9_000);
    }

    #[test]
    fn hides_the_series_of_a_folder_missing_before_series_were_hidden() {
        let scratch = ScratchLibrary::new("missing-folder-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..28]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO library_root
                    (kind, locator_kind, location, added_at_ms, unavailable_since_ms)
                 VALUES ('linked', 'path', x'2f6d65646961', 0, 1)",
                [],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                 VALUES (?1, 1, x'566f6c756d652030312e63627a', 1, 0)",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let stage: Option<i64> = connection
            .query_row("SELECT reading_stage FROM series", [], |row| row.get(0))
            .unwrap();
        assert_eq!(stage, None);
    }

    #[test]
    fn marks_the_series_shown_while_missing_before_they_were_marked() {
        let scratch = ScratchLibrary::new("shown-while-missing-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..87]).unwrap());
        let connection = connection::open_writer(&scratch.config).unwrap();
        for (folder, missing_since_ms, is_shown) in
            [(1, None, false), (2, Some(1), true), (3, Some(1), false)]
        {
            connection
                .execute(
                    "INSERT INTO library_root
                        (id, kind, locator_kind, location, added_at_ms, unavailable_since_ms,
                        shows_while_missing)
                     VALUES (?1, 'linked', 'path', ?2, 0, ?3, ?4)",
                    (folder, [folder], missing_since_ms, is_shown),
                )
                .unwrap();
        }
        for (series, folders) in [
            (1, vec![1]),
            (2, vec![2]),
            (3, vec![3]),
            (4, vec![1, 2]),
            (5, vec![2, 3]),
            (6, vec![]),
        ] {
            connection
                .execute(
                    "INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                     VALUES (?1, ?2, ?3, ?1, 'Sample Series', x'', 0)",
                    (series, [series; 16], SourceId::local().as_bytes()),
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                     VALUES (?1, ?2, 'Volume 01', x'', 0)",
                    (book(series.into()).as_bytes(), series),
                )
                .unwrap();
            for folder in folders {
                connection
                    .execute(
                        "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                         VALUES (?1, ?2, ?3, 1, 0)",
                        (book(series.into()).as_bytes(), folder, [series]),
                    )
                    .unwrap();
            }
        }

        connection
            .execute(
                "INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (7, ?1, ?2, 7, 'Sample Series', x'', 0)",
                ([7_u8; 16], SourceId::local().as_bytes()),
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let marked: Vec<u8> = connection
            .prepare("SELECT local_id FROM series WHERE is_shown_while_missing ORDER BY local_id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(marked, [2, 5]);
    }

    #[test]
    fn knows_when_each_series_kept_from_before_last_gained_a_book() {
        let scratch = ScratchLibrary::new("last-updated-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..31]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for (number, added_at_ms) in [(1, 7_000), (2, 9_000), (3, 8_000)] {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                     VALUES (?1, 1, 'Volume', x'', ?2)",
                    (book(number).as_bytes(), added_at_ms),
                )
                .unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let updated_at_ms: i64 = connection
            .query_row("SELECT updated_at_ms FROM series", [], |row| row.get(0))
            .unwrap();
        assert_eq!(updated_at_ms, 9_000);
    }

    #[test]
    fn counts_the_unread_books_of_each_series_kept_from_before_the_count_was_indexed() {
        let scratch = ScratchLibrary::new("unread-count-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..32]).unwrap(),
            StoppedClock,
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(&registers_as_the_store_writes_them())
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for number in 1..=3 {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                     VALUES (?1, 1, 'Volume', x'', 0)",
                    [book(number).as_bytes()],
                )
                .unwrap();
        }
        let written = store.write(|writer| writer.set_read(book(2), true));
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        connection
            .execute_batch(REGISTERS_AS_KEPT_BEFORE_PROFILES)
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let unread_count: i64 = connection
            .query_row("SELECT unread_count FROM series", [], |row| row.get(0))
            .unwrap();
        assert_eq!(unread_count, 2);
    }

    #[test]
    fn counts_the_pages_of_each_book_kept_from_before_from_the_page_sizes_it_stored() {
        let scratch = ScratchLibrary::new("page-count-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..33]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (kind, locator_kind, location, added_at_ms)
                 VALUES ('linked', 'path', x'2f6d65646961', 0);",
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for number in 1..=2 {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                     VALUES (?1, 1, ?2, x'', 0)",
                    (book(number).as_bytes(), format!("Volume {number:02}")),
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                     VALUES (?1, 1, ?2, 1, 0)",
                    (
                        book(number).as_bytes(),
                        format!("Volume {number:02}.cbz").into_bytes(),
                    ),
                )
                .unwrap();
        }
        connection
            .execute(
                "INSERT INTO book_pages (file_id, rev, manifest) VALUES (1, 1, zeroblob(24))",
                [],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let page_counts: Vec<Option<u32>> = connection
            .prepare("SELECT page_count FROM book ORDER BY title")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(page_counts, [Some(3), None]);
    }

    #[test]
    fn counts_the_pages_left_in_each_series_kept_from_before_they_were_counted() {
        let scratch = ScratchLibrary::new("pages-left-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..34]).unwrap(),
            StoppedClock,
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(&registers_as_the_store_writes_them())
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for (number, page_count) in [(1, 50), (2, 30)] {
            connection
                .execute(
                    "INSERT INTO book
                        (id, series_local_id, title, title_sort_key, added_at_ms, page_count)
                     VALUES (?1, 1, ?2, x'', 0, ?3)",
                    (
                        book(number).as_bytes(),
                        format!("Volume {number:02}"),
                        page_count,
                    ),
                )
                .unwrap();
        }
        let written = store.write(|writer| writer.set_position(book(1), 20));
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        connection
            .execute_batch(REGISTERS_AS_KEPT_BEFORE_PROFILES)
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let pages_left: (u32, u32) = connection
            .query_row(
                "SELECT pages_left, uncounted_books FROM series",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(pages_left, (60, 0));
    }

    #[test]
    fn starts_no_book_marked_unread_by_its_furthest_page_and_leaves_every_other_as_it_was() {
        const BEFORE: usize = 89;
        const PAGES: u32 = 50;
        const REACHED: u32 = 20;
        let scratch = ScratchLibrary::new("marked-unread-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE]).unwrap(),
            ClockAt(9_000),
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        let states = [
            (11, None, Some(false)),
            (12, Some(REACHED), Some(false)),
            (13, None, None),
            (14, Some(REACHED), Some(true)),
            (22, Some(REACHED), Some(false)),
        ];
        for (number, ..) in states {
            add_book_to_series(&connection, i64::from(number / 10), number);
            connection
                .execute(
                    "UPDATE book SET page_count = ?2 WHERE id = ?1",
                    (book(number).as_bytes(), PAGES),
                )
                .unwrap();
        }
        let written = store.write(move |writer| {
            for (number, on_page, is_read) in states {
                writer.raise_furthest(book(number), REACHED)?;
                if let Some(page) = on_page {
                    writer.set_position(book(number), page)?;
                }
                if let Some(is_read) = is_read {
                    writer.set_read(book(number), is_read)?;
                }
            }
            Ok(())
        });
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        let counts = || {
            rows(
                &connection,
                "SELECT read_count, started_count, pages_left FROM series ORDER BY local_id",
                [],
            )
        };
        let before = counts();

        drop(Database::open(&scratch.config).unwrap());

        let counted = |of_each: [[i64; 3]; 2]| of_each.map(|one| one.map(Value::Integer).to_vec());
        assert_eq!(before, counted([[1, 4, 90], [0, 1, 30]]));
        assert_eq!(counts(), counted([[1, 3, 110], [0, 1, 30]]));
    }

    #[test]
    fn moves_every_register_kept_before_profiles_into_the_default_profile_unchanged() {
        let scratch = ScratchLibrary::new("registers-by-profile-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..36]).unwrap(),
            ClockAt(9_000),
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(&registers_as_the_store_writes_them())
            .unwrap();
        let written = store.write(|writer| {
            writer.set_position(book(1), 4)?;
            writer.raise_furthest(book(1), 12)?;
            writer.set_read(book(2), true)
        });
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        connection
            .execute_batch(REGISTERS_AS_KEPT_BEFORE_PROFILES)
            .unwrap();
        let before = stored_registers(&connection, REGISTER_COLUMNS);

        drop(Database::open(&scratch.config).unwrap());

        let default_profile = ProfileId::default_profile().as_bytes().to_vec();
        let kept_in_the_default_profile: Vec<Vec<Value>> = before
            .into_iter()
            .map(|register| [vec![Value::Blob(default_profile.clone())], register].concat())
            .collect();
        assert_eq!(kept_in_the_default_profile.len(), 3);
        assert_eq!(
            stored_registers(&connection, &format!("profile, {REGISTER_COLUMNS}")),
            kept_in_the_default_profile
        );
    }

    #[test]
    fn moves_the_sessions_kept_before_profiles_into_the_default_profile_unchanged() {
        let scratch = ScratchLibrary::new("sessions-by-profile-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..68]).unwrap(),
            ClockAt(9_000),
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(SESSIONS_AS_THE_STORE_WRITES_THEM_AT_68)
            .unwrap();
        let place = SessionPlace {
            book: book(1),
            page: 0,
            page_count: 1,
            utc_offset_minutes: 0,
        };
        let written =
            store.write(move |writer| writer.record_reading(&place, Continuity::AfterBreak));
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);
        connection
            .execute_batch(SESSIONS_AS_SCHEMA_68_KEPT_THEM)
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let default_profile = ProfileId::default_profile().as_bytes().to_vec();
        let kept: (i64, Vec<u8>, i64) = connection
            .query_row(
                "SELECT count(*), profile, started_at_ms FROM reading_session",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(kept, (1, default_profile, 9_000));
    }

    #[test]
    fn counts_the_books_each_series_kept_from_before_holds_more_than_one_file_of() {
        let scratch = ScratchLibrary::new("duplicated-books-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..39]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (kind, locator_kind, location, added_at_ms)
                 VALUES ('linked', 'path', x'2f6d65646961', 0);
                 INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), zeroblob(16), 'sample series 01', 'Sample Series 01', x'', 0);",
            )
            .unwrap();
        for number in [1, 2] {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                     VALUES (?1, 1, 'Volume', x'', 0)",
                    [book(number).as_bytes()],
                )
                .unwrap();
        }
        for (number, location) in [(1, "a.cbz"), (1, "b.cbz"), (2, "c.cbz")] {
            connection
                .execute(
                    "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                     VALUES (?1, 1, ?2, 1, 0)",
                    (book(number).as_bytes(), location.as_bytes()),
                )
                .unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let duplicated_books: u32 = connection
            .query_row("SELECT duplicated_books FROM series", [], |row| row.get(0))
            .unwrap();
        assert_eq!(duplicated_books, 1);
    }

    #[test]
    fn keeps_every_book_kept_from_before_details_were_kept_with_none_read_yet() {
        let scratch = ScratchLibrary::new("book-details-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..40]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for number in 1..=2 {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                     VALUES (?1, 1, ?2, x'', 0)",
                    (book(number).as_bytes(), format!("Volume {number:02}")),
                )
                .unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let counted: (u32, u32) = connection
            .query_row(
                "SELECT (SELECT count(*) FROM book), (SELECT count(*) FROM book_details)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(counted, (2, 0));
    }

    #[test]
    fn reads_every_book_s_details_again_once_their_people_and_tags_are_kept() {
        let scratch = ScratchLibrary::new("book-people-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..41]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_details (book_id, summary) VALUES (?1, 'A sample summary.')",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let counted: (u32, u32) = connection
            .query_row(
                "SELECT (SELECT count(*) FROM book), (SELECT count(*) FROM book_details)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(counted, (1, 0));
    }

    #[test]
    fn names_the_language_and_rating_of_each_series_kept_from_before_from_its_books() {
        let scratch = ScratchLibrary::new("series-language-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..42]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_details (book_id, language, age_rating) VALUES (?1, 'ja', 'x_18')",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open_with(&scratch.config, &MIGRATIONS[..43]).unwrap());

        let named: (String, u32) = connection
            .query_row(
                "SELECT language, adult_rated_books FROM series",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(named, ("ja".to_owned(), 1));
    }

    #[test]
    fn keeps_the_order_key_of_each_book_kept_from_before_as_its_reading_order_key() {
        let scratch = ScratchLibrary::new("reading-order-key-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..44]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, title_sort_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'0102', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let key: Vec<u8> = connection
            .query_row("SELECT reading_order_key FROM book", [], |row| row.get(0))
            .unwrap();
        assert_eq!(key, [1, 2]);
    }

    #[test]
    fn leaves_each_book_kept_from_before_unplaced_until_it_is_read_again() {
        let scratch = ScratchLibrary::new("book-numbers-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..45]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'0102', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let placed: Vec<Value> = connection
            .query_row(
                "SELECT kind, first_number, last_number, number_source, volume_number,
                    volume_source
                FROM book",
                [],
                |row| (0..6).map(|column| row.get(column)).collect(),
            )
            .unwrap();
        assert_eq!(placed, vec![Value::Null; 6]);
    }

    #[test]
    fn accepts_each_book_whose_kind_numbers_and_sources_agree() {
        let library = PlacedBooks::open("book-numbers-agree");
        let agreeing = [
            "NULL, NULL, NULL, NULL, NULL, NULL",
            "'volume', 1000, 3000, 'file_name', NULL, NULL",
            "'chapter', 12500, 12500, 'file_name', 3000, 'folder_name'",
            "'chapter', NULL, NULL, NULL, 3000, 'folder_name'",
            "'chapter', NULL, NULL, NULL, NULL, NULL",
            "'special', 0, 0, 'files', NULL, NULL",
            "'special', NULL, NULL, NULL, NULL, NULL",
        ];

        let refused: Vec<&str> = (1..)
            .zip(agreeing)
            .filter(|&(number, values)| library.place(number, values).is_err())
            .map(|(_, values)| values)
            .collect();

        assert_eq!(refused, Vec::<&str>::new());
    }

    #[test]
    fn refuses_each_book_whose_kind_numbers_and_sources_disagree() {
        let library = PlacedBooks::open("book-numbers-disagree");
        let disagreeing = [
            "'omnibus', NULL, NULL, NULL, NULL, NULL",
            "'volume', NULL, NULL, NULL, NULL, NULL",
            "NULL, 1000, 1000, 'file_name', NULL, NULL",
            "'chapter', -1000, -1000, 'file_name', NULL, NULL",
            "'chapter', 1000, NULL, 'file_name', NULL, NULL",
            "'chapter', NULL, 1000, 'file_name', NULL, NULL",
            "'chapter', 2000, 1000, 'file_name', NULL, NULL",
            "'chapter', 1000, 1000, NULL, NULL, NULL",
            "'chapter', NULL, NULL, 'file_name', NULL, NULL",
            "'chapter', 1000, 1000, 'guessed', NULL, NULL",
            "'chapter', NULL, NULL, NULL, -1000, 'folder_name'",
            "'chapter', NULL, NULL, NULL, 1000, NULL",
            "'chapter', NULL, NULL, NULL, NULL, 'folder_name'",
            "'chapter', NULL, NULL, NULL, 1000, 'guessed'",
            "'volume', 1000, 1000, 'file_name', 1000, 'folder_name'",
            "'special', NULL, NULL, NULL, 1000, 'folder_name'",
        ];

        let accepted: Vec<&str> = (1..)
            .zip(disagreeing)
            .filter(|&(number, values)| !library.refuses_by_check(number, values))
            .map(|(_, values)| values)
            .collect();

        assert_eq!(accepted, Vec::<&str>::new());
    }

    #[test]
    fn keeps_the_view_stored_before_series_could_be_grouped_by_creator() {
        let scratch = ScratchLibrary::new("library-view-creator-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..46]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_view (
                    id, display, phone_covers_per_row, tablet_covers_per_row,
                    desktop_covers_per_row, shows_item_counts, shows_unread_count,
                    shows_downloaded, shows_language, shows_reading_progress,
                    shows_continue_button, shows_continue_row, fits_covers_to_width,
                    shows_category_tabs, group_by
                 )
                 VALUES (1, 'list', 4, 7, 10, 1, 1, 0, 1, 0, 1, 1, 0, 0, 'folder');",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let view = library_view(&connection).unwrap().unwrap();
        assert_eq!(
            view,
            StoredLibraryView {
                display: LibraryDisplay::List,
                group_by: LibraryGrouping::Folder,
                shows_category_tabs: false,
                phone_covers_per_row: 4,
                tablet_covers_per_row: 7,
                desktop_covers_per_row: 10,
                fits_covers_to_width: false,
                stacks_series_covers: true,
                shows_item_counts: true,
                shows_continue_row: true,
                on_covers: OnCovers {
                    shows_unread_count: true,
                    shows_volume_and_chapter_counts: false,
                    shows_downloaded: false,
                    shows_language: true,
                    shows_reading_progress: false,
                    shows_continue_button: true,
                },
            }
        );
    }

    #[test]
    fn reads_again_every_book_whose_details_name_people_and_tags_whatever_schema_it_left() {
        let left_at = [48, 49, 50];

        let upgraded: Vec<(usize, i64)> = left_at
            .iter()
            .map(|&version| (version, people_and_tags_after_upgrading_from(version)))
            .collect();

        assert_eq!(upgraded, [(48, 0), (49, 0), (50, 0)]);
    }

    fn people_and_tags_after_upgrading_from(version: usize) -> i64 {
        let scratch = ScratchLibrary::new(&format!("people-and-tags-upgrade-{version}"));
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..version]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        for statement in [
            "INSERT INTO book_details (book_id) VALUES (?1)",
            "INSERT INTO book_person (book_id, role, name) VALUES (?1, 'writer', 'Sample Author')",
            "INSERT INTO book_tag (book_id, kind, name) VALUES (?1, 'genre', 'Mystery')",
        ] {
            connection.execute(statement, [book(1).as_bytes()]).unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        connection
            .query_row(
                "SELECT (SELECT count(*) FROM book_person) + (SELECT count(*) FROM book_tag)",
                [],
                |row| row.get(0),
            )
            .unwrap()
    }

    #[test]
    fn keeps_the_view_stored_before_series_covers_could_stack_and_stacks_them() {
        let scratch = ScratchLibrary::new("library-view-stacks-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..51]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_view (
                    id, display, phone_covers_per_row, tablet_covers_per_row,
                    desktop_covers_per_row, shows_item_counts, shows_unread_count,
                    shows_downloaded, shows_language, shows_reading_progress,
                    shows_continue_button, shows_continue_row, fits_covers_to_width,
                    shows_category_tabs, group_by
                 )
                 VALUES (1, 'compact', 5, 8, 12, 0, 0, 1, 0, 1, 0, 0, 1, 1, 'creator');",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let view = library_view(&connection).unwrap().unwrap();
        assert_eq!(
            view,
            StoredLibraryView {
                display: LibraryDisplay::Compact,
                group_by: LibraryGrouping::Creator,
                shows_category_tabs: true,
                phone_covers_per_row: 5,
                tablet_covers_per_row: 8,
                desktop_covers_per_row: 12,
                fits_covers_to_width: true,
                stacks_series_covers: true,
                shows_item_counts: false,
                shows_continue_row: false,
                on_covers: OnCovers {
                    shows_unread_count: false,
                    shows_volume_and_chapter_counts: false,
                    shows_downloaded: true,
                    shows_language: false,
                    shows_reading_progress: true,
                    shows_continue_button: false,
                },
            }
        );
    }

    #[test]
    fn keeps_the_view_stored_before_covers_could_show_volume_and_chapter_counts_and_hides_them() {
        let scratch = ScratchLibrary::new("library-view-cover-counts-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..72]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_view (
                    id, display, phone_covers_per_row, tablet_covers_per_row,
                    desktop_covers_per_row, shows_item_counts, shows_unread_count,
                    shows_downloaded, shows_language, shows_reading_progress,
                    shows_continue_button, shows_continue_row, fits_covers_to_width,
                    shows_category_tabs, group_by, stacks_series_covers
                 )
                 VALUES (1, 'grid', 3, 5, 6, 1, 1, 1, 0, 1, 0, 0, 1, 1, 'none', 0);",
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let view = library_view(&connection).unwrap().unwrap();
        assert_eq!(
            view,
            StoredLibraryView {
                display: LibraryDisplay::Grid,
                group_by: LibraryGrouping::None,
                shows_category_tabs: true,
                phone_covers_per_row: 3,
                tablet_covers_per_row: 5,
                desktop_covers_per_row: 6,
                fits_covers_to_width: true,
                stacks_series_covers: false,
                shows_item_counts: true,
                shows_continue_row: false,
                on_covers: OnCovers {
                    shows_unread_count: true,
                    shows_volume_and_chapter_counts: false,
                    shows_downloaded: true,
                    shows_language: false,
                    shows_reading_progress: true,
                    shows_continue_button: false,
                },
            }
        );
    }

    #[test]
    fn reads_every_book_again_to_file_it_by_its_folder_and_leaves_old_series_unnamed() {
        let scratch = ScratchLibrary::new("series-folder-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..48]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_details (book_id, summary) VALUES (?1, 'A sample summary.')",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let kept: Vec<Value> = connection
            .query_row(
                "SELECT (SELECT count(*) FROM book), (SELECT count(*) FROM book_details),
                    year, year_source, title_source
                FROM series",
                [],
                |row| (0..5).map(|column| row.get(column)).collect(),
            )
            .unwrap();
        assert_eq!(
            kept,
            [
                Value::Integer(1),
                Value::Integer(0),
                Value::Null,
                Value::Null,
                Value::Null
            ]
        );
    }

    #[test]
    fn reads_every_book_again_to_join_the_folders_whose_books_name_one_series() {
        let scratch = ScratchLibrary::new("series-folder-join-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..49]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_details (book_id, series) VALUES (?1, 'Sample Series 07')",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let kept: (i64, i64, i64) = connection
            .query_row(
                "SELECT (SELECT count(*) FROM book), (SELECT count(*) FROM book_details),
                    (SELECT count(*) FROM series_folder)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(kept, (1, 0, 0));
    }

    #[test]
    fn reads_every_book_again_to_name_its_series_in_the_language_tagged_in_its_name() {
        let scratch = ScratchLibrary::new("series-tagged-language-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..50]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_details (book_id, language) VALUES (?1, 'ja')",
                [book(1).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let kept: Vec<Value> = connection
            .query_row(
                "SELECT (SELECT count(*) FROM book_details),
                    (SELECT name_language FROM book), language, language_source
                FROM series",
                [],
                |row| (0..4).map(|column| row.get(column)).collect(),
            )
            .unwrap();
        assert_eq!(
            kept,
            [Value::Integer(0), Value::Null, Value::Null, Value::Null]
        );
    }

    #[test]
    fn rekeys_every_title_once_writer_names_gain_keys() {
        let scratch = ScratchLibrary::new("writer-keys-stamp-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..47]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "UPDATE title_key_stamp SET stamp = ?1",
                [TitleStamp::of(&Language::ROOT).as_bytes()],
            )
            .unwrap();

        drop(Database::open_with(&scratch.config, &MIGRATIONS[..48]).unwrap());

        assert_ne!(
            stored_stamp(&connection).unwrap(),
            TitleStamp::of(&Language::ROOT)
        );
    }

    #[test]
    fn lists_the_writers_kept_with_names_not_keyed_yet_in_title_order() {
        let scratch = ScratchLibrary::new("writer-keys-upgrade");
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_details (book_id) VALUES (?1)",
                [book(1).as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book_person (book_id, role, name)
                 VALUES (?1, 'writer', 'Sample Author 10'), (?1, 'writer', 'Sample Author 9')",
                [book(1).as_bytes()],
            )
            .unwrap();

        connection
            .execute("UPDATE title_key_stamp SET stamp = zeroblob(16)", [])
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        let request = PageRequest {
            after: None,
            size: PageSize::try_from(10).unwrap(),
        };
        let listed: Vec<String> = writers(
            &connection,
            &request,
            crate::adult_content::AdultHiding::default(),
        )
        .unwrap()
        .items
        .into_iter()
        .map(|writer| writer.name)
        .collect();
        assert_eq!(listed, ["Sample Author 9", "Sample Author 10"]);
    }

    #[test]
    fn keys_the_folder_groups_kept_from_before_in_title_order() {
        let scratch = ScratchLibrary::new("folder-group-keys-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..52]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms)
                 VALUES (7, 'linked', 'path', x'2f6d65646961', 0);",
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        let mut add_folder = connection
            .prepare(
                "INSERT INTO series_folder (root_id, location, series_local_id, group_location)
                 VALUES (7, ?1, 1, ?2)",
            )
            .unwrap();
        for (series_folder, group) in [
            ("Author B/Sample Series 02", "Author B"),
            ("Sample Series 01", ""),
            ("author a/Sample Series 03", "author a"),
        ] {
            add_folder
                .execute((
                    native_path::to_bytes(Path::new(series_folder)),
                    native_path::to_bytes(Path::new(group)),
                ))
                .unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let groups: Vec<PathBuf> = connection
            .prepare("SELECT group_location FROM series_folder ORDER BY group_key, group_location")
            .unwrap()
            .query_map([], |row| native_path::stored_native_path(row, 0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(groups, ["", "author a", "Author B"].map(PathBuf::from));
    }

    #[test]
    fn reads_every_book_again_to_learn_which_are_manga() {
        let scratch = ScratchLibrary::new("manga-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..56]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'01', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        for statement in [
            "INSERT INTO book_details (book_id) VALUES (?1)",
            "INSERT INTO book_person (book_id, role, name) VALUES (?1, 'writer', 'Sample Author')",
            "INSERT INTO book_tag (book_id, kind, name) VALUES (?1, 'genre', 'Mystery')",
        ] {
            connection.execute(statement, [book(1).as_bytes()]).unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let kept: i64 = connection
            .query_row(
                "SELECT (SELECT count(*) FROM book_details) + (SELECT count(*) FROM book_person)
                    + (SELECT count(*) FROM book_tag) + (SELECT count(*) FROM series_tag)",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(kept, 0);
    }

    #[test]
    fn makes_the_people_and_tags_kept_from_before_they_were_searchable_searchable() {
        let scratch = ScratchLibrary::new("search-names-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..59]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 1, 'Volume 01', x'01', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        for statement in [
            "INSERT INTO book_details (book_id) VALUES (?1)",
            "INSERT INTO book_person (book_id, role, name) VALUES (?1, 'writer', 'Aiko Tanaka')",
            "INSERT INTO book_tag (book_id, kind, name) VALUES (?1, 'tag', 'slow burn')",
        ] {
            connection.execute(statement, [book(1).as_bytes()]).unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let found: Vec<(String, String)> = connection
            .prepare(
                "SELECT search_name.kind, search_name.name FROM search_name_fts
                JOIN search_name ON search_name.id = search_name_fts.rowid
                WHERE search_name_fts MATCH '\"tanaka\" OR \"slow\"' ORDER BY search_name.kind",
            )
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            found,
            [
                ("person".to_owned(), "Aiko Tanaka".to_owned()),
                ("tag".to_owned(), "slow burn".to_owned())
            ]
        );
    }

    #[test]
    fn makes_the_titles_of_the_books_kept_from_before_they_were_searchable_searchable() {
        let scratch = ScratchLibrary::new("book-titles-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..67]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for (number, title, comic_info_title) in [
            (1, "Volume 01", Some("The Lantern Keeper")),
            (2, "Chapter 12", Some("   ")),
            (3, "Special", None),
        ] {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                     VALUES (?1, 1, ?2, x'01', 0)",
                    (book(number).as_bytes(), title),
                )
                .unwrap();
            if let Some(comic_info_title) = comic_info_title {
                connection
                    .execute(
                        "INSERT INTO book_details (book_id, title) VALUES (?1, ?2)",
                        (book(number).as_bytes(), comic_info_title),
                    )
                    .unwrap();
            }
        }

        drop(Database::open(&scratch.config).unwrap());

        let titles_where = |condition: &str| -> Vec<(String, String)> {
            connection
                .prepare(&format!(
                    "SELECT kind, title FROM book_title_search WHERE {condition} ORDER BY title"
                ))
                .unwrap()
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        let indexed = |kind: &str, title: &str| (kind.to_owned(), title.to_owned());
        assert_eq!(
            titles_where("TRUE"),
            [
                indexed("file_name", "Chapter 12"),
                indexed("file_name", "Special"),
                indexed("comic_info", "The Lantern Keeper"),
                indexed("file_name", "Volume 01"),
            ]
        );
        assert_eq!(
            titles_where(
                "id IN (SELECT rowid FROM book_title_fts WHERE book_title_fts MATCH '\"lantern\" OR \"chapter\"')"
            ),
            [
                indexed("file_name", "Chapter 12"),
                indexed("comic_info", "The Lantern Keeper"),
            ]
        );
    }

    const BEFORE_SERIES_BY_CHAPTER_TITLE: usize = 86;
    const LARGEST_SERIES_NUMBER: i64 = 0x7fff_ffff;
    const LARGEST_TITLE_NUMBER: i64 = 0xffff_ffff;

    fn add_book_to_series(connection: &Connection, series: i64, number: u32) {
        connection
            .execute(
                "INSERT OR IGNORE INTO series
                    (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (?1, CAST(printf('%016d', ?1) AS BLOB), ?2, ?1, 'Series ' || ?1, x'', 0)",
                (series, SourceId::local().as_bytes()),
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, ?2, 'Harbour File', x'01', 0)",
                (book(number).as_bytes(), series),
            )
            .unwrap();
    }

    fn series_found_by_chapter_title(connection: &Connection, word: &str) -> Vec<i64> {
        connection
            .prepare(
                "SELECT rowid >> 32 FROM series_chapter_title_fts
                 WHERE series_chapter_title_fts MATCH ?1 ORDER BY rowid",
            )
            .unwrap()
            .query_map([word], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn finds_series_by_the_chapter_titles_kept_from_before_they_could_be() {
        let scratch = ScratchLibrary::new("series-chapter-titles-upgrade");
        drop(
            Database::open_with(
                &scratch.config,
                &MIGRATIONS[..BEFORE_SERIES_BY_CHAPTER_TITLE],
            )
            .unwrap(),
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        for (series, number, title) in [
            (7, 1, "Harbour Gate at Night"),
            (7, 2, "Chapter 12"),
            (9, 3, " The Harbour Master "),
            (11, 4, "Chapter 12: Salt and Lantern"),
            (13, 5, "Harbour_File"),
        ] {
            add_book_to_series(&connection, series, number);
            connection
                .execute(
                    "INSERT INTO book_details (book_id, title) VALUES (?1, ?2)",
                    (book(number).as_bytes(), title),
                )
                .unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        assert_eq!(
            series_found_by_chapter_title(&connection, "harbour"),
            [7, 9]
        );
        assert_eq!(series_found_by_chapter_title(&connection, "lantern"), [11]);
        assert_eq!(
            series_found_by_chapter_title(&connection, "chapter"),
            Vec::<i64>::new()
        );
        let lines: Vec<String> = connection
            .prepare("SELECT lines FROM series_chapter_title_lines ORDER BY place")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        let words: Vec<_> = lines
            .iter()
            .map(|lines| lines.trim().split_once('\t').unwrap().1)
            .collect();
        assert_eq!(
            words,
            [
                "harbour gate at night",
                "the harbour master",
                "salt and lantern"
            ]
        );
    }

    #[test]
    fn leaves_out_the_chapter_titles_whose_numbers_outgrow_a_row_number() {
        let add_each = |connection: &Connection| {
            let books = [
                (1, LARGEST_SERIES_NUMBER, 1_001),
                (2, LARGEST_SERIES_NUMBER + 1, 1_002),
                (3, 3, LARGEST_TITLE_NUMBER),
                (4, 4, LARGEST_TITLE_NUMBER + 1),
            ];
            for (number, series, _) in books {
                add_book_to_series(connection, series, number);
            }
            for (number, _, title_id) in books {
                connection
                    .execute(
                        "INSERT INTO book_title_search (id, book_id, kind, title)
                         VALUES (?1, ?2, 'comic_info', 'Harbour Gate at Night')",
                        (title_id, book(number).as_bytes()),
                    )
                    .unwrap();
            }
        };
        let upgraded = ScratchLibrary::new("series-chapter-titles-edges-upgraded");
        drop(
            Database::open_with(
                &upgraded.config,
                &MIGRATIONS[..BEFORE_SERIES_BY_CHAPTER_TITLE],
            )
            .unwrap(),
        );
        add_each(&Connection::open(&upgraded.config.path).unwrap());
        drop(Database::open(&upgraded.config).unwrap());
        let written = ScratchLibrary::new("series-chapter-titles-edges-written");
        drop(Database::open(&written.config).unwrap());
        let writer = connection::open_writer(&written.config).unwrap();

        add_each(&writer);

        for library in [&upgraded, &written] {
            let connection = Connection::open(&library.config.path).unwrap();
            assert_eq!(
                series_found_by_chapter_title(&connection, "harbour"),
                [3, LARGEST_SERIES_NUMBER]
            );
        }
    }

    #[test]
    fn finds_a_chapter_title_once_its_book_leaves_a_series_whose_number_outgrows_a_row_number() {
        let scratch = ScratchLibrary::new("series-chapter-titles-edge-left");
        drop(Database::open(&scratch.config).unwrap());
        let connection = connection::open_writer(&scratch.config).unwrap();
        add_book_to_series(&connection, LARGEST_SERIES_NUMBER + 1, 1);
        add_book_to_series(&connection, 7, 2);
        connection
            .execute(
                "INSERT INTO book_details (book_id, title) VALUES (?1, 'Harbour Gate at Night')",
                [book(1).as_bytes()],
            )
            .unwrap();
        let move_to = |series: i64| {
            connection
                .execute(
                    "UPDATE book SET series_local_id = ?2 WHERE id = ?1",
                    (book(1).as_bytes(), series),
                )
                .unwrap();
            series_found_by_chapter_title(&connection, "harbour")
        };

        let found = [7, LARGEST_SERIES_NUMBER + 1, 7].map(move_to);

        assert_eq!(found, [vec![7], vec![], vec![7]]);
    }

    #[test]
    fn reads_again_the_books_whose_comic_info_volume_is_a_year() {
        let scratch = ScratchLibrary::new("volume-year-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..69]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for (number, volume) in [(1, Some(2011)), (2, Some(3)), (3, None)] {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                     VALUES (?1, 1, 'Volume', ?2, 0)",
                    (book(number).as_bytes(), [u8::try_from(number).unwrap()]),
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO book_details (book_id, volume) VALUES (?1, ?2)",
                    (book(number).as_bytes(), volume),
                )
                .unwrap();
            for statement in [
                "INSERT INTO book_person (book_id, role, name) VALUES (?1, 'writer', 'Aiko Tanaka')",
                "INSERT INTO book_tag (book_id, kind, name) VALUES (?1, 'tag', 'storms')",
            ] {
                connection
                    .execute(statement, [book(number).as_bytes()])
                    .unwrap();
            }
        }

        drop(Database::open(&scratch.config).unwrap());

        let kept: Vec<Option<i64>> = connection
            .prepare(
                "SELECT book_details.volume FROM book_details
                JOIN book ON book.id = book_details.book_id ORDER BY book.reading_order_key",
            )
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(kept, [Some(3), None]);
        let count =
            |query: &str| -> i64 { connection.query_row(query, [], |row| row.get(0)).unwrap() };
        assert_eq!(count("SELECT count(*) FROM book_person"), 2);
        assert_eq!(count("SELECT count(*) FROM book_tag"), 2);
        assert_eq!(
            count("SELECT book_count FROM series_tag WHERE name = 'storms'"),
            2
        );
        assert_eq!(
            count("SELECT book_count FROM series_person WHERE name = 'Aiko Tanaka'"),
            2
        );
    }

    #[test]
    fn counts_the_books_carrying_each_tag_in_each_series_kept_from_before_they_were_counted() {
        let scratch = ScratchLibrary::new("series-tags-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..55]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for number in 1..=3 {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                     VALUES (?1, 1, 'Volume', ?2, 0)",
                    (book(number).as_bytes(), [u8::try_from(number).unwrap()]),
                )
                .unwrap();
            connection
                .execute(
                    "INSERT INTO book_details (book_id) VALUES (?1)",
                    [book(number).as_bytes()],
                )
                .unwrap();
        }
        for (number, kind, name) in [
            (1, "tag", "storms"),
            (1, "genre", "storms"),
            (2, "tag", "storms"),
            (3, "genre", "harbour"),
        ] {
            connection
                .execute(
                    "INSERT INTO book_tag (book_id, kind, name) VALUES (?1, ?2, ?3)",
                    (book(number).as_bytes(), kind, name),
                )
                .unwrap();
        }

        drop(Database::open_with(&scratch.config, &MIGRATIONS[..56]).unwrap());

        let counted: Vec<(String, i64)> = connection
            .prepare("SELECT name, book_count FROM series_tag ORDER BY name")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            counted,
            [("harbour".to_owned(), 1), ("storms".to_owned(), 2)]
        );
    }

    #[test]
    fn counts_the_volumes_and_chapters_of_each_series_kept_from_before_they_were_counted() {
        let scratch = ScratchLibrary::new("series-kinds-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..71]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for (number, kind) in [
            (1, Some("volume")),
            (2, Some("volume")),
            (3, Some("chapter")),
            (4, Some("special")),
            (5, None),
        ] {
            connection
                .execute(
                    "INSERT INTO book (
                        id, series_local_id, title, reading_order_key, added_at_ms,
                        kind, first_number, last_number, number_source
                    )
                     VALUES (?1, 1, 'Book', ?2, 0, ?3, ?4, ?4, ?5)",
                    (
                        book(number).as_bytes(),
                        [u8::try_from(number).unwrap()],
                        kind,
                        kind.map(|_| number),
                        kind.map(|_| "file_name"),
                    ),
                )
                .unwrap();
        }

        drop(Database::open_with(&scratch.config, &MIGRATIONS[..72]).unwrap());

        let counted: (i64, i64) = connection
            .query_row(
                "SELECT volume_books, chapter_books FROM series",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(counted, (2, 1));
    }

    #[test]
    fn counts_the_volumes_of_each_series_kept_from_before_they_were_counted_by_number() {
        let scratch = ScratchLibrary::new("volume-count-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..74]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        for (local_id, name) in [(1, "sample series 01"), (2, "sample series 02")] {
            connection
                .execute(
                    "INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                     VALUES (?1, ?2, ?3, ?4, ?4, x'', 0)",
                    (
                        local_id,
                        [u8::try_from(local_id).unwrap(); 16],
                        SourceId::local().as_bytes(),
                        name,
                    ),
                )
                .unwrap();
        }
        for (number, series, kind, first, last, volume) in [
            (1, 1, "volume", 1000, 3000, None),
            (2, 1, "volume", 4000, 4000, None),
            (3, 1, "volume", 6000, 6000, None),
            (4, 1, "chapter", 9000, 9000, Some(6000)),
            (5, 1, "chapter", 10_000, 10_000, None),
            (6, 2, "chapter", 1000, 1000, None),
        ] {
            connection
                .execute(
                    "INSERT INTO book (
                        id, series_local_id, title, reading_order_key, added_at_ms,
                        kind, first_number, last_number, number_source, volume_number, volume_source
                    )
                     VALUES (?1, ?2, 'Book', ?3, 0, ?4, ?5, ?6, 'file_name', ?7, ?8)",
                    (
                        book(number).as_bytes(),
                        series,
                        [u8::try_from(number).unwrap()],
                        kind,
                        first,
                        last,
                        volume,
                        volume.map(|_| "folder_name"),
                    ),
                )
                .unwrap();
        }

        drop(Database::open(&scratch.config).unwrap());

        let counted: Vec<(i64, i64)> = connection
            .prepare("SELECT volume_count, chapter_books FROM series ORDER BY local_id")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        let pending: i64 = connection
            .query_row("SELECT count(*) FROM series_volumes_pending", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!((counted, pending), (vec![(5, 1), (0, 1)], 0));
    }

    #[test]
    fn refuses_a_negative_volume_count_under_the_renamed_column() {
        let scratch = ScratchLibrary::new("volume-count-check");
        drop(Database::open(&scratch.config).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();

        let refused = connection.execute("UPDATE series SET volume_count = -1", []);

        assert!(refused.is_err_and(|error| error.to_string().contains("CHECK constraint failed")));
    }

    #[test]
    fn marks_each_book_read_before_unread_books_were_indexed_as_read() {
        let scratch = ScratchLibrary::new("unread-books-upgrade");
        let store = Store::new(
            Database::open_with(&scratch.config, &MIGRATIONS[..53]).unwrap(),
            StoppedClock,
        );
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute(
                "INSERT INTO series (id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (zeroblob(16), ?1, 'sample series 01', 'Sample Series 01', x'', 0)",
                [SourceId::local().as_bytes()],
            )
            .unwrap();
        for number in 1..=3 {
            connection
                .execute(
                    "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                     VALUES (?1, 1, 'Volume', ?2, 0)",
                    (book(number).as_bytes(), [u8::try_from(number).unwrap()]),
                )
                .unwrap();
        }
        let written = store.write(|writer| {
            writer.set_read(book(2), true)?;
            writer.set_read(book(3), false)
        });
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
        drop(store);

        drop(Database::open(&scratch.config).unwrap());

        let marked: Vec<i64> = connection
            .prepare("SELECT is_marked_read FROM book ORDER BY reading_order_key")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(marked, [0, 1, 0]);
    }

    #[test]
    fn moves_a_book_s_pages_left_onto_its_series_through_their_keys() {
        let scratch = ScratchLibrary::new("pages-left-of-book-plan");

        let plan = scratch.query_plan(PAGES_LEFT_OF_BOOK_ADDED);

        assert_eq!(
            plan,
            [
                "SEARCH book USING PRIMARY KEY (id=?)",
                "SEARCH series USING INTEGER PRIMARY KEY (rowid=?)",
                "SEARCH book_state USING PRIMARY KEY (book_id=?) LEFT-JOIN",
            ]
        );
    }

    #[test]
    fn counts_the_files_of_a_book_from_an_index_when_one_comes_or_goes() {
        let scratch = ScratchLibrary::new("files-of-book-plan");

        let plan = scratch.query_plan(FILES_OF_BOOK);

        assert_eq!(
            plan,
            ["SEARCH book_file USING COVERING INDEX book_file_by_book (book_id=?)"]
        );
    }

    #[test]
    fn finds_the_book_a_series_gained_last_from_an_index_when_one_leaves_it() {
        let scratch = ScratchLibrary::new("book-gained-last-plan");

        let plan = scratch.query_plan(BOOK_GAINED_LAST);

        assert_eq!(
            plan,
            ["SEARCH book USING COVERING INDEX book_by_series_and_added (series_local_id=?)"]
        );
    }

    #[test]
    fn keeps_every_book_and_file_kept_from_before_page_digests_with_none_recorded() {
        const BEFORE_PAGE_DIGESTS: usize = 83;
        type StoredDigests = (Option<Vec<u8>>, Option<Vec<u8>>, Option<i64>, bool);
        let scratch = ScratchLibrary::new("page-digests-upgrade");
        drop(Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE_PAGE_DIGESTS]).unwrap());
        let connection = Connection::open(&scratch.config.path).unwrap();
        connection
            .execute_batch(
                "INSERT INTO library_root (id, kind, locator_kind, location, added_at_ms)
                 VALUES (7, 'linked', 'path', x'2f6d65646961', 0);
                 INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (12, zeroblob(16), zeroblob(16), 'sample series 01', 'Sample Series 01', x'', 0);",
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 12, 'Volume 01', x'', 0)",
                [book(1).as_bytes()],
            )
            .unwrap();
        for location in ["a.cbz", "b.cbz"] {
            connection
                .execute(
                    "INSERT INTO book_file (book_id, root_id, location, size_bytes, modified_at_ms)
                     VALUES (?1, 7, ?2, 1, 0)",
                    (book(1).as_bytes(), location.as_bytes()),
                )
                .unwrap();
        }
        let files_before = files_and_books(&connection);

        drop(Database::open(&scratch.config).unwrap());

        assert_eq!(files_and_books(&connection), files_before);
        let digests: Vec<StoredDigests> = connection
            .prepare(
                "SELECT book.pages_digest, book_file.pages_digest, book_file.pages_digest_rev,
                     book_file.pages_unsettled
                 FROM book JOIN book_file ON book_file.book_id = book.id ORDER BY book_file.id",
            )
            .unwrap()
            .query_map([], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            digests,
            [(None, None, None, false), (None, None, None, false)]
        );
    }

    #[tokio::test]
    async fn remembers_every_book_held_before_and_after_the_upgrade_once_it_is_gone() {
        const BEFORE_BOOKS_WERE_REMEMBERED: usize = 85;
        let scratch = ScratchLibrary::new("books-ever-held-upgrade");
        let earlier =
            Database::open_with(&scratch.config, &MIGRATIONS[..BEFORE_BOOKS_WERE_REMEMBERED])
                .unwrap();
        earlier
            .write(|transaction| {
                let mut writer = Writer::begin(transaction, 0)?;
                writer.set_removed(book(3), true)?;
                writer.set_position(book(4), 1)?;
                writer.set_bookmark(book(5), 1, true)?;
                writer.finish()?;
                Ok(())
            })
            .await
            .unwrap();
        drop(earlier);
        let connection = Connection::open(&scratch.config.path).unwrap();
        add_sql_functions(&connection).unwrap();
        connection
            .execute_batch(
                "INSERT INTO series (local_id, id, source_id, natural_key, title, title_key, added_at_ms)
                 VALUES (12, zeroblob(16), zeroblob(16), 'sample series 01', 'Sample Series 01', x'', 0);",
            )
            .unwrap();
        add_book_row(&connection, book(1));
        connection
            .execute(
                "INSERT INTO kept_book_pages (book_id, content_fp, pages_digest)
                 VALUES (?1, zeroblob(32), zeroblob(32))",
                [book(2).as_bytes()],
            )
            .unwrap();

        drop(Database::open(&scratch.config).unwrap());

        assert_eq!(
            books_ever_held(&connection),
            (1..=5).map(book).collect::<BTreeSet<_>>()
        );
        add_book_row(&connection, book(6));
        connection.execute("DELETE FROM book", []).unwrap();
        add_book_row(&connection, book(6));
        assert_eq!(
            books_ever_held(&connection),
            (1..=6).map(book).collect::<BTreeSet<_>>()
        );
    }

    fn add_book_row(connection: &Connection, book: BookId) {
        connection
            .execute(
                "INSERT INTO book (id, series_local_id, title, reading_order_key, added_at_ms)
                 VALUES (?1, 12, 'Volume 01', x'', 0)",
                [book.as_bytes()],
            )
            .unwrap();
    }

    fn books_ever_held(connection: &Connection) -> BTreeSet<BookId> {
        connection
            .prepare("SELECT book_id FROM book_ever_held")
            .unwrap()
            .query_map([], |row| row.get::<_, Vec<u8>>(0))
            .unwrap()
            .map(|id| BookId::try_from(id.unwrap().as_slice()).unwrap())
            .collect()
    }

    fn files_and_books(connection: &Connection) -> Vec<(Vec<u8>, Vec<u8>, i64)> {
        connection
            .prepare(
                "SELECT book.id, book_file.location, book_file.rev
                 FROM book JOIN book_file ON book_file.book_id = book.id ORDER BY book_file.id",
            )
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn schema_of(path: &Path) -> Schema {
        let connection = Connection::open(path).unwrap();
        let pragma = |name| connection.pragma_query_value(None, name, |row| row.get(0));
        let mut statement = connection
            .prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name")
            .unwrap();
        let objects = statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        (
            pragma("user_version").unwrap(),
            pragma("application_id").unwrap(),
            objects,
        )
    }
}
