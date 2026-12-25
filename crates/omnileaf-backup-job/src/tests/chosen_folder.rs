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
    choose_folder(
        library.path(),
        ChosenFolder {
            tree: tree.to_owned(),
            location: LOCATION.to_owned(),
        },
    )
    .unwrap();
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
    assert_eq!(folders.names(CHOSEN_TREE).len(), 2);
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
