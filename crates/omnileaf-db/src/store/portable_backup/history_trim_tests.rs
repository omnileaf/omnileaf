use super::{
    ExportLimits, ExportedBackup, FORMAT_LIMITS, HistoryLeftOut, PortableBackup,
    format_tests::{making, restored, store_on},
    framing::MAGIC,
    model::{History, LibraryData, Session},
    sample::{book, invented_library, seed_catalogue},
    v2::{self, test_sealing::password, test_stream},
};
use crate::{
    Error,
    adult_content::AdultHiding,
    catalog::{PageRequest, PageSize},
    history::{HistoryOf, NumberedNames, history_page},
    scratch::ScratchLibrary,
    store::Store,
};

const FIRST_START_MS: i64 = 1_727_000_000_000;
const HOUR_MS: i64 = 3_600_000;

/// Sessions an hour apart over the first three invented series' books, the oldest first.
fn sessions(count: usize) -> Vec<Session> {
    (0..count)
        .map(|index| {
            let number = u32::try_from(index).unwrap();
            let started_at_ms = FIRST_START_MS + i64::from(number) * HOUR_MS;
            Session {
                book: book(number % 3, number % 10),
                started_at_ms,
                ended_at_ms: started_at_ms + 600_000,
                utc_offset_minutes: 60,
                first_page: Some(0),
                page: 5,
                page_count: 240,
            }
        })
        .collect()
}

fn library_with(sessions: Vec<Session>, cleared_at_ms: Option<i64>) -> LibraryData {
    LibraryData {
        history: Some(History {
            sessions,
            hidden: Vec::new(),
            cleared_at_ms,
        }),
        ..invented_library(3)
    }
}

async fn store_holding(name: &str, data: &LibraryData) -> (ScratchLibrary, Store) {
    let folder = ScratchLibrary::new(name);
    let store = store_on(&folder);
    seed_catalogue(&store, 3).await.unwrap();
    restored(&store, data).await;
    (folder, store)
}

async fn export_within(
    store: &Store,
    limits: ExportLimits,
) -> Result<ExportedBackup<Vec<u8>>, Error> {
    store
        .export_with(
            making(true),
            Vec::new(),
            limits,
            |data, header, out, budget| v2::write_within(data, header, out, budget).map(drop),
        )
        .await
}

const fn most_sessions(most_sessions: usize) -> ExportLimits {
    ExportLimits {
        most_sessions,
        budget: FORMAT_LIMITS.budget,
    }
}

fn history_of(file: &[u8]) -> History {
    PortableBackup::parse(file).unwrap().data.history.unwrap()
}

#[test]
fn an_export_trims_to_the_format_s_own_limits() {
    assert_eq!(FORMAT_LIMITS.most_sessions, v2::limits::MOST_SESSIONS);
    assert_eq!(FORMAT_LIMITS.budget, v2::limits::MOST_DECOMPRESSED_BYTES);
}

#[tokio::test]
async fn keeps_every_session_at_the_cap_and_says_nothing_was_left_out() {
    let all = sessions(12);
    let (_folder, store) = store_holding("trim-at-cap", &library_with(all.clone(), None)).await;

    let exported = export_within(&store, most_sessions(12)).await.unwrap();

    assert_eq!(exported.history_left_out, None);
    let history = history_of(&exported.out);
    assert_eq!(history.sessions, all);
    assert_eq!(history.cleared_at_ms, None);
}

#[tokio::test]
async fn one_past_the_cap_leaves_out_the_oldest_and_clears_history_just_before_the_oldest_kept() {
    let all = sessions(13);
    let (_folder, store) = store_holding("trim-one-past", &library_with(all.clone(), None)).await;

    let exported = export_within(&store, most_sessions(12)).await.unwrap();

    assert_eq!(
        exported.history_left_out,
        Some(HistoryLeftOut {
            sessions: 1,
            kept_from_ms: Some(all[1].started_at_ms),
        })
    );
    let history = history_of(&exported.out);
    assert_eq!(history.sessions, all[1..]);
    assert_eq!(history.cleared_at_ms, Some(all[1].started_at_ms - 1));
}

#[tokio::test]
async fn far_past_the_cap_keeps_the_newest_and_a_later_clear_stays() {
    let all = sessions(200);
    let later_clear = all[195].started_at_ms;
    let (_folder, store) = store_holding("trim-far-past", &library_with(all.clone(), None)).await;
    let (_cleared_folder, cleared) = store_holding(
        "trim-far-past-cleared",
        &library_with(all.clone(), Some(later_clear)),
    )
    .await;

    let exported = export_within(&store, most_sessions(12)).await.unwrap();
    let after_clear = export_within(&cleared, most_sessions(12)).await.unwrap();

    assert_eq!(
        exported.history_left_out,
        Some(HistoryLeftOut {
            sessions: 188,
            kept_from_ms: Some(all[188].started_at_ms),
        })
    );
    let history = history_of(&exported.out);
    assert_eq!(history.sessions, all[188..]);
    assert_eq!(history.cleared_at_ms, Some(all[188].started_at_ms - 1));
    assert_eq!(
        history_of(&after_clear.out).cleared_at_ms,
        Some(later_clear)
    );
}

#[tokio::test]
async fn two_exports_of_one_library_trim_the_same_sessions() {
    let mut all = sessions(40);
    let tied_start = all[0].started_at_ms + 7 * HOUR_MS;
    for session in &mut all[10..20] {
        session.started_at_ms = tied_start;
        session.ended_at_ms = session.started_at_ms + 60_000;
    }
    all.sort_by_key(|session| session.started_at_ms);
    let (_folder, store) = store_holding("trim-twice", &library_with(all, None)).await;

    let first = export_within(&store, most_sessions(25)).await.unwrap();
    let second = export_within(&store, most_sessions(25)).await.unwrap();

    assert_eq!(first.history_left_out, second.history_left_out);
    assert_eq!(first.out, second.out);
}

async fn listed(
    store: &Store,
    of: HistoryOf,
    size: u16,
) -> Vec<(omnileaf_sync_proto::BookId, i64)> {
    let request = PageRequest {
        after: None,
        size: PageSize::try_from(size).unwrap(),
    };
    store
        .database()
        .read(move |connection| history_page(connection, &of, &request, AdultHiding::default()))
        .await
        .unwrap()
        .items
        .into_iter()
        .map(|entry| (entry.book, entry.started_at_ms))
        .collect()
}

#[tokio::test]
async fn a_restore_of_a_trimmed_file_shows_the_history_the_person_had_for_the_kept_span() {
    let all = sessions(200);
    let kept_from = all[188].started_at_ms;
    let (_source_folder, source) =
        store_holding("trim-history-source", &library_with(all, None)).await;
    let exported = export_within(&source, most_sessions(12)).await.unwrap();
    let destination_folder = ScratchLibrary::new("trim-history-destination");
    let destination = store_on(&destination_folder);
    seed_catalogue(&destination, 3).await.unwrap();

    destination
        .restore_backup(PortableBackup::parse(&exported.out).unwrap())
        .await
        .unwrap();

    let books = HistoryOf::Books {
        matching: String::new(),
        names: NumberedNames::default(),
    };
    let had: Vec<_> = listed(&source, books.clone(), 200)
        .await
        .into_iter()
        .filter(|(_, started)| *started >= kept_from)
        .collect();
    assert!(had.len() >= 10, "{}", had.len());
    assert_eq!(listed(&destination, books, 200).await, had);
    assert_eq!(
        listed(&destination, HistoryOf::Everything, 200).await,
        listed(&source, HistoryOf::Everything, 12).await
    );
}

#[tokio::test]
async fn sessions_past_the_byte_budget_are_left_out_the_oldest_first() {
    let all = sessions(300);
    let (_folder, store) = store_holding("trim-budget", &library_with(all.clone(), None)).await;
    let whole = export_within(&store, FORMAT_LIMITS).await.unwrap().out;
    let whole_bytes = u64::try_from(test_stream::records_of(&whole).len()).unwrap();
    let budget = whole_bytes - 1_000;

    let exported = export_within(
        &store,
        ExportLimits {
            most_sessions: FORMAT_LIMITS.most_sessions,
            budget,
        },
    )
    .await
    .unwrap();

    let left_out = exported.history_left_out.unwrap();
    let left = usize::try_from(left_out.sessions).unwrap();
    let fewest = v2::oldest_sessions_holding(&all, 1_000);
    assert!(
        (fewest..=fewest + 2).contains(&left),
        "{left_out:?}, {fewest}"
    );
    assert_eq!(left_out.kept_from_ms, Some(all[left].started_at_ms));
    assert!(u64::try_from(test_stream::records_of(&exported.out).len()).unwrap() <= budget);
    let (_, data) = v2::read_within(&exported.out[MAGIC.len() + 1..], None, budget).unwrap();
    let history = data.history.unwrap();
    assert_eq!(history.sessions, all[left..]);
    assert_eq!(history.cleared_at_ms, Some(all[left].started_at_ms - 1));
}

#[tokio::test]
async fn a_library_past_the_budget_without_its_sessions_is_still_refused() {
    let (_folder, store) =
        store_holding("trim-budget-refused", &library_with(sessions(30), None)).await;

    let refused = export_within(
        &store,
        ExportLimits {
            most_sessions: FORMAT_LIMITS.most_sessions,
            budget: 300,
        },
    )
    .await;

    assert!(matches!(refused, Err(Error::PortableBackupTooLarge)));
}

#[tokio::test]
async fn sessions_sharing_a_start_at_the_cut_are_left_out_in_the_order_they_were_stored() {
    let mut all = sessions(14);
    all[2].started_at_ms = all[1].started_at_ms;
    all[2].ended_at_ms = all[2].started_at_ms + 600_000;
    let (_folder, store) = store_holding("trim-tie", &library_with(all.clone(), None)).await;

    let exported = export_within(&store, most_sessions(12)).await.unwrap();

    assert_ne!(all[1].book, all[2].book);
    assert_eq!(
        exported.history_left_out,
        Some(HistoryLeftOut {
            sessions: 2,
            kept_from_ms: Some(all[1].started_at_ms),
        })
    );
    let history = history_of(&exported.out);
    assert_eq!(history.sessions, all[2..]);
    assert_eq!(history.cleared_at_ms, Some(all[1].started_at_ms - 1));
}

#[tokio::test]
async fn a_sealed_export_trims_as_a_plain_one_does_and_restores_the_same_history() {
    let all = sessions(200);
    let kept_from = all[188].started_at_ms;
    let (_source_folder, source) =
        store_holding("trim-sealed-source", &library_with(all, None)).await;
    let plain = export_within(&source, most_sessions(12)).await.unwrap();
    let sealing = password("sample password");
    let sealed = source
        .export_with(
            making(true),
            Vec::new(),
            most_sessions(12),
            move |data, header, out, budget| {
                v2::write_sealed(data, header, &sealing, out, budget).map(drop)
            },
        )
        .await
        .unwrap();
    let destination_folder = ScratchLibrary::new("trim-sealed-destination");
    let destination = store_on(&destination_folder);
    seed_catalogue(&destination, 3).await.unwrap();

    let opened =
        PortableBackup::read_with_password(&sealed.out[..], &password("sample password")).unwrap();
    assert_eq!(sealed.history_left_out, plain.history_left_out);
    assert_eq!(opened.data, PortableBackup::parse(&plain.out).unwrap().data);
    destination.restore_backup(opened).await.unwrap();

    let books = HistoryOf::Books {
        matching: String::new(),
        names: NumberedNames::default(),
    };
    let had: Vec<_> = listed(&source, books.clone(), 200)
        .await
        .into_iter()
        .filter(|(_, started)| *started >= kept_from)
        .collect();
    assert_eq!(listed(&destination, books, 200).await, had);
    assert_eq!(
        listed(&destination, HistoryOf::Everything, 200).await,
        listed(&source, HistoryOf::Everything, 12).await
    );
}
