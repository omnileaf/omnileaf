mod identity_support;
mod support;

use std::{collections::BTreeSet, path::PathBuf};

use identity_support::{
    CHANGED_AT_MS, Disk, FIRST_SERIES, HOLDER, HOLDER_PAGES, Library, NEWCOMER, OTHER_PAGES,
    RENAMED, RENAMED_FOLDER, SECOND_SERIES, THIRD, THIRD_PAGES, THIRD_SERIES, holding_two_contents,
    pages, split, v1,
};
use omnileaf_db::catalog::{
    DigestFailure, SeriesFolderScan, record_renamed_folder, record_verified_move_details,
};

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
async fn an_unreadable_newcomer_is_filed_provisionally_and_tried_again_on_its_next_read() {
    let library = Library::open("identity-unreadable").await;
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Err(DigestFailure::Unreadable)),
    ]);
    library.scan(&[library.holder()], &disk).await;

    let first = library.scan(&[library.newcomer()], &disk).await;
    let second = library.scan(&[library.newcomer()], &disk).await;

    assert_eq!((first, second, disk.reads()), (vec![v1()], vec![v1()], 2));
    assert_eq!(library.file_digest(NEWCOMER).await, (None, false));
    assert_eq!(library.file_digest(HOLDER).await, (None, false));
    assert_eq!(library.book_digest(v1()).await, None);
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
        assert_eq!((reads_unchanged, changed), (1, vec![v1()]), "{failure:?}");
        assert_eq!(disk.reads(), 2, "{failure:?}");
        assert_eq!(
            library.file_digest(NEWCOMER).await,
            (None, true),
            "{failure:?}"
        );
        assert_eq!(library.book_digest(v1()).await, None, "{failure:?}");
    }
}

#[tokio::test]
async fn files_the_newcomer_provisionally_while_the_holder_is_unreachable_and_verifies_it_later() {
    let library = Library::open("identity-unreachable-holder").await;
    let unplugged = Disk::holding(&[
        (HOLDER, Err(DigestFailure::Unreachable)),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
    ]);
    library.scan(&[library.holder()], &unplugged).await;

    let provisional = library.scan(&[library.newcomer()], &unplugged).await;
    let cached = (
        library.file_digest(NEWCOMER).await,
        library.book_digest(v1()).await,
    );
    let plugged_in = holding_two_contents();
    let verified = library.scan(&[library.newcomer()], &plugged_in).await;

    assert_eq!(provisional, [v1()]);
    assert_eq!(cached, ((None, false), None));
    assert_eq!(
        (verified, plugged_in.reads()),
        (vec![split(OTHER_PAGES)], 2)
    );
    assert_eq!(library.book_at(NEWCOMER).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_title_of(split(OTHER_PAGES)).await,
        SECOND_SERIES
    );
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
    let disk = Disk::holding(&[
        (HOLDER, Ok(pages(HOLDER_PAGES))),
        (NEWCOMER, Ok(pages(OTHER_PAGES))),
        (RENAMED, Ok(pages(OTHER_PAGES))),
    ]);
    library
        .scan(
            &[library.in_folder(HOLDER), library.in_folder(NEWCOMER)],
            &disk,
        )
        .await;
    let series_before = library.series_id_of(split(OTHER_PAGES)).await;
    let renamed_book = library.in_folder(RENAMED);
    let identities = library
        .identify(std::slice::from_ref(&renamed_book), &disk)
        .await;
    let root = library.root;

    let (may_move, renames) = library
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
        .await
        .unwrap();
    library.remove_file(NEWCOMER).await;

    assert_eq!((may_move, renames), ((true, false), 1));
    assert_eq!(library.book_at(RENAMED).await, split(OTHER_PAGES));
    assert_eq!(
        library.series_id_of(split(OTHER_PAGES)).await,
        series_before
    );
    assert_eq!(library.book_at(HOLDER).await, v1());
}

#[tokio::test]
async fn restoring_a_removed_book_forgets_its_digest() {
    let library = Library::open("identity-restored-holder").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_from_library(v1()).await;
    let kept = library.removed_pages().await;

    library.restore(v1()).await;

    assert_eq!(kept.len(), 1);
    assert!(library.removed_pages().await.is_empty());
}

#[tokio::test]
async fn removing_a_book_again_keeps_only_the_digest_it_holds_then() {
    let library = Library::open("identity-removed-again").await;
    let disk = holding_two_contents();
    library
        .scan(&[library.holder(), library.newcomer()], &disk)
        .await;
    library.remove_from_library(v1()).await;
    library.restore(v1()).await;
    library.remove_file(NEWCOMER).await;
    library.scan(&[library.holder()], &disk).await;

    library.remove_from_library(v1()).await;
    let identities = library.identify(&[library.third()], &disk).await;

    let third = library.third();
    assert!(library.removed_pages().await.is_empty());
    assert_eq!(identities.of(&third.fingerprint, &third.file), v1());
    assert!(identities.removed().contains(&v1()));
}
