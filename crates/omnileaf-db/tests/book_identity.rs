#![expect(
    clippy::unwrap_used,
    reason = "each test builds its own scratch library, so a failed set-up should stop the test"
)]

mod identity_support;
mod stored_paths;
mod support;

use std::{collections::BTreeSet, path::PathBuf, sync::Arc};

use identity_support::{
    CHANGED_AT_MS, Disk, FIRST_SERIES, HOLDER, HOLDER_PAGES, Library, MODIFIED_AT_MS, NEWCOMER,
    OTHER_PAGES, RENAMED, RENAMED_FOLDER, SECOND_SERIES, THIRD, THIRD_PAGES, THIRD_SERIES,
    holding_two_contents, pages, split, v1,
};
use omnileaf_db::catalog::{
    BookIdentities, DigestFailure, RescanBatch, SeriesFolderScan, UnsettledFile,
    record_renamed_folder, record_verified_move_details,
};
use omnileaf_sync_proto::{BookId, Fingerprint, ImageEntry};

const RENUMBERED: u32 = 1_000;
const FILES_IN_A_BATCH: usize = 32;

#[tokio::test]
async fn files_a_book_nobody_else_holds_under_its_fingerprint_without_digesting_it() {
    let library = Library::open("identity-nobody-holds").await;
    let disk = holding_two_contents();

    let first = library.scan(&[library.holder()], &disk).await;
    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let again = library.scan(&[changed], &disk).await;

    assert_eq!((first, again, disk.reads()), (vec![v1()], vec![v1()], 0));
    assert_eq!(library.file_digest(HOLDER).await, (None, false));
}

#[tokio::test]
async fn merges_a_true_copy_and_keeps_both_digests() {
    let library = Library::open("identity-true-copy").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);
    library.scan(&[library.holder()], &disk).await;

    let copy = library.scan(&[library.newcomer()], &disk).await;

    let digest = Some(pages(HOLDER_PAGES).as_bytes().to_vec());
    assert_eq!((copy, disk.reads()), (vec![v1()], 2));
    assert_eq!(library.file_digest(HOLDER).await, (digest.clone(), true));
    assert_eq!(library.file_digest(NEWCOMER).await, (digest.clone(), true));
    assert_eq!(library.book_digest(v1()).await, digest);
}

#[tokio::test]
async fn files_a_different_book_as_a_split_in_its_own_series_leaving_the_holder_as_it_was() {
    let library = Library::open("identity-collision").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.seed_state(v1()).await;
    let before = library.state_of(v1()).await;

    let newcomer = library.scan(&[library.newcomer()], &disk).await;

    assert_eq!(newcomer, [split(OTHER_PAGES)]);
    assert_eq!(library.book_at(HOLDER).await, v1());
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(library.series_title_of(v1()).await, FIRST_SERIES);
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
    assert_eq!(library.state_of(v1()).await, before);
    assert_eq!(
        library.book_digest(v1()).await,
        Some(pages(HOLDER_PAGES).as_bytes().to_vec())
    );
    assert_eq!(
        library.book_digest(split(OTHER_PAGES)).await,
        Some(pages(OTHER_PAGES).as_bytes().to_vec())
    );
}

#[tokio::test]
async fn splits_two_different_books_first_read_in_one_batch() {
    let library = Library::open("identity-one-batch").await;
    let disk = holding_two_contents();

    let ids = library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;

    assert_eq!(ids, [v1(), split(OTHER_PAGES)]);
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
}

#[tokio::test]
async fn gives_a_third_content_its_own_split_digesting_only_the_newcomer() {
    let library = Library::open("identity-third-content").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    let reads = disk.reads();

    let third = library.scan(&[library.third()], &disk).await;

    assert_eq!((third, disk.reads() - reads), (vec![split(THIRD_PAGES)], 1));
    assert_eq!(
        library.series_title_of(split(THIRD_PAGES)).await,
        THIRD_SERIES
    );
}

#[tokio::test]
async fn files_a_second_copy_of_the_split_content_with_the_split() {
    let library = Library::open("identity-split-copy").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(OTHER_PAGES))),
    ]);
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;

    let copy = library.scan(&[library.third()], &disk).await;

    assert_eq!(copy, [split(OTHER_PAGES)]);
    assert_eq!(library.book_at(THIRD).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn keeps_a_split_book_split_once_the_holder_s_last_file_is_gone() {
    let library = Library::open("identity-holder-gone").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(HOLDER).await;
    let reads = disk.reads();

    let unchanged = library.scan(&[library.newcomer()], &disk).await;
    let changed = library
        .scan(
            &[library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS)],
            &disk,
        )
        .await;

    assert_eq!(unchanged, [split(OTHER_PAGES)]);
    assert_eq!(changed, [split(OTHER_PAGES)]);
    assert_eq!(disk.reads() - reads, 1);
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn removing_the_holder_no_longer_hides_a_different_newcomer() {
    let library = Library::open("identity-removed-holder").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(HOLDER_PAGES))),
    ]);
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(NEWCOMER).await;
    library.remove_from_library(v1()).await;

    let identities = library
        .identify(&[library.newcomer(), library.third()], &disk)
        .await;

    let newcomer = library.newcomer();
    let copy = library.third();
    assert_eq!(
        identities.of(&newcomer.fingerprint, &newcomer.file),
        split(OTHER_PAGES)
    );
    assert_eq!(identities.of(&copy.fingerprint, &copy.file), v1());
    assert_eq!(
        identities.removed().iter().copied().collect::<Vec<_>>(),
        [v1()]
    );
}

#[tokio::test]
async fn a_removed_book_with_no_digest_still_hides_every_book_sharing_its_fingerprint() {
    let library = Library::open("identity-removed-unverified").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.remove_from_library(v1()).await;

    let identities = library.identify(&[library.newcomer()], &disk).await;

    let newcomer = library.newcomer();
    assert_eq!(identities.of(&newcomer.fingerprint, &newcomer.file), v1());
    assert!(identities.removed().contains(&v1()));
    assert_eq!(disk.reads(), 0);
}

#[tokio::test]
async fn an_unchanged_rescan_digests_nothing_again() {
    let library = Library::open("identity-unchanged-rescan").await;
    let disk = holding_two_contents();
    library
        .scan(
            &[library.holder(), library.newcomer(), library.third()],
            &disk,
        )
        .await;
    let reads = disk.reads();

    let again = library
        .scan(
            &[library.holder(), library.newcomer(), library.third()],
            &disk,
        )
        .await;

    assert_eq!(again, [v1(), split(OTHER_PAGES), split(THIRD_PAGES)]);
    assert_eq!(disk.reads() - reads, 0);
}

#[tokio::test]
async fn resolves_a_file_whose_content_changed_again() {
    let library = Library::open("identity-changed-file").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    let copied = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);

    let changed = library
        .scan(
            &[library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS)],
            &copied,
        )
        .await;

    assert_eq!((changed, copied.reads()), (vec![v1()], 1));
    assert_eq!(library.book_at(NEWCOMER).await, v1());
}

#[tokio::test]
async fn a_newcomer_unreadable_or_replaced_meanwhile_is_filed_provisionally_and_tried_again() {
    for failure in [DigestFailure::Unreadable, DigestFailure::HoldsAnotherBook] {
        let library = Library::open("identity-unreadable").await;
        let disk = Disk::holding(&[(HOLDER, Ok(pages(HOLDER_PAGES))), (NEWCOMER, Err(failure))]);
        library.scan(&[library.holder()], &disk).await;

        let first = library.scan(&[library.newcomer()], &disk).await;
        let second = library.scan(&[library.newcomer()], &disk).await;

        assert_eq!((first, second, disk.reads()), (vec![v1()], vec![v1()], 3));
        assert_eq!(library.file_digest(NEWCOMER).await, (None, false));
        assert_eq!(
            library.file_digest(HOLDER).await,
            (Some(pages(HOLDER_PAGES).as_bytes().to_vec()), true)
        );
        assert_eq!(
            library.book_digest(v1()).await,
            Some(pages(HOLDER_PAGES).as_bytes().to_vec())
        );
    }
}

#[tokio::test]
async fn a_damaged_or_unsupported_newcomer_is_tried_again_only_once_its_file_changes() {
    for failure in [DigestFailure::Damaged, DigestFailure::Unsupported] {
        let library = Library::open("identity-refused").await;
        let disk = Disk::holding(&[(HOLDER, Ok(pages(HOLDER_PAGES))), (NEWCOMER, Err(failure))]);
        library.scan(&[library.holder()], &disk).await;

        let first = library.scan(&[library.newcomer()], &disk).await;
        let unchanged = library.scan(&[library.newcomer()], &disk).await;
        let reads_unchanged = disk.reads();
        let changed = library
            .scan(
                &[library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS)],
                &disk,
            )
            .await;

        assert_eq!((first, unchanged), (vec![v1()], vec![v1()]), "{failure:?}");
        assert_eq!((reads_unchanged, changed), (2, vec![v1()]), "{failure:?}");
        assert_eq!(disk.reads(), 3, "{failure:?}");
        assert_eq!(
            library.file_digest(NEWCOMER).await,
            (None, true),
            "{failure:?}"
        );
        assert_eq!(
            library.book_digest(v1()).await,
            Some(pages(HOLDER_PAGES).as_bytes().to_vec()),
            "{failure:?}"
        );
    }
}

#[tokio::test]
async fn reads_a_newcomer_filed_while_the_holder_was_unreachable_again_into_its_own_book() {
    let library = Library::open("identity-unreachable-holder").await;
    let unplugged = Disk::holding(&[
        (HOLDER, Err(DigestFailure::Unreachable)),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
    ]);
    library.scan(&[library.holder()], &unplugged).await;
    library.seed_state(v1()).await;
    let provisional = library.scan(&[library.newcomer()], &unplugged).await;
    let cached = (
        library.file_digest(NEWCOMER).await,
        library.book_digest(v1()).await,
    );
    let holder_before = library.state_of(v1()).await;

    let listed = library.unsettled().await;
    let plugged_in = holding_two_contents();
    let read_again: Vec<_> = listed
        .iter()
        .map(|file| {
            library.book(
                SECOND_SERIES,
                file.location.to_str().unwrap(),
                MODIFIED_AT_MS,
            )
        })
        .collect();
    let verified = library.scan(&read_again, &plugged_in).await;

    assert_eq!(provisional, [v1()]);
    assert_eq!(cached, ((None, false), None));
    assert_eq!(
        listed,
        [UnsettledFile {
            root: library.root,
            location: PathBuf::from(NEWCOMER),
            book: v1(),
        }]
    );
    assert_eq!(verified, [split(OTHER_PAGES)]);
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
    assert_eq!(library.state_of(v1()).await, holder_before);
    let split_state = library.state_of(split(OTHER_PAGES)).await;
    assert!(split_state[..3].iter().all(Vec::is_empty));
    assert!(library.unsettled().await.is_empty());
}

#[tokio::test]
async fn reads_a_true_copy_filed_while_the_holder_was_unreachable_again_as_a_copy() {
    let library = Library::open("identity-unreachable-holder-copy").await;
    let unplugged = Disk::holding(&[
        (HOLDER, Err(DigestFailure::Unreachable)),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);
    library.scan(&[library.holder()], &unplugged).await;
    library.scan(&[library.newcomer()], &unplugged).await;
    let plugged_in = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);

    let verified = library.scan(&[library.newcomer()], &plugged_in).await;

    assert_eq!(verified, [v1()]);
    assert_eq!(
        library.book_digest(v1()).await,
        Some(pages(HOLDER_PAGES).as_bytes().to_vec())
    );
    assert!(library.unsettled().await.is_empty());
}

#[tokio::test]
async fn lists_no_file_whose_pair_was_remembered_as_damaged_or_unsupported() {
    for (holder, newcomer) in [
        (Ok(pages(HOLDER_PAGES)), Err(DigestFailure::Damaged)),
        (Ok(pages(HOLDER_PAGES)), Err(DigestFailure::Unsupported)),
        (Err(DigestFailure::Damaged), Ok(pages(OTHER_PAGES))),
    ] {
        let library = Library::open("identity-refused-unlisted").await;
        let disk = Disk::holding(&[(HOLDER, holder), (NEWCOMER, newcomer)]);
        library.scan(&[library.holder()], &disk).await;

        library.scan(&[library.newcomer()], &disk).await;

        assert!(
            library.unsettled().await.is_empty(),
            "{holder:?} {newcomer:?}"
        );
    }
}

#[tokio::test]
async fn lists_an_unreadable_newcomer_to_read_again() {
    let library = Library::open("identity-unreadable-listed").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Err(DigestFailure::Unreadable)),
    ]);
    library.scan(&[library.holder()], &disk).await;

    library.scan(&[library.newcomer()], &disk).await;

    let listed: Vec<PathBuf> = library
        .unsettled()
        .await
        .into_iter()
        .map(|file| file.location)
        .collect();
    assert_eq!(listed, [PathBuf::from(NEWCOMER)]);
}

#[tokio::test]
async fn lists_the_other_files_again_once_the_holder_is_read_with_changed_content() {
    let library = Library::open("identity-holder-changed").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Err(DigestFailure::Damaged)),
    ]);
    library.scan(&[library.holder()], &disk).await;
    library.scan(&[library.newcomer()], &disk).await;
    let before = library.unsettled().await;

    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let holder = library.scan(&[changed], &disk).await;

    let listed: Vec<PathBuf> = library
        .unsettled()
        .await
        .into_iter()
        .map(|file| file.location)
        .collect();
    assert!(before.is_empty());
    assert_eq!(holder, [v1()]);
    assert_eq!(listed, [PathBuf::from(NEWCOMER)]);
}

#[tokio::test]
async fn keeps_each_content_s_book_whichever_order_they_are_read_again() {
    let library = Library::open("identity-arrival-order").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.scan(&[library.newcomer()], &disk).await;

    let again = library
        .scan(
            &[
                library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS),
                library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS),
            ],
            &disk,
        )
        .await;

    assert_eq!(again, [split(OTHER_PAGES), v1()]);
    assert_eq!(library.book_at(HOLDER).await, v1());
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn recognises_a_split_book_whose_folder_was_renamed_as_the_same_book() {
    let library = Library::open("identity-renamed-split").await;
    let disk = renamed_split_disk();
    library
        .scan(
            &[library.in_folder(HOLDER), library.in_folder(NEWCOMER)],
            &disk,
        )
        .await;
    let series_before = library.series_id_of(split(OTHER_PAGES)).await;

    let renamed = rename_the_split_folder(&library, &disk).await;

    assert_eq!(renamed, ((true, false), 1));
    assert_eq!(library.book_at(RENAMED).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_id_of(split(OTHER_PAGES)).await,
        series_before
    );
    assert_eq!(library.book_at(HOLDER).await, v1());
}

#[tokio::test]
async fn recognises_a_split_book_whose_folder_was_renamed_once_its_holder_is_gone() {
    let library = Library::open("identity-renamed-split-holder-gone").await;
    let disk = renamed_split_disk();
    library
        .scan(
            &[library.in_folder(HOLDER), library.in_folder(NEWCOMER)],
            &disk,
        )
        .await;
    library.remove_file(HOLDER).await;
    let series_before = library.series_id_of(split(OTHER_PAGES)).await;

    let renamed = rename_the_split_folder(&library, &disk).await;

    assert_eq!(renamed, ((true, false), 1));
    assert_eq!(library.book_at(RENAMED).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_id_of(split(OTHER_PAGES)).await,
        series_before
    );
}

#[tokio::test]
async fn keeps_the_digests_learned_for_a_book_held_back_for_a_folder_rename() {
    let library = Library::open("identity-renamed-split-digests").await;
    let disk = renamed_split_disk();
    library
        .scan(
            &[library.in_folder(HOLDER), library.in_folder(NEWCOMER)],
            &disk,
        )
        .await;
    rename_the_split_folder(&library, &disk).await;
    library.remove_file(HOLDER).await;
    let unreadable = Disk::holding(&[(RENAMED, Err(DigestFailure::Unreadable))]);

    let changed = library.book(RENAMED_FOLDER, RENAMED, CHANGED_AT_MS);
    let after_failure = library.scan(&[changed], &unreadable).await;

    let digest = Some(pages(OTHER_PAGES).as_bytes().to_vec());
    assert_eq!(after_failure, [split(OTHER_PAGES)]);
    assert_eq!(library.book_digest(split(OTHER_PAGES)).await, digest);
}

#[tokio::test]
async fn keeps_the_digests_learned_for_a_book_held_back_for_a_later_batch() {
    let library = Library::open("identity-held-back-batch").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    let newcomer = library.newcomer();
    let learned = library
        .identify(std::slice::from_ref(&newcomer), &disk)
        .await;
    let mut held_back = BookIdentities::default();
    held_back.keep(&learned);

    library
        .store
        .record_rescan_batch(
            RescanBatch {
                scanned: vec![newcomer],
                identities: held_back,
                ..RescanBatch::default()
            },
            Arc::new(BTreeSet::new()),
        )
        .await
        .unwrap();

    let digest = Some(pages(OTHER_PAGES).as_bytes().to_vec());
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(
        library.book_digest(split(OTHER_PAGES)).await,
        digest.clone()
    );
    assert_eq!(library.file_digest(NEWCOMER).await, (digest, true));
}

#[tokio::test]
async fn files_a_moved_split_book_with_its_split_once_its_holder_is_gone() {
    let library = Library::open("identity-moved-split-holder-gone").await;
    let disk = renamed_split_disk();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(HOLDER).await;

    let moved = library.book(RENAMED_FOLDER, RENAMED, MODIFIED_AT_MS);
    let identities = library.identify(std::slice::from_ref(&moved), &disk).await;

    assert_eq!(
        identities.of(&moved.fingerprint, &moved.file),
        split(OTHER_PAGES)
    );
}

#[tokio::test]
async fn files_a_copy_of_a_split_book_with_its_split_once_its_holder_is_gone() {
    let library = Library::open("identity-split-copy-holder-gone").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (THIRD, Ok(pages(OTHER_PAGES))),
    ]);
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(HOLDER).await;

    let copy = library.scan(&[library.third()], &disk).await;

    assert_eq!(copy, [split(OTHER_PAGES)]);
    assert_eq!(library.book_at(THIRD).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn keeps_a_removed_split_book_out_once_its_holder_is_gone() {
    let library = Library::open("identity-removed-split-holder-gone").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_from_library(split(OTHER_PAGES)).await;
    library.remove_file(HOLDER).await;

    let identities = library.identify(&[library.newcomer()], &disk).await;

    let newcomer = library.newcomer();
    assert_eq!(
        identities.of(&newcomer.fingerprint, &newcomer.file),
        split(OTHER_PAGES)
    );
    assert!(identities.removed().contains(&split(OTHER_PAGES)));
}

#[tokio::test]
async fn files_every_content_of_a_batch_by_its_group_once_the_holder_s_file_is_gone() {
    let library = Library::open("identity-one-batch-holder-gone").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_file(HOLDER).await;
    let changed = library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS);

    let ids = library.scan(&[library.third(), changed], &disk).await;

    assert_eq!(ids, [split(THIRD_PAGES), split(OTHER_PAGES)]);
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
}

#[tokio::test]
async fn files_the_holder_s_overwritten_file_apart_from_the_copies_it_leaves() {
    let library = Library::open("identity-overwritten-holder").await;
    let copied = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);
    library
        .scan(&[library.holder(), library.newcomer()], &copied)
        .await;
    let overwritten = Disk::holding(&[
        (HOLDER, Ok(pages(THIRD_PAGES))),
        (NEWCOMER, Ok(pages(HOLDER_PAGES))),
    ]);

    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let ids = library.scan(&[changed], &overwritten).await;

    assert_eq!((ids, overwritten.reads()), (vec![split(THIRD_PAGES)], 1));
    assert_eq!(library.book_at(NEWCOMER).await, v1());
}

#[tokio::test]
async fn hashes_no_newcomer_while_the_holder_is_remembered_as_damaged() {
    let library = Library::open("identity-holder-damaged").await;
    let disk = Disk::holding(&[
        (HOLDER, Err(DigestFailure::Damaged)),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
    ]);
    library.scan(&[library.holder()], &disk).await;
    library.scan(&[library.newcomer()], &disk).await;
    let reads = disk.reads();

    let changed = library.book(SECOND_SERIES, NEWCOMER, CHANGED_AT_MS);
    let again = library.scan(&[changed], &disk).await;

    assert_eq!((reads, again, disk.reads() - reads), (1, vec![v1()], 0));
    assert_eq!(library.file_digest(HOLDER).await, (None, true));
}

#[tokio::test]
async fn invariant_a_file_that_now_holds_another_book_marks_nothing_and_holds_nothing() {
    let library = Library::open("identity-holder-overwritten").await;
    let disk = Disk::holding(&[
        (HOLDER, Err(DigestFailure::HoldsAnotherBook)),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
    ]);
    library.scan(&[library.holder()], &disk).await;

    let newcomer = library.scan(&[library.newcomer()], &disk).await;

    assert_eq!((newcomer, disk.reads()), (vec![v1()], 1));
    assert_eq!(library.book_digest(v1()).await, None);
    assert_eq!(library.file_digest(HOLDER).await, (None, false));
    assert_eq!(library.file_digest(NEWCOMER).await, (None, false));
    assert!(library.unsettled().await.is_empty());
}

#[tokio::test]
async fn invariant_a_second_file_still_holding_the_book_is_compared_once_the_first_is_passed_over()
{
    for (newcomer_pages, expected) in [(HOLDER_PAGES, v1()), (OTHER_PAGES, split(OTHER_PAGES))] {
        let library = Library::open("identity-second-holder").await;
        let unplugged = Disk::default();
        library.scan(&[library.holder()], &unplugged).await;
        library.scan(&[library.third()], &unplugged).await;
        let disk = Disk::holding(&[
            (HOLDER, Err(DigestFailure::HoldsAnotherBook)),
            (THIRD, Ok(pages(HOLDER_PAGES))),
            (NEWCOMER, Ok(pages(newcomer_pages))),
        ]);

        let newcomer = library.scan(&[library.newcomer()], &disk).await;

        assert_eq!(newcomer, [expected]);
        assert_eq!(
            library.book_digest(v1()).await,
            Some(pages(HOLDER_PAGES).as_bytes().to_vec())
        );
    }
}

#[tokio::test]
async fn moves_content_out_of_a_shared_id_marked_with_another_book_s_to_an_id_of_its_own() {
    let library = Library::open("identity-wrongly-marked").await;
    let disk = holding_two_contents();
    library.scan(&[library.holder()], &disk).await;
    library.mark(v1(), THIRD_PAGES).await;

    let again = library.scan(&[library.newcomer()], &disk).await;
    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let holder = library.scan(&[changed], &disk).await;

    assert_eq!(again, [split(OTHER_PAGES)]);
    assert_eq!(holder, [split(HOLDER_PAGES)]);
}

#[tokio::test]
async fn invariant_renumbering_a_thousand_files_looks_into_one_file_a_batch() {
    let library = Library::open("identity-renumbered-cost").await;
    let volume = |place: u32, content: u32, modified_at_ms| {
        let mut book = library.book(
            FIRST_SERIES,
            &format!("{FIRST_SERIES}/v{place:04}.cbz"),
            modified_at_ms,
        );
        book.fingerprint = Fingerprint::pmf1([ImageEntry {
            crc32: content,
            size: 1,
        }])
        .unwrap();
        book
    };
    let first: Vec<_> = (0..=RENUMBERED)
        .map(|number| volume(number, number, MODIFIED_AT_MS))
        .collect();
    library.scan(&first, &Disk::default()).await;
    let on_disk = Disk::holding(&[]).answering(DigestFailure::HoldsAnotherBook);
    let renumbered: Vec<_> = (0..RENUMBERED)
        .map(|number| volume(number, number + 1, CHANGED_AT_MS))
        .collect();

    let mut filed = Vec::new();
    for batch in renumbered.chunks(FILES_IN_A_BATCH) {
        filed.extend(library.scan(batch, &on_disk).await);
    }

    let kept: Vec<_> = renumbered
        .iter()
        .map(|book| BookId::local(&book.fingerprint))
        .collect();
    assert_eq!(filed, kept);
    assert_eq!(on_disk.reads(), renumbered.len().div_ceil(FILES_IN_A_BATCH));
}

#[tokio::test]
async fn decodes_no_newcomer_while_the_holder_is_unreachable() {
    let library = Library::open("identity-holder-unplugged").await;
    let disk = Disk::holding(&[
        (HOLDER, Err(DigestFailure::Unreachable)),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
    ]);
    library.scan(&[library.holder()], &disk).await;

    let first = library.scan(&[library.newcomer()], &disk).await;
    let again = library.scan(&[library.newcomer()], &disk).await;

    assert_eq!((first, again, disk.reads()), (vec![v1()], vec![v1()], 2));
    assert_eq!(library.unsettled().await.len(), 1);
}

#[tokio::test]
async fn restoring_a_removed_book_keeps_its_digest_so_only_its_own_content_takes_version_one() {
    let library = Library::open("identity-restored-holder").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_from_library(v1()).await;

    library.restore(v1()).await;
    let identities = library
        .identify(&[library.holder(), library.third()], &disk)
        .await;

    let (holder, third) = (library.holder(), library.third());
    assert_eq!(library.kept_pages().await.len(), 1);
    assert_eq!(identities.of(&holder.fingerprint, &holder.file), v1());
    assert_eq!(
        identities.of(&third.fingerprint, &third.file),
        split(THIRD_PAGES)
    );
}

#[tokio::test]
async fn invariant_version_one_keeps_one_content_while_state_under_it_remains() {
    let library = Library::open("identity-invariant-version-one").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.seed_state(v1()).await;
    library.remove_file(HOLDER).await;
    let state_left = library.state_of(v1()).await;

    let third = library.scan(&[library.third()], &disk).await;
    let returned = library.scan(&[library.holder()], &disk).await;

    assert_eq!(third, [split(THIRD_PAGES)]);
    assert_eq!(returned, [v1()]);
    assert_eq!(
        library.book_digest(v1()).await,
        Some(pages(HOLDER_PAGES).as_bytes().to_vec())
    );
    let state_now = library.state_of(v1()).await;
    for table in [0, 1, 2, 4, 5] {
        assert_eq!(state_now[table], state_left[table]);
    }
    assert_eq!(state_now[0].len(), 1);
}

fn renamed_split_disk() -> Disk {
    Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (RENAMED, Ok(pages(OTHER_PAGES))),
    ])
}

async fn rename_the_split_folder(library: &Library, disk: &Disk) -> ((bool, bool), usize) {
    let renamed_book = library.in_folder(RENAMED);
    let learned = library
        .identify(std::slice::from_ref(&renamed_book), disk)
        .await;
    let mut identities = BookIdentities::default();
    identities.keep(&learned);
    let root = library.root;
    let renamed = library
        .store
        .database()
        .write(move |transaction| {
            let folders =
                BTreeSet::from([PathBuf::from(FIRST_SERIES), PathBuf::from(RENAMED_FOLDER)]);
            let scan = SeriesFolderScan {
                root,
                book_counts: folders.iter().map(|folder| (folder.clone(), 1)).collect(),
                folders: folders.clone(),
                unreadable_folders: Vec::new(),
                folder_ids: BTreeSet::from([renamed_book.series.id()]),
            };
            let proof = scan.prepare_rename_proof(transaction, &[PathBuf::from(NEWCOMER)])?;
            let may_move = (proof.may_move(split(OTHER_PAGES)), proof.may_move(v1()));
            let placements =
                record_verified_move_details(transaction, vec![renamed_book], &identities)?;
            let (folders_renamed, _) =
                proof.resolve_placements(placements, &BTreeSet::new(), &identities);
            for renamed in &folders_renamed {
                record_renamed_folder(transaction, renamed, &folders, &identities)?;
            }
            Ok((may_move, folders_renamed.len()))
        })
        .await;
    library.remove_file(NEWCOMER).await;
    renamed.unwrap()
}

#[tokio::test]
async fn invariant_one_content_never_holds_two_book_ids() {
    let library = Library::open("identity-invariant-one-content").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    let overwritten = Disk::holding(&[(HOLDER, Ok(pages(OTHER_PAGES)))]);

    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let moved = library.scan(&[changed], &overwritten).await;

    assert_eq!(moved, [split(OTHER_PAGES)]);
    assert!(library.contents_with_two_books().await.is_empty());
}

#[tokio::test]
async fn invariant_no_existing_book_id_is_rewritten() {
    let library = Library::open("identity-invariant-no-rewrite").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    let before = library.book_digests().await;
    let overwritten = Disk::holding(&[(HOLDER, Ok(pages(THIRD_PAGES)))]);

    let changed = library.book(FIRST_SERIES, HOLDER, CHANGED_AT_MS);
    let moved = library.scan(&[changed], &overwritten).await;
    let holder_content = Disk::holding(&[(THIRD, Ok(pages(HOLDER_PAGES)))]);
    let returned = library.scan(&[library.third()], &holder_content).await;

    let after = library.book_digests().await;
    assert_eq!((moved, returned), (vec![split(THIRD_PAGES)], vec![v1()]));
    for (book, digest) in &before {
        if let Some(now) = after.get(book) {
            assert_eq!(now, digest, "{book}");
        }
    }
}

#[tokio::test]
async fn invariant_version_one_stays_with_its_content_after_a_provisional_newcomer() {
    let library = Library::open("identity-invariant-provisional-newcomer").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.seed_state(v1()).await;
    library.remove_file(HOLDER).await;
    let third_unreachable = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (THIRD, Err(DigestFailure::Unreachable)),
    ]);
    let provisional = library.scan(&[library.third()], &third_unreachable).await;

    let returned = library.scan(&[library.holder()], &third_unreachable).await;
    let settled = library.scan(&[library.third()], &disk).await;

    assert_eq!(provisional, [v1()]);
    assert_eq!(returned, [v1()]);
    assert_eq!(settled, [split(THIRD_PAGES)]);
    assert_eq!(
        library.book_digest(v1()).await,
        Some(pages(HOLDER_PAGES).as_bytes().to_vec())
    );
    assert_eq!(library.state_of(v1()).await[0].len(), 1);
}
