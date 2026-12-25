use super::*;
use crate::{ChosenFolder, RecentKind, choose_folder, recent};

const CHOSEN_TREE: &str = "content://documents.test/tree/cloud%3ASaved";
const OTHER_TREE: &str = "content://documents.test/tree/cloud%3AElsewhere";
const HOME_BACKUPS_TREE: &str =
    "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FHome%2FBackups";
const LOCATION: &str = "Drive › Saved";

/// A home folder and the folders the person can pick, each a folder on disk, with the picked ones out of reach while `gone`.
struct Folders {
    scratch: ScratchFolder,
    gone: Cell<bool>,
}

impl Folders {
    fn new(name: &str) -> Self {
        Self {
            scratch: ScratchFolder::new(name),
            gone: Cell::new(false),
        }
    }

    fn home(&self) -> PathBuf {
        self.scratch.path().join("Home")
    }

    fn at(&self, tree: &str) -> PathBuf {
        match tree {
            HOME_TREE => self.home(),
            HOME_BACKUPS_TREE => self.home().join("Backups"),
            CHOSEN_TREE => self.scratch.path().join("Saved"),
            _ => self.scratch.path().join("Elsewhere"),
        }
    }

    fn names(&self, tree: &str) -> Vec<String> {
        names_in(&self.at(tree))
    }

    /// Every file under every folder, by its path from the first.
    fn everything(&self) -> Vec<String> {
        fn walk(folder: &Path, from: &Path, found: &mut Vec<String>) {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    walk(&path, from, found);
                } else {
                    let shown = path.strip_prefix(from).unwrap();
                    found.push(shown.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        let mut found = Vec::new();
        walk(self.scratch.path(), self.scratch.path(), &mut found);
        found.sort();
        found
    }
}

impl HomeFolders for Folders {
    fn backups_in(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        Box::new(ProviderFolder(self.at(tree).join("Backups")))
    }

    fn chosen(&self, tree: &str) -> Box<dyn BackupFolder + '_> {
        if self.gone.get() {
            Box::new(GoneFolder)
        } else {
            Box::new(ProviderFolder(self.at(tree)))
        }
    }
}

fn choose(library: &TestLibrary, tree: &str) {
    choose_at(library, tree, LOCATION).unwrap();
}

fn choose_at(library: &TestLibrary, tree: &str, location: &str) -> io::Result<()> {
    choose_folder(
        library.path(),
        ChosenFolder {
            tree: tree.to_owned(),
            location: location.to_owned(),
        },
    )
}

async fn library_at_home(name: &str) -> (TestLibrary, Folders) {
    let library = TestLibrary::with_a_folder(name).await;
    library.home_on_android().await;
    library.choose(AutomaticBackups {
        keep: Keep::Three,
        ..AutomaticBackups::default()
    });
    (library, Folders::new(&format!("{name}-folders")))
}

fn listed(library: &TestLibrary, folders: &Folders) -> Vec<(BackupPlace, String)> {
    recent(library.path(), folders, "Sample Phone")
        .into_iter()
        .map(|backup| (backup.id.place, backup.id.file))
        .collect()
}

#[tokio::test]
async fn backups_go_straight_into_the_folder_chosen_for_them_and_nowhere_else() {
    let (library, folders) = library_at_home("job-chosen").await;

    choose(&library, CHOSEN_TREE);
    let before = BackupStatus::read(library.path(), FIRST_RUN_MS);
    let run = run_at(&library, &folders, FIRST_RUN_MS);
    let by_hand = now_at(&library, &folders, FIRST_RUN_MS + 60_000);
    let after = BackupStatus::read(library.path(), FIRST_RUN_MS + 60_000);

    assert_eq!(run, BackupRun::Written(BackupPlace::ChosenFolder));
    assert_eq!(by_hand, BackupRun::Written(BackupPlace::ChosenFolder));
    assert_eq!(
        folders.everything(),
        [
            "Saved/omnileaf-2026-12-20-1402.omnileaf-backup",
            "Saved/omnileaf-2026-12-20-1403.omnileaf-backup",
        ]
    );
    assert!(library.private_names().is_empty());
    assert_eq!(before.destination, BackupPlace::ChosenFolder);
    assert_eq!(after.destination, BackupPlace::ChosenFolder);
    assert_eq!(after.chosen_folder.as_deref(), Some(LOCATION));
    assert_eq!(listed(&library, &folders).len(), 2);
}

#[tokio::test]
async fn without_a_choice_backups_stay_in_the_home_folder() {
    let (library, folders) = library_at_home("job-not-chosen").await;

    let run = run_at(&library, &folders, FIRST_RUN_MS);
    let status = BackupStatus::read(library.path(), FIRST_RUN_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(status.destination, BackupPlace::HomeBackups);
    assert_eq!(status.chosen_folder, None);
    assert_eq!(
        folders.everything(),
        ["Home/Backups/omnileaf-2026-12-20-1402.omnileaf-backup"]
    );
}

#[tokio::test]
async fn backups_go_inside_the_app_while_the_chosen_folder_is_gone_and_return_with_it() {
    let (library, folders) = library_at_home("job-chosen-gone").await;
    choose(&library, CHOSEN_TREE);
    run_at(&library, &folders, FIRST_RUN_MS);

    folders.gone.set(true);
    library.link_folder("While gone").await;
    let gone = run_at(&library, &folders, FIRST_RUN_MS + DAY_MS);
    let status = BackupStatus::read(library.path(), FIRST_RUN_MS + DAY_MS);
    let while_gone = listed(&library, &folders);
    folders.gone.set(false);
    library.link_folder("Back again").await;
    let back = run_at(&library, &folders, FIRST_RUN_MS + 2 * DAY_MS);
    let recovered = BackupStatus::read(library.path(), FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(gone, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(status.destination, BackupPlace::InsideApp);
    assert_eq!(status.chosen_folder.as_deref(), Some(LOCATION));
    let problem = status.folder_problem.unwrap();
    assert_eq!(problem.kind, FolderProblemKind::Unreachable);
    assert_eq!(problem.since_ms, FIRST_RUN_MS + DAY_MS);
    assert_eq!(while_gone.len(), 1);
    assert_eq!(while_gone[0].0, BackupPlace::InsideApp);
    assert_eq!(back, BackupRun::Written(BackupPlace::ChosenFolder));
    assert_eq!(recovered.folder_problem, None);
    assert_eq!(folders.names(CHOSEN_TREE).len(), 3);
    assert!(library.private_names().is_empty());
    assert!(!folders.home().exists());
}

#[tokio::test]
async fn cleaning_up_deletes_only_this_app_s_own_automatic_backups_in_the_chosen_folder() {
    let (library, folders) = library_at_home("job-chosen-clean-up").await;
    let at_home = backed_up_daily(&library, &folders, 2).await;
    let chosen = folders.at(CHOSEN_TREE);
    fs::create_dir_all(chosen.join("omnileaf-2026-01-01-0000.omnileaf-backup-folder")).unwrap();
    let others = [
        "another-app.bin",
        "omnileaf-2026-01-01-0000.omnileaf-backup",
        "omnileaf-2026-01-02-0000.omnileaf-backup",
    ];
    for file in others {
        fs::write(chosen.join(file), file).unwrap();
    }
    choose(&library, CHOSEN_TREE);

    let mut written = Vec::new();
    for day in 10..16 {
        library.link_folder(&format!("Chosen {day}")).await;
        assert_eq!(
            run_at(&library, &folders, FIRST_RUN_MS + day * DAY_MS),
            BackupRun::Written(BackupPlace::ChosenFolder)
        );
        written.push(library.record().last_success.unwrap().file);
        if day == 11 {
            fs::write(chosen.join(&written[1]), "a copy saved by hand over it").unwrap();
        }
    }

    let names = folders.names(CHOSEN_TREE);
    for file in others {
        assert_eq!(fs::read_to_string(chosen.join(file)).unwrap(), file);
    }
    assert!(names.contains(&"omnileaf-2026-01-01-0000.omnileaf-backup-folder".to_owned()));
    assert!(names.contains(&written[1]));
    assert!(!names.contains(&written[0]) && !names.contains(&written[2]));
    assert!(written[3..].iter().all(|file| names.contains(file)));
    assert_eq!(names.len(), others.len() + 1 + 1 + 3);
    assert_eq!(names_in(&folders.home().join("Backups")), at_home);
}

#[tokio::test]
async fn choosing_another_folder_leaves_the_backups_in_the_one_before() {
    let (library, folders) = library_at_home("job-chosen-twice").await;
    choose(&library, CHOSEN_TREE);
    let first = backed_up_daily(&library, &folders, 3).await;

    choose(&library, OTHER_TREE);
    let listed_before = listed(&library, &folders);
    for day in 10..15 {
        library.link_folder(&format!("Elsewhere {day}")).await;
        run_at(&library, &folders, FIRST_RUN_MS + day * DAY_MS);
    }

    assert!(listed_before.is_empty());
    assert_eq!(folders.names(CHOSEN_TREE), first);
    assert_eq!(folders.names(OTHER_TREE).len(), 3);
}

#[tokio::test]
async fn a_chosen_folder_that_refuses_backups_is_tried_again_once_chosen_again() {
    let (library, folders) = library_at_home("job-chosen-refuses").await;
    choose(&library, CHOSEN_TREE);
    let refusing = RefusingFolder {
        inner: ProviderFolder(folders.at(CHOSEN_TREE)),
        refuses: RefusedStep::Renaming,
    };

    let refused = run_at(&library, &Fixed(&refusing), FIRST_RUN_MS);
    library.link_folder("Not tried").await;
    let not_tried = run_at(&library, &folders, FIRST_RUN_MS + DAY_MS);
    choose(&library, CHOSEN_TREE);
    let status = BackupStatus::read(library.path(), FIRST_RUN_MS + DAY_MS);
    library.link_folder("Tried again").await;
    let again = run_at(&library, &folders, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(refused, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(not_tried, BackupRun::Written(BackupPlace::InsideApp));
    assert_eq!(status.folder_problem, None);
    assert_eq!(status.destination, BackupPlace::ChosenFolder);
    assert_eq!(again, BackupRun::Written(BackupPlace::ChosenFolder));
}

#[tokio::test]
async fn a_home_folder_chosen_later_leaves_the_chosen_folder_and_its_problem_alone() {
    let (library, folders) = library_at_home("job-chosen-new-home").await;
    choose(&library, CHOSEN_TREE);
    folders.gone.set(true);
    run_at(&library, &folders, FIRST_RUN_MS);

    crate::home_folder_chosen(library.path()).unwrap();
    let status = BackupStatus::read(library.path(), FIRST_RUN_MS);

    assert_eq!(status.chosen_folder.as_deref(), Some(LOCATION));
    assert!(status.folder_problem.is_some());
}

#[tokio::test]
async fn a_copy_before_restoring_goes_into_the_chosen_folder_and_is_deleted_only_there() {
    let (library, folders) = library_at_home("job-chosen-safety").await;
    choose(&library, CHOSEN_TREE);
    let bytes = backup_of(&library).await;

    let copy = keep_copy_at(&library, &folders, FIRST_RUN_MS, &bytes).unwrap();
    let written = folders.everything();
    let shown = recent(library.path(), &folders, "Sample Phone");
    let by_id = crate::recorded(library.path(), &shown[0].id);
    crate::drop_before_restore(library.path(), &folders, &Mutex::new(()), &copy);

    assert_eq!(copy.place, BackupPlace::ChosenFolder);
    assert_eq!(copy.folder.as_deref(), Some(CHOSEN_TREE));
    assert_eq!(written, [format!("Saved/{}", copy.file)]);
    assert_eq!(shown[0].kind, RecentKind::BeforeRestoring);
    assert_eq!(by_id, Some(copy));
    assert!(folders.everything().is_empty());
}

#[tokio::test]
async fn picking_the_home_folder_itself_returns_backups_to_its_backups_folder() {
    let (library, folders) = library_at_home("job-chosen-home").await;
    let at_home = backed_up_daily(&library, &folders, 1).await;
    choose(&library, CHOSEN_TREE);
    library.link_folder("Chosen").await;
    run_at(&library, &folders, FIRST_RUN_MS + DAY_MS);

    choose(&library, HOME_TREE);
    library.link_folder("Home again").await;
    let run = run_at(&library, &folders, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(run, BackupRun::Written(BackupPlace::HomeBackups));
    assert_eq!(ChosenFolder::read(library.path()), None);
    assert_eq!(listed(&library, &folders).len(), 2);
    let names = names_in(&folders.home().join("Backups"));
    assert_eq!(names.len(), 2);
    assert!(names.contains(&at_home[0]));
    assert_eq!(names_in(&folders.home()), ["Backups"]);
}

#[tokio::test]
async fn picking_the_home_folder_s_backups_folder_keeps_counting_the_backups_in_it() {
    let (library, folders) = library_at_home("job-chosen-home-backups").await;
    let mut written = backed_up_daily(&library, &folders, 3).await;

    choose(&library, HOME_BACKUPS_TREE);
    let listed_there = listed(&library, &folders);
    library.link_folder("Picked").await;
    let run = run_at(&library, &folders, FIRST_RUN_MS + 5 * DAY_MS);
    written.push(library.record().last_success.unwrap().file);
    choose(&library, HOME_TREE);
    let listed_back = listed(&library, &folders);

    assert_eq!(listed_there.len(), 3);
    assert!(
        listed_there
            .iter()
            .all(|(place, _)| *place == BackupPlace::ChosenFolder)
    );
    assert_eq!(run, BackupRun::Written(BackupPlace::ChosenFolder));
    assert_eq!(folders.names(HOME_BACKUPS_TREE), written[1..]);
    assert_eq!(listed_back.len(), 3);
    assert!(
        listed_back
            .iter()
            .all(|(place, _)| *place == BackupPlace::HomeBackups)
    );
}

#[tokio::test]
async fn an_unchanged_library_is_not_backed_up_again_into_the_folder_that_holds_it() {
    let (library, folders) = library_at_home("job-chosen-unchanged").await;
    choose(&library, CHOSEN_TREE);
    run_at(&library, &folders, FIRST_RUN_MS);

    let unchanged = run_at(&library, &folders, FIRST_RUN_MS + DAY_MS);
    choose(&library, OTHER_TREE);
    let elsewhere = run_at(&library, &folders, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(unchanged, BackupRun::Unchanged);
    assert_eq!(elsewhere, BackupRun::Written(BackupPlace::ChosenFolder));
}

#[tokio::test]
async fn backups_kept_inside_while_the_chosen_folder_was_gone_move_there_once_it_is_back() {
    let (library, folders) = library_at_home("job-chosen-back").await;
    choose(&library, CHOSEN_TREE);
    let first = backed_up_by_hand(&library, &folders, 0..2);
    folders.gone.set(true);
    let inside = backed_up_later(&library, &folders, 2, 2).await;
    folders.gone.set(false);

    let back = run_at(&library, &folders, FIRST_RUN_MS + 5 * DAY_MS);

    assert_eq!(back, BackupRun::Unchanged);
    assert!(library.private_names().is_empty());
    let kept = [&first[1..], &inside[..]].concat();
    assert_eq!(folders.names(CHOSEN_TREE), kept);
    assert!(!folders.home().exists());
    let recorded = recorded_in(&library, BackupPlace::ChosenFolder);
    assert!(recorded.into_iter().map(|(file, _)| file).eq(kept));
    let last = library.record().last_success.unwrap();
    assert_eq!(last.place, BackupPlace::ChosenFolder);
    assert_eq!(last.file, inside[1]);
    assert_eq!(library.record().folder_problem, None);
}

#[tokio::test]
async fn backups_kept_inside_the_app_go_to_the_folder_chosen_since_never_to_the_ones_before() {
    let (library, folders) = library_at_home("job-inside-then-chosen").await;
    choose(&library, CHOSEN_TREE);
    folders.gone.set(true);
    let inside = backed_up_later(&library, &folders, 0, 2).await;
    folders.gone.set(false);

    choose(&library, OTHER_TREE);
    run_at(&library, &folders, FIRST_RUN_MS + 2 * DAY_MS);

    assert_eq!(folders.names(OTHER_TREE), inside);
    assert!(folders.names(CHOSEN_TREE).is_empty());
    assert!(!folders.home().exists());
    assert!(library.private_names().is_empty());
}

#[tokio::test]
async fn a_chosen_folder_that_can_no_longer_be_listed_while_backups_move_there_has_the_problem() {
    let (library, scratch) = keeping_three("job-chosen-gone-moving").await;
    let folder = GoneAfterRename {
        inner: UnheardRename {
            inner: ProviderFolder(scratch.path().join("Saved")),
            ends: Cell::new(RenameEnds::TimedOut),
        },
        offline: Cell::new(true),
        renames: Cell::new(0),
    };
    let inside = kept_inside(&library, 0, 1).await;
    choose(&library, CHOSEN_TREE);
    library.link_folder("Another shelf").await;

    let ended = run_at(&library, &Fixed(&folder), FIRST_RUN_MS + DAY_MS);

    assert_eq!(ended, BackupRun::Written(BackupPlace::InsideApp));
    let problem = library.record().folder_problem.unwrap();
    assert_eq!(problem.kind, FolderProblemKind::Unreachable);
    assert_eq!(problem.tree, CHOSEN_TREE);
    assert!(library.private_names().contains(&inside[0]));
}

#[tokio::test]
async fn a_run_stopped_anywhere_while_moving_backups_to_a_chosen_folder_loses_none() {
    let mut stopped = 0;
    for step in 0.. {
        let (library, scratch) = keeping_three("job-chosen-stopped-moving").await;
        let path = scratch.path().join("Saved");
        let folder = StoppableFolder::new(path.clone());
        let inside = kept_inside(&library, 0, 3).await;
        choose(&library, CHOSEN_TREE);

        let ended = folder.run_stopped_at(&library, Some(step), FIRST_RUN_MS + 3 * DAY_MS);
        let kept_somewhere: std::collections::BTreeSet<String> = library
            .private_names()
            .into_iter()
            .chain(names_in(&path))
            .filter(|name| crate::names::name_of_partial(name).is_none())
            .collect();
        folder.run_stopped_at(&library, None, FIRST_RUN_MS + 4 * DAY_MS);

        assert!(
            kept_somewhere.into_iter().eq(inside.clone()),
            "stopped at {step}"
        );
        assert_eq!(names_in(&path), inside, "stopped at {step}");
        assert!(library.private_names().is_empty(), "stopped at {step}");
        let recorded = recorded_in(&library, BackupPlace::ChosenFolder);
        assert!(
            recorded.into_iter().map(|(name, _)| name).eq(inside),
            "stopped at {step}"
        );
        assert!(library.record().unfinished.is_empty());
        if ended.is_some() {
            break;
        }
        stopped += 1;
    }
    assert!(stopped >= 7, "stopped at {stopped} steps of moving");
}

#[tokio::test]
async fn backups_brought_to_a_new_phone_show_beside_a_chosen_folder_until_a_run_moves_them() {
    let (library, brought) = on_a_new_phone("job-chosen-brought").await;
    let folders = Folders::new("job-chosen-brought-folders");
    choose(&library, CHOSEN_TREE);

    let before = asked_for_recent(&library, &folders, &Mutex::new(()));
    run_at(&library, &folders, FIRST_RUN_MS + 10 * DAY_MS);
    let after = asked_for_recent(&library, &folders, &Mutex::new(()));

    assert_eq!(before.len(), 4);
    assert_eq!(library.private_names(), brought[3..]);
    assert_eq!(folders.names(CHOSEN_TREE).len(), 3);
    assert_eq!(folders.names(CHOSEN_TREE)[..2], brought[1..3]);
    assert_eq!(after.len(), 4);
}

#[tokio::test]
async fn backing_up_by_hand_after_a_choice_moves_what_was_kept_inside_the_app_too() {
    let (library, folders) = library_at_home("job-chosen-by-hand").await;
    let inside = kept_inside(&library, 0, 2).await;
    choose(&library, CHOSEN_TREE);

    now_at(&library, &folders, FIRST_RUN_MS + 3 * DAY_MS);

    assert!(library.private_names().is_empty());
    let kept = folders.names(CHOSEN_TREE);
    assert_eq!(kept.len(), 3);
    assert_eq!(kept[..2], inside);
}

#[tokio::test]
async fn a_folder_chosen_again_by_another_address_counts_every_backup_it_holds() {
    let (library, folders) = library_at_home("job-chosen-round").await;
    let mut written = backed_up_daily(&library, &folders, 3).await;
    choose(&library, CHOSEN_TREE);
    run_at(&library, &folders, FIRST_RUN_MS + 5 * DAY_MS);

    choose(&library, HOME_BACKUPS_TREE);
    let picked_itself = listed(&library, &folders);
    now_at(&library, &folders, FIRST_RUN_MS + 6 * DAY_MS);
    written.push(library.record().last_success.unwrap().file);
    choose(&library, CHOSEN_TREE);
    choose(&library, HOME_TREE);
    let through_home = listed(&library, &folders);
    now_at(&library, &folders, FIRST_RUN_MS + 7 * DAY_MS);
    written.push(library.record().last_success.unwrap().file);

    assert_eq!(picked_itself.len(), 3);
    assert_eq!(through_home.len(), 3);
    assert_eq!(folders.names(HOME_BACKUPS_TREE), written[2..]);
    assert_eq!(folders.names(CHOSEN_TREE).len(), 1);
}

#[tokio::test]
async fn this_install_s_backups_in_a_folder_picked_itself_are_not_an_earlier_one_s() {
    let (library, folders) = library_at_home("job-chosen-not-left").await;
    backed_up_daily(&library, &folders, 1).await;

    choose(&library, HOME_BACKUPS_TREE);

    assert!(crate::left_in_home(library.path(), &folders).is_empty());
}

#[tokio::test]
async fn a_restore_is_undone_after_its_folder_is_chosen_again_by_another_address() {
    let (library, folders) = library_at_home("job-chosen-undo-address").await;
    let bytes = backup_of(&library).await;
    let before = keep_copy_at(&library, &folders, FIRST_RUN_MS, &bytes).unwrap();
    let note = crate::RestoreNote::of_restore(library.path(), ([1; 16], None), Vec::new());
    let copy = keep_copy_at(&library, &folders, FIRST_RUN_MS + DAY_MS, &bytes).unwrap();
    let told = crate::RecentId {
        place: copy.place,
        file: copy.file.clone(),
    };

    choose(&library, HOME_BACKUPS_TREE);
    let found = crate::recorded_safety_copy(library.path(), &told, copy.digest.as_deref().unwrap());
    let own = note.own_copies(library.path());

    let now = crate::KeptBackup {
        place: BackupPlace::ChosenFolder,
        folder: Some(HOME_BACKUPS_TREE.to_owned()),
        ..copy.clone()
    };
    assert_eq!(found, Some(now.clone()));
    assert_eq!(own, [now]);
    crate::drop_before_restore(library.path(), &folders, &Mutex::new(()), &copy);
    let left = library.record().before_restore;
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].file, before.file);
}

#[tokio::test]
async fn an_undo_finds_the_copy_its_restore_wrote_never_one_like_it_in_another_folder() {
    let (library, folders) = library_at_home("job-chosen-undo-twins").await;
    let bytes = backup_of(&library).await;
    let copy = keep_copy_at(&library, &folders, FIRST_RUN_MS, &bytes).unwrap();
    choose(&library, CHOSEN_TREE);
    let twin = keep_copy_at(&library, &folders, FIRST_RUN_MS, &bytes).unwrap();
    let id = |place| crate::RecentId {
        place,
        file: copy.file.clone(),
    };
    let digest = copy.digest.clone().unwrap();

    let first = crate::recorded_safety_copy(library.path(), &id(copy.place), &digest);
    let second = crate::recorded_safety_copy(library.path(), &id(twin.place), &digest);
    crate::drop_before_restore(library.path(), &folders, &Mutex::new(()), &twin);

    assert_eq!(first, Some(copy.clone()));
    assert_eq!(second, Some(twin));
    assert_eq!(library.record().before_restore, [copy]);
}

/// Holds another file under `name` as soon as the one there has been read, as somebody saving over it does.
struct SavedOverAfterRead {
    inner: ProviderFolder,
    name: String,
}

const SAVED_OVER: &[u8] = b"saved over it";

impl BackupFolder for SavedOverAfterRead {
    fn files(&self) -> io::Result<Vec<ListedFile>> {
        self.inner.files()
    }

    fn put(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        self.inner.put(name, bytes)
    }

    fn read(&self, name: &str, limit: u64) -> io::Result<Vec<u8>> {
        let read = self.inner.read(name, limit);
        if name == self.name {
            fs::write(self.inner.0.join(name), SAVED_OVER)?;
        }
        read
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        self.inner.rename(from, to)
    }

    fn delete(&self, name: &str) -> io::Result<()> {
        self.inner.delete(name)
    }
}

#[tokio::test]
async fn a_copy_saved_over_a_backup_between_its_check_and_its_delete_stays() {
    let (library, scratch) = keeping_three("job-chosen-saved-over").await;
    let path = scratch.path().join("Saved");
    choose(&library, CHOSEN_TREE);
    let homes = PathFolder(path.clone());
    let written = backed_up_by_hand(&library, &Fixed(&homes), 0..3);
    let bytes = backup_of(&library).await;
    let safety = keep_copy_at(&library, &Fixed(&homes), FIRST_RUN_MS, &bytes).unwrap();
    let begun = "omnileaf-2026-12-19-1402.omnileaf-backup.partial".to_owned();
    fs::write(path.join(&begun), &bytes).unwrap();
    let mut record = library.record();
    record.unfinished.push(crate::KeptBackup {
        place: BackupPlace::ChosenFolder,
        folder: Some(CHOSEN_TREE.to_owned()),
        ..unfinished(begun.clone(), &bytes)
    });
    record.save(library.path()).unwrap();
    let saved_over = |name: &str| SavedOverAfterRead {
        inner: ProviderFolder(path.clone()),
        name: name.to_owned(),
    };

    let dropping = saved_over(&safety.file);
    crate::drop_before_restore(library.path(), &Fixed(&dropping), &Mutex::new(()), &safety);
    now_at(
        &library,
        &Fixed(&saved_over(&begun)),
        FIRST_RUN_MS + 3 * DAY_MS,
    );
    now_at(
        &library,
        &Fixed(&saved_over(&written[1])),
        FIRST_RUN_MS + 4 * DAY_MS,
    );

    assert!(!path.join(&written[0]).exists());
    for file in [&safety.file, &begun, &written[1]] {
        let left = fs::read(path.join(file)).ok();
        assert_eq!(left.as_deref(), Some(SAVED_OVER), "{file}");
    }
}
