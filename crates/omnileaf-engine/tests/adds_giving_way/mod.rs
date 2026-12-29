use std::time::Instant;

use super::*;

const QUIET: Duration = Duration::from_secs(1);
const LEFT_OVER: usize = BOOKS - RECORDED_TOGETHER;
const OTHER_BOOKS: usize = 34;

/// An add of the cloud folder whose first scan gave way after it had recorded some books, while a book is open that holds its repeat back.
struct WaitingAdd {
    scanned: Scanned,
    background: JoinHandle<()>,
    told: Receiver<FolderScanState>,
    scan: ScanId,
}

impl Drop for WaitingAdd {
    fn drop(&mut self) {
        self.background.abort();
    }
}

impl WaitingAdd {
    async fn new(name: &str) -> Self {
        let scanned = Scanned::new(name).await;
        scanned.write(0..BOOKS);
        Self::of(scanned).await
    }

    async fn of(scanned: Scanned) -> Self {
        let background = scanned.runs_in_the_background();
        let told = scanned.library.folder_scans().subscribe();
        scanned.library.set_book_open(true);
        let held = scanned.shelf.hold(HELD_BOOK);
        let (scan, import) = scanned.imports().await;
        is_asked_for(&held);
        scanned.gives_way_to_a_removal(import).await;
        let waiting = Self {
            scanned,
            background,
            told,
            scan,
        };
        assert!(waiting.is_running());
        waiting
    }

    fn is_running(&self) -> bool {
        is_running(&self.scanned, self.scan)
    }

    /// Waits until no question asked before is still open, since an app with one looks silent.
    async fn answers_again(&self) {
        let app = &self.scanned.shelf;
        app.answers_again();
        let all_answered = timeout(WAIT, async {
            while app.waiting.load(Ordering::SeqCst) > 0 {
                sleep(Duration::from_millis(5)).await;
            }
        });
        all_answered.await.unwrap();
    }

    fn closes_the_book(&self) {
        self.scanned.library.set_book_open(false);
    }

    /// Lets the repeat begin and holds it at a book, while its app answers now and then.
    fn is_repeated_slowly(&self) {
        self.scanned
            .shelf
            .is_slow_only
            .store(true, Ordering::SeqCst);
        let held = self.scanned.shelf.hold(HELD_BOOK);
        self.closes_the_book();
        is_asked_for(&held);
    }

    /// The counts the add showed since the last look.
    fn counts(&mut self) -> Vec<ScanCount> {
        std::iter::from_fn(|| self.told.try_recv().ok())
            .filter_map(|state| match state.task {
                ScanTask::Importing {
                    step: ImportStep::Running { count },
                    ..
                } if state.scan == self.scan => Some(count),
                _ => None,
            })
            .collect()
    }

    async fn ends(&mut self) -> Vec<ImportStep> {
        ends_told(&mut self.told, self.scan).await
    }
}

fn count_of(scanned: usize, total: usize) -> ScanCount {
    ScanCount::Reading {
        scanned: u32::try_from(scanned).ok(),
        total: u32::try_from(total).ok(),
    }
}

fn is_running(scanned: &Scanned, scan: ScanId) -> bool {
    let current = scanned.library.folder_scans().current();
    current.iter().any(|state| {
        state.scan == scan
            && matches!(
                state.task,
                ScanTask::Importing {
                    step: ImportStep::Running { .. },
                    ..
                }
            )
    })
}

fn end_in(state: FolderScanState, scan: ScanId) -> Option<ImportStep> {
    match state.task {
        ScanTask::Importing { step, .. } if state.scan == scan => {
            let has_ended = !matches!(step, ImportStep::Queued | ImportStep::Running { .. });
            has_ended.then_some(step)
        }
        _ => None,
    }
}

/// Every end told of the add, waiting for the first and then until no scan tells anything for a while.
async fn ends_told(told: &mut Receiver<FolderScanState>, scan: ScanId) -> Vec<ImportStep> {
    let first = timeout(WAIT, async {
        loop {
            if let Some(end) = end_in(told.recv().await.unwrap(), scan) {
                return end;
            }
        }
    });
    let mut ends = vec![first.await.unwrap()];
    while let Ok(state) = timeout(QUIET, told.recv()).await {
        ends.extend(end_in(state.unwrap(), scan));
    }
    ends
}

/// The books and the unread books of an add that ended once and brought something.
fn brought(ends: &[ImportStep]) -> (usize, usize) {
    let result = match ends {
        [ImportStep::Finished { result }] => Some(result),
        _ => None,
    };
    assert!(
        result.is_some(),
        "the add did not end once as finished: {ends:?}"
    );
    let result = result.unwrap();
    assert!(result.folder.is_some());
    (
        result.books.unwrap() as usize,
        result.unreadable_books.unwrap() as usize,
    )
}

fn other_tree() -> AndroidTree {
    let tree = TreeUri::parse(OTHER_TREE.to_owned()).unwrap();
    AndroidTree::new(tree, OTHER_CLOUD.to_owned(), "Sample Cloud".to_owned()).unwrap()
}

fn other_book(book: usize) -> PathBuf {
    Path::new(OTHER_CLOUD)
        .join(DEVICE_SERIES)
        .join(format!("{DEVICE_SERIES} v{book:02}.cbz"))
}

mod ending {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_repeat_ends_the_add_with_everything_both_scans_brought() {
        let mut add = WaitingAdd::new("add-repeat").await;
        add.answers_again().await;
        add.closes_the_book();

        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
        assert_eq!(add.scanned.listed().await, BOOKS);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_add_goes_on_for_as_long_as_a_book_is_open() {
        let mut add = WaitingAdd::new("add-book-open").await;
        add.answers_again().await;

        sleep(QUIET).await;

        assert!(add.is_running());
        add.closes_the_book();
        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_add_counts_on_from_where_its_first_scan_gave_way() {
        let mut add = WaitingAdd::new("add-counts-on").await;
        let before = add.counts().last().copied();
        assert_eq!(before, Some(count_of(RECORDED_TOGETHER, BOOKS)));

        add.is_repeated_slowly();
        let at_first = add.counts();
        add.answers_again().await;
        let still_running = timeout(WAIT, async {
            while add.is_running() {
                sleep(Duration::from_millis(5)).await;
            }
        });
        still_running.await.unwrap();

        assert_eq!(at_first, [count_of(RECORDED_TOGETHER, BOOKS)]);
        assert_eq!(add.counts(), [count_of(BOOKS, BOOKS)]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_repeat_that_gives_way_with_nothing_read_ends_the_add_with_what_is_there() {
        let mut add = WaitingAdd::new("add-gives-way-again").await;
        let held_again = add.scanned.shelf.hold(HELD_BOOK);
        add.closes_the_book();
        is_asked_for(&held_again);

        let device = add.scanned.scratch.path().join(DEVICE);
        let added = timeout(SOON, add.scanned.library.add_folder(device)).await;

        added.unwrap().unwrap();
        assert_eq!(brought(&add.ends().await), (RECORDED_TOGETHER, LEFT_OVER));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_repeat_that_gives_way_further_on_leaves_the_add_running_for_the_next() {
        const MANY: usize = 80;
        const HELD_LATER: usize = 70;
        let scanned = Scanned::new("add-gets-on").await;
        scanned.write(0..MANY);
        let mut add = WaitingAdd::of(scanned).await;
        let held_later = add.scanned.shelf.hold(HELD_LATER);
        add.scanned
            .shelf
            .held
            .lock()
            .unwrap()
            .remove(&book_file(HELD_BOOK));
        add.closes_the_book();
        is_asked_for(&held_later);
        add.scanned.library.set_book_open(true);

        let device = add.scanned.scratch.path().join(DEVICE);
        let added = timeout(SOON, add.scanned.library.add_folder(device)).await;

        added.unwrap().unwrap();
        assert!(add.is_running());
        add.answers_again().await;
        add.closes_the_book();
        assert_eq!(brought(&add.ends().await), (MANY, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_app_that_lists_nothing_any_more_ends_the_add_with_what_is_there() {
        let mut add = WaitingAdd::new("add-lists-nothing").await;
        add.scanned.shelf.falls_silent();
        add.answers_again().await;
        add.closes_the_book();

        assert_eq!(brought(&add.ends().await), (RECORDED_TOGETHER, LEFT_OVER));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_app_that_falls_silent_during_the_repeat_ends_the_add_with_what_is_there() {
        let mut add = WaitingAdd::new("add-falls-silent").await;
        add.is_repeated_slowly();
        add.scanned.shelf.falls_silent();
        add.answers_again().await;

        let (books, unread) = brought(&add.ends().await);

        assert!((RECORDED_TOGETHER..BOOKS).contains(&books));
        assert_eq!(books + unread, BOOKS);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_add_ends_at_once_and_the_rest_comes_quietly() {
        let scanned = Scanned::new("add-refused").await;
        scanned.write(0..BOOKS);
        let background = scanned.runs_in_the_background();
        let mut told = scanned.library.folder_scans().subscribe();
        scanned.shelf.is_late_with(LATE_BOOK);

        let (scan, import) = scanned.imports().await;
        import.await.unwrap();

        let (books, unread) = brought(&ends_told(&mut told, scan).await);
        assert!(unread > 0);
        assert_eq!(books + unread, BOOKS);
        scanned.shelf.late.lock().unwrap().clear();
        scanned.shelf.answers_late();
        assert!(scanned.lists_every_book_in_time().await);
        sleep(QUIET).await;
        let ends = std::iter::from_fn(|| told.try_recv().ok());
        assert_eq!(ends.filter_map(|state| end_in(state, scan)).count(), 0);
        assert_eq!(scanned.outcomes_kept(), []);
        background.abort();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_repeat_ends_the_add_too() {
        let mut add = WaitingAdd::new("add-repeat-refused").await;
        add.scanned.shelf.is_late_with(HELD_BOOK);
        add.answers_again().await;
        add.closes_the_book();

        let (books, unread) = brought(&add.ends().await);

        assert!(unread > 0);
        assert_eq!(books + unread, BOOKS);
    }
}

mod totals {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_book_both_scans_found_counts_once() {
        let scanned = Scanned::new("add-counts-once").await;
        scanned.write(0..BOOKS);
        let copy = scanned.shelf.device.join(book_file(BOOKS - 1));
        fs::write(copy, archive(0)).unwrap();
        let mut add = WaitingAdd::of(scanned).await;
        add.answers_again().await;
        add.closes_the_book();

        assert_eq!(brought(&add.ends().await), (BOOKS - 1, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn damaged_books_a_repeat_read_before_it_gave_way_count_as_unread() {
        const MANY: usize = 80;
        const HELD_LATER: usize = 75;
        const DAMAGED: [usize; 3] = [40, 41, 42];
        const LEFT: usize = MANY - 2 * RECORDED_TOGETHER;
        let scanned = Scanned::new("add-damaged").await;
        scanned.write(0..MANY);
        for book in DAMAGED {
            fs::write(scanned.shelf.device.join(book_file(book)), "no archive").unwrap();
        }
        let mut add = WaitingAdd::of(scanned).await;
        let held_later = add.scanned.shelf.hold(HELD_LATER);
        add.scanned
            .shelf
            .held
            .lock()
            .unwrap()
            .remove(&book_file(HELD_BOOK));
        add.closes_the_book();
        is_asked_for(&held_later);
        add.scanned.library.set_book_open(true);
        let device = add.scanned.scratch.path().join(DEVICE);
        let added = timeout(SOON, add.scanned.library.add_folder(device)).await;
        added.unwrap().unwrap();
        assert!(add.is_running());

        add.scanned.shelf.falls_silent();
        add.answers_again().await;
        add.closes_the_book();

        let unread = LEFT + DAMAGED.len();
        assert_eq!(brought(&add.ends().await), (MANY - unread, unread));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn two_adds_that_wait_together_each_tell_their_own_books() {
        let scanned = Scanned::new("add-two").await;
        scanned.write(0..BOOKS);
        fs::create_dir_all(scanned.shelf.device.join(other_book(0)).parent().unwrap()).unwrap();
        for book in 0..OTHER_BOOKS {
            let file = scanned.shelf.device.join(other_book(book));
            fs::write(file, archive(2_000 + book)).unwrap();
        }
        let background = scanned.runs_in_the_background();
        let mut told = scanned.library.folder_scans().subscribe();
        let mut told_of_other = scanned.library.folder_scans().subscribe();
        scanned.library.set_book_open(true);
        let held = scanned.shelf.hold(HELD_BOOK);
        let (scan, import) = scanned.imports().await;
        is_asked_for(&held);
        let other_held = scanned.shelf.leave_unanswered(other_book(OTHER_BOOKS - 1));
        let (other, other_import) = scanned.imports_tree(other_tree()).await;
        timeout(SOON, import).await.unwrap().unwrap();
        is_asked_for(&other_held);
        scanned.gives_way_to_a_removal(other_import).await;
        assert!(is_running(&scanned, scan) && is_running(&scanned, other));

        scanned.shelf.answers_again();
        scanned.library.set_book_open(false);

        let (ends, other_ends) = tokio::join!(
            ends_told(&mut told, scan),
            ends_told(&mut told_of_other, other)
        );
        assert_eq!(brought(&ends), (BOOKS, 0));
        assert_eq!(brought(&other_ends), (OTHER_BOOKS, 0));
        background.abort();
    }
}

mod scans_that_meet {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_rescan_the_reader_asked_for_ends_the_add_and_tells_its_own_result() {
        let mut add = WaitingAdd::new("add-rescanned").await;
        add.answers_again().await;

        add.scanned.rescans_for_the_page().await.await.unwrap();

        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
        assert!(matches!(
            add.scanned.outcomes_kept()[..],
            [RescanOutcome::Rescanned(_)]
        ));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn adding_the_folder_again_ends_the_add() {
        let mut add = WaitingAdd::new("add-added-again").await;
        add.answers_again().await;

        add.scanned.adds_the_cloud_folder().await.unwrap();

        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_rescan_adding_again_and_the_repeat_end_the_add_once_between_them() {
        let mut add = WaitingAdd::new("add-all-meet").await;
        add.answers_again().await;

        let rescan = add.scanned.rescans_for_the_page().await;
        let adding = add.scanned.adds_the_cloud_folder();
        add.closes_the_book();

        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
        rescan.await.unwrap();
        adding.await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_rescan_that_fails_ends_the_add_with_what_is_there() {
        let mut add = WaitingAdd::new("add-rescan-fails").await;
        add.answers_again().await;

        add.scanned.fails_over("book_file").await;

        assert_eq!(brought(&add.ends().await), (RECORDED_TOGETHER, LEFT_OVER));
    }
}

mod leaving {
    use super::*;

    /// Refuses every removal of a folder while it lives.
    struct KeepsFolders(Connection);

    impl KeepsFolders {
        fn of(scanned: &Scanned) -> Self {
            let catalog = Connection::open(scanned.home.path().join(DATABASE_FILE)).unwrap();
            catalog
                .execute_batch(
                    "CREATE TRIGGER keeps_folders BEFORE DELETE ON library_root
                     BEGIN SELECT RAISE(ABORT, 'the folder stays'); END",
                )
                .unwrap();
            Self(catalog)
        }
    }

    impl Drop for KeepsFolders {
        fn drop(&mut self) {
            self.0.execute_batch("DROP TRIGGER keeps_folders").unwrap();
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancel_takes_a_waiting_add_and_its_folder_away_at_once() {
        let mut add = WaitingAdd::new("add-cancelled").await;
        let asked_at = Instant::now();

        let cancelled = add.scanned.library.cancel_android_import(add.scan).await;

        cancelled.unwrap();
        assert!(asked_at.elapsed() < QUIET);
        assert!(add.scanned.folder(CLOUD).await.is_none());
        add.answers_again().await;
        add.closes_the_book();
        assert_eq!(add.ends().await, [ImportStep::Cancelled]);
        assert_eq!(add.scanned.listed().await, 0);
        assert!(add.scanned.folder(CLOUD).await.is_none());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancel_during_the_repeat_ends_the_add_as_cancelled_alone() {
        let mut add = WaitingAdd::new("add-cancelled-late").await;
        add.is_repeated_slowly();
        let (library, scan) = (Arc::clone(&add.scanned.library), add.scan);
        let cancelling =
            tokio::spawn(async move { library.cancel_android_import(scan).await.unwrap() });
        sleep(MOMENT).await;

        add.answers_again().await;

        assert_eq!(add.ends().await, [ImportStep::Cancelled]);
        cancelling.await.unwrap();
        assert!(add.scanned.folder(CLOUD).await.is_none());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_folder_removed_while_its_add_waits_ends_it_as_cancelled() {
        let mut add = WaitingAdd::new("add-removed").await;
        add.answers_again().await;

        add.scanned.removes(CLOUD).await.await.unwrap();

        add.closes_the_book();
        assert_eq!(add.ends().await, [ImportStep::Cancelled]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_folder_removed_during_the_repeat_ends_the_add_as_cancelled_alone() {
        let mut add = WaitingAdd::new("add-removed-late").await;
        add.is_repeated_slowly();
        let removing = add.scanned.removes(CLOUD).await;
        sleep(MOMENT).await;

        add.answers_again().await;

        assert_eq!(add.ends().await, [ImportStep::Cancelled]);
        removing.await.unwrap();
        assert!(add.scanned.folder(CLOUD).await.is_none());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_folder_removed_during_the_first_scan_ends_the_add_as_cancelled_alone() {
        let scanned = Scanned::new("add-removed-first").await;
        scanned.write(0..BOOKS);
        let mut told = scanned.library.folder_scans().subscribe();
        let held = scanned.shelf.hold(HELD_BOOK);
        let (scan, import) = scanned.imports().await;
        is_asked_for(&held);

        let removed = timeout(SOON, scanned.removes(CLOUD).await).await;

        removed.unwrap().unwrap();
        import.await.unwrap();
        assert_eq!(ends_told(&mut told, scan).await, [ImportStep::Cancelled]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_removal_that_fails_after_the_repeat_ends_the_add_with_its_books() {
        let mut add = WaitingAdd::new("add-removal-fails").await;
        let keeps = KeepsFolders::of(&add.scanned);
        add.is_repeated_slowly();
        let (library, id) = (
            Arc::clone(&add.scanned.library),
            add.scanned.id(CLOUD).await,
        );
        let removing = tokio::spawn(async move { library.remove_folder(id).await });
        sleep(MOMENT).await;

        add.answers_again().await;

        removing.await.unwrap().unwrap_err();
        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
        drop(keeps);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_cancel_that_fails_after_the_repeat_ends_the_add_with_its_books() {
        let mut add = WaitingAdd::new("add-cancel-fails").await;
        let keeps = KeepsFolders::of(&add.scanned);
        add.is_repeated_slowly();
        let (library, scan) = (Arc::clone(&add.scanned.library), add.scan);
        let cancelling = tokio::spawn(async move { library.cancel_android_import(scan).await });
        sleep(MOMENT).await;

        add.answers_again().await;

        cancelling.await.unwrap().unwrap_err();
        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
        drop(keeps);
    }
}

mod dropped {
    use super::*;

    async fn drops<T: std::fmt::Debug>(work: JoinHandle<T>) {
        work.abort();
        assert!(work.await.unwrap_err().is_cancelled());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_dropped_rescan_ends_the_add_with_what_is_there() {
        let mut add = WaitingAdd::new("add-rescan-dropped").await;
        add.answers_again().await;
        let held = add.scanned.shelf.hold(HELD_BOOK);
        let rescan = add.scanned.rescans().await;
        is_asked_for(&held);

        drops(rescan).await;

        assert!(!add.is_running());
        assert_eq!(brought(&add.ends().await), (RECORDED_TOGETHER, LEFT_OVER));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_dropped_adding_again_ends_the_add_with_what_is_there() {
        let mut add = WaitingAdd::new("add-adding-dropped").await;
        add.answers_again().await;
        let held = add.scanned.shelf.hold(HELD_BOOK);
        let adding = add.scanned.adds_the_cloud_folder();
        is_asked_for(&held);

        drops(adding).await;

        assert!(!add.is_running());
        assert_eq!(brought(&add.ends().await), (RECORDED_TOGETHER, LEFT_OVER));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_removal_dropped_before_its_turn_leaves_the_add_to_its_repeat() {
        let mut add = WaitingAdd::new("add-removal-dropped").await;
        add.is_repeated_slowly();
        let removing = add.scanned.removes(CLOUD).await;
        sleep(MOMENT).await;

        drops(removing).await;
        add.answers_again().await;

        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_cancel_dropped_before_its_turn_leaves_the_add_to_its_repeat() {
        let mut add = WaitingAdd::new("add-cancel-dropped").await;
        add.is_repeated_slowly();
        let (library, scan) = (Arc::clone(&add.scanned.library), add.scan);
        let cancelling =
            tokio::spawn(async move { library.cancel_android_import(scan).await.unwrap() });
        sleep(MOMENT).await;

        drops(cancelling).await;
        add.answers_again().await;

        assert_eq!(brought(&add.ends().await), (BOOKS, 0));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancel_works_after_a_dropped_removal() {
        let mut add = WaitingAdd::new("add-cancelled-after-drop").await;
        add.is_repeated_slowly();
        let removing = add.scanned.removes(CLOUD).await;
        sleep(MOMENT).await;
        drops(removing).await;
        add.answers_again().await;

        let cancelled = timeout(WAIT, add.scanned.library.cancel_android_import(add.scan)).await;

        cancelled.unwrap().unwrap();
        assert_eq!(add.ends().await.last(), Some(&ImportStep::Cancelled));
        assert!(add.scanned.folder(CLOUD).await.is_none());
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_add_the_app_closed_on_leaves_its_folder_to_the_rescan_at_the_next_start() {
    let mut add = WaitingAdd::new("add-app-closed").await;
    add.answers_again().await;
    add.background.abort();

    add.scanned.library = opens(&add.scanned.shelf, &add.scanned.home).await;

    assert_eq!(add.scanned.library.folder_scans().current(), []);
    assert_eq!(add.scanned.listed().await, RECORDED_TOGETHER);
    add.scanned.library.rescan_folders().await.unwrap();
    assert_eq!(add.scanned.listed().await, BOOKS);
}
