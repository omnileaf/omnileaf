use omnileaf_sync_proto::norm;
use rusqlite::{Connection, ToSql};

use crate::{
    Error,
    catalog::value_list::{delimited_list, json_list},
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SeriesListing {
    pub sort: SeriesSort,
    pub filter: SeriesFilter,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SeriesSort {
    pub order: SeriesOrder,
    pub direction: SortDirection,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SeriesOrder {
    Title,
    DateAdded,
    LastRead,
    LastUpdated,
    UnreadCount,
    TimeLeft,
}

/// Ascending lists titles from A to Z, series added, updated or read longest ago first with those never read before them, the fewest unread books first, and the fewest pages left first with those whose pages aren't all counted last.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SortDirection {
    Ascending,
    Descending,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SeriesFilter {
    /// Holds a book not marked read.
    pub unread: Inclusion,
    /// Holds a book opened, or marked read.
    pub started: Inclusion,
    /// Has every book marked read.
    pub finished: Inclusion,
    pub last_read_before_ms: Option<i64>,
    pub duplicates: Inclusion,
    /// Is in one of these formats, or any format when empty.
    pub formats: Vec<SeriesFormat>,
    /// Is in one of these languages, or any language when empty.
    pub languages: Vec<String>,
    /// Holds a book carrying one of these tags or genres, or any book when empty.
    pub tags: Vec<String>,
    /// Holds a book with a bookmarked page.
    pub bookmarked: Inclusion,
    /// Holds a book its files rate 18+, which counts only while `counts_age_ratings` holds, or is marked 18+ by hand, which always counts.
    pub adult: Inclusion,
    pub counts_age_ratings: bool,
    pub pages_left_at_most: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SeriesFormat {
    Comic,
    Manga,
    Book,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Inclusion {
    Any,
    Only,
    Hide,
}

impl SeriesListing {
    #[must_use]
    pub const fn unfiltered(sort: SeriesSort) -> Self {
        Self {
            sort,
            filter: SeriesFilter::NONE,
        }
    }
}

impl SeriesSort {
    #[must_use]
    pub const fn ascending(order: SeriesOrder) -> Self {
        Self {
            order,
            direction: SortDirection::Ascending,
        }
    }

    #[must_use]
    pub const fn descending(order: SeriesOrder) -> Self {
        Self {
            order,
            direction: SortDirection::Descending,
        }
    }
}

impl SeriesFilter {
    pub const NONE: Self = Self {
        unread: Inclusion::Any,
        started: Inclusion::Any,
        finished: Inclusion::Any,
        last_read_before_ms: None,
        duplicates: Inclusion::Any,
        formats: Vec::new(),
        languages: Vec::new(),
        tags: Vec::new(),
        bookmarked: Inclusion::Any,
        adult: Inclusion::Any,
        counts_age_ratings: true,
        pages_left_at_most: None,
    };

    #[must_use]
    pub const fn with_unread(mut self, unread: Inclusion) -> Self {
        self.unread = unread;
        self
    }

    #[must_use]
    pub const fn with_started(mut self, started: Inclusion) -> Self {
        self.started = started;
        self
    }

    #[must_use]
    pub const fn with_finished(mut self, finished: Inclusion) -> Self {
        self.finished = finished;
        self
    }

    #[must_use]
    pub const fn with_last_read_before_ms(mut self, last_read_before_ms: Option<i64>) -> Self {
        self.last_read_before_ms = last_read_before_ms;
        self
    }

    #[must_use]
    pub const fn with_duplicates(mut self, duplicates: Inclusion) -> Self {
        self.duplicates = duplicates;
        self
    }

    #[must_use]
    pub fn with_formats(mut self, formats: Vec<SeriesFormat>) -> Self {
        self.formats = formats;
        self
    }

    #[must_use]
    pub fn with_languages(mut self, languages: Vec<String>) -> Self {
        self.languages = languages;
        self
    }

    #[must_use]
    pub fn with_tags(mut self, tags: Vec<String>) -> Self {
        self.tags = tags;
        self
    }

    #[must_use]
    pub const fn with_bookmarked(mut self, bookmarked: Inclusion) -> Self {
        self.bookmarked = bookmarked;
        self
    }

    #[must_use]
    pub const fn with_adult(mut self, adult: Inclusion, counts_age_ratings: bool) -> Self {
        self.adult = adult;
        self.counts_age_ratings = counts_age_ratings;
        self
    }

    #[must_use]
    pub const fn with_pages_left_at_most(mut self, pages_left_at_most: Option<u32>) -> Self {
        self.pages_left_at_most = pages_left_at_most;
        self
    }
}

impl Inclusion {
    const fn admits(self, holds: bool) -> bool {
        match self {
            Self::Any => true,
            Self::Only => holds,
            Self::Hide => !holds,
        }
    }

    const fn required(self) -> Option<bool> {
        match self {
            Self::Any => None,
            Self::Only => Some(true),
            Self::Hide => Some(false),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ReadingStage {
    Unstarted,
    InProgress,
    Finished,
}

impl ReadingStage {
    const fn stored(self) -> i64 {
        match self {
            Self::Unstarted => 0,
            Self::InProgress => 1,
            Self::Finished => 2,
        }
    }

    const fn is_unread(self) -> bool {
        !matches!(self, Self::Finished)
    }

    const fn is_started(self) -> bool {
        !matches!(self, Self::Unstarted)
    }

    const fn is_finished(self) -> bool {
        matches!(self, Self::Finished)
    }
}

impl SeriesFilter {
    const fn admits(&self, stage: ReadingStage) -> bool {
        self.unread.admits(stage.is_unread())
            && self.started.admits(stage.is_started())
            && self.finished.admits(stage.is_finished())
    }
}

/// Bound as `:unstarted`, `:in_progress` and `:finished`: each stage's stored value, or null for a stage the filter hides, which matches no series.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct StageParams {
    unstarted: Option<i64>,
    in_progress: Option<i64>,
    finished: Option<i64>,
}

impl StageParams {
    pub(crate) const fn of(filter: &SeriesFilter) -> Self {
        Self {
            unstarted: admitted(filter, ReadingStage::Unstarted),
            in_progress: admitted(filter, ReadingStage::InProgress),
            finished: admitted(filter, ReadingStage::Finished),
        }
    }

    /// Keeps each stage only while `holds_a_match` finds a series at its stored value.
    pub(crate) fn keeping<E>(
        self,
        mut holds_a_match: impl FnMut(i64) -> Result<bool, E>,
    ) -> Result<Self, E> {
        let mut kept = [self.unstarted, self.in_progress, self.finished];
        for stage in &mut kept {
            if let Some(stored) = *stage
                && !holds_a_match(stored)?
            {
                *stage = None;
            }
        }
        let [unstarted, in_progress, finished] = kept;
        Ok(Self {
            unstarted,
            in_progress,
            finished,
        })
    }

    const fn admits_every_stage(&self) -> bool {
        self.unstarted.is_some() && self.in_progress.is_some() && self.finished.is_some()
    }

    pub(crate) fn named(&self) -> [(&'static str, &dyn ToSql); 3] {
        [
            (":unstarted", &self.unstarted),
            (":in_progress", &self.in_progress),
            (":finished", &self.finished),
        ]
    }
}

const fn admitted(filter: &SeriesFilter, stage: ReadingStage) -> Option<i64> {
    if filter.admits(stage) {
        Some(stage.stored())
    } else {
        None
    }
}

/// SQLite computes both sides of an AND or OR whose value is compared, but stops early in a CASE condition, so most series are settled by their first column alone.
macro_rules! adult_condition {
    () => {
        "(:holds_adult IS NULL
            OR CASE WHEN series.adult_rated_books > 0
                AND (:counts_age_ratings OR series.marked_adult = 1)
                THEN :holds_adult ELSE NOT :holds_adult END)"
    };
}

macro_rules! condition {
    (last_read) => {
        " AND (:last_read_before_ms IS NULL
            OR (series.last_read_at_ms > 0 AND series.last_read_at_ms < :last_read_before_ms))"
    };
    (pages_left) => {
        " AND (:pages_left_at_most IS NULL
            OR (series.time_left_key > 0 AND series.time_left_key <= :pages_left_at_most))"
    };
    (duplicates) => {
        " AND (:holds_duplicates IS NULL OR (series.duplicated_books > 0) = :holds_duplicates)"
    };
    (manga) => {
        " AND (:holds_manga IS NULL OR (series.manga_books > 0) = :holds_manga)"
    };
    (languages) => {
        " AND (:languages IS NULL OR (instr(series.language, char(31)) = 0
            AND instr(:languages, char(31) || series.language || char(31)) > 0))"
    };
    (tags: $tags:expr) => {
        concat!(" AND (:tag_list IS NULL OR ", $tags, ")")
    };
    (bookmarks) => {
        " AND (:holds_bookmarks IS NULL OR (series.bookmarked_books > 0) = :holds_bookmarks)"
    };
    (adult) => {
        concat!(" AND ", $crate::catalog::series_listing::adult_condition!())
    };
}

macro_rules! conditions {
    ($tags:expr) => {
        concat!(
            $crate::catalog::series_listing::condition!(last_read),
            $crate::catalog::series_listing::condition!(pages_left),
            $crate::catalog::series_listing::condition!(duplicates),
            $crate::catalog::series_listing::condition!(manga),
            $crate::catalog::series_listing::condition!(languages),
            $crate::catalog::series_listing::condition!(tags: $tags),
            $crate::catalog::series_listing::condition!(bookmarks),
            $crate::catalog::series_listing::condition!(adult),
        )
    };
}

/// For a page, which looks at each series it walks past, so a series' tags are probed one series at a time.
macro_rules! smart_conditions {
    () => {
        $crate::catalog::series_listing::conditions!(
            "EXISTS (SELECT 1 FROM series_tag
            WHERE series_tag.series_local_id = series.local_id
                AND series_tag.name IN (SELECT value FROM json_each(:file_tags)))
            OR EXISTS (SELECT 1 FROM series_label_tag
                JOIN label_tag ON label_tag.tag_id = series_label_tag.tag_id
                WHERE series_label_tag.series_id = series.id
                AND label_tag.norm_name IN (SELECT value FROM json_each(:tag_list)))"
        )
    };
}

macro_rules! conditions_of_tagged_candidates {
    () => {
        $crate::catalog::series_listing::conditions!("TRUE")
    };
}

macro_rules! tagged_local_ids {
    () => {
        "SELECT series_tag.series_local_id FROM json_each(:file_tags) AS wanted
            JOIN series_tag ON series_tag.name = wanted.value
            UNION ALL
            SELECT labelled.local_id FROM json_each(:tag_list) AS wanted
            JOIN label_tag ON label_tag.norm_name = wanted.value
            JOIN series_label_tag ON series_label_tag.tag_id = label_tag.tag_id
            JOIN series AS labelled ON labelled.id = series_label_tag.series_id"
    };
}

/// For a count, which looks at every series, so the series carrying a tag are read once from the tag's index.
macro_rules! counted_conditions {
    () => {
        $crate::catalog::series_listing::conditions!(
            $crate::catalog::series_listing::is_tagged_by_index!()
        )
    };
}

macro_rules! is_tagged_by_index {
    () => {
        concat!(
            "series.local_id IN (",
            $crate::catalog::series_listing::tagged_local_ids!(),
            ")"
        )
    };
}

pub(crate) use adult_condition;
pub(crate) use condition;
pub(crate) use conditions;
pub(crate) use conditions_of_tagged_candidates;
pub(crate) use counted_conditions;
pub(crate) use is_tagged_by_index;
pub(crate) use smart_conditions;
pub(crate) use tagged_local_ids;

const HOLDS_NO_SERIES: i64 = 2;

/// Whether the series wanted hold manga (1) or none (0), absent when any series is wanted, and a value no series matches when only formats the library can't hold yet are.
fn manga_required(formats: &[SeriesFormat]) -> Option<i64> {
    if formats.is_empty() {
        return None;
    }
    match (
        formats.contains(&SeriesFormat::Comic),
        formats.contains(&SeriesFormat::Manga),
    ) {
        (true, true) => None,
        (true, false) => Some(0),
        (false, true) => Some(1),
        (false, false) => Some(HOLDS_NO_SERIES),
    }
}

pub(crate) type NamedParam<'p> = (&'static str, &'p dyn ToSql);

pub(crate) struct FilterParams<'t> {
    stages: StageParams,
    last_read_before_ms: Option<i64>,
    pages_left_at_most: Option<u32>,
    holds_duplicates: Option<bool>,
    holds_manga: Option<i64>,
    languages: Option<String>,
    tags: &'t TagParams,
    holds_bookmarks: Option<bool>,
    holds_adult: Option<bool>,
    counts_age_ratings: bool,
}

impl<'t> FilterParams<'t> {
    pub(crate) fn of(filter: &SeriesFilter, tags: &'t TagParams) -> Self {
        Self::with_stages(filter, StageParams::of(filter), tags)
    }

    pub(crate) fn with_stages(
        filter: &SeriesFilter,
        stages: StageParams,
        tags: &'t TagParams,
    ) -> Self {
        Self {
            stages,
            last_read_before_ms: filter.last_read_before_ms,
            pages_left_at_most: filter.pages_left_at_most,
            holds_duplicates: filter.duplicates.required(),
            holds_manga: manga_required(&filter.formats),
            languages: delimited_list(&filter.languages),
            tags,
            holds_bookmarks: filter.bookmarked.required(),
            holds_adult: filter.adult.required(),
            counts_age_ratings: filter.counts_age_ratings,
        }
    }

    pub(crate) fn hides_adult(&self) -> bool {
        self.holds_adult == Some(false)
    }

    pub(crate) fn named_adult(&self) -> [(&'static str, &dyn ToSql); 2] {
        [
            (":holds_adult", &self.holds_adult),
            (":counts_age_ratings", &self.counts_age_ratings),
        ]
    }

    /// The counted conditions that the filter sets, after the stages it admits, for a statement prepared for this filter alone, since one that is not set still costs a look at every series.
    pub(crate) fn set_alone(&self) -> (String, Vec<NamedParam<'_>>) {
        let [
            last_read,
            pages_left,
            duplicates,
            manga,
            languages,
            tags,
            file_tags,
            bookmarks,
            adult,
            age_ratings,
        ] = self.named_conditions();
        let (stages, mut params) = if self.stages.admits_every_stage() {
            ("series.reading_stage IS NOT NULL", Vec::new())
        } else {
            (
                "series.reading_stage IN (:unstarted, :in_progress, :finished)",
                self.stages.named().to_vec(),
            )
        };
        let mut conditions = stages.to_owned();
        let settable: [(bool, &str, &[NamedParam<'_>]); 8] = [
            (
                self.last_read_before_ms.is_some(),
                condition!(last_read),
                &[last_read],
            ),
            (
                self.pages_left_at_most.is_some(),
                condition!(pages_left),
                &[pages_left],
            ),
            (
                self.holds_duplicates.is_some(),
                condition!(duplicates),
                &[duplicates],
            ),
            (self.holds_manga.is_some(), condition!(manga), &[manga]),
            (
                self.languages.is_some(),
                condition!(languages),
                &[languages],
            ),
            (
                self.tags.normalized.is_some(),
                condition!(tags: is_tagged_by_index!()),
                &[tags, file_tags],
            ),
            (
                self.holds_bookmarks.is_some(),
                condition!(bookmarks),
                &[bookmarks],
            ),
            (
                self.holds_adult.is_some(),
                condition!(adult),
                &[adult, age_ratings],
            ),
        ];
        for (is_set, condition, named) in settable {
            if is_set {
                conditions.push_str(condition);
                params.extend_from_slice(named);
            }
        }
        (conditions, params)
    }

    pub(crate) fn named(&self) -> [NamedParam<'_>; 13] {
        let [unstarted, in_progress, finished] = self.stages.named();
        let [
            last_read,
            pages_left,
            duplicates,
            manga,
            languages,
            tags,
            file_tags,
            bookmarks,
            adult,
            age_ratings,
        ] = self.named_conditions();
        [
            unstarted,
            in_progress,
            finished,
            last_read,
            pages_left,
            duplicates,
            manga,
            languages,
            tags,
            file_tags,
            bookmarks,
            adult,
            age_ratings,
        ]
    }

    fn named_conditions(&self) -> [NamedParam<'_>; 10] {
        [
            (":last_read_before_ms", &self.last_read_before_ms),
            (":pages_left_at_most", &self.pages_left_at_most),
            (":holds_duplicates", &self.holds_duplicates),
            (":holds_manga", &self.holds_manga),
            (":languages", &self.languages),
            (":tag_list", &self.tags.normalized),
            (":file_tags", &self.tags.file_spellings),
            (":holds_bookmarks", &self.holds_bookmarks),
            (":holds_adult", &self.holds_adult),
            (":counts_age_ratings", &self.counts_age_ratings),
        ]
    }
}

const FILE_TAG_SPELLINGS: &str = "SELECT name FROM search_name INDEXED BY search_tag_by_ascii_name
    WHERE kind = 'tag' AND ascii_tag_name IN (SELECT value FROM json_each(?1))
    UNION ALL
    SELECT name FROM search_name INDEXED BY search_tag_by_ascii_name
    WHERE kind = 'tag' AND ascii_tag_name IS NULL
        AND fold_case(name) IN (SELECT value FROM json_each(?1))";

pub(crate) struct TagParams {
    pub(crate) normalized: Option<String>,
    pub(crate) file_spellings: Option<String>,
}

impl TagParams {
    pub(crate) fn read(connection: &Connection, filter: &SeriesFilter) -> Result<Self, Error> {
        let names: Vec<_> = filter.tags.iter().map(|tag| norm(tag)).collect();
        let normalized = json_list(&names);
        let file_spellings = if let Some(tags) = &normalized {
            let spellings = connection
                .prepare_cached(FILE_TAG_SPELLINGS)?
                .query_map([tags], |row| row.get(0))?
                .collect::<Result<Vec<String>, _>>()?;
            json_list(&spellings)
        } else {
            None
        };
        Ok(Self {
            normalized,
            file_spellings,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::ScratchLibrary;

    #[test]
    fn reads_only_the_tag_names_from_the_search_index_when_resolving_spellings() {
        let scratch = ScratchLibrary::new("tag-spellings-plan");

        let plan = scratch.query_plan(FILE_TAG_SPELLINGS);

        let indexed_branches = plan
            .iter()
            .filter(|step| {
                step.as_str()
                    == "SEARCH search_name USING COVERING INDEX search_tag_by_ascii_name (ascii_tag_name=?)"
            })
            .count();
        assert_eq!(indexed_branches, 2, "{plan:?}");
    }

    #[test]
    fn requires_manga_or_none_by_the_formats_the_library_can_hold_among_those_wanted() {
        use SeriesFormat::{Book, Comic, Manga};
        let wanted: [&[SeriesFormat]; 8] = [
            &[],
            &[Comic],
            &[Manga],
            &[Comic, Manga],
            &[Book],
            &[Comic, Book],
            &[Manga, Book],
            &[Comic, Manga, Book],
        ];

        let required = wanted.map(manga_required);

        assert_eq!(
            required,
            [
                None,
                Some(0),
                Some(1),
                None,
                Some(HOLDS_NO_SERIES),
                Some(0),
                Some(1),
                None
            ]
        );
    }
}
