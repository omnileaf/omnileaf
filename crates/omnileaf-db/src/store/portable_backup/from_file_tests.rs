use super::{
    BackupSnapshot, PortableBackup, export_backup_from_file,
    format_tests::{making, restored, store_on},
    sample::{invented_library, seed_catalogue},
};
use crate::{Database, Error, migration::MIGRATIONS, scratch::ScratchLibrary};

async fn library_holding_backup_data(name: &str) -> ScratchLibrary {
    let folder = ScratchLibrary::new(name);
    let store = store_on(&folder);
    seed_catalogue(&store, 3).await.unwrap();
    restored(&store, &invented_library(3)).await;
    folder
}

fn schema_version(folder: &ScratchLibrary) -> u32 {
    rusqlite::Connection::open(&folder.config.path)
        .unwrap()
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap()
}

#[tokio::test]
async fn a_backup_from_the_file_beside_the_open_library_matches_the_library_s_own() {
    let folder = library_holding_backup_data("from-file-open").await;
    let store = store_on(&folder);

    let own = store
        .export_backup(making(true), Vec::new())
        .await
        .unwrap()
        .out;
    let from_file = export_backup_from_file(&folder.config.path, &making(true), Vec::new())
        .unwrap()
        .out;

    assert_eq!(from_file, own);
    assert!(PortableBackup::parse(&from_file).is_ok());
}

#[tokio::test]
async fn a_backup_from_the_file_of_a_closed_library_reads_back() {
    let folder = library_holding_backup_data("from-file-closed").await;

    let written = export_backup_from_file(&folder.config.path, &making(true), Vec::new())
        .unwrap()
        .out;

    assert_eq!(
        PortableBackup::parse(&written).unwrap().summary().counts,
        PortableBackup::parse(&super::format_tests::written(&invented_library(3), true))
            .unwrap()
            .summary()
            .counts
    );
}

#[test]
fn a_library_waiting_for_an_upgrade_is_left_as_it_is() {
    let folder = ScratchLibrary::new("from-file-older");
    let older = &MIGRATIONS[..MIGRATIONS.len() - 1];
    drop(Database::open_with(&folder.config, older).unwrap());
    let before = schema_version(&folder);

    let refused = export_backup_from_file(&folder.config.path, &making(true), Vec::new());

    assert!(matches!(
        refused,
        Err(Error::NotYetUpgraded { found, .. }) if found == before
    ));
    assert_eq!(schema_version(&folder), before);
}

#[test]
fn no_library_file_is_refused_without_making_one() {
    let folder = ScratchLibrary::new("from-file-missing");

    let refused = export_backup_from_file(&folder.config.path, &making(true), Vec::new());

    assert!(matches!(refused, Err(Error::Open { .. })));
    assert!(!folder.config.path.exists());
}

#[tokio::test]
async fn a_new_library_holds_nothing_to_back_up_and_one_with_reading_state_does() {
    let new = ScratchLibrary::new("snapshot-new");
    drop(store_on(&new));
    let filled = library_holding_backup_data("snapshot-filled").await;

    let new_snapshot = BackupSnapshot::read(&new.config.path).unwrap();
    let filled_snapshot = BackupSnapshot::read(&filled.config.path).unwrap();

    assert!(!new_snapshot.holds_anything());
    assert!(filled_snapshot.holds_anything());
    assert_eq!(new_snapshot.home_tree(), None);
}

#[tokio::test]
async fn the_digest_follows_what_a_restore_would_write_and_nothing_else() {
    let folder = library_holding_backup_data("snapshot-digest").await;
    let first = BackupSnapshot::read(&folder.config.path).unwrap().digest();

    let again = BackupSnapshot::read(&folder.config.path).unwrap().digest();
    {
        let store = store_on(&folder);
        restored(&store, &invented_library(2)).await;
    }
    let changed = BackupSnapshot::read(&folder.config.path).unwrap().digest();

    assert_eq!(again, first);
    assert_ne!(changed, first);
}
