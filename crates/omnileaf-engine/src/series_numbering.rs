use omnileaf_db::catalog::{Numbering, ValueSource};

use serde::Serialize;
use specta::Type;

use crate::{NumberRange, missing_volumes::volumes_held};

const DISPLAYED_RANGES: usize = 12;
const THOUSANDTHS_PER_NUMBER: u32 = 1000;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SeriesNumbering {
    pub volumes: NumberRangeSummary,
    pub loose_chapters: NumberRangeSummary,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NumberRangeSummary {
    pub ranges: Vec<NumberRange>,
    pub more_ranges: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct NumberSources {
    pub(crate) volumes: Option<ValueSource>,
    pub(crate) loose_chapters: Option<ValueSource>,
}

#[derive(Clone, Copy, Debug, Default)]
struct SourceTally {
    folder_name: u32,
    file_name: u32,
    files: u32,
}

impl SeriesNumbering {
    pub(crate) fn from_placed(placed: &[Numbering]) -> (Self, NumberSources) {
        let mut volumes = Vec::new();
        let mut loose_chapters = Vec::new();
        let mut volume_sources = SourceTally::default();
        let mut chapter_sources = SourceTally::default();
        for numbering in placed {
            if let Some(held) = volumes_held(numbering) {
                volumes.push(held.value.into());
                volume_sources.count(held.source);
            } else if let Numbering::Chapter {
                volume: None,
                number: Some(chapter),
            } = numbering
            {
                loose_chapters.push(chapter.value.into());
                chapter_sources.count(chapter.source);
            }
        }
        (
            Self {
                volumes: NumberRangeSummary::from_ranges(volumes),
                loose_chapters: NumberRangeSummary::from_ranges(loose_chapters),
            },
            NumberSources {
                volumes: volume_sources.most_shared(),
                loose_chapters: chapter_sources.most_shared(),
            },
        )
    }
}

impl SourceTally {
    const fn count(&mut self, source: ValueSource) {
        let counted = match source {
            ValueSource::FolderName => &mut self.folder_name,
            ValueSource::FileName => &mut self.file_name,
            ValueSource::Files => &mut self.files,
        };
        *counted = counted.saturating_add(1);
    }

    fn most_shared(self) -> Option<ValueSource> {
        [
            (ValueSource::FolderName, self.folder_name),
            (ValueSource::FileName, self.file_name),
            (ValueSource::Files, self.files),
        ]
        .into_iter()
        .filter(|&(_, count)| count > 0)
        .max_by_key(|&(source, count)| (count, precedence(source)))
        .map(|(source, _)| source)
    }
}

/// The order a book's own numbers win in when its sources compete, as `number_book` applies it: the files over the file name over the folder name.
const fn precedence(source: ValueSource) -> u8 {
    match source {
        ValueSource::FolderName => 0,
        ValueSource::FileName => 1,
        ValueSource::Files => 2,
    }
}

impl NumberRangeSummary {
    fn from_ranges(mut ranges: Vec<NumberRange>) -> Self {
        ranges.sort_unstable_by_key(|range| range.first);
        let mut sorted = ranges.into_iter();
        let mut summary = Self::default();
        let Some(mut current) = sorted.next() else {
            return summary;
        };
        for next in sorted {
            if touches(current, next) {
                current.last = current.last.max(next.last);
            } else {
                summary.push(current);
                current = next;
            }
        }
        summary.push(current);
        summary
    }

    fn push(&mut self, range: NumberRange) {
        if self.ranges.len() < DISPLAYED_RANGES {
            self.ranges.push(range);
        } else {
            self.more_ranges = self.more_ranges.saturating_add(1);
        }
    }
}

fn touches(current: NumberRange, next: NumberRange) -> bool {
    next.first <= current.last
        || (current.last.0.is_multiple_of(THOUSANDTHS_PER_NUMBER)
            && current.last.0.checked_add(THOUSANDTHS_PER_NUMBER) == Some(next.first.0))
}
