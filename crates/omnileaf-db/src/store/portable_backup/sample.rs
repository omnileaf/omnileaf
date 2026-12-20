use omnileaf_sync_proto::{BookId, CategoryId, Fingerprint, ImageEntry, SeriesId, TagId};

use super::model::{
    Bookmark, Category, CategoryMember, FolderHint, FolderKind, HiddenBook, History, LibraryData,
    Preferences, Reading, SeriesEdit, Session, Tag, TagMember,
};
use crate::{
    Error,
    adult_content::{AdultTreatment, StoredAdultContent},
    catalog::{
        Inclusion, NewBook, NewSeries, PersonRole, SeriesFilter, SeriesListing, SeriesOrder,
        SeriesSort, SortDirection, add_book, add_series,
    },
    library_tabs::{StoredTab, TabPlace},
    library_view::{LibraryDisplay, LibraryGrouping, OnCovers, StoredLibraryView},
    store::{EditedPerson, SeriesEdits, Store},
};

pub(super) const BOOKS_PER_SERIES: u32 = 10;
const DAY_MS: i64 = 86_400_000;
const FIRST_DAY_MS: i64 = 1_727_000_000_000;

/// A seeded generator, so every run invents the same library.
struct Invented(u64);

impl Invented {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, limit: u64) -> u64 {
        self.next() % limit
    }

    fn chance(&mut self, percent: u64) -> bool {
        self.below(100) < percent
    }
}

pub(super) fn book(series: u32, number: u32) -> BookId {
    BookId::local(&fingerprint(series, number))
}

fn fingerprint(series: u32, number: u32) -> Fingerprint {
    Fingerprint::pmf1([ImageEntry {
        crc32: series * BOOKS_PER_SERIES + number,
        size: 1,
    }])
    .unwrap()
}

fn series_name(series: u32) -> String {
    format!("Sample Series {series:05}")
}

pub(super) fn series(series: u32) -> SeriesId {
    SeriesId::local(&series_name(series)).unwrap()
}

fn page_count(invented: &mut Invented) -> u32 {
    if invented.chance(50) {
        20 + u32::try_from(invented.below(30)).unwrap()
    } else {
        150 + u32::try_from(invented.below(80)).unwrap()
    }
}

/// Invents a library's data as a person's would look: some books started and most of those finished, a few sessions each, a few bookmarks, and labels on most series.
pub(super) fn invented_library(series_count: u32) -> LibraryData {
    let mut invented = Invented(0x9E37_79B9_7F4A_7C15);
    let mut data = LibraryData {
        history: Some(History::default()),
        removed: Some(Vec::new()),
        ..LibraryData::default()
    };
    let history = data.history.get_or_insert_default();
    for series_number in 0..series_count {
        for number in 0..BOOKS_PER_SERIES {
            let book = book(series_number, number);
            let pages = page_count(&mut invented);
            if invented.chance(40) {
                let is_finished = invented.chance(70);
                let at = if is_finished {
                    pages - 1
                } else {
                    u32::try_from(invented.below(u64::from(pages))).unwrap()
                };
                data.reading.push(Reading {
                    book,
                    position: Some(at),
                    furthest: Some(at),
                    read: is_finished.then_some(true),
                });
                let sessions = 1 + invented.below(5);
                let mut page = 0;
                for session in 0..sessions {
                    let started_at_ms = FIRST_DAY_MS
                        + i64::try_from(invented.below(700)).unwrap() * DAY_MS
                        + i64::try_from(session).unwrap() * 3_600_000;
                    let reached = if session + 1 == sessions {
                        at
                    } else {
                        at.min(page + 1 + u32::try_from(invented.below(40)).unwrap())
                    };
                    history.sessions.push(Session {
                        book,
                        started_at_ms,
                        ended_at_ms: started_at_ms
                            + 600_000
                            + i64::try_from(invented.below(3_000_000)).unwrap(),
                        utc_offset_minutes: 60,
                        first_page: Some(page),
                        page: reached,
                        page_count: pages,
                    });
                    page = reached;
                }
                if invented.chance(2) {
                    history.hidden.push(HiddenBook {
                        book,
                        hidden_at_ms: FIRST_DAY_MS + 800 * DAY_MS,
                    });
                }
            } else if invented.chance(2) {
                data.removed.get_or_insert_default().push(book);
            }
            if invented.chance(3) {
                for page in [3, 11] {
                    data.bookmarks.push(Bookmark { book, page });
                }
            }
        }
    }
    history.cleared_at_ms = Some(FIRST_DAY_MS + 30 * DAY_MS);
    history
        .sessions
        .sort_by_key(|session| session.started_at_ms);
    history.hidden.sort_by_key(|hidden| hidden.book);
    data.reading.sort_by_key(|reading| reading.book);
    data.bookmarks
        .sort_by_key(|bookmark| (bookmark.book, bookmark.page));
    data.removed.get_or_insert_default().sort_unstable();
    label(&mut data, &mut invented, series_count);
    data.folders = vec![
        FolderHint {
            kind: FolderKind::Home,
            name: "Omnileaf".into(),
            place: "Internal storage".into(),
        },
        FolderHint {
            kind: FolderKind::Linked,
            name: "Sample Comics".into(),
            place: "Sample Card".into(),
        },
    ];
    data.preferences = preferences(data.categories.first().map(|category| category.id));
    data
}

fn label(data: &mut LibraryData, invented: &mut Invented, series_count: u32) {
    data.categories = (0..12_u64)
        .map(|number| {
            let name = format!("Sample Shelf {number:02}");
            Category {
                id: CategoryId::from_name(&name).unwrap(),
                name,
                order: (number + 1) * 1000,
            }
        })
        .collect();
    data.tags = (0..14)
        .map(|number| {
            let name = format!("Sample Tag {number:02}");
            Tag {
                id: TagId::from_name(&name).unwrap(),
                name,
            }
        })
        .collect();
    for series_number in 0..series_count {
        let series = series(series_number);
        if invented.chance(70) {
            let category = data.categories[usize::try_from(invented.below(12)).unwrap()].id;
            data.category_members
                .push(CategoryMember { series, category });
        }
        if invented.chance(30) {
            for _ in 0..=invented.below(2) {
                let tag = data.tags[usize::try_from(invented.below(14)).unwrap()].id;
                data.tag_members.push(TagMember { series, tag });
            }
        }
        if invented.chance(2) {
            data.series_edits.push(SeriesEdit {
                series,
                edits: SeriesEdits {
                    title: Some(format!("Sample Title {series_number:05}")),
                    summary: Some("An invented summary.\nOn two lines.".into()),
                    people: Some(vec![
                        EditedPerson {
                            name: "Sample Writer".into(),
                            roles: vec![PersonRole::Writer],
                        },
                        EditedPerson {
                            name: "Sample Artist".into(),
                            roles: vec![PersonRole::Penciller, PersonRole::Translator],
                        },
                    ]),
                    tags: Some(vec!["Sample Genre".into()]),
                    is_adult: invented.chance(50),
                }
                .normalized(),
            });
        }
    }
    data.categories.sort_by_key(|category| category.id);
    data.tags.sort_by_key(|tag| tag.id);
    data.category_members
        .sort_by_key(|member| (member.series, member.category));
    data.tag_members
        .sort_by_key(|member| (member.series, member.tag));
    data.tag_members.dedup();
    data.series_edits.sort_by_key(|edit| edit.series);
}

fn preferences(first_category: Option<CategoryId>) -> Preferences {
    Preferences {
        view: Some(StoredLibraryView {
            display: LibraryDisplay::Compact,
            group_by: LibraryGrouping::Category,
            shows_category_tabs: true,
            phone_covers_per_row: 3,
            tablet_covers_per_row: 5,
            desktop_covers_per_row: 8,
            fits_covers_to_width: true,
            stacks_series_covers: false,
            shows_item_counts: true,
            shows_continue_row: true,
            on_covers: OnCovers {
                shows_unread_count: true,
                shows_volume_and_chapter_counts: false,
                shows_downloaded: true,
                shows_language: false,
                shows_reading_progress: true,
                shows_continue_button: false,
            },
        }),
        listing: Some(SeriesListing {
            sort: SeriesSort {
                order: SeriesOrder::TimeLeft,
                direction: SortDirection::Ascending,
            },
            filter: SeriesFilter {
                unread: Inclusion::Any,
                started: Inclusion::Only,
                finished: Inclusion::Hide,
                ..SeriesFilter::NONE
            },
        }),
        adult_content: Some(StoredAdultContent {
            treatment: AdultTreatment::Hide,
            counts_age_ratings: true,
        }),
        tabs: first_category
            .map(|category| TabPlace {
                tab: StoredTab::Category(category.to_string()),
                is_hidden: false,
            })
            .into_iter()
            .chain([
                TabPlace {
                    tab: StoredTab::All,
                    is_hidden: false,
                },
                TabPlace {
                    tab: StoredTab::NewChapters,
                    is_hidden: true,
                },
            ])
            .collect(),
        hidden_file_types: vec!["cbr".into(), "pdf".into()],
    }
}

/// Files every invented series and book in the catalogue, as a scan would have.
pub(super) async fn seed_catalogue(store: &Store, series_count: u32) -> Result<(), Error> {
    store
        .database()
        .write(move |transaction| {
            for series_number in 0..series_count {
                let series = NewSeries::local(&series_name(series_number), 1).unwrap();
                add_series(transaction, &series)?;
                for number in 0..BOOKS_PER_SERIES {
                    add_book(
                        transaction,
                        &NewBook {
                            fingerprint: fingerprint(series_number, number),
                            series: series.id(),
                            title: format!("Volume {:02}", number + 1),
                            added_at_ms: 1,
                            page_count: Some(240),
                            numbering: None,
                            name_language: None,
                        },
                    )?;
                }
            }
            Ok(())
        })
        .await
}
