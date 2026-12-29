use super::*;

/// Undoes the rename of `name`, as a power cut does before the folder is written to storage.
fn lose_name(folder: &Path, name: &str) -> PathBuf {
    let partial = folder.join(crate::names::partial_name(name));
    fs::rename(folder.join(name), &partial).unwrap();
    partial
}

#[tokio::test]
async fn a_backup_whose_name_was_lost_in_a_power_cut_gets_it_again_on_the_next_run() {
    let (library, scratch) = keeping_three("job-lost-name").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..1);
    lose_name(&home.folder, &written[0]);

    let next = run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    assert_eq!(next, BackupRun::Unchanged);
    assert_eq!(home.names(), written);
    let recorded = recorded_in(&library, BackupPlace::HomeBackups);
    assert_eq!(recorded, [(written[0].clone(), FIRST_RUN_MS)]);
}

#[tokio::test]
async fn a_copy_made_before_a_restore_whose_name_was_lost_is_listed_again_after_the_next_run() {
    let (library, scratch) = keeping_three("copy-lost-name").await;
    let home = HomeBackups::in_scratch(&scratch);
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &home, FIRST_RUN_MS, &bytes).unwrap();
    lose_name(&home.folder, &copy.file);

    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    let recent = crate::recent(library.path(), &home, "Sample Phone");
    assert!(recent.iter().any(|row| row.id.file == copy.file));
}

#[tokio::test]
async fn a_backup_that_cannot_be_named_again_now_stays_recorded_for_a_later_run() {
    let (library, scratch) = keeping_three("job-lost-name-refused").await;
    let path = scratch.path().join("Backups");
    let folder = UnreadFolder {
        inner: ProviderFolder(path.clone()),
        only: Some("nothing yet".to_owned()),
        failing: Cell::new(true),
    };
    let written = backed_up_by_hand(&library, &Fixed(&folder), 0..1);
    let partial = lose_name(&path, &written[0]);
    let unread = UnreadFolder {
        only: Some(partial.file_name().unwrap().to_string_lossy().into_owned()),
        ..folder
    };

    now_at(&library, &Fixed(&unread), FIRST_RUN_MS + DAY_MS);
    let while_unread = names_in(&path);
    unread.failing.set(false);
    now_at(&library, &Fixed(&unread), FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(while_unread.len(), 2);
    assert!(
        partial
            .file_name()
            .is_some_and(|name| while_unread.contains(&name.to_string_lossy().into_owned()))
    );
    assert_eq!(names_in(&path).len(), 3);
    assert!(names_in(&path).contains(&written[0]));
    assert!(!partial.exists());
}

#[tokio::test]
async fn a_lost_name_taken_by_another_file_is_left_to_it_and_a_changed_partial_is_not_named() {
    let (library, scratch) = keeping_three("job-lost-name-taken").await;
    let home = HomeBackups::in_scratch(&scratch);
    let written = backed_up_by_hand(&library, &home, 0..2);
    let taken = lose_name(&home.folder, &written[0]);
    fs::write(home.folder.join(&written[0]), b"a copy saved by hand").unwrap();
    let changed = lose_name(&home.folder, &written[1]);
    let as_long = vec![7; fs::read(&changed).unwrap().len()];
    fs::write(&changed, &as_long).unwrap();

    now_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(
        fs::read(home.folder.join(&written[0])).unwrap(),
        b"a copy saved by hand"
    );
    assert!(reads_back(&taken));
    assert_eq!(fs::read(&changed).unwrap(), as_long);
    assert!(!home.folder.join(&written[1]).exists());
}

#[tokio::test]
async fn a_backup_inside_the_app_whose_name_was_lost_still_moves_to_the_home_folder() {
    let (library, scratch) = keeping_three("job-lost-name-inside").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 1).await;
    lose_name(&library.path().join(PRIVATE_FOLDER), &inside[0]);

    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);

    assert_eq!(home.names(), inside);
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn a_backup_moved_out_whose_name_was_lost_is_not_copied_a_second_time() {
    let (library, scratch) = keeping_three("job-lost-name-moved").await;
    let home = HomeBackups::in_scratch(&scratch);
    let inside = kept_inside(&library, 0, 1).await;
    let recorded_inside = library.record().written.first().cloned().unwrap();
    let kept = library.path().join(PRIVATE_FOLDER).join(&inside[0]);
    let bytes = fs::read(&kept).unwrap();
    run_at(&library, &home, FIRST_RUN_MS + DAY_MS);
    let mut record = library.record();
    record.written.push(recorded_inside);
    record.save(library.path()).unwrap();
    fs::write(&kept, bytes).unwrap();
    lose_name(&home.folder, &inside[0]);

    run_at(&library, &home, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(home.names(), inside);
    assert!(library.private_names().is_empty());
}
